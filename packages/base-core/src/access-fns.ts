/** The functions of Access that SQLite lacks (or answers differently), taken from the ones Nova Basic already has. */
import { builtin } from './basic/builtins';
import { likeMatch, parseDateText, toStr, type BVal } from './basic/values';

/** name → how many arguments it may take */
export const ACCESS_FUNCTIONS: Record<string, number[]> = {
  left: [2], right: [2], mid: [2, 3], len: [1], ucase: [1], lcase: [1], instrrev: [2, 3], space: [1], string: [2], strreverse: [1], strcomp: [2, 3],
  int: [1], fix: [1], sgn: [1], sqr: [1], val: [1], str: [1], asc: [1], chr: [1],
  cstr: [1], cint: [1], clng: [1], cbyte: [1], cdbl: [1], csng: [1], ccur: [1], cdec: [1], cbool: [1], cdate: [1],
  date: [0], time: [0], now: [0], year: [1], month: [1], day: [1], hour: [1], minute: [1], second: [1], weekday: [1, 2], monthname: [1, 2], weekdayname: [1, 2],
  dateserial: [3], timeserial: [3], datevalue: [1], timevalue: [1], dateadd: [3], datediff: [3], datepart: [2],
  format: [1, 2], nz: [1, 2], isnumeric: [1], isdate: [1], switch: [2, 4, 6, 8, 10, 12, 14, 16], choose: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

const two = (n: number) => String(n).padStart(2, '0');

/** Dates are kept in the database as ISO text. */
export function sqlValue(v: BVal): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (v instanceof Date) {
    const time = `${two(v.getHours())}:${two(v.getMinutes())}:${two(v.getSeconds())}`;
    if (v.getFullYear() === 1899 && v.getMonth() === 11 && v.getDate() === 30) return time;
    const date = `${v.getFullYear()}-${two(v.getMonth() + 1)}-${two(v.getDate())}`;
    return time === '00:00:00' ? date : `${date} ${time}`;
  }
  return toStr(v);
}

const ISO = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$/;
const asValue = (v: unknown): BVal => (typeof v === 'string' && ISO.test(v) ? (parseDateText(v) ?? v) : (v as BVal));
/** These look at dates; the rest must see a date field as the text it is. */
const DATES = new Set(['format', 'cstr', 'isdate', 'year', 'month', 'day', 'hour', 'minute', 'second', 'weekday', 'datevalue', 'timevalue', 'dateadd', 'datediff', 'datepart', 'cdate']);

/** Format writes numbers with the separators of this computer, as Access does with the ones of Windows. */
const localNumber = (s: string): string => {
  const decimal = new Intl.NumberFormat().format(1.5).charAt(1);
  return decimal === '.' ? s.replace(/(?<=\d)[.,](?=\d)/g, (c) => (c === ',' ? '.' : ',')) : s;
};

export function callAccess(name: string, args: unknown[], now: Date = new Date()): string | number | null {
  const fn = builtin(name)!;
  const values = DATES.has(name) ? args.map(asValue) : (args as BVal[]);
  const out = sqlValue(fn(values, { now: () => now } as never));
  return name === 'format' && typeof args[0] === 'number' && typeof out === 'string' ? localNumber(out) : out;
}

interface Registrar {
  create_function(name: string, f: (...a: unknown[]) => unknown): unknown;
}

/** sql.js takes the number of arguments from the function it is given. */
function register(db: Registrar, name: string, arity: number, f: (a: unknown[]) => unknown): void {
  const wrapped = (...a: unknown[]) => {
    try {
      return f(a);
    } catch (e) {
      // sql.js only keeps the message when what is thrown is text
      throw e instanceof Error ? `${name}: ${e.message}` : String(e);
    }
  };
  Object.defineProperty(wrapped, 'length', { value: arity });
  db.create_function(name, wrapped);
}

export function registerAccessFunctions(db: Registrar): void {
  for (const [name, arities] of Object.entries(ACCESS_FUNCTIONS)) for (const n of arities) register(db, name, n, (a) => callAccess(name, a));
  // SQLite's instr stays as it is (the program uses it to search with case): Access' one goes by another name
  for (const n of [2, 3]) register(db, 'nova_instr', n, (a) => callAccess('instr', a));
  // the same for replace (Access ignores case) and round (Access rounds a half to the even number)
  for (const n of [3, 4, 5, 6]) register(db, 'nova_replace', n, (a) => callAccess('replace', a));
  for (const n of [1, 2]) register(db, 'nova_round', n, (a) => callAccess('round', a));
  register(db, 'nova_amp', 2, ([a, b]) => toStr((a ?? '') as BVal) + toStr((b ?? '') as BVal));
  register(db, 'nova_pow', 2, ([a, b]) => (a === null || b === null ? null : Number(a) ** Number(b)));
  register(db, 'nova_isnull', 1, ([a]) => (a === null ? 1 : 0));
  register(db, 'nova_like', 2, ([a, p]) => (a === null || p === null ? null : likeMatch(toStr(a as BVal), toStr(p as BVal)) ? 1 : 0));
}

interface Aggregates {
  create_aggregate(name: string, f: { init: () => unknown; step: (state: never, v: unknown) => unknown; finalize: (state: never) => unknown }): unknown;
}

export function registerAccessAggregates(db: Aggregates): void {
  const add = (name: string, init: () => unknown, step: (s: never, v: unknown) => unknown, finalize: (s: never) => unknown) =>
    db.create_aggregate(name, { init, step, finalize });
  add('first', () => undefined, (s: unknown, v) => (s === undefined ? v : s) as never, (s: unknown) => s ?? null);
  add('last', () => null, (_s, v) => v, (s: unknown) => s ?? null);
  const spread = (sample: boolean, root: boolean) => (s: number[]) => {
    if (s.length < (sample ? 2 : 1)) return null;
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const v = s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length - (sample ? 1 : 0));
    return root ? Math.sqrt(v) : v;
  };
  for (const [name, sample, root] of [['stdev', true, true], ['stdevp', false, true], ['var', true, false], ['varp', false, false]] as const) {
    add(name, () => [], (s: number[], v) => (v === null || Number.isNaN(Number(v)) ? s : (s.push(Number(v)), s)), spread(sample, root) as never);
  }
}
