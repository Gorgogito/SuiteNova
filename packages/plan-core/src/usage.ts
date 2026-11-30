import { dayOfTime, type Day, type Project } from './model';
import type { AssignmentCalc, Schedule } from './schedule';
import { frontLoad, scaleMap, shapeOf, unitsOn } from './spread';

export interface Overallocation {
  resource: string;
  from: Day;
  to: Day;
  /** Peak load as a fraction of the units the resource has (2 = twice what it can do). */
  peak: number;
}

export interface Phased {
  calc: AssignmentCalc;
  task: number;
  resource: string;
  /** Minutes of work, actual work (minutes) and cost, per day. */
  work: Map<Day, number>;
  /** The part of the work done in regular hours. */
  regular: Map<Day, number>;
  actualWork: Map<Day, number>;
  cost: Map<Day, number>;
  actualCost: Map<Day, number>;
}

export interface PhasedFixed {
  task: number;
  cost: Map<Day, number>;
  actualCost: Map<Day, number>;
}

export interface Phase {
  assignments: Phased[];
  fixed: PhasedFixed[];
  /** Working minutes of the task calendar per day, per task (the shape of a task over time). */
  shapes: Map<number, Map<Day, number>>;
}

const cache = new WeakMap<Schedule, WeakMap<Project, Phase>>();

export function phase(p: Project, s: Schedule): Phase {
  let byProject = cache.get(s);
  if (!byProject) cache.set(s, (byProject = new WeakMap()));
  const hit = byProject.get(p);
  if (hit) return hit;

  const shapes = new Map<number, Map<Day, number>>();
  const shape = (i: number): Map<Day, number> => {
    let m = shapes.get(i);
    if (!m) {
      const t = s.tasks[i]!;
      shapes.set(i, (m = shapeOf(s.taskCalendars[i]!, t.segments, t.milestone, t.start)));
    }
    return m;
  };

  const assignments: Phased[] = s.assignments.map((c) => ({ calc: c, task: c.task, resource: c.resource, work: c.days.work, regular: c.days.regular, actualWork: c.days.actualWork, cost: c.days.cost, actualCost: c.days.actualCost }));
  for (const a of assignments) shape(a.task);

  const fixed: PhasedFixed[] = [];
  p.tasks.forEach((task, i) => {
    if (task.fixedCost <= 0) return;
    const t = s.tasks[i]!;
    if (t.inactive) return;
    const days = t.summary ? [dayOfTime(t.start)] : [...shape(i).keys()].sort((a, b) => a - b);
    if (!days.length) return;
    const cost = new Map<Day, number>();
    if (task.fixedCostAccrual === 'start') cost.set(days[0]!, task.fixedCost);
    else if (task.fixedCostAccrual === 'end') cost.set(days[days.length - 1]!, task.fixedCost);
    else for (const [d, v] of scaleMap(shape(i), task.fixedCost)) cost.set(d, v);
    if (cost.size === 0) cost.set(days[0]!, task.fixedCost);
    const pct = t.percent / 100;
    const acc = task.fixedCostAccrual === 'start' ? (pct > 0 ? task.fixedCost : 0) : task.fixedCostAccrual === 'end' ? (pct >= 1 ? task.fixedCost : 0) : task.fixedCost * pct;
    fixed.push({ task: i, cost, actualCost: frontLoad(cost, acc) });
  });

  const out: Phase = { assignments, fixed, shapes };
  byProject.set(p, out);
  return out;
}

/** How far over its units a day of work is (a day with no units and some work counts as fully over, and more). */
const loadRatio = (work: number, calendarMinutes: number, units: number): number => {
  const day = calendarMinutes > 0 ? work / calendarMinutes : work / 480;
  return units > 0 ? day / units : 1 + day;
};

/** Resources whose work on a day is more than their units allow. Overtime is outside those units. */
export function overallocationsOf(p: Project, s: Schedule): Overallocation[] {
  const ph = phase(p, s);
  const out: Overallocation[] = [];
  for (const r of p.resources) {
    if (r.type !== 'work') continue;
    const load = new Map<Day, number>();
    for (const a of ph.assignments) if (a.resource === r.id) for (const [d, v] of a.regular) load.set(d, (load.get(d) ?? 0) + v);
    if (!load.size) continue;
    const cal = s.calendars.get(r.calendar);
    const days = [...load.keys()].sort((a, b) => a - b);
    let open: { from: Day; to: Day; peak: number } | null = null;
    for (const d of days) {
      const units = unitsOn(r, d);
      const w = load.get(d)!;
      if (w > cal.workInDay(d) * units + 0.5 && w > 0) {
        const peak = loadRatio(w, cal.workInDay(d), units);
        if (open) {
          open.to = d;
          open.peak = Math.max(open.peak, peak);
        } else open = { from: d, to: d, peak };
      } else if (open) {
        out.push({ resource: r.id, from: open.from, to: open.to, peak: open.peak });
        open = null;
      }
    }
    if (open) out.push({ resource: r.id, from: open.from, to: open.to, peak: open.peak });
  }
  return out;
}

// ---------- time buckets for the usage views and the graphs

export type Step = 'day' | 'week' | 'month';
export interface Bucket {
  from: Day;
  /** Exclusive. */
  to: Day;
  label: string;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function bucketsOf(from: Day, to: Day, step: Step): Bucket[] {
  const out: Bucket[] = [];
  const dow = (d: Day) => (((d + 3) % 7) + 7) % 7; // 0 = Monday
  let d = step === 'week' ? from - dow(from) : step === 'month' ? Math.floor(Date.UTC(new Date(from * 86400000).getUTCFullYear(), new Date(from * 86400000).getUTCMonth(), 1) / 86400000) : from;
  while (d < to && out.length < 4000) {
    const dt = new Date(d * 86400000);
    let next: Day;
    let label: string;
    if (step === 'day') {
      next = d + 1;
      label = `${dt.getUTCDate()}/${dt.getUTCMonth() + 1}`;
    } else if (step === 'week') {
      next = d + 7;
      label = `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
    } else {
      next = Math.floor(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1) / 86400000);
      label = `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
    }
    out.push({ from: d, to: next, label });
    d = next;
  }
  return out;
}

export function sumInto(m: Map<Day, number>, buckets: Bucket[]): number[] {
  const out = new Array<number>(buckets.length).fill(0);
  if (!buckets.length) return out;
  for (const [d, v] of m) {
    if (d < buckets[0]!.from || d >= buckets[buckets.length - 1]!.to) continue;
    let lo = 0;
    let hi = buckets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (buckets[mid]!.from <= d) lo = mid;
      else hi = mid - 1;
    }
    out[lo]! += v;
  }
  return out;
}

export interface UsageSeries {
  /** Planned work per bucket in minutes. */
  work: number[];
  actualWork: number[];
  cost: number[];
  actualCost: number[];
}

const emptySeries = (n: number): UsageSeries => ({ work: new Array(n).fill(0), actualWork: new Array(n).fill(0), cost: new Array(n).fill(0), actualCost: new Array(n).fill(0) });
const addSeries = (a: UsageSeries, b: UsageSeries) => {
  for (const k of ['work', 'actualWork', 'cost', 'actualCost'] as const) b[k].forEach((v, i) => (a[k][i]! += v));
};
const seriesOf = (a: Phased, buckets: Bucket[]): UsageSeries => ({ work: sumInto(a.work, buckets), actualWork: sumInto(a.actualWork, buckets), cost: sumInto(a.cost, buckets), actualCost: sumInto(a.actualCost, buckets) });

export interface ResourceUsage {
  id: string;
  name: string;
  total: UsageSeries;
  /** What the resource can do in each bucket, in minutes (calendar time × units). */
  capacity: number[];
  /** Peak load per bucket as a fraction of the units (1 = exactly what it has). */
  peak: number[];
  tasks: { task: number; series: UsageSeries }[];
}

export function resourceUsage(p: Project, s: Schedule, buckets: Bucket[]): ResourceUsage[] {
  const ph = phase(p, s);
  return p.resources.map((r) => {
    const total = emptySeries(buckets.length);
    const tasks: ResourceUsage['tasks'] = [];
    const daily = new Map<Day, number>();
    for (const a of ph.assignments) {
      if (a.resource !== r.id) continue;
      const ser = seriesOf(a, buckets);
      addSeries(total, ser);
      tasks.push({ task: a.task, series: ser });
      for (const [d, v] of a.regular) daily.set(d, (daily.get(d) ?? 0) + v);
    }
    const cal = s.calendars.get(r.calendar);
    const capacity = buckets.map((b) => {
      let c = 0;
      for (let d = b.from; d < b.to; d++) c += cal.workInDay(d) * unitsOn(r, d);
      return r.type === 'work' ? c : 0;
    });
    const peak = buckets.map((b) => {
      let m = 0;
      for (let d = b.from; d < b.to; d++) {
        const w = daily.get(d) ?? 0;
        if (w > 0 && r.type === 'work') m = Math.max(m, loadRatio(w, cal.workInDay(d), unitsOn(r, d)));
      }
      return m;
    });
    return { id: r.id, name: r.name, total, capacity, peak, tasks };
  });
}

export interface TaskUsage {
  task: number;
  total: UsageSeries;
  resources: { resource: string; series: UsageSeries }[];
}

export function taskUsage(p: Project, s: Schedule, buckets: Bucket[]): TaskUsage[] {
  const ph = phase(p, s);
  const out: TaskUsage[] = p.tasks.map((_, i) => ({ task: i, total: emptySeries(buckets.length), resources: [] }));
  for (const a of ph.assignments) {
    const ser = seriesOf(a, buckets);
    out[a.task]!.resources.push({ resource: a.resource, series: ser });
    addSeries(out[a.task]!.total, ser);
  }
  for (const f of ph.fixed) {
    sumInto(f.cost, buckets).forEach((v, i) => (out[f.task]!.total.cost[i]! += v));
    sumInto(f.actualCost, buckets).forEach((v, i) => (out[f.task]!.total.actualCost[i]! += v));
  }
  // summaries add up their children
  const par = p.tasks.map((t, i) => {
    for (let j = i - 1; j >= 0; j--) if (p.tasks[j]!.outline < t.outline) return j;
    return -1;
  });
  for (let i = p.tasks.length - 1; i >= 0; i--) {
    const j = par[i]!;
    if (j >= 0) addSeries(out[j]!.total, out[i]!.total);
  }
  return out;
}

/** Cumulative series (S curves). */
export const cumulative = (xs: number[]): number[] => {
  let a = 0;
  return xs.map((x) => (a += x));
};
