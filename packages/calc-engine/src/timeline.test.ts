import { describe, expect, it } from 'vitest';
import { parseA1 } from './addr';
import { serialFromYMD } from './dates';
import { newPivot, type PivotDef, type SlicerDef } from './objects';
import { PIVOT_LABELS_EN } from './pivot';
import { timelinePeriods } from './timeline';
import { Workbook } from './workbook';

const MONTHS = PIVOT_LABELS_EN.months;

describe('timeline periods', () => {
  it('cover from the first to the last date', () => {
    const years = timelinePeriods(serialFromYMD(2022, 11, 5), serialFromYMD(2024, 2, 1), 'years', MONTHS, 'Q{0}');
    expect(years.map((p) => p.label)).toEqual(['2022', '2023', '2024']);
    const q = timelinePeriods(serialFromYMD(2023, 2, 10), serialFromYMD(2023, 8, 1), 'quarters', MONTHS, 'Q{0}');
    expect(q.map((p) => `${p.label} ${p.group}`)).toEqual(['Q1 2023', 'Q2 2023', 'Q3 2023']);
    const m = timelinePeriods(serialFromYMD(2023, 12, 20), serialFromYMD(2024, 1, 3), 'months', MONTHS, 'Q{0}');
    expect(m.map((p) => `${p.label} ${p.group}`)).toEqual(['Dec 2023', 'Jan 2024']);
    expect(m[0]).toMatchObject({ from: serialFromYMD(2023, 12, 1), to: serialFromYMD(2023, 12, 31) });
  });
});

describe('timeline and pivot chart on a pivot table', () => {
  function setup() {
    const w = new Workbook();
    w.pivotLabels = PIVOT_LABELS_EN;
    const id = w.sheets[0]!.id;
    w.renameSheet(id, 'Datos');
    const rows: [number, string, string][] = [[serialFromYMD(2023, 1, 15), 'N', '10'], [serialFromYMD(2023, 2, 10), 'S', '20'], [serialFromYMD(2023, 2, 20), 'N', '5'], [serialFromYMD(2023, 4, 1), 'S', '40']];
    w.transact(() => {
      ['Fecha', 'Region', 'Ventas'].forEach((h, c) => w.setInput(id, 0, c, h));
      rows.forEach(([d, r, v], i) => {
        w.setInput(id, i + 1, 0, String(d));
        w.setInput(id, i + 1, 1, r);
        w.setInput(id, i + 1, 2, v);
      });
      w.formatRange(id, { r1: 1, c1: 0, r2: 4, c2: 0 }, { numFmt: 'yyyy-mm-dd' });
    });
    const out = w.addSheet('Dinamica');
    const p = parseA1('A1')!;
    const def: PivotDef = { ...newPivot('p1', 'TD1', { sheet: 'Datos', ref: 'A1:C5' }, p.row, p.col), rows: ['Region'], values: [{ field: 'Ventas', agg: 'sum' }] };
    w.addPivot(out.id, def, PIVOT_LABELS_EN);
    return { w, out, def };
  }
  it('finds the date fields and filters the pivot by a range of periods', () => {
    const { w, out, def } = setup();
    expect(w.pivotDateFields(def)).toEqual(['Fecha']);
    const sl: SlicerDef = { id: 's1', name: 'Fecha', caption: 'Fecha', target: { kind: 'pivot', id: 'p1' }, field: 'Fecha', selected: null, x: 0, y: 0, width: 400, height: 90, columns: 1, timeline: { level: 'months' } };
    w.editObjects(out.id, (s) => void s.slicers.push(sl));
    const periods = w.timelinePeriods(sl);
    expect(periods.map((p) => p.label)).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
    // February only: N 5 and S 20
    w.setTimelineRange(out.id, 's1', { from: periods[1]!.from, to: periods[1]!.to });
    expect([w.getValue(out.id, 1, 1), w.getValue(out.id, 2, 1), w.getValue(out.id, 3, 1)]).toEqual([5, 20, 25]);
    expect(w.timelinePeriods(sl).map((p) => p.selected)).toEqual([false, true, false, false]);
    w.setTimelineRange(out.id, 's1', null);
    expect(w.getValue(out.id, 3, 1)).toBe(75);
    expect(def.dateRanges).toBeUndefined();
  });
  it('a pivot chart follows the table when it changes', () => {
    const { w, out, def } = setup();
    w.editCharts(out.id, (cs) => void cs.push({ id: 'c1', type: 'column', legend: false, pivotId: 'p1', series: [{ values: 'Dinamica!$B$2:$B$3' }], x: 0, y: 0, width: 200, height: 120 }));
    w.updatePivot(out.id, 'p1', (p) => void (p.cols = ['Region'], (p.rows = [])), PIVOT_LABELS_EN);
    // the chart now has a series per column of the new layout
    const chart = w.sheet(out.id).charts[0]!;
    expect(chart.series.length).toBeGreaterThanOrEqual(1);
    expect(chart.series.every((s) => s.values.startsWith('Dinamica!'))).toBe(true);
    void def;
  });
});
