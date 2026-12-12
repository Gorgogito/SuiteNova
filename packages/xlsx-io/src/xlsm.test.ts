import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { Workbook } from '@suitenova/calc-engine';
import { readWorkbook, writeXlsm } from './index';

describe('xlsm', () => {
  it('keeps the macro project byte for byte and marks the book as macro-enabled', async () => {
    const wb = new Workbook();
    wb.setInput(wb.sheets[0]!.id, 0, 0, '42');
    const vba = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 255);
    const bytes = await writeXlsm(wb, vba);
    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file('[Content_Types].xml')!.async('string')).toContain('application/vnd.ms-excel.sheet.macroEnabled.main+xml');
    expect(await zip.file('xl/_rels/workbook.xml.rels')!.async('string')).toContain('relationships/vbaProject');
    const back = await readWorkbook(bytes);
    expect(back.vba).toEqual(vba);
    expect(back.workbook.getValue(back.workbook.sheets[0]!.id, 0, 0)).toBe(42);
    expect(back.warnings.join(' ')).toContain('.xlsm');
  });
});
