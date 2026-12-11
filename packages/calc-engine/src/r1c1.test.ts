import { describe, expect, it } from 'vitest';
import { localizeFormula } from './locale';
import { r1c1ToA1 } from './r1c1';

// Expected texts measured with Excel 16 (Range.FormulaR1C1 / Range.Formula) for a formula in C5.
describe('R1C1 reference style', () => {
  const at = { row: 4, col: 2 };
  const show = (f: string) => localizeFormula(f, 'en', at);
  it('prints like Excel', () => {
    expect(show('A1+$B$2+B$3+$C4+SUM(A:A)+SUM(1:2)+SUM(A1:B2)')).toBe('R[-4]C[-2]+R2C2+R3C[-1]+R[-1]C3+SUM(C[-2])+SUM(R[-4]:R[-3])+SUM(R[-4]C[-2]:R[-3]C[-1])');
    expect(show('C5+D6')).toBe('RC+R[1]C[1]');
    expect(show('SUM($A:B)+SUM(A$1:$B2)')).toBe('SUM(C1:C[-1])+SUM(R1C[-2]:R[-3]C2)');
    expect(show('Sheet1!A1+Sheet1!$B$2')).toBe('Sheet1!R[-4]C[-2]+Sheet1!R2C2');
    expect(show('IF(C5>0,"R1C1",C6)')).toBe('IF(RC>0,"R1C1",R[1]C)');
  });
  it('reads like Excel and leaves text and functions alone', () => {
    expect(r1c1ToA1('R[-1]C[1]+R2C3+RC+R[1]C', 4, 2)).toBe('D4+$C$2+C5+C6');
    expect(r1c1ToA1('IF(RC>0,"R1C1",RAND())', 4, 2)).toBe('IF(C5>0,"R1C1",RAND())');
    expect(r1c1ToA1('R[-9]C', 4, 2)).toBe('#REF!');
  });
  it('round trips', () => {
    const f = 'SUM(A1:B2)+$C$3*D5';
    expect(r1c1ToA1(show(f), 4, 2)).toBe(f);
  });
});
