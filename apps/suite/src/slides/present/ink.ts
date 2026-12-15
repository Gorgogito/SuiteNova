/* What is drawn with the pen and the highlighter during a show: erasing strokes and keeping them as ink of the slide. */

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
