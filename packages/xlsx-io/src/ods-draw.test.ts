import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readOds } from './ods';
import { odsPx, odsRange } from './ods-draw';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const content = `<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:table="t" xmlns:draw="d" xmlns:svg="s" xmlns:text="x" xmlns:xlink="l" xmlns:style="st" xmlns:chart="c">
<office:automatic-styles><style:style style:name="ch1"><style:chart-properties chart:vertical="true"/></style:style></office:automatic-styles>
<office:body><office:spreadsheet><table:table table:name="Datos"><table:shapes>
<draw:frame draw:name="Logo" svg:x="2.54cm" svg:y="1in" svg:width="96px" svg:height="48px"><draw:image xlink:href="Pictures/a.png"/></draw:frame>
<draw:frame svg:x="0cm" svg:y="5cm" svg:width="10cm" svg:height="6cm"><draw:object xlink:href="./Object 1"/></draw:frame></table:shapes>
<table:table-row><table:table-cell office:value-type="float" office:value="3"/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
const chart = `<office:document-content xmlns:office="o" xmlns:chart="c" xmlns:table="t" xmlns:text="x" xmlns:style="st"><office:automatic-styles><style:style style:name="ch1"><style:chart-properties chart:vertical="true"/></style:style></office:automatic-styles><office:body><office:chart><chart:chart chart:class="chart:bar"><chart:title><text:p>Ventas</text:p></chart:title><chart:legend/><chart:plot-area chart:style-name="ch1"><chart:categories table:cell-range-address="Datos.$A$2:.$A$4"/><chart:series chart:values-cell-range-address="Datos.$B$2:.$B$4" chart:label-cell-address="Datos.$B$1"/></chart:plot-area></chart:chart></office:chart></office:body></office:document-content>`;

describe('pictures and charts of .ods', () => {
  it('converts lengths and ranges', () => {
    expect(odsPx('2.54cm')).toBeCloseTo(96);
    expect(odsPx('1in')).toBe(96);
    expect(odsRange("$'Mi hoja'.A1:.A4")).toBe("'Mi hoja'!A1:A4");
    expect(odsRange('Datos.$B$2:.$B$4')).toBe('Datos!$B$2:$B$4');
  });
  it('imports a picture and a chart', async () => {
    const z = new JSZip();
    z.file('content.xml', content);
    z.file('Pictures/a.png', PNG);
    z.file('Object 1/content.xml', chart);
    const r = await readOds(await z.generateAsync({ type: 'uint8array' }));
    const s = r.workbook.sheets[0]!;
    expect(s.images).toHaveLength(1);
    expect(s.images[0]).toMatchObject({ name: 'Logo', x: 96, y: 96, width: 96, height: 48 });
    expect(s.charts).toHaveLength(1);
    expect(s.charts[0]).toMatchObject({ type: 'bar', title: 'Ventas', legend: true, series: [{ values: 'Datos!$B$2:$B$4', categories: 'Datos!$A$2:$A$4', nameRef: 'Datos!$B$1' }] });
  });
});
