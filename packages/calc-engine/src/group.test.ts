import { describe, expect, it } from 'vitest';
import { Workbook } from './workbook';

describe('grouped sheets', () => {
  it('mirrorPatch repeats the cells of a change in the other sheets, and undoes with it', () => {
    const wb = new Workbook();
    const a = wb.sheets[0]!.id;
    const b = wb.addSheet('B').id;
    const patch = wb.transact(() => wb.setInput(a, 0, 0, '=1+1'));
    const mirrored = wb.mirrorPatch(patch, a, [b]);
    expect(wb.getValue(b, 0, 0)).toBe(2);
    wb.applyPatch(mirrored, true);
    expect(wb.getCell(b, 0, 0)).toBeUndefined();
  });
});
