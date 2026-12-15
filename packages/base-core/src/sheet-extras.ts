import { evalExpr, parseExpr } from './expr';

/*
 * What a datasheet adds on top of the rows: conditional formats (a look for the cells that meet a condition), ranges of cells (what is
 * copied, cleared or pasted) and the subdatasheet (the records of a related table under each record). The look and the ranges are
 * decided here, without the screen, so they can be tested and used by any view.
 */

// ------------------------------------------------------------------------------------------------ conditional formats

export const COND_OPS = ['eq', 'ne', 'gt', 'lt', 'ge', 'le', 'between', 'notbetween', 'contains', 'notcontains', 'begins', 'notbegins', 'ends', 'notends', 'blank', 'notblank'] as const;
export type CondOp = (typeof COND_OPS)[number];

export interface CondStyle {
  bg?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/**
 * One rule of a datasheet. A rule of kind `value` compares the value of `field` (as Access does with «El valor del campo es»); one of
 * kind `expr` is true when an expression over the fields of the record is (`[Saldo] < 0 And [Estado] = "Abierto"`). The look goes to the
 * cell of `field`, or to the whole record when `whole` is set.
 */
export interface SheetRule extends CondStyle {
  field: string;
  kind: 'value' | 'expr';
  op?: CondOp;
  value?: string;
  value2?: string;
  expr?: string;
  whole?: boolean;
  /** the rule is kept but not applied */
  off?: boolean;
}

/** Most rules a datasheet takes (Access allows 50 per control). */
export const MAX_SHEET_RULES = 50;

const NUMERIC = /^(INTEGER|REAL|BOOLEAN)$/i;

/** The two values, compared as numbers when both are, else as text without regard to case (as Access does). */
function compare(a: unknown, b: string, type: string): number | null {
  if (a === null || a === undefined || a === '') return null;
  const nb = Number(b.replace(',', '.'));
  const na = typeof a === 'number' ? a : Number(a);
  if ((NUMERIC.test(type) || (b.trim() !== '' && Number.isFinite(nb) && typeof a === 'number')) && Number.isFinite(na) && Number.isFinite(nb) && b.trim() !== '') return na < nb ? -1 : na > nb ? 1 : 0;
  const x = String(a).toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Does the value meet the condition of a `value` rule? */
export function valueHolds(op: CondOp, v: unknown, type: string, value: string, value2 = ''): boolean {
  const empty = v === null || v === undefined || v === '';
  if (op === 'blank') return empty;
  if (op === 'notblank') return !empty;
  const text = empty ? '' : String(v).toLowerCase();
  const w = value.toLowerCase();
  switch (op) {
    case 'contains':
      return w !== '' && text.includes(w);
    case 'notcontains':
      return w !== '' && !text.includes(w);
    case 'begins':
      return w !== '' && text.startsWith(w);
    case 'notbegins':
      return w !== '' && !text.startsWith(w);
    case 'ends':
      return w !== '' && text.endsWith(w);
    case 'notends':
      return w !== '' && !text.endsWith(w);
    case 'between':
    case 'notbetween': {
      const lo = compare(v, value, type);
      const hi = compare(v, value2, type);
      if (lo === null || hi === null) return false;
      const inside = lo >= 0 && hi <= 0;
      return op === 'between' ? inside : !inside;
    }
    default: {
      const c = compare(v, value, type);
      if (c === null) return op === 'ne';
      return op === 'eq' ? c === 0 : op === 'ne' ? c !== 0 : op === 'gt' ? c > 0 : op === 'lt' ? c < 0 : op === 'ge' ? c >= 0 : c <= 0;
    }
  }
}

/** Does the record meet the rule? An expression that cannot be evaluated counts as not met. */
export function ruleHolds(rule: SheetRule, row: Record<string, unknown>, types: Record<string, string> = {}): boolean {
  if (rule.off) return false;
  if (rule.kind === 'expr') {
    if (!rule.expr?.trim()) return false;
    try {
      const v = evalExpr(rule.expr, { row: row as never });
      return v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && /^(true|verdadero)$/i.test(v));
    } catch {
      return false;
    }
  }
  if (!rule.op) return false;
  const key = Object.keys(row).find((k) => k.toLowerCase() === rule.field.toLowerCase());
  if (key === undefined) return false;
  return valueHolds(rule.op, row[key], types[key] ?? 'TEXT', rule.value ?? '', rule.value2 ?? '');
}

/** The look of a cell: the first rule that meets (and reaches the cell) decides, as in Access. */
export function cellLook(rules: SheetRule[] | undefined, col: string, row: Record<string, unknown>, types: Record<string, string> = {}): CondStyle | null {
  for (const r of rules ?? []) {
    if (!(r.whole || r.field.toLowerCase() === col.toLowerCase())) continue;
    if (!ruleHolds(r, row, types)) continue;
    const { bg, color, bold, italic, underline } = r;
    if (bg || color || bold || italic || underline) return { bg, color, bold, italic, underline };
  }
  return null;
}

/** What is wrong with a rule, or null when it can be used. */
export function checkRule(rule: SheetRule, fields: string[]): string | null {
  if (!fields.some((f) => f.toLowerCase() === rule.field.toLowerCase())) return `No existe el campo «${rule.field}».`;
  if (!(rule.bg || rule.color || rule.bold || rule.italic || rule.underline)) return 'Elija un color o un estilo para la regla.';
  if (rule.kind === 'expr') {
    if (!rule.expr?.trim()) return 'Escriba la expresión de la regla.';
    try {
      parseExpr(rule.expr);
    } catch (e) {
      return `La expresión no se entiende: ${(e as Error).message}`;
    }
    return null;
  }
  if (!rule.op) return 'Elija la comparación.';
  const needs = rule.op !== 'blank' && rule.op !== 'notblank';
  if (needs && !(rule.value ?? '').trim()) return 'Escriba el valor de la comparación.';
  if ((rule.op === 'between' || rule.op === 'notbetween') && !(rule.value2 ?? '').trim()) return 'Escriba los dos valores de «entre».';
  return null;
}

/** A short sentence that says what a rule does (for the list of rules). */
export function describeRule(rule: SheetRule): string {
  const where = rule.whole ? 'el registro' : `«${rule.field}»`;
  if (rule.kind === 'expr') return `${rule.expr ?? ''} → ${where}`;
  const OP: Record<CondOp, string> = { eq: 'es igual a', ne: 'no es igual a', gt: 'es mayor que', lt: 'es menor que', ge: 'es mayor o igual que', le: 'es menor o igual que', between: 'está entre', notbetween: 'no está entre', contains: 'contiene', notcontains: 'no contiene', begins: 'comienza con', notbegins: 'no comienza con', ends: 'termina con', notends: 'no termina con', blank: 'está vacío', notblank: 'no está vacío' };
  const op = rule.op ?? 'eq';
  const args = op === 'blank' || op === 'notblank' ? '' : op === 'between' || op === 'notbetween' ? ` ${rule.value ?? ''} y ${rule.value2 ?? ''}` : ` ${rule.value ?? ''}`;
  return `«${rule.field}» ${OP[op]}${args} → ${where}`;
}

// ------------------------------------------------------------------------------------------------ ranges of cells

/** A block of cells of the datasheet, by row position and column position (inclusive, in any direction). */
export interface CellRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export const normRange = (a: CellRange): CellRange => ({ r1: Math.min(a.r1, a.r2), r2: Math.max(a.r1, a.r2), c1: Math.min(a.c1, a.c2), c2: Math.max(a.c1, a.c2) });
export const rangeSize = (a: CellRange): number => (Math.abs(a.r2 - a.r1) + 1) * (Math.abs(a.c2 - a.c1) + 1);
export const inRange = (a: CellRange | null, r: number, c: number): boolean => {
  if (!a) return false;
  const n = normRange(a);
  return r >= n.r1 && r <= n.r2 && c >= n.c1 && c <= n.c2;
};
/** Most cells that one copy takes (a range of a whole big table would hang the page). */
export const MAX_RANGE_CELLS = 200_000;

/** The text of a block, tab-separated and one line per record (what Excel and Access put on the clipboard). Cells with tabs or line breaks are flattened. */
export function rangeToText(range: CellRange, get: (r: number, c: number) => unknown): string {
  const n = normRange(range);
  const lines: string[] = [];
  for (let r = n.r1; r <= n.r2; r++) {
    const cells: string[] = [];
    for (let c = n.c1; c <= n.c2; c++) {
      const v = get(r, c);
      cells.push(v === null || v === undefined ? '' : String(v).replace(/[\t\r\n]+/g, ' '));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

// ------------------------------------------------------------------------------------------------ subdatasheets

/** A table whose records can hang under the records of another: the child side of a relationship. */
export interface SubLink {
  child: string;
  childCols: string[];
  parentCols: string[];
}

/** The tables that can be shown as a subdatasheet of `table` (those with a relationship that points to it), in the order of the relationships. */
export function subLinks(relations: { child: string; childCols: string[]; parent: string; parentCols: string[] }[], table: string): SubLink[] {
  return relations.filter((r) => r.parent.toLowerCase() === table.toLowerCase()).map((r) => ({ child: r.child, childCols: r.childCols, parentCols: r.parentCols }));
}

/** The link a datasheet uses: `auto` the first one, `none` no subdatasheet, or the table the user chose (when it is still related). */
export function pickSub(links: SubLink[], choice: string | undefined): SubLink | null {
  if (choice === 'none') return null;
  if (!choice || choice === 'auto') return links[0] ?? null;
  return links.find((l) => l.child.toLowerCase() === choice.toLowerCase()) ?? null;
}
