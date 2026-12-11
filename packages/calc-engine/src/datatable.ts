/** What-if data tables ({=TABLE(row input, column input)}) and scenarios. */
import { cellKey, normRect, type Rect } from './addr';
import type { Scalar } from './values';
import type { Workbook } from './workbook';

export interface CellRef {
  row: number;
  col: number;
}

/**
 * `ref` is the block of results (the headers are not part of it). Two variables: the formula is in the cell above-left of
 * the block, the row values above it feed `rowInput` and the column values on its left feed `colInput`.
 * One variable: `dtr` says the values lie in a row (input `rowInput`) or in a column (input `colInput`).
 */
export interface DataTableDef {
  ref: Rect;
  dt2D: boolean;
  dtr: boolean;
  rowInput?: CellRef;
  colInput?: CellRef;
}

export interface Scenario {
  name: string;
  comment: string;
  /** The changing cells with the value each takes in this scenario (as typed). */
  cells: { row: number; col: number; value: string }[];
}

/** The values of the block of results, working out each by trying the inputs one at a time (the workbook is left as it was). */
export function computeDataTable(wb: Workbook, sheetId: number, def: DataTableDef): Scalar[][] {
  const r = normRect(def.ref);
  const out: Scalar[][] = [];
  const undo: ReturnType<Workbook['setCell']>[] = [];
  const style = (c: CellRef) => wb.getCell(sheetId, c.row, c.col)?.style ?? 0;
  const original = new Map<number, Scalar>();
  const trial = (c: CellRef, v: Scalar) => {
    const key = cellKey(c.row, c.col);
    if (!original.has(key)) original.set(key, wb.getValue(sheetId, c.row, c.col) as Scalar);
    undo.push(wb.setCell(sheetId, c.row, c.col, { value: v, style: style(c) }));
  };
  const read = (row: number, col: number): Scalar => (wb.getValue(sheetId, row, col) ?? null) as Scalar;
  const rowInput = def.rowInput;
  const colInput = def.colInput;
  try {
    for (let i = 0; i <= r.r2 - r.r1; i++) {
      const line: Scalar[] = [];
      for (let j = 0; j <= r.c2 - r.c1; j++) {
        const row = r.r1 + i;
        const col = r.c1 + j;
        if (def.dt2D) {
          if (rowInput) trial(rowInput, read(r.r1 - 1, col));
          if (colInput) trial(colInput, read(row, r.c1 - 1));
          line.push(read(r.r1 - 1, r.c1 - 1));
        } else if (def.dtr) {
          if (rowInput) trial(rowInput, read(r.r1 - 1, col));
          line.push(read(row, r.c1 - 1));
        } else {
          if (colInput) trial(colInput, read(row, r.c1 - 1));
          line.push(read(r.r1 - 1, col));
        }
      }
      out.push(line);
    }
  } finally {
    for (const p of undo.reverse()) wb.applyPatch(p, true);
  }
  return out;
}
