import { attrOfEffect, behavioursFor, effectXml, progress, repeatOf, stateAt, type AnimEffect, type FxBox, type FxState, type Transition } from '@suitenova/slides-core';
import { filterLook, type Look } from './animRender';

/*
 * Visual effects of a show drawn with the Web Animations API: transitions between slides and the animations of objects.
 * Where PowerPoint's effect has no close CSS equivalent a similar one is used (see docs/LIMITACIONES.md).
 */

const SPEED: Record<string, number> = { slow: 1000, med: 700, fast: 500 };
export const transitionMs = (t: Transition): number => t.dur ?? SPEED[t.spd ?? 'med'] ?? 700;

type Dir = 'l' | 'r' | 'u' | 'd';
const dirOf = (d: string | undefined): Dir => (d === 'r' || d === 'rd' || d === 'ru' ? 'r' : d === 'u' || d === 'lu' ? 'u' : d === 'd' || d === 'ld' ? 'd' : 'l');
const FROM: Record<Dir, [string, string]> = { l: ['-100%', '0'], r: ['100%', '0'], u: ['0', '-100%'], d: ['0', '100%'] };

const anim = (el: Element, keyframes: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}): Animation => el.animate(keyframes, { duration: ms, easing: 'ease-in-out', fill: 'both', ...o });

/** Plays the transition from `old` to `next` (both full-size layers in a container); resolves when it is over. */
export function playTransition(old: HTMLElement | null, next: HTMLElement, t: Transition | undefined): Promise<void> {
  if (!t || t.type === 'none' || t.type === 'cut' || !old) return Promise.resolve();
  const ms = transitionMs(t);
  const anims: Animation[] = [];
  const d = dirOf(t.dir);
  const clip = (from: string, to: string) => anims.push(anim(next, [{ clipPath: from }, { clipPath: to }], ms));
  switch (t.type) {
    case 'fade':
      if (t.thruBlk) {
        anims.push(anim(old, [{ opacity: 1 }, { opacity: 0 }], ms / 2));
        anims.push(anim(next, [{ opacity: 0 }, { opacity: 0 }, { opacity: 1 }], ms, { easing: 'linear' }));
      } else anims.push(anim(next, [{ opacity: 0 }, { opacity: 1 }], ms));
      break;
    case 'dissolve':
    case 'random':
    case 'glitter':
    case 'flash':
      anims.push(anim(next, [{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0)' }], ms));
      break;
    case 'push': {
      const [x, y] = FROM[d === 'l' ? 'r' : d === 'r' ? 'l' : d === 'u' ? 'd' : 'u'];
      const [ox, oy] = FROM[d];
      anims.push(anim(next, [{ transform: `translate(${x},${y})` }, { transform: 'translate(0,0)' }], ms));
      anims.push(anim(old, [{ transform: 'translate(0,0)' }, { transform: `translate(${ox},${oy})` }], ms));
      break;
    }
    case 'cover': {
      const [x, y] = FROM[d === 'l' ? 'r' : d === 'r' ? 'l' : d === 'u' ? 'd' : 'u'];
      anims.push(anim(next, [{ transform: `translate(${x},${y})` }, { transform: 'translate(0,0)' }], ms));
      break;
    }
    case 'pull': {
      const [ox, oy] = FROM[d];
      next.style.zIndex = '0';
      old.style.zIndex = '1';
      anims.push(anim(old, [{ transform: 'translate(0,0)' }, { transform: `translate(${ox},${oy})` }], ms));
      break;
    }
    case 'wipe': {
      const from = d === 'l' ? 'inset(0 0 0 100%)' : d === 'r' ? 'inset(0 100% 0 0)' : d === 'u' ? 'inset(100% 0 0 0)' : 'inset(0 0 100% 0)';
      clip(from, 'inset(0 0 0 0)');
      break;
    }
    case 'split': {
      const inward = (t.dir ?? 'in').includes('in');
      const vert = (t.orient ?? 'horz') === 'vert';
      if (vert) clip(inward ? 'inset(0 50% 0 50%)' : 'inset(0 0 0 0)', inward ? 'inset(0 0 0 0)' : 'inset(0 50% 0 50%)');
      else clip(inward ? 'inset(50% 0 50% 0)' : 'inset(0 0 0 0)', inward ? 'inset(0 0 0 0)' : 'inset(50% 0 50% 0)');
      break;
    }
    case 'circle':
    case 'wheel':
    case 'wheelReverse':
    case 'vortex':
    case 'ripple':
      clip('circle(0% at 50% 50%)', 'circle(75% at 50% 50%)');
      break;
    case 'diamond':
    case 'plus':
    case 'newsflash':
      clip('polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)', 'polygon(50% -50%, 150% 50%, 50% 150%, -50% 50%)');
      break;
    case 'wedge':
      clip('polygon(50% 50%, 50% 0, 50% 0)', 'polygon(50% 50%, 0 0, 100% 0, 100% 100%, 0 100%, 0 0)');
      break;
    case 'blinds':
    case 'checker':
    case 'comb':
    case 'strips':
    case 'randomBar':
    case 'honeycomb': {
      const vert = t.orient === 'vert' || t.type === 'comb';
      const mask = vert ? 'repeating-linear-gradient(90deg, #000 0 10%, transparent 10% 20%)' : 'repeating-linear-gradient(0deg, #000 0 10%, transparent 10% 20%)';
      next.style.webkitMaskImage = mask;
      next.style.maskImage = mask;
      anims.push(anim(next, [{ maskSize: vert ? '0% 100%' : '100% 0%' } as Keyframe, { maskSize: '100% 100%' } as Keyframe], ms));
      break;
    }
    case 'zoom':
      anims.push(anim(next, [{ transform: 'scale(0.3)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], ms));
      break;
    case 'flip':
    case 'switch':
    case 'prism':
    case 'gallery':
    case 'conveyor':
    case 'ferris':
      anims.push(anim(old, [{ transform: 'perspective(1200px) rotateY(0)' }, { transform: 'perspective(1200px) rotateY(90deg)' }], ms / 2, { easing: 'ease-in' }));
      anims.push(anim(next, [{ transform: 'perspective(1200px) rotateY(-90deg)' }, { transform: 'perspective(1200px) rotateY(-90deg)' }, { transform: 'perspective(1200px) rotateY(0)' }], ms, { easing: 'ease-out' }));
      break;
    case 'doors':
    case 'window':
    case 'reveal':
      clip('inset(0 50% 0 50%)', 'inset(0 0 0 0)');
      break;
    case 'fall':
    case 'shred':
    case 'airplane':
    case 'origami':
    case 'flythrough':
    case 'warp':
    case 'pan':
    default:
      anims.push(anim(next, [{ opacity: 0, transform: 'scale(1.1)' }, { opacity: 1, transform: 'scale(1)' }], ms));
  }
  return Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => {
    for (const a of anims) a.cancel();
    next.style.removeProperty('mask-image');
    next.style.removeProperty('-webkit-mask-image');
    next.style.removeProperty('z-index');
    old.style.removeProperty('z-index');
  });
}

// ------------------------------------------------------------------------------------------------ object animations

/** The DOM nodes an effect acts on: the object, or the paragraphs of its text. */
export function targetsOf(root: HTMLElement, e: AnimEffect): HTMLElement[] {
  const el = root.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.target)}"]`);
  if (!el) return [];
  if (!e.para) return [el];
  const ps = [...el.querySelectorAll<HTMLElement>('.sl-p')];
  return ps.slice(e.para[0], e.para[1] + 1);
}

export function setVisible(nodes: HTMLElement[], visible: boolean): void {
  for (const n of nodes) n.style.visibility = visible ? 'visible' : 'hidden';
}

/** Where the earlier effects left a node: what the next one starts from. */
interface Rest {
  tx: number;
  ty: number;
  rotate: number;
  sx: number;
  sy: number;
  opacity: number;
  hue: number;
  light: number;
  sat: number;
}

const rests = new WeakMap<HTMLElement, Rest>();
const restOf = (n: HTMLElement): Rest => rests.get(n) ?? { tx: 0, ty: 0, rotate: 0, sx: 1, sy: 1, opacity: 1, hue: 0, light: 0, sat: 0 };

/** Where a node is, as fractions of the slide, and the size of the slide in its own pixels. */
function place(slide: HTMLElement, n: HTMLElement): { box: FxBox; w: number; h: number } {
  const s = slide.getBoundingClientRect();
  const r = n.getBoundingClientRect();
  const sw = s.width || 1;
  const sh = s.height || 1;
  return { box: { x: (r.left + r.width / 2 - s.left) / sw, y: (r.top + r.height / 2 - s.top) / sh, w: r.width / sw || 1e-3, h: r.height / sh || 1e-3 }, w: slide.offsetWidth || sw, h: slide.offsetHeight || sh };
}

/** The slide inside a layer of the show: the box that fractions of an effect refer to. */
const slideOf = (root: HTMLElement): HTMLElement => (root.querySelector<HTMLElement>('.sl-slide') ?? (root.firstElementChild as HTMLElement | null) ?? root);

interface Frame {
  css: Keyframe;
  state: FxState;
}

function frameOf(state: FxState, at: { box: FxBox; w: number; h: number }, rest: Rest, size: { w: number; h: number }): Keyframe {
  const { box } = at;
  let dx = (state.x - box.x) * at.w;
  let dy = (state.y - box.y) * at.h;
  let opacity = rest.opacity * state.opacity;
  let clipPath = 'none';
  let mask = 'none';
  let maskSize = 'auto';
  for (const f of state.filters) {
    const look: Look = filterLook(f.name, f.arg, f.shown);
    if (look.opacity !== undefined) opacity *= look.opacity;
    if (look.clipPath) clipPath = look.clipPath;
    if (look.mask) mask = look.mask;
    if (look.maskSize) maskSize = look.maskSize;
    if (look.shift) {
      dx += look.shift[0] * size.w;
      dy += look.shift[1] * size.h;
    }
  }
  let hue = rest.hue;
  let light = rest.light;
  let sat = rest.sat;
  for (const c of state.colors) {
    if (!c.hsl) continue;
    hue += c.hsl.h * c.progress;
    sat += c.hsl.s * c.progress;
    light += c.hsl.l * c.progress;
  }
  const css: Keyframe = {
    translate: `${rest.tx + dx}px ${rest.ty + dy}px`,
    rotate: `${rest.rotate + state.rotate}deg`,
    scale: `${rest.sx * state.scaleX * Math.max(0, state.w / box.w)} ${rest.sy * state.scaleY * Math.max(0, state.h / box.h)}`,
    opacity: Math.max(0, Math.min(1, opacity)),
    filter: hue || light || sat ? `hue-rotate(${hue}deg) saturate(${Math.max(0, 1 + sat)}) brightness(${Math.max(0, 1 + light)})` : 'none',
    clipPath,
    maskImage: mask,
    webkitMaskImage: mask,
    maskSize,
    webkitMaskSize: maskSize,
  };
  if (state.visible !== undefined) css.visibility = state.visible ? 'visible' : 'hidden';
  const st = state.styles;
  if (st['style.textDecorationUnderline'] !== undefined) css.textDecoration = st['style.textDecorationUnderline'] === 'true' ? 'underline' : 'none';
  if (st['style.fontWeight']) css.fontWeight = st['style.fontWeight'];
  if (st['style.fontStyle']) css.fontStyle = st['style.fontStyle'];
  if (st['style.fontFamily']) css.fontFamily = st['style.fontFamily'];
  if (st['style.textDecorationLineThrough'] !== undefined) css.textDecoration = st['style.textDecorationLineThrough'] === 'true' ? 'line-through' : 'none';
  return css;
}

/** Colour changes are painted on what has the colour: the shape's paths or its letters. */
function colorTargets(n: HTMLElement, attr: string): { nodes: Element[]; prop: 'fill' | 'stroke' | 'color' } {
  if (/stroke/.test(attr)) return { nodes: [...n.querySelectorAll('svg path')].filter((p) => (p.getAttribute('stroke') ?? 'none') !== 'none'), prop: 'stroke' };
  if (/fill/i.test(attr)) return { nodes: [...n.querySelectorAll('svg path')].filter((p) => (p.getAttribute('fill') ?? 'none') !== 'none'), prop: 'fill' };
  return { nodes: [n, ...n.querySelectorAll('span')], prop: 'color' };
}

export type ColorOf = (c: NonNullable<FxState['colors'][number]['to']>) => string;

/** A copy of the node with its text cut into words or letters, to bring them in one after another. */
function splitText(n: HTMLElement, type: 'wd' | 'lt'): { clone: HTMLElement; parts: HTMLElement[] } | undefined {
  const clone = n.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-id');
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  const parts: HTMLElement[] = [];
  for (const text of texts) {
    const pieces = type === 'lt' ? [...(text.textContent ?? '')] : (text.textContent ?? '').split(/(\s+)/);
    const frag = document.createDocumentFragment();
    for (const piece of pieces) {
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
      parts.push(span);
    }
    text.replaceWith(frag);
  }
  if (!parts.length) return undefined;
  n.after(clone);
  return { clone, parts };
}

function playMedia(nodes: HTMLElement[], e: AnimEffect): void {
  const cmd = /\bcmd="([^"(]+)/.exec(effectXml(e).xml)?.[1] ?? 'playFrom';
  for (const n of nodes) {
    const media = n.querySelector<HTMLMediaElement>('video, audio');
    if (!media) continue;
    if (cmd === 'pause' || cmd === 'togglePause') cmd === 'pause' || !media.paused ? media.pause() : void media.play().catch(() => undefined);
    else if (cmd === 'stop') (media.pause(), (media.currentTime = 0));
    else void media.play().catch(() => undefined);
  }
}

/** The keyframes of one effect on one node, sampled from its behaviours. */
function framesOf(e: AnimEffect, at: { box: FxBox; w: number; h: number }, rest: Rest, size: { w: number; h: number }): { frames: Frame[]; dur: number } {
  const list = behavioursFor(e);
  const dur = Math.max(1, e.dur ?? 500);
  const accel = Number(attrOfEffect(e, 'accel') ?? 0) / 100000;
  const decel = Number(attrOfEffect(e, 'decel') ?? 0) / 100000;
  const count = dur <= 1 ? 1 : Math.min(360, Math.ceil(dur / 16));
  const frames: Frame[] = [];
  for (let i = 0; i <= count; i++) {
    const real = (dur * i) / count;
    const ms = accel || decel ? dur * (progress({ kind: 'set', delay: 0, dur, accel, decel }, real) ?? 0) : real;
    const state = stateAt(list, ms, at.box);
    frames.push({ css: frameOf(state, at, rest, size), state });
  }
  return { frames, dur };
}

/** Leaves the node as the effect ends. */
function commit(n: HTMLElement, last: Frame, e: AnimEffect, colorOf?: ColorOf): void {
  const hold = attrOfEffect(e, 'fill') !== 'remove';
  const { state, css } = last;
  if (state.visible !== undefined) n.style.visibility = state.visible ? 'visible' : 'hidden';
  else if (e.cls === 'entr') n.style.visibility = 'visible';
  else if (e.cls === 'exit') n.style.visibility = 'hidden';
  // entrances end where the object is and exits are hidden: nothing else to keep from them
  if (!hold || e.cls === 'entr' || e.cls === 'exit') return;
  const rest = restOf(n);
  const next: Rest = { ...rest };
  const [tx, ty] = String(css.translate).split(' ').map(parseFloat) as [number, number];
  const [sx, sy] = String(css.scale).split(' ').map(Number) as [number, number];
  next.tx = tx;
  next.ty = ty;
  next.sx = sx;
  next.sy = sy;
  next.rotate = parseFloat(String(css.rotate));
  next.opacity = Number(css.opacity);
  for (const c of state.colors) {
    if (c.hsl) {
      next.hue += c.hsl.h;
      next.sat += c.hsl.s;
      next.light += c.hsl.l;
    } else if (c.to && colorOf) {
      const t = colorTargets(n, c.attr);
      for (const node of t.nodes) (node as HTMLElement).style.setProperty(t.prop, colorOf(c.to), 'important');
    }
  }
  rests.set(n, next);
  n.style.translate = `${next.tx}px ${next.ty}px`;
  n.style.rotate = `${next.rotate}deg`;
  n.style.scale = `${next.sx} ${next.sy}`;
  n.style.opacity = String(next.opacity);
  n.style.filter = next.hue || next.light || next.sat ? String(css.filter) : '';
  for (const k of ['textDecoration', 'fontWeight', 'fontStyle', 'fontFamily'] as const) if (css[k] !== undefined) n.style[k] = String(css[k]);
}

/** Applies the end state of an effect at once (a step that was already seen). */
export function settleEffect(root: HTMLElement, e: AnimEffect, colorOf?: ColorOf): void {
  if (e.cls === 'mediacall') return;
  const slide = slideOf(root);
  for (const n of targetsOf(root, e)) {
    const at = place(slide, n);
    const { frames } = framesOf(e, at, restOf(n), { w: n.offsetWidth, h: n.offsetHeight });
    const repeats = repeatOf(e);
    // an effect that reverses ends where it began
    commit(n, frames[attrOfEffect(e, 'autoRev') === '1' && Number.isFinite(repeats) ? 0 : frames.length - 1]!, e, colorOf);
    if (e.cls === 'entr') n.style.visibility = 'visible';
    if (e.cls === 'exit') n.style.visibility = 'hidden';
  }
}

/** Plays one effect. Its end state stays on the node; resolves when it is over (at once if it repeats for ever). */
export function playEffect(root: HTMLElement, e: AnimEffect, delay: number, dur: number, colorOf?: ColorOf): Promise<void> {
  const nodes = targetsOf(root, e);
  if (!nodes.length) return Promise.resolve();
  if (e.cls === 'mediacall') {
    window.setTimeout(() => playMedia(nodes, e), delay);
    return Promise.resolve();
  }
  const slide = slideOf(root);
  const repeats = repeatOf(e);
  const autoRev = attrOfEffect(e, 'autoRev') === '1';
  const step = /<p:iterate\b[^>]*type="(wd|lt)"/.exec(effectXml(e).iterate)?.[1] as 'wd' | 'lt' | undefined;
  const gap = Number(/<p:tmPct val="(\d+)"/.exec(effectXml(e).iterate)?.[1] ?? 10000) / 100000;
  const done: Promise<unknown>[] = [];
  for (const n of nodes) {
    const split = step ? splitText(n, step) : undefined;
    if (split) {
      // the copy shows while its pieces move; then the object itself takes its place again
      const before = n.style.visibility;
      n.style.visibility = 'hidden';
      split.clone.style.visibility = 'visible';
      const pieces = split.parts.map((part, i) => animate(slide, part, e, delay + i * gap * dur, dur, repeats, autoRev, colorOf));
      done.push(
        Promise.all(pieces).then(() => {
          split.clone.remove();
          n.style.visibility = e.cls === 'entr' ? 'visible' : e.cls === 'exit' ? 'hidden' : before;
        }),
      );
      continue;
    }
    done.push(animate(slide, n, e, delay, dur, repeats, autoRev, colorOf));
  }
  return repeats === Infinity ? Promise.resolve() : Promise.all(done).then(() => undefined);
}

function animate(slide: HTMLElement, n: HTMLElement, e: AnimEffect, delay: number, dur: number, repeats: number, autoRev: boolean, colorOf?: ColorOf): Promise<void> {
  if (e.cls === 'entr') n.style.visibility = 'hidden';
  const at = place(slide, n);
  const size = { w: n.offsetWidth, h: n.offsetHeight };
  const { frames } = framesOf(e, at, restOf(n), size);
  const options: KeyframeAnimationOptions = { duration: Math.max(1, dur), delay, fill: 'forwards', easing: 'linear', iterations: repeats * (autoRev ? 2 : 1), direction: autoRev ? 'alternate' : 'normal' };
  const running = [n.animate(frames.map((f) => f.css), options)];
  for (const c of frames[frames.length - 1]!.state.colors) {
    if (!c.to || !colorOf) continue;
    const t = colorTargets(n, c.attr);
    for (const node of t.nodes) running.push(node.animate([{}, { [t.prop]: colorOf(c.to) }], { ...options, fill: 'none' }));
  }
  return running[0]!.finished.then(
    () => {
      commit(n, frames[autoRev ? 0 : frames.length - 1]!, e, colorOf);
      for (const a of running) a.cancel();
    },
    () => undefined,
  );
}
