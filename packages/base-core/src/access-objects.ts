/**
 * Formularios, informes, macros y módulos de una base de Access (exportados como texto por la automatización de Access, ver
 * `access-text.ts`) convertidos a los de Nova Base. Se convierte lo que tiene equivalente y se cuenta, con su nombre, lo que no.
 */
import { macroFromText, macroFromXml, parseAccessText, prop, type TextNode } from './access-text';
import { parseModule } from './basic/parser';
import type { BaseDb } from './db';
import { newDesign } from './design';
import type { ComboSource, ControlBody, FormControl, FormLayout, Handler } from './form';
import { defaultReportLayout, type Band, type BandKind, type Format, type ReportControl, type ReportLayout } from './report-layout';
import type { ReportDef } from './report';

/** Lo que devuelve la extracción con Access: el texto de cada objeto por su nombre. */
export interface ExtractedObjects {
  forms: Record<string, string>;
  reports: Record<string, string>;
  macros: Record<string, string>;
  modules: Record<string, string>;
  errors: string[];
}

export interface AccessObjectsReport {
  forms: number;
  reports: number;
  macros: number;
  modules: number;
  /** Lo que se convirtió con pérdidas o no se pudo convertir, con el nombre del objeto. */
  notes: string[];
  /** Objetos que no se pudieron convertir en absoluto. */
  failed: string[];
}

/** Un formulario guardado en Nova (igual que `FormDef` de la aplicación). */
interface FormDef {
  table: string;
  fields: string[] | null;
  layout?: FormLayout;
}

const TWIP = 15; // 1 px = 15 twips (1440 por pulgada / 96 ppp)
const px = (twips: string | undefined, dflt = 0): number => {
  const n = Number(twips);
  return Number.isFinite(n) && twips !== undefined && twips !== '' ? Math.round(n / TWIP) : dflt;
};
const ptToPx = (pt: string | undefined): number | undefined => {
  const n = Number(pt);
  return Number.isFinite(n) && n > 0 ? Math.round((n * 96) / 72) : undefined;
};
/** Un color de Access (BGR en un entero) como `#rrggbb`. */
const color = (v: string | undefined): string | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  const h = (x: number) => x.toString(16).padStart(2, '0');
  return `#${h(n & 255)}${h((n >> 8) & 255)}${h((n >> 16) & 255)}`;
};
/** Una propiedad lógica: ausente = su valor por defecto; `NotDefault` = el contrario; si no, 0 es no. */
function flag(n: TextNode, name: string, dflt: boolean): boolean {
  const v = prop(n, name);
  if (v === undefined) return dflt;
  if (/^NotDefault$/i.test(v)) return !dflt;
  return v !== '0';
}
/** `[Campo]` o `Tabla.Campo` o `Campo` → `Campo`. */
const fieldName = (v: string): string => v.trim().replace(/^\[|\]$/g, '').replace(/^.*\.\[?/, '').replace(/\]$/, '');
const safeName = (s: string): string => s.replace(/[^\w]/g, '_');

const CONTROL_TYPES = new Set(['Label', 'Rectangle', 'Line', 'Image', 'CommandButton', 'OptionButton', 'CheckBox', 'OptionGroup', 'BoundObjectFrame', 'TextBox', 'ListBox', 'ComboBox', 'ObjectFrame', 'CustomControl', 'PageBreak', 'Page', 'Tab', 'TabCtl', 'ToggleButton', 'Subform', 'WebBrowser', 'NavigationControl', 'NavigationButton', 'EmptyCell', 'Attachment', 'Chart']);
const SECTION_TYPES = new Set(['Section', 'FormHeader', 'FormFooter', 'PageHeader', 'PageFooter', 'BreakHeader', 'BreakFooter']);

interface Parsed {
  root: TextNode;
  code: string;
  /** Propiedades de cada tipo de control en la plantilla del objeto (lo que no dice un control es lo de la plantilla). */
  templates: Map<string, TextNode>;
  sections: TextNode[];
  levels: TextNode[];
}

function parseObject(text: string): Parsed {
  const { root, code } = parseAccessText(text);
  const holder = root.children.find((c) => c.type === '') ?? root;
  const templates = new Map<string, TextNode>();
  const sections: TextNode[] = [];
  const levels: TextNode[] = [];
  for (const c of holder.children) {
    if (SECTION_TYPES.has(c.type)) sections.push(c);
    else if (c.type === 'BreakLevel') levels.push(c);
    else if (CONTROL_TYPES.has(c.type)) templates.set(c.type, c);
  }
  return { root, code, templates, sections, levels };
}

/** Las propiedades de un control con las de la plantilla de su tipo debajo. */
function withTemplate(c: TextNode, tpl: Map<string, TextNode>): TextNode {
  const t = tpl.get(c.type);
  return t ? { type: c.type, entries: [...t.entries, ...c.entries], children: c.children } : c;
}
/** Los controles de una sección (están dentro de un `Begin` sin tipo). */
const controlsOf = (section: TextNode): TextNode[] => section.children.flatMap((h) => (h.type === '' ? h.children : [h])).filter((c) => CONTROL_TYPES.has(c.type));

// ------------------------------------------------------------------------------------------------ eventos


interface ObjCtx {
  /** Nombre del módulo de código de este objeto (`Form_Clientes`) si lo tiene. */
  prefix: string;
  /** Procedimientos de evento que tiene el código (`btnGuardar_Click`). */
  procs: Set<string>;
  note: (msg: string) => void;
}

/** Lo que hace un evento: el procedimiento del código del objeto, una función `=F()`, una macro o una macro incrustada. */
function handler(n: TextNode, eventProp: string, ctlName: string, ctx: ObjCtx): Handler | undefined {
  const v = prop(n, eventProp)?.trim();
  if (!v) return undefined;
  if (v === '[Event Procedure]') {
    const evName = eventProp.replace(/^(On|After|Before)/, (m) => (m === 'On' ? '' : m));
    const proc = `${ctlName}_${evName}`;
    return ctx.procs.has(proc) ? { kind: 'proc', name: `${ctx.prefix}_${proc}` } : undefined;
  }
  if (v === '[Embedded Macro]') {
    const em = prop(n, `${eventProp}EmMacro`);
    if (!em) return undefined;
    const xml = em.includes('<UserInterfaceMacro') ? em.slice(em.indexOf('<?xml') >= 0 ? em.indexOf('<?xml') : em.indexOf('<UserInterfaceMacro')) : '';
    const imp = xml ? macroFromXml(xml) : macroFromText(em);
    for (const u of imp.unsupported) ctx.note(`${ctlName || 'Formulario'}: la macro incrustada usa «${u}», que Nova no tiene.`);
    return { kind: 'embedded', name: `${ctlName}_${eventProp}`, macro: imp.macro };
  }
  if (v.startsWith('=')) return { kind: 'proc', name: v.slice(1).trim() };
  return { kind: 'macro', name: v };
}

// ------------------------------------------------------------------------------------------------ origen de datos

/** La primera tabla del FROM de un SELECT (la principal), o null. */
function firstTable(sql: string): string | null {
  const m = /\bFROM\s+\(*\s*\[?([^\]\s,()]+)\]?/i.exec(sql);
  return m ? m[1]!.replace(/^.*\./, '') : null;
}
const isSelect = (s: string) => /^\s*SELECT\b/i.test(s) || /^\s*TABLE\b/i.test(s);

// ------------------------------------------------------------------------------------------------ formularios

let counter = 0;
const newId = () => `a${Date.now().toString(36)}${(counter++).toString(36)}`;

interface FormEnv {
  db: BaseDb;
  /** La tabla de cada formulario (para los subformularios `Form.Nombre`). */
  formTables: Map<string, string | null>;
}

function comboSource(n: TextNode, env: FormEnv, note: (m: string) => void, name: string): ComboSource {
  const type = (prop(n, 'RowSourceType') ?? 'Table/Query').toLowerCase();
  const src = prop(n, 'RowSource') ?? '';
  const bound = Math.max(1, Number(prop(n, 'BoundColumn') ?? 1) || 1);
  const cols = Math.max(1, Number(prop(n, 'ColumnCount') ?? 1) || 1);
  if (type.startsWith('value')) {
    const items = src.split(';').map((s) => s.trim().replace(/^"|"$/g, ''));
    if (cols > 1) note(`${name}: la lista de valores tiene ${cols} columnas; se usa solo la columna enlazada (${bound}).`);
    return { kind: 'values', values: items.filter((_, i) => i % cols === bound - 1).filter((v) => v !== '') };
  }
  const tables = env.db.tableNames();
  const byName = tables.find((t) => t.toLowerCase() === src.trim().replace(/^\[|\]$/g, '').toLowerCase());
  if (byName) {
    const pcols = env.db.columns(byName);
    const key = pcols.find((c) => c.primaryKey)?.name ?? pcols[0]?.name ?? '';
    return { kind: 'table', table: byName, valueField: key, displayField: pcols.find((c) => !c.primaryKey && /TEXT|CHAR/i.test(c.type))?.name ?? key };
  }
  const m = /^\s*SELECT\s+(?:DISTINCT(?:ROW)?\s+)?(.+?)\s+FROM\s+\[?([^\]\s,;()]+)\]?/is.exec(src);
  if (m) {
    const t = tables.find((x) => x.toLowerCase() === m[2]!.toLowerCase());
    const cs = m[1]!.split(',').map((c) => fieldName(c.replace(/\s+AS\s+.*$/i, '')));
    if (t && cs.length) {
      if (/\bWHERE\b/i.test(src)) note(`${name}: la lista tiene una condición WHERE que Nova no aplica a las listas.`);
      const value = cs[Math.min(bound, cs.length) - 1]!;
      const display = cs.find((c) => c.toLowerCase() !== value.toLowerCase()) ?? value;
      return { kind: 'table', table: t, valueField: value, displayField: display };
    }
  }
  note(`${name}: el origen de la lista («${src.slice(0, 60)}») no se pudo traducir; queda sin valores.`);
  return { kind: 'values', values: [] };
}

function convertControl(n0: TextNode, p: Parsed, ox: number, oy: number, env: FormEnv, ctx: ObjCtx, tab?: { id: string; page: number }): FormControl[] {
  const n = withTemplate(n0, p.templates);
  const name = prop(n, 'Name') ?? '';
  const x = ox + px(prop(n, 'Left'));
  const y = oy + px(prop(n, 'Top'));
  const w = px(prop(n, 'Width'), 120);
  const h = px(prop(n, 'Height'), 24);
  const id = newId();
  const common: Record<string, unknown> = { id, name, x, y, w, h };
  if (tab) common.tab = tab;
  if (!flag(n, 'Visible', true)) common.visible = false;
  if (!flag(n, 'Enabled', true)) common.enabled = false;
  if (flag(n, 'Locked', false)) common.locked = true;
  if (!flag(n, 'TabStop', true)) common.tabStop = false;
  const tip = prop(n, 'ControlTipText');
  if (tip) common.tip = tip;
  const dv = prop(n, 'DefaultValue');
  if (dv) common.defaultValue = dv;
  const on: Record<string, Handler> = {};
  const evMap: Record<string, string> = { OnClick: 'click', OnDblClick: 'dblClick', OnGotFocus: 'gotFocus', OnLostFocus: 'lostFocus', OnChange: 'change' };
  for (const [k, v] of Object.entries(evMap)) {
    const hd = handler(n, k, name, ctx);
    if (hd) on[v] = hd;
  }
  if (Object.keys(on).length) common.on = on;
  const after = handler(n, 'AfterUpdate', name, ctx);
  const make = (body: ControlBody): FormControl => ({ ...common, ...body }) as FormControl;
  const src = prop(n, 'ControlSource')?.trim() ?? '';
  const bold = Number(prop(n, 'FontWeight') ?? 400) >= 700;
  switch (n.type) {
    case 'Label': {
      const addr = prop(n, 'HyperlinkAddress');
      if (addr || flag(n, 'IsHyperlink', false)) return [make({ type: 'hyperlink', text: prop(n, 'Caption') ?? '', url: addr ?? '' })];
      return [make({ type: 'label', text: prop(n, 'Caption') ?? '', ...(bold ? { bold: true } : {}), ...(ptToPx(prop(n, 'FontSize')) ? { size: ptToPx(prop(n, 'FontSize')) } : {}) })];
    }
    case 'TextBox': {
      if (src.startsWith('=')) return [make({ type: 'text', field: '', calc: src.slice(1) })];
      if (!src) return [make({ type: 'text', field: '', readOnly: true })];
      return [make({ type: 'text', field: fieldName(src), ...(h > 48 ? { multiline: true } : {}), ...(after ? { afterUpdate: after } : {}) })];
    }
    case 'CheckBox':
    case 'ToggleButton':
      return [make({ type: 'check', field: fieldName(src), ...(n.type === 'ToggleButton' && prop(n, 'Caption') ? { caption: prop(n, 'Caption') } : { caption: '' }), ...(after ? { afterUpdate: after } : {}) })];
    case 'ComboBox':
      return [make({ type: 'combo', field: fieldName(src), source: comboSource(n, env, ctx.note, name), limitToList: flag(n, 'LimitToList', false), ...(after ? { afterUpdate: after } : {}) })];
    case 'ListBox':
      return [make({ type: 'list', field: fieldName(src), source: comboSource(n, env, ctx.note, name), ...(after ? { afterUpdate: after } : {}) })];
    case 'CommandButton': {
      const handlerOnClick = on.click;
      const { click: _c, ...rest } = on;
      void _c;
      const c = make({ type: 'button', caption: prop(n, 'Caption') ?? '', action: 'run', ...(handlerOnClick ? { handler: handlerOnClick } : {}) });
      if (Object.keys(rest).length) (c as { on?: unknown }).on = rest;
      else delete (c as { on?: unknown }).on;
      return [c];
    }
    case 'Subform': {
      const so = (prop(n, 'SourceObject') ?? '').trim();
      let table: string | null = null;
      if (/^Table\./i.test(so)) table = so.slice(6);
      else if (/^Query\./i.test(so)) table = null;
      else {
        const f = so.replace(/^Form\./i, '');
        table = env.formTables.get(f) ?? null;
      }
      const t = table ? env.db.tableNames().find((x) => x.toLowerCase() === table!.toLowerCase()) : undefined;
      if (!t) {
        ctx.note(`${name}: el subformulario («${so}») no se basa en una tabla; no se importa.`);
        return [];
      }
      const kids = (prop(n, 'LinkChildFields') ?? '').split(';').map(fieldName).filter(Boolean);
      const pars = (prop(n, 'LinkMasterFields') ?? '').split(';').map(fieldName).filter(Boolean);
      if (!kids.length || !pars.length) ctx.note(`${name}: el subformulario no tiene campos vinculados.`);
      const extra = kids.slice(1).map((c, i) => ({ child: c, parent: pars[i + 1] ?? pars[0]! }));
      return [make({ type: 'subform', table: t, childField: kids[0] ?? '', parentField: pars[0] ?? '', ...(extra.length ? { extraLinks: extra } : {}) })];
    }
    case 'OptionGroup': {
      const btns = n.children.flatMap((c) => (c.type === '' ? c.children : [c]));
      const labels = btns.filter((c) => c.type === 'Label');
      const options = btns
        .filter((c) => c.type === 'OptionButton' || c.type === 'ToggleButton' || c.type === 'CheckBox')
        .map((c, i) => {
          const lbl = labels.find((l) => (prop(l, 'Name') ?? '') === (prop(c, 'LabelName') ?? '\u0000')) ?? labels[i];
          return { label: prop(c, 'Caption') ?? prop(lbl ?? c, 'Caption') ?? `Opción ${i + 1}`, value: prop(c, 'OptionValue') ?? String(i + 1) };
        });
      return [make({ type: 'option', field: fieldName(src), options, ...(after ? { afterUpdate: after } : {}) })];
    }
    case 'Tab':
    case 'TabCtl': {
      const pages = n.children.flatMap((c) => (c.type === '' ? c.children : [c])).filter((c) => c.type === 'Page');
      const out: FormControl[] = [make({ type: 'tabs', pages: pages.map((pg, i) => prop(pg, 'Caption') ?? prop(pg, 'Name') ?? `Página ${i + 1}`) })];
      pages.forEach((pg, i) => {
        for (const c of controlsOf(pg)) out.push(...convertControl(c, p, ox, oy, env, ctx, { id, page: i }));
      });
      return out;
    }
    case 'Line':
      return [make({ type: 'line', ...(color(prop(n, 'BorderColor')) ? { color: color(prop(n, 'BorderColor')) } : {}) })];
    case 'Rectangle':
      return [make({ type: 'rect', ...(color(prop(n, 'BackColor')) && Number(prop(n, 'BackStyle') ?? 1) ? { fill: color(prop(n, 'BackColor')) } : {}), ...(color(prop(n, 'BorderColor')) ? { border: color(prop(n, 'BorderColor')) } : {}) })];
    case 'Attachment':
      return [make({ type: 'attachment', field: fieldName(src) })];
    case 'Image':
      ctx.note(`${name || 'Imagen'}: las imágenes incrustadas no se importan.`);
      return [];
    case 'EmptyCell':
    case 'PageBreak':
      return [];
    default:
      ctx.note(`${name || n.type}: un control de tipo ${n.type} no tiene equivalente en Nova.`);
      return [];
  }
}

/** Código de un formulario o informe: sin los `Attribute`, con los procedimientos de evento renombrados con el prefijo del objeto. */
function renamedCode(code: string, prefix: string): { code: string; procs: Set<string> } {
  const procs = new Set<string>();
  const body = code.split(/\r?\n/).filter((l) => !/^Attribute\s/i.test(l)).join('\r\n');
  const decl = /^\s*(?:(?:Public|Private|Friend)\s+)?(?:Static\s+)?(?:Sub|Function)\s+(\w+)_(\w+)\s*\(/gim;
  let m: RegExpExecArray | null;
  const events = /^(Click|DblClick|GotFocus|LostFocus|Change|AfterUpdate|BeforeUpdate|Open|Load|Current|Close|Timer|Activate|Deactivate|Unload|Resize|Format|Print|Retreat|NoData|Page|Error|Dirty|Undo|Enter|Exit|KeyDown|KeyUp|KeyPress|MouseDown|MouseUp|MouseMove|Filter|ApplyFilter|Delete|AfterInsert|BeforeInsert|BeforeDelConfirm|AfterDelConfirm)$/i;
  while ((m = decl.exec(body))) if (events.test(m[2]!)) procs.add(`${m[1]}_${m[2]}`);
  let out = body;
  for (const pr of procs) out = out.replace(new RegExp(`\\b${pr}\\b`, 'g'), `${prefix}_${pr}`);
  return { code: out, procs };
}

function viewOf(n: TextNode): 'single' | 'continuous' | 'datasheet' | 'split' {
  // Access no escribe la vista por defecto del formato, que es «formularios continuos»
  const v = Number(prop(n, 'DefaultView') ?? 1);
  return v === 1 ? 'continuous' : v === 2 ? 'datasheet' : v === 5 ? 'split' : 'single';
}

/** Un formulario de Access como formulario de Nova. */
export function convertForm(name: string, text: string, env: FormEnv, notes: (m: string) => void): { def: FormDef; code?: { module: string; code: string } } {
  const p = parseObject(text);
  const prefix = `Form_${safeName(name)}`;
  const rc = renamedCode(p.code, prefix);
  const ctx: ObjCtx = { prefix, procs: rc.procs, note: (m) => notes(m) };
  const rs = (prop(p.root, 'RecordSource') ?? '').trim();
  let table = '';
  if (rs) {
    const tables = env.db.tableNames();
    const direct = tables.find((t) => t.toLowerCase() === rs.replace(/^\[|\]$/g, '').toLowerCase());
    if (direct) table = direct;
    else {
      const sql = isSelect(rs) ? rs : env.db.getObject<{ sql?: string }>('query', rs)?.sql ?? '';
      const first = sql ? firstTable(sql) : null;
      const t = first ? tables.find((x) => x.toLowerCase() === first.toLowerCase()) : undefined;
      if (t) {
        table = t;
        notes(`el formulario se basa en una consulta; se enlazó a su tabla principal «${t}» (los campos de otras tablas no se muestran).`);
      } else notes(`el origen de registros («${rs.slice(0, 60)}») no se pudo traducir a una tabla; el formulario queda sin datos.`);
    }
  } else notes('el formulario no tiene origen de registros.');

  const controls: FormControl[] = [];
  let y = 0;
  const order = ['FormHeader', 'Section', 'FormFooter'];
  for (const kind of order) {
    for (const s of p.sections.filter((x) => x.type === kind)) {
      for (const c of controlsOf(s)) controls.push(...convertControl(c, p, 0, y, env, ctx));
      y += px(prop(s, 'Height'));
    }
  }
  const layout: FormLayout = { width: Math.max(160, px(prop(p.root, 'Width'), 560)), height: Math.max(80, y), controls };
  const cap = prop(p.root, 'Caption');
  if (cap) layout.caption = cap;
  layout.view = viewOf(p.root);
  if (!flag(p.root, 'AllowEdits', true)) layout.allowEdits = false;
  if (!flag(p.root, 'AllowAdditions', true)) layout.allowAdditions = false;
  if (!flag(p.root, 'AllowDeletions', true)) layout.allowDeletions = false;
  if (!flag(p.root, 'NavigationButtons', true)) layout.navButtons = false;
  const filter = prop(p.root, 'Filter');
  if (filter) layout.filter = filter;
  const ob = prop(p.root, 'OrderBy');
  if (ob && flag(p.root, 'OrderByOn', true)) layout.orderBy = ob.split(',').map((s) => ({ field: fieldName(s.replace(/\s+(ASC|DESC)\s*$/i, '')), ...(/\bDESC\s*$/i.test(s) ? { desc: true } : {}) })).filter((o) => o.field);
  const bg = color(prop(p.sections.find((s) => s.type === 'Section') ?? p.root, 'BackColor'));
  if (bg && bg !== '#ffffff') layout.background = bg;
  const ev: NonNullable<FormLayout['events']> = {};
  const open = handler(p.root, 'OnOpen', 'Form', ctx) ?? handler(p.root, 'OnLoad', 'Form', ctx);
  if (open) ev.onOpen = open;
  const cur = handler(p.root, 'OnCurrent', 'Form', ctx);
  if (cur) ev.onCurrent = cur;
  const bu = handler(p.root, 'BeforeUpdate', 'Form', ctx);
  if (bu) ev.beforeUpdate = bu;
  const cl = handler(p.root, 'OnClose', 'Form', ctx);
  if (cl) ev.onClose = cl;
  const tm = handler(p.root, 'OnTimer', 'Form', ctx);
  if (tm) {
    ev.onTimer = tm;
    layout.timerInterval = Math.max(250, Number(prop(p.root, 'TimerInterval') ?? 0) || 250);
  }
  if (Object.keys(ev).length) layout.events = ev;
  return { def: { table, fields: null, layout }, ...(rc.code.trim() ? { code: { module: prefix, code: rc.code } } : {}) };
}

// ------------------------------------------------------------------------------------------------ informes

const REPORT_FORMATS: Record<string, Format> = { currency: 'dec2', fixed: 'dec2', standard: 'dec2', percent: 'percent', 'short date': 'date', 'medium date': 'date', 'long date': 'date', 'general date': 'datetime', 'short time': 'datetime', 'long time': 'datetime' };

function reportControl(n0: TextNode, p: Parsed, band: Band, oy: number, ctx: ObjCtx, env: FormEnv): ReportControl[] {
  const n = withTemplate(n0, p.templates);
  const name = prop(n, 'Name') ?? '';
  const x = px(prop(n, 'Left'));
  const y = oy + px(prop(n, 'Top'));
  const w = px(prop(n, 'Width'), 120);
  const h = px(prop(n, 'Height'), 20);
  const src = prop(n, 'ControlSource')?.trim() ?? '';
  const ta = Number(prop(n, 'TextAlign') ?? 0);
  const style: Record<string, unknown> = {};
  if (Number(prop(n, 'FontWeight') ?? 400) >= 700) style.bold = true;
  if (flag(n, 'FontItalic', false)) style.italic = true;
  const size = ptToPx(prop(n, 'FontSize'));
  if (size && size !== 15) style.size = size;
  const fc = color(prop(n, 'ForeColor'));
  if (fc && fc !== '#000000') style.color = fc;
  if (ta === 1) style.align = 'left';
  else if (ta === 2) style.align = 'center';
  else if (ta === 3) style.align = 'right';
  const fmt = REPORT_FORMATS[(prop(n, 'Format') ?? '').toLowerCase()];
  if (fmt) style.format = fmt;
  if (flag(n, 'CanGrow', false)) style.canGrow = true;
  if (flag(n, 'HideDuplicates', false)) style.hideDup = true;
  const rs = Number(prop(n, 'RunningSum') ?? 0);
  if (rs === 1) style.running = 'group';
  else if (rs === 2) style.running = 'all';
  const base = { id: newId(), name, band: band.id, x, y, w, h, ...style };
  switch (n.type) {
    case 'Label':
      return [{ ...base, type: 'label', text: prop(n, 'Caption') ?? '' } as ReportControl];
    case 'TextBox': {
      if (!src) return [];
      if (src.startsWith('=')) {
        const ex = src.slice(1).trim();
        // «Página » & [Page] & « de » & [Pages]
        if (/\[Page\]|\[Pages\]/.test(ex) && /^("([^"]|"")*"|\[Pages?\])(\s*&\s*("([^"]|"")*"|\[Pages?\]))*$/.test(ex)) {
          const text = ex.split(/\s*&\s*/).map((t) => (t.startsWith('"') ? t.slice(1, -1).replace(/""/g, '"') : t)).join('');
          return [{ ...base, type: 'pageNumber', text } as ReportControl];
        }
        return [{ ...base, type: 'calc', expr: src } as ReportControl];
      }
      return [{ ...base, type: 'field', field: fieldName(src) } as ReportControl];
    }
    case 'Line':
      return [{ ...base, type: 'line' } as ReportControl];
    case 'Rectangle':
      return [{ ...base, type: 'rect' } as ReportControl];
    case 'Subform': {
      const so = (prop(n, 'SourceObject') ?? '').trim();
      const f = so.replace(/^(Report|Form|Table)\./i, '');
      const table = /^Table\./i.test(so) ? f : env.formTables.get(f) ?? null;
      const t = table ? env.db.tableNames().find((x) => x.toLowerCase() === table.toLowerCase()) : undefined;
      const kid = fieldName((prop(n, 'LinkChildFields') ?? '').split(';')[0] ?? '');
      const par = fieldName((prop(n, 'LinkMasterFields') ?? '').split(';')[0] ?? '');
      if (!t) {
        ctx.note(`${name}: el subinforme («${so}») no se basa en una tabla; no se importa.`);
        return [];
      }
      return [{ ...base, type: 'subreport', table: t, childField: kid, parentField: par, rowHeight: 18 } as ReportControl];
    }
    case 'Image':
      ctx.note(`${name || 'Imagen'}: las imágenes incrustadas no se importan.`);
      return [];
    case 'EmptyCell':
    case 'PageBreak':
      return [];
    default:
      ctx.note(`${name || n.type}: un control de tipo ${n.type} no tiene equivalente en Nova.`);
      return [];
  }
}

const BAND_OF: Record<string, BandKind> = { FormHeader: 'reportHeader', PageHeader: 'pageHeader', Section: 'detail', PageFooter: 'pageFooter', FormFooter: 'reportFooter', BreakHeader: 'groupHeader', BreakFooter: 'groupFooter' };

/** Un informe de Access como informe de Nova (con el diseño libre por bandas). */
export function convertReport(name: string, text: string, env: FormEnv, notes: (m: string) => void): { def: ReportDef; query?: { name: string; sql: string }; code?: { module: string; code: string } } {
  const p = parseObject(text);
  const prefix = `Report_${safeName(name)}`;
  const rc = renamedCode(p.code, prefix);
  const ctx: ObjCtx = { prefix, procs: rc.procs, note: (m) => notes(m) };
  const rs = (prop(p.root, 'RecordSource') ?? '').trim();
  const tables = env.db.tableNames();
  let source: ReportDef['source'] = { kind: 'table', name: '' };
  let query: { name: string; sql: string } | undefined;
  if (rs) {
    const direct = tables.find((t) => t.toLowerCase() === rs.replace(/^\[|\]$/g, '').toLowerCase());
    if (direct) source = { kind: 'table', name: direct };
    else if (isSelect(rs)) {
      query = { name: `Origen de ${name}`, sql: rs.replace(/;\s*$/, '') };
      source = { kind: 'query', name: query.name };
    } else if (env.db.objects('query').some((q) => q.toLowerCase() === rs.toLowerCase())) source = { kind: 'query', name: env.db.objects('query').find((q) => q.toLowerCase() === rs.toLowerCase())! };
    else notes(`el origen de registros («${rs.slice(0, 60)}») no existe; el informe queda sin datos.`);
  } else notes('el informe no tiene origen de registros.');

  const base = defaultReportLayout([], {});
  const layout: ReportLayout = { ...base, bands: [], groups: [], controls: [] };
  const width = px(prop(p.root, 'Width'), 0);
  layout.landscape = width > 700;
  const levelsDef = p.levels;
  layout.groups = levelsDef
    .filter((l) => flag(l, 'GroupHeader', false) || flag(l, 'GroupFooter', false) || prop(l, 'ControlSource'))
    .map((l) => {
      const gon = Number(prop(l, 'GroupOn') ?? 0);
      const iv = Number(prop(l, 'GroupInterval') ?? 1) || 1;
      // GroupOn de Access: 0 cada valor, 1 prefijo (texto) o intervalo (números), 2 año, 3 trimestre, 4 mes, 5 semana, 6 día, 7 hora, 8 minuto
      const dateLike = gon === 2 ? 4 : gon === 4 ? 7 : gon === 6 ? 10 : 0;
      return { field: fieldName(prop(l, 'ControlSource') ?? ''), ...(flag(l, 'SortOrder', false) ? { desc: true } : {}), ...(flag(l, 'KeepTogether', false) ? { keepTogether: true } : {}), ...(gon === 1 ? { prefix: iv } : dateLike ? { prefix: dateLike } : {}) };
    });
  if (levelsDef.some((l) => Number(prop(l, 'GroupOn') ?? 0) > 1 && ![2, 4, 6].includes(Number(prop(l, 'GroupOn') ?? 0)))) notes('un grupo se agrupa por un intervalo (trimestre, semana, hora…) que Nova no tiene; se agrupa por el valor.');
  const headers = p.sections.filter((s) => s.type === 'BreakHeader');
  const footerList = p.sections.filter((s) => s.type === 'BreakFooter');
  const level = new Map<TextNode, number>();
  headers.forEach((h, i) => level.set(h, i));
  // en el archivo los pies van del más interno al más externo
  footerList.forEach((f, i) => level.set(f, footerList.length - 1 - i));
  const footers = footerList;
  const of = (t: string) => p.sections.filter((x) => x.type === t);
  // cabeceras de grupo del más externo al más interno; pies del más interno al más externo
  const final = [...of('FormHeader'), ...of('PageHeader'), ...headers, ...of('Section'), ...footers, ...of('PageFooter'), ...of('FormFooter')];
  for (const s of final) {
    const kind = BAND_OF[s.type]!;
    const band: Band = { id: newId(), kind, height: px(prop(s, 'Height'), 24), ...(kind === 'groupHeader' || kind === 'groupFooter' ? { level: level.get(s) ?? 0 } : {}), ...(flag(s, 'CanShrink', false) ? { canShrink: true } : {}) };
    layout.bands.push(band);
    for (const c of controlsOf(s)) layout.controls.push(...reportControl(c, p, band, 0, ctx, env));
  }
  if (!layout.bands.some((b) => b.kind === 'detail')) layout.bands.push({ id: newId(), kind: 'detail', height: 24 });
  const ob = prop(p.root, 'OrderBy');
  if (ob && flag(p.root, 'OrderByOn', true)) layout.sort = ob.split(',').map((s) => ({ field: fieldName(s.replace(/\s+(ASC|DESC)\s*$/i, '')), ...(/\bDESC\s*$/i.test(s) ? { desc: true } : {}) })).filter((o) => o.field);
  const filter = prop(p.root, 'Filter');
  if (filter && flag(p.root, 'FilterOn', true)) layout.filter = filter;
  if (prop(p.root, 'OnNoData')) notes('el evento «Sin datos» del informe no se importa.');
  const def: ReportDef = { source, title: prop(p.root, 'Caption') ?? name, columns: [], groupBy: null, sums: [], landscape: layout.landscape, layout };
  return { def, ...(query ? { query } : {}), ...(rc.code.trim() ? { code: { module: prefix, code: rc.code } } : {}) };
}

// ------------------------------------------------------------------------------------------------ todo junto

/** Comprueba que el código se lee; si no, dice por qué (se guarda igual: la persona puede arreglarlo en el editor). */
function compileProblem(name: string, code: string): string | null {
  try {
    parseModule(name, code);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Guarda en `db` los objetos extraídos de Access, convertidos. */
export function importAccessObjects(db: BaseDb, ex: ExtractedObjects): AccessObjectsReport {
  const rep: AccessObjectsReport = { forms: 0, reports: 0, macros: 0, modules: 0, notes: [], failed: [] };
  const note = (who: string) => (m: string) => rep.notes.push(`${who}: ${m}`);
  const saveCode = (who: string, code?: { module: string; code: string }) => {
    if (!code) return;
    db.saveObject('module', code.module, { code: code.code });
    rep.modules++;
    const bad = compileProblem(code.module, code.code);
    if (bad) rep.notes.push(`Código de ${who}: ${bad}`);
  };

  // las tablas de los formularios, para los subformularios
  const formTables = new Map<string, string | null>();
  for (const [name, text] of Object.entries(ex.forms)) {
    try {
      const rs = (prop(parseObject(text).root, 'RecordSource') ?? '').trim();
      const t = db.tableNames().find((x) => x.toLowerCase() === rs.replace(/^\[|\]$/g, '').toLowerCase());
      formTables.set(name, t ?? (isSelect(rs) ? firstTable(rs) : null));
    } catch {
      formTables.set(name, null);
    }
  }
  const env: FormEnv = { db, formTables };

  for (const [name, text] of Object.entries(ex.modules)) {
    const code = text.replace(/^Attribute\s.*$/gim, '').replace(/^\s*\r?\n/, '');
    const isClass = /^\s*Attribute\s+VB_Creatable/im.test(text) || /^\s*VERSION 1\.0 CLASS/im.test(text);
    db.saveObject('module', name, { code, ...(isClass ? { kind: 'class' } : {}) });
    rep.modules++;
    const bad = compileProblem(name, code);
    if (bad) rep.notes.push(`Módulo «${name}»: ${bad}`);
  }
  for (const [name, text] of Object.entries(ex.forms)) {
    try {
      const r = convertForm(name, text, env, note(`Formulario «${name}»`));
      db.saveObject('form', name, r.def);
      rep.forms++;
      saveCode(`formulario «${name}»`, r.code);
    } catch (e) {
      rep.failed.push(`Formulario «${name}»: ${(e as Error).message}`);
    }
  }
  for (const [name, text] of Object.entries(ex.reports)) {
    try {
      const r = convertReport(name, text, env, note(`Informe «${name}»`));
      if (r.query) db.saveObject('query', r.query.name, { mode: 'sql', sql: r.query.sql, design: newDesign() });
      db.saveObject('report', name, r.def);
      rep.reports++;
      saveCode(`informe «${name}»`, r.code);
    } catch (e) {
      rep.failed.push(`Informe «${name}»: ${(e as Error).message}`);
    }
  }
  for (const [name, text] of Object.entries(ex.macros)) {
    try {
      const r = macroFromText(text);
      if (name.toLowerCase() === 'autoexec') rep.notes.push('Macro «AutoExec»: se importó, pero Nova no la ejecuta al abrir (la ejecución al inicio es de la fase 7).');
      for (const u of new Set(r.unsupported)) rep.notes.push(`Macro «${name}»: la acción «${u}» no existe en Nova; quedó como comentario.`);
      db.saveObject('macro', name, r.macro);
      rep.macros++;
    } catch (e) {
      rep.failed.push(`Macro «${name}»: ${(e as Error).message}`);
    }
  }
  for (const e of ex.errors) rep.failed.push(e);
  return rep;
}
