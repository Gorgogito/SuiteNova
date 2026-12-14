import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { newDeck } from '../defaults';
import { newShape } from '../factory';
import { makeDoc } from '../text';
import { readPptx } from './read';
import { readTableStyles } from './themexml';
import { writePptx } from './write';

/* Lo que Nova no dibuja ni edita y aun así tiene que volver al archivo. */

const X3D = '<a:scene3d><a:camera prst="perspectiveLeft"><a:rot lat="0" lon="1200000" rev="0"/></a:camera><a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d><a:bevelT w="101600" h="101600"/></a:sp3d>';
const EXTRA = '<p:sp><p:nvSpPr><p:cNvPr id="9" name="Número 9"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" sz="quarter" idx="5"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>';

describe('pptx: conservar lo que no se edita', () => {
  const build = () => {
    const deck = newDeck();
    const shape = { ...newShape('rect', 10, 10, 100, 50), guid: '{11111111-2222-3333-4444-555555555555}', xml3d: X3D };
    deck.assets['a1'] = { id: 'a1', mime: 'audio/wav', data: new Uint8Array([1, 2, 3]) };
    const media = { kind: 'media' as const, id: 'm1', media: 'audio' as const, src: 'a1', xfrm: { x: 0, y: 0, w: 48, h: 48 } };
    deck.themes[0]!.fonts.major.scripts = '<a:font script="Jpan" typeface="Yu Gothic"/>';
    deck.themes[0]!.fmt.effects[0] = { ...deck.themes[0]!.fmt.effects[0], xml3d: X3D };
    deck.slides[0] = { ...deck.slides[0]!, shapes: [shape, media], creationId: '424242', notes: { body: {}, doc: makeDoc([{ text: 'nota' }]).toJSON() }, notesExtra: [EXTRA] };
    return deck;
  };

  it('3D, identificadores, fuentes por idioma, número de las notas y vínculo del audio', async () => {
    const first = await writePptx(build());
    const zip = await JSZip.loadAsync(first.data);
    const slide = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(slide).toContain('<a:hlinkClick r:id="" action="ppaction://media"/>');
    const back = (await readPptx(first.data)).deck;
    const s = back.slides[0]!;
    expect(s.creationId).toBe('424242');
    const shape = s.shapes[0]! as { guid?: string; xml3d?: string };
    expect(shape.guid).toBe('{11111111-2222-3333-4444-555555555555}');
    expect(shape.xml3d).toBe(X3D);
    expect(back.themes[0]!.fonts.major.scripts).toBe('<a:font script="Jpan" typeface="Yu Gothic"/>');
    expect(back.themes[0]!.fmt.effects[0]!.xml3d).toBe(X3D);
    expect(s.notesExtra).toHaveLength(1);
    expect(s.notesExtra![0]).toContain('type="sldNum"');
    // el patrón de notas del archivo vuelve tal cual
    expect(back.notesMasterXml?.master).toContain('<p:notesMaster');
    const again = await JSZip.loadAsync((await writePptx(back)).data);
    expect(await again.file('ppt/notesMasters/notesMaster1.xml')!.async('string')).toBe(back.notesMasterXml!.master);
    // leído de un archivo, el vínculo de reproducción llega como hipervínculo sin destino y no debe perderse
    expect(await again.file('ppt/slides/slide1.xml')!.async('string')).toContain('action="ppaction://media"');
  });

  it('una diapositiva duplicada no repite el identificador', async () => {
    const deck = build();
    deck.slides.push({ ...deck.slides[0]!, id: 'copia' });
    const back = (await readPptx((await writePptx(deck)).data)).deck;
    expect(back.slides[0]!.creationId).not.toBe(back.slides[1]!.creationId);
  });

  it('el fondo con imagen de un tema lleva su relación (sin ella PowerPoint da el archivo por dañado)', async () => {
    const deck = newDeck();
    deck.assets['bg'] = { id: 'bg', mime: 'image/png', data: new Uint8Array([137, 80, 78, 71]) };
    deck.themes[0]!.fmt.bgFills[2] = { t: 'blip', src: 'bg', stretch: true };
    const zip = await JSZip.loadAsync((await writePptx(deck)).data);
    const theme = await zip.file('ppt/theme/theme1.xml')!.async('string');
    const rid = /r:embed="([^"]+)"/.exec(theme)![1]!;
    const rels = await zip.file('ppt/theme/_rels/theme1.xml.rels')!.async('string');
    expect(rels).toContain(`Id="${rid}"`);
    expect(theme).toContain('xmlns:r=');
  });

  it('un estilo de tabla del archivo vuelve entero, con lo que Nova no modela', async () => {
    const deck = newDeck();
    const xml = '<a:tblStyle styleId="{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}" styleName="Tem\u00e1tico"><a:tblBg><a:effectRef idx="3"><a:schemeClr val="accent1"/></a:effectRef></a:tblBg></a:tblStyle>';
    deck.tableStyles = [{ id: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}', name: 'Tem\u00e1tico', xml }];
    const back = (await readPptx((await writePptx(deck)).data)).deck;
    expect(back.tableStyles![0]!.xml).toBe(xml);
  });

  it('un estilo de tabla que toma relleno y líneas del tema se lee así', () => {
    const xml = '<a:tblStyleLst xmlns:a="x" def="{A}"><a:tblStyle styleId="{A}" styleName="t"><a:tblBg><a:fillRef idx="3"><a:schemeClr val="accent1"/></a:fillRef></a:tblBg><a:wholeTbl><a:tcStyle><a:tcBdr><a:top><a:lnRef idx="1"><a:schemeClr val="accent2"/></a:lnRef></a:top></a:tcBdr><a:fillRef idx="2"><a:schemeClr val="accent1"/></a:fillRef></a:tcStyle></a:wholeTbl></a:tblStyle></a:tblStyleLst>';
    const [style] = readTableStyles(xml).styles;
    expect(style!.tblBg?.fillRef).toEqual({ idx: 3, c: { scheme: 'accent1' } });
    expect(style!.wholeTbl?.fillRef?.idx).toBe(2);
    expect(style!.wholeTbl?.lnRef?.t).toEqual({ idx: 1, c: { scheme: 'accent2' } });
  });
});
