import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/fmt/';
// files saved by Excel 16 from the same book; the tests are skipped where Excel did not generate them
describe.skipIf(!existsSync(D + 'base.xls'))('workbooks saved by Excel in other formats', () => {
  for (const [ext, kind] of [['xlsx', 'xlsx'], ['xlsm', 'xlsx'], ['xlsb', 'xlsb'], ['xls', 'xls'], ['ods', 'ods']] as const) {
    it(`.${ext} reads like the .xlsx`, async () => {
      const r = await readWorkbook(readFileSync(D + `base.${ext}`));
      expect(r.kind).toBe(kind);
      const wb = r.workbook;
      expect(wb.sheets.map((s) => s.name)).toEqual(['Datos', 'Otra']);
      const [a, b] = wb.sheets.map((s) => s.id) as [number, number];
      expect([wb.getValue(a, 0, 0), wb.getValue(a, 1, 1), wb.getValue(a, 1, 2), wb.getValue(a, 1, 3)]).toEqual(['Nombre', 5, 45352, 0.25]);
      expect([wb.getValue(a, 3, 1), wb.getValue(a, 3, 2), wb.getValue(a, 3, 3), wb.getValue(b, 0, 0), wb.getValue(b, 1, 0)]).toEqual([12.5, 'grande', true, 25, 6.25]);
      expect(wb.sheets[0]!.merges).toHaveLength(1);
      expect(String(wb.getValue(a, 5, 1))).toContain('DIV');
    });
  }
});
