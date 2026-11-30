/**
 * How the Gantt chart looks: styles of the bars and of the text, what is written beside the bars, grid lines, the time
 * marks, the tracking view and the progress line; and the geometry of progress (how far into a task its work reaches).
 */
import { ELAPSED, type Cal } from './calendar';
import type { ScheduledTask } from './schedule';
import type { Time } from './model';

export const BAR_KINDS = ['task', 'critical', 'manual', 'milestone', 'summary', 'progress', 'baseline', 'slack'] as const;
export type BarKind = (typeof BAR_KINDS)[number];
export const BAR_SHAPES = ['rounded', 'square', 'thin'] as const;
export type BarShape = (typeof BAR_SHAPES)[number];
export const BAR_PATTERNS = ['solid', 'stripes', 'hollow'] as const;
export type BarPattern = (typeof BAR_PATTERNS)[number];

export interface BarStyle {
  /** "#rrggbb"; absent = the standard colour. */
  color?: string;
  shape?: BarShape;
  pattern?: BarPattern;
}

/** The kinds of task whose bars can have their own texts. */
export const LABELLED = ['task', 'milestone', 'summary'] as const;
export type Labelled = (typeof LABELLED)[number];
export const LABEL_PLACES = ['left', 'inside', 'right'] as const;
export type LabelPlace = (typeof LABEL_PLACES)[number];
/** The field written at each place ("" = nothing). */
export type BarLabels = Partial<Record<LabelPlace, string>>;

export interface TextStyle {
  color?: string;
  /** Background of the cells of the row. */
  fill?: string;
  bold?: boolean;
  italic?: boolean;
}
export const TEXT_KINDS = ['all', 'summary', 'milestone', 'critical'] as const;
export type TextKind = (typeof TEXT_KINDS)[number];

/** What belongs to one task. */
export interface TaskFormat {
  bar?: string;
  text?: TextStyle;
}

export const GRID_SWITCHES = ['rows', 'columns', 'nonworking', 'links', 'today', 'status', 'projectStart', 'projectFinish'] as const;
export type GridSwitch = (typeof GRID_SWITCHES)[number];
/** The ones that are on unless switched off. */
export const GRID_DEFAULTS: Record<GridSwitch, boolean> = { rows: true, columns: true, nonworking: true, links: true, today: true, status: true, projectStart: false, projectFinish: false };
export type GridSettings = Partial<Record<GridSwitch, boolean>> & { color?: string };

export const TIER_UNITS = ['year', 'quarter', 'month', 'week', 'day', 'hour'] as const;
export type TierUnit = (typeof TIER_UNITS)[number];
/** The ways of writing each unit; the first one is the usual. */
export const TIER_FORMATS: Record<TierUnit, string[]> = {
  year: ['yyyy', 'yy'],
  quarter: ['q', 'q yyyy'],
  month: ['mmm', 'mmmm', 'mmm yyyy', 'm'],
  week: ['d', 'd mmm', 'week'],
  day: ['letter d', 'd', 'ddd d', 'letter', 'long'],
  hour: ['HH', 'HH:mm'],
};
export interface TimeTier {
  unit: TierUnit;
  /** How many units each mark covers. */
  count: number;
  format: string;
}

export const PROGRESS_LINES = ['none', 'status', 'today'] as const;
export type ProgressLine = (typeof PROGRESS_LINES)[number];

export interface GanttSettings {
  bars?: Partial<Record<BarKind, BarStyle>>;
  labels?: Partial<Record<Labelled, BarLabels>>;
  grid?: GridSettings;
  text?: Partial<Record<TextKind, TextStyle>>;
  /** One to three tiers of time marks, top first; absent = chosen by the zoom. */
  timescale?: TimeTier[];
  /** Each task with its baseline bar under the current one. */
  tracking?: boolean;
  slack?: boolean;
  progressLine?: ProgressLine;
}

// ---------- reading what a file holds ----------

const COLOR = /^#[0-9a-f]{6}$/i;
const color = (v: unknown): string | undefined => (typeof v === 'string' && COLOR.test(v) ? v.toLowerCase() : undefined);
const one = <T extends string>(v: unknown, all: readonly T[]): T | undefined => (all.includes(v as T) ? (v as T) : undefined);
const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Without the absent entries; undefined when nothing is left. */
function compact<T extends object>(o: T): T | undefined {
  const entries = Object.entries(o).filter(([, v]) => v !== undefined);
  return entries.length ? (Object.fromEntries(entries) as T) : undefined;
}
const byKey = <K extends string, V>(keys: readonly K[], raw: unknown, read: (v: unknown) => V | undefined): Partial<Record<K, V>> | undefined =>
  compact(Object.fromEntries(keys.map((k) => [k, read(object(raw)[k])])) as Partial<Record<K, V>>);

export function sanitizeTextStyle(raw: unknown): TextStyle | undefined {
  const r = object(raw);
  return compact<TextStyle>({ color: color(r.color), fill: color(r.fill), bold: typeof r.bold === 'boolean' ? r.bold : undefined, italic: typeof r.italic === 'boolean' ? r.italic : undefined });
}

export function sanitizeFormat(raw: unknown): TaskFormat | undefined {
  const r = object(raw);
  return compact<TaskFormat>({ bar: color(r.bar), text: sanitizeTextStyle(r.text) });
}

function sanitizeTier(raw: unknown): TimeTier | undefined {
  const r = object(raw);
  const unit = one(r.unit, TIER_UNITS);
  if (!unit) return undefined;
  const count = typeof r.count === 'number' && Number.isFinite(r.count) ? Math.max(1, Math.min(100, Math.round(r.count))) : 1;
  return { unit, count, format: typeof r.format === 'string' && TIER_FORMATS[unit].includes(r.format) ? r.format : TIER_FORMATS[unit][0]! };
}

export function sanitizeGantt(raw: unknown): GanttSettings | undefined {
  const r = object(raw);
  const tiers = Array.isArray(r.timescale) ? r.timescale.slice(0, 3).flatMap((x) => sanitizeTier(x) ?? []) : [];
  const grid = object(r.grid);
  return compact<GanttSettings>({
    bars: byKey(BAR_KINDS, r.bars, (v) => compact<BarStyle>({ color: color(object(v).color), shape: one(object(v).shape, BAR_SHAPES), pattern: one(object(v).pattern, BAR_PATTERNS) })),
    labels: byKey(LABELLED, r.labels, (v) => compact<BarLabels>(Object.fromEntries(LABEL_PLACES.map((p) => [p, typeof object(v)[p] === 'string' ? (object(v)[p] as string) : undefined])))),
    grid: compact<GridSettings>({ ...(Object.fromEntries(GRID_SWITCHES.map((k) => [k, typeof grid[k] === 'boolean' ? grid[k] : undefined])) as GridSettings), color: color(grid.color) }),
    text: byKey(TEXT_KINDS, r.text, sanitizeTextStyle),
    timescale: tiers.length ? tiers : undefined,
    tracking: r.tracking === true ? true : undefined,
    slack: r.slack === true ? true : undefined,
    progressLine: one(r.progressLine, ['status', 'today'] as const),
  });
}

export const gridOn = (g: GanttSettings | undefined, k: GridSwitch): boolean => g?.grid?.[k] ?? GRID_DEFAULTS[k];

/**
 * The style of the text of a task: the one for every task, then the one of its kind, then the one for critical tasks,
 * and over them what was given to the task itself.
 */
export function textStyleOf(g: GanttSettings | undefined, kind: { summary: boolean; milestone: boolean; critical: boolean }, own: TaskFormat | undefined): TextStyle {
  const t = g?.text;
  return { ...t?.all, ...(kind.summary ? t?.summary : kind.milestone ? t?.milestone : undefined), ...(kind.critical ? t?.critical : undefined), ...own?.text };
}

// ---------- progress ----------

type Spans = Pick<ScheduledTask, 'start' | 'finish' | 'segments' | 'duration'>;
const parts = (s: Spans) => (s.segments.length ? s.segments : [{ start: s.start, finish: s.finish }]);

/** The moment up to which `percent` of the work of a task reaches, counting only working time. `cal` is the task's. */
export function progressTime(s: Spans, percent: number, cal: Cal = ELAPSED): Time {
  if (percent <= 0) return s.start;
  if (percent >= 100) return s.finish;
  const all = parts(s).reduce((a, p) => a + cal.workBetween(p.start, p.finish), 0);
  let left = (all * percent) / 100;
  for (const p of parts(s)) {
    const here = cal.workBetween(p.start, p.finish);
    if (left <= here) return Math.min(p.finish, cal.addWork(p.start, Math.round(left)));
    left -= here;
  }
  return s.finish;
}

/** The percent complete that reaching `time` stands for (the inverse of `progressTime`). */
export function percentAt(s: Spans, time: Time, cal: Cal = ELAPSED): number {
  let done = 0;
  let all = 0;
  for (const p of parts(s)) {
    all += cal.workBetween(p.start, p.finish);
    if (time > p.start) done += cal.workBetween(p.start, Math.min(p.finish, time));
  }
  return all > 0 ? Math.max(0, Math.min(100, (done / all) * 100)) : time >= s.finish ? 100 : 0;
}

/**
 * Where the progress line goes on the row of a task, measured at `status`: the point its work has reached when it is
 * under way, its start when it should have begun and has not. Null = on the status date itself (nothing to point out:
 * done, or not due yet).
 */
export function progressPoint(s: Spans & Pick<ScheduledTask, 'percent' | 'summary'>, status: Time, cal: Cal = ELAPSED): Time | null {
  if (s.summary) return null;
  if (s.percent >= 100) return s.finish > status ? s.finish : null;
  if (s.percent <= 0) return s.start < status ? s.start : null;
  return progressTime(s, s.percent, cal);
}
