import type { Value } from './expr';

/** What a group of dates is made of (Access's `GroupOn` 2 to 8). */
export type GroupPeriod = 'year' | 'quarter' | 'month' | 'week' | 'day' | 'hour' | 'minute';
export const GROUP_PERIODS: GroupPeriod[] = ['year', 'quarter', 'month', 'week', 'day', 'hour', 'minute'];
export const PERIOD_NAMES: Record<GroupPeriod, string> = { year: 'Año', quarter: 'Trimestre', month: 'Mes', week: 'Semana', day: 'Día', hour: 'Hora', minute: 'Minuto' };

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const p2 = (n: number) => String(n).padStart(2, '0');
const p4 = (n: number) => String(n).padStart(4, '0');

interface Parts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
}
/** The parts of a date or date-time written as `YYYY-MM-DD[ HH:MM[:SS]]` (or with a `T`), or null. */
export function dateParts(v: Value): Parts | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(v.trim());
  if (!m) return null;
  const p = { y: +m[1]!, mo: +m[2]!, d: +m[3]!, h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0 };
  if (p.mo < 1 || p.mo > 12 || p.d < 1 || p.d > 31) return null;
  return p;
}

/** Week of the year with weeks that start on Sunday and the week of 1 January as week 1 (the way Access groups by week). */
function weekOf(p: Parts): { year: number; week: number } {
  const jan1 = new Date(Date.UTC(p.y, 0, 1)).getUTCDay();
  const doy = Math.round((Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(p.y, 0, 1)) / 86400000);
  return { year: p.y, week: Math.floor((doy + jan1) / 7) + 1 };
}

const floorTo = (n: number, step: number, base: number) => Math.floor((n - base) / step) * step + base;

/**
 * The key of the group a value falls in: it sorts as the periods follow one another. A value that is not a date is its own group
 * (and keeps its text), and `interval` joins that many periods in one group (2 months, 15 minutes…).
 */
export function periodKey(v: Value, period: GroupPeriod, interval = 1): string {
  const p = dateParts(v);
  if (!p) return v === null || v === undefined ? '' : String(v);
  const n = Math.max(1, Math.floor(interval) || 1);
  switch (period) {
    case 'year':
      return p4(floorTo(p.y, n, 0));
    case 'quarter': {
      const q = floorTo(Math.floor((p.mo - 1) / 3) + 1, n, 1);
      const yy = n > 4 ? floorTo(p.y, Math.ceil(n / 4), 0) : p.y;
      return `${p4(yy)}-Q${q > 4 ? ((q - 1) % 4) + 1 : q}`;
    }
    case 'month':
      return `${p4(p.y)}-${p2(floorTo(p.mo, n, 1))}`;
    case 'week': {
      const w = weekOf(p);
      return `${p4(w.year)}-W${p2(floorTo(w.week, n, 1))}`;
    }
    case 'day': {
      if (n === 1) return `${p4(p.y)}-${p2(p.mo)}-${p2(p.d)}`;
      const days = Math.floor(Date.UTC(p.y, p.mo - 1, p.d) / 86400000);
      const start = new Date(floorTo(days, n, 0) * 86400000);
      return `${p4(start.getUTCFullYear())}-${p2(start.getUTCMonth() + 1)}-${p2(start.getUTCDate())}`;
    }
    case 'hour':
      return `${p4(p.y)}-${p2(p.mo)}-${p2(p.d)} ${p2(floorTo(p.h, n, 0))}`;
    case 'minute':
      return `${p4(p.y)}-${p2(p.mo)}-${p2(p.d)} ${p2(p.h)}:${p2(floorTo(p.mi, n, 0))}`;
  }
}

/** The text shown for a group of dates (the key itself when it is not one of a period). */
export function periodLabel(key: string, period: GroupPeriod, interval = 1): string {
  const n = Math.max(1, Math.floor(interval) || 1);
  let m: RegExpExecArray | null;
  switch (period) {
    case 'year':
      return /^\d{4}$/.test(key) ? (n > 1 ? `${+key}–${+key + n - 1}` : String(+key)) : key;
    case 'quarter':
      return (m = /^(\d{4})-Q(\d)$/.exec(key)) ? `T${m[2]} ${m[1]}${n > 1 ? ` (+${n - 1})` : ''}` : key;
    case 'month':
      return (m = /^(\d{4})-(\d{2})$/.exec(key)) ? `${MONTHS[+m[2]! - 1]} ${m[1]}${n > 1 ? ` – ${MONTHS[Math.min(11, +m[2]! - 1 + n - 1)]}` : ''}` : key;
    case 'week':
      return (m = /^(\d{4})-W(\d{2})$/.exec(key)) ? `Semana ${+m[2]!}${n > 1 ? `–${+m[2]! + n - 1}` : ''} de ${m[1]}` : key;
    case 'day':
      return (m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)) ? `${m[3]}/${m[2]}/${m[1]}${n > 1 ? ` (+${n - 1} d)` : ''}` : key;
    case 'hour':
      return (m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})$/.exec(key)) ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:00` : key;
    case 'minute':
      return (m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(key)) ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : key;
  }
}
