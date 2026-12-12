import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readWorkbook } from './open';

const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/cv/';
const rules = async (file: string) =>
  (await readWorkbook(readFileSync(D + file))).workbook.sheets[0]!.condFormats
    .map((r) => {
      const { id: _i, ranges, priority: _p, ...rest } = r as typeof r & { axis?: string; solid?: boolean };
      const o = { ...rest, format: rest.format && Object.fromEntries(Object.entries(rest.format).sort()) } as Record<string, unknown>;
      // the bar extras live in Excel 2010 extensions that .xlsb keeps elsewhere
      delete o.axis;
      delete o.solid;
      delete o.negativeColor;
      if (o.formula1) o.formula1 = String(o.formula1).replace(/\s/g, '').toUpperCase();
      if (o.formula) o.formula = String(o.formula).replace(/\s/g, '').toUpperCase();
      return JSON.stringify([ranges.map((x) => [x.r1, x.c1, x.r2, x.c2]), Object.fromEntries(Object.entries(o).sort())]);
    })
    .sort();

describe.skipIf(!existsSync(D + 'cv2.xlsx'))('conditional formats of .xlsb', () => {
  for (const n of ['cv', 'cv2', 'cv3', 'cv4', 'cv5']) {
    it(`${n}.xlsb gives the same rules as ${n}.xlsx`, async () => {
      if (!existsSync(D + n + '.xlsb') || !existsSync(D + n + '.xlsx')) return;
      const a = await rules(n + '.xlsx');
      expect(a.length).toBeGreaterThan(3);
      expect(await rules(n + '.xlsb')).toEqual(a);
    });
  }
});

describe.skipIf(!existsSync(D + 'cv.xls'))('conditional formats of .xls', () => {
  it('reads the rules on values and on formulas with their formats', async () => {
    const r = (await readWorkbook(readFileSync(D + 'cv.xls'))).workbook.sheets[0]!.condFormats;
    const first = r.find((x) => x.type === 'cellIs' && x.operator === 'greaterThan');
    expect(first).toMatchObject({ formula1: '50', format: { bold: true, color: '#0000ff', bg: '#ff0000' } });
    expect(r.find((x) => x.type === 'cellIs' && x.operator === 'between')).toMatchObject({ formula1: '5', formula2: '10', format: { italic: true } });
    expect(r.find((x) => x.type === 'expression' && x.formula.startsWith('MOD(ROW()'))).toBeDefined();
  });
  it('reads borders, underline and strike', async () => {
    const r = (await readWorkbook(readFileSync(D + 'cv4.xls'))).workbook.sheets[0]!.condFormats;
    const fmt = (c: number) => r.find((x) => x.ranges[0]!.c1 === c)?.format;
    expect(fmt(2)).toEqual({ underline: true });
    expect(fmt(3)).toEqual({ strike: true });
    expect(fmt(8)).toMatchObject({ right: { style: 'dashed' } });
    expect(fmt(10)).toMatchObject({ bottom: { style: 'dotted' } });
  });
});
