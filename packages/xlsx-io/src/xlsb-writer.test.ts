import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';
import { writeXlsb } from './xlsb-writer';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/fmt/';
describe.skipIf(!existsSync(D + 'st.xlsx'))('xls writer', () => {
  for (const name of ['st', 'fx', 'base']) {
    it(`${name}: what is saved is read back the same`, async () => {
      const src = (await readWorkbook(readFileSync(D + `${name}.xlsx`))).workbook;
      const { bytes, warnings } = await writeXlsb(src);
      writeFileSync(D + `out-${name}.xlsb`, bytes);
      const r = await readWorkbook(bytes);
      expect(r.kind).toBe('xlsb');
      const back = r.workbook;
      expect(back.sheets.map((s) => s.name)).toEqual(src.sheets.map((s) => s.name));
      for (const [i, s] of src.sheets.entries()) {
        const b = back.sheets[i]!;
        for (const [k, cell] of s.cells) {
          const row = Math.floor(k / 16384);
          const c = k % 16384;
          expect(String(back.getValue(b.id, row, c)), `${name} ${s.name} ${row},${c}`).toBe(String(src.getValue(s.id, row, c)));
          if (cell.formula && !/IFERROR|IFNA|XLOOKUP|TEXTJOIN|CONCAT\(|IFS\(|SWITCH|MAXIFS|MINIFS/i.test(cell.formula.text)) expect(back.getInputText(b.id, row, c).replace(/\s/g, '').toUpperCase(), `${name} formula ${row},${c}`).toBe(src.getInputText(s.id, row, c).replace(/\s/g, '').toUpperCase());
          const sa = src.styles.get(cell.style);
          const sb = back.styles.get(b.cells.get(k)?.style ?? 0);
          for (const key of ['bold', 'italic', 'underline', 'strike', 'hAlign', 'wrap', 'numFmt', 'fontName', 'fontSize'] as const) expect(typeof sb[key] === 'string' ? (sb[key] as string).replace(/\\/g, '') : sb[key], `${name} ${row},${c} ${key}`).toEqual(typeof sa[key] === 'string' ? (sa[key] as string).replace(/\\/g, '') : sa[key]);
          for (const key of ['color', 'bg'] as const) expect(sb[key], `${name} ${row},${c} ${key}`).toEqual(sa[key]);
        }
        expect(b.merges).toEqual(s.merges);
      }
      // only the functions Excel 97|xlsb does not have stay as their value
      for (const w of warnings) expect(w).toMatch(/Excel 97|xlsb/);
    });
  }
});
