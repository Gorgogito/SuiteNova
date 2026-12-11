/** Error checking: the rules Excel marks with a green triangle, and the walk through them. */
import { MAX_COLS, MAX_ROWS, cellKey, keyCol, keyRow, printFormula, shiftRefs, textToNumber, walk, type Sheet, type Workbook } from '@suitenova/calc-engine';

export type CheckKind = 'error' | 'textNumber' | 'inconsistent' | 'omitsAdjacent' | 'unlocked';
export const CHECK_KINDS: CheckKind[] = ['error', 'textNumber', 'inconsistent', 'omitsAdjacent', 'unlocked'];

export interface CheckIssue {
  sheetId: number;
  row: number;
  col: number;
  kind: CheckKind;
}

const isErrorValue = (v: unknown) => typeof v === 'object' && v !== null && 'code' in (v as object);

/** The formula of a neighbour as it would read written in (row, col). */
function shiftedText(sheet: Sheet, fromRow: number, fromCol: number, row: number, col: number): string | null {
  const f = sheet.cells.get(cellKey(fromRow, fromCol))?.formula;
  if (!f) return null;
  return printFormula(shiftRefs(f.ast, row - fromRow, col - fromCol));
}

export function checkCell(wb: Workbook, sheet: Sheet, row: number, col: number, rules: ReadonlySet<CheckKind>): CheckKind | null {
  const cell = sheet.cells.get(cellKey(row, col));
  if (!cell) return null;
  const f = cell.formula;
  if (f) {
    if (rules.has('error') && isErrorValue(cell.value)) return 'error';
    if (rules.has('inconsistent')) {
      const mine = printFormula(f.ast);
      for (const [dr, dc] of [[0, 1], [1, 0]] as const) {
        if (row - dr < 0 || col - dc < 0) continue;
        const a = shiftedText(sheet, row - dr, col - dc, row, col);
        const b = shiftedText(sheet, row + dr, col + dc, row, col);
        if (a !== null && a === b && a !== mine) return 'inconsistent';
      }
    }
    if (rules.has('omitsAdjacent')) {
      let omits = false;
      walk(f.ast, (n) => {
        if (omits || n.t !== 'range' || n.sheet !== undefined || n.whole) return;
        const r1 = Math.min(n.a.row, n.b.row);
        const r2 = Math.max(n.a.row, n.b.row);
        const c1 = Math.min(n.a.col, n.b.col);
        const c2 = Math.max(n.a.col, n.b.col);
        const num = (r: number, c: number) => r >= 0 && c >= 0 && r < MAX_ROWS && c < MAX_COLS && typeof sheet.cells.get(cellKey(r, c))?.value === 'number' && !(r === row && c === col);
        if (c1 === c2 && r2 > r1) omits = (num(r2 + 1, c1) && r2 + 1 !== row) || (num(r1 - 1, c1) && r1 - 1 !== row);
        else if (r1 === r2 && c2 > c1) omits = num(r1, c2 + 1) || num(r1, c1 - 1);
      });
      if (omits) return 'omitsAdjacent';
    }
    if (rules.has('unlocked') && wb.styles.get(cell.style).locked === false) return 'unlocked';
    return null;
  }
  if (rules.has('textNumber') && typeof cell.value === 'string' && cell.value.trim() !== '' && textToNumber(cell.value.trim()) !== null) return 'textNumber';
  return null;
}

/** Every flagged cell of the sheet in reading order (rows, then columns), without the ones ignored. */
export function scanSheet(wb: Workbook, sheet: Sheet, rules: ReadonlySet<CheckKind>, ignored: ReadonlySet<string>): CheckIssue[] {
  const keys = [...sheet.cells.keys()].sort((a, b) => keyRow(a) - keyRow(b) || keyCol(a) - keyCol(b));
  const out: CheckIssue[] = [];
  for (const k of keys) {
    const row = keyRow(k);
    const col = keyCol(k);
    const kind = checkCell(wb, sheet, row, col, rules);
    if (kind && !ignored.has(`${sheet.id}:${row}:${col}:${kind}`)) out.push({ sheetId: sheet.id, row, col, kind });
  }
  return out;
}

export const ignoreKey = (i: CheckIssue): string => `${i.sheetId}:${i.row}:${i.col}:${i.kind}`;

/** Text for the formula of the neighbour to copy over an inconsistent one, if there is one. */
export function neighbourFormula(sheet: Sheet, row: number, col: number): string | null {
  for (const [dr, dc] of [[-1, 0], [0, -1], [1, 0], [0, 1]] as const) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || c < 0) continue;
    const t = shiftedText(sheet, r, c, row, col);
    if (t !== null) return '=' + t;
  }
  return null;
}
