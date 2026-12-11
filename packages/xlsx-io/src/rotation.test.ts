import { Workbook } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { readXlsx, writeXlsx } from './index';

describe('text orientation in xlsx', () => {
  it('survives a round trip: counter-clockwise, clockwise and stacked', async () => {
    const wb = new Workbook();
    const id = wb.sheets[0]!.id;
    for (const [i, rot] of [45, -45, 90, -90, 255].entries()) {
      wb.setInput(id, 0, i, 'x');
      wb.formatRange(id, { r1: 0, c1: i, r2: 0, c2: i }, { rotation: rot });
    }
    const bytes = await writeXlsx(wb);
    const xml = new TextDecoder().decode(bytes);
    void xml;
    const back = (await readXlsx(bytes)).workbook;
    const sid = back.sheets[0]!.id;
    expect([0, 1, 2, 3, 4].map((c) => back.getStyle(sid, 0, c).rotation)).toEqual([45, -45, 90, -90, 255]);
  });
});
