/** Where things go in the calendar, the team planner and the timeline: plain arithmetic, apart from the drawing. */
import { dateOfDay, dayOf, dayOfTime, dowOf, type Day, type ScheduledTask } from '@suitenova/plan-core';

/** Put each item in the first lane where it does not touch the one before (items that start earlier go first). */
export function packLanes<T>(items: T[], from: (t: T) => number, to: (t: T) => number): { item: T; lane: number }[] {
  const ends: number[] = [];
  return [...items]
    .sort((a, b) => from(a) - from(b) || to(b) - to(a))
    .map((item) => {
      let lane = ends.findIndex((end) => end <= from(item));
      if (lane < 0) lane = ends.length;
      ends[lane] = to(item);
      return { item, lane };
    });
}

/** The first and last day on which a task is on the calendar (a finish at midnight belongs to the day before). */
export const daysOf = (s: Pick<ScheduledTask, 'start' | 'finish'>): { first: Day; last: Day } => ({ first: dayOfTime(s.start), last: dayOfTime(Math.max(s.start, s.finish - 1)) });

export const monthStart = (day: Day): Day => {
  const d = dateOfDay(day);
  return dayOf(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};
export const addMonths = (day: Day, n: number): Day => {
  const d = dateOfDay(day);
  return dayOf(d.getUTCFullYear(), d.getUTCMonth() + 1 + n, 1);
};

/** The weeks (Monday to Sunday) that show the month starting on \`first\`. */
export function monthWeeks(first: Day): Day[][] {
  const from = first - ((dowOf(first) + 6) % 7);
  const next = addMonths(first, 1);
  const weeks: Day[][] = [];
  for (let monday = from; monday < next; monday += 7) weeks.push(Array.from({ length: 7 }, (_, i) => monday + i));
  return weeks;
}

export interface WeekBar {
  index: number;
  /** First column (0 = Monday) and number of columns. */
  column: number;
  span: number;
  lane: number;
  /** The task goes on before or after this week. */
  before: boolean;
  after: boolean;
}

/** The bars of one week of the calendar. */
export function weekBars(monday: Day, tasks: { index: number; first: Day; last: Day }[]): WeekBar[] {
  const here = tasks.filter((t) => t.last >= monday && t.first <= monday + 6);
  return packLanes(
    here,
    (t) => Math.max(t.first, monday),
    (t) => Math.min(t.last, monday + 6) + 1,
  ).map(({ item, lane }) => {
    const a = Math.max(item.first, monday);
    const b = Math.min(item.last, monday + 6);
    return { index: item.index, column: a - monday, span: b - a + 1, lane, before: item.first < monday, after: item.last > monday + 6 };
  });
}

export interface TimelineItem {
  index: number;
  x1: number;
  x2: number;
  kind: 'bar' | 'milestone' | 'callout';
  /** The room its text takes. */
  text: number;
}

export interface TimelinePlaced extends TimelineItem {
  lane: number;
  /** Where its box or label begins, kept inside the drawing. */
  left: number;
}

/**
 * Lanes for the timeline: bars share the band; callouts stack above it and milestone labels below it, each far enough
 * from its neighbours to be read.
 */
export function timelineLanes(items: TimelineItem[], width: number): { bars: TimelinePlaced[]; callouts: TimelinePlaced[]; milestones: TimelinePlaced[] } {
  const inside = (left: number, w: number) => Math.max(4, Math.min(left, width - w - 4));
  const place = (list: (TimelineItem & { left: number })[], to: (t: TimelineItem & { left: number }) => number) =>
    packLanes(list, (t) => t.left, to).map(({ item, lane }) => ({ ...item, lane }));
  const of = (kind: TimelineItem['kind']) => items.filter((i) => i.kind === kind);
  return {
    bars: place(
      of('bar').map((i) => ({ ...i, left: i.x1 })),
      (t) => Math.max(t.x2, t.left + 8) + 2,
    ),
    callouts: place(
      of('callout').map((i) => ({ ...i, left: inside((i.x1 + i.x2) / 2 - i.text / 2, i.text) })),
      (t) => t.left + t.text + 10,
    ),
    milestones: place(
      of('milestone').map((i) => ({ ...i, left: inside(i.x1 - i.text / 2, i.text) })),
      (t) => t.left + t.text + 10,
    ),
  };
}
