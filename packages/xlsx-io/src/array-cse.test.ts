import { Workbook } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { readXlsx, writeXlsx } from './index';

describe('legacy array formulas', () => {
  it('survive a round trip without becoming dynamic', async () => {
    const wb = new Workbook();
    const id = wb.sheets[0]!.id;
    wb.setInput(id, 0, 0, '1');
    wb.setInput(id, 1, 0, '2');
    wb.setArrayInput(id, 0, 2, '=A1:A2*2');
    wb.setInput(id, 0, 4, '=A1:A2*3');
    const back = (await readXlsx(await writeXlsx(wb))).workbook;
    const sid = back.sheets[0]!.id;
    expect(back.getCell(sid, 0, 2)?.formula?.cse).toBe(true);
    expect(back.getCell(sid, 0, 4)?.formula?.cse).toBeUndefined();
    expect(back.getValue(sid, 1, 4)).toBe(6);
  });
});
