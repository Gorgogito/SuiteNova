import { describe, expect, it } from 'vitest';
import { planSubtotals } from './subtotal';

const t = (s: string) => s;
const zones = ['Este', 'Norte', 'Norte', 'Sur', 'Sur', 'Sur'];
const plan = (below: boolean, fn = 9) => planSubtotals(zones, zones.map(() => false), { groupCol: 0, fn, totalCols: [1], below }, t);

describe('subtotal plan', () => {
  it('below: a subtotal after each group and the grand total at the end (as Excel)', () => {
    const p = plan(true);
    expect(p.map((e) => (e.kind === 'data' ? `d${e.src}` : e.label))).toEqual(['d0', 'Total Este', 'd1', 'd2', 'Total Norte', 'd3', 'd4', 'd5', 'Total Sur', 'Total general']);
    // Excel: Total Norte = SUBTOTAL(9,B4:B5) with the header in row 1 → output positions 2..3, grand B2:B9 → 0..7
    expect(p[4]).toMatchObject({ from: 2, to: 3 });
    expect(p[9]).toMatchObject({ from: 0, to: 7 });
  });
  it('above: the subtotal before its group and the grand total first', () => {
    const p = plan(false);
    expect(p.map((e) => (e.kind === 'data' ? `d${e.src}` : e.label))).toEqual(['Total general', 'Total Este', 'd0', 'Total Norte', 'd1', 'd2', 'Total Sur', 'd3', 'd4', 'd5']);
    expect(p[3]).toMatchObject({ from: 4, to: 5 });
    expect(p[0]).toMatchObject({ from: 2, to: 9 });
  });
  it('names the grand total by function', () => {
    expect(plan(true, 4).at(-1)!).toMatchObject({ label: 'Máximo general' });
    expect(plan(true, 4)[1]).toMatchObject({ label: 'Máx. Este' });
  });
});
