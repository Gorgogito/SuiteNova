import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { odsFormula, readOds } from './ods';

async function ods(rows: string, name = 'Datos') {
  const z = new JSZip();
  z.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet');
  z.file('content.xml', `<?xml version="1.0"?><office:document-content xmlns:office="urn:o" xmlns:table="urn:t" xmlns:text="urn:x"><office:body><office:spreadsheet><table:table table:name="${name}">${rows}</table:table></office:spreadsheet></office:body></office:document-content>`);
  return z.generateAsync({ type: 'uint8array' });
}

describe('ods', () => {
  it('translates formulas', () => {
    expect(odsFormula('of:=SUM([.A1:.B2];[$Hoja2.C3])')).toBe('=SUM(A1:B2,Hoja2!C3)');
    expect(odsFormula("of:=[.A1]+[$'Mi hoja'.B1:.B3]")).toBe("=A1+'Mi hoja'!B1:B3");
    expect(odsFormula('of:=IF([.A1]>1;"a;b";"c")')).toBe('=IF(A1>1,"a;b","c")');
  });
  it('reads values, repeats, dates, formulas and merges', async () => {
    const bytes = await ods(`
      <table:table-row><table:table-cell office:value-type="string"><text:p>Nombre</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="5"/><table:table-cell office:value-type="float" office:value="7" table:number-columns-repeated="2"/></table:table-row>
      <table:table-row table:number-rows-repeated="2"><table:table-cell office:value-type="percentage" office:value="0.25"/><table:table-cell table:number-columns-repeated="3"/><table:table-cell office:value-type="date" office:date-value="2024-03-01"/></table:table-row>
      <table:table-row><table:table-cell table:formula="of:=SUM([.B1:.D1])" office:value-type="float" office:value="19" table:number-columns-spanned="2" table:number-rows-spanned="1"/><table:covered-table-cell/><table:table-cell office:value-type="boolean" office:boolean-value="true"/><table:table-cell office:value-type="string" office:string-value="=no"/></table:table-row>`);
    const { workbook: wb } = await readOds(bytes);
    const s = wb.sheets[0]!;
    expect(s.name).toBe('Datos');
    const v = (r: number, c: number) => wb.getValue(s.id, r, c);
    expect([v(0, 0), v(0, 1), v(0, 2), v(0, 3)]).toEqual(['Nombre', 5, 7, 7]);
    expect(v(1, 0)).toBe(0.25);
    expect(v(2, 0)).toBe(0.25);
    expect(v(1, 4)).toBe(45352);
    expect(v(3, 0)).toBe(19);
    expect(v(3, 2)).toBe(true);
    expect(v(3, 3)).toBe("=no");
    expect(s.merges).toHaveLength(1);
  });
});
