/** Why a task starts when it does: what allows each date, which of those decides it, and what is wrong with the task. */
import type { Cal } from './calendar';
import { dayOfTime, subtreeEnd, type ConstraintType, type Link, type Project, type Time } from './model';
import type { Schedule } from './schedule';

export type FactorKind = 'projectStart' | 'link' | 'constraint' | 'leveling' | 'manual' | 'alap' | 'summary' | 'projectFinish';

export interface Factor {
  kind: FactorKind;
  /** The earliest start this allows (for a manual or fixed date, the one it sets). */
  allows: Time;
  /** It is what decides the start. */
  driving: boolean;
  /** The predecessor of a link, or the sub-task a summary takes its start from (row index). */
  task?: number;
  link?: Link;
  /** The predecessor of the link is inactive: the task follows what that one followed. */
  bridged?: boolean;
  constraint?: ConstraintType;
  date?: Time;
  /** Working minutes added by leveling. */
  minutes?: number;
}

export type ProblemKind = 'conflict' | 'deadline' | 'negativeSlack' | 'overallocated' | 'ignoredLink' | 'manualAgainstLinks';

export interface Problem {
  kind: ProblemKind;
  task?: number;
  resource?: string;
  /** The deadline missed, or the earliest start the links ask for. */
  date?: Time;
  /** Negative slack in working minutes. */
  minutes?: number;
}

export interface Inspection {
  start: Time;
  finish: Time;
  factors: Factor[];
  problems: Problem[];
  /** The task is inactive: it counts nowhere and holds nothing back. */
  inactive: boolean;
  /** The calendar that says when the task is worked. */
  calendar: { name: string; own: boolean; elapsed: boolean; withResources: boolean };
}

export function inspectTask(p: Project, s: Schedule, i: number): Inspection | null {
  const task = p.tasks[i];
  const st = s.tasks[i];
  if (!task || !st) return null;
  const cal: Cal = s.taskCalendars[i]!;
  const calendar = {
    name: s.calendars.get(task.calendar).def.name,
    own: !!task.calendar && task.calendar !== p.calendar,
    elapsed: task.elapsed && !st.summary,
    withResources: !!p.resourceCalendars && !task.elapsed && !st.summary && cal !== s.calendars.get(task.calendar),
  };
  const base = { start: st.start, finish: st.finish, calendar, inactive: st.inactive };
  const problems: Problem[] = [];
  /** From where the project goes forward: its start, or the one it comes out with when scheduled from the finish. */
  const begin = p.fromFinish ? s.start : p.start;
  if (st.deadlineMissed && !st.summary) problems.push({ kind: 'deadline', date: task.deadline! });

  if (st.summary) {
    // the start of a summary is the one of its first sub-task
    let first = -1;
    for (let k = i + 1; k < subtreeEnd(p.tasks, i); k++) if (!s.tasks[k]!.summary && (first < 0 || s.tasks[k]!.start < s.tasks[first]!.start)) first = k;
    if (task.links.length) problems.push({ kind: 'ignoredLink' });
    return { ...base, factors: first < 0 ? [] : [{ kind: 'summary', allows: s.tasks[first]!.start, driving: true, task: first }], problems };
  }

  const d = st.duration;
  const align = (x: Time) => (d > 0 ? cal.nextStart(x) : x);
  const factors: Factor[] = [{ kind: 'projectStart', allows: align(begin), driving: false }];
  let earliest = begin;
  const shift = (c: Cal, t: Time, lag: number) => (lag === 0 ? t : lag > 0 ? c.addWork(t, lag) : c.subWork(t, -lag));
  for (const l of task.links) {
    const a = p.tasks.findIndex((x) => x.id === l.task);
    const pred = s.tasks[a];
    if (!pred || a === i) continue;
    if (pred.summary) {
      problems.push({ kind: 'ignoredLink', task: a });
      continue;
    }
    // the same dates the scheduler takes from a link; one from an inactive task passes on what that one followed
    const startsBy = (link: Link, seen: Set<string>): Time | null => {
      const from_ = p.tasks.findIndex((x) => x.id === link.task);
      const before = s.tasks[from_];
      if (!before || before.summary) return null;
      if (before.inactive) {
        if (seen.has(link.task)) return null;
        seen.add(link.task);
        const found = p.tasks[from_]!.links.map((m) => startsBy({ ...m, type: m.type === 'FS' || m.type === 'FF' ? 'FS' : 'SS' }, seen)).filter((x): x is Time => x !== null);
        return found.length ? Math.max(...found) : null;
      }
      const lag = link.percent ? Math.round((before.duration * link.lag) / 100) : link.lag;
      const lc = link.elapsed ? s.calendars.elapsed : cal;
      const from = shift(lc, link.type === 'FS' || link.type === 'FF' ? before.finish : before.start, lag);
      return link.type === 'FS' || link.type === 'SS' ? from : d > 0 ? cal.subWork(from, d) : from;
    };
    const start = startsBy(l, new Set()) ?? begin;
    earliest = Math.max(earliest, start);
    factors.push({ kind: 'link', allows: align(Math.max(start, begin)), driving: false, task: a, link: l, ...(pred.inactive ? { bridged: true } : {}) });
  }
  const c = task.constraint;
  if (c.date !== null && c.type !== 'asap' && c.type !== 'alap') {
    const fromFinish = c.type === 'fnet' || c.type === 'fnlt' || c.type === 'mfo';
    const date = fromFinish && d > 0 ? cal.subWork(c.date, d) : c.date;
    if (c.type === 'snet' || c.type === 'fnet') earliest = Math.max(earliest, date);
    factors.push({ kind: 'constraint', allows: align(date), driving: false, constraint: c.type, date: c.date });
  }
  const manual = task.manual && (task.manualStart !== null || task.manualFinish !== null);
  const level = !manual && task.levelDelay ? task.levelDelay : 0;
  if (level) factors.push({ kind: 'leveling', allows: cal.addWork(align(earliest), level), driving: false, minutes: level });

  const forced = factors.find((f) => f.kind === 'constraint' && (f.constraint === 'mso' || f.constraint === 'mfo'));
  if (manual) {
    factors.push({ kind: 'manual', allows: st.start, driving: true });
    // the links and the project would have it start later than the date typed
    if (factors.some((f) => f.kind === 'link') && align(earliest) > st.start) problems.push({ kind: 'manualAgainstLinks', date: align(earliest) });
  } else if (forced) forced.driving = true;
  else if (p.fromFinish && p.finish !== undefined && c.type !== 'asap' && !st.inactive) factors.push({ kind: 'projectFinish', allows: st.start, driving: true, date: p.finish });
  else if (c.type === 'alap' && st.start > align(earliest)) factors.push({ kind: 'alap', allows: st.start, driving: true });
  else {
    const waits = factors.find((f) => f.kind === 'leveling');
    if (waits) waits.driving = true;
    else {
      const own = factors.filter((f) => f.kind !== 'projectStart' && f.allows === st.start);
      // the start of the project only counts when nothing else explains the date
      for (const f of own.length ? own : factors.filter((x) => x.kind === 'projectStart')) f.driving = true;
    }
  }

  // an inactive task has nothing wrong that matters
  if (st.inactive) return { ...base, factors, problems: [] };
  if (st.conflict) problems.push({ kind: 'conflict', date: align(earliest) });
  if (st.slack < 0) problems.push({ kind: 'negativeSlack', minutes: -st.slack });
  const first = dayOfTime(st.start);
  const last = dayOfTime(Math.max(st.start, st.finish - 1));
  for (const o of s.overallocations) {
    if (o.to >= first && o.from <= last && task.assignments.some((a) => a.resource === o.resource) && !problems.some((x) => x.kind === 'overallocated' && x.resource === o.resource)) problems.push({ kind: 'overallocated', resource: o.resource });
  }
  return { ...base, factors, problems };
}
