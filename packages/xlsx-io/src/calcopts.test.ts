import { Workbook } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { readXlsx, writeXlsx } from './index';

describe('calculation options in xlsx', () => {
  it('manual mode and iteration survive a round trip', async () => {
    const wb = new Workbook();
    wb.calc = { mode: 'manual', iterate: true, maxIterations: 50, maxChange: 0.01, r1c1: true };
    const back = (await readXlsx(await writeXlsx(wb))).workbook;
    expect(back.calc).toEqual({ mode: 'manual', iterate: true, maxIterations: 50, maxChange: 0.01, r1c1: true });
  });
  it('the default is automatic without iteration', async () => {
    const back = (await readXlsx(await writeXlsx(new Workbook()))).workbook;
    expect(back.calc.mode).toBe('auto');
    expect(back.calc.iterate).toBe(false);
  });
});

describe('auditing parts in xlsx', () => {
  it('watch window cells and ignored errors survive a round trip', async () => {
    const wb = new Workbook();
    const s = wb.sheets[0]!;
    s.audit = { ignored: new Set(['2:1:error', '3:1:textNumber', '4:2:error']), watches: new Set(['0:1', '5:5']) };
    const back = (await readXlsx(await writeXlsx(wb))).workbook.sheets[0]!;
    expect([...back.audit!.watches].sort()).toEqual(['0:1', '5:5']);
    expect([...back.audit!.ignored].sort()).toEqual(['2:1:error', '3:1:textNumber', '4:2:error']);
  });
});

describe('outline in xlsx', () => {
  it('levels, collapsed groups and summary position survive a round trip', async () => {
    const wb = new Workbook();
    const s = wb.sheets[0]!;
    wb.setInput(s.id, 0, 0, '1');
    s.outline = { rows: new Map([[1, 1], [2, 2], [3, 2], [4, 1]]), cols: new Map([[2, 1], [3, 1]]), summaryBelow: false, summaryRight: true };
    s.hiddenRows.add(2);
    s.hiddenRows.add(3);
    const back = (await readXlsx(await writeXlsx(wb))).workbook.sheets[0]!;
    expect([...back.outline!.rows].sort()).toEqual([[1, 1], [2, 2], [3, 2], [4, 1]]);
    expect([...back.outline!.cols].sort()).toEqual([[2, 1], [3, 1]]);
    expect(back.outline!.summaryBelow).toBe(false);
    expect([...back.hiddenRows].sort()).toEqual([2, 3]);
  });
});

describe('what-if parts in xlsx', () => {
  it('data tables and scenarios survive a round trip', async () => {
    const wb = new Workbook();
    const s = wb.sheets[0]!;
    wb.setInput(s.id, 0, 0, '2');
    s.dataTables = [{ ref: { r1: 1, c1: 4, r2: 3, c2: 5 }, dt2D: true, dtr: true, rowInput: { row: 0, col: 0 }, colInput: { row: 1, col: 0 } }, { ref: { r1: 1, c1: 8, r2: 3, c2: 8 }, dt2D: false, dtr: false, colInput: { row: 0, col: 0 } }];
    for (const [r, c] of [[1, 4], [1, 8]] as [number, number][]) wb.setInput(s.id, r, c, '5');
    s.scenarios = [{ name: 'Alto', comment: 'caso & optimista', cells: [{ row: 0, col: 0, value: '9' }] }];
    const back = (await readXlsx(await writeXlsx(wb))).workbook.sheets[0]!;
    expect(back.dataTables).toEqual(s.dataTables);
    expect(back.scenarios).toEqual(s.scenarios);
  });
});
