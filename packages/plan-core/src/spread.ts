import type { Cal } from './calendar';
import { dayOfTime, type Assignment, type Day, type RateRow, type Resource, type Time, type WorkPeriod } from './model';
import { CONTOURS } from './taskcalc';

interface Segment {
  start: Time;
  finish: Time;
}

/** Working periods of each day inside `[a, b)`, clipped to that interval (minutes of the day). */
export function clippedPeriods(cal: Cal, a: Time, b: Time): Map<Day, WorkPeriod[]> {
  const out = new Map<Day, WorkPeriod[]>();
  if (b <= a) return out;
  for (let d = dayOfTime(a); d <= dayOfTime(b - 1); d++) {
    const lo = Math.max(a, d * 1440) - d * 1440;
    const hi = Math.min(b, (d + 1) * 1440) - d * 1440;
    const ps: WorkPeriod[] = [];
    for (const p of cal.periodsOf(d)) {
      const from = Math.max(lo, p.from);
      const to = Math.min(hi, p.to);
      if (to > from) ps.push({ from, to });
    }
    if (ps.length) out.set(d, ps);
  }
  return out;
}

const overlap = (x: WorkPeriod, ys: WorkPeriod[]): number => ys.reduce((t, y) => t + Math.max(0, Math.min(x.to, y.to) - Math.max(x.from, y.from)), 0);

/** The working minutes of the task on each day (the shape of a task over time). */
export function shapeOf(cal: Cal, segments: Segment[], milestone: boolean, start: Time): Map<Day, number> {
  const m = new Map<Day, number>();
  if (milestone) m.set(dayOfTime(start), 0);
  else for (const seg of segments) for (const [d, ps] of clippedPeriods(cal, seg.start, seg.finish)) m.set(d, (m.get(d) ?? 0) + ps.reduce((a, x) => a + x.to - x.from, 0));
  return m;
}

/**
 * How much each day weighs for one work resource on a task: the working time the task and the resource share, within the
 * part of the task the resource works, shaped by its contour.
 */
export function weightsOf(task: Cal, resource: Cal, segments: Segment[], a: Pick<Assignment, 'span' | 'contour'>): Map<Day, number> {
  const days = segments.flatMap((seg) => [...clippedPeriods(task, seg.start, seg.finish)]);
  const total = days.reduce((s, [, ps]) => s + ps.reduce((x, p) => x + p.to - p.from, 0), 0);
  const length = total * (a.span ?? 1);
  const contour = a.contour ? CONTOURS[a.contour] : null;
  const out = new Map<Day, number>();
  /** Working minutes of the task before the stretch at hand. */
  let done = 0;
  for (const [d, ps] of days) {
    const rp = resource.periodsOf(d);
    for (const p of ps) {
      let from = p.from;
      while (from < p.to) {
        // up to the next point where the intensity changes: a tenth of the resource's time, or its end
        const offset = done + (from - p.from);
        let next = p.to - from;
        if (offset >= length - 1e-6) break;
        next = Math.min(next, length - offset);
        let k = 0;
        if (contour) {
          k = Math.min(9, Math.floor((offset / length) * 10 + 1e-9));
          const edge = ((k + 1) * length) / 10 - offset;
          if (edge > 1e-6) next = Math.min(next, edge);
        }
        const w = overlap({ from, to: from + next }, rp) * (contour ? contour[k]! / 100 : 1);
        if (w > 0) out.set(d, (out.get(d) ?? 0) + w);
        from += next;
      }
      done += p.to - p.from;
    }
  }
  return out;
}

export const scaleMap = (m: Map<Day, number>, total: number): Map<Day, number> => {
  const sum = [...m.values()].reduce((a, b) => a + b, 0);
  const out = new Map<Day, number>();
  if (sum <= 0) return out;
  for (const [d, v] of m) out.set(d, (total * v) / sum);
  return out;
};

/** Front-load `total` over the days of `plan`, never more than each day holds. */
export function frontLoad(plan: Map<Day, number>, total: number): Map<Day, number> {
  const out = new Map<Day, number>();
  let rest = total;
  for (const d of [...plan.keys()].sort((a, b) => a - b)) {
    if (rest <= 1e-9) break;
    const v = Math.min(plan.get(d)!, rest);
    out.set(d, v);
    rest -= v;
  }
  return out;
}

// ---------- rates ----------

export const RATE_TABLES = ['A', 'B', 'C', 'D', 'E'];

export type Rates = Pick<RateRow, 'rate' | 'overtimeRate' | 'costPerUse'>;

/** The rates of a resource on a day, in one of its cost rate tables. */
export function ratesOn(r: Resource, table: number, day: Day): Rates {
  let best: Rates = table === 0 ? { rate: r.rate, overtimeRate: r.overtimeRate ?? 0, costPerUse: r.costPerUse } : { rate: 0, overtimeRate: 0, costPerUse: 0 };
  let since = -Infinity;
  for (const row of r.rates ?? []) {
    if (row.table !== table) continue;
    // table A starts with the rates of the resource: a row without a date only counts in the other tables
    if (row.from === null && table === 0) continue;
    const from = row.from ?? -Infinity;
    if (from <= day && from >= since) {
      best = row;
      since = from;
    }
  }
  return best;
}

// ---------- availability ----------

/** The units a resource has on a day. */
export function unitsOn(r: Resource, day: Day): number {
  if (!r.availability?.length) return r.maxUnits;
  let units = 0;
  // of two periods that overlap, the later one in the list counts
  for (const a of r.availability) if ((a.from === null || a.from <= day) && (a.to === null || a.to >= day)) units = a.units;
  return units;
}
