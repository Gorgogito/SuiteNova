import type { MediaEl, Slide, SlideElement } from '@suitenova/slides-core';

export const NARRATION = 'Narración';

/** The slide without its narration (and, if given, with a new one): the animations are written again from the list. */
export function withoutNarration(s: Slide, add?: MediaEl): Pick<Slide, 'shapes' | 'timing'> {
  const old = new Set(s.shapes.filter((e) => e.kind === 'media' && e.name === NARRATION).map((e) => e.id));
  const shapes = [...s.shapes.filter((e) => !old.has(e.id)), ...(add ? [add] : [])] as SlideElement[];
  return { shapes, timing: s.timing ? { effects: s.timing.effects.filter((e) => !old.has(e.target)), rawXml: undefined } : undefined };
}
