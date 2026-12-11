import { describe, expect, it } from 'vitest';
import { parseFormula } from './parser';
import { evalFrom, evalRestart, evalStep, evalView } from './evalsteps';
import { Workbook } from './workbook';

function run(cells: Record<string, string>, formula: string) {
  const wb = new Workbook();
  const id = wb.sheets[0]!.id;
  const put = (a: string, t: string) => {
    const m = /^([A-Z]+)(\d+)$/.exec(a)!;
    wb.setInput(id, Number(m[2]) - 1, m[1]!.charCodeAt(0) - 65, t);
  };
  for (const [a, t] of Object.entries(cells)) put(a, t);
  put('Z9', '=' + formula);
  let st = evalFrom(id, 8, 25, parseFormula(formula));
  const texts: string[] = [];
  for (let i = 0; i < 40; i++) {
    const v = evalView(st);
    texts.push(v.text);
    if (v.done) break;
    st = evalStep(wb, st);
  }
  return { wb, id, texts, st };
}

describe('Evaluate Formula', () => {
  it('steps leftmost and innermost first and ends at the value of the cell', () => {
    const { wb, id, texts } = run({ A1: '10', B1: '1', B2: '2', B3: '3' }, 'IF(A1>5,SUM(B1:B3),0)');
    expect(texts[0]).toBe('IF(A1>5,SUM(B1:B3),0)');
    expect(texts[1]).toBe('IF(10>5,SUM(B1:B3),0)');
    expect(texts[2]).toBe('IF(TRUE,SUM(B1:B3),0)');
    expect(texts[3]).toBe('SUM(B1:B3)');
    expect(texts.at(-1)).toBe('6');
    expect(wb.getValue(id, 8, 25)).toBe(6);
  });
  it('shows the false branch and text results in quotes', () => {
    const { texts } = run({ A1: '1' }, 'IF(A1>5,"mucho","poco")&"!"');
    expect(texts.at(-1)).toBe('"poco!"');
  });
  it('keeps a reference where the function needs the reference', () => {
    const { texts } = run({ A1: '1', A2: '1', B1: '5', B2: '7' }, 'SUMIF(A1:A2,1,B1:B2)+1');
    expect(texts[1]).toBe('12+1');
    expect(texts.at(-1)).toBe('13');
  });
  it('an error is shown as its code and can be restarted', () => {
    const { texts, st } = run({}, '1/0');
    expect(texts.at(-1)).toBe('#DIV/0!');
    expect(evalView(evalRestart(st)).text).toBe('1/0');
  });
});

import { evalStepInto } from './evalsteps';
describe('Step In', () => {
  it('goes into the formula of the referenced cell', () => {
    const { wb, id } = run({ A1: '2', B1: '=A1*3' }, 'B1+1');
    void wb;
    const wb2 = new Workbook();
    const sid = wb2.sheets[0]!.id;
    wb2.setInput(sid, 0, 0, '2');
    wb2.setInput(sid, 0, 1, '=A1*3');
    const st = evalFrom(sid, 5, 5, parseFormula('B1+1'));
    const inner = evalStepInto(wb2, st)!;
    expect(evalView(inner).text).toBe('A1*3');
    expect(id).toBeDefined();
    expect(evalStepInto(wb2, evalStep(wb2, st))).toBeNull();
  });
});
