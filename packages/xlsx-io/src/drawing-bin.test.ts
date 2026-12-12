import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/ob/';
describe.skipIf(!existsSync(D + 'ob.xlsb'))('objects of a .xlsb', () => {
  it('opens the chart and the shape like the .xlsx does', async () => {
    const a = (await readWorkbook(readFileSync(D + 'ob.xlsx'))).workbook.sheets[0]!;
    const r = await readWorkbook(readFileSync(D + 'ob.xlsb'));
    const b = r.workbook.sheets[0]!;
    expect(a.charts.length).toBe(1);
    expect(b.charts.length).toBe(1);
    expect(b.charts[0]!.type).toBe(a.charts[0]!.type);
    expect(b.charts[0]!.title).toBe('Ventas por mes');
    expect(b.shapes.length).toBe(a.shapes.length);
    expect(r.warnings.join(' ')).not.toMatch(/gráfico/);
  });
});
