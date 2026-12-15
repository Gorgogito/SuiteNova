import type { InkStroke } from '@suitenova/slides-core';

/** One stroke of ink in SVG: a round pen, or the flat translucent mark of a highlighter. */
export function InkLine({ s }: { s: InkStroke }) {
  const points: string[] = [];
  for (let i = 0; i + 1 < s.pts.length; i += 2) points.push(`${s.pts[i]},${s.pts[i + 1]}`);
  // a highlighter's tip is a tall rectangle: its line is as thick as the tip is tall
  const width = s.hl ? (s.h ?? s.w) : s.w;
  return <polyline points={points.join(' ')} fill="none" stroke={s.color} strokeWidth={width} strokeLinecap={s.hl ? 'butt' : 'round'} strokeLinejoin="round" opacity={s.hl ? 0.55 : (s.a ?? 1)} />;
}
