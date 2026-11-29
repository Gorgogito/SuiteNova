/**
 * Dates as people type them: "14/03/2025", "14-3-25 10:30", "2025-03-14", and, as in Microsoft Project, "9/3", "lun 9/3",
 * "9 mar", "9 de marzo de 2026", "marzo 9", "9" (a day of this month), "hoy", "mañana" or a weekday (the next one).
 * Numbers are read day first.
 */
import { dateOfDay, dayOf, dowOf, timeOf, todayDay, type Day, type Time } from './model';

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Sunday … Saturday, without accents. */
const WEEKDAYS = [
  ['domingo', 'dom', 'sunday', 'sun'],
  ['lunes', 'lun', 'monday', 'mon'],
  ['martes', 'mar', 'tuesday', 'tue'],
  ['miercoles', 'mie', 'wednesday', 'wed'],
  ['jueves', 'jue', 'thursday', 'thu'],
  ['viernes', 'vie', 'friday', 'fri'],
  ['sabado', 'sab', 'saturday', 'sat'],
];
const MONTHS = [
  ['enero', 'ene', 'january', 'jan'],
  ['febrero', 'feb', 'february'],
  ['marzo', 'mar', 'march'],
  ['abril', 'abr', 'april', 'apr'],
  ['mayo', 'may'],
  ['junio', 'jun', 'june'],
  ['julio', 'jul', 'july'],
  ['agosto', 'ago', 'august', 'aug'],
  ['septiembre', 'setiembre', 'sep', 'set', 'sept', 'september'],
  ['octubre', 'oct', 'october'],
  ['noviembre', 'nov', 'november'],
  ['diciembre', 'dic', 'december', 'dec'],
];
const weekdayOf = (word: string) => WEEKDAYS.findIndex((names) => names.includes(word));
const monthOf = (word: string) => MONTHS.findIndex((names) => names.includes(word)) + 1;

function validDay(y: number, mo: number, d: number): Day | null {
  const day = dayOf(y, mo, d);
  const back = dateOfDay(day);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? day : null;
}

/** A date without a year is in this one, or in the next when its month has gone by (as Project does). */
function withoutYear(mo: number, d: number, today: Day): Day | null {
  const now = dateOfDay(today);
  return validDay(now.getUTCFullYear() + (mo < now.getUTCMonth() + 1 ? 1 : 0), mo, d);
}

const year = (text: string) => (text.length === 2 ? 2000 + +text : +text);

function dayFrom(text: string, today: Day): Day | null {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (m) return validDay(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(text);
  if (m) return m[3] ? validDay(year(m[3]), +m[2]!, +m[1]!) : withoutYear(+m[2]!, +m[1]!, today);
  // "9 mar", "9 de marzo de 2026", "9-mar-26"
  m = /^(\d{1,2})(?:\s*-\s*|\s+(?:de\s+)?)([a-z]+)\.?(?:(?:\s*-\s*|\s+(?:del?\s+)?|\s*,\s*)(\d{2}|\d{4}))?$/.exec(text);
  if (m && monthOf(m[2]!)) return m[3] ? validDay(year(m[3]), monthOf(m[2]!), +m[1]!) : withoutYear(monthOf(m[2]!), +m[1]!, today);
  // "marzo 9", "March 9, 2026"
  m = /^([a-z]+)\.?\s+(\d{1,2})(?:(?:\s*,\s*|\s+(?:del?\s+)?)(\d{4}))?$/.exec(text);
  if (m && monthOf(m[1]!)) return m[3] ? validDay(+m[3], monthOf(m[1]!), +m[2]!) : withoutYear(monthOf(m[1]!), +m[2]!, today);
  // a day of this month
  m = /^(\d{1,2})$/.exec(text);
  if (m) return validDay(dateOfDay(today).getUTCFullYear(), dateOfDay(today).getUTCMonth() + 1, +m[1]!);
  if (text === 'hoy' || text === 'today') return today;
  if (text === 'manana' || text === 'tomorrow') return today + 1;
  const wd = weekdayOf(text.replace(/\.$/, ''));
  return wd >= 0 ? today + ((wd - dowOf(today) + 7) % 7) : null;
}

/** Text to a time; `defaultMinute` when no hour is given, `today` for the dates that depend on it. */
export function parseDateTime(text: string, defaultMinute = 480, today: Day = todayDay()): Time | null {
  let rest = plain(text.trim()).replace(/\s+/g, ' ');
  let minute = defaultMinute;
  const hm = /(?:t|\s+)(\d{1,2}):(\d{2})$/.exec(rest);
  if (hm) {
    const h = +hm[1]!;
    const mi = +hm[2]!;
    if (h > 23 || mi > 59) return null;
    minute = h * 60 + mi;
    rest = rest.slice(0, hm.index).trim();
  }
  let day = dayFrom(rest, today);
  if (day === null) {
    // a weekday written before the date says nothing the date does not ("lun 9/3")
    const m = /^([a-z]+)[.,]?\s+(.+)$/.exec(rest);
    if (m && weekdayOf(m[1]!) >= 0 && /\d/.test(m[2]!)) day = dayFrom(m[2]!, today);
  }
  return day === null ? null : timeOf(day, minute);
}
