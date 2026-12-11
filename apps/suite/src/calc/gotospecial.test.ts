import { parseA1 } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { CalcDoc } from './doc';
import { findSpecial, runsOf } from './gotospecial';

function make(cells: Record<string, string>) {
  const d = new CalcDoc();
  d.locale = 'en';
  const sel = (a: string, b?: string) => {
    const p = parseA1(a)!;
    const q = b ? parseA1(b)! : p;
    d.selectRange({ r1: Math.min(p.row, q.row), c1: Math.min(p.col, q.col), r2: Math.max(p.row, q.row), c2: Math.max(p.col, q.col) }, { row: p.row, col: p.col });
  };
  for (const [a, t] of Object.entries(cells)) {
    sel(a);
    d.beginEdit({ text: t });
    d.commitEdit();
  }
  const count = (o: Parameters<typeof findSpecial>[1]) => {
    const r = findSpecial(d, o);
    return r ? r.reduce((n, x) => n + (x.r2 - x.r1 + 1) * (x.c2 - x.c1 + 1), 0) : 0;
  };
  return { d, sel, count };
}

describe('Go To Special', () => {
  const data = { A1: '1', A2: 'hola', A3: '=A1*2', A4: '=A2&"!"', B1: 'TRUE', B2: '=1/0', C3: '5' };
  it('constants and formulas, by type', () => {
    const { sel, count } = make(data);
    sel('A1');
    expect(count({ kind: 'constants' })).toBe(4); // A1, A2, B1, C3
  });
  it('filters the kinds of result', () => {
    const { sel, count } = make(data);
    sel('A1');
    const none = { numbers: false, text: false, logical: false, errors: false };
    expect(count({ kind: 'constants', types: { ...none, numbers: true } })).toBe(2); // A1, C3
    expect(count({ kind: 'constants', types: { ...none, text: true } })).toBe(1);
    expect(count({ kind: 'constants', types: { ...none, logical: true } })).toBe(1);
    expect(count({ kind: 'formulas', types: { ...none, errors: true } })).toBe(1); // B2
    expect(count({ kind: 'formulas' })).toBe(3);
  });
  it('blanks inside a selection', () => {
    const { sel, count } = make(data);
    sel('A1', 'C3');
    // A1 A2 A3 B1 B2 C3 are filled; B3 C1 C2 are blank
    expect(count({ kind: 'blanks' })).toBe(3);
  });
  it('precedents and dependents, direct and all levels', () => {
    const { d, sel, count } = make({ A1: '1', B1: '=A1+1', C1: '=B1+1', D1: '=C1+1' });
    sel('D1');
    expect(count({ kind: 'precedents' })).toBe(1);
    expect(count({ kind: 'precedents', deep: true })).toBe(3);
    sel('A1');
    expect(count({ kind: 'dependents' })).toBe(1);
    expect(count({ kind: 'dependents', deep: true })).toBe(3);
    expect(d.goToSpecial({ kind: 'dependents', deep: true })).toBeNull();
    expect(d.sel.ranges).toEqual([{ r1: 0, c1: 1, r2: 0, c2: 3 }]);
    sel('E5');
    expect(d.goToSpecial({ kind: 'dependents' })).toMatch(/No se encontraron/);
  });
  it('row and column differences', () => {
    const { sel, count } = make({ A1: '1', B1: '=A1+1', C1: '=B1+1', D1: '=A1*9', A2: '5', B2: '5', C2: '7' });
    sel('A1', 'D1');
    expect(count({ kind: 'rowDiff' })).toBe(3); // B1,C1 are relative to the left -> differ from A1 (constant); D1 too
    sel('B1', 'C1');
    expect(count({ kind: 'rowDiff' })).toBe(0); // same relative formula
    sel('A2', 'C2');
    expect(count({ kind: 'rowDiff' })).toBe(1); // C2 differs
  });
  it('last cell, comments and visible cells', () => {
    const { d, sel, count } = make({ A1: '1', C4: '2' });
    expect(findSpecial(d, { kind: 'lastCell' })).toEqual([{ r1: 3, c1: 2, r2: 3, c2: 2 }]);
    sel('A1');
    d.wb.editLayout(d.activeSheetId, (s) => s.comments.push({ row: 0, col: 0, author: 'x', text: 'nota' }));
    sel('A1', 'C4');
    expect(count({ kind: 'comments' })).toBe(1);
    sel('A2');
    d.setHidden('row', true);
    sel('A1', 'C4');
    expect(count({ kind: 'visible' })).toBe(12 - 3);
  });
  it('runsOf groups consecutive cells of a row', () => {
    const k = (r: number, c: number) => r * 16384 + c;
    expect(runsOf([k(0, 0), k(0, 1), k(0, 3), k(1, 0)])).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 1 }, { r1: 0, c1: 3, r2: 0, c2: 3 }, { r1: 1, c1: 0, r2: 1, c2: 0 }]);
  });
});
