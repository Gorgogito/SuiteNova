/*
 * How a filter of PresentationML (`wipe(down)`, `circle(out)`, `wheel(4)`…) looks when a fraction of it is done, as clip paths and masks.
 */

export interface Look {
  clipPath?: string;
  mask?: string;
  maskSize?: string;
  /** multiplies the object's opacity */
  opacity?: number;
  /** shift as fractions of the object's own size */
  shift?: [number, number];
}

const pct = (n: number) => `${Math.round(n * 1e3) / 10}%`;

const poly = (points: [number, number][]) => points.map(([x, y]) => `${pct(x)} ${pct(y)}`).join(', ');

/** The whole box with a hole: what remains when a shape closes from outside in. */
const around = (hole: [number, number][]) => `polygon(evenodd, ${poly([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]])}, ${poly([...hole, hole[0]!])}, 0% 0%)`;

const SIDE: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1], up: [0, -1], down: [0, 1] };

/** `s` is how much of the object shows: 0 nothing, 1 all of it. */
export function filterLook(name: string, arg: string | undefined, s: number): Look {
  if (s >= 1) return {};
  if (s <= 0 && name !== 'image') return { opacity: 0 };
  const a = arg ?? '';
  switch (name) {
    case 'fade':
      return { opacity: s };
    case 'wipe':
      // the argument is the side the wipe comes from, except for up and down, which name where it goes
      return { clipPath: a === 'left' ? `inset(0 ${pct(1 - s)} 0 0)` : a === 'right' ? `inset(0 0 0 ${pct(1 - s)})` : a === 'up' ? `inset(0 0 ${pct(1 - s)} 0)` : `inset(${pct(1 - s)} 0 0 0)` };
    case 'barn': {
      const vertical = /Vertical/.test(a);
      if (/^out/.test(a)) return { clipPath: vertical ? `inset(0 ${pct((1 - s) / 2)})` : `inset(${pct((1 - s) / 2)} 0)` };
      const h = (1 - s) / 2;
      const hole: [number, number][] = vertical ? [[0.5 - h, 0], [0.5 + h, 0], [0.5 + h, 1], [0.5 - h, 1]] : [[0, 0.5 - h], [1, 0.5 - h], [1, 0.5 + h], [0, 0.5 + h]];
      return { clipPath: around(hole) };
    }
    case 'box': {
      const h = a === 'out' ? s / 2 : (1 - s) / 2;
      if (a === 'out') return { clipPath: `inset(${pct(0.5 - h)})` };
      return { clipPath: around([[0.5 - h, 0.5 - h], [0.5 + h, 0.5 - h], [0.5 + h, 0.5 + h], [0.5 - h, 0.5 + h]]) };
    }
    case 'circle':
      if (a === 'out') return { clipPath: `ellipse(${pct(s * 0.72)} ${pct(s * 0.72)} at 50% 50%)` };
      return { mask: `radial-gradient(ellipse farthest-corner at 50% 50%, transparent ${pct(1 - s)}, #000 ${pct(1 - s)})` };
    case 'diamond': {
      const r = a === 'out' ? s : 1 - s;
      const d: [number, number][] = [[0.5, 0.5 - r], [0.5 + r, 0.5], [0.5, 0.5 + r], [0.5 - r, 0.5]];
      return { clipPath: a === 'out' ? `polygon(${poly(d)})` : around(d) };
    }
    case 'plus': {
      const w = (a === 'out' ? s : 1 - s) / 2;
      const l = 0.5 - w;
      const r = 0.5 + w;
      const cross: [number, number][] = [[l, 0], [r, 0], [r, l], [1, l], [1, r], [r, r], [r, 1], [l, 1], [l, r], [0, r], [0, l], [l, l]];
      // closing in, the cross is the hole: the four corners grow towards the middle
      return { clipPath: a === 'out' ? `polygon(${poly(cross)})` : around(cross) };
    }
    case 'blinds':
      return { mask: `linear-gradient(${a === 'vertical' ? '90deg' : '180deg'}, #000 ${pct(s)}, transparent ${pct(s)})`, maskSize: a === 'vertical' ? '16.667% 100%' : '100% 16.667%' };
    case 'checkerboard':
      return { mask: `linear-gradient(${a === 'down' ? '180deg' : '90deg'}, #000 ${pct(s)}, transparent ${pct(s)})`, maskSize: '48px 48px' };
    case 'randombar': {
      const stops: string[] = [];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const shown = ((i * 7 + 3) % n) / n < s;
        const c = shown ? '#000' : 'transparent';
        stops.push(`${c} ${pct(i / n)} ${pct((i + 1) / n)}`);
      }
      return { mask: `linear-gradient(${a === 'vertical' ? '90deg' : '180deg'}, ${stops.join(', ')})` };
    }
    case 'strips': {
      const to = a === 'downLeft' ? 'to bottom left' : a === 'upLeft' ? 'to top left' : a === 'upRight' ? 'to top right' : 'to bottom right';
      return { mask: `linear-gradient(${to}, #000 ${pct(s * 1.1 - 0.05)}, transparent ${pct(s * 1.1 + 0.05)})` };
    }
    case 'dissolve':
      return { mask: `radial-gradient(circle at 50% 50%, #000 ${pct(s * 0.75)}, transparent ${pct(s * 0.75)})`, maskSize: '7px 7px' };
    case 'wheel': {
      const spokes = Math.max(1, Number(a) || 1);
      return { mask: `repeating-conic-gradient(from 0deg, #000 0deg ${(s * 360) / spokes}deg, transparent ${(s * 360) / spokes}deg ${360 / spokes}deg)` };
    }
    case 'wedge':
      return { mask: `conic-gradient(from ${-s * 180}deg, #000 ${s * 360}deg, transparent ${s * 360}deg)` };
    case 'slide': {
      const [x, y] = SIDE[a.replace(/^from/, '').toLowerCase()] ?? [0, 1];
      const k = 1 - s;
      // the object slides into its own box, seen only inside it
      return { shift: [x * k, y * k], clipPath: `inset(${pct(y < 0 ? k : 0)} ${pct(x > 0 ? k : 0)} ${pct(y > 0 ? k : 0)} ${pct(x < 0 ? k : 0)})` };
    }
    case 'image':
      return {};
    default:
      return { opacity: s };
  }
}
