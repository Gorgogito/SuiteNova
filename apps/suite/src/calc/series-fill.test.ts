import { parseA1, serialFromYMD, ymdFromSerial } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { CalcDoc } from './doc';
import { seriesAfter, seriesCountFor } from './series';

const lin = { type: 'linear', unit: 'day', step: 1 } as const;

describe('Series', () => {
  it('linear and growth', () => {
    expect(seriesAfter(1, 4, { ...lin, step: 2 })).toEqual([3, 5, 7, 9]);
    expect(seriesAfter(2, 4, { type: 'growth', unit: 'day', step: 3 })).toEqual([6, 18, 54, 162]);
    expect(seriesAfter(0.1, 2, { ...lin, step: 0.2 })).toEqual([0.3, 0.5]);
  });
  it('a limit stops the series', () => {
    expect(seriesCountFor(1, { ...lin, step: 2, stop: 9 })).toBe(4);
    expect(seriesCountFor(1, { ...lin, step: 2, stop: 10 })).toBe(4);
    expect(seriesCountFor(10, { ...lin, step: -3, stop: 0 })).toBe(3);
    expect(seriesCountFor(1, { type: 'growth', unit: 'day', step: 2, stop: 100 })).toBe(6);
    expect(seriesCountFor(1, { ...lin, step: 0, stop: 9 })).toBe(0);
  });
  it('dates by day, workday, month and year', () => {
    const d = (y: number, m: number, dd: number) => serialFromYMD(y, m, dd);
    const ymd = (v: number) => { const x = ymdFromSerial(v); return [x.y, x.m, x.d]; };
    expect(seriesAfter(d(2024, 1, 31), 3, { type: 'date', unit: 'month', step: 1 }).map(ymd)).toEqual([[2024, 2, 29], [2024, 3, 31], [2024, 4, 30]]);
    expect(seriesAfter(d(2024, 2, 29), 2, { type: 'date', unit: 'year', step: 1 }).map(ymd)).toEqual([[2025, 2, 28], [2026, 2, 28]]);
    // Friday 2024-01-05 -> Mon 8, Tue 9, Wed 10
    expect(seriesAfter(d(2024, 1, 5), 3, { type: 'date', unit: 'weekday', step: 1 }).map(ymd)).toEqual([[2024, 1, 8], [2024, 1, 9], [2024, 1, 10]]);
    expect(seriesAfter(d(2024, 1, 1), 2, { type: 'date', unit: 'day', step: 7 }).map(ymd)).toEqual([[2024, 1, 8], [2024, 1, 15]]);
  });
});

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
  return { d, sel, put, val };
}

describe('fill commands', () => {
  it('Series fills a selection down from its first cell, and up to a limit from one cell', () => {
    const { d, sel, put, val } = make();
    put('A1', '5');
    sel('A1', 'A4');
    expect(d.fillSeriesWith('cols', { type: 'linear', unit: 'day', step: 5 })).toBeNull();
    expect([val('A1'), val('A2'), val('A3'), val('A4')]).toEqual([5, 10, 15, 20]);
    put('C1', '1');
    sel('C1');
    expect(d.fillSeriesWith('cols', { type: 'growth', unit: 'day', step: 2, stop: 50 })).toBeNull();
    expect([val('C2'), val('C3'), val('C4'), val('C5'), val('C6'), val('C7')]).toEqual([2, 4, 8, 16, 32, null]);
    sel('E1');
    expect(d.fillSeriesWith('cols', { type: 'linear', unit: 'day', step: 1 })).toMatch(/número/);
    d.undo();
  });
  it('fill up and left copy the last row or column', () => {
    const { d, sel, put, val } = make();
    put('A3', '7');
    put('B3', '8');
    sel('A1', 'B3');
    d.fillUp();
    expect([val('A1'), val('A2'), val('B1'), val('B2')]).toEqual([7, 7, 8, 8]);
    put('D1', '9');
    sel('A5', 'D5');
    put('D5', '4');
    sel('A5', 'D5');
    d.fillLeft();
    expect([val('A5'), val('B5'), val('C5')]).toEqual([4, 4, 4]);
  });
  it('justify redistributes text into lines that fit the width', () => {
    const { d, sel, put, val } = make();
    put('A1', 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce');
    d.wb.editLayout(d.activeSheetId, (s) => s.colWidths.set(0, 90));
    sel('A1');
    expect(d.justify()).toBeNull();
    const first = String(val('A1'));
    expect(first.length).toBeLessThan(16);
    expect(val('A3')).not.toBeNull();
    const all = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => val(`A${i + 1}`)).filter(Boolean).join(' ');
    expect(all).toBe('uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce');
  });
});

describe('Series against Excel (measured with Range.DataSeries)', () => {
  it('matches the dates and limits Excel gives', () => {
    const ymd = (v: number) => { const x = ymdFromSerial(v); return serialFromYMD(x.y, x.m, x.d); };
    expect(seriesAfter(45322, 3, { type: 'date', unit: 'month', step: 1 }).map(ymd)).toEqual([45351, 45382, 45412]);
    expect(seriesAfter(45351, 2, { type: 'date', unit: 'year', step: 1 })).toEqual([45716, 46081]);
    expect(seriesAfter(45296, 3, { type: 'date', unit: 'weekday', step: 2 })).toEqual([45300, 45302, 45306]);
    expect(seriesAfter(1, seriesCountFor(1, { type: 'growth', unit: 'day', step: 2, stop: 100 }), { type: 'growth', unit: 'day', step: 2, stop: 100 })).toEqual([2, 4, 8, 16, 32, 64]);
  });
});
