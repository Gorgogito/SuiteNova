import { Workbook } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { dependentsOf, precedentsOf, traceArrows } from './audit';
import { CHECK_KINDS, scanSheet } from './errcheck';

function book(cells: Record<string, string>) {
  const wb = new Workbook();
  const id = wb.sheets[0]!.id;
  for (const [a, t] of Object.entries(cells)) {
    const m = /^([A-Z]+)(\d+)$/.exec(a)!;
    wb.setInput(id, Number(m[2]) - 1, m[1]!.charCodeAt(0) - 65, t);
  }
  return { wb, id, sheet: wb.sheets[0]! };
}

describe('auditing arrows', () => {
  it('precedents and dependents of a cell', () => {
    const { wb, id } = book({ A1: '1', A2: '2', B1: '=SUM(A1:A2)', C1: '=B1*2' });
    expect(precedentsOf(wb, { sheetId: id, row: 0, col: 1 })).toEqual([{ sheetId: id, rect: { r1: 0, c1: 0, r2: 1, c2: 0 } }]);
    expect(dependentsOf(wb, { sheetId: id, row: 0, col: 1 })).toEqual([{ sheetId: id, row: 0, col: 2 }]);
    expect(dependentsOf(wb, { sheetId: id, row: 1, col: 0 }).length).toBe(1);
  });
  it('each level adds the precedents of the previous one', () => {
    const { wb, id } = book({ A1: '1', B1: '=A1+1', C1: '=B1+1' });
    const root = { sheetId: id, row: 0, col: 2 };
    expect(traceArrows(wb, [{ ...root, prec: 1, dep: 0 }]).length).toBe(1);
    expect(traceArrows(wb, [{ ...root, prec: 2, dep: 0 }]).length).toBe(2);
    expect(traceArrows(wb, [{ ...root, prec: 9, dep: 0 }]).length).toBe(2);
  });
  it('an arrow that carries an error is marked', () => {
    const { wb, id } = book({ A1: '=1/0', B1: '=A1+1' });
    expect(traceArrows(wb, [{ sheetId: id, row: 0, col: 1, prec: 1, dep: 0 }])[0]!.error).toBe(true);
  });
  it('follows a reference to another sheet', () => {
    const { wb, id } = book({ A1: '5' });
    const s2 = wb.addSheet('Datos');
    wb.setInput(s2.id, 0, 0, `=Hoja1!A1*2`);
    const arrows = traceArrows(wb, [{ sheetId: s2.id, row: 0, col: 0, prec: 1, dep: 0 }]);
    expect(arrows[0]!.from.sheetId).toBe(id);
  });
});

describe('error checking', () => {
  const rules = new Set(CHECK_KINDS);
  const kinds = (cells: Record<string, string>) => {
    const { wb, sheet } = book(cells);
    return scanSheet(wb, sheet, rules, new Set()).map((i) => `${String.fromCharCode(65 + i.col)}${i.row + 1}:${i.kind}`);
  };
  it('a formula that gives an error', () => expect(kinds({ A1: '=1/0' })).toEqual(['A1:error']));
  it('a number stored as text', () => expect(kinds({ A1: "'123" })).toEqual(['A1:textNumber']));
  it('a formula that breaks the pattern of its neighbours', () => {
    expect(kinds({ A1: '1', A2: '2', A3: '3', B1: '=A1*2', B2: '=A2*3', B3: '=A3*2' })).toEqual(['B2:inconsistent']);
  });
  it('a sum that leaves out the number above it', () => {
    expect(kinds({ A1: '1', A2: '2', A3: '3', A4: '=SUM(A2:A3)' })).toEqual(['A4:omitsAdjacent']);
    expect(kinds({ A1: '1', A2: '2', A3: '3', A4: '=SUM(A1:A3)' })).toEqual([]);
  });
  it('ignored errors are skipped', () => {
    const { wb, sheet, id } = book({ A1: '=1/0' });
    expect(scanSheet(wb, sheet, rules, new Set([`${id}:0:0:error`]))).toEqual([]);
  });
});

describe('auditing through names and tables', () => {
  it('a defined name leads to the cells it names', () => {
    const { wb, id } = book({ A1: '1', A2: '2', C1: '=SUM(Datos)' });
    wb.defineName('Datos', '=Hoja1!$A$1:$A$2');
    expect(precedentsOf(wb, { sheetId: id, row: 0, col: 2 })).toEqual([{ sheetId: id, rect: { r1: 0, c1: 0, r2: 1, c2: 0 } }]);
  });
});
