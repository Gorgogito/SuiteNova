/** The two tiers of marks above the chart, for the screen and for the printed sheets. */
import { dateOfDay, dowOf, type Day } from '@suitenova/plan-core';
import type { Scale } from './ctl';

export const HEAD_H = 44;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DOW = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

export interface Tick {
  x: number;
  w: number;
  label: string;
  weekend?: boolean;
}

export interface Timescale {
  top: Tick[];
  bottom: Tick[];
}

/** Marks for the days `from`…`to` of a chart whose left edge is day `lo` and that ends at day `hi`. */
export function timescale(scale: Scale, from: Day, to: Day, lo: Day, hi: Day, ppd: number, isOff: (d: Day) => boolean): Timescale {
  const top: Tick[] = [];
  const bottom: Tick[] = [];
  const xd = (d: Day) => (d - lo) * ppd;
  for (let d = from; d < to; d++) {
    const dt = dateOfDay(d);
    const first = dt.getUTCDate() === 1 || d === from;
    const mEnd = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1) / 86400000;
    if (scale === 'month') {
      if (first) {
        bottom.push({ x: xd(d), w: (Math.min(mEnd, hi) - d) * ppd, label: MONTHS[dt.getUTCMonth()]! });
        if (dt.getUTCMonth() === 0 || d === from) {
          const yEnd = Date.UTC(dt.getUTCFullYear() + 1, 0, 1) / 86400000;
          top.push({ x: xd(d), w: (Math.min(yEnd, hi) - d) * ppd, label: String(dt.getUTCFullYear()) });
        }
      }
    } else if (scale === 'hour') {
      top.push({ x: xd(d), w: ppd, label: `${DOW[dowOf(d)]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` });
      for (let h = 0; h < 24; h += 2) bottom.push({ x: xd(d) + (h / 24) * ppd, w: (2 / 24) * ppd, label: String(h).padStart(2, '0') });
    } else {
      if (first) top.push({ x: xd(d), w: (Math.min(mEnd, hi) - d) * ppd, label: `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` });
      if (scale === 'day') bottom.push({ x: xd(d), w: ppd, label: `${DOW[dowOf(d)]}\n${dt.getUTCDate()}`, weekend: isOff(d) });
      else if (dowOf(d) === 1) bottom.push({ x: xd(d), w: 7 * ppd, label: String(dt.getUTCDate()) });
    }
  }
  return { top, bottom };
}
