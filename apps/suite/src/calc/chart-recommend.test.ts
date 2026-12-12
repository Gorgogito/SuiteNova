import { parseA1 } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { recommendCharts } from './chart-recommend';
import { CalcDoc } from './doc';

function doc(cells: Record<string, string>, range: string) {
  const d = new CalcDoc();
  d.locale = 'en';
  for (const [a, t] of Object.entries(cells)) {
    const p = parseA1(a)!;
    d.wb.setInput(d.activeSheetId, p.row, p.col, t);
  }
  const [x, y] = range.split(':') as [string, string];
  const p = parseA1(x)!;
  const q = parseA1(y)!;
  d.selectRange({ r1: p.row, c1: p.col, r2: q.row, c2: q.col });
  return d;
}

describe('recommended charts', () => {
  it('one series of positive values over a few categories: the pie is among them', () => {
    const d = doc({ A1: 'Region', B1: 'Ventas', A2: 'Norte', B2: '10', A3: 'Sur', B3: '20', A4: 'Este', B4: '5' }, 'A1:B4');
    const ids = recommendCharts(d).map((r) => r.id);
    expect(ids).toContain('pie');
    expect(ids[1] ?? ids[0]).toBeTruthy();
    expect(ids).toContain('column');
    expect(ids).not.toContain('columnStacked');
  });
  it('several series: stacked columns and a combo are offered', () => {
    const d = doc({ A1: 'Mes', B1: 'V', C1: 'C', A2: 'Ene', B2: '10', C2: '4', A3: 'Feb', B3: '20', C3: '6', A4: 'Mar', B4: '15', C4: '7' }, 'A1:C4');
    const ids = recommendCharts(d).map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['column', 'columnStacked', 'combo']));
    expect(ids).not.toContain('pie');
  });
  it('dates go first as a line and never as parts of a whole', () => {
    const d = doc({ A1: 'Fecha', B1: 'V', A2: '45000', B2: '10', A3: '45031', B3: '20', A4: '45061', B4: '5' }, 'A1:B4');
    d.wb.formatRange(d.activeSheetId, { r1: 1, c1: 0, r2: 3, c2: 0 }, { numFmt: 'yyyy-mm-dd' });
    const ids = recommendCharts(d).map((r) => r.id);
    expect(ids[0]).toBe('line');
    expect(ids).not.toContain('pie');
  });
  it('nothing to recommend without data', () => {
    expect(recommendCharts(doc({}, 'A1:B2'))).toEqual([]);
  });
});
