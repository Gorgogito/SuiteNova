import { describe, expect, it } from 'vitest';
import { consolidateByLabels, consolidateByPosition, flashFill, goalSeek, linearFit } from './whatif';

describe('goal seek (Excel reaches these within its 0.001 tolerance)', () => {
  it('linear', () => expect(goalSeek((x) => 2 * x + 3, 10, 1).x).toBeCloseTo(3.5, 3));
  it('square root of 2', () => {
    const r = goalSeek((x) => x * x, 2, 1);
    expect(r.found).toBe(true);
    expect(Math.abs(r.fx - 2)).toBeLessThan(0.001);
  });
  it('exp and a flat start', () => {
    expect(goalSeek((x) => Math.exp(x), 10, 0).x).toBeCloseTo(2.30258, 3);
    expect(Math.abs(goalSeek((x) => x * x - 4, 0, 0).x)).toBeCloseTo(2, 2);
  });
  it('no solution and constants are reported as not found', () => {
    expect(goalSeek((x) => x * x + 1, 0, 1).found).toBe(false);
    expect(goalSeek(() => 5, 10, 1).found).toBe(false);
  });
});

describe('consolidate', () => {
  const a = [['', 'Q1', 'Q2'], ['Norte', 1, 2], ['Sur', 3, 4]];
  const b = [['', 'Q2', 'Q3'], ['sur', 10, 20], ['Este', 5, 6]];
  it('by position adds the cells in the same place', () => expect(consolidateByPosition([[[1, 2], [3, 4]], [[10, 20], [30, 40]]], 'SUM')).toEqual([[11, 22], [33, 44]]));
  it('by labels joins equal labels case blind and keeps the order of appearance', () => {
    expect(consolidateByLabels([a, b], 'SUM', true, true)).toEqual([
      [null, 'Q1', 'Q2', 'Q3'],
      ['Norte', 1, 2, null],
      ['Sur', 3, 14, 20],
      ['Este', null, 5, 6],
    ]);
  });
});

describe('linear fit', () => {
  it('fits a line', () => {
    const f = linearFit([1, 2, 3, 4], [3, 5, 7, 9])!;
    expect(f.slope).toBeCloseTo(2);
    expect(f.intercept).toBeCloseTo(1);
  });
});

describe('flash fill', () => {
  const run = (ex: [string[], string][], rows: string[][]) => flashFill(ex.map(([row, out]) => ({ row, out })), rows);
  it('one example for the second word takes the rest of the text, as Excel does', () => expect(run([[['Ana García'], 'García']], [['Luis Pérez Gómez'], ['Pedro']])).toEqual(['Pérez Gómez', null]));
  it('takes the first name', () => expect(run([[['Ana García'], 'Ana']], [['Luis Pérez'], ['María Ruiz']])).toEqual(['Luis', 'María']));
  it('takes the last word once an example tells it from the second one', () => expect(run([[['Ana García'], 'García'], [['Luis Pérez Gómez'], 'Gómez']], [['Rosa Díaz Soto']])).toEqual(['Soto']));
  it('joins columns with a literal', () => expect(run([[['Ana', 'García'], 'García, Ana']], [['Luis', 'Pérez']])).toEqual(['Pérez, Luis']));
  it('initials and case', () => expect(run([[['Ana García'], 'A. GARCÍA']], [['Luis Pérez']])).toEqual(['L. PÉREZ']));
  it('formats a phone number by position', () => expect(run([[['5551234567'], '(555) 123-4567']], [['5559876543']])).toEqual(['(555) 987-6543']));
  it('returns null when nothing is explained', () => expect(run([[['abc'], 'xyz']], [['def']])).toEqual([null]));
});
