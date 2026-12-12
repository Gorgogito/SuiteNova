import { describe, expect, it } from 'vitest';
import { anchorXml, keptAnchor, parseAnchor } from './docx/anchor';
import { dmlColor, readShapeStyle, shapeStyleXml } from './docx/shape-style';
import { findKid, parseXml, rootOf } from './docx/xml';
import { officeTheme } from '@suitenova/theme-core';

const XML =
  '<wp:anchor distT="0" distB="12700" distL="114300" distR="114300" simplePos="0" relativeHeight="7" behindDoc="0" locked="1" layoutInCell="1" allowOverlap="0">' +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>952500</wp:posOffset></wp:positionV>' +
  '<wp:extent cx="9525" cy="9525"/><wp:wrapTight wrapText="left"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="0" y="21600"/><wp:lineTo x="21600" y="0"/></wp:wrapPolygon></wp:wrapTight></wp:anchor>';

const parse = (xml: string) => parseAnchor(rootOf(parseXml(xml), 'anchor')!, { wrap: 'left', x: 0, y: 0 });

describe('wp:anchor', () => {
  it('lee la posición, el ajuste estrecho y las distancias, y los escribe igual', () => {
    const a = parse(XML);
    expect(a.h).toEqual({ rel: 'margin', align: 'center' });
    expect(a.v).toEqual({ rel: 'page', offset: 952500 });
    expect(a).toMatchObject({ wrap: 'tight', side: 'left', behind: false, z: 7, overlap: false, locked: true, dist: [0, 12700, 114300, 114300] });
    expect(a.poly).toEqual([[0, 0], [0, 21600], [21600, 0]]);
    const again = parse(anchorXml(a, '<wp:extent cx="9525" cy="9525"/>', ''));
    expect({ ...again, key: a.key }).toEqual(a);
  });

  it('se conserva mientras no cambie el ajuste, y arrastrar solo cambia la distancia', () => {
    const anchor = parse(XML);
    expect(keptAnchor({ anchor, wrap: 'front', x: 0, y: 0 })).toBeNull();
    expect(keptAnchor({ anchor, wrap: 'left', x: 0, y: 0 })).toEqual(anchor);
    expect(keptAnchor({ anchor, wrap: 'left', x: 0, y: 10 })!.v).toEqual({ rel: 'page', offset: 952500 + 95250 });
  });
});

describe('estilo de tema de una forma', () => {
  const style = '<wps:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="15000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></wps:style>';

  it('se lee y se vuelve a escribir', () => {
    const read = readShapeStyle(rootOf(parseXml(style), 'style'))!;
    const written = shapeStyleXml({ ...read, base: { fill: null, stroke: null, strokeWidth: null } });
    expect(readShapeStyle(rootOf(parseXml(written), 'style'))).toEqual(read);
    expect(written).toContain('<a:shade val="15000"/>');
  });

  it('resuelve los colores con el tema', () => {
    const theme = officeTheme();
    const node = rootOf(parseXml(style), 'style');
    const color = (ref: string) => dmlColor(findKid(node, ref), theme);
    expect(color('fillRef')).toBe(theme.colors.accent1.toLowerCase());
    expect(color('lnRef')).not.toBe(theme.colors.accent1.toLowerCase());
  });
});
