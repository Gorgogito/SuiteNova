import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/fmt/';
const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();
describe.skipIf(!existsSync(D + 'fx.xls'))('formulas of the binary formats', () => {
  it('read like the ones of the .xlsx', async () => {
    const x = (await readWorkbook(readFileSync(D + 'fx.xlsx'))).workbook;
    for (const ext of ['xls', 'xlsb']) {
      const r = await readWorkbook(readFileSync(D + `fx.${ext}`));
      const b = r.workbook;
      const a = x.sheets[0]!.id;
      const c = b.sheets[0]!.id;
      const diffs: string[] = [];
      for (let row = 0; row < 6; row++)
        for (let col = 2; col < 5; col++) {
          const fa = x.getInputText(a, row, col);
          const fb = b.getInputText(c, row, col);
          if (norm(fa) !== norm(fb) || x.getValue(a, row, col) !== b.getValue(c, row, col)) diffs.push(`${ext} ${row},${col}: ${fa} | ${fb} | ${String(b.getValue(c, row, col))}`);
        }
      expect(diffs).toEqual([]);
      expect(r.warnings.some((w) => /fórmula/.test(w))).toBe(false);
    }
  });
});
