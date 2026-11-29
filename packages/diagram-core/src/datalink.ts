import { laneBoxes, settleContainers } from './container';
import { boundsOf, rectsIntersect, unionRects, type Rect } from './geometry';
import { graphicsOf } from './graphics';
import { autoLayout } from './layout';
import { newPage, isGlued, type Connector, type DataField, type DataKind, type DataLink, type Lane, type Page, type Shape } from './model';
import { changeStencil } from './draw';
import { addConnector, addShape, deleteItems, newConnector } from './ops';
import { fitPage } from './pages';
import { STENCILS } from './stencils';

/*
 * Drawings made of the rows of a table (a sheet of Excel or a CSV file) and kept up to date with it. The table arrives
 * already read, as texts; the shapes remember which row they show and the page which columns play a part.
 */

export interface DataSheet {
  columns: string[];
  rows: string[][];
}

/** Something to tell the user, with its values apart so that it can be translated. */
export interface DataNote {
  text: string;
  values?: Record<string, string | number>;
}

export const MAX_ROWS = 2000;
export const MAX_COLUMNS = 60;

type Say = (text: string) => string;

const fold = (s: string): string => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');

/** A table out of rows of text: the first row with anything names the columns; empty rows are dropped. */
export function cleanTable(raw: string[][], say: Say = (x) => x): { table: DataSheet; notes: DataNote[] } {
  const notes: DataNote[] = [];
  const used = raw.filter((r) => r.some((c) => c.trim() !== ''));
  const head = used[0] ?? [];
  // columns with no name and nothing in them are not columns
  const width = Math.max(0, ...used.map((r) => r.length));
  const keep: number[] = [];
  for (let i = 0; i < width; i++) if (used.some((r) => (r[i] ?? '').trim() !== '')) keep.push(i);
  if (keep.length > MAX_COLUMNS) notes.push({ text: 'Solo se leen las primeras {n} columnas.', values: { n: MAX_COLUMNS } });
  const columns: string[] = [];
  for (const i of keep.slice(0, MAX_COLUMNS)) {
    const base = (head[i] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || `${say('Columna')} ${i + 1}`;
    let name = base;
    for (let n = 2; columns.some((c) => fold(c) === fold(name)); n++) name = `${base} ${n}`;
    columns.push(name);
  }
  const body = used.slice(1);
  if (body.length > MAX_ROWS) notes.push({ text: 'Solo se leen las primeras {n} filas.', values: { n: MAX_ROWS } });
  const rows = body.slice(0, MAX_ROWS).map((r) => keep.slice(0, MAX_COLUMNS).map((i) => (r[i] ?? '').trim().slice(0, 2000)));
  return { table: { columns, rows }, notes };
}

const BOOL: Record<string, string> = { si: 'Sí', yes: 'Sí', true: 'Sí', verdadero: 'Sí', no: 'No', false: 'No', falso: 'No' };

const isoDate = (v: string): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) ?? null;
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  const [y, mo, day] = m ? [m[1]!, m[2]!, m[3]!] : d ? [d[3]!, d[2]!.padStart(2, '0'), d[1]!.padStart(2, '0')] : ['', '', ''];
  return y && Number(mo) >= 1 && Number(mo) <= 12 && Number(day) >= 1 && Number(day) <= 31 ? `${y}-${mo}-${day}` : null;
};

/** What a column holds. A number is only said when every value can be typed as it is written (no leading zeros). */
export function columnType(values: string[]): NonNullable<DataField['type']> {
  const some = values.filter((v) => v !== '');
  if (!some.length) return 'text';
  if (some.every((v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v))) return 'number';
  if (some.every((v) => isoDate(v) !== null)) return 'date';
  if (some.every((v) => BOOL[fold(v)] !== undefined)) return 'bool';
  return 'text';
}

/** The data every shape of a row carries: one field for each column. */
function fieldsOfRow(table: DataSheet, types: NonNullable<DataField['type']>[], row: string[]): DataField[] {
  return table.columns.map((name, i) => {
    const raw = row[i] ?? '';
    const type = types[i]!;
    const value = type === 'date' ? (isoDate(raw) ?? raw) : type === 'bool' ? (BOOL[fold(raw)] ?? raw) : raw;
    return { name, value, type };
  });
}

const typesOf = (t: DataSheet) => t.columns.map((_, i) => columnType(t.rows.map((r) => r[i] ?? '')));

// ------------------------------------------------------------ which column does what

export type ColumnRole = 'key' | 'text' | 'title' | 'parent' | 'next' | 'label' | 'type' | 'lane';

export const ROLES: Record<DataKind, ColumnRole[]> = {
  org: ['key', 'parent', 'text', 'title', 'type'],
  flow: ['key', 'next', 'label', 'text', 'type', 'lane'],
  shapes: ['key', 'text', 'type'],
  attach: ['key'],
};

const NAMES: Record<ColumnRole, string[]> = {
  key: ['id', 'identificador', 'codigo', 'clave', 'process step id', 'step id', 'employee id', 'paso', 'nombre', 'name'],
  parent: ['depende de', 'reporta a', 'responde a', 'jefe', 'superior', 'manager', 'reports to', 'parent', 'padre'],
  title: ['cargo', 'puesto', 'titulo', 'title', 'role', 'rol', 'position'],
  text: ['nombre', 'name', 'empleado', 'descripcion', 'description', 'process step description', 'texto', 'actividad', 'paso'],
  next: ['siguiente', 'siguientes', 'paso siguiente', 'next', 'next step', 'next step id', 'sigue a'],
  label: ['rotulo', 'etiqueta', 'condicion', 'connector label', 'label'],
  type: ['tipo', 'tipo de forma', 'forma', 'shape', 'shape type', 'type'],
  lane: ['funcion', 'responsable', 'carril', 'area', 'departamento', 'function', 'lane', 'swimlane'],
};

/** The columns that play each part, guessed by their names. */
export function guessColumns(table: DataSheet, kind: DataKind): Partial<Record<ColumnRole, string>> {
  const out: Partial<Record<ColumnRole, string>> = {};
  const taken = new Set<string>();
  const find = (role: ColumnRole) => {
    for (const want of NAMES[role]) {
      const hit = table.columns.find((c) => fold(c) === want && !taken.has(c));
      if (hit) return hit;
    }
    return undefined;
  };
  for (const role of ROLES[kind]) {
    if (role === 'text' || role === 'key') continue;
    const c = find(role);
    if (c) {
      out[role] = c;
      taken.add(c);
    }
  }
  // the column that names the rows may also be the one that is shown
  const key = find('key') ?? table.columns[0];
  if (key) out.key = key;
  if (ROLES[kind].includes('text')) {
    const text = find('text') ?? table.columns.find((c) => c !== key && !taken.has(c)) ?? key;
    if (text) out.text = text;
  }
  return out;
}

/** The kind of drawing the columns of a table suggest. */
export function guessKind(table: DataSheet): DataKind {
  if (guessColumns(table, 'org').parent) return 'org';
  if (guessColumns(table, 'flow').next) return 'flow';
  return 'shapes';
}

// ------------------------------------------------------------ rows

interface Row {
  key: string;
  values: string[];
  data: DataField[];
  get(column: string | undefined): string;
}

function rowsOf(table: DataSheet, link: DataLink, notes: DataNote[]): Row[] {
  const types = typesOf(table);
  const seen = new Set<string>();
  let doubled = 0;
  const rows = table.rows.map((values, i): Row => {
    const get = (column: string | undefined) => (column ? (values[table.columns.indexOf(column)] ?? '') : '');
    const base = get(link.key) || `#${i + 1}`;
    let key = base;
    for (let n = 2; seen.has(fold(key)); n++) key = `${base} (${n})`;
    if (key !== base) doubled++;
    seen.add(fold(key));
    return { key, values, data: fieldsOfRow(table, types, values), get };
  });
  if (doubled) notes.push({ text: '{n} fila(s) repiten el identificador de otra; se numeraron.', values: { n: doubled } });
  return rows;
}

const split = (v: string): string[] => v.split(/[;,\n]/).map((x) => x.trim());

interface Edge {
  from: string;
  to: string;
  text: string;
}

/** What joins the rows: each one with whoever it depends on, or with the steps that follow it. */
function edgesOf(rows: Row[], link: DataLink, notes: DataNote[]): Edge[] {
  const byKey = new Map(rows.map((r) => [fold(r.key), r.key]));
  // a row can also be named by what it shows
  for (const r of rows) {
    const t = fold(r.get(link.text));
    if (t && !byKey.has(t)) byKey.set(t, r.key);
  }
  const edges: Edge[] = [];
  const lost: string[] = [];
  const add = (from: string, to: string, text: string) => {
    if (from !== to && !edges.some((e) => e.from === from && e.to === to && e.text === text)) edges.push({ from, to, text });
  };
  for (const r of rows) {
    if (link.kind === 'org') {
      const up = r.get(link.parent);
      if (!up) continue;
      const found = byKey.get(fold(up));
      if (found) add(found, r.key, '');
      else lost.push(up);
    } else if (link.kind === 'flow') {
      const next = split(r.get(link.next));
      const labels = split(r.get(link.label));
      next.forEach((n, i) => {
        if (!n) return;
        const found = byKey.get(fold(n));
        // a single label goes with a single line
        if (found) add(r.key, found, next.length === 1 ? r.get(link.label) : (labels[i] ?? ''));
        else lost.push(n);
      });
    }
  }
  if (lost.length) notes.push({ text: '{n} relación(es) nombran filas que no están: {names}.', values: { n: lost.length, names: [...new Set(lost)].slice(0, 5).join(', ') } });
  if (link.kind === 'org') {
    // whoever depends on someone who depends on them would have no place in a tree
    const up = new Map(edges.map((e) => [e.to, e.from]));
    const looped = new Set<string>();
    for (const r of rows) {
      const path = new Set<string>();
      let at: string | undefined = r.key;
      while (at && !path.has(at)) {
        path.add(at);
        at = up.get(at);
      }
      if (at) looped.add(at);
    }
    if (looped.size) notes.push({ text: 'Hay dependencias circulares (por ejemplo, en «{name}»).', values: { name: [...looped][0]! } });
  }
  return edges;
}

const TYPE_WORDS: Record<string, string> = {
  inicio: 'terminator', fin: 'terminator', 'inicio / fin': 'terminator', 'inicio/fin': 'terminator', start: 'terminator', end: 'terminator', terminator: 'terminator', 'start/end': 'terminator',
  proceso: 'process', process: 'process', paso: 'process',
  decision: 'decision',
  documento: 'document', document: 'document',
  datos: 'data', data: 'data', 'entrada/salida': 'data',
  subproceso: 'predefined', subprocess: 'predefined',
  'base de datos': 'database', database: 'database',
  'entrada manual': 'manualInput', 'manual input': 'manualInput',
  'operacion manual': 'manualOp', preparacion: 'preparation', preparation: 'preparation', retraso: 'delay', espera: 'delay', delay: 'delay',
  directivo: 'orgExecutive', executive: 'orgExecutive', direccion: 'orgExecutive', jefatura: 'orgManager', jefe: 'orgManager', manager: 'orgManager', puesto: 'orgPosition', position: 'orgPosition', persona: 'orgPerson',
  asistente: 'orgAssistant', assistant: 'orgAssistant', vacante: 'orgVacancy', vacancy: 'orgVacancy', equipo: 'orgTeam', team: 'orgTeam',
};

/** The shape a word of the column "type" asks for: a known word or the name of a shape. */
export function stencilNamed(word: string, say: Say = (x) => x): string | undefined {
  const w = fold(word);
  if (!w) return undefined;
  return TYPE_WORDS[w] ?? STENCILS.find((s) => s.id.toLowerCase() === w || fold(s.name) === w || fold(say(s.name)) === w)?.id;
}

function stencilFor(r: Row, link: DataLink, edges: Edge[], say: Say): string {
  const asked = stencilNamed(r.get(link.type), say);
  if (asked) return asked;
  const out = edges.filter((e) => e.from === r.key).length;
  if (link.kind === 'org') {
    if (!edges.some((e) => e.to === r.key)) return 'orgExecutive';
    return out ? 'orgManager' : 'orgPosition';
  }
  if (link.kind === 'flow') return out > 1 ? 'decision' : 'process';
  return link.stencil ?? 'rect';
}

function textFor(r: Row, link: DataLink): string {
  const main = r.get(link.text);
  const title = r.get(link.title);
  return [main, title && title !== main ? title : ''].filter(Boolean).join('\n');
}

const SIZES: Record<DataKind, Partial<Record<string, [number, number]>>> = {
  org: {},
  flow: { process: [150, 70], decision: [160, 96], terminator: [130, 56], document: [140, 76] },
  shapes: {},
  attach: {},
};

function makeShape(page: Page, r: Row, link: DataLink, edges: Edge[], say: Say, at: { x: number; y: number }): { page: Page; shape: Shape } {
  const stencil = stencilFor(r, link, edges, say);
  const size = SIZES[link.kind][stencil];
  return addShape(page, stencil, at.x, at.y, { text: textFor(r, link), data: r.data, row: r.key, ...(size ? { w: size[0], h: size[1] } : {}) });
}

const edgeConnector = (a: Shape, b: Shape, e: Edge, kind: DataKind): Connector =>
  newConnector({ shape: a.id, port: kind === 'org' ? 2 : 'auto' }, { shape: b.id, port: kind === 'org' ? 0 : 'auto' }, { text: e.text, linked: true, ...(kind === 'org' ? { endArrow: 'none' as const } : {}) });

/** How far each row is from a start, going along the lines; a line that goes back does not push anything further. */
function ranksOf(keys: string[], edges: Edge[]): Map<string, number> {
  const out = new Map<string, string[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  const forward: Edge[] = [];
  const targets = new Set(edges.map((e) => e.to));
  // starts first, so that the lines that go back are the ones that close a circle
  for (const start of [...keys.filter((k) => !targets.has(k)), ...keys]) {
    if (state.has(start)) continue;
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = out.get(top[0])?.[top[1]++];
      if (next === undefined) {
        state.set(top[0], 2);
        order.push(top[0]);
        stack.pop();
      } else if (state.get(next) !== 1) {
        forward.push({ from: top[0], to: next, text: '' });
        if (!state.has(next)) {
          state.set(next, 1);
          stack.push([next, 0]);
        }
      }
    }
  }
  const rank = new Map(keys.map((k) => [k, 0]));
  for (const k of order.reverse()) for (const e of forward) if (e.from === k) rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(k)! + 1));
  return rank;
}

/** A drawing larger than this on a side is worth a word. */
const HUGE = 12000;
const COLUMN = 210;
const ROW = 110;
const HEADER = 30;

/** A flowchart whose rows name who does each step: a pool with a lane for each, the steps from left to right. */
function placeInLanes(page: Page, rows: Row[], link: DataLink, edges: Edge[], say: Say, title: string): Page {
  const names: string[] = [];
  const laneOf = (r: Row) => r.get(link.lane) || say('Sin función');
  for (const r of rows) if (!names.includes(laneOf(r))) names.push(laneOf(r));
  const rank = ranksOf(rows.map((r) => r.key), edges);
  const slots = new Map<string, number>();
  const slot = new Map<string, number>();
  for (const r of rows) {
    const at = `${laneOf(r)}\u0000${rank.get(r.key)}`;
    slot.set(r.key, slots.get(at) ?? 0);
    slots.set(at, (slots.get(at) ?? 0) + 1);
  }
  const sizes = names.map((n) => Math.max(1, ...rows.filter((r) => laneOf(r) === n).map((r) => slot.get(r.key)! + 1)) * ROW + 30);
  const columns = Math.max(0, ...rank.values()) + 1;
  const w = columns * COLUMN + HEADER + 20;
  const h = sizes.reduce((a, b) => a + b, 0) + HEADER;
  const made = addShape(page, 'pool', w / 2, h / 2, { text: title, w, h });
  const lanes: Lane[] = names.map((n, i) => ({ id: `ln${i + 1}-${made.shape.id}`, title: n, size: sizes[i]! }));
  const pool: Shape = { ...made.shape, x: 0, y: 0, container: { ...made.shape.container!, dir: 'h', header: HEADER, lanes } };
  let p: Page = { ...made.page, shapes: made.page.shapes.map((s) => (s.id === pool.id ? pool : s)) };
  const boxes = laneBoxes(pool);
  for (const r of rows) {
    const i = names.indexOf(laneOf(r));
    const box = boxes[i]!.rect;
    const x = box.x + HEADER + rank.get(r.key)! * COLUMN + COLUMN / 2;
    const y = box.y + 15 + slot.get(r.key)! * ROW + ROW / 2;
    const next = makeShape(p, r, link, edges, say, { x, y });
    p = { ...next.page, shapes: next.page.shapes.map((s) => (s.id === next.shape.id ? { ...s, parent: pool.id, lane: lanes[i]!.id } : s)) };
  }
  return p;
}

const byRow = (page: Page): Map<string, Shape> => {
  const m = new Map<string, Shape>();
  for (const s of page.shapes) if (s.row !== undefined && !m.has(s.row)) m.set(s.row, s);
  return m;
};

function joinRows(page: Page, edges: Edge[], kind: DataKind): Page {
  const shapes = byRow(page);
  let p = page;
  for (const e of edges) {
    const a = shapes.get(e.from);
    const b = shapes.get(e.to);
    if (a && b) p = addConnector(p, edgeConnector(a, b, e, kind));
  }
  return p;
}

/** Arranges the shapes of the rows again. */
function arrange(page: Page, link: DataLink): Page {
  const ids = page.shapes.filter((s) => s.row !== undefined).map((s) => s.id);
  if (link.kind === 'org') return autoLayout(page, { kind: 'tree', dir: 'TB', gapX: 30, gapY: 50, ids });
  if (link.kind === 'flow') return autoLayout(page, { kind: 'layered', dir: 'TB', gapX: 50, gapY: 60, ids });
  const columns = Math.max(1, Math.ceil(Math.sqrt(ids.length)));
  const graphics = graphicsOf(page);
  const boxes = page.shapes.filter((s) => ids.includes(s.id)).map((s) => unionRects([s, ...(graphics.get(s.id)?.marks ?? [])].map(boundsOf))!);
  const w = Math.max(...boxes.map((b) => b.w), 0) + 40;
  const h = Math.max(...boxes.map((b) => b.h), 0) + 40;
  let n = 0;
  return { ...page, shapes: page.shapes.map((s) => (ids.includes(s.id) ? { ...s, x: (n % columns) * w, y: Math.floor(n++ / columns) * h } : s)) };
}

const fileTitle = (file: string): string => file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

/** A new page with the drawing of a table; the link it is made with stays on the page. */
export function buildFromData(table: DataSheet, link: DataLink, say: Say = (x) => x): { page: Page; notes: DataNote[] } {
  const notes: DataNote[] = [];
  const rows = rowsOf(table, link, notes);
  const edges = edgesOf(rows, link, notes);
  const title = fileTitle(link.file) || say('Datos');
  let page: Page = { ...newPage(title.slice(0, 60)), grid: 0, dataLink: { ...link, columns: table.columns } };
  if (link.kind === 'flow' && link.lane) {
    page = placeInLanes(page, rows, link, edges, say, title);
    page = joinRows(page, edges, link.kind);
  } else {
    for (const r of rows) page = makeShape(page, r, link, edges, say, { x: 0, y: 0 }).page;
    page = joinRows(page, edges, link.kind);
    page = arrange(page, link);
  }
  page = fitPage(settleContainers(page));
  if (Math.max(page.width, page.height) > HUGE) notes.push({ text: 'El dibujo es muy grande ({w} × {h} píxeles): quizá convenga repartir las filas en varios archivos u hojas.', values: { w: page.width, h: page.height } });
  return { page: { ...page, grid: 8 }, notes };
}

/** True when the shapes of a linked page can be placed again by what they are linked to. */
export const canArrange = (page: Page): boolean => !!page.dataLink && page.dataLink.kind !== 'attach' && !(page.dataLink.kind === 'flow' && !!page.dataLink.lane);

/** Places the shapes of the rows again, leaving room for the data graphics. */
export function arrangeData(page: Page): Page {
  return canArrange(page) ? fitPage(arrange(page, page.dataLink!)) : page;
}

// ------------------------------------------------------------ keeping it up to date

export interface DataReport {
  changed: number;
  added: number;
  removed: number;
  /** Shapes whose row is gone and that were kept. */
  kept: number;
}

export interface UpdateOptions {
  /** Shapes whose row is no longer there stay, unlinked, instead of being removed. */
  keepMissing?: boolean;
  /** Everything is arranged again. */
  relayout?: boolean;
  say?: Say;
}

/** The fields of a shape with those of its row put in; fields of columns that are gone go too, the user's own stay. */
function mergeData(old: DataField[] | undefined, fresh: DataField[], columns: string[]): DataField[] {
  const mine = new Set([...columns, ...fresh.map((f) => f.name)].map(fold));
  const out = [...fresh];
  for (const d of old ?? []) if (!mine.has(fold(d.name))) out.push(d);
  return out;
}

const sameData = (a: DataField[] | undefined, b: DataField[]): boolean => {
  const x = a ?? [];
  return x.length === b.length && b.every((f) => x.some((g) => g.name === f.name && g.value === f.value && (g.type ?? 'text') === (f.type ?? 'text')));
};

/** A place near the wanted one that no shape takes: further to the right until there is room. */
function freeSpot(page: Page, w: number, h: number, want: { x: number; y: number }, ignore: Set<string>): { x: number; y: number } {
  const taken: Rect[] = page.shapes.filter((s) => !s.container && !ignore.has(s.id)).map(boundsOf);
  let x = want.x;
  for (let i = 0; i < 500; i++) {
    const box = { x: x - w / 2 - 12, y: want.y - h / 2 - 12, w: w + 24, h: h + 24 };
    if (!taken.some((t) => rectsIntersect(t, box))) break;
    x += w + 30;
  }
  return { x, y: want.y };
}

/** Brings the drawing of a page up to the rows of its table. */
export function updateFromData(page: Page, table: DataSheet, options: UpdateOptions = {}): { page: Page; report: DataReport; notes: DataNote[] } {
  const link = page.dataLink;
  const report: DataReport = { changed: 0, added: 0, removed: 0, kept: 0 };
  if (!link) return { page, report, notes: [{ text: 'Esta página no está vinculada a datos.' }] };
  const say = options.say ?? ((x: string) => x);
  const notes: DataNote[] = [];
  const missing = [link.key, link.text, link.parent, link.next, link.lane].filter((c): c is string => !!c && !table.columns.includes(c));
  if (missing.length) return { page, report, notes: [{ text: 'El archivo ya no tiene la columna «{name}»; no se cambió nada.', values: { name: missing[0]! } }] };
  if (!table.rows.length) return { page, report, notes: [{ text: 'El archivo no tiene filas; no se cambió nada.' }] };
  const stamped: DataLink = { ...link, columns: table.columns, updated: new Date().toISOString() };
  if (link.kind === 'attach') return attachRows({ ...page, dataLink: stamped }, table, stamped);

  const rows = rowsOf(table, link, notes);
  const edges = edgesOf(rows, link, notes);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const old = link.columns ?? [];
  let p: Page = { ...page, dataLink: stamped };

  // rows that are gone
  const gone = p.shapes.filter((s) => s.row !== undefined && !byKey.has(s.row));
  if (options.keepMissing) {
    report.kept = gone.length;
    p = { ...p, shapes: p.shapes.map((s) => (gone.includes(s) ? (({ row: _r, ...rest }) => rest)(s) : s)) };
  } else if (gone.length) {
    report.removed = gone.length;
    const ids = new Set(gone.map((s) => s.id));
    const lines = p.connectors.filter((c) => c.linked && ((isGlued(c.from) && ids.has(c.from.shape)) || (isGlued(c.to) && ids.has(c.to.shape))));
    p = deleteItems(p, [...ids], lines.map((c) => c.id));
  }

  // rows that changed
  const typeColumn = link.type;
  for (const s of p.shapes.filter((x) => x.row !== undefined)) {
    const r = byKey.get(s.row!)!;
    const data = mergeData(s.data, r.data, old);
    const text = textFor(r, link);
    const before = typeColumn ? (s.data?.find((d) => d.name === typeColumn)?.value ?? '') : '';
    const restencil = typeColumn && before !== r.get(typeColumn) ? stencilFor(r, link, edges, say) : null;
    const textChanged = text !== s.text;
    if (!textChanged && sameData(s.data, data) && (!restencil || restencil === s.stencil)) continue;
    report.changed++;
    p = {
      ...p,
      shapes: p.shapes.map((x) => {
        if (x.id !== s.id) return x;
        const { spans, bullets, ...rest } = x;
        return { ...(textChanged ? rest : x), text, data };
      }),
    };
    if (restencil && restencil !== s.stencil) p = changeStencil(p, [s.id], restencil);
  }

  // lanes
  const inLanes = link.kind === 'flow' && !!link.lane;
  let pool = inLanes ? p.shapes.find((s) => s.container?.kind === 'pool' && p.shapes.some((x) => x.parent === s.id && x.row !== undefined)) : undefined;
  const laneName = (r: Row) => r.get(link.lane) || say('Sin función');
  const laneFor = (name: string): Lane => {
    const found = pool!.container!.lanes!.find((l) => fold(l.title) === fold(name));
    if (found) return found;
    const lane: Lane = { id: `ln-${pool!.id}-${pool!.container!.lanes!.length + 1}-${fold(name).slice(0, 20)}`, title: name, size: ROW + 30 };
    const horizontal = (pool!.container!.dir ?? 'h') === 'h';
    pool = { ...pool!, ...(horizontal ? { h: pool!.h + lane.size } : { w: pool!.w + lane.size }), container: { ...pool!.container!, lanes: [...pool!.container!.lanes!, lane] } };
    const next = pool;
    p = { ...p, shapes: p.shapes.map((x) => (x.id === next.id ? next : x)) };
    return lane;
  };
  const middleOf = (lane: Lane) => {
    const box = laneBoxes(pool!).find((b) => b.lane.id === lane.id)!.rect;
    return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  };
  if (pool) {
    for (const s of p.shapes.filter((x) => x.row !== undefined && x.parent === pool!.id)) {
      const r = byKey.get(s.row!)!;
      const lane = laneFor(laneName(r));
      if (s.lane === lane.id) continue;
      const at = freeSpot(p, s.w, s.h, { x: s.x + s.w / 2, y: middleOf(lane).y }, new Set([s.id]));
      p = { ...p, shapes: p.shapes.map((x) => (x.id === s.id ? { ...x, x: at.x - x.w / 2, y: at.y - x.h / 2, lane: lane.id } : x)) };
    }
  }

  // new rows, those that follow others after them
  const rank = ranksOf(rows.map((r) => r.key), edges);
  const fresh = rows.filter((r) => !byRow(p).has(r.key)).sort((a, b) => rank.get(a.key)! - rank.get(b.key)!);
  for (const r of fresh) {
    const there = byRow(p);
    const before = edges.filter((e) => e.to === r.key).map((e) => there.get(e.from)).find(Boolean);
    const after = edges.filter((e) => e.from === r.key).map((e) => there.get(e.to)).find(Boolean);
    const all = unionRects(p.shapes.map(boundsOf));
    const probe = makeShape(p, r, link, edges, say, { x: 0, y: 0 }).shape;
    let want = { x: all ? all.x + probe.w / 2 : 100, y: all ? all.y + all.h + 60 + probe.h / 2 : 100 };
    let lane: Lane | undefined;
    if (pool) {
      lane = laneFor(laneName(r));
      const horizontal = (pool.container!.dir ?? 'h') === 'h';
      const mid = middleOf(lane);
      const x = before ? before.x + before.w / 2 + COLUMN : after ? Math.max(pool.x + HEADER + probe.w / 2 + 10, after.x + after.w / 2 - COLUMN) : pool.x + HEADER + COLUMN / 2;
      want = horizontal ? { x, y: mid.y } : { x: mid.x, y: before ? before.y + before.h / 2 + ROW : pool.y + 2 * HEADER + ROW / 2 };
    } else if (before) want = { x: before.x + before.w / 2, y: before.y + before.h + 60 + probe.h / 2 };
    else if (after) want = { x: after.x + after.w / 2, y: after.y - 60 - probe.h / 2 };
    const at = freeSpot(p, probe.w, probe.h, want, new Set(pool ? [pool.id] : []));
    const made = makeShape(p, r, link, edges, say, at);
    p = made.page;
    // placed where it goes, not on the grid
    p = { ...p, shapes: p.shapes.map((s) => (s.id === made.shape.id ? { ...s, x: at.x - s.w / 2, y: at.y - s.h / 2, ...(lane ? { parent: pool!.id, lane: lane.id } : {}) } : s)) };
    if (pool) {
      const grow = { w: Math.max(pool.w, at.x + probe.w / 2 + 30 - pool.x), h: pool.h };
      if (grow.w > pool.w && (pool.container!.dir ?? 'h') === 'h') {
        pool = { ...pool, ...grow };
        const next = pool;
        p = { ...p, shapes: p.shapes.map((x) => (x.id === next.id ? next : x)) };
      }
    }
    report.added++;
  }

  // the lines between rows: those that are still true stay as they were drawn
  const shapes = byRow(p);
  const rowOf = new Map(p.shapes.filter((s) => s.row !== undefined).map((s) => [s.id, s.row!]));
  const wanted = new Map<string, Edge[]>();
  const pair = (a: string, b: string) => JSON.stringify([a, b]);
  for (const e of edges) wanted.set(pair(e.from, e.to), [...(wanted.get(pair(e.from, e.to)) ?? []), e]);
  const connectors: Connector[] = [];
  for (const c of p.connectors) {
    const from = isGlued(c.from) ? rowOf.get(c.from.shape) : undefined;
    const to = isGlued(c.to) ? rowOf.get(c.to.shape) : undefined;
    const list = from !== undefined && to !== undefined ? wanted.get(pair(from, to)) : undefined;
    const i = list ? Math.max(0, list.findIndex((e) => e.text === c.text)) : -1;
    const edge = list?.[i];
    if (edge) list!.splice(i, 1);
    if (!c.linked) {
      // a line drawn by hand stands for the relation too
      connectors.push(c);
    } else if (edge) connectors.push(edge.text === c.text ? c : { ...c, text: edge.text });
  }
  p = { ...p, connectors };
  for (const list of wanted.values()) {
    for (const e of list) {
      const a = shapes.get(e.from);
      const b = shapes.get(e.to);
      if (a && b) p = addConnector(p, edgeConnector(a, b, e, link.kind));
    }
  }
  if (options.relayout && !inLanes) p = fitPage(arrange(p, link));
  p = settleContainers(p);
  const bounds = unionRects(p.shapes.map(boundsOf));
  // the page grows to hold what was added
  if (bounds && (report.added || options.relayout)) p = { ...p, width: Math.max(p.width, Math.ceil(bounds.x + bounds.w + 38)), height: Math.max(p.height, Math.ceil(bounds.y + bounds.h + 38)) };
  return { page: p, report, notes };
}

// ------------------------------------------------------------ rows put on shapes that are already there

function attachRows(page: Page, table: DataSheet, link: DataLink): { page: Page; report: DataReport; notes: DataNote[] } {
  const notes: DataNote[] = [];
  const rows = rowsOf(table, link, notes);
  const byKey = new Map(rows.map((r) => [fold(r.key), r]));
  const valueOf = (s: Shape): string => (link.match ? (s.data?.find((d) => fold(d.name) === fold(link.match!))?.value ?? '') : s.text.split('\n')[0]!);
  const used = new Set<string>();
  let changed = 0;
  let lost = 0;
  const shapes = page.shapes.map((s) => {
    if (s.container?.kind === 'pool' || s.deco) return s;
    const named = valueOf(s);
    // a shape already linked keeps its row even if its text has changed since
    const r = (s.row !== undefined ? byKey.get(fold(s.row)) : undefined) ?? byKey.get(fold(named)) ?? byKey.get(fold(s.text.replace(/\s*\n\s*/g, ' ')));
    if (!r) {
      if (s.row === undefined) return s;
      lost++;
      const { row: _r, ...rest } = s;
      return rest;
    }
    used.add(r.key);
    const data = mergeData(s.data, r.data, link.columns ?? []);
    if (s.row === r.key && sameData(s.data, data)) return s;
    changed++;
    return { ...s, data, row: r.key };
  });
  const unused = rows.length - used.size;
  if (unused) notes.push({ text: '{n} fila(s) no corresponden a ninguna forma.', values: { n: unused } });
  return { page: { ...page, shapes }, report: { changed, added: 0, removed: 0, kept: lost }, notes };
}

/** Links the rows of a table with the shapes of a page whose text (or field) names them. */
export function attachData(page: Page, table: DataSheet, link: DataLink): { page: Page; report: DataReport; notes: DataNote[] } {
  const to: DataLink = { ...link, kind: 'attach', columns: table.columns };
  const fresh = { ...page, shapes: page.shapes.map((s) => (s.row === undefined ? s : (({ row: _r, ...rest }) => rest)(s))) };
  const r = attachRows({ ...fresh, dataLink: to }, table, { ...to, columns: [] });
  r.page = { ...r.page, dataLink: to };
  return r;
}

/** Forgets the link: the shapes keep their data. */
export function unlinkData(page: Page): Page {
  const { dataLink: _l, ...rest } = page;
  return {
    ...rest,
    shapes: page.shapes.map((s) => (s.row === undefined ? s : (({ row: _r, ...x }) => x)(s))),
    connectors: page.connectors.map((c) => (c.linked ? (({ linked: _l2, ...x }) => x)(c) : c)),
  };
}
