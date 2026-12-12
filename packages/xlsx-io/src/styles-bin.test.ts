import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/fmt/';
describe.skipIf(!existsSync(D + 'st.xls'))('styles of the binary formats', () => {
  it('read like the ones of the .xlsx', async () => {
    const x = (await readWorkbook(readFileSync(D + 'st.xlsx'))).workbook;
    const keys = ['bold', 'italic', 'underline', 'strike', 'color', 'bg', 'hAlign', 'vAlign', 'wrap', 'indent', 'fontSize', 'fontName'] as const;
    const brd = (s: Record<string, { style: string } | undefined>) => ['top', 'right', 'bottom', 'left'].map((k) => s[k]?.style ?? '-').join(',');
    const pick = (wb: typeof x, r: number, c: number, loose = false) => {
      const sh = wb.sheets[0]!;
      const st = wb.styles.get(sh.cells.get(r * 16384 + c)?.style ?? 0) as Record<string, never>;
      // the colours of an .xls are the nearest of its 56 of the palette
      return { ...Object.fromEntries(keys.filter((k) => !(loose && (k === 'color' || k === 'bg'))).map((k) => [k, st[k]])), borders: brd(st as never) };
    };
    for (const ext of ['xls', 'xlsb', 'ods']) {
      const b = (await readWorkbook(readFileSync(D + `st.${ext}`))).workbook;
      for (let r = 0; r < 9; r++) for (const c of [0, 1]) expect(pick(b, r, c, ext === 'xls'), `${ext} ${r},${c}`).toEqual(pick(x, r, c, ext === 'xls'));
      const [sx, sb] = [x.sheets[0]!, b.sheets[0]!];
      expect(Math.abs((sb.colWidths.get(0) ?? 0) - (sx.colWidths.get(0) ?? 0))).toBeLessThanOrEqual(ext === 'ods' ? 6 : 0);
      expect(Math.abs((sb.rowHeights.get(5) ?? 0) - (sx.rowHeights.get(5) ?? 0))).toBeLessThanOrEqual(ext === 'ods' ? 3 : 0);
      expect([...sb.hiddenCols]).toEqual([...sx.hiddenCols]);
      expect([...sb.hiddenRows]).toEqual([...sx.hiddenRows]);
    }
  });
});
