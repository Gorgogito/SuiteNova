import JSZip from 'jszip';
import { Workbook, newPivot, parseA1 } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { writeXlsx } from './writer';

async function book(range?: { from: number; to: number }) {
  const w = new Workbook();
  const id = w.sheets[0]!.id;
  w.renameSheet(id, 'Datos');
  // dates: 2023-01-15, 02-25, 03-31, 04-01 (serials) with sales
  const rows: (string | number)[][] = [['Fecha', 'Region', 'Ventas'], [44941, 'N', 10], [44972, 'S', 20], [45016, 'N', 5], [45017, 'S', 40]];
  rows.forEach((r, i) => r.forEach((v, c) => w.setInput(id, i, c, String(v))));
  w.formatRange(id, { r1: 1, c1: 0, r2: 4, c2: 0 }, { numFmt: 'yyyy-mm-dd' });
  const out = w.addSheet('Din');
  const p = parseA1('A3')!;
  w.addPivot(out.id, { ...newPivot('p1', 'Dinamica1', { sheet: 'Datos', ref: 'A1:C5' }, p.row, p.col), rows: ['Region'], cols: [], filters: [], values: [{ field: 'Ventas', agg: 'sum' as const }], ...(range ? { dateRanges: { Fecha: range } } : {}) });
  w.sheets.find((s) => s.name === 'Din')!.slicers.push({ id: 's1', name: 'Fecha', caption: 'Fecha', target: { kind: 'pivot', id: 'p1' }, field: 'Fecha', selected: null, x: 300, y: 20, width: 300, height: 120, columns: 1, timeline: { level: 'months', ...(range ? { from: range.from, to: range.to } : {}) } } as never);
  return writeXlsx(w);
}

describe('native timeline', () => {
  it('writes the timeline parts, the date cache field and the references', async () => {
    const bytes = await book({ from: 44986, to: 45016 });
    if (process.env.TL_OUT) (await import('node:fs')).writeFileSync(process.env.TL_OUT, bytes);
    const z = await JSZip.loadAsync(bytes);
    const cache = await z.file('xl/timelineCaches/timelineCache1.xml')!.async('string');
    expect(cache).toContain('sourceName="Fecha"');
    expect(cache).toContain('filterType="dateBetween"');
    expect(cache).toContain('startDate="2023-03-01T00:00:00" endDate="2023-03-31T00:00:00"');
    expect(await z.file('xl/timelines/timeline1.xml')!.async('string')).toContain('level="2"');
    expect(await z.file('xl/pivotCache/pivotCacheDefinition1.xml')!.async('string')).toContain('containsDate="1"');
    expect(await z.file('xl/workbook.xml')!.async('string')).toContain('x15:timelineCacheRef');
    expect(await z.file('xl/drawings/drawing1.xml')!.async('string')).toContain('tsle:timeslicer');
  });
});

describe('native timeline read back', () => {
  it('gives the timeline and its date range back from the native parts alone', async () => {
    const { readXlsx } = await import('./reader');
    const z = await JSZip.loadAsync(await book({ from: 44986, to: 45016 }));
    for (const f of Object.keys(z.files)) if (/suite/i.test(f)) z.remove(f);
    const back = (await readXlsx(await z.generateAsync({ type: 'uint8array' }))).workbook;
    const sh = back.sheets.find((s) => s.name === 'Din')!;
    expect(sh.slicers.length).toBe(1);
    expect(sh.slicers[0]!.timeline).toEqual({ level: 'months', from: 44986, to: 45016 });
    expect(sh.pivots[0]!.dateRanges).toEqual({ Fecha: { from: 44986, to: 45016 } });
  });
});
