import { kindOf, TRANSITION_KINDS, type Slide, type Transition } from '@suitenova/slides-core';
import { filterLook, type Look } from './animRender';
import { playMorph } from './morph';

/*
 * The transitions between two slides of a show, drawn with the Web Animations API on the two layers. Flat effects (movement, masks,
 * fades) follow PowerPoint closely; the three dimensional ones and those that break the slide into pieces are approximations.
 */

const SPEED: Record<string, number> = { slow: 1000, med: 700, fast: 500 };
export const transitionMs = (t: Transition): number => t.dur ?? SPEED[t.spd ?? 'med'] ?? 700;

type Vec = [number, number];
const VECTORS: Record<string, Vec> = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1], lu: [-1, -1], ru: [1, -1], ld: [-1, 1], rd: [1, 1] };
const at = ([x, y]: Vec, k = 1) => `translate(${x * k * 100}%, ${y * k * 100}%)`;

interface Run {
  old: HTMLElement;
  next: HTMLElement;
  t: Transition;
  ms: number;
  /** collects what has to be waited for */
  play: (el: Element, frames: Keyframe[], o?: KeyframeAnimationOptions) => Animation;
  /** size of the stage in pixels */
  w: number;
  h: number;
  /** puts the old slide over the new one */
  oldOnTop: () => void;
  /** elements made for the effect, removed at the end */
  extra: HTMLElement[];
  cleanup: (() => void)[];
}

function maskFrames(look: (s: number) => Look, steps = 30): Keyframe[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const l = look(i / steps);
    const mask = l.mask ?? 'none';
    const size = l.maskSize ?? 'auto';
    return { clipPath: l.clipPath ?? 'none', maskImage: mask, webkitMaskImage: mask, maskSize: size, webkitMaskSize: size, opacity: l.opacity ?? 1 } as Keyframe;
  });
}

/** The new slide shows through a filter of the animations (wipe, blinds, wheel…). */
const uncover = (r: Run, name: string, arg?: string) => r.play(r.next, maskFrames((s) => filterLook(name, arg, s)), { easing: 'linear' });

/** Copies of the old slide, each one showing a piece of it. */
function pieces(r: Run, clips: string[]): HTMLElement[] {
  const out = clips.map((clip) => {
    const copy = r.old.cloneNode(true) as HTMLElement;
    for (const n of copy.querySelectorAll('[data-id]')) n.removeAttribute('data-id');
    copy.classList.remove('sl-layer');
    copy.style.clipPath = clip;
    copy.style.zIndex = '3';
    copy.style.visibility = 'visible';
    r.old.parentElement!.append(copy);
    r.extra.push(copy);
    return copy;
  });
  r.old.style.visibility = 'hidden';
  return out;
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

function grid(cols: number, rows: number): { clip: string; c: number; r: number; x: number; y: number }[] {
  const out = [];
  for (let row = 0; row < rows; row++)
    for (let c = 0; c < cols; c++) out.push({ clip: `inset(${pct(row / rows)} ${pct(1 - (c + 1) / cols)} ${pct(1 - (row + 1) / rows)} ${pct(c / cols)})`, c, r: row, x: (c + 0.5) / cols, y: (row + 0.5) / rows });
  return out;
}

/** A pseudo random number that is the same each time, so that a transition looks the same when repeated. */
const noise = (i: number) => {
  const v = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return v - Math.floor(v);
};

function shatter(r: Run, cells: ReturnType<typeof grid>, fly: (c: ReturnType<typeof grid>[number], i: number) => { to: string; delay: number; opacity?: number }, hexagons = false): void {
  const copies = pieces(
    r,
    cells.map((c) => {
      if (!hexagons) return c.clip;
      const w = 1 / 8;
      const h = 1 / 4.5;
      return `polygon(${pct(c.x - w * 0.62)} ${pct(c.y)}, ${pct(c.x - w * 0.31)} ${pct(c.y - h * 0.55)}, ${pct(c.x + w * 0.31)} ${pct(c.y - h * 0.55)}, ${pct(c.x + w * 0.62)} ${pct(c.y)}, ${pct(c.x + w * 0.31)} ${pct(c.y + h * 0.55)}, ${pct(c.x - w * 0.31)} ${pct(c.y + h * 0.55)})`;
    }),
  );
  copies.forEach((copy, i) => {
    const c = cells[i]!;
    const f = fly(c, i);
    copy.style.transformOrigin = `${pct(c.x)} ${pct(c.y)}`;
    r.play(copy, [{ transform: 'none', opacity: 1 }, { transform: f.to, opacity: f.opacity ?? 0 }], { delay: f.delay * r.ms, duration: r.ms * (1 - f.delay), easing: 'ease-in', fill: 'both' });
  });
}

const EFFECTS: Record<string, (r: Run) => void> = {
  fade: (r) => {
    if (r.t.thruBlk) {
      r.play(r.old, [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], { easing: 'linear' });
      r.play(r.next, [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { easing: 'linear' });
    } else r.play(r.next, [{ opacity: 0 }, { opacity: 1 }]);
  },
  cut: (r) => {
    if (r.t.thruBlk) {
      r.play(r.old, [{ opacity: 0 }, { opacity: 0 }]);
      r.play(r.next, [{ opacity: 0 }, { opacity: 0, offset: 0.99 }, { opacity: 1 }], { easing: 'steps(1, end)' });
    }
  },
  flash: (r) => {
    const white = document.createElement('div');
    white.style.cssText = 'position:absolute;inset:0;background:#fff;z-index:4';
    r.old.parentElement!.append(white);
    r.extra.push(white);
    r.play(white, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }]);
    r.play(r.next, [{ opacity: 0 }, { opacity: 0, offset: 0.29 }, { opacity: 1, offset: 0.3 }, { opacity: 1 }]);
  },
  push: (r) => {
    const v = VECTORS[r.t.dir ?? 'l']!;
    r.play(r.next, [{ transform: at(v, -1) }, { transform: at([0, 0]) }]);
    r.play(r.old, [{ transform: at([0, 0]) }, { transform: at(v) }]);
  },
  pan: (r) => EFFECTS.push!(r),
  cover: (r) => r.play(r.next, [{ transform: at(VECTORS[r.t.dir ?? 'l']!, -1) }, { transform: at([0, 0]) }]),
  pull: (r) => {
    r.oldOnTop();
    r.play(r.old, [{ transform: at([0, 0]) }, { transform: at(VECTORS[r.t.dir ?? 'l']!) }]);
  },
  wipe: (r) => uncover(r, 'wipe', { l: 'right', r: 'left', u: 'down', d: 'up' }[r.t.dir ?? 'l']),
  split: (r) => uncover(r, 'barn', `${r.t.dir === 'in' ? 'in' : 'out'}${r.t.orient === 'vert' ? 'Vertical' : 'Horizontal'}`),
  reveal: (r) => {
    r.oldOnTop();
    const dx = r.t.dir === 'r' ? 8 : -8;
    r.play(r.old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${dx}%)`, offset: r.t.thruBlk ? 0.45 : 1 }, { opacity: 0, transform: `translateX(${dx}%)` }]);
    r.play(r.next, [{ opacity: 0, transform: `translateX(${-dx}%)` }, { opacity: 0, transform: `translateX(${-dx}%)`, offset: r.t.thruBlk ? 0.55 : 0 }, { opacity: 1, transform: 'none' }]);
  },
  randomBar: (r) => uncover(r, 'randombar', r.t.dir === 'vert' ? 'vertical' : 'horizontal'),
  circle: (r) => uncover(r, 'circle', 'out'),
  diamond: (r) => uncover(r, 'diamond', 'out'),
  plus: (r) => uncover(r, 'plus', 'out'),
  zoom: (r) => uncover(r, 'box', r.t.dir === 'in' ? 'in' : 'out'),
  dissolve: (r) => uncover(r, 'dissolve'),
  checker: (r) => uncover(r, 'checkerboard', r.t.dir === 'vert' ? 'down' : 'across'),
  blinds: (r) => uncover(r, 'blinds', r.t.dir === 'vert' ? 'vertical' : 'horizontal'),
  wedge: (r) => uncover(r, 'wedge'),
  wheel: (r) => uncover(r, 'wheel', String(r.t.spokes ?? 4)),
  wheelReverse: (r) => {
    const n = r.t.spokes ?? 4;
    r.play(r.next, maskFrames((s) => ({ mask: `repeating-conic-gradient(from 0deg, transparent 0deg ${((1 - s) * 360) / n}deg, #000 ${((1 - s) * 360) / n}deg ${360 / n}deg)` })), { easing: 'linear' });
  },
  strips: (r) => uncover(r, 'strips', { lu: 'upLeft', ru: 'upRight', ld: 'downLeft', rd: 'downRight' }[r.t.dir ?? 'lu']),
  comb: (r) => {
    const vert = r.t.dir === 'vert';
    const n = 10;
    pieces(r, Array.from({ length: n }, (_, i) => (vert ? `inset(0 ${pct(1 - (i + 1) / n)} 0 ${pct(i / n)})` : `inset(${pct(i / n)} 0 ${pct(1 - (i + 1) / n)} 0)`))).forEach((copy, i) => {
      const side = i % 2 ? 1 : -1;
      r.play(copy, [{ transform: 'none' }, { transform: at(vert ? [0, side] : [side, 0]) }]);
    });
  },
  newsflash: (r) => r.play(r.next, [{ transform: 'rotate(-720deg) scale(0)' }, { transform: 'rotate(0deg) scale(1)' }]),
  warp: (r) => {
    const out = r.t.dir !== 'in';
    r.play(r.next, [{ transform: `scale(${out ? 1.6 : 0.4})`, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }]);
    r.play(r.old, [{ transform: 'scale(1)', opacity: 1 }, { transform: `scale(${out ? 0.4 : 1.6})`, opacity: 0 }]);
  },
  flythrough: (r) => {
    const out = r.t.dir === 'out';
    const end = r.t.hasBounce ? [{ transform: 'scale(1.08)', opacity: 1, offset: 0.8 }, { transform: 'scale(1)', opacity: 1 }] : [{ transform: 'scale(1)', opacity: 1 }];
    r.play(r.next, [{ transform: `scale(${out ? 3 : 0.1})`, opacity: 0 }, ...end]);
    if (!out) r.oldOnTop();
    r.play(r.old, [{ transform: 'scale(1)', opacity: 1 }, { transform: `scale(${out ? 0.1 : 3})`, opacity: 0 }]);
  },
  prism: (r) => {
    const v = VECTORS[r.t.dir ?? 'l']!;
    const axis = v[0] ? 'Y' : 'X';
    const depth = (v[0] ? r.w : r.h) / 2;
    // positive turns bring the face on the right (or bottom) to the front
    const sign = (v[0] ? v[0] : -v[1]) * (r.t.isInverted ? -1 : 1);
    const z = r.t.isInverted ? depth : -depth;
    const face = (deg: number) => `perspective(${r.w * 2}px) translateZ(${z}px) rotate${axis}(${deg}deg) translateZ(${-z}px)`;
    const mid = r.t.isContent ? [{ offset: 0.5 }] : [];
    const turn = (el: Element, from: number, to: number) =>
      r.play(el, mid.length ? [{ transform: face(from), opacity: from ? 0.3 : 1 }, { transform: `${face((from + to) / 2)} scale(0.75)`, opacity: 0.7, offset: 0.5 }, { transform: face(to), opacity: to ? 0.3 : 1 }] : [{ transform: face(from), backfaceVisibility: 'hidden' }, { transform: face(to), backfaceVisibility: 'hidden' }]);
    turn(r.old, 0, sign * 90);
    turn(r.next, -sign * 90, 0);
  },
  flip: (r) => {
    const s = r.t.dir === 'r' ? -1 : 1;
    const turn = (deg: number) => `perspective(${r.w * 2}px) rotateY(${deg}deg)`;
    r.play(r.old, [{ transform: turn(0), opacity: 1 }, { transform: turn(-90 * s), opacity: 1, offset: 0.5 }, { transform: turn(-90 * s), opacity: 0, offset: 0.51 }, { transform: turn(-90 * s), opacity: 0 }], { easing: 'linear' });
    r.play(r.next, [{ transform: turn(90 * s), opacity: 0 }, { transform: turn(90 * s), opacity: 0, offset: 0.5 }, { transform: turn(90 * s), opacity: 1, offset: 0.51 }, { transform: turn(0), opacity: 1 }], { easing: 'linear' });
  },
  switch: (r) => {
    const s = r.t.dir === 'r' ? -1 : 1;
    const card = (x: number, scale: number, ry: number) => `perspective(${r.w * 2}px) translateX(${x * s}%) scale(${scale}) rotateY(${ry * s}deg)`;
    r.play(r.old, [{ transform: card(0, 1, 0), zIndex: 2 }, { transform: card(-55, 0.75, 30), zIndex: 2, offset: 0.5 }, { transform: card(0, 0.5, 0), zIndex: 0 }]);
    r.play(r.next, [{ transform: card(0, 0.5, 0), zIndex: 0 }, { transform: card(55, 0.75, -30), zIndex: 2, offset: 0.5 }, { transform: card(0, 1, 0), zIndex: 2 }]);
  },
  gallery: (r) => {
    const s = r.t.dir === 'r' ? -1 : 1;
    const wall = (x: number, scale: number) => `perspective(${r.w * 2}px) translateX(${x * s}%) scale(${scale})`;
    r.play(r.old, [{ transform: wall(0, 1), opacity: 1 }, { transform: wall(0, 0.75), opacity: 1, offset: 0.3 }, { transform: wall(-110, 0.75), opacity: 0.3 }]);
    r.play(r.next, [{ transform: wall(110, 0.75), opacity: 0.3 }, { transform: wall(0, 0.75), opacity: 1, offset: 0.7 }, { transform: wall(0, 1), opacity: 1 }]);
  },
  conveyor: (r) => EFFECTS.gallery!(r),
  ferris: (r) => {
    const s = r.t.dir === 'r' ? -1 : 1;
    r.old.style.transformOrigin = r.next.style.transformOrigin = '50% 250%';
    r.play(r.old, [{ transform: 'rotate(0deg)' }, { transform: `rotate(${-50 * s}deg)` }]);
    r.play(r.next, [{ transform: `rotate(${50 * s}deg)` }, { transform: 'rotate(0deg)' }]);
  },
  doors: (r) => {
    const vert = r.t.dir === 'vert';
    const [a, b] = pieces(r, vert ? ['inset(0 50% 0 0)', 'inset(0 0 0 50%)'] : ['inset(0 0 50% 0)', 'inset(50% 0 0 0)']) as [HTMLElement, HTMLElement];
    const persp = `perspective(${r.w * 2}px)`;
    a.style.transformOrigin = vert ? '0 50%' : '50% 0';
    b.style.transformOrigin = vert ? '100% 50%' : '50% 100%';
    r.play(a, [{ transform: `${persp} rotate${vert ? 'Y' : 'X'}(0deg)` }, { transform: `${persp} rotate${vert ? 'Y' : 'X'}(${vert ? 100 : -100}deg)` }]);
    r.play(b, [{ transform: `${persp} rotate${vert ? 'Y' : 'X'}(0deg)` }, { transform: `${persp} rotate${vert ? 'Y' : 'X'}(${vert ? -100 : 100}deg)` }]);
    r.play(r.next, [{ transform: 'scale(0.8)' }, { transform: 'scale(1)' }]);
  },
  window: (r) => {
    const vert = r.t.dir === 'vert';
    r.play(r.old, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.6)', opacity: 0 }]);
    r.play(r.next, [{ clipPath: vert ? 'inset(0 50% 0 50%)' : 'inset(50% 0 50% 0)', transform: 'scale(1.3)' }, { clipPath: 'inset(0 0 0 0)', transform: 'scale(1)' }]);
  },
  ripple: (r) => {
    const from = { center: '50% 50%', lu: '100% 100%', ru: '0% 100%', ld: '100% 0%', rd: '0% 0%' }[r.t.dir ?? 'center']!;
    r.next.style.transformOrigin = from;
    r.play(r.next, [{ clipPath: `circle(0% at ${from})`, transform: 'scale(1.06)', filter: 'blur(3px)' }, { clipPath: `circle(150% at ${from})`, transform: 'scale(1)', filter: 'blur(0)' }]);
  },
  honeycomb: (r) => {
    const cells = grid(8, 5).map((c) => ({ ...c, y: c.y + (c.c % 2 ? 0.1 : 0) }));
    shatter(r, cells, (_, i) => ({ to: `rotate(${noise(i) * 180 - 90}deg) scale(0)`, delay: noise(i) * 0.6 }), true);
  },
  glitter: (r) => shatter(r, grid(10, 6), (c, i) => ({ to: 'perspective(400px) rotateY(90deg) scale(0.4)', delay: Math.min(0.8, (r.t.dir === 'r' ? 1 - c.x : r.t.dir === 'u' ? c.y : r.t.dir === 'd' ? 1 - c.y : c.x) * 0.6 + noise(i) * 0.2) })),
  vortex: (r) => {
    const v = VECTORS[r.t.dir ?? 'l']!;
    shatter(r, grid(8, 6), (_, i) => ({ to: `translate(${v[0] * (60 + noise(i) * 60)}%, ${v[1] * (60 + noise(i) * 60) + (noise(i + 7) - 0.5) * 60}%) rotate(${(noise(i + 3) - 0.5) * 540}deg) scale(0.3)`, delay: noise(i + 1) * 0.5 }));
    r.play(r.next, [{ opacity: 0 }, { opacity: 1 }]);
  },
  shred: (r) => {
    const inward = r.t.dir !== 'out';
    if (r.t.pattern === 'rectangle') shatter(r, grid(8, 6), (_, i) => ({ to: `scale(${inward ? 0 : 2}) rotate(${(noise(i) - 0.5) * 60}deg)`, delay: noise(i) * 0.5 }));
    else shatter(r, grid(14, 1), (_, i) => ({ to: `translateY(${(i % 2 ? 1 : -1) * 100}%) scaleX(${inward ? 0.4 : 1.6})`, delay: noise(i) * 0.3, opacity: 0.2 }));
  },
  prstTrans: (r) => {
    const m = r.t.invX ? -1 : 1;
    switch (r.t.prst) {
      case 'fallOver':
        r.oldOnTop();
        r.old.style.transformOrigin = m > 0 ? '0 100%' : '100% 100%';
        r.play(r.old, [{ transform: 'rotate(0deg)' }, { transform: `rotate(${-95 * m}deg)` }], { easing: 'cubic-bezier(.6,0,1,1)' });
        break;
      case 'drape':
        r.next.style.transformOrigin = m > 0 ? '0 0' : '100% 0';
        r.play(r.next, [{ transform: `perspective(${r.w * 2}px) rotateX(-90deg) skewX(${20 * m}deg)` }, { transform: 'perspective(2000px) rotateX(0deg) skewX(0deg)' }]);
        break;
      case 'curtains': {
        const [a, b] = pieces(r, ['inset(0 50% 0 0)', 'inset(0 0 0 50%)']) as [HTMLElement, HTMLElement];
        a.style.transformOrigin = '0 0';
        b.style.transformOrigin = '100% 0';
        r.play(a, [{ transform: 'none' }, { transform: 'scaleX(0.55) skewY(-4deg)', offset: 0.6 }, { transform: 'scaleX(0)' }]);
        r.play(b, [{ transform: 'none' }, { transform: 'scaleX(0.55) skewY(4deg)', offset: 0.6 }, { transform: 'scaleX(0)' }]);
        break;
      }
      case 'wind':
        shatter(r, grid(1, 12), (_, i) => ({ to: `translateX(${110 * -m}%) rotate(${(noise(i) - 0.5) * 8}deg)`, delay: noise(i) * 0.5, opacity: 0.6 }));
        break;
      case 'prestige':
        r.play(r.old, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }]);
        r.play(r.next, [{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }]);
        break;
      case 'fracture':
        shatter(r, grid(6, 4), (c, i) => ({ to: `translate(${(c.x - 0.5) * 120}%, ${(c.y - 0.5) * 120 + 40}%) rotate(${(noise(i) - 0.5) * 160}deg) scale(0.8)`, delay: noise(i) * 0.3 }));
        break;
      case 'crush':
        r.oldOnTop();
        r.play(r.old, [{ transform: 'none', borderRadius: '0%' }, { transform: 'scale(0.18) rotate(140deg)', borderRadius: '45%', offset: 0.55 }, { transform: 'translateY(120%) scale(0.15) rotate(260deg)', borderRadius: '50%' }]);
        break;
      case 'peelOff':
      case 'pageCurlSingle':
      case 'pageCurlDouble': {
        r.oldOnTop();
        // the page is pulled away from a bottom corner: what is left of it is a shrinking polygon
        const flip = (x: number) => (m > 0 ? x : 100 - x);
        const clip = (a: number, b: number) => `polygon(${flip(0)}% 0%, ${flip(100)}% 0%, ${flip(100)}% ${a}%, ${flip(b)}% 100%, ${flip(0)}% 100%)`;
        const frames = r.t.prst === 'pageCurlDouble' ? [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 50% 0 50%)' }] : [{ clipPath: clip(100, 100), filter: 'none' }, { clipPath: clip(20, 20), filter: 'drop-shadow(0 0 12px #0008)', offset: 0.5 }, { clipPath: `polygon(${flip(0)}% 0%, ${flip(0)}% 0%, ${flip(0)}% 0%, ${flip(0)}% 0%, ${flip(0)}% 0%)`, filter: 'none' }];
        r.play(r.old, frames);
        break;
      }
      case 'airplane':
        r.oldOnTop();
        r.play(r.old, [{ transform: 'none' }, { transform: `perspective(${r.w * 2}px) rotateX(70deg) scale(0.3)`, offset: 0.4 }, { transform: `translate(${130 * m}%, -90%) rotate(${25 * m}deg) scale(0.12)` }]);
        break;
      case 'origami':
        r.oldOnTop();
        r.play(r.old, [{ transform: 'none' }, { transform: `perspective(${r.w * 2}px) rotateY(${60 * m}deg) scale(0.6)`, offset: 0.35 }, { transform: `perspective(${r.w * 2}px) rotateX(75deg) scale(0.25)`, offset: 0.65 }, { transform: `translate(${120 * m}%, -60%) rotate(${90 * m}deg) scale(0.05)` }]);
        break;
      default:
        EFFECTS.fade!(r);
    }
  },
};

export interface SlidePair {
  before: Slide;
  after: Slide;
}

/** Plays the transition from `old` to `next` (both full-size layers in a container); resolves when it is over. */
export function playTransition(old: HTMLElement | null, next: HTMLElement, transition: Transition | undefined, slides?: SlidePair): Promise<void> {
  if (!transition || transition.type === 'none' || !old) return Promise.resolve();
  let t = transition;
  if (t.type === 'random') {
    const choices = TRANSITION_KINDS.filter((k) => k.id !== 'random' && k.id !== 'morph' && k.id !== 'cut');
    const k = choices[Math.floor(Math.random() * choices.length)]!;
    t = { ...k.base, ...k.options?.[0]?.attrs, type: k.type, dur: transition.dur };
  }
  const ms = transition.dur ?? (t.type === 'cut' ? 1 : transition.spd ? transitionMs(transition) : (kindOf(t)?.ms ?? 700));
  const anims: Animation[] = [];
  const extra: HTMLElement[] = [];
  const cleanup: (() => void)[] = [];
  const stage = next.parentElement;
  const run: Run = {
    old,
    next,
    t,
    ms,
    extra,
    cleanup,
    w: stage?.clientWidth || next.clientWidth || 960,
    h: stage?.clientHeight || next.clientHeight || 540,
    play: (el, frames, o) => {
      const a = el.animate(frames, { duration: Math.max(1, ms), easing: 'ease-in-out', fill: 'both', ...o });
      anims.push(a);
      return a;
    },
    oldOnTop: () => {
      next.style.zIndex = '0';
      old.style.zIndex = '1';
    },
  };
  if (t.type === 'morph' && slides) playMorph(run, slides);
  else (EFFECTS[t.type] ?? EFFECTS.fade!)(run);
  return Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => {
    for (const a of anims) a.cancel();
    for (const e of extra) e.remove();
    for (const fn of cleanup) fn();
    for (const key of ['mask-image', '-webkit-mask-image', 'z-index', 'transform-origin', 'visibility']) {
      next.style.removeProperty(key);
      old.style.removeProperty(key);
    }
  });
}

export type { Run };
