import { describe, expect, it } from 'vitest';
import { newDeck } from './defaults';
import { foldMasterDeck, virtualMasterDeck } from './master';
import { applyPageHeaderFooter, handoutCells, handoutPageDeck, notesPageDeck, pageHeaderFooter, pageMasterOf, pageSize, setPageOrientation, togglePagePlaceholder } from './pagemaster';
import { readPptx } from './pptx/read';
import { writePptx } from './pptx/write';
import { docFromText, docText } from './text';
import type { Deck, ShapeEl } from './types';

const again = async (d: Deck) => (await readPptx((await writePptx(d)).data)).deck;
const types = (d: Deck, kind: 'notes' | 'handout') => pageMasterOf(d, kind).shapes.map((s) => (s.kind === 'shape' ? (s.ph?.type ?? 'shape') : s.kind));
const text = (d: Deck) => d.slides[0]!.shapes.map((s) => (s.kind === 'shape' && s.text ? docText(s.text.doc) : '')).filter(Boolean);

describe('notes and handout masters', () => {
  it('a header and footer reach every notes page and both masters, and come back from the file', async () => {
    const d = applyPageHeaderFooter(newDeck(), { hdr: 'Acme & Co', ftr: 'Interno', dt: { fixed: 'Enero' }, sldNum: true });
    const r = await again(d);
    expect(pageHeaderFooter(r)).toEqual({ hdr: 'Acme & Co', ftr: 'Interno', dt: { fixed: 'Enero' }, sldNum: true });
    expect(r.slides[0]!.notesExtra).toHaveLength(4);
    expect(docText((pageMasterOf(r, 'handout').shapes[0] as ShapeEl).text!.doc)).toBe('Acme & Co');
    expect((await again(r)).slides[0]!.notesExtra).toHaveLength(4);
  });

  it('an edited master is saved: placeholders removed, page turned', async () => {
    let d = togglePagePlaceholder(newDeck(), 'notes', 'hdr');
    d = setPageOrientation(d, true);
    const r = await again(d);
    expect(types(r, 'notes')).toEqual(['dt', 'sldImg', 'body', 'ftr', 'sldNum']);
    expect(types(r, 'handout')).toEqual(['hdr', 'dt', 'ftr', 'sldNum']);
    expect(pageSize(r)).toEqual({ w: 720, h: 540 });
    expect(types(await again(r), 'notes')).toHaveLength(5);
  });

  it('master view edits only the page master', () => {
    const d = newDeck();
    const t = { kind: 'notes' as const, id: 'notes' };
    const v = virtualMasterDeck(d, t);
    expect(v.size).toMatchObject({ w: 540, h: 720 });
    const body = v.slides[0]!.shapes.filter((s) => s.kind === 'shape' && s.ph?.type === 'body');
    const out = foldMasterDeck(d, { ...v, slides: [{ ...v.slides[0]!, shapes: body }] }, t);
    expect(out.slides).toBe(d.slides);
    expect(out.masters).toBe(d.masters);
    expect(out.size).toBe(d.size);
    expect(types(out, 'notes')).toEqual(['body']);
  });

  it('draws the pages with the text, the picture and the header', () => {
    let d = applyPageHeaderFooter(newDeck(), { hdr: 'Curso', ftr: null, dt: null, sldNum: true });
    d = { ...d, slides: [{ ...d.slides[0]!, notes: { body: {}, doc: docFromText('Mis notas') as never } }] };
    const page = notesPageDeck(d, 0, 'img');
    expect(text(page)).toEqual(['Curso', '1', 'Mis notas']);
    expect(page.slides[0]!.shapes.find((s) => s.kind === 'pic')).toMatchObject({ src: 'img', xfrm: { x: 54, w: 432, h: 243 } });
    const hand = handoutPageDeck(d, ['a', 'b', 'c'], 3, 2, true);
    expect(hand.slides[0]!.shapes.filter((s) => s.kind === 'pic')).toHaveLength(3);
    expect(hand.slides[0]!.shapes.filter((s) => s.kind === 'cxn')).toHaveLength(18);
    expect(handoutCells(6, pageSize(d), d.size)).toHaveLength(6);
  });
});
