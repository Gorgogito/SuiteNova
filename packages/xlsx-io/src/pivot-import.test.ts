import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';

const F = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/pv/pv1.xlsx';
// a pivot table made by Excel 16: rows Region, columns Producto, two data fields
describe.skipIf(!existsSync(F))('pivot tables written by Excel', () => {
  it('open as live definitions', async () => {
    const { workbook: wb } = await readXlsx(readFileSync(F));
    const sh = wb.sheets.find((s) => s.name === 'Dinamica')!;
    expect(sh.pivots).toHaveLength(1);
    const p = sh.pivots[0]!;
    expect(p).toMatchObject({ name: 'TD1', rows: ['Region'], cols: ['Producto'], source: { sheet: 'Datos', ref: 'A1:D7' }, row: 2, col: 0 });
    expect(p.values).toEqual([{ field: 'Ventas', agg: 'sum', name: 'Suma de Ventas' }, { field: 'Unidades', agg: 'average', name: 'Prom Unid', numFmt: '0.00' }]);
    // the pivot is alive: change it and the output is drawn again
    wb.updatePivot(sh.id, p.id, (x) => void (x.values = [{ field: 'Ventas', agg: 'sum' }]));
    const grand = wb.getValue(sh.id, 2 + (p.size?.rows ?? 1) - 1, 1);
    expect(grand).toBeGreaterThan(0);
  });
});

const FS = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/pv/ps1.xlsx';
// the same with a slicer on the pivot table that keeps N and E
describe.skipIf(!existsSync(FS))('slicers of pivot tables written by Excel', () => {
  it('are imported with the items they keep', async () => {
    const { workbook: wb, warnings } = await readXlsx(readFileSync(FS));
    const sh = wb.sheets.find((s) => s.name === 'Dinamica')!;
    expect(sh.slicers).toHaveLength(1);
    const sl = sh.slicers[0]!;
    expect(sl).toMatchObject({ name: 'Region', field: 'Region', target: { kind: 'pivot', id: sh.pivots[0]!.id } });
    expect([...sl.selected!].sort()).toEqual(['E', 'N']);
    expect(sh.pivots[0]!.selection).toEqual({ Region: expect.arrayContaining(['E', 'N']) });
    expect(warnings.some((w) => /segmentaci/i.test(w))).toBe(false);
  });
});
