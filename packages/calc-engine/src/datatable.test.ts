import { describe, expect, it } from 'vitest';
import { computeDataTable } from './datatable';
import { Workbook } from './workbook';

// Values measured with Excel 16 (Range.Table) on: A1=2, A2=3, A3==A1*10+A2.
function sheet() {
  const wb = new Workbook();
  const id = wb.sheets[0]!.id;
  wb.setInput(id, 0, 0, '2');
  wb.setInput(id, 1, 0, '3');
  wb.setInput(id, 2, 0, '=A1*10+A2');
  return { wb, id };
}

describe('data table', () => {
  it('two variables', () => {
    const { wb, id } = sheet();
    wb.setInput(id, 0, 3, '=A3');
    wb.setInput(id, 0, 4, '1');
    wb.setInput(id, 0, 5, '2');
    [5, 6, 7].forEach((v, i) => wb.setInput(id, i + 1, 3, String(v)));
    const v = computeDataTable(wb, id, { ref: { r1: 1, c1: 4, r2: 3, c2: 5 }, dt2D: true, dtr: true, rowInput: { row: 0, col: 0 }, colInput: { row: 1, col: 0 } });
    expect(v[0]![0]).toBe(15);
    expect(v[2]![1]).toBe(27);
    // the workbook is left as it was
    expect(wb.getValue(id, 2, 0)).toBe(23);
  });
  it('one variable down a column', () => {
    const { wb, id } = sheet();
    wb.setInput(id, 0, 8, '=A3');
    [7, 8, 9].forEach((v, i) => wb.setInput(id, i + 1, 7, String(v)));
    const v = computeDataTable(wb, id, { ref: { r1: 1, c1: 8, r2: 3, c2: 8 }, dt2D: false, dtr: false, colInput: { row: 0, col: 0 } });
    expect(v.map((l) => l[0])).toEqual([73, 83, 93]);
  });
  it('one variable along a row', () => {
    const { wb, id } = sheet();
    wb.setInput(id, 1, 10, '=A3');
    [1, 2, 3].forEach((v, i) => wb.setInput(id, 0, 11 + i, String(v)));
    const v = computeDataTable(wb, id, { ref: { r1: 1, c1: 11, r2: 1, c2: 13 }, dt2D: false, dtr: true, rowInput: { row: 1, col: 0 } });
    expect(v[0]).toEqual([21, 22, 23]);
  });
});
