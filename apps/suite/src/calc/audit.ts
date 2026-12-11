/** Formula auditing: which cells a formula reads (precedents) and which formulas read a cell (dependents), as arrows. */
import { CalcError, MAX_COLS, MAX_ROWS, cellKey, keyCol, keyRow, normRect, rectContains, walk, type Node, type Rect, type Sheet, type Workbook } from '@suitenova/calc-engine';

export interface CellRef {
  sheetId: number;
  row: number;
  col: number;
}
export interface TraceRoot extends CellRef {
  /** How many levels of precedents / dependents are shown. */
  prec: number;
  dep: number;
}
export interface Arrow {
  /** Sheet that holds the formula or the source the arrow starts from. */
  from: { sheetId: number; rect: Rect };
  to: { sheetId: number; row: number; col: number };
  kind: 'prec' | 'dep';
  /** Value of the source (or of the target) is an error: Excel draws these in red. */
  error: boolean;
}

/** The ranges a formula reads. `other` marks the ones on another sheet. */
export function precedentsOf(wb: Workbook, c: CellRef): { sheetId: number; rect: Rect }[] {
  const sheet = wb.sheets.find((s) => s.id === c.sheetId);
  const f = sheet?.cells.get(cellKey(c.row, c.col))?.formula;
  if (!sheet || !f) return [];
  const out: { sheetId: number; rect: Rect }[] = [];
  const visit = (n: Node, depth: number) => {
    if (n.t === 'name' && depth < 4) {
      // a defined name that points to cells: its precedents are those cells
      const def = wb.definedName(n.name, c.sheetId);
      if (def) walk(def, (m) => visit(m, depth + 1));
      return;
    }
    if (n.t === 'tref') {
      const r = wb.tableRef(n, c.sheetId, c.row, c.col);
      if (!(r instanceof CalcError)) out.push({ sheetId: r.sheetId, rect: normRect({ r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 }) });
      return;
    }
    if (n.t !== 'ref' && n.t !== 'range') return;
    const target = n.sheet === undefined ? sheet : wb.sheets.find((s) => s.name.toLowerCase() === n.sheet!.toLowerCase());
    if (!target) return;
    const b = n.t === 'ref' ? n.a : n.b;
    const rect = normRect({ r1: n.t === 'range' && n.whole === 'row' ? n.a.row : n.a.row, c1: n.a.col, r2: n.t === 'range' && n.whole === 'col' ? MAX_ROWS - 1 : b.row, c2: n.t === 'range' && n.whole === 'row' ? MAX_COLS - 1 : b.col });
    out.push({ sheetId: target.id, rect });
  };
  walk(f.ast, (n) => visit(n, 0));
  return out;
}

/** Formulas (anywhere in the book) that read the cell. */
export function dependentsOf(wb: Workbook, c: CellRef): CellRef[] {
  const out: CellRef[] = [];
  for (const s of wb.sheets) {
    for (const [k, cell] of s.cells) {
      if (!cell.formula) continue;
      const me: CellRef = { sheetId: s.id, row: keyRow(k), col: keyCol(k) };
      if (precedentsOf(wb, me).some((p) => p.sheetId === c.sheetId && rectContains(p.rect, c.row, c.col))) out.push(me);
    }
  }
  return out;
}

function isError(sheet: Sheet | undefined, row: number, col: number): boolean {
  const v = sheet?.cells.get(cellKey(row, col))?.value;
  return typeof v === 'object' && v !== null && 'code' in (v as object);
}

/** Arrows of the roots, level by level, without repeating one. */
export function traceArrows(wb: Workbook, roots: TraceRoot[]): Arrow[] {
  const arrows: Arrow[] = [];
  const seen = new Set<string>();
  const push = (a: Arrow) => {
    const key = `${a.kind}|${a.from.sheetId}|${a.from.rect.r1},${a.from.rect.c1},${a.from.rect.r2},${a.from.rect.c2}|${a.to.sheetId}|${a.to.row},${a.to.col}`;
    if (seen.has(key)) return;
    seen.add(key);
    arrows.push(a);
  };
  const sheetOf = (id: number) => wb.sheets.find((s) => s.id === id);
  for (const root of roots) {
    let frontier: CellRef[] = [root];
    for (let level = 0; level < root.prec && frontier.length; level++) {
      const next: CellRef[] = [];
      for (const cell of frontier) {
        for (const p of precedentsOf(wb, cell)) {
          const err = [...Array(Math.min(p.rect.r2 - p.rect.r1 + 1, 4)).keys()].some((i) => isError(sheetOf(p.sheetId), p.rect.r1 + i, p.rect.c1)) || isError(sheetOf(cell.sheetId), cell.row, cell.col);
          push({ from: p, to: cell, kind: 'prec', error: err });
          const sheet = sheetOf(p.sheetId);
          if (!sheet) continue;
          for (let r = p.rect.r1; r <= Math.min(p.rect.r2, sheet.maxRow); r++) {
            for (let c = p.rect.c1; c <= Math.min(p.rect.c2, sheet.maxCol); c++) if (sheet.cells.get(cellKey(r, c))?.formula) next.push({ sheetId: p.sheetId, row: r, col: c });
          }
        }
      }
      frontier = next;
    }
    frontier = [root];
    for (let level = 0; level < root.dep && frontier.length; level++) {
      const next: CellRef[] = [];
      for (const cell of frontier) {
        for (const d of dependentsOf(wb, cell)) {
          push({ from: { sheetId: cell.sheetId, rect: { r1: cell.row, c1: cell.col, r2: cell.row, c2: cell.col } }, to: d, kind: 'dep', error: isError(sheetOf(d.sheetId), d.row, d.col) });
          next.push(d);
        }
      }
      frontier = next;
    }
  }
  return arrows;
}

/** The cells in the active sheet where the cell's formula or its result is an error, for «Rastrear error». */
export function errorPrecedents(wb: Workbook, c: CellRef): CellRef[] {
  const out: CellRef[] = [];
  for (const p of precedentsOf(wb, c)) {
    const sheet = wb.sheets.find((s) => s.id === p.sheetId);
    if (!sheet) continue;
    for (let r = p.rect.r1; r <= Math.min(p.rect.r2, sheet.maxRow); r++) for (let col = p.rect.c1; col <= Math.min(p.rect.c2, sheet.maxCol); col++) if (isError(sheet, r, col)) out.push({ sheetId: p.sheetId, row: r, col });
  }
  return out;
}
