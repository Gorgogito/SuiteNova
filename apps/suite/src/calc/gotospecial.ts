/** Go To Special: finds the cells of a kind (comments, constants, formulas, blanks, differences, precedents…) in the selection or the sheet. */
import { CalcError, MAX_COLS, MAX_ROWS, cellKey, isRowHidden, keyCol, keyRow, normRect, printFormula, rectContains, shiftRefs, walk, type Rect, type Scalar } from '@suitenova/calc-engine';
import type { CalcDoc } from './doc';

export type SpecialKind = 'comments' | 'constants' | 'formulas' | 'blanks' | 'region' | 'array' | 'rowDiff' | 'colDiff' | 'precedents' | 'dependents' | 'lastCell' | 'visible' | 'condFormats' | 'validation';

export interface SpecialOptions {
  kind: SpecialKind;
  /** Constants and formulas: which kinds of result. All on when omitted. */
  types?: { numbers: boolean; text: boolean; logical: boolean; errors: boolean };
  /** Precedents and dependents: every level instead of only the direct ones. */
  deep?: boolean;
  /** Data validation: only the cells that have the same rule as the active cell. */
  same?: boolean;
}

export const ALL_TYPES = { numbers: true, text: true, logical: true, errors: true };

const typeOk = (v: Scalar, t: NonNullable<SpecialOptions['types']>): boolean => (v instanceof CalcError ? t.errors : typeof v === 'number' ? t.numbers : typeof v === 'string' ? t.text : typeof v === 'boolean' ? t.logical : false);

/** Cells as rectangles: one per run of consecutive cells in a row. */
export function runsOf(keys: Iterable<number>): Rect[] {
  const sorted = [...new Set(keys)].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (const k of sorted) {
    const row = keyRow(k);
    const col = keyCol(k);
    const last = out[out.length - 1];
    if (last && last.r1 === row && last.c2 === col - 1) last.c2 = col;
    else out.push({ r1: row, c1: col, r2: row, c2: col });
  }
  return out;
}

/** The cells found, as rectangles; null when none. */
export function findSpecial(d: CalcDoc, o: SpecialOptions): Rect[] | null {
  const sheet = d.sheet;
  const sel = d.sel.ranges.map(normRect);
  const multi = sel.some((r) => r.r1 !== r.r2 || r.c1 !== r.c2) || sel.length > 1;
  const used: Rect = { r1: 0, c1: 0, r2: Math.max(0, sheet.maxRow), c2: Math.max(0, sheet.maxCol) };
  const scope: Rect[] = multi ? sel.map((r) => ({ r1: r.r1, c1: r.c1, r2: Math.min(r.r2, Math.max(used.r2, r.r1)), c2: Math.min(r.c2, Math.max(used.c2, r.c1)) })) : [used];
  const inScope = (row: number, col: number) => scope.some((r) => rectContains(r, row, col));
  const keys: number[] = [];
  const t = o.types ?? ALL_TYPES;
  // the filled cells of the scope
  const eachCell = (fn: (row: number, col: number, c: NonNullable<ReturnType<typeof sheet.cells.get>>) => void) => {
    for (const [k, c] of sheet.cells) {
      const row = keyRow(k);
      const col = keyCol(k);
      if (inScope(row, col)) fn(row, col, c);
    }
  };

  switch (o.kind) {
    case 'comments':
      for (const c of sheet.comments) if (inScope(c.row, c.col)) keys.push(cellKey(c.row, c.col));
      for (const th of sheet.threads) if (inScope(th.row, th.col)) keys.push(cellKey(th.row, th.col));
      break;
    case 'constants':
      eachCell((row, col, c) => {
        if (!c.formula && c.spillOf === undefined && c.value !== null && typeOk(c.value, t)) keys.push(cellKey(row, col));
      });
      break;
    case 'formulas':
      eachCell((row, col, c) => {
        if (c.formula && typeOk(c.value, t)) keys.push(cellKey(row, col));
      });
      break;
    case 'blanks':
      for (const r of scope) {
        // a whole-sheet scope is bounded by the used area
        for (let row = r.r1; row <= r.r2; row++) {
          for (let col = r.c1; col <= r.c2; col++) {
            const c = sheet.cells.get(cellKey(row, col));
            if (!c || (c.value === null && !c.formula && c.spillOf === undefined)) keys.push(cellKey(row, col));
          }
        }
      }
      break;
    case 'region': {
      const b = d.usedBlock();
      return b ? [b] : null;
    }
    case 'array': {
      const { row, col } = d.sel.active;
      const c = sheet.cells.get(cellKey(row, col));
      const anchor = c?.spillOf !== undefined ? c.spillOf : cellKey(row, col);
      const ext = sheet.spills.get(anchor);
      if (!ext) return null;
      return [{ r1: keyRow(anchor), c1: keyCol(anchor), r2: keyRow(anchor) + ext.rows - 1, c2: keyCol(anchor) + ext.cols - 1 }];
    }
    case 'rowDiff':
    case 'colDiff': {
      const byRow = o.kind === 'rowDiff';
      const act = d.sel.active;
      const shape = (row: number, col: number): string => {
        const c = sheet.cells.get(cellKey(row, col));
        if (!c) return '';
        if (c.formula) return `=${printFormula(shiftRefs(c.formula.ast, -row, -col))}`;
        return c.value === null ? '' : `v:${typeof c.value}:${String(c.value)}`;
      };
      for (const r of scope) {
        if (byRow) {
          const refCol = act.col >= r.c1 && act.col <= r.c2 ? act.col : r.c1;
          for (let row = r.r1; row <= r.r2; row++) {
            const base = shape(row, refCol);
            for (let col = r.c1; col <= r.c2; col++) if (col !== refCol && shape(row, col) !== base) keys.push(cellKey(row, col));
          }
        } else {
          const refRow = act.row >= r.r1 && act.row <= r.r2 ? act.row : r.r1;
          for (let col = r.c1; col <= r.c2; col++) {
            const base = shape(refRow, col);
            for (let row = r.r1; row <= r.r2; row++) if (row !== refRow && shape(row, col) !== base) keys.push(cellKey(row, col));
          }
        }
      }
      break;
    }
    case 'precedents':
    case 'dependents': {
      const refsOf = (k: number): Rect[] => {
        const c = sheet.cells.get(k);
        if (!c?.formula) return [];
        const out: Rect[] = [];
        walk(c.formula.ast, (n) => {
          if ((n.t === 'ref' || n.t === 'range') && (n.sheet === undefined || n.sheet.toLowerCase() === sheet.name.toLowerCase())) {
            const b = n.t === 'ref' ? n.a : n.b;
            out.push(normRect({ r1: n.a.row, c1: n.a.col, r2: n.t === 'range' && n.whole === 'col' ? MAX_ROWS - 1 : b.row, c2: n.t === 'range' && n.whole === 'row' ? MAX_COLS - 1 : b.col }));
          }
        });
        return out;
      };
      const start: number[] = [];
      for (const r of sel) for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) start.push(cellKey(row, col));
      const found = new Set<number>();
      let frontier = start;
      const formulaKeys = [...sheet.cells].filter(([, c]) => c.formula).map(([k]) => k);
      for (let level = 0; level < (o.deep ? 50 : 1) && frontier.length; level++) {
        const next: number[] = [];
        if (o.kind === 'precedents') {
          for (const k of frontier) {
            for (const r of refsOf(k)) {
              const lastRow = Math.min(r.r2, Math.max(sheet.maxRow, 0));
              const lastCol = Math.min(r.c2, Math.max(sheet.maxCol, 0));
              for (let row = r.r1; row <= lastRow; row++) {
                for (let col = r.c1; col <= lastCol; col++) {
                  const kk = cellKey(row, col);
                  if (!found.has(kk)) {
                    found.add(kk);
                    next.push(kk);
                  }
                }
              }
            }
          }
        } else {
          const targets = frontier.map((k) => ({ row: keyRow(k), col: keyCol(k) }));
          for (const fk of formulaKeys) {
            if (found.has(fk)) continue;
            if (refsOf(fk).some((r) => targets.some((p) => rectContains(r, p.row, p.col)))) {
              found.add(fk);
              next.push(fk);
            }
          }
        }
        frontier = next;
      }
      keys.push(...found);
      break;
    }
    case 'lastCell':
      return sheet.maxRow >= 0 && sheet.cells.size ? [{ r1: sheet.maxRow, c1: sheet.maxCol, r2: sheet.maxRow, c2: sheet.maxCol }] : null;
    case 'visible':
      for (const r of scope) {
        for (let row = r.r1; row <= r.r2; row++) {
          if (isRowHidden(sheet, row)) continue;
          for (let col = r.c1; col <= r.c2; col++) if (!sheet.hiddenCols.has(col)) keys.push(cellKey(row, col));
        }
      }
      break;
    case 'condFormats': {
      const rules = sheet.condFormats;
      for (const r of scope) for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) if (rules.some((x) => x.ranges.some((g) => rectContains(g, row, col)))) keys.push(cellKey(row, col));
      break;
    }
    case 'validation': {
      const act = d.sel.active;
      const mine = sheet.validations.find((v) => v.ranges.some((g) => rectContains(g, act.row, act.col)));
      const rules = o.same ? (mine ? [mine] : []) : sheet.validations;
      const out: Rect[] = [];
      for (const v of rules) {
        for (const g of v.ranges) {
          if (!multi) out.push({ ...g });
          else for (const r of scope) if (g.r1 <= r.r2 && g.r2 >= r.r1 && g.c1 <= r.c2 && g.c2 >= r.c1) out.push({ r1: Math.max(g.r1, r.r1), c1: Math.max(g.c1, r.c1), r2: Math.min(g.r2, r.r2), c2: Math.min(g.c2, r.c2) });
        }
      }
      return out.length ? out : null;
    }
  }
  return keys.length ? runsOf(keys) : null;
}
