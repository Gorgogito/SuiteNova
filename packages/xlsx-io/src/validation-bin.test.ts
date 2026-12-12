import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/cv/';
describe.skipIf(!existsSync(D + 'cv.xlsx'))('data validations of .xls and .xlsb', () => {
  for (const ext of ['xls', 'xlsb']) {
    it(`.${ext} gives the same validations as the .xlsx`, async () => {
      const a = (await readWorkbook(readFileSync(D + 'cv.xlsx'))).workbook.sheets[0]!.validations;
      const b = (await readWorkbook(readFileSync(D + `cv.${ext}`))).workbook.sheets[0]!.validations;
      expect(a.length).toBe(7);
      const norm = (v: (typeof a)[number]) => ({ ...v, id: '', formula1: v.formula1.replace(/\s/g, '').toUpperCase(), formula2: v.formula2?.replace(/\s/g, '').toUpperCase() });
      const key = (v: (typeof a)[number]) => JSON.stringify(v.ranges);
      expect(b.map(norm).sort((x, y) => key(x).localeCompare(key(y)))).toEqual(a.map(norm).sort((x, y) => key(x).localeCompare(key(y))));
    });
  }
});
