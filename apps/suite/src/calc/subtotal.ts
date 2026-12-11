/** Data > Subtotal: where the subtotal rows go and what they say. Measured against Excel 16 (Range.Subtotal). */
import type { Scalar } from '@suitenova/calc-engine';

/** Excel's function numbers of SUBTOTAL. */
export const SUBTOTAL_FUNCTIONS: { code: number; label: string; group: string; grand: string }[] = [
  { code: 9, label: 'Suma', group: 'Total', grand: 'Total general' },
  { code: 3, label: 'Cuenta', group: 'Cuenta', grand: 'Cuenta general' },
  { code: 1, label: 'Promedio', group: 'Promedio', grand: 'Promedio general' },
  { code: 4, label: 'Máx', group: 'Máx.', grand: 'Máximo general' },
  { code: 5, label: 'Mín', group: 'Mín.', grand: 'Mínimo general' },
  { code: 6, label: 'Producto', group: 'Producto', grand: 'Producto general' },
  { code: 2, label: 'Contar números', group: 'Cuenta', grand: 'Cuenta general' },
  { code: 7, label: 'Desvest', group: 'Desvest', grand: 'Desvest general' },
  { code: 8, label: 'Desvestp', group: 'Desvestp', grand: 'Desvestp general' },
  { code: 10, label: 'Var', group: 'Var', grand: 'Var general' },
  { code: 11, label: 'Varp', group: 'Varp', grand: 'Varp general' },
];

export interface SubtotalOptions {
  /** Column (index inside the list) whose changes start a new group. */
  groupCol: number;
  fn: number;
  /** Columns (indexes inside the list) that get the formula. */
  totalCols: number[];
  below: boolean;
}

export type PlanEntry =
  | { kind: 'data'; src: number }
  | { kind: 'sub'; label: string; from: number; to: number }
  | { kind: 'grand'; label: string; from: number; to: number };

const key = (v: Scalar): string => (typeof v === 'string' ? v.toLowerCase() : v === null ? '' : String(v));

/**
 * The order of the rows once the subtotals are in. `groups` are the values of the grouping column of each data row
 * (already sorted by the caller); `existing` marks rows that already are subtotals (kept in place when not replacing).
 * from/to are positions in the returned array (the first entry is the first row after the header).
 */
export function planSubtotals(groups: Scalar[], existing: boolean[], o: SubtotalOptions, text: (s: string) => string): PlanEntry[] {
  const f = SUBTOTAL_FUNCTIONS.find((x) => x.code === o.fn) ?? SUBTOTAL_FUNCTIONS[0]!;
  const runs: { name: string; rows: number[] }[] = [];
  groups.forEach((g, i) => {
    const cur = runs.at(-1);
    if (existing[i] && cur) cur.rows.push(i);
    else if (cur && !existing[i] && key(groups[cur.rows.find((r) => !existing[r])!]!) === key(g)) cur.rows.push(i);
    else runs.push({ name: g === null ? '' : String(g), rows: [i] });
  });
  const out: PlanEntry[] = [];
  const subAt: { entry: Extract<PlanEntry, { kind: 'sub' }>; first: number; last: number }[] = [];
  for (const run of runs) {
    const sub = { kind: 'sub', label: `${text(f.group)} ${run.name || text('(en blanco)')}`, from: 0, to: 0 } as Extract<PlanEntry, { kind: 'sub' }>;
    if (!o.below) out.push(sub);
    const first = out.length;
    for (const r of run.rows) out.push({ kind: 'data', src: r });
    const last = out.length - 1;
    if (o.below) out.push(sub);
    subAt.push({ entry: sub, first, last });
  }
  const grand = { kind: 'grand', label: text(f.grand), from: 0, to: 0 } as Extract<PlanEntry, { kind: 'grand' }>;
  if (!o.below) out.unshift(grand);
  else out.push(grand);
  // positions: unshifting the grand row moves everything by one
  const shift = o.below ? 0 : 1;
  for (const { entry, first, last } of subAt) {
    entry.from = first + shift;
    entry.to = last + shift;
  }
  const firstData = out.findIndex((e) => e.kind === 'data');
  const lastData = out.length - 1 - [...out].reverse().findIndex((e) => e.kind === 'data');
  grand.from = firstData;
  grand.to = lastData;
  return out;
}
