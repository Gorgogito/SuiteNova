import { newPivot, parseA1, Workbook } from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';
import { writeXlsx } from './writer';

function book(fn: (d: ReturnType<typeof newPivot>) => void) {
  const w = new Workbook();
  const id = w.sheets[0]!.id;
  w.renameSheet(id, 'Datos');
  [['Region', 'Producto', 'Ventas'], ['N', 'a', 10], ['S', 'b', 20], ['N', 'b', 5], ['S', 'a', 40]].forEach((r, i) => r.forEach((v, c) => w.setInput(id, i, c, String(v))));
  const out = w.addSheet('Dinamica');
  const p = parseA1('A3')!;
  const def = newPivot('p1', 'TD1', { sheet: 'Datos', ref: 'A1:C5' }, p.row, p.col);
  fn(def);
  w.addPivot(out.id, def);
  return w;
}

describe('pivot tables written as Excel keeps them', () => {
  it('go in as pivot parts and come back once', async () => {
    const w = book((d) => {
      d.rows = ['Region'];
      d.cols = ['Producto'];
      d.filters = [];
      d.values = [{ field: 'Ventas', agg: 'sum' }];
    });
    const bytes = await writeXlsx(w);
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['xl/pivotTables/pivotTable1.xml', 'xl/pivotCache/pivotCacheDefinition1.xml', 'xl/pivotCache/pivotCacheRecords1.xml']));
    const xml = await zip.file('xl/pivotTables/pivotTable1.xml')!.async('string');
    expect(xml).toContain('<rowFields count="1"><field x="0"/></rowFields>');
    const back = (await readXlsx(bytes)).workbook;
    expect(back.sheets.find((s) => s.name === 'Dinamica')!.pivots).toHaveLength(1);
  });
  it('without the suite part the native definition is what is read', async () => {
    const w = book((d) => {
      d.rows = ['Producto'];
      d.filters = ['Region'];
      d.selection = { Region: ['N'] };
      d.values = [{ field: 'Ventas', agg: 'average', showAs: 'percentOfGrand' }];
    });
    const zip = await JSZip.loadAsync(await writeXlsx(w));
    for (const f of Object.keys(zip.files)) if (f.startsWith('customXml/')) zip.remove(f);
    const back = (await readXlsx(await zip.generateAsync({ type: 'uint8array' }))).workbook;
    const p = back.sheets.find((s) => s.name === 'Dinamica')!.pivots[0]!;
    expect(p).toMatchObject({ name: 'TD1', rows: ['Producto'], filters: ['Region'], selection: { Region: ['N'] }, source: { sheet: 'Datos', ref: 'A1:C5' } });
    expect(p.values[0]).toMatchObject({ field: 'Ventas', agg: 'average', showAs: 'percentOfGrand' });
  });
  it('what Excel cannot hold stays out of the pivot parts', async () => {
    const w = book((d) => {
      d.rows = ['Region'];
      d.values = [{ field: 'Ventas', agg: 'sum' }];
      d.calcFields = [{ name: 'Doble', formula: 'Ventas*2' }];
    });
    const zip = await JSZip.loadAsync(await writeXlsx(w));
    expect(zip.file('xl/pivotTables/pivotTable1.xml')).toBeNull();
  });
});
