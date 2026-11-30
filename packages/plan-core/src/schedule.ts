import { CalendarSet, SharedCalendar, type Cal, type WorkCalendar } from './calendar';
import { dayOfTime, isSummary, parentsOf, wbsOf, type Day, type Link, type Project, type Task, type Time } from './model';
import { derive, loadOf } from './taskcalc';
import { frontLoad, ratesOn, scaleMap, shapeOf, weightsOf } from './spread';
import { overallocationsOf, type Overallocation } from './usage';

export interface Segment {
  start: Time;
  finish: Time;
}

export interface ScheduledTask {
  id: string;
  /** 0-based position. */
  index: number;
  /** "1.2.3" */
  wbs: string;
  outline: number;
  summary: boolean;
  milestone: boolean;
  manual: boolean;
  /** Inactive (or inside an inactive summary): shown, but it counts nowhere. */
  inactive: boolean;
  start: Time;
  finish: Time;
  /** The parts of the task, more than one when it is split. */
  segments: Segment[];
  /** Working minutes of the task (elapsed minutes for an elapsed task); the span of a summary. */
  duration: number;
  percent: number;
  /** Total slack in working minutes (negative when the dates are not reachable). */
  slack: number;
  critical: boolean;
  /** A fixed-date constraint that cannot be met because of the links. */
  conflict: boolean;
  /** The task finishes after its deadline. */
  deadlineMissed: boolean;
  /** Planned work, actual work and remaining work in minutes (work resources only). */
  work: number;
  actualWork: number;
  remainingWork: number;
  cost: number;
  actualCost: number;
  remainingCost: number;
  actualStart: Time | null;
  actualFinish: Time | null;
  calendar: string;
}

/** What one resource does on one task. */
export interface AssignmentCalc {
  task: number;
  resource: string;
  units: number;
  work: number;
  actualWork: number;
  remainingWork: number;
  cost: number;
  actualCost: number;
  remainingCost: number;
  /** Minutes of the work that are overtime. */
  overtime: number;
  /** The same over the days: all the work, the part in regular hours, and the cost (minutes and money). */
  days: { work: Map<Day, number>; regular: Map<Day, number>; actualWork: Map<Day, number>; cost: Map<Day, number>; actualCost: Map<Day, number> };
}

export interface Schedule {
  tasks: ScheduledTask[];
  byId: Map<string, ScheduledTask>;
  assignments: AssignmentCalc[];
  start: Time;
  finish: Time;
  /** Working minutes (project calendar) from start to finish. */
  duration: number;
  cost: number;
  actualCost: number;
  work: number;
  actualWork: number;
  percent: number;
  overallocations: Overallocation[];
  warnings: string[];
  calendars: CalendarSet;
  /** The working time of each task (its own calendar, shared with its resources when the project asks for it). */
  taskCalendars: Cal[];
}

export type { Overallocation };

const startDay = (t: Time): Day => Math.floor(t / 1440);

/** A task finishes `dur` working minutes after `start`, stopping for each split. */
export function finishWithSplits(cal: Cal, start: Time, dur: number, splits: Task['splits']): { finish: Time; segments: Segment[] } {
  const segments: Segment[] = [];
  let t = start;
  let done = 0;
  for (const s of [...splits].sort((a, b) => a.after - b.after)) {
    if (s.after >= dur || s.after <= done) continue;
    const end = cal.addWork(t, s.after - done);
    segments.push({ start: t, finish: end });
    t = cal.nextStart(cal.addWork(end, Math.max(0, s.gap)));
    done = s.after;
  }
  const finish = cal.addWork(t, dur - done);
  segments.push({ start: t, finish });
  return { finish, segments };
}

const shift = (cal: Cal, t: Time, lag: number): Time => (lag === 0 ? t : lag > 0 ? cal.addWork(t, lag) : cal.subWork(t, -lag));
const shiftBack = (cal: Cal, t: Time, lag: number): Time => (lag === 0 ? t : lag > 0 ? cal.subWork(t, lag) : cal.addWork(t, -lag));

/** Links that are ignored (cycles, links to summary tasks, unknown predecessors) are reported in `warnings`. */
export function schedule(p: Project): Schedule {
  const calendars = new CalendarSet(p.calendars, p.calendar, p.timeZone);
  const dcal = calendars.default;
  /** The date the project is scheduled back from, or null when it goes forward from its start. */
  const goal = p.fromFinish && p.finish !== undefined ? p.finish : null;
  const anchor = goal ?? p.start;
  if (!dcal.hasWork(startDay(anchor) - (goal === null ? 0 : 400))) throw new Error('El calendario del proyecto no tiene tiempo laborable: revisa los días de la semana y las excepciones.');
  const tasks = p.tasks;
  const n = tasks.length;
  const warnings: string[] = [];
  const idx = new Map<string, number>();
  tasks.forEach((t, i) => idx.set(t.id, i));
  const summary = tasks.map((_, i) => isSummary(tasks, i));
  const parent = parentsOf(tasks);
  const wbs = wbsOf(tasks);
  // inactive, by itself or by being inside an inactive summary
  const off = new Array<boolean>(n).fill(false);
  tasks.forEach((t, i) => (off[i] = !!t.inactive || (parent[i]! >= 0 && off[parent[i]!]!)));

  // calendar of each task (an elapsed task counts every minute) and what its type makes of duration and work
  const cal: Cal[] = tasks.map((t) => (t.elapsed ? calendars.elapsed : calendars.get(t.calendar)));
  if (p.resourceCalendars) {
    // the task also waits for its people: both calendars must be working
    tasks.forEach((t, i) => {
      if (t.elapsed || summary[i]) return;
      const res = [...new Set(t.assignments.map((a) => a.resource))].map((id) => p.resources.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r && r.type === 'work');
      const own = calendars.get(t.calendar);
      const people = res.map((r) => calendars.get(r.calendar)).filter((c) => c.def.id !== own.def.id);
      if (!res.length || !people.length) return;
      const shared = new SharedCalendar(own, res.map((r) => calendars.get(r.calendar)), calendars);
      let any = false;
      const from = startDay(anchor) - (goal === null ? 0 : 400);
      for (let d = from; d < from + 800 && !any; d++) any = shared.periodsOf(d).length > 0;
      if (any) cal[i] = shared;
      else warnings.push(`"${t.name}": el calendario de la tarea y los de sus recursos no coinciden nunca; se usa solo el de la tarea.`);
    });
  }
  const dv = tasks.map((t) => derive(t, p.resources));
  const dur = tasks.map((_t, i) => (summary[i] ? 0 : dv[i]!.duration));

  interface L extends Link {
    from: number;
    to: number;
  }
  const written: L[] = [];
  tasks.forEach((t, j) => {
    for (const l of t.links) {
      const i = idx.get(l.task);
      if (i === undefined) {
        warnings.push(`"${t.name}": la predecesora ya no existe.`);
        continue;
      }
      if (i === j) {
        warnings.push(`"${t.name}": una tarea no puede ser predecesora de sí misma.`);
        continue;
      }
      if (summary[i] || summary[j]) {
        warnings.push(`"${t.name}": los vínculos con tareas de resumen no se admiten y se ignoran.`);
        continue;
      }
      written.push({ ...l, from: i, to: j });
    }
  });
  // An inactive task holds nothing back: whoever follows it follows what it follows, with the lag of that link, from the
  // finish or the start it hung from (as Project does)
  const into: L[][] = tasks.map(() => []);
  for (const l of written) into[l.to]!.push(l);
  const bridge = (l: L, seen: Set<number>): L[] => {
    if (!off[l.from]) return [l];
    if (seen.has(l.from)) return [];
    seen.add(l.from);
    return into[l.from]!.flatMap((m) => bridge({ ...m, type: m.type === 'FS' || m.type === 'FF' ? 'FS' : 'SS', to: l.to }, seen));
  };
  const links = written.flatMap((l) => bridge(l, new Set()));

  // order the leaf tasks so that predecessors come first; links that close a cycle are dropped
  const succ: L[][] = tasks.map(() => []);
  for (const l of links) succ[l.from]!.push(l);
  const state = new Array<number>(n).fill(0); // 0 new, 1 visiting, 2 done
  const order: number[] = [];
  const dropped = new Set<L>();
  const visit = (i: number) => {
    state[i] = 1;
    for (const l of succ[i]!) {
      if (dropped.has(l)) continue;
      if (state[l.to] === 1) {
        dropped.add(l);
        warnings.push(`Referencia circular: "${tasks[l.to]!.name}" depende de sí misma a través de "${tasks[i]!.name}"; se ignora ese vínculo.`);
      } else if (state[l.to] === 0) visit(l.to);
    }
    state[i] = 2;
    order.push(i);
  };
  for (let i = 0; i < n; i++) if (!summary[i] && state[i] === 0) visit(i);
  order.reverse();
  const live = links.filter((l) => !dropped.has(l));
  const liveSucc: L[][] = tasks.map(() => []);
  const livePred: L[][] = tasks.map(() => []);
  for (const l of live) {
    // an inactive successor takes its dates from the link, but asks nothing of its predecessor
    if (!off[l.to] || off[l.from]) liveSucc[l.from]!.push(l);
    livePred[l.to]!.push(l);
  }

  // ---------- forward pass
  const S = new Array<Time>(n).fill(0);
  const F = new Array<Time>(n).fill(0);
  const segs: Segment[][] = tasks.map(() => []);
  const conflict = new Array<boolean>(n).fill(false);
  /** Minutes of lag; a percent lag is a share of the predecessor's duration. */
  const lagOf = (l: L): number => (l.percent ? Math.round((dur[l.from]! * l.lag) / 100) : l.lag);
  const lagCal = (l: Link, c: Cal): Cal => (l.elapsed ? calendars.elapsed : c);

  /** The latest finish the successors allow a task, going back from `end`. */
  const latestFinish = (i: number, end: Time, LS: Time[], LF: Time[]): Time => {
    const c = cal[i]!;
    const d = dur[i]!;
    let lf = Infinity;
    let ls = Infinity;
    for (const l of liveSucc[i]!) {
      const j = l.to;
      const lc = lagCal(l, cal[j]!);
      switch (l.type) {
        case 'FS': lf = Math.min(lf, shiftBack(lc, LS[j]!, lagOf(l))); break;
        case 'FF': lf = Math.min(lf, shiftBack(lc, LF[j]!, lagOf(l))); break;
        case 'SS': ls = Math.min(ls, shiftBack(lc, LS[j]!, lagOf(l))); break;
        default: ls = Math.min(ls, shiftBack(lc, LF[j]!, lagOf(l)));
      }
    }
    let finish = lf === Infinity ? end : lf;
    if (ls !== Infinity) {
      // the latest start that is a working minute, then the finish it implies
      const s2 = c.isWorking(ls) ? ls : d > 0 ? c.subWork(c.prevEnd(ls), 1) : ls;
      finish = Math.min(finish, d > 0 ? c.addWork(s2, d) : s2);
    }
    return Math.min(finish, end);
  };

  // scheduled from the finish: the project starts as late as the tasks allow
  let begin = p.start;
  if (goal !== null) {
    const LF = new Array<Time>(n).fill(goal);
    const LS = new Array<Time>(n).fill(goal);
    let first = Infinity;
    for (const i of [...order].reverse()) {
      if (off[i]) continue;
      const t = tasks[i]!;
      const c = cal[i]!;
      const d = dur[i]! + (dur[i]! > 0 ? t.splits.reduce((a, x) => a + (x.after < dur[i]! ? Math.max(0, x.gap) : 0), 0) : 0);
      const back = (f: Time) => (d > 0 ? c.subWork(c.prevEnd(f), d) : f);
      let lf = latestFinish(i, goal, LS, LF);
      const { type, date } = t.constraint;
      if (date !== null && type === 'fnlt') lf = Math.min(lf, date);
      if (date !== null && type === 'mfo') lf = date;
      let ls = back(lf);
      if (date !== null && type === 'snlt') ls = Math.min(ls, date);
      if (date !== null && type === 'mso') ls = date;
      if (t.manual && t.manualStart !== null) ls = t.manualStart;
      else if (t.manual && t.manualFinish !== null) ls = back(t.manualFinish);
      LF[i] = lf;
      LS[i] = ls;
      first = Math.min(first, ls);
    }
    begin = Number.isFinite(first) ? first : goal;
  }
  const origin = dcal.nextStart(begin);

  for (const i of order) {
    const t = tasks[i]!;
    const c = cal[i]!;
    const d = dur[i]!;
    const place = (start: Time) => {
      const r = finishWithSplits(c, start, d, t.splits);
      S[i] = start;
      F[i] = r.finish;
      segs[i] = r.segments;
    };

    // dates that follow from the links and the project start
    let es = begin;
    for (const l of livePred[i]!) {
      const a = l.from;
      const lc = lagCal(l, c);
      let cand: Time;
      switch (l.type) {
        case 'FS': cand = shift(lc, F[a]!, lagOf(l)); break;
        case 'SS': cand = shift(lc, S[a]!, lagOf(l)); break;
        case 'FF': {
          const fin = shift(lc, F[a]!, lagOf(l));
          cand = d > 0 ? c.subWork(fin, d) : fin;
          break;
        }
        default: {
          const fin = shift(lc, S[a]!, lagOf(l));
          cand = d > 0 ? c.subWork(fin, d) : fin;
        }
      }
      es = Math.max(es, cand);
    }
    const ct = t.constraint;
    const cdate = ct.date;
    if (cdate !== null && (ct.type === 'snet' || ct.type === 'fnet')) es = Math.max(es, ct.type === 'snet' ? cdate : d > 0 ? c.subWork(cdate, d) : cdate);
    const align = (x: Time) => (d > 0 ? c.nextStart(x) : x);
    // what leveling added: the task waits that many working minutes after its links allow it to start
    if (t.levelDelay && t.levelDelay > 0 && !t.manual) es = c.addWork(align(es), t.levelDelay);

    if (t.manual && (t.manualStart !== null || t.manualFinish !== null)) {
      // the user's dates; whatever is missing follows from the duration
      if (t.manualStart !== null && t.manualFinish !== null) {
        S[i] = t.manualStart;
        F[i] = Math.max(t.manualStart, t.manualFinish);
        segs[i] = [{ start: S[i]!, finish: F[i]! }];
        dur[i] = t.elapsed ? F[i]! - S[i]! : c.workBetween(S[i]!, F[i]!);
      } else if (t.manualStart !== null) place(d > 0 ? c.nextStart(t.manualStart) : t.manualStart);
      else {
        const f = t.manualFinish!;
        place(d > 0 ? c.subWork(f, d) : f);
      }
      continue;
    }

    if (cdate !== null && ct.type === 'mso') {
      const fixed = align(cdate);
      if (fixed < align(es) && livePred[i]!.length) conflict[i] = true;
      place(fixed);
    } else if (cdate !== null && ct.type === 'mfo') {
      const start = d > 0 ? c.subWork(cdate, d) : cdate;
      if (start < align(es) && livePred[i]!.length) conflict[i] = true;
      place(start);
    } else {
      place(align(es));
      if (cdate !== null && ct.type === 'snlt' && S[i]! > cdate) conflict[i] = true;
      if (cdate !== null && ct.type === 'fnlt' && F[i]! > cdate) conflict[i] = true;
    }
  }

  const finishOfAll = () => order.reduce((a, i) => (off[i] ? a : Math.max(a, F[i]!)), origin);
  let projectFinish = goal ?? finishOfAll();
  const early = [...F];
  /** Placed as late as it can be: asked for, or (from the finish) any task that is not fixed or "as soon as possible". */
  const late = tasks.map((t, i) => {
    if (off[i] || (t.manual && (t.manualStart !== null || t.manualFinish !== null))) return false;
    const type = t.constraint.type;
    return goal === null ? type === 'alap' : type !== 'asap' && type !== 'mso' && type !== 'mfo';
  });

  // ---------- "as late as possible": pushed back toward the successors (or the end of the project), never earlier
  for (const i of [...order].reverse()) {
    if (!late[i]) continue;
    const t = tasks[i]!;
    const c = cal[i]!;
    const d = dur[i]!;
    let lf = projectFinish;
    for (const l of liveSucc[i]!) {
      const j = l.to;
      const lc = lagCal(l, cal[j]!);
      switch (l.type) {
        case 'FS': lf = Math.min(lf, shiftBack(lc, S[j]!, lagOf(l))); break;
        case 'FF': lf = Math.min(lf, shiftBack(lc, F[j]!, lagOf(l))); break;
        case 'SS': {
          const ls = shiftBack(lc, S[j]!, lagOf(l));
          lf = Math.min(lf, d > 0 ? c.addWork(ls, d) : ls);
          break;
        }
        default: {
          const ls = shiftBack(lc, F[j]!, lagOf(l));
          lf = Math.min(lf, d > 0 ? c.addWork(ls, d) : ls);
        }
      }
    }
    if (goal !== null && t.constraint.date !== null) {
      if (t.constraint.type === 'fnlt') lf = Math.min(lf, t.constraint.date);
      if (t.constraint.type === 'snlt') lf = Math.min(lf, d > 0 ? c.addWork(t.constraint.date, d) : t.constraint.date);
    }
    if (lf <= F[i]!) continue;
    let start = d > 0 ? c.subWork(c.prevEnd(lf), d) : lf;
    for (let k = 0; k < 4 && d > 0; k++) {
      const r = finishWithSplits(c, start, d, t.splits);
      if (r.finish <= lf) break;
      start = c.subWork(start, c.workBetween(lf, r.finish));
    }
    if (start <= S[i]!) continue;
    const r = finishWithSplits(c, d > 0 ? c.nextStart(start) : start, d, t.splits);
    S[i] = r.segments[0]!.start;
    F[i] = r.finish;
    segs[i] = r.segments;
  }
  if (goal === null) projectFinish = finishOfAll();

  // ---------- backward pass
  const LF = new Array<Time>(n).fill(projectFinish);
  const LS = new Array<Time>(n).fill(projectFinish);
  for (const i of [...order].reverse()) {
    const t = tasks[i]!;
    const c = cal[i]!;
    const d = dur[i]!;
    // an inactive task has no room to move in; nor has one fixed by a date beyond the finish of the project
    if (off[i] || (goal !== null && (t.constraint.type === 'mso' || t.constraint.type === 'mfo') && t.constraint.date !== null)) {
      LF[i] = F[i]!;
      LS[i] = S[i]!;
      continue;
    }
    const finish = latestFinish(i, projectFinish, LS, LF);
    LF[i] = d > 0 ? c.prevEnd(finish) : finish;
    LS[i] = d > 0 ? c.subWork(LF[i]!, d) : LF[i]!;
  }

  // ---------- work and cost
  const assignments: AssignmentCalc[] = [];
  const taskWork = new Array<number>(n).fill(0);
  const taskActualWork = new Array<number>(n).fill(0);
  const taskCost = new Array<number>(n).fill(0);
  const taskActualCost = new Array<number>(n).fill(0);
  const resources = new Map(p.resources.map((r) => [r.id, r]));
  tasks.forEach((t, i) => {
    if (summary[i]) {
      taskCost[i] = t.fixedCost;
      return;
    }
    const pct = Math.max(0, Math.min(100, t.percent)) / 100;
    const { units, work: planned, overtime } = dv[i]!;
    const asked = t.assignments.reduce((a, x) => a + (resources.get(x.resource)?.type === 'work' ? Math.max(0, x.overtime ?? 0) : 0), 0);
    const milestone = dur[i] === 0;
    const firstDay = dayOfTime(S[i]!);
    let shape: Map<Day, number> | null = null;
    const ownShape = () => {
      shape ??= shapeOf(cal[i]!, segs[i]!, milestone, S[i]!);
      return shape;
    };
    const orStart = (m: Map<Day, number>) => ([...m.values()].some((v) => v > 0) ? m : new Map([[firstDay, 1]]));
    let cost = t.fixedCost;
    let actualCost = 0;
    let actualWork = 0;
    for (const a of t.assignments) {
      const r = resources.get(a.resource);
      if (!r) continue;
      const table = a.rateTable ?? 0;
      // a cost resource has no rates: the amount of the assignment is its cost
      const money = r.type === 'cost';
      const perUse = money ? 0 : ratesOn(r, table, firstDay).costPerUse;
      const days: AssignmentCalc['days'] = { work: new Map(), regular: new Map(), actualWork: new Map(), cost: new Map(), actualCost: new Map() };
      let work = 0;
      let extra = 0;
      let c = 0;
      let ac: number;
      let aw = 0;
      if (r.type === 'work') {
        extra = asked > 0 ? (Math.max(0, a.overtime ?? 0) * overtime) / asked : 0;
        const regular = units > 0 ? (Math.max(0, planned - overtime) * loadOf(a)) / units : 0;
        work = regular + extra;
        let weights = milestone ? new Map<Day, number>() : weightsOf(cal[i]!, calendars.get(r.calendar), segs[i]!, a);
        // a resource that never works while the task does still has its work shown over the task
        if (!weights.size) weights = orStart(milestone ? new Map() : weightsOf(cal[i]!, cal[i]!, segs[i]!, a));
        days.regular = scaleMap(weights, regular);
        const over = scaleMap(weights, extra);
        for (const d of weights.keys()) {
          const reg = days.regular.get(d) ?? 0;
          const ot = over.get(d) ?? 0;
          const rates = ratesOn(r, table, d);
          if (reg + ot > 0) days.work.set(d, reg + ot);
          const here = (reg / 60) * rates.rate + (ot / 60) * rates.overtimeRate;
          days.cost.set(d, here);
          c += here;
        }
        aw = a.actualWork ?? work * pct;
        days.actualWork = frontLoad(days.work, aw);
        // what the work already done cost, at the rates of the days it was done
        let spent = 0;
        for (const [d, v] of days.actualWork) spent += (days.cost.get(d) ?? 0) * (v / days.work.get(d)!);
        ac = a.actualCost ?? spent + (aw > 0 ? perUse : 0);
      } else {
        const weights = orStart(ownShape());
        for (const [d, units_] of scaleMap(weights, a.units)) {
          const here = units_ * (money ? 1 : ratesOn(r, table, d).rate);
          days.cost.set(d, here);
          c += here;
        }
        ac = a.actualCost ?? (c + perUse) * pct;
      }
      c += perUse;
      if (perUse) {
        const first = days.cost.size ? Math.min(...days.cost.keys()) : firstDay;
        days.cost.set(first, (days.cost.get(first) ?? 0) + perUse);
      }
      days.actualCost = frontLoad(days.cost, ac);
      // an inactive task keeps its own figures, but its people are free
      if (!off[i]) assignments.push({ task: i, resource: r.id, units: a.units, work, actualWork: aw, remainingWork: Math.max(0, work - aw), cost: c, actualCost: ac, remainingCost: Math.max(0, c - ac), overtime: extra, days });
      cost += c;
      actualCost += ac;
      actualWork += aw;
    }
    const accrued = t.fixedCostAccrual === 'start' ? (pct > 0 ? t.fixedCost : 0) : t.fixedCostAccrual === 'end' ? (pct >= 1 ? t.fixedCost : 0) : t.fixedCost * pct;
    taskWork[i] = planned;
    taskActualWork[i] = t.actualWork ?? actualWork;
    taskCost[i] = cost;
    taskActualCost[i] = t.actualCost ?? actualCost + accrued;
  });

  const out: ScheduledTask[] = tasks.map((t, i) => {
    const leaf = !summary[i];
    const c = cal[i]!;
    const d = dur[i]!;
    // a milestone has a single date
    const start = leaf ? S[i]! : 0;
    const finish = leaf ? F[i]! : 0;
    // from the finish, a task placed late has the room it would gain by starting as soon as it could
    const from = goal !== null && late[i] ? early[i]! : F[i]!;
    const sl = leaf && !off[i] ? (LF[i]! >= from ? c.workBetween(from, LF[i]!) : -c.workBetween(LF[i]!, from)) : 0;
    const percent = Math.max(0, Math.min(100, t.percent));
    return {
      id: t.id,
      index: i,
      wbs: wbs[i]!,
      outline: t.outline,
      summary: summary[i]!,
      milestone: leaf && d === 0,
      manual: t.manual,
      inactive: off[i]!,
      start,
      finish,
      segments: leaf ? segs[i]! : [],
      duration: d,
      percent,
      slack: sl,
      critical: leaf && !off[i] && sl <= 0 && percent < 100,
      conflict: !off[i] && conflict[i]!,
      deadlineMissed: leaf && !off[i] && t.deadline !== null && F[i]! > t.deadline,
      work: taskWork[i]!,
      actualWork: taskActualWork[i]!,
      remainingWork: Math.max(0, taskWork[i]! - taskActualWork[i]!),
      cost: taskCost[i]!,
      actualCost: taskActualCost[i]!,
      remainingCost: Math.max(0, taskCost[i]! - taskActualCost[i]!),
      actualStart: leaf ? (t.actualStart ?? (percent > 0 ? S[i]! : null)) : null,
      actualFinish: leaf ? (t.actualFinish ?? (percent >= 100 ? F[i]! : null)) : null,
      calendar: t.calendar ?? p.calendar,
    };
  });

  // summaries from their children (bottom-up)
  for (let i = n - 1; i >= 0; i--) {
    if (!summary[i]) continue;
    let end = i + 1;
    while (end < n && tasks[end]!.outline > tasks[i]!.outline) end++;
    const all: number[] = [];
    for (let j = i + 1; j < end; j++) if (parent[j] === i) all.push(j);
    // inactive children count nowhere; a summary with nothing else still shows where they are
    const on = all.filter((k) => !out[k]!.inactive);
    const kids = on.length ? on : all;
    const s = out[i]!;
    s.inactive = off[i]! || !on.length;
    s.start = Math.min(...kids.map((k) => out[k]!.start));
    s.finish = Math.max(...kids.map((k) => out[k]!.finish));
    s.duration = dcal.workBetween(s.start, s.finish);
    const weight = kids.reduce((a, k) => a + Math.max(1, out[k]!.duration), 0);
    s.percent = Math.round(kids.reduce((a, k) => a + Math.max(1, out[k]!.duration) * out[k]!.percent, 0) / (weight || 1));
    s.cost = tasks[i]!.fixedCost + on.reduce((a, k) => a + out[k]!.cost, 0);
    s.actualCost = on.reduce((a, k) => a + out[k]!.actualCost, 0);
    s.remainingCost = Math.max(0, s.cost - s.actualCost);
    s.work = on.reduce((a, k) => a + out[k]!.work, 0);
    s.actualWork = on.reduce((a, k) => a + out[k]!.actualWork, 0);
    s.remainingWork = Math.max(0, s.work - s.actualWork);
    s.critical = on.some((k) => out[k]!.critical);
    s.slack = Math.min(...kids.map((k) => out[k]!.slack));
    s.conflict = on.some((k) => out[k]!.conflict);
    s.deadlineMissed = on.some((k) => out[k]!.deadlineMissed);
    s.manual = false;
    const starts = kids.map((k) => out[k]!.actualStart).filter((x): x is Time => x !== null);
    s.actualStart = starts.length ? Math.min(...starts) : null;
    s.actualFinish = kids.every((k) => out[k]!.actualFinish !== null) ? Math.max(...kids.map((k) => out[k]!.actualFinish!)) : null;
  }

  const leaves = out.filter((t) => !t.summary && !t.inactive);
  const first = leaves.length ? Math.min(...leaves.map((t) => t.start)) : origin;
  const last = leaves.length ? Math.max(...leaves.map((t) => t.finish)) : (goal ?? origin);
  const totalDur = leaves.reduce((a, t) => a + Math.max(1, t.duration), 0);
  const percent = leaves.length ? Math.round(leaves.reduce((a, t) => a + Math.max(1, t.duration) * t.percent, 0) / totalDur) : 0;
  const summaryFixed = tasks.reduce((a, t, i) => a + (summary[i] && !off[i] ? t.fixedCost : 0), 0);
  const total = (of: (t: ScheduledTask) => number) => leaves.reduce((a, t) => a + of(t), 0);

  const result: Schedule = {
    tasks: out,
    byId: new Map(out.map((t) => [t.id, t])),
    assignments,
    start: first,
    finish: last,
    duration: leaves.length ? dcal.workBetween(first, last) : 0,
    cost: total((t) => t.cost) + summaryFixed,
    actualCost: total((t) => t.actualCost),
    work: total((t) => t.work),
    actualWork: total((t) => t.actualWork),
    percent,
    overallocations: [],
    warnings,
    calendars,
    taskCalendars: cal,
  };
  result.overallocations = overallocationsOf(p, result);
  return result;
}

export function durationLabel(minutes: number, minutesPerDay = 480): string {
  const d = minutes / minutesPerDay;
  if (minutes === 0) return '0 días';
  if (minutes < minutesPerDay && minutes % 60 === 0) return `${minutes / 60} h`;
  if (minutes < minutesPerDay) return `${minutes} min`;
  const r = Math.round(d * 100) / 100;
  return `${r} ${r === 1 ? 'día' : 'días'}`;
}

export type { Task };
export type { WorkCalendar };
