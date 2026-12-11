import { parseA1 } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { CalcDoc } from './doc';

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
  const val = (a: string) => {
    const p = parseA1(a)!;
    return d.wb.getValue(d.activeSheetId, p.row, p.col);
  };
  const text = (a: string) => {
    const p = parseA1(a)!;
    return d.editText(d.activeSheetId, p.row, p.col);
  };
  return { d, sel, val, text };
}

describe('insert and delete cells with shift', () => {
  it('insert down pushes only the columns of the selection and fixes references', () => {
    const { d, sel, val, text } = make({ A1: '1', A2: '2', A3: '3', B1: '10', B2: '20', C1: '=SUM(A1:A3)', C2: '=A3+B2' });
    sel('A2');
    expect(d.shiftCells('down')).toBeNull();
    expect([val('A1'), val('A2'), val('A3'), val('A4')]).toEqual([1, null, 2, 3]);
    expect([val('B1'), val('B2')]).toEqual([10, 20]); // other columns stay
    expect(text('C1')).toBe('=SUM(A1:A4)'); // the range grows
    expect(text('C2')).toBe('=A4+B2');
    expect(val('C1')).toBe(6);
    d.undo();
    expect([val('A2'), val('A3'), val('A4')]).toEqual([2, 3, null]);
    expect(text('C1')).toBe('=SUM(A1:A3)');
  });
  it('insert right moves the rest of the row', () => {
    const { d, sel, val, text } = make({ A1: '1', B1: '2', C1: '3', A2: '9', D1: '=A1+C1' });
    sel('B1');
    d.shiftCells('right');
    expect([val('A1'), val('B1'), val('C1'), val('D1')]).toEqual([1, null, 2, 3]);
    expect(val('A2')).toBe(9);
    expect(text('E1')).toBe('=A1+D1');
  });
  it('delete up pulls the cells and shrinks the ranges; a deleted reference is #REF!', () => {
    const { d, sel, val, text } = make({ A1: '1', A2: '2', A3: '3', A4: '4', C1: '=SUM(A1:A4)', C2: '=A2', C3: '=A4' });
    sel('A2');
    d.shiftCells('up');
    expect([val('A1'), val('A2'), val('A3'), val('A4')]).toEqual([1, 3, 4, null]);
    expect(text('C1')).toBe('=SUM(A1:A3)');
    expect(text('C2')).toBe('=#REF!');
    expect(text('C3')).toBe('=A3');
    expect(val('C1')).toBe(8);
  });
  it('delete left works on a block of several cells', () => {
    const { d, sel, val } = make({ A1: '1', B1: '2', C1: '3', D1: '4', E1: '5' });
    sel('B1', 'C1');
    d.shiftCells('left');
    expect([val('A1'), val('B1'), val('C1'), val('D1')]).toEqual([1, 4, 5, null]);
  });
  it('refuses to cut a merged cell in two', () => {
    const { d, sel } = make({ A6: '1' });
    sel('A6', 'B6');
    d.merge(false);
    sel('A5');
    expect(d.shiftCells('down')).toMatch(/combinada/);
    expect(d.sheet.merges).toHaveLength(1);
  });
});
