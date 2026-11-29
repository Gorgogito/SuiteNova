import { numberOf } from './values';
import { newId, type Diagram, type Page, type Shape } from './model';
import { addItems } from './ops';
import { createShape } from './ops';
import { stencilOf } from './stencils';
import { toUnit, unitOf } from './units';

/*
 * Reports on the shapes of a drawing: what there is, with its data, grouped and added up.
 */

/** The columns every shape has; any other column is the name of a data field. */
export const REPORT_BUILTINS = ['@page', '@text', '@shape', '@width', '@height'] as const;

export const BUILTIN_NAMES: Record<(typeof REPORT_BUILTINS)[number], string> = { '@page': 'Página', '@text': 'Texto', '@shape': 'Forma', '@width': 'Ancho', '@height': 'Alto' };

export interface ReportSpec {
  /** Only this page; all but the backgrounds when none. */
  pageId?: string;
  columns: string[];
  /** The shapes with the same value of this column go together. */
  groupBy?: string;
  /** Columns whose numbers are added up. */
  sum?: string[];
  /** Only shapes that carry data. */
  onlyData?: boolean;
}

export interface ReportGroup {
  value: string;
  rows: string[][];
  count: number;
  /** One for each summed column. */
  sums: number[];
}

export interface Report {
  columns: string[];
  /** The summed columns, among `columns` or not. */
  sum: string[];
  groups: ReportGroup[];
  grouped: boolean;
  count: number;
  sums: number[];
}

const counted = (s: Shape): boolean => !s.deco && !s.container;
const pagesOf = (d: Diagram, pageId?: string): Page[] => (pageId ? d.pages.filter((p) => p.id === pageId) : d.pages.filter((p) => !p.isBackground));

/** The names of the data fields of the shapes, in the order they appear. */
export function dataFieldNames(d: Diagram, pageId?: string): string[] {
  const names: string[] = [];
  for (const p of pagesOf(d, pageId)) for (const s of p.shapes) for (const f of s.data ?? []) if (!names.some((n) => n.toLowerCase() === f.name.toLowerCase())) names.push(f.name);
  return names;
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

function cellOf(column: string, s: Shape, p: Page, say: (x: string) => string): string {
  switch (column) {
    case '@page':
      return p.name;
    case '@text':
      return s.text.replace(/\s*\n\s*/g, ' ');
    case '@shape':
      return say(stencilOf(s.stencil).name);
    case '@width':
    case '@height': {
      const v = round(toUnit(p, column === '@width' ? s.w : s.h));
      return unitOf(p) === 'px' ? String(Math.round(v)) : `${v} ${unitOf(p)}`;
    }
    default:
      return s.data?.find((f) => f.name.toLowerCase() === column.toLowerCase())?.value ?? '';
  }
}

export function shapeReport(d: Diagram, spec: ReportSpec, say: (x: string) => string = (x) => x): Report {
  const sum = spec.sum ?? [];
  const groups = new Map<string, ReportGroup>();
  const total: ReportGroup = { value: '', rows: [], count: 0, sums: sum.map(() => 0) };
  for (const p of pagesOf(d, spec.pageId)) {
    for (const s of p.shapes) {
      if (!counted(s) || (spec.onlyData && !s.data?.length)) continue;
      const value = spec.groupBy ? cellOf(spec.groupBy, s, p, say) : '';
      let g = groups.get(value);
      if (!g) groups.set(value, (g = { value, rows: [], count: 0, sums: sum.map(() => 0) }));
      const row = spec.columns.map((c) => cellOf(c, s, p, say));
      g.rows.push(row);
      g.count++;
      total.count++;
      sum.forEach((c, i) => {
        const text = cellOf(c, s, p, say);
        const n = numberOf(c === '@width' || c === '@height' ? text.split(' ')[0]! : text) ?? 0;
        g!.sums[i] = round(g!.sums[i]! + n);
        total.sums[i] = round(total.sums[i]! + n);
      });
    }
  }
  const list = [...groups.values()];
  if (spec.groupBy) list.sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true }));
  return { columns: spec.columns, sum, groups: list, grouped: !!spec.groupBy, count: total.count, sums: total.sums };
}

export interface ReportTable {
  columns: string[];
  rows: string[][];
  /** The rows (by number) that are headings or totals. */
  strong: number[];
}

/** The report as one table: each group under its name with its subtotal, and the total at the end. */
export function reportTable(r: Report, say: (x: string) => string = (x) => x): ReportTable {
  const title = (c: string) => (c.startsWith('@') ? say(BUILTIN_NAMES[c as keyof typeof BUILTIN_NAMES]) : c);
  // summed columns that are not shown get one of their own for the totals
  const columns = [...r.columns, ...r.sum.filter((c) => !r.columns.includes(c))];
  if (!columns.length) columns.push('@text');
  const width = columns.length;
  const rows: string[][] = [];
  const strong: number[] = [];
  const line = (cells: string[]) => [...cells, ...Array<string>(Math.max(0, width - cells.length)).fill('')];
  const totals = (label: string, count: number, sums: number[]) => {
    const cells = line([]);
    cells[0] = `${label}: ${count}`;
    r.sum.forEach((c, i) => {
      const at = columns.indexOf(c);
      cells[at] = at === 0 ? `${cells[0]} · Σ ${sums[i]}` : `Σ ${sums[i]}`;
    });
    return cells;
  };
  for (const g of r.groups) {
    if (r.grouped) {
      strong.push(rows.length);
      rows.push(line([g.value || say('(sin valor)')]));
    }
    if (r.columns.length) for (const row of g.rows) rows.push(line(row));
    if (r.grouped) {
      strong.push(rows.length);
      rows.push(totals(say('Subtotal'), g.count, g.sums));
    }
  }
  strong.push(rows.length);
  rows.push(totals(say('Total'), r.count, r.sums));
  return { columns: columns.map(title), rows, strong };
}

export const MAX_TABLE_ROWS = 200;

/** Puts a table on a page as a group of cells; its top left corner at (x, y). */
export function insertTable(page: Page, table: ReportTable, title: string, x: number, y: number): { page: Page; shapes: string[]; left: number } {
  const group = newId('g');
  const rows = table.rows.slice(0, MAX_TABLE_ROWS);
  const widths = table.columns.map((c, i) => Math.min(240, Math.max(60, Math.max(c.length, ...rows.map((r) => (r[i] ?? '').length)) * 7 + 16)));
  const total = widths.reduce((a, b) => a + b, 0);
  const shapes: Shape[] = [];
  const cell = (text: string, cx: number, cy: number, w: number, h: number, bold: boolean, fill: string) => {
    const s = createShape('rect', cx, cy);
    shapes.push({ ...s, w, h, text, group, deco: 'report', style: { ...s.style, fill, stroke: '#8a8886', strokeWidth: 1, shadow: false }, font: { ...s.font, size: 11, bold, align: 'left' }, ...(page.activeLayer ? { layer: page.activeLayer } : {}) });
  };
  cell(title, x, y, total, 26, true, '#d0e0e3');
  let at = x;
  table.columns.forEach((c, i) => {
    cell(c, at, y + 26, widths[i]!, 22, true, '#edebe9');
    at += widths[i]!;
  });
  rows.forEach((r, n) => {
    const top = y + 48 + n * 22;
    const strong = table.strong.includes(n);
    let left = x;
    widths.forEach((w, i) => {
      cell(r[i] ?? '', left, top, w, 22, strong, strong ? '#f3f2f1' : '#ffffff');
      left += w;
    });
  });
  return { page: addItems(page, shapes, [], [{ id: group }]), shapes: shapes.map((s) => s.id), left: table.rows.length - rows.length };
}
