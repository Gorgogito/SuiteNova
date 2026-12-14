import { mapDoc } from './text';
import { setDarkVariant } from './themes';
import { updateSlide } from './ops';
import type { Deck, RunProps, SlideElement } from './types';

/*
 * Design tab operations: the twelve background styles (light, tinted, dark and darker; each solid, soft gradient or strong gradient) and
 * "Reset slide" (placeholders go back to the position and format of their layout).
 */

export interface BgStyle {
  id: number;
  name: string;
  dark: boolean;
  /** `p:bgRef`: 1001-1003 are the theme's background fills */
  idx: number;
  scheme: 'bg1' | 'bg2';
}

/**
 * PowerPoint's twelve background styles, as it saves them: a reference to one of the three background fills of the theme over a
 * background colour, with the light or the dark colour map. Style n (1-12): column = light, tinted, dark, darker; row = fill.
 */
export const BG_STYLES: BgStyle[] = Array.from({ length: 12 }, (_x, i) => {
  const col = i % 4;
  return { id: i + 1, name: `Estilo ${i + 1}`, dark: col >= 2, idx: 1001 + Math.floor(i / 4), scheme: col === 1 || col === 2 ? 'bg2' : 'bg1' };
});

/** Sets the background of every master (what PowerPoint's "Background styles" do) and the light or dark colour map. */
export function applyBackgroundStyle(deck: Deck, id: number): Deck {
  const s = BG_STYLES.find((x) => x.id === id);
  if (!s) return deck;
  const d = setDarkVariant(deck, s.dark);
  return { ...d, masters: d.masters.map((m) => ({ ...m, bg: { ref: { idx: s.idx, c: { scheme: s.scheme } } } })) };
}

/** Which style the first master uses, or 0. */
export function currentBackgroundStyle(deck: Deck): number {
  const m = deck.masters[0];
  if (!m?.bg || !('ref' in m.bg)) return 0;
  const { idx, c } = m.bg.ref;
  if (!c || !('scheme' in c) || c.mods?.length) return 0;
  const dark = m.clrMap.bg1 === 'dk1';
  return BG_STYLES.find((s) => s.dark === dark && s.idx === idx && s.scheme === c.scheme)?.id ?? 0;
}

/** Placeholders of the slide go back to the position, size and format of the layout; other objects stay as they are. */
export function resetSlide(deck: Deck, slideId: string): Deck {
  const keepLink = (r: RunProps): RunProps => (r.hlink ? { hlink: r.hlink } : {});
  return updateSlide(deck, slideId, (s) => ({
    ...s,
    shapes: s.shapes.map((e): SlideElement => {
      if (e.kind !== 'shape' || !e.ph) return e;
      const { xfrm: _x, fill: _f, ln: _l, effects: _e, ...rest } = e;
      void _x;
      void _f;
      void _l;
      void _e;
      return { ...rest, ...(e.text ? { text: { body: {}, doc: mapDoc(e.text.doc, () => ({ lvl: 0, p: {}, end: {} }), keepLink) } } : {}) };
    }),
  }));
}
