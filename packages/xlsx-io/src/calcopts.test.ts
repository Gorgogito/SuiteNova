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
