import { describe, expect, it } from 'vitest';
import { advancedMatches } from './advfilter';
import { Workbook } from './workbook';

// Expected rows measured with Excel 16 (Range.AdvancedFilter) over the same list.
function setup(crit: string[][], unique = false) {
  const wb = new Workbook();
  const sh = wb.sheets[0]!;
  const data = [['Nombre', 'Zona', 'Venta'], ['Ana', 'Norte', '10'], ['Beto', 'Sur', '25'], ['Ana', 'Norte', '10'], ['Carla', 'Norte', '40'], ['Alberto', 'Este', '5'], ['ana', 'Sur', '30']];
  data.forEach((r, i) => r.forEach((v, j) => wb.setInput(sh.id, i, j, v)));
  crit.forEach((r, i) => r.forEach((v, j) => v !== '' && wb.setInput(sh.id, i, 5 + j, v)));
  const rows = advancedMatches(sh, { list: { r1: 0, c1: 0, r2: 6, c2: 2 }, criteria: { r1: 0, c1: 5, r2: crit.length - 1, c2: 7 }, unique });
  return rows.map((r) => data[r]!.join('/'));
}
const H = ['Nombre', 'Zona', 'Venta'];

describe('advanced filter', () => {
  it('AND within a row', () => expect(setup([H, ['Ana', 'Norte', '']])).toEqual(['Ana/Norte/10', 'Ana/Norte/10']));
  it('OR between rows', () => expect(setup([H, ['Ana', '', ''], ['Carla', '', '']])).toEqual(['Ana/Norte/10', 'Ana/Norte/10', 'Carla/Norte/40', 'ana/Sur/30']));
  it('text matches the beginning, case blind', () => expect(setup([H, ['A', '', '']]).length).toBe(4));
  it('numbers and wildcards', () => {
    expect(setup([H, ['', '', '>20']])).toEqual(['Beto/Sur/25', 'Carla/Norte/40', 'ana/Sur/30']);
    expect(setup([H, ['A*o', '', '']])).toEqual(['Alberto/Este/5']);
  });
  it('unique records only', () => expect(setup([H, ['Ana', '', '']], true)).toEqual(['Ana/Norte/10', 'ana/Sur/30']));
  it('an empty criteria row matches everything', () => expect(setup([H, ['', '', ''], ['Carla', '', '']]).length).toBe(6));
});
