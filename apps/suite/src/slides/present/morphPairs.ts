import type { SlideElement } from '@suitenova/slides-core';

/*
 * Which object of a slide is which one of the next, for Morph. As PowerPoint: a name starting with `!!` says it; else the identity the
 * object keeps when a slide is duplicated; else the same name, the same picture or the same text.
 */

const content = (e: SlideElement): string => {
  if (e.kind === 'pic') return `pic:${e.src}`;
  if (e.kind === 'shape' && e.text) {
    const words = [...JSON.stringify(e.text.doc).matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join(' ');
    if (words) return `text:${words}`;
  }
  return '';
};

export function pairObjects(before: SlideElement[], after: SlideElement[]): [SlideElement, SlideElement][] {
  const pairs: [SlideElement, SlideElement][] = [];
  const freeOld = new Set(before);
  const freeNew = new Set(after);
  const match = (key: (e: SlideElement) => string | undefined) => {
    for (const b of after) {
      if (!freeNew.has(b)) continue;
      const k = key(b);
      if (!k) continue;
      const a = before.find((x) => freeOld.has(x) && key(x) === k);
      if (!a) continue;
      pairs.push([a, b]);
      freeOld.delete(a);
      freeNew.delete(b);
    }
  };
  match((e) => (e.name?.startsWith('!!') ? e.name : undefined));
  match((e) => e.guid);
  match((e) => (e.srcId !== undefined ? `${e.kind}:${e.srcId}:${e.name ?? ''}` : undefined));
  match((e) => (e.name ? `${e.kind}:${e.name}` : undefined));
  match((e) => content(e) || undefined);
  return pairs;
}
