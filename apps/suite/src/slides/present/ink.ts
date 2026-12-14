import { newId, type ShapeEl } from '@suitenova/slides-core';

/* What is drawn with the pen and the highlighter during a show: erasing strokes and keeping them as shapes of the slide. */

export interface Stroke {
  /** x, y, x, y… in slide units */
  pts: number[];
  color: string;
  w: number;
  hl?: boolean;
}

export const PEN_COLORS = [
  { name: 'Rojo', value: '#e81123' },
  { name: 'Azul', value: '#0067c0' },
  { name: 'Verde', value: '#107c10' },
  { name: 'Negro', value: '#000000' },
  { name: 'Blanco', value: '#ffffff' },
  { name: 'Amarillo', value: '#ffd800' },
];

/** Distance from a point to the segment a–b. */
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const k = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}

/** The strokes the eraser at (x, y) does not touch: it takes away whole strokes, as PowerPoint's does. */
export function erase(strokes: Stroke[], x: number, y: number, radius = 8): Stroke[] {
  return strokes.filter((s) => {
    const p = s.pts;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const [bx, by] = i + 3 < p.length ? [p[i + 2]!, p[i + 3]!] : [p[i]!, p[i + 1]!];
      if (toSegment(x, y, p[i]!, p[i + 1]!, bx, by) <= radius + s.w / 2) return false;
    }
    return true;
  });
}

/** A stroke as a freeform line of the slide. */
export function strokeShape(s: Stroke): ShapeEl {
  const xs = s.pts.filter((_, i) => i % 2 === 0);
  const ys = s.pts.filter((_, i) => i % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x);
  const h = Math.max(1, Math.max(...ys) - y);
  const round = (n: number) => Math.round(n * 100) / 100;
  const cmds = xs.map((px, i) => [i ? 'L' : 'M', round(px - x), round(ys[i]! - y)] as ['M' | 'L', number, number]);
  // a single click is a dot
  if (cmds.length === 1) cmds.push(['L', cmds[0]![1], cmds[0]![2]]);
  return {
    kind: 'shape',
    id: newId(),
    name: s.hl ? 'Resaltado' : 'Tinta',
    geom: { cust: [{ w: round(w), h: round(h), cmds }] },
    xfrm: { x: round(x), y: round(y), w: round(w), h: round(h) },
    fill: { t: 'none' },
    ln: { w: s.w, cap: 'rnd', join: 'round', fill: { t: 'solid', c: { rgb: s.color.replace('#', '').toUpperCase(), ...(s.hl ? { mods: [{ t: 'alpha', v: 45000 }] } : {}) } } },
  };
}
