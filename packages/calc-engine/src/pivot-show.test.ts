import { describe, expect, it } from 'vitest';
import { parseA1 } from './addr';
import { newPivot, type PivotDef, type PivotValueField } from './objects';
import { PIVOT_LABELS_EN } from './pivot';
import { compileCalc } from './pivotcalc';
import { E, type Scalar } from './values';
import { Workbook } from './workbook';

// The same data and expected figures as measured in Excel 16 (rows Region > Prod, columns Anio, sum of Ventas).
const DATA: string[][] = [
  ['Region', 'Prod', 'Anio', 'Ventas'],
  ['N', 'a', '2023', '10'],
  ['N', 'b', '2023', '20'],
  ['N', 'c', '2023', '5'],
  ['N', 'a', '2024', '30'],
  ['N', 'b', '2024', '15'],
  ['S', 'a', '2023', '40'],
  ['S', 'b', '2023', '8'],
  ['S', 'c', '2024', '12'],
  ['S', 'a', '2024', '6'],
  ['S', 'c', '2023', '9'],
];

function pivot(value: Partial<PivotValueField>, extra: Partial<PivotDef> = {}, width = 3) {
  const w = new Workbook();
  w.pivotLabels = PIVOT_LABELS_EN;
  const id = w.sheets[0]!.id;
  w.renameSheet(id, 'Datos');
  w.transact(() => DATA.forEach((row, r) => row.forEach((v, c) => w.setInput(id, r, c, v))));
  const out = w.addSheet('Dinamica');
  const p = parseA1('A1')!;
  const def: PivotDef = { ...newPivot('p1', 'TD1', { sheet: 'Datos', ref: 'A1:D11' }, p.row, p.col), rows: ['Region', 'Prod'], cols: ['Anio'], values: [{ field: 'Ventas', agg: 'sum', ...value }], ...extra };
  w.addPivot(out.id, def, PIVOT_LABELS_EN);
  // the body: rows N a b c S a b c Grand (after the two header rows), columns 2023, 2024, Grand Total
  return Array.from({ length: 9 }, (_x, r) => Array.from({ length: width }, (_y, c) => w.getValue(out.id, 2 + r, 1 + c) as Scalar));
}

describe('pivot: show values as (figures measured in Excel)', () => {
  it('running total along Prod', () => {
    expect(pivot({ showAs: 'runningTotal', baseField: 'Prod' })).toEqual([
      [null, null, null],
      [10, 30, 40],
      [30, 45, 75],
      [35, 45, 80],
      [null, null, null],
      [40, 6, 46],
      [48, 6, 54],
      [57, 18, 75],
      [null, null, null],
    ]);
  });
  it('rank smallest to largest, and largest to smallest', () => {
    expect(pivot({ showAs: 'rankAsc', baseField: 'Prod' }).slice(1, 4)).toEqual([[2, 2, 3], [3, 1, 2], [1, null, 1]]);
    expect(pivot({ showAs: 'rankDesc', baseField: 'Prod' }).slice(1, 4)).toEqual([[2, 1, 1], [1, 2, 2], [3, null, 3]]);
  });
  it('difference from the previous item; the first one stays blank', () => {
    expect(pivot({ showAs: 'diff', baseField: 'Prod', baseItem: '(previous)' }).slice(1, 4)).toEqual([[null, null, null], [10, -15, -5], [-15, -15, -30]]);
  });
  it('percentage of and percentage difference from the previous item', () => {
    const of = pivot({ showAs: 'percentOf', baseField: 'Prod' });
    expect(of[1]).toEqual([1, 1, 1]);
    expect(of[2]).toEqual([2, 0.5, 0.875]);
    expect(of[3]![2]).toBeCloseTo(5 / 35);
    expect(of[3]![1]).toEqual(E.NULL);
    const d = pivot({ showAs: 'percentDiff', baseField: 'Prod' });
    expect(d[2]).toEqual([1, -0.5, -0.125]);
  });
  it('percentage of the parent column and row total', () => {
    const c = pivot({ showAs: 'percentOfParentCol' });
    expect(c[1]![0]).toBeCloseTo(10 / 35);
    expect(c[0]![0]).toBeCloseTo(35 / 92);
    const r = pivot({ showAs: 'percentOfParentRow' });
    expect(r[1]).toEqual([0.25, 0.75, 1]);
  });
  it('percentage running total and index', () => {
    const p = pivot({ showAs: 'percentRunning', baseField: 'Prod' });
    expect(p[1]![0]).toBeCloseTo(10 / 35);
    expect(p[1]![2]).toBeCloseTo(40 / 80);
    const i = pivot({ showAs: 'index' });
    expect(i[1]![0]).toBeCloseTo((10 * 155) / (40 * 92));
    expect(i[8]).toEqual([1, 1, 1]);
  });
});

describe('pivot: calculated fields', () => {
  it('works on the sums of each cell and can be used as a value', () => {
    const g = pivot({ field: 'Doble' }, { calcFields: [{ name: 'Doble', formula: '=Ventas*2' }], rows: ['Region'] });
    // rows: N, S, Grand
    expect(g.slice(0, 3)).toEqual([[70, 90, 160], [114, 36, 150], [184, 126, 310]]);
  });
  it('compiles formulas and explains the mistakes', () => {
    const ok = compileCalc("=IF('Mi campo'>0, Ventas/'Mi campo', 0)", ['Ventas', 'Mi campo']);
    expect(typeof ok).toBe('object');
    if (typeof ok === 'object') expect(ok.run((f) => (f === 'Ventas' ? 10 : 4))).toBe(2.5);
    expect(compileCalc('=Nada*2', ['Ventas'])).toMatch(/No existe el campo/);
    expect(compileCalc('=2*3', ['Ventas'])).toMatch(/al menos un campo/);
    expect(compileCalc('=Ventas/(', ['Ventas'])).toBeTypeOf('string');
    const div = compileCalc('=Ventas/Costo', ['Ventas', 'Costo']);
    if (typeof div === 'object') expect(div.run((f) => (f === 'Ventas' ? 1 : 0))).toBe(E.DIV0);
  });
});

describe('pivot: calculated items', () => {
  it('is a new item of the field worked out from the others and counted in the totals', () => {
    const g = pivot({}, { rows: ['Region'], calcItems: [{ field: 'Region', name: 'Dif', formula: "='N'-'S'" }] });
    // rows: Dif, N, S, Grand Total (Excel sorts the calculated item with the others and adds it to the totals)
    expect(g.slice(0, 4)).toEqual([[-22, 27, 5], [35, 45, 80], [57, 18, 75], [70, 90, 160]]);
  });
  it('works on a column field and keeps the rows below it', () => {
    const g = pivot({}, { rows: ['Region'], cols: ['Anio'], calcItems: [{ field: 'Anio', name: 'Cambio', formula: "='2024'-'2023'" }] }, 4);
    // columns: 2023, 2024, Cambio, Grand Total (which adds the calculated item)
    expect(g.slice(0, 3)).toEqual([[35, 45, 10, 90], [57, 18, -39, 36], [92, 63, -29, 126]]);
  });
});
