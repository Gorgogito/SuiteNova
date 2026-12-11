/** Advanced Filter: records of a list that satisfy a criteria range, hidden in place or copied elsewhere. */
import { matchingRecords } from './functions/database';
import { cellKey, normRect, type Rect } from './addr';
import type { Scalar } from './values';
import type { Sheet, Workbook } from './workbook';

export interface AdvancedFilter {
  list: Rect;
  criteria: Rect;
  unique: boolean;
}

const grid = (sheet: Sheet, r: Rect): Scalar[][] => {
  const out: Scalar[][] = [];
  for (let row = r.r1; row <= r.r2; row++) {
    const line: Scalar[] = [];
    for (let col = r.c1; col <= r.c2; col++) line.push(sheet.cells.get(cellKey(row, col))?.value ?? null);
    out.push(line);
  }
  return out;
};

/** Sheet rows (not indexes into the list) of the records that pass; with `unique` the repeated ones are left out. */
export function advancedMatches(sheet: Sheet, f: AdvancedFilter): number[] {
  const list = normRect(f.list);
  const db = grid(sheet, list);
  const crit = grid(sheet, normRect(f.criteria));
  const idx = matchingRecords(db, crit);
  const seen = new Set<string>();
  const rows: number[] = [];
  for (const i of idx) {
    if (f.unique) {
      const key = JSON.stringify(db[i + 1]!.map((v) => (typeof v === 'string' ? v.toLowerCase() : v)));
      if (seen.has(key)) continue;
      seen.add(key);
    }
    rows.push(list.r1 + 1 + i);
  }
  return rows;
}

/** Hide the rows of the list that do not pass (the filter in place). */
export function applyAdvancedFilter(sheet: Sheet, f: AdvancedFilter): number {
  const list = normRect(f.list);
  const pass = new Set(advancedMatches(sheet, f));
  let shown = 0;
  for (let row = list.r1 + 1; row <= list.r2; row++) {
    if (pass.has(row)) shown++;
    else sheet.filterHidden.add(row);
  }
  return shown;
}

/** Values to copy for the «copy to» form: the header row of the destination names the columns (one cell copies them all). */
export function advancedCopy(wb: Workbook, sheet: Sheet, f: AdvancedFilter, destHeaders: string[] | null): Scalar[][] {
  const list = normRect(f.list);
  const names = grid(sheet, { ...list, r2: list.r1 })[0]!.map((v) => String(v ?? '').trim().toLowerCase());
  const cols = destHeaders ? destHeaders.map((h) => names.indexOf(h.trim().toLowerCase())) : names.map((_n, i) => i);
  void wb;
  const head: Scalar[] = destHeaders ? destHeaders : names.map((_n, i) => sheet.cells.get(cellKey(list.r1, list.c1 + i))?.value ?? null);
  const body = advancedMatches(sheet, f).map((row) => cols.map((c) => (c < 0 ? null : (sheet.cells.get(cellKey(row, list.c1 + c))?.value ?? null))));
  return [head, ...body];
}
