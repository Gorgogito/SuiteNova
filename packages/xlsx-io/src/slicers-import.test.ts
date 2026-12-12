import { Workbook } from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';
import { writeXlsx } from './writer';

const XDR = 'xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

describe('slicers of tables written by Excel', () => {
  it('are read with their column, place and the items they keep', async () => {
    const wb = new Workbook();
    const id = wb.sheets[0]!.id;
    for (const [r, row] of [['Region', 'Ventas'], ['N', '10'], ['S', '20'], ['E', '5']].entries()) row.forEach((v, c) => wb.setInput(id, r, c, v));
    wb.editObjects(id, (s) => void s.tables.push({ id: 't1', name: 'Tabla1', ref: { r1: 0, c1: 0, r2: 3, c2: 1 }, header: true, totals: false, style: 'TableStyleMedium2', stripes: true, columns: [{ name: 'Region' }, { name: 'Ventas' }], filter: { range: { r1: 0, c1: 0, r2: 3, c2: 1 }, columns: {}, sort: [] } } as never));
    wb.editCharts(id, (cs) => void cs.push({ id: 'c1', type: 'column', legend: false, series: [{ values: 'Hoja1!$B$2:$B$4' }], x: 10, y: 10, width: 200, height: 120 }));
    const bytes = await writeXlsx(wb);
    const zip = await JSZip.loadAsync(bytes);
    const tablePath = Object.keys(zip.files).find((p) => /xl\/tables\/table\d+\.xml$/.test(p));
    expect(tablePath).toBeTruthy();
    const tableXml = await zip.file(tablePath!)!.async('string');
    const tid = /<table [^>]*\bid="(\d+)"/.exec(tableXml)![1];
    // give the table a filter that hides S, as the slicer of Excel does
    zip.file(tablePath!, tableXml.replace('<tableColumns', '<autoFilter ref="A1:B4"><filterColumn colId="0"><filters><filter val="E"/><filter val="N"/></filters></filterColumn></autoFilter><tableColumns'));
    zip.file('xl/slicers/slicer1.xml', '<slicers xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><slicer name="Region" cache="Slicer_Region" caption="Región" columnCount="2"/></slicers>');
    zip.file('xl/slicerCaches/slicerCache1.xml', `<slicerCacheDefinition xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="Slicer_Region" sourceName="Region"><extLst><x:ext uri="{2F2917AC-EB37-4324-AD4E-5DD8C200BD13}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:tableSlicerCache tableId="${tid}" column="1"/></x:ext></extLst></slicerCacheDefinition>`);
    const wbRels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
    zip.file('xl/_rels/workbook.xml.rels', wbRels.replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.microsoft.com/office/2007/relationships/slicerCache" Target="slicerCaches/slicerCache1.xml"/></Relationships>'));
    const sheetRelsPath = 'xl/worksheets/_rels/sheet1.xml.rels';
    const sheetRels = await zip.file(sheetRelsPath)!.async('string');
    zip.file(sheetRelsPath, sheetRels.replace('</Relationships>', '<Relationship Id="rId98" Type="http://schemas.microsoft.com/office/2007/relationships/slicer" Target="../slicers/slicer1.xml"/></Relationships>'));
    const drawingPath = Object.keys(zip.files).find((p) => /xl\/drawings\/drawing\d+\.xml$/.test(p));
    const anchor = `<xdr:twoCellAnchor editAs="absolute"><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>10</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:sle15="http://schemas.microsoft.com/office/drawing/2012/slicer" Requires="sle15"><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Region"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2010/slicer"><sle:slicer xmlns:sle="http://schemas.microsoft.com/office/drawing/2010/slicer" name="Region"/></a:graphicData></a:graphic></xdr:graphicFrame></mc:Choice></mc:AlternateContent><xdr:clientData/></xdr:twoCellAnchor>`;
    expect(drawingPath).toBeTruthy();
    const dxml = await zip.file(drawingPath!)!.async('string');
    zip.file(drawingPath!, dxml.replace('</xdr:wsDr>', `${anchor}</xdr:wsDr>`));
    void XDR;
    const back = (await readXlsx(await zip.generateAsync({ type: 'uint8array' }))).workbook;
    const sl = back.sheets[0]!.slicers;
    expect(sl).toHaveLength(1);
    expect(sl[0]).toMatchObject({ name: 'Region', caption: 'Región', field: 'Region', columns: 2, target: { kind: 'table' }, selected: ['E', 'N'] });
    expect(sl[0]!.width).toBeGreaterThan(100);
  });
});
