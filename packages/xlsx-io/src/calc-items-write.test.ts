import { mkdirSync, writeFileSync } from 'node:fs';
import { newPivot, parseA1, Workbook } from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { writeXlsx } from './writer';

describe('calculated items of a pivot table are written as Excel keeps them', () => {
  it('adds the shared item, the item and the calculatedItems part', async () => {
    const w = new Workbook();
    const id = w.sheets[0]!.id;
    w.renameSheet(id, 'Datos');
    [['Region', 'Producto', 'Ventas'], ['N', 'a', 10], ['S', 'b', 20], ['N', 'b', 5], ['S', 'a', 40]].forEach((r, i) => r.forEach((v, c) => w.setInput(id, i, c, String(v))));
    const out = w.addSheet('Dinamica');
    const p = parseA1('A3')!;
    const def = { ...newPivot('p1', 'TD1', { sheet: 'Datos', ref: 'A1:C5' }, p.row, p.col), rows: ['Region'], cols: [], filters: [], values: [{ field: 'Ventas', agg: 'sum' as const }], calcItems: [{ field: 'Region', name: 'Dif', formula: "='N'-'S'" }] };
    w.addPivot(out.id, def);
    const bytes = await writeXlsx(w);
    if (process.env.CI_OUT) {
      mkdirSync(process.env.CI_OUT.replace(/[^/\\]*$/, ''), { recursive: true });
      writeFileSync(process.env.CI_OUT, bytes);
    }
    const zip = await JSZip.loadAsync(bytes);
    const cache = await zip.file('xl/pivotCache/pivotCacheDefinition1.xml')!.async('string');
    expect(cache).toContain('<s v="Dif" f="1"/>');
    expect(cache).toContain('<calculatedItem formula="Region[N]-Region[S]">');
    const table = await zip.file('xl/pivotTables/pivotTable1.xml')!.async('string');
    expect(table).toContain('<item f="1" x="2"/>');
  });
});

describe('calculated items are read back', () => {
  it('from the native parts', async () => {
    const { readXlsx } = await import('./reader');
    const { newPivot: np, parseA1: pa, Workbook: Wb } = await import('@suitenova/calc-engine');
    const w = new Wb();
    const id = w.sheets[0]!.id;
    w.renameSheet(id, 'Datos');
    [['Region', 'Producto', 'Ventas'], ['N', 'a', 10], ['S', 'b', 20], ['N', 'b', 5], ['S', 'a', 40]].forEach((r, i) => r.forEach((v, c) => w.setInput(id, i, c, String(v))));
    const out = w.addSheet('Dinamica');
    const p = pa('A3')!;
    w.addPivot(out.id, { ...np('p1', 'TD1', { sheet: 'Datos', ref: 'A1:C5' }, p.row, p.col), rows: ['Region'], cols: [], filters: [], values: [{ field: 'Ventas', agg: 'sum' as const }], calcItems: [{ field: 'Region', name: 'Dif', formula: "='N'-'S'" }] });
    const bytes = await writeXlsx(w);
    // without the part the suite keeps, only what Excel would read remains
    const zip = await JSZip.loadAsync(bytes);
    for (const f of Object.keys(zip.files)) if (/suite/i.test(f)) zip.remove(f);
    const back = (await readXlsx(await zip.generateAsync({ type: 'uint8array' }))).workbook;
    const def = back.sheets.find((s) => s.name === 'Dinamica')!.pivots[0]!;
    expect(def.calcItems).toEqual([{ field: 'Region', name: 'Dif', formula: "='N'-'S'" }]);
  });
});
