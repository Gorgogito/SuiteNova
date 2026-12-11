// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cssBorder, cssColor, htmlGrid, parseClipboardHtml } from './htmlclip';

const EXCEL = `<html><head><style>
<!--table{mso-displayed-decimal-separator:"\\,";}
.xl65 {font-weight:700; color:#FFFFFF; background:#1F4E79; text-align:center;}
.xl66 {mso-number-format:"0\\.00"; font-size:12pt}
td {white-space:nowrap; font-family:Calibri, sans-serif}
-->
</style></head><body><table>
<tr><td class=xl65>Región</td><td class=xl65>Ventas</td></tr>
<tr><td>Norte</td><td class=xl66>1234.5</td></tr>
<tr><td colspan=2 style='font-style:italic;text-decoration:underline'>Total&nbsp;general</td></tr>
</table></body></html>`;

describe('clipboard HTML', () => {
  it('reads text and the look of the cells from the classes Excel writes', () => {
    const cells = parseClipboardHtml(EXCEL)!;
    expect(cells.map((r) => r.map((c) => c.text))).toEqual([['Región', 'Ventas'], ['Norte', '1234.5'], ['Total general']]);
    expect(cells[0]![0]!.style).toMatchObject({ bold: true, color: '#ffffff', bg: '#1f4e79', hAlign: 'center', fontName: 'Calibri' });
    expect(cells[1]![1]!.style).toMatchObject({ fontSize: 12, numFmt: '0.00' });
    expect(cells[2]![0]!.style).toMatchObject({ italic: true, underline: true });
    expect(cells[2]![0]!.colspan).toBe(2);
  });
  it('lays out merged cells in a grid', () => {
    const g = htmlGrid(parseClipboardHtml('<table><tr><td rowspan=2>a</td><td>b</td></tr><tr><td>c</td></tr></table>')!);
    expect(g.text).toEqual([['a', 'b'], [undefined, 'c']]);
    expect(g.merges).toEqual([{ r: 0, c: 0, rows: 2, cols: 1 }]);
  });
  it('has nothing to give when there is no table', () => {
    expect(parseClipboardHtml('<p>hola</p>')).toBeNull();
  });
  it('colours', () => {
    expect(cssColor('rgb(31, 78, 121)')).toBe('#1f4e79');
    expect(cssColor('#abc')).toBe('#aabbcc');
    expect(cssColor('red')).toBe('#ff0000');
    expect(cssColor('windowtext')).toBeUndefined();
  });
  it('borders', () => {
    expect(cssBorder('.5pt solid windowtext')).toEqual({ style: 'thin' });
    expect(cssBorder('2.25pt solid #FF0000')).toEqual({ style: 'thick', color: '#ff0000' });
    expect(cssBorder('1px dashed red')).toEqual({ style: 'dashed', color: '#ff0000' });
    expect(cssBorder('none')).toBeUndefined();
    const c = parseClipboardHtml('<table><tr><td style=\'border-bottom:1.5pt solid #000000;border-left:.5pt solid windowtext\'>x</td></tr></table>')!;
    expect(c[0]![0]!.style).toMatchObject({ bottom: { style: 'medium' }, left: { style: 'thin' } });
  });
});
