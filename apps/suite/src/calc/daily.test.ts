import { parseA1 } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { CalcDoc } from './doc';

function make() {
  const d = new CalcDoc();
  d.locale = 'en';
  const sel = (a: string, b?: string) => {
    const p = parseA1(a)!;
    const q = b ? parseA1(b)! : p;
    d.selectRange({ r1: Math.min(p.row, q.row), c1: Math.min(p.col, q.col), r2: Math.max(p.row, q.row), c2: Math.max(p.col, q.col) }, { row: p.row, col: p.col });
  };
  const type = (a: string, text: string, opts: { array?: boolean; fill?: boolean } = {}) => {
    sel(a);
    d.beginEdit({ text });
    return d.commitEdit('none', opts);
  };
  return { d, sel, type };
}

describe('everyday entry', () => {
  it('widens a default-width column when a long number or date would show as ####', () => {
    const { d, type } = make();
    const before = d.wb.colWidth(d.activeSheetId, 0);
    type('A1', '12/31/2024');
    expect(d.wb.colWidth(d.activeSheetId, 0)).toBeGreaterThanOrEqual(before);
    type('B1', '1234567890123');
    expect(d.wb.colWidth(d.activeSheetId, 1)).toBeGreaterThan(before);
    d.undo();
    expect(d.wb.sheet(d.activeSheetId).colWidths.has(1)).toBe(false);
  });
  it('leaves a column with its own width alone', () => {
    const { d, type } = make();
    d.wb.editLayout(d.activeSheetId, (s) => s.colWidths.set(0, 40));
    type('A1', '1234567890123');
    expect(d.wb.colWidth(d.activeSheetId, 0)).toBe(40);
  });
  it('turns on wrapping when the text has a line break', () => {
    const { d, type } = make();
    type('A1', 'uno\ndos');
    expect(d.wb.getStyle(d.activeSheetId, 0, 0).wrap).toBe(true);
  });
  it('Ctrl+Shift+Enter makes a legacy array formula', () => {
    const { d, type } = make();
    type('A1', '1');
    type('A2', '2');
    type('C1', '=A1:A2*2', { array: true });
    expect(d.isLegacyArray(d.activeSheetId, 0, 2)).toBe(true);
    type('C5', '=A1:A2*2');
    expect(d.isLegacyArray(d.activeSheetId, 4, 2)).toBe(false);
  });
  it('Ctrl+Enter fills the whole selection with what was typed', () => {
    const { d, sel } = make();
    sel('A1', 'B2');
    d.beginEdit({ text: '7' });
    d.commitEdit('none', { fill: true });
    for (const a of ['A1', 'B1', 'A2', 'B2']) {
      const p = parseA1(a)!;
      expect(d.wb.getValue(d.activeSheetId, p.row, p.col)).toBe(7);
    }
  });
  it('Ctrl+; enters today as a fixed date', () => {
    const { d, sel } = make();
    sel('A1');
    d.enterNow('date');
    const v = d.wb.getValue(d.activeSheetId, 0, 0);
    expect(typeof v).toBe('number');
    expect(d.wb.getCell(d.activeSheetId, 0, 0)?.formula).toBeUndefined();
  });
  it('pastes an HTML table with its look', () => {
    const { d, sel } = make();
    sel('A1');
    expect(d.paste('', 'all', { text: [['a', '2']], style: [[{ bold: true, bg: '#ff0000' }, {}]], merges: [] })).toBeNull();
    expect(d.wb.getStyle(d.activeSheetId, 0, 0)).toMatchObject({ bold: true, bg: '#ff0000' });
    expect(d.wb.getValue(d.activeSheetId, 0, 1)).toBe(2);
  });
});

describe('Ctrl+; and column width', () => {
  it('the date does not stay as ####### in a narrow column', () => {
    const d = new CalcDoc();
    d.locale = 'en';
    d.selectCell(0, 0);
    d.enterNow('date');
    const text = d.display(d.activeSheetId, 0, 0).text;
    expect(text).not.toMatch(/^#+$/);
  });
});

describe('General fits the column like Excel', () => {
  it('typing widens the column so the number shows whole; a formula result is rounded to the width', () => {
    const { d, type } = make();
    type('A1', '123456789');
    expect(d.display(d.activeSheetId, 0, 0).text).toBe('123456789');
    type('B2', '=1/3');
    expect(d.display(d.activeSheetId, 1, 1).text).toBe('0.333333'); // 64 px = 8 characters
    type('C3', '=123456789*10');
    expect(d.display(d.activeSheetId, 2, 2).text).toBe('1.23E+09');
  });
});

describe('legacy array formula range', () => {
  it('every cell of the range shows the braces and refuses a partial edit', () => {
    const { d, sel, type } = make();
    type('A1', '1');
    type('A2', '2');
    type('C1', '=A1:A2*2', { array: true });
    expect(d.isLegacyArray(d.activeSheetId, 1, 2)).toBe(true);
    expect(d.editText(d.activeSheetId, 1, 2)).toBe('=A1:A2*2');
    sel('C2');
    d.beginEdit({ text: '5' });
    expect(d.edit).toBeNull();
    expect(d.notice).toMatch(/matriz/);
  });
});

describe('text orientation', () => {
  it('turns the text and makes the row tall enough', () => {
    const { d, sel, type } = make();
    type('A1', 'Región del norte');
    sel('A1');
    d.setRotation(90);
    expect(d.wb.getStyle(d.activeSheetId, 0, 0).rotation).toBe(90);
    expect(d.wb.sheet(d.activeSheetId).rowHeights.get(0)).toBeGreaterThan(60);
    d.setRotation(0);
    expect(d.wb.getStyle(d.activeSheetId, 0, 0).rotation).toBeUndefined();
  });
});
