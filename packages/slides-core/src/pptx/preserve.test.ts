import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { newDeck } from '../defaults';
import { newShape } from '../factory';
import { makeDoc } from '../text';
import { readPptx } from './read';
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
});
