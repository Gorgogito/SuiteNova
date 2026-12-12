import { serialFromYMD, ymdFromSerial } from './dates';

export type TimelineLevel = 'years' | 'quarters' | 'months' | 'days';

export interface TimelinePeriod {
  label: string;
  /** What the label sits under (the year over months and quarters, the month over days). */
  group: string;
  /** First and last day (date serials) of the period. */
  from: number;
  to: number;
}

const MAX_PERIODS = 800;

/** The periods of the given size that cover the dates from `min` to `max`, as a timeline control shows them. */
export function timelinePeriods(min: number, max: number, level: TimelineLevel, months: string[], quarterLabel: string): TimelinePeriod[] {
  const a = ymdFromSerial(Math.floor(min));
  const b = ymdFromSerial(Math.floor(max));
  const out: TimelinePeriod[] = [];
  const push = (p: TimelinePeriod) => {
    if (out.length < MAX_PERIODS) out.push(p);
  };
  if (level === 'years') {
    for (let y = a.y; y <= b.y; y++) push({ label: String(y), group: '', from: serialFromYMD(y, 1, 1), to: serialFromYMD(y, 12, 31) });
  } else if (level === 'quarters') {
    for (let y = a.y; y <= b.y; y++) {
      for (let q = 1; q <= 4; q++) {
        const from = serialFromYMD(y, q * 3 - 2, 1);
        const to = serialFromYMD(y, q * 3 + 1, 1) - 1;
        if (to < Math.floor(min) || from > Math.floor(max)) continue;
        push({ label: quarterLabel.replace('{0}', String(q)), group: String(y), from, to });
      }
    }
  } else if (level === 'months') {
    for (let y = a.y; y <= b.y; y++) {
      for (let m = 1; m <= 12; m++) {
        const from = serialFromYMD(y, m, 1);
        const to = serialFromYMD(y, m + 1, 1) - 1;
        if (to < Math.floor(min) || from > Math.floor(max)) continue;
        push({ label: months[m - 1]!, group: String(y), from, to });
      }
    }
  } else {
    for (let s = Math.floor(min); s <= Math.floor(max); s++) {
      const { y, m, d } = ymdFromSerial(s);
      push({ label: String(d), group: `${months[m - 1]} ${y}`, from: s, to: s });
    }
  }
  return out;
}
