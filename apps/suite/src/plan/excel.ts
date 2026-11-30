/**
 * Taking the project to a spreadsheet and bringing it back.
 *
 * The workbook has a sheet of tasks, one of resources and one of assignments, plus a hidden sheet with the values as they
 * left. On the way back only the cells that were changed are applied, each as if it had been typed in the table of
 * Nova Plan, so dates that were merely carried along do not turn into constraints. Any other spreadsheet (.xlsx or .csv)
 * can be brought in too, telling which column is which.
 */
import { Workbook, isDateFormat, serialFromYMD } from '@suitenova/calc-engine';
import {
  CONSTRAINT_LABEL, dayBasis, reportLayout, dayOfTime, formatDuration, formatPredecessors, freshTask, isEstimated, isSummary, newProject, newResource, nowIn, parseDateTime, parseDuration, parseTable, schedule, setPredecessors, timeOf, updateTask,
  type ConstraintType, type Project, type Report, type Resource, type Schedule, type Task, type Time,
} from '@suitenova/plan-core';
import { readXlsx, writeXlsx } from '@suitenova/xlsx-io';
import { applyCell, isEditable } from './columns';

export type Scope = 'tasks' | 'resources';
type Translate = (s: string) => string;

interface Field {
  id: string;
  label: string;
  /** Other headers that mean the same, in Spanish and English. */
  also: string[];
  width: number;
}

const f = (id: string, label: string, width: number, ...also: string[]): Field => ({ id, label, width, also });

/** The columns of the sheet of tasks, in order. `wbs` and `cost` are only for reading. */
export const TASK_COLUMNS: Field[] = [
  f('key', 'Clave Nova', 12, 'Nova key'),
  f('id', 'Id', 6, 'ID', 'N.º', 'Número', 'Number'),
  f('outline', 'Nivel de esquema', 9, 'Nivel', 'Outline level', 'Level'),
  f('name', 'Nombre de la tarea', 40, 'Nombre', 'Tarea', 'Nombre de tarea', 'Actividad', 'Name', 'Task', 'Task name', 'Activity'),
  f('duration', 'Duración', 11, 'Duration', 'Días', 'Days', 'Time'),
  f('start', 'Comienzo', 17, 'Inicio', 'Fecha de inicio', 'Fecha de comienzo', 'Start', 'Start date'),
  f('finish', 'Fin', 17, 'Final', 'Fecha de fin', 'Fecha final', 'Finish', 'End', 'End date', 'Finish date'),
  f('predecessors', 'Predecesoras', 14, 'Predecessors', 'Dependencias', 'Depende de'),
  f('resources', 'Nombres de los recursos', 24, 'Recursos', 'Responsable', 'Asignado a', 'Resource names', 'Resources', 'Assigned to', 'Owner'),
  f('percent', '% completado', 11, '% compl.', 'Porcentaje completado', 'Avance', '% complete', 'Percent complete', 'Progress'),
  f('work', 'Trabajo (h)', 11, 'Trabajo', 'Horas', 'Work', 'Work (h)', 'Hours'),
  f('cost', 'Costo', 12, 'Coste', 'Cost'),
  f('fixedCost', 'Costo fijo', 11, 'Coste fijo', 'Fixed cost'),
  f('constraint', 'Tipo de restricción', 22, 'Restricción', 'Constraint type', 'Constraint'),
  f('constraintDate', 'Fecha de restricción', 17, 'Constraint date'),
  f('deadline', 'Fecha límite', 17, 'Deadline', 'Due date'),
  f('priority', 'Prioridad', 9, 'Priority'),
  f('manual', 'Programada manualmente', 12, 'Manual', 'Manually scheduled'),
  f('active', 'Activa', 8, 'Active'),
  f('wbs', 'EDT', 8, 'WBS'),
  f('notes', 'Notas', 40, 'Notes', 'Comentarios', 'Comments'),
];
export const RESOURCE_COLUMNS: Field[] = [
  f('key', 'Clave Nova', 12, 'Nova key'),
  f('name', 'Nombre del recurso', 28, 'Nombre', 'Recurso', 'Name', 'Resource', 'Resource name'),
  f('type', 'Tipo', 11, 'Type'),
  f('maxUnits', 'Unidades máximas (%)', 12, 'Unidades máximas', 'Capacidad', 'Max units', 'Max units (%)'),
  f('rate', 'Tasa estándar', 12, 'Tasa', 'Tarifa', 'Costo por hora', 'Standard rate', 'Rate'),
  f('overtimeRate', 'Tasa de horas extra', 12, 'Overtime rate'),
  f('costPerUse', 'Costo por uso', 12, 'Coste por uso', 'Cost per use'),
  f('group', 'Grupo', 16, 'Group'),
  f('email', 'Correo', 26, 'Email', 'E-mail', 'Correo electrónico'),
  f('work', 'Trabajo (h)', 11, 'Work (h)'),
  f('cost', 'Costo', 12, 'Cost'),
];
const READ_ONLY = new Set(['key', 'id', 'cost', 'wbs']);
const DATES = new Set(['start', 'finish', 'constraintDate', 'deadline']);
const MONEY = new Set(['cost', 'fixedCost', 'rate', 'overtimeRate', 'costPerUse']);

export const fieldsFor = (p: Project, scope: Scope): Field[] => [
  ...(scope === 'tasks' ? TASK_COLUMNS : RESOURCE_COLUMNS),
  ...p.customFields.filter((c) => c.target === (scope === 'tasks' ? 'task' : 'resource') && !c.formula).map((c) => f(`custom:${c.id}`, c.name, 14)),
];

// ---------- cells as the text that would be typed ----------

const two = (n: number) => String(n).padStart(2, '0');
/** "02/03/2026 08:00". */
const dateText = (time: Time): string => {
  const d = new Date(time * 60000);
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};
const SERIAL_1970 = serialFromYMD(1970, 1, 1);
const serialOf = (time: Time): number => time / 1440 + SERIAL_1970;
const timeOfSerial = (serial: number): Time => Math.round((serial - SERIAL_1970) * 1440);
const round = (n: number) => Math.round(n * 10000) / 10000;

export interface SourceSheet {
  name: string;
  header: string[];
  /** The text of each cell, as it would be typed. */
  rows: string[][];
  /** The number of each row in the file (1 = first), for the messages. */
  lines: number[];
}

export interface Source {
  sheets: SourceSheet[];
  /** The values as Nova Plan wrote them, by sheet and by the key of the row; null for a file of another origin. */
  base: Record<Scope, Map<string, Record<string, string>>> | null;
}

const BASE_SHEET = '_NovaPlan';

// ---------- writing ----------

type Value = string | number | boolean | { time: Time } | null;

function taskRow(p: Project, s: Schedule, i: number, id: string, tr: Translate): Value {
  const t = p.tasks[i]!;
  const st = s.tasks[i]!;
  const at = (time: Time | null) => (time === null ? null : { time });
  const yes = (v: boolean) => tr(v ? 'Sí' : 'No');
  switch (id) {
    case 'key': return t.id;
    case 'id': return i + 1;
    case 'outline': return t.outline;
    case 'name': return t.name;
    case 'duration': return formatDuration(st.duration, t.elapsed && !st.summary, dayBasis(p, st.summary ? null : t), isEstimated(p, i));
    case 'start': return at(st.start);
    case 'finish': return at(st.finish);
    case 'predecessors': return formatPredecessors(p, t);
    case 'resources':
      return t.assignments
        .flatMap((a) => {
          const r = p.resources.find((x) => x.id === a.resource);
          if (!r) return [];
          return [r.type === 'work' ? (a.units === 1 ? r.name : `${r.name}[${round(a.units * 100)}%]`) : `${r.name}[${round(a.units)}]`];
        })
        .join('; ');
    case 'percent': return Math.round(st.percent);
    case 'work': return round(st.work / 60);
    case 'cost': return round(st.cost);
    case 'fixedCost': return t.fixedCost;
    case 'constraint': return tr(CONSTRAINT_LABEL[t.constraint.type]);
    case 'constraintDate': return at(t.constraint.date);
    case 'deadline': return at(t.deadline);
    case 'priority': return t.priority ?? 500;
    case 'manual': return yes(t.manual);
    case 'active': return yes(!st.inactive);
    case 'wbs': return st.wbs;
    case 'notes': return t.notes;
    default: {
      const def = p.customFields.find((c) => `custom:${c.id}` === id);
      const v = t.custom[id.slice(7)] ?? null;
      if (!def || v === null) return null;
      if (def.type === 'date') return typeof v === 'number' ? { time: v } : null;
      if (def.type === 'duration') return typeof v === 'number' ? formatDuration(v, false, p) : null;
      if (def.type === 'flag') return yes(!!v);
      return v;
    }
  }
}

const TYPE_LABEL: Record<Resource['type'], string> = { work: 'Trabajo', material: 'Material', cost: 'Costo' };

function resourceRow(p: Project, s: Schedule, i: number, id: string, tr: Translate): Value {
  const r = p.resources[i]!;
  const mine = () => s.assignments.filter((a) => a.resource === r.id);
  switch (id) {
    case 'key': return r.id;
    case 'name': return r.name;
    case 'type': return tr(TYPE_LABEL[r.type]);
    case 'maxUnits': return r.type === 'work' ? round(r.maxUnits * 100) : null;
    case 'rate': return r.type === 'cost' ? null : r.rate;
    case 'overtimeRate': return r.type === 'work' ? (r.overtimeRate ?? 0) : null;
    case 'costPerUse': return r.type === 'cost' ? null : r.costPerUse;
    case 'group': return r.group;
    case 'email': return r.email;
    case 'work': return r.type === 'work' ? round(mine().reduce((a, x) => a + x.work, 0) / 60) : null;
    case 'cost': return round(mine().reduce((a, x) => a + x.cost, 0));
    default: {
      const v = r.custom[id.slice(7)] ?? null;
      const def = p.customFields.find((c) => `custom:${c.id}` === id);
      if (!def || v === null) return null;
      if (def.type === 'date') return typeof v === 'number' ? { time: v } : null;
      if (def.type === 'flag') return tr(v ? 'Sí' : 'No');
      return v;
    }
  }
}

const PIXELS = 7;

function writeSheet(wb: Workbook, sheetId: number, columns: { label: string; width: number; numFmt?: string }[], rows: Value[][]): void {
  columns.forEach((c, col) => wb.setValue(sheetId, 0, col, c.label));
  rows.forEach((row, r) =>
    row.forEach((v, col) => {
      if (v === null || v === '') return;
      wb.setValue(sheetId, r + 1, col, typeof v === 'object' ? serialOf(v.time) : v);
    }),
  );
  wb.formatRange(sheetId, { r1: 0, c1: 0, r2: 0, c2: columns.length - 1 }, { bold: true, bg: '#dce6f4' });
  columns.forEach((c, col) => {
    if (c.numFmt && rows.length) wb.formatRange(sheetId, { r1: 1, c1: col, r2: rows.length, c2: col }, { numFmt: c.numFmt });
  });
  wb.editLayout(sheetId, (sheet) => {
    columns.forEach((c, col) => sheet.colWidths.set(col, c.width * PIXELS + 8));
    sheet.freeze = { rows: 1, cols: 0 };
  });
}

/** The workbook of a project. `tr` translates the headers and the words written in the cells. */
export function projectWorkbook(p: Project, tr: Translate = (s) => s): Workbook {
  const s = schedule(p);
  const wb = new Workbook();
  const first = wb.sheets[0]!.id;
  wb.renameSheet(first, tr('Tareas'));
  const columnsOf = (scope: Scope) =>
    fieldsFor(p, scope).map((x) => {
      const custom = x.id.startsWith('custom:') ? p.customFields.find((c) => `custom:${c.id}` === x.id) : undefined;
      const date = DATES.has(x.id) || custom?.type === 'date';
      return { id: x.id, label: custom ? x.label : tr(x.label), width: x.width, numFmt: date ? 'dd/mm/yyyy hh:mm' : MONEY.has(x.id) || custom?.type === 'cost' ? '#,##0.00' : undefined };
    });
  const taskColumns = columnsOf('tasks');
  writeSheet(wb, first, taskColumns, p.tasks.map((_, i) => taskColumns.map((c) => taskRow(p, s, i, c.id, tr))));
  const nameCol = taskColumns.findIndex((c) => c.id === 'name');
  p.tasks.forEach((t, i) => {
    const summary = isSummary(p.tasks, i);
    if (summary) wb.formatRange(first, { r1: i + 1, c1: nameCol, r2: i + 1, c2: nameCol }, { bold: true });
    if (t.outline > 1) wb.formatRange(first, { r1: i + 1, c1: nameCol, r2: i + 1, c2: nameCol }, { indent: t.outline - 1 });
  });
  const resourceColumns = columnsOf('resources');
  writeSheet(wb, wb.addSheet(tr('Recursos')).id, resourceColumns, p.resources.map((_, i) => resourceColumns.map((c) => resourceRow(p, s, i, c.id, tr))));
  writeSheet(
    wb,
    wb.addSheet(tr('Asignaciones')).id,
    [
      { label: tr('Id de la tarea'), width: 10 },
      { label: tr('Nombre de la tarea'), width: 40 },
      { label: tr('Nombre del recurso'), width: 28 },
      { label: tr('Unidades'), width: 10 },
      { label: tr('Trabajo (h)'), width: 11 },
      { label: tr('Costo'), width: 12, numFmt: '#,##0.00' },
      { label: tr('Comienzo'), width: 17, numFmt: 'dd/mm/yyyy hh:mm' },
      { label: tr('Fin'), width: 17, numFmt: 'dd/mm/yyyy hh:mm' },
    ],
    s.assignments.map((a) => {
      const r = p.resources.find((x) => x.id === a.resource)!;
      const st = s.tasks[a.task]!;
      return [a.task + 1, p.tasks[a.task]!.name, r.name, r.type === 'work' ? `${round(a.units * 100)}%` : a.units, r.type === 'work' ? round(a.work / 60) : null, round(a.cost), { time: st.start }, { time: st.finish }];
    }),
  );
  return wb;
}

/** The bytes of the .xlsx, with the hidden record of what was written. */
export async function exportProjectXlsx(p: Project, tr: Translate = (s) => s): Promise<Uint8Array> {
  const wb = projectWorkbook(p, tr);
  const record = baseOf(p, wb);
  const rows: Value[][] = (['tasks', 'resources'] as const).flatMap((scope) => [...record[scope]].flatMap(([key, values]) => Object.entries(values).map(([field, text]) => [scope, key, field, text])));
  writeSheet(wb, wb.addSheet(BASE_SHEET).id, ['scope', 'key', 'field', 'value'].map((label) => ({ label, width: 20 })), rows);
  return writeXlsx(wb, { hidden: [BASE_SHEET] });
}

// ---------- reports ----------

/** A sheet name Excel accepts, different from the ones taken. */
function sheetName(wanted: string, taken: Set<string>): string {
  const clean = wanted.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Hoja';
  let name = clean;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${clean.slice(0, 28)} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}

/** A report as a workbook: the figures and texts on the first sheet, one sheet for each table and for the data of each chart. */
export async function reportWorkbook(r: Report, tr: Translate = (s) => s): Promise<Uint8Array> {
  const wb = new Workbook();
  const taken = new Set<string>();
  const first = wb.sheets[0]!.id;
  wb.renameSheet(first, sheetName(tr(r.title), taken));
  const figures: Value[][] = [];
  const rest: { title: string; columns: string[]; rows: (string | number | null)[][] }[] = [];
  for (const b of reportLayout(r)) {
    if (b.kind === 'text') figures.push([b.text, null]);
    else if (b.kind === 'kpis') figures.push(...r.kpis.slice(b.from, b.to).map((k) => [tr(k.label), k.value]));
    else if (b.kind === 'table') rest.push({ title: tr(r.tables[b.index]!.title), columns: r.tables[b.index]!.columns.map(tr), rows: r.tables[b.index]!.rows });
    else {
      const c = r.charts[b.index]!;
      rest.push({ title: tr(c.title), columns: ['', ...c.series.map((s) => tr(s.name))], rows: c.categories.map((cat, i) => [cat, ...c.series.map((s) => s.data[i] ?? null)]) });
    }
  }
  writeSheet(wb, first, [{ label: tr(r.title), width: 40 }, { label: '', width: 24 }], figures);
  for (const table of rest) {
    const sheet = wb.addSheet(sheetName(table.title, taken));
    writeSheet(wb, sheet.id, table.columns.map((label, i) => ({ label, width: Math.min(50, Math.max(12, label.length + 2, ...table.rows.slice(0, 200).map((row) => String(row[i] ?? '').length + 2))) })), table.rows);
  }
  return writeXlsx(wb);
}

// ---------- reading ----------

/** A cell of a workbook as the text that would be typed in the table. */
function cellString(wb: Workbook, sheetId: number, row: number, col: number): string {
  const v = wb.getValue(sheetId, row, col);
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') {
    const format = wb.getStyle(sheetId, row, col).numFmt;
    if (isDateFormat(format)) return dateText(timeOfSerial(v));
    if (format?.includes('%')) return String(round(v * 100));
    return String(round(v));
  }
  return typeof v === 'string' ? v : '';
}

function sheetSource(wb: Workbook, sheetId: number, name: string): SourceSheet {
  const sheet = wb.sheet(sheetId);
  const width = sheet.maxCol + 1;
  const all: { line: number; cells: string[] }[] = [];
  for (let r = 0; r <= sheet.maxRow; r++) {
    const cells = Array.from({ length: width }, (_, c) => cellString(wb, sheetId, r, c));
    if (cells.some((x) => x.trim())) all.push({ line: r + 1, cells });
  }
  return headed(name, all);
}

/** The header is the first of the top rows that names a task or a resource; failing that, the first row. */
function headed(name: string, all: { line: number; cells: string[] }[]): SourceSheet {
  const names = new Set([...TASK_COLUMNS, ...RESOURCE_COLUMNS].filter((x) => x.id === 'name').flatMap((x) => [x.label, ...x.also]).map(plain));
  const found = all.slice(0, 15).findIndex((r) => r.cells.some((c) => names.has(plain(c))));
  const at = Math.max(0, found);
  const rest = all.slice(at + 1);
  return { name, header: all[at]?.cells.map((c) => c.trim()) ?? [], rows: rest.map((r) => r.cells), lines: rest.map((r) => r.line) };
}

function sourceOf(wb: Workbook): Source {
  const record = wb.sheets.find((s) => s.name === BASE_SHEET);
  let base: Source['base'] = null;
  if (record) {
    base = { tasks: new Map(), resources: new Map() };
    for (let r = 1; r <= record.maxRow; r++) {
      const scope = String(wb.getValue(record.id, r, 0) ?? '');
      const key = String(wb.getValue(record.id, r, 1) ?? '');
      const field = String(wb.getValue(record.id, r, 2) ?? '');
      if ((scope !== 'tasks' && scope !== 'resources') || !key || !field) continue;
      const values = base[scope].get(key) ?? {};
      values[field] = String(wb.getValue(record.id, r, 3) ?? '');
      base[scope].set(key, values);
    }
  }
  return { sheets: wb.sheets.filter((s) => s.name !== BASE_SHEET).map((s) => sheetSource(wb, s.id, s.name)), base };
}

/** What every cell of the project's own workbook says, to know later which ones were changed. */
function baseOf(p: Project, wb: Workbook): Record<Scope, Map<string, Record<string, string>>> {
  const out = { tasks: new Map<string, Record<string, string>>(), resources: new Map<string, Record<string, string>>() };
  (['tasks', 'resources'] as const).forEach((scope, n) => {
    const sheet = wb.sheets[n]!;
    const fields = fieldsFor(p, scope);
    const items = scope === 'tasks' ? p.tasks : p.resources;
    items.forEach((item, i) => out[scope].set(item.id, Object.fromEntries(fields.map((x, c) => [x.id, cellString(wb, sheet.id, i + 1, c)] as const).filter(([id]) => id !== 'key'))));
  });
  return out;
}

/** Tab, semicolon or comma: the one some of the first lines uses most (a title above the table may use none). */
function delimiterOf(text: string): string {
  const lines = text.split('\n', 10);
  const count = (d: string) => Math.max(...lines.map((l) => l.split(d).length - 1));
  return ['\t', ';', ','].sort((a, b) => count(b) - count(a))[0]!;
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const d = delimiterOf(clean);
  if (d === '\t') return parseTable(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === d) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** CSV files come from spreadsheets either in UTF-8 or in the Western encoding of Windows. */
function decode(data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

export async function readSource(data: Uint8Array, fileName: string): Promise<Source> {
  if (/\.(csv|txt|tsv)$/i.test(fileName)) {
    const rows = parseCsv(decode(data)).map((cells, i) => ({ line: i + 1, cells })).filter((r) => r.cells.some((c) => c.trim()));
    return { sheets: [headed(fileName.replace(/\.[^.]+$/, ''), rows)], base: null };
  }
  const { workbook } = await readXlsx(data);
  return sourceOf(workbook);
}

// ---------- which column is which ----------

function plain(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_.()]+/g, ' ').trim();
}

/** The field each header means (null = left out); each field is used once. */
export function guessColumns(p: Project, scope: Scope, header: string[]): (string | null)[] {
  const fields = fieldsFor(p, scope);
  const used = new Set<string>();
  const find = (h: string, exact: boolean) => fields.find((x) => !used.has(x.id) && (exact ? plain(x.label) === h : x.also.some((a) => plain(a) === h)));
  const out: (string | null)[] = header.map(() => null);
  // the headers that say a field by its own name go first, so a looser name does not take its place
  for (const exact of [true, false]) {
    header.forEach((h, i) => {
      if (out[i]) return;
      const found = find(plain(h), exact);
      if (found) {
        out[i] = found.id;
        used.add(found.id);
      }
    });
  }
  return out;
}

/** The sheet that holds the tasks or the resources, if any. */
export function guessSheet(source: Source, scope: Scope): number {
  const wanted = scope === 'tasks' ? ['tareas', 'tasks'] : ['recursos', 'resources'];
  const named = source.sheets.findIndex((s) => wanted.includes(plain(s.name)));
  if (named >= 0) return named;
  if (scope === 'resources') return -1;
  const p = newProject();
  return source.sheets.findIndex((s) => guessColumns(p, 'tasks', s.header).includes('name'));
}

// ---------- bringing it in ----------

export type ImportMode = 'new' | 'append' | 'update';

export interface SheetChoice {
  sheet: number;
  /** The field of each column (null = left out). */
  columns: (string | null)[];
}

export interface ImportPlan {
  mode: ImportMode;
  tasks: SheetChoice | null;
  resources: SheetChoice | null;
  /** Name of the project made in the mode `new`. */
  name?: string;
}

export interface ImportResult {
  project: Project;
  added: number;
  updated: number;
  /** Tasks of the project that are not in the file (they are kept). */
  missing: number;
  resourcesAdded: number;
  resourcesUpdated: number;
  warnings: string[];
}

const MAX_ROWS = 5000;
const YES = /^(s|sí|si|y|yes|true|1|verdadero)$/i;
const CONSTRAINTS = Object.entries(CONSTRAINT_LABEL) as [ConstraintType, string][];

const number = (text: string): number | null => {
  let v = text.replace(/[^\d,.-]/g, '');
  // "1.234,50" and "1,234.50": the last mark is the decimal one
  if (v.includes(',') && v.includes('.')) v = v.lastIndexOf(',') > v.lastIndexOf('.') ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  else v = v.replace(',', '.');
  const n = Number(v);
  return v !== '' && Number.isFinite(n) ? n : null;
};

/** Whether two cells say the same thing, however it is written. */
export function sameCell(p: Project, field: string, a: string, b: string): boolean {
  const x = a.trim();
  const y = b.trim();
  if (x === y) return true;
  if (!x || !y) return false;
  if (DATES.has(field) || p.customFields.some((c) => c.type === 'date' && `custom:${c.id}` === field)) {
    const t = parseDateTime(x, 0);
    const u = parseDateTime(y, 0);
    if (t !== null && u !== null) {
      // a date written without the hour is the same day
      const timed = /\d:\d\d/;
      return timed.test(x) && timed.test(y) ? t === u : dayOfTime(t) === dayOfTime(u);
    }
  }
  if (field === 'duration') {
    const d = parseDuration(x, p);
    const e = parseDuration(y, p);
    if (d && e) return d.minutes === e.minutes && d.elapsed === e.elapsed && !!d.estimated === !!e.estimated;
  }
  if (field === 'predecessors' || field === 'resources') {
    const parts = (s: string) => s.split(/[;,]/).map((q) => q.replace(/\s+/g, '').toLowerCase()).filter(Boolean).sort().join(';');
    return parts(x) === parts(y);
  }
  const n = number(x);
  const m = number(y);
  return n !== null && m !== null && /^[\d\s.,%-]+$/.test(x + y) ? Math.abs(n - m) < 0.00005 : false;
}

interface Incoming {
  line: number;
  values: Record<string, string>;
}

function incoming(source: Source, choice: SheetChoice, warnings: string[], tr: Translate): Incoming[] {
  const sheet = source.sheets[choice.sheet];
  if (!sheet) return [];
  if (sheet.rows.length > MAX_ROWS) warnings.push(tr('La hoja «{name}» tiene más de {n} filas: se han leído las primeras {n}.').replace('{name}', sheet.name).split('{n}').join(String(MAX_ROWS)));
  return sheet.rows.slice(0, MAX_ROWS).map((cells, i) => ({
    line: sheet.lines[i]!,
    values: Object.fromEntries(choice.columns.flatMap((field, c) => (field ? [[field, (cells[c] ?? '').trim()]] : []))),
  }));
}

const resourceType = (text: string): Resource['type'] | null => {
  const v = plain(text);
  return ['trabajo', 'work'].includes(v) ? 'work' : v === 'material' ? 'material' : ['costo', 'coste', 'cost'].includes(v) ? 'cost' : null;
};

function applyResources(start: Project, rows: Incoming[], mode: ImportMode, file: Map<string, Record<string, string>>, base: Map<string, Record<string, string>>, out: ImportResult, tr: Translate): Project {
  let p = start;
  const used = new Set<string>();
  for (const row of rows) {
    const name = row.values.name?.trim();
    if (!name) continue;
    const key = row.values.key ?? '';
    let r = p.resources.find((x) => x.id === key && !used.has(x.id)) ?? p.resources.find((x) => !used.has(x.id) && plain(x.name) === plain(name));
    const isNew = !r;
    if (r && mode === 'append') {
      used.add(r.id);
      continue;
    }
    if (!r) r = newResource(name);
    used.add(r.id);
    const before = r;
    const was = isNew ? {} : (file.get(row.values.key ?? '') ?? base.get(r.id) ?? {});
    // the type goes first: it decides which of the other figures mean something
    const order = Object.keys(row.values).sort((a, b) => Number(b === 'type') - Number(a === 'type'));
    let next: Resource = r;
    for (const field of order) {
      const text = row.values[field]!;
      if (READ_ONLY.has(field) || field === 'work' || (!isNew && sameCell(p, field, text, was[field] ?? ''))) continue;
      if (isNew && !text) continue;
      const bad = (msg: string) => out.warnings.push(`${tr('Recursos')}, ${tr('fila')} ${row.line}: ${tr(msg)} («${text}»)`);
      const amount = () => {
        const n = text ? number(text) : 0;
        if (n === null || n < 0) bad('no es un número válido');
        return n === null || n < 0 ? null : n;
      };
      if (field === 'name') next = { ...next, name: text || next.name };
      else if (field === 'type') {
        const type = resourceType(text);
        if (type) next = { ...next, type };
        else if (text) bad('el tipo es Trabajo, Material o Costo');
      } else if (field === 'group' || field === 'email') next = { ...next, [field]: text };
      else if (field === 'maxUnits') {
        const n = amount();
        if (n !== null && next.type === 'work') next = { ...next, maxUnits: n / 100 };
      } else if (field === 'rate' || field === 'costPerUse' || field === 'overtimeRate') {
        const n = amount();
        if (n !== null && next.type !== 'cost') next = { ...next, [field]: n };
      } else if (field.startsWith('custom:')) {
        const def = p.customFields.find((c) => `custom:${c.id}` === field)!;
        const value = !text ? null : def.type === 'number' || def.type === 'cost' ? number(text) : def.type === 'date' ? parseDateTime(text) : def.type === 'duration' ? (parseDuration(text, p)?.minutes ?? null) : def.type === 'flag' ? YES.test(text) : text;
        if (text && value === null) bad('el valor no es válido');
        else next = { ...next, custom: { ...next.custom, [def.id]: value } };
      }
    }
    if (isNew) {
      p = { ...p, resources: [...p.resources, next] };
      out.resourcesAdded++;
    } else if (JSON.stringify(next) !== JSON.stringify(before)) {
      p = { ...p, resources: p.resources.map((x) => (x.id === next.id ? next : x)) };
      out.resourcesUpdated++;
    }
  }
  return p;
}

interface Target {
  row: Incoming;
  id: string;
  isNew: boolean;
  /** What each cell said when the file was made (or says now). */
  was: Record<string, string>;
}

/** Bring the sheets chosen into the project (or into a new one). Each cell that changes is applied as if typed. */
export function importSheets(current: Project, source: Source, plan: ImportPlan, tr: Translate = (s) => s): ImportResult {
  const out: ImportResult = { project: current, added: 0, updated: 0, missing: 0, resourcesAdded: 0, resourcesUpdated: 0, warnings: [] };
  const rows = plan.tasks ? incoming(source, plan.tasks, out.warnings, tr).filter((r) => (r.values.name ?? '') !== '' || (r.values.duration ?? '') !== '') : [];
  let p = current;
  if (plan.mode === 'new') {
    const starts = rows.flatMap((r) => (r.values.start ? (parseDateTime(r.values.start) ?? []) : []));
    const first = starts.length ? Math.min(...starts) : timeOf(dayOfTime(nowIn(current.timeZone)), 480);
    // the fields of the user go along, so their columns have somewhere to land
    p = { ...newProject(plan.name || tr('Proyecto importado'), timeOf(dayOfTime(first), 480)), currency: current.currency, customFields: current.customFields };
  }
  // what the file said when it was made; for a file of another origin, what the project says now
  const now = plan.mode === 'update' ? baseOf(p, projectWorkbook(p, tr)) : { tasks: new Map<string, Record<string, string>>(), resources: new Map<string, Record<string, string>>() };
  const baseFor = (scope: Scope) => now[scope];
  if (plan.resources) p = applyResources(p, incoming(source, plan.resources, out.warnings, tr), plan.mode, source.base?.resources ?? new Map(), baseFor('resources'), out, tr);

  const base = baseFor('tasks');
  const targets: Target[] = [];
  const used = new Set<string>();
  const original = p.tasks;
  const columns = plan.tasks?.columns ?? [];
  const hasKey = columns.includes('key');
  // keys no task has say that the file comes from another copy of the project: they are of no use then
  const keyed = hasKey && rows.some((row) => original.some((t) => t.id === row.values.key));
  /** The task a row stands for, if the project already has it. */
  const match = (row: Incoming): Task | undefined => {
    if (plan.mode !== 'update') return undefined;
    const free = (t: Task) => !used.has(t.id);
    const key = keyed ? row.values.key : '';
    if (key) return original.find((t) => t.id === key && free(t));
    const name = plain(row.values.name ?? '');
    const at = number(row.values.id ?? '');
    const numbered = at !== null ? original[at - 1] : undefined;
    if (numbered && free(numbered) && plain(numbered.name) === name) return numbered;
    const same = original.filter((t) => free(t) && plain(t.name) === name);
    return same.length === 1 ? same[0] : undefined;
  };

  // ---- the tasks that are new take their place after the one of the row before
  let previous = -1;
  for (const row of rows) {
    const found = match(row);
    if (found) {
      used.add(found.id);
      previous = p.tasks.findIndex((t) => t.id === found.id);
      // what the row said when the file was made; failing that, what the task says now
      targets.push({ row, id: found.id, isNew: false, was: source.base?.tasks.get(row.values.key ?? '') ?? base.get(found.id) ?? {} });
      continue;
    }
    const at = plan.mode === 'update' ? previous + 1 : p.tasks.length;
    const above = p.tasks[at - 1];
    const asked = number(row.values.outline ?? '') ?? above?.outline ?? 1;
    const outline = Math.max(1, Math.min(9, Math.round(asked), (above?.outline ?? 0) + 1));
    const task = freshTask(p, row.values.name ?? '', outline);
    const tasks = [...p.tasks];
    tasks.splice(at, 0, task);
    p = { ...p, tasks };
    previous = at;
    used.add(task.id);
    targets.push({ row, id: task.id, isNew: true, was: {} });
    out.added++;
  }
  if (plan.mode === 'update') out.missing = original.filter((t) => !used.has(t.id)).length;

  const index = (id: string) => p.tasks.findIndex((t) => t.id === id);
  const changed = (x: Target, field: string): string | null => {
    const text = x.row.values[field];
    if (text === undefined) return null;
    if (x.isNew) return text === '' ? null : text;
    return sameCell(current, field, text, x.was[field] ?? '') ? null : text;
  };
  const warn = (x: Target, field: string, message: string) => {
    const label = fieldsFor(p, 'tasks').find((c) => c.id === field)?.label ?? field;
    out.warnings.push(`${tr('Fila')} ${x.row.line}, ${tr(label)}: ${tr(message)}`);
  };
  const type = (x: Target, field: string, text: string) => {
    const i = index(x.id);
    // what a summary shows is worked out from its sub-tasks
    if (i < 0 || !isEditable({ p }, i, field)) return;
    let written = field === 'work' ? text.replace(/\s*h$/i, '') : text;
    // a figure written as "1.234,50" or "1,234.50" is understood too
    if ((field === 'fixedCost' || field === 'percent' || field === 'priority') && number(text) !== null) written = String(number(text));
    const r = applyCell({ p }, i, field, written);
    if ('error' in r) return warn(x, field, r.error);
    p = r.project;
  };
  const each = (fields: string[], act: (x: Target, field: string, text: string) => void = type) => {
    for (const x of targets) {
      for (const field of fields) {
        const text = changed(x, field);
        if (text !== null) act(x, field, text);
      }
    }
  };

  const custom = p.customFields.filter((c) => c.target === 'task').map((c) => `custom:${c.id}`);
  each(['name', 'notes', 'priority', 'manual', 'fixedCost', ...custom]);
  each(['resources']);
  // the length typed holds over what the assignments would give
  each(['duration']);
  each(['work'], (x, field, text) => {
    // a new task already has the work its length and resources give
    if (x.isNew && x.row.values.duration) return;
    type(x, field, text);
  });

  // ---- predecessors: the numbers of the file become the numbers the tasks have now
  const byNumber = new Map(targets.flatMap((x) => (number(x.row.values.id ?? '') !== null ? [[number(x.row.values.id!)!, x.id] as const] : [])));
  const numbered = columns.includes('id');
  each(['predecessors'], (x, field, text) => {
    let missing = '';
    const translated = text
      .split(/([;,])/)
      .map((part) =>
        part.replace(/^(\s*)(\d+)/, (all, space: string, n: string) => {
          const id = numbered ? byNumber.get(Number(n)) : targets[Number(n) - 1]?.id;
          const at = id ? index(id) : -1;
          if (at < 0) {
            // a number that no row of the file has may stand for a task that stayed in the project
            if (plan.mode !== 'update' || !p.tasks[Number(n) - 1]) missing = n;
            return all;
          }
          return `${space}${at + 1}`;
        }),
      )
      .join('');
    if (missing) return warn(x, field, tr('La predecesora {n} no está en el archivo.').replace('{n}', missing));
    const i = index(x.id);
    if (isSummary(p.tasks, i)) return;
    const r = setPredecessors(p, i, translated);
    if (r.error) return warn(x, field, r.error);
    p = r.project;
  });

  // ---- dates and restrictions
  for (const x of targets) {
    const kind = changed(x, 'constraint');
    const when = changed(x, 'constraintDate');
    const i = index(x.id);
    const t = p.tasks[i]!;
    let restricted = false;
    if (!isSummary(p.tasks, i) && (kind !== null || when !== null)) {
      const found = kind === null ? t.constraint.type : CONSTRAINTS.find(([id, label]) => plain(kind) === plain(label) || plain(kind) === plain(tr(label)) || plain(kind) === id)?.[0];
      if (!found) warn(x, 'constraint', 'No se reconoce el tipo de restricción.');
      else {
        const dated = found !== 'asap' && found !== 'alap';
        const text = when ?? x.row.values.constraintDate ?? '';
        const date = dated ? (text ? parseDateTime(text) : t.constraint.date) : null;
        if (dated && date === null) warn(x, 'constraintDate', 'Esa restricción necesita una fecha.');
        else if (found !== t.constraint.type || date !== t.constraint.date) {
          // a new task that says "as soon as possible" says nothing
          if (!(x.isNew && found === 'asap')) {
            p = updateTask(p, x.id, { constraint: { type: found, date } });
            restricted = true;
          }
        }
      }
    }
    const deadline = changed(x, 'deadline');
    if (deadline !== null) type(x, 'deadline', deadline);
    const task = p.tasks[index(x.id)]!;
    if (x.isNew) {
      // a new task keeps its dates when nothing else places it; otherwise the links and restrictions do
      const start = changed(x, 'start');
      const finish = changed(x, 'finish');
      if (task.manual) {
        if (start !== null) type(x, 'start', start);
        if (finish !== null) type(x, 'finish', finish);
      } else if (!restricted && !task.links.length && !isSummary(p.tasks, index(x.id))) {
        if (start !== null) {
          const time = parseDateTime(start);
          const placed = schedule(p).tasks[index(x.id)]!;
          if (time === null) warn(x, 'start', 'No se entiende la fecha.');
          else if (dayOfTime(time) !== dayOfTime(placed.start)) type(x, 'start', start);
        }
        // without a duration, the two dates give the length
        if (finish !== null && !x.row.values.duration) {
          const time = parseDateTime(finish, 1020);
          const s = schedule(p);
          const placed = s.tasks[index(x.id)]!;
          if (time === null) warn(x, 'finish', 'No se entiende la fecha.');
          else if (time > placed.start) {
            const length = s.taskCalendars[index(x.id)]!.workBetween(placed.start, time);
            p = updateTask(p, x.id, { duration: length, estimated: false });
          }
        }
      }
    } else if (!restricted) {
      const start = changed(x, 'start');
      const finish = changed(x, 'finish');
      if (start !== null) type(x, 'start', start);
      if (finish !== null) type(x, 'finish', finish);
    }
  }
  each(['active']);
  each(['percent']);

  const before = new Map(original.map((t) => [t.id, JSON.stringify(t)]));
  out.updated = targets.filter((x) => !x.isNew && JSON.stringify(p.tasks[index(x.id)]) !== before.get(x.id)).length;
  // nothing to add or change: the project stays exactly as it was
  out.project = out.added || out.updated || out.resourcesAdded || out.resourcesUpdated ? p : current;
  out.warnings = [...new Set(out.warnings)];
  return out;
}
