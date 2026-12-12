import { mkdirSync, writeFileSync } from 'node:fs';
import { newPivot, parseA1, Workbook } from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';
import { writeXlsx } from './writer';

const OUT = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/pw/';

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
  it('the timeline stays out of the pivot parts: Excel has no equivalent', async () => {
    const w = book((d) => {
      d.rows = ['Region'];
      d.values = [{ field: 'Ventas', agg: 'sum' }];
      d.dateRanges = { Ventas: { from: 1, to: 20 } };
    });
    const zip = await JSZip.loadAsync(await writeXlsx(w));
    expect(zip.file('xl/pivotTables/pivotTable1.xml')).toBeNull();
  });
  it('calculated fields are cache fields with a formula, outside the records', async () => {
    const w = book((d) => {
      d.rows = ['Region'];
      d.values = [{ field: 'Ventas', agg: 'sum' }, { field: 'Doble', agg: 'sum' }];
      d.calcFields = [{ name: 'Doble', formula: '=Ventas*2' }];
    });
    const bytes = await writeXlsx(w);
    const zip = await JSZip.loadAsync(bytes);
    const cache = await zip.file('xl/pivotCache/pivotCacheDefinition1.xml')!.async('string');
    expect(cache).toContain('<cacheFields count="4">');
    expect(cache).toContain('<cacheField name="Doble" numFmtId="0" formula="Ventas*2" databaseField="0"/>');
    expect(await zip.file('xl/pivotCache/pivotCacheRecords1.xml')!.async('string')).not.toContain('Doble');
    expect(await zip.file('xl/pivotTables/pivotTable1.xml')!.async('string')).toContain('<dataField name="Suma de Doble" fld="3"');
    mkdirSync(OUT, { recursive: true });
    writeFileSync(OUT + 'p5.xlsx', bytes);
  });
  it('dates grouped by month and numbers grouped in ranges are fields of the cache', async () => {
    const w = new Workbook();
    const id = w.sheets[0]!.id;
    w.renameSheet(id, 'Datos');
    const rows: (string | number)[][] = [['Fecha', 'Region', 'Importe']];
    [[2023, 2, 10], [2023, 5, 3], [2023, 11, 20], [2024, 1, 15], [2024, 3, 9], [2024, 7, 30], [2024, 8, 12]].forEach(([y, m, d], i) => rows.push([`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, i % 2 ? 'Sur' : 'Norte', (i + 1) * 100]));
    rows.forEach((r, i) => r.forEach((v, c) => w.setInput(id, i, c, String(v))));
    const out = w.addSheet('Dinamica');
    const def = newPivot('p1', 'TD1', { sheet: 'Datos', ref: 'A1:C8' }, 2, 0);
    def.rows = ['Fecha'];
    def.values = [{ field: 'Importe', agg: 'sum' }];
    def.groups = { Fecha: { kind: 'month' } };
    w.addPivot(out.id, def);
    const def2 = newPivot('p2', 'TD2', { sheet: 'Datos', ref: 'A1:C8' }, 2, 6);
    def2.rows = ['Importe'];
    def2.values = [{ field: 'Importe', agg: 'count' }];
    def2.groups = { Importe: { kind: 'number', start: 0, end: 800, step: 200 } };
    w.addPivot(out.id, def2);
    const bytes = await writeXlsx(w);
    const zip = await JSZip.loadAsync(bytes);
    const cache = await zip.file('xl/pivotCache/pivotCacheDefinition1.xml')!.async('string');
    expect(cache).toContain('<fieldGroup par="3"/>');
    expect(cache).toContain('groupBy="months"');
    expect(await zip.file('xl/pivotTables/pivotTable1.xml')!.async('string')).toContain('<rowFields count="1"><field x="3"/></rowFields>');
    const c2 = await zip.file('xl/pivotCache/pivotCacheDefinition2.xml')!.async('string');
    expect(c2).toContain('groupInterval="200"');
    mkdirSync(OUT, { recursive: true });
    writeFileSync(OUT + 'p6.xlsx', bytes);
  });
  it('a slicer of a pivot table is an Excel slicer, and comes back once', async () => {
    const w = book((d) => {
      d.rows = ['Producto'];
      d.values = [{ field: 'Ventas', agg: 'sum' }];
      d.selection = { Region: ['N'] };
      d.size = { rows: 4, cols: 2 };
    });
    const sheet = w.sheets.find((x) => x.name === 'Dinamica')!;
    sheet.slicers.push({ id: 'sl1', name: 'Region', caption: 'Region', target: { kind: 'pivot', id: 'p1' }, field: 'Region', selected: ['N'], x: 300, y: 40, width: 150, height: 120, columns: 1 });
    const bytes = await writeXlsx(w);
    const zip = await JSZip.loadAsync(bytes);
    const cache = await zip.file('xl/slicerCaches/slicerCache1.xml')!.async('string');
    expect(cache).toContain('<i x="0" s="1"/><i x="1"/>');
    expect(await zip.file('xl/drawings/drawing1.xml')!.async('string')).toContain('<sle:slicer');
    expect(await zip.file('xl/workbook.xml')!.async('string')).toContain('x14:slicerCache r:id=');
    mkdirSync(OUT, { recursive: true });
    writeFileSync(OUT + 'p7.xlsx', bytes);
    const back = (await readXlsx(bytes)).workbook;
    expect(back.sheets.find((x) => x.name === 'Dinamica')!.slicers).toHaveLength(1);
    // without the suite part the native slicer is what is read
    for (const n of Object.keys(zip.files)) if (n.startsWith('customXml/')) zip.remove(n);
    const native = (await readXlsx(await zip.generateAsync({ type: 'uint8array' }))).workbook;
    const sl = native.sheets.find((x) => x.name === 'Dinamica')!.slicers;
    expect(sl).toHaveLength(1);
    expect(sl[0]).toMatchObject({ field: 'Region', selected: ['N'] });
  });
});
