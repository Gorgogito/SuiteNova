import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const F = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/cv/dr.xls';
describe.skipIf(!existsSync(F))('pictures and charts of .xls', () => {
  it('imports the picture and the charts Excel saved', async () => {
    const s = (await readWorkbook(new Uint8Array(readFileSync(F)))).workbook.sheets[0]!;
    expect(s.images).toHaveLength(1);
    expect(s.images[0]).toMatchObject({ width: expect.closeTo(85, -1), height: expect.closeTo(53, -1) });
    expect(s.charts.map((c) => c.type)).toEqual(['column', 'pie']);
    expect(s.charts[0]).toMatchObject({ title: 'Ventas y costos', legend: true });
    expect(s.charts[0]!.series[0]).toMatchObject({ values: 'Datos!$B$2:$B$6', categories: 'Datos!$A$2:$A$6', nameRef: 'Datos!$B$1' });
  });
});
