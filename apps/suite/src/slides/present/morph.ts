import type { SlideElement } from '@suitenova/slides-core';
import { pairObjects } from './morphPairs';
import type { Run, SlidePair } from './transitions';

/*
 * Morph («Transformación»): the objects the two slides share travel from where they were to where they are, changing size and turn;
 * the others fade out or in. With words or characters, the pieces of text travel on their own.
 */

interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
}

/** Where a node is laid out, in the pixels of the slide (its own transform left out). */
function placeOf(n: HTMLElement): Place {
  const rot = /rotate\((-?[\d.]+)deg\)/.exec(n.style.transform)?.[1];
  return { x: n.offsetLeft + n.offsetWidth / 2, y: n.offsetTop + n.offsetHeight / 2, w: n.offsetWidth, h: n.offsetHeight, rot: Number(rot ?? 0) };
}

const ratio = (a: number, b: number) => (b > 0.5 && a > 0.5 ? a / b : 1);

/** The transform that puts a node laid out at `own` where `other` is. */
function towards(own: Place, other: Place, flips: string): string {
  return `translate(${other.x - own.x}px, ${other.y - own.y}px) rotate(${other.rot}deg) scale(${ratio(other.w, own.w)}, ${ratio(other.h, own.h)}) ${flips}`;
}
const flipsOf = (n: HTMLElement) => /scale\(-?1,\s*-?1\)/.exec(n.style.transform)?.[0] ?? '';

const node = (layer: HTMLElement, id: string) => layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);

/** Words or characters of an object's text, each in its own box. */
function cut(n: HTMLElement, by: 'byWord' | 'byChar'): HTMLElement[] {
  const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  const out: HTMLElement[] = [];
  for (const text of texts) {
    const frag = document.createDocumentFragment();
    for (const piece of by === 'byChar' ? [...(text.textContent ?? '')] : (text.textContent ?? '').split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) {
        frag.append(piece);
        continue;
      }
      const span = document.createElement('span');
      span.style.display = 'inline-block';
      span.style.whiteSpace = 'pre';
      span.textContent = piece;
      frag.append(span);
      out.push(span);
    }
    text.replaceWith(frag);
  }
  return out;
}

/** Where a piece of text is, in pixels of the slide. */
function spot(layer: HTMLElement, n: HTMLElement): { x: number; y: number; w: number; h: number } {
  const root = layer.querySelector<HTMLElement>('.sl-slide') ?? layer;
  const s = root.getBoundingClientRect();
  const k = (root.offsetWidth || s.width) / (s.width || 1);
  const r = n.getBoundingClientRect();
  return { x: (r.left - s.left) * k, y: (r.top - s.top) * k, w: r.width * k, h: r.height * k };
}

/**
 * Moves the words or letters of two texts. They are drawn by copies laid over each slide that show nothing but the pieces; the objects
 * themselves travel without their text, so that what React owns is left alone.
 */
function morphText(run: Run, from: HTMLElement, to: HTMLElement, by: 'byWord' | 'byChar'): void {
  const overlay = (source: HTMLElement) => {
    const copy = source.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-id');
    copy.dataset.morph = '';
    copy.style.visibility = 'hidden';
    source.after(copy);
    run.extra.push(copy);
    return { copy, pieces: cut(copy, by) };
  };
  const a = overlay(from);
  const b = overlay(to);
  for (const x of [from, to]) {
    x.classList.add('sl-morph-notext');
    run.cleanup.push(() => x.classList.remove('sl-morph-notext'));
  }
  const places = a.pieces.map((n) => ({ n, text: n.textContent, at: spot(run.old, n), used: false }));
  const targets = b.pieces.map((n) => spot(run.next, n));
  b.pieces.forEach((n, i) => {
    n.style.visibility = 'visible';
    const hit = places.find((p) => !p.used && p.text === n.textContent);
    if (!hit) {
      run.play(n, [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }]);
      return;
    }
    hit.used = true;
    const t = targets[i]!;
    run.play(n, [{ transform: `translate(${hit.at.x - t.x}px, ${hit.at.y - t.y}px) scale(${ratio(hit.at.h, t.h)})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }]);
  });
  // the words that are gone fade where they were
  for (const p of places) {
    if (p.used) continue;
    p.n.style.visibility = 'visible';
    run.play(p.n, [{ opacity: 1 }, { opacity: 0, offset: 0.6 }, { opacity: 0 }]);
  }
}

export function playMorph(run: Run, { before, after }: SlidePair): void {
  const by = run.t.option === 'byWord' || run.t.option === 'byChar' ? run.t.option : undefined;
  const pairs = pairObjects(before.shapes, after.shapes);
  const matchedOld = new Set<string>();
  const matchedNew = new Set<string>();
  const text = (e: SlideElement) => e.kind === 'shape' && !!e.text && JSON.stringify(e.text.doc).includes('"text"');
  for (const [from, to] of pairs) {
    const o = node(run.old, from.id);
    const n = node(run.next, to.id);
    if (!o || !n) continue;
    matchedOld.add(from.id);
    matchedNew.add(to.id);
    const a = placeOf(o);
    const b = placeOf(n);
    const own = n.style.transform || 'none';
    // the new object starts where the old one was; the old one goes with it and fades, so that colours and shape blend
    // one that only moves is the new one travelling, solid all the way
    const same = a.w === b.w && a.h === b.h && o.innerHTML === n.innerHTML;
    run.play(n, [{ transform: towards(b, a, flipsOf(n)), opacity: same ? 1 : 0 }, { transform: own, opacity: 1 }]);
    if (same) o.style.visibility = 'hidden';
    else run.play(o, [{ transform: o.style.transform || 'none', opacity: 1 }, { opacity: 1, offset: 0.6 }, { transform: towards(a, b, flipsOf(o)), opacity: 0 }]);
    if (by && text(from) && text(to)) morphText(run, o, n, by);
  }
  for (const e of before.shapes) {
    const o = matchedOld.has(e.id) ? null : node(run.old, e.id);
    if (o) run.play(o, [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }]);
  }
  for (const e of after.shapes) {
    const n = matchedNew.has(e.id) ? null : node(run.next, e.id);
    if (n) run.play(n, [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }]);
  }
  // the new slide goes over the old one, whose objects show through until the background has crossed over
  run.old.style.zIndex = '0';
  run.next.style.zIndex = '1';
  const slideOf = (layer: HTMLElement) => layer.querySelector<HTMLElement>('.sl-slide');
  const oldBg = slideOf(run.old);
  const newBg = slideOf(run.next);
  if (!oldBg || !newBg) return;
  const drawn = (slide: HTMLElement) => {
    const style = getComputedStyle(slide);
    return [style.backgroundColor, style.backgroundImage, ...[...slide.querySelectorAll(':scope > :not([data-id]):not([data-morph]):not(style)')].map((x) => x.outerHTML)].join('|');
  };
  const color = getComputedStyle(newBg).backgroundColor;
  const behind = newBg.querySelectorAll<HTMLElement>(':scope > :not([data-id]):not([data-morph]):not(style)');
  // the same background is left to the old slide until the end; a different one fades in
  const unchanged = drawn(oldBg) === drawn(newBg);
  run.play(newBg, [{ backgroundColor: 'transparent' }, ...(unchanged ? [{ backgroundColor: 'transparent', offset: 0.99 }] : []), { backgroundColor: color }]);
  for (const x of behind) run.play(x, [{ opacity: 0 }, ...(unchanged ? [{ opacity: 0, offset: 0.99 }] : []), { opacity: 1 }]);
}
