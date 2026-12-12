import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';

const F = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/pg/pg.xlsx';
describe.skipIf(!existsSync(F))('calculated fields and groups of an Excel pivot table', () => {
  it('are read as live parts of the definition', async () => {
    const r = await readXlsx(readFileSync(F));
    const pivots = r.workbook.sheets.flatMap((s) => s.pivots);
    const calc = pivots.find((p) => p.name === 'Calc1')!;
    expect(calc.calcFields).toEqual([{ name: 'Comision', formula: '=Importe*0.1' }]);
    expect(calc.values.map((v) => v.field)).toEqual(['Comision', 'Importe']);
    expect(calc.rows).toEqual(['Region']);
    const grp = pivots.find((p) => p.name === 'Grp1')!;
    // Excel grouped the same date by years and months: Nova keeps one grouping per field
    expect(grp.rows).toEqual(['Fecha']);
    expect(grp.groups.Fecha?.kind).toMatch(/year|month/);
  });
});
