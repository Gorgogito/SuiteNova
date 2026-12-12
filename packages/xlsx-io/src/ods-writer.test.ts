import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readOds } from './ods';
import { toOdsFormula, writeOds } from './ods-writer';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/fmt/';
describe('ods writer', () => {
  it('translates formulas to OpenDocument', () => {
    expect(toOdsFormula('=SUM(A1:B2,Hoja2!C3)+LOG10(A1)')).toBe('of:=SUM([.A1:.B2];[$Hoja2.C3])+LOG10([.A1])');
    expect(toOdsFormula('=IF(A1>1,"a,b",\'Mi hoja\'!$B$1)')).toBe("of:=IF([.A1]>1;\"a,b\";[$'Mi hoja'.$B$1])");
  });
  describe.skipIf(!existsSync(D + 'st.xlsx'))('with books made by Excel', () => {
    for (const name of ['st', 'fx', 'base']) {
      it(`${name}: what is saved is read back the same`, async () => {
        const src = (await readWorkbook(readFileSync(D + `${name}.xlsx`))).workbook;
        const bytes = await writeOds(src);
        writeFileSync(D + `out-${name}.ods`, bytes);
        const back = (await readOds(bytes)).workbook;
        expect(back.sheets.map((s) => s.name)).toEqual(src.sheets.map((s) => s.name));
        for (const [i, s] of src.sheets.entries()) {
          const b = back.sheets[i]!;
          for (const [k, cell] of s.cells) {
            const r = Math.floor(k / 16384);
            const c = k % 16384;
            expect(String(back.getValue(b.id, r, c)), `${name} ${s.name} ${r},${c}`).toBe(String(src.getValue(s.id, r, c)));
            if (cell.formula) expect(back.getInputText(b.id, r, c).replace(/\s/g, '').toUpperCase()).toBe(src.getInputText(s.id, r, c).replace(/\s/g, '').toUpperCase());
            const sa = src.styles.get(cell.style);
            const sb = back.styles.get(b.cells.get(k)?.style ?? 0);
            for (const key of ['bold', 'italic', 'underline', 'strike', 'color', 'bg', 'hAlign', 'wrap', 'numFmt'] as const) expect(typeof sb[key] === 'string' ? (sb[key] as string).replace(/\\/g, '') : sb[key], `${name} ${r},${c} ${key}`).toEqual(typeof sa[key] === 'string' ? (sa[key] as string).replace(/\\/g, '') : sa[key]);
          }
          expect(b.merges).toEqual(s.merges);
        }
      });
    }
  });
});
