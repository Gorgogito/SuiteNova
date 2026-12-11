import { parseA1 } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { CalcDoc, PASTE_DEFAULTS, type PasteOptions } from './doc';

function make() {
  const d = new CalcDoc();
  d.locale = 'en';
  const sel = (a: string, b?: string) => {
    const p = parseA1(a)!;
    const q = b ? parseA1(b)! : p;
    d.selectRange({ r1: Math.min(p.row, q.row), c1: Math.min(p.col, q.col), r2: Math.max(p.row, q.row), c2: Math.max(p.col, q.col) }, { row: p.row, col: p.col });
  };
  const put = (a: string, t: string) => {
    sel(a);
    d.beginEdit({ text: t });
    d.commitEdit();
  };
  const val = (a: string) => {
    const p = parseA1(a)!;
    return d.wb.getValue(d.activeSheetId, p.row, p.col);
  };
  const copy = (a: string, b?: string) => {
    sel(a, b);
    return d.copy(false);
  };
  const paste = (at: string, o: Partial<PasteOptions>, tsv: string) => {
    sel(at);
    return d.paste(tsv, { ...PASTE_DEFAULTS, ...o });
  };
  return { d, sel, put, val, copy, paste };
}

describe('Paste Special', () => {
  it('values only keeps the destination format and drops the formula', () => {
    const { d, put, val, copy, paste } = make();
    put('A1', '2');
    put('A2', '=A1*5');
    d.selectRange({ r1: 1, c1: 0, r2: 1, c2: 0 }, { row: 1, col: 0 });
    d.applyStyle({ bold: true }, 'x');
    const tsv = copy('A2');
    put('C1', '9');
    paste('C1', { what: 'values' }, tsv);
    expect(val('C1')).toBe(10);
    expect(d.wb.getCell(d.activeSheetId, 0, 2)?.formula).toBeUndefined();
    expect(d.wb.getStyle(d.activeSheetId, 0, 2).bold).toBeFalsy();
  });
  it('operations combine the copied number with the destination', () => {
    const { put, val, copy, paste } = make();
    put('A1', '4');
    put('C1', '10');
    put('C2', '');
    const tsv = copy('A1');
    paste('C1', { op: 'add' }, tsv);
    expect(val('C1')).toBe(14);
    paste('C1', { op: 'mul' }, tsv);
    expect(val('C1')).toBe(56);
    paste('C1', { op: 'sub' }, tsv);
    expect(val('C1')).toBe(52);
    paste('C1', { op: 'div' }, tsv);
    expect(val('C1')).toBe(13);
  });
  it('an operation on a formula wraps it', () => {
    const { d, put, val, copy, paste } = make();
    put('A1', '4');
    put('C1', '=A1+1');
    const tsv = copy('A1');
    paste('C1', { op: 'mul' }, tsv);
    expect(d.wb.getCell(d.activeSheetId, 0, 2)?.formula?.text).toBe('(A1+1)*4');
    expect(val('C1')).toBe(20);
  });
  it('skip blanks leaves the destination where the source is empty', () => {
    const { put, val, copy, paste } = make();
    put('A1', '1');
    put('A3', '3'); // A2 stays empty
    put('C1', '7');
    put('C2', '8');
    put('C3', '9');
    const tsv = copy('A1', 'A3');
    paste('C1', { skipBlanks: true }, tsv);
    expect([val('C1'), val('C2'), val('C3')]).toEqual([1, 8, 3]);
    paste('C1', { skipBlanks: false }, tsv);
    expect(val('C2')).toBeNull();
  });
  it('transpose turns rows into columns', () => {
    const { put, val, copy, paste } = make();
    put('A1', '1');
    put('A2', '2');
    put('A3', '3');
    const tsv = copy('A1', 'A3');
    paste('C1', { transpose: true }, tsv);
    expect([val('C1'), val('D1'), val('E1')]).toEqual([1, 2, 3]);
  });
  it('paste link makes references to the copied cells', () => {
    const { d, put, val, copy, paste } = make();
    put('A1', '5');
    put('A2', '6');
    const tsv = copy('A1', 'A2');
    paste('C1', { link: true }, tsv);
    expect(d.wb.getCell(d.activeSheetId, 1, 2)?.formula?.text).toBe('A2');
    put('A1', '50');
    expect(val('C1')).toBe(50);
  });
  it('number formats only brings the format of the numbers', () => {
    const { d, put, val, copy, paste } = make();
    put('A1', '0.5');
    d.selectRange({ r1: 0, c1: 0, r2: 0, c2: 0 }, { row: 0, col: 0 });
    d.applyStyle({ numFmt: '0%' }, 'x');
    const tsv = copy('A1');
    put('C1', '0.25');
    paste('C1', { what: 'valuesNumFmt' }, tsv);
    expect(val('C1')).toBe(0.5);
    expect(d.wb.getStyle(d.activeSheetId, 0, 2).numFmt).toBe('0%');
    put('C2', '1');
    paste('C2', { what: 'allNoBorders' }, tsv);
    expect(val('C2')).toBe(0.5);
  });
  it('column widths come from the copied columns', () => {
    const { d, put, copy, paste } = make();
    put('A1', '1');
    d.wb.editLayout(d.activeSheetId, (s) => s.colWidths.set(0, 140));
    const tsv = copy('A1');
    paste('C1', { what: 'colWidths' }, tsv);
    expect(d.wb.colWidth(d.activeSheetId, 2)).toBe(140);
  });
});

describe('Format Painter', () => {
  it('copies the look of a block to the next selection, once', () => {
    const { d, sel, put } = make();
    put('A1', 'x');
    put('A2', 'y');
    sel('A1', 'A2');
    d.applyStyle({ bold: true, bg: '#ff0000' }, 'x');
    sel('A1');
    d.startPainter(false);
    expect(d.painter).not.toBeNull();
    sel('C1');
    d.applyPainter();
    expect(d.painter).toBeNull();
    expect(d.wb.getStyle(d.activeSheetId, 0, 2)).toMatchObject({ bold: true, bg: '#ff0000' });
    sel('E1');
    d.applyPainter(); // nothing pending
    expect(d.wb.getStyle(d.activeSheetId, 0, 4).bold).toBeFalsy();
  });
  it('a single source cell tiles over a larger selection; sticky stays on', () => {
    const { d, sel, put } = make();
    put('A1', 'x');
    sel('A1');
    d.applyStyle({ italic: true }, 'x');
    sel('A1');
    d.startPainter(true);
    sel('C1', 'D2');
    d.applyPainter();
    expect(d.painter).not.toBeNull();
    for (const [r, c] of [[0, 2], [0, 3], [1, 2], [1, 3]]) expect(d.wb.getStyle(d.activeSheetId, r!, c!).italic).toBe(true);
    d.cancelPainter();
    expect(d.painter).toBeNull();
  });
});
