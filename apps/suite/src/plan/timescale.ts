/** The tiers of time marks above the chart, for the screen and for the printed sheets. */
import { getLocale } from '@suitenova/core-ui';
import { dateOfDay, dayOf, dowOf, type Day, type TierUnit, type TimeTier } from '@suitenova/plan-core';
import type { Scale } from './ctl';

export const HEAD_H = 44;

const NAMES = {
  es: {
    months: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
    longMonths: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    days: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
    letters: ['D', 'L', 'M', 'X', 'J', 'V', 'S'],
    quarter: 'T',
    week: 'S',
  },
  en: {
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    longMonths: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    letters: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    quarter: 'Q',
    week: 'W',
  },
};
const names = () => NAMES[getLocale() === 'en' ? 'en' : 'es'];

export interface Tick {
  x: number;
  w: number;
  label: string;
  weekend?: boolean;
}

/** Marks centred on their span (days); the others start at its left edge. */
export const centred = (tier: TimeTier): boolean => tier.unit === 'day' && tier.format !== 'long';

const tier = (unit: TierUnit, format: string, count = 1): TimeTier => ({ unit, format, count });

/** The tiers each of the four scales of the ribbon shows. */
export const SCALE_TIERS: Record<Scale, TimeTier[]> = {
  hour: [tier('day', 'long'), tier('hour', 'HH', 2)],
  day: [tier('month', 'mmm yyyy'), tier('day', 'letter d')],
  week: [tier('month', 'mmm yyyy'), tier('week', 'd')],
  month: [tier('year', 'yyyy'), tier('month', 'mmm')],
};

/** Pixels per day the chart can be zoomed between. */
export const MIN_PPD = 0.3;
export const MAX_PPD = 600;

/** The scale and the tiers that suit a width of `ppd` pixels per day. */
export function zoomLevel(ppd: number): { scale: Scale; tiers: TimeTier[] } {
  if (ppd >= 150) return { scale: 'hour', tiers: [tier('day', 'long'), tier('hour', 'HH', ppd >= 480 ? 1 : ppd >= 220 ? 2 : 4)] };
  if (ppd >= 18) return { scale: 'day', tiers: SCALE_TIERS.day };
  if (ppd >= 4.5) return { scale: 'week', tiers: SCALE_TIERS.week };
  if (ppd >= 1.6) return { scale: 'month', tiers: SCALE_TIERS.month };
  if (ppd >= 0.7) return { scale: 'month', tiers: [tier('year', 'yyyy'), tier('quarter', 'q')] };
  return { scale: 'month', tiers: [tier('year', 'yyyy')] };
}

/** The first day (or, for hours, the first moment in days) of the group of `count` units that holds `at`. */
function startOf(unit: TierUnit, count: number, at: number): number {
  const day = Math.floor(at);
  const d = dateOfDay(day);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const down = (v: number, size: number) => Math.floor(v / size) * size;
  switch (unit) {
    case 'year':
      return dayOf(down(y, count), 1, 1);
    case 'quarter':
      return dayOf(y, down(Math.floor(m / 3), count) * 3 + 1, 1);
    case 'month':
      return dayOf(y, down(m, count) + 1, 1);
    case 'week':
      // weeks start on Monday (day 4 of the count of days was one)
      return down(day - 4, 7 * count) + 4;
    case 'day':
      return down(day, count);
    case 'hour':
      return day + down(Math.floor((at - day) * 24 + 1e-6), count) / 24;
  }
}

function next(unit: TierUnit, count: number, start: number): number {
  const d = dateOfDay(Math.floor(start));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (unit) {
    case 'year':
      return dayOf(y + count, 1, 1);
    case 'quarter':
    case 'month': {
      // groups start over with each year
      const step = unit === 'month' ? count : count * 3;
      return m + step >= 12 ? dayOf(y + 1, 1, 1) : dayOf(y, m + step + 1, 1);
    }
    case 'week':
      return start + 7 * count;
    case 'day':
      return start + count;
    case 'hour': {
      const day = Math.floor(start + 1e-6);
      const hour = Math.round((start - day) * 24) + count;
      return hour >= 24 ? day + 1 : day + hour / 24;
    }
  }
}

/** The ISO number of the week that holds a day. */
function weekNumber(day: Day): number {
  const thursday = day - ((dowOf(day) + 6) % 7) + 3;
  const year = dateOfDay(thursday).getUTCFullYear();
  return Math.floor((thursday - dayOf(year, 1, 1)) / 7) + 1;
}

function label({ unit, format }: TimeTier, start: number): string {
  const n = names();
  const day = Math.floor(start + 1e-6);
  const d = dateOfDay(day);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const date = d.getUTCDate();
  const dow = dowOf(day);
  switch (unit) {
    case 'year':
      return format === 'yy' ? String(y % 100).padStart(2, '0') : String(y);
    case 'quarter':
      return `${n.quarter}${Math.floor(m / 3) + 1}${format === 'q yyyy' ? ` ${y}` : ''}`;
    case 'month':
      if (format === 'm') return String(m + 1);
      if (format === 'mmmm') return n.longMonths[m]!;
      return format === 'mmm yyyy' ? `${n.months[m]} ${y}` : n.months[m]!;
    case 'week':
      if (format === 'week') return `${n.week}${weekNumber(day)}`;
      return format === 'd mmm' ? `${date} ${n.months[m]}` : String(date);
    case 'day':
      if (format === 'letter d') return `${n.letters[dow]}\n${date}`;
      if (format === 'letter') return n.letters[dow]!;
      if (format === 'ddd d') return `${n.days[dow]} ${date}`;
      return format === 'long' ? `${n.letters[dow]} ${date} ${n.months[m]} ${y}` : String(date);
    case 'hour': {
      const h = String(Math.round((start - day) * 24)).padStart(2, '0');
      return format === 'HH:mm' ? `${h}:00` : h;
    }
  }
}

/**
 * Marks of every tier for the days `from`…`to` of a chart whose left edge is day `lo` and that ends at day `hi`. In all
 * tiers but the lowest, a mark that began before `from` is written there, so that it can be read.
 */
export function timescale(tiers: TimeTier[], from: Day, to: Day, lo: Day, hi: Day, ppd: number, isOff: (d: Day) => boolean): Tick[][] {
  return tiers.map((t, level) => {
    const out: Tick[] = [];
    const pinned = level < tiers.length - 1 || tiers.length === 1 || t.unit === 'month';
    let start = startOf(t.unit, t.count, from);
    // nothing drawn here can be narrower than a fraction of a pixel: a guard against runaway loops
    for (let guard = 0; start < to && guard < 20000; guard++) {
      const end = next(t.unit, t.count, start);
      const a = Math.max(start, pinned ? from : lo);
      const b = Math.min(end, hi);
      if (b > a && (pinned ? end > from : true)) {
        out.push({ x: (a - lo) * ppd, w: (b - a) * ppd, label: label(t, start), ...(t.unit === 'day' && t.count === 1 && isOff(start) ? { weekend: true } : {}) });
      }
      start = end;
    }
    return out;
  });
}
