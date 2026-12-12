import { writeFileSync } from 'node:fs';
import { parseA1, Workbook } from '@suitenova/calc-engine';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';
import { writeXlsx } from './writer';

describe('slicers of tables are written as Excel slicers', () => {
  it('come back from the native parts', async () => {
    const w = new Workbook();
    const id = w.sheets[0]!.id;
    w.renameSheet(id, 'Datos');
    w.transact(() => {
      const rows = [['Region', 'Monto'], ['N', '10'], ['S', '20'], ['N', '30']];
      rows.forEach((r, i) => r.forEach((v, j) => w.setInput(id, i, j, v)));
    });
    const a = parseA1('A1')!;
    const b = parseA1('B4')!;
    w.createTable(id, { r1: a.row, c1: a.col, r2: b.row, c2: b.col }, { id: 't1', name: 'Tabla1' });
    w.editObjects(id, (s) => {
      s.slicers.push({ id: 's1', name: 'SegRegion', caption: 'Region', target: { kind: 'table', id: 't1' }, field: 'Region', selected: null, x: 300, y: 20, width: 150, height: 180, columns: 1 });
    });
    const bytes = await writeXlsx(w);
    if (process.env.TS_OUT) writeFileSync(process.env.TS_OUT, bytes);
    const r = await readXlsx(bytes);
    const s = r.workbook.sheets[0]!;
    expect(s.slicers).toHaveLength(1);
    expect(s.slicers[0]).toMatchObject({ name: 'SegRegion', field: 'Region', target: { kind: 'table' } });
  });
});
