// Inactive and recurring tasks, scheduling from the finish, updating progress, rates, overtime, contours and
// availability. The expected dates, lengths and costs are the ones Microsoft Project (16.0.17528) gave for the same plans.
import { describe, expect, it } from 'vitest';
import {
  addTask, assignResource, setAssignments, dayOf, derive, editRecurring, exportMspdi, importMspdi, insertRecurring, levelResources, newProject, newResource, occurrences, parseProject, ratesOn, schedule, serializeProject, setActive, setContour, setDuration,
  setOvertime, setPredecessors, setWork, timeOf, timeOfIso, unitsOn, updateProgress, updateTask, formatTime, type Contour, type Project, type Recurrence, type Resource, type Task,
} from './index';

const at = (m: number, d: number, h: number, min = 0) => timeOf(dayOf(2026, m, d), h * 60 + min);
const when = (t: number) => formatTime(t);
const DAY = 480;

/** The calendar of the Project used to take the figures: 9–13 and 15–19. */
function plan(...tasks: [string, number, string?][]): Project {
  let p = newProject('P', at(3, 2, 9));
  const week = p.calendars[0]!.week.map((w) => (w?.length ? [{ from: 540, to: 780 }, { from: 900, to: 1140 }] : []));
  p = { ...p, calendars: [{ ...p.calendars[0]!, week }] };
  for (const [name, days] of tasks) p = addTask(p, null, { name, duration: days * DAY }).project;
  tasks.forEach(([, , preds], i) => {
    if (preds) p = setPredecessors(p, i, preds).project;
  });
  return p;
}
const withResource = (p: Project, r: Partial<Resource> & { name: string }): Project => ({ ...p, resources: [...p.resources, { ...newResource(r.name), id: r.name, ...r }] });
const id = (p: Project, name: string) => p.tasks.find((t) => t.name === name)!.id;
const row = (p: Project, name: string) => schedule(p).tasks[p.tasks.findIndex((t) => t.name === name)]!;
const task = (p: Project, name: string): Task => p.tasks.find((t) => t.name === name)!;
const off = (p: Project, ...names: string[]) => setActive(p, names.map((n) => id(p, n)), false).project;

describe('inactive tasks', () => {
  const chain = () => {
    let p = withResource(plan(['A', 2], ['B', 3, '1'], ['C', 1, '2'], ['D suelta', 1]), { name: 'Ana', rate: 10 });
    for (const n of ['A', 'B', 'D suelta']) p = assignResource(p, id(p, n), 'Ana');
    return p;
  };

  it('keeps its own dates and cost, and counts in no total', () => {
    const p = off(chain(), 'B');
    const s = schedule(p);
    const b = row(p, 'B');
    expect([b.inactive, when(b.start), when(b.finish)]).toEqual([true, '04/03/2026 09:00', '06/03/2026 19:00']);
    expect([b.cost, b.work, b.critical, b.slack]).toEqual([240, 1440, false, 0]);
    expect([when(row(p, 'C').start), when(s.finish), s.work, s.cost]).toEqual(['04/03/2026 09:00', '04/03/2026 19:00', 1440, 240]);
    expect(s.assignments.some((a) => a.task === 1)).toBe(false);
  });

  it('lets the successors follow its predecessor, with the lag of that link only', () => {
    // [C after B, B after A] => start of C
    const cases: [string, string, string][] = [
      ['2FC+2d', '1FC+1d', '05/03/2026'],
      ['2FC', '1FC+1d', '05/03/2026'],
      ['2FC+2d', '1FC', '04/03/2026'],
      ['2CC', '1FC', '04/03/2026'],
      ['2FC', '1CC+1d', '03/03/2026'],
      ['2FC+2d', '1FF+1d', '05/03/2026'],
      ['2CC+1d', '1CC+2d', '04/03/2026'],
    ];
    for (const [c, b, expected] of cases) {
      const p = off(plan(['A', 2], ['B', 3, b], ['C', 1, c]), 'B');
      expect(formatTime(row(p, 'C').start, false), `${c} | ${b}`).toBe(expected);
    }
  });

  it('crosses several inactive tasks and drops the links of one without predecessors', () => {
    const p = off(plan(['A', 2], ['B1', 3, '1'], ['B2', 3, '2'], ['C', 1, '3']), 'B1', 'B2');
    expect(when(row(p, 'C').start)).toBe('04/03/2026 09:00');
    expect(row(p, 'A').slack).toBe(0);
    const q = off(plan(['Larga', 10], ['E', 1, '1FC+2d']), 'Larga');
    expect(when(row(q, 'E').start)).toBe('02/03/2026 09:00');
  });

  it('leaves inactive sub-tasks out of their summary, and refuses to inactivate work under way', () => {
    let p = plan(['Resumen', 1], ['Corta', 2], ['Larga', 10]);
    p = updateTask(updateTask(p, id(p, 'Corta'), { outline: 2, percent: 100 }), id(p, 'Larga'), { outline: 2, fixedCost: 100 });
    p = off(p, 'Larga');
    const s = row(p, 'Resumen');
    expect([s.duration, s.cost, s.percent, when(s.finish), s.inactive]).toEqual([2 * DAY, 0, 100, '03/03/2026 19:00', false]);
    expect(setActive(p, [id(p, 'Corta')], false).refused).toBe(1);
    expect(setActive(p, [id(p, 'Resumen')], false).refused).toBe(1);
  });

  it('goes with its sub-tasks, and activating one brings back its summary', () => {
    let p = plan(['Resumen', 1], ['Una', 1], ['Dos', 1]);
    p = updateTask(updateTask(p, id(p, 'Una'), { outline: 2 }), id(p, 'Dos'), { outline: 2 });
    p = off(p, 'Resumen');
    expect(p.tasks.map((t) => !!t.inactive)).toEqual([true, true, true]);
    expect(schedule(p).work).toBe(0);
    p = setActive(p, [id(p, 'Dos')], true).project;
    expect(p.tasks.map((t) => !!t.inactive)).toEqual([false, true, false]);
  });
});

describe('scheduling from the finish', () => {
  const back = (): Project => ({ ...plan(), fromFinish: true, finish: at(3, 31, 17) });

  it('places new tasks as late as possible and finds the start', () => {
    let p = back();
    for (const [name, days] of [['A', 2], ['B', 3], ['C', 1]] as const) p = addTask(p, null, { name, duration: days * DAY }).project;
    p = setPredecessors(p, 1, '1').project;
    p = addTask(p, null, { name: 'Con SNET', duration: DAY, constraint: { type: 'snet', date: at(3, 10, 8) } }).project;
    expect(task(p, 'A').constraint.type).toBe('alap');
    const s = schedule(p);
    expect(s.tasks.map((t) => [when(t.start), t.slack])).toEqual([
      ['24/03/2026 17:00', 0],
      ['26/03/2026 17:00', 0],
      ['30/03/2026 17:00', 4 * DAY],
      ['30/03/2026 17:00', 4 * DAY],
    ]);
    expect([when(s.start), when(s.finish)]).toEqual(['24/03/2026 17:00', '31/03/2026 17:00']);
    // as soon as possible: from the start that the others set
    p = addTask(p, null, { name: 'Pronto', duration: DAY, constraint: { type: 'asap', date: null } }).project;
    expect([when(row(p, 'Pronto').start), row(p, 'Pronto').slack]).toEqual(['24/03/2026 17:00', 4 * DAY]);
    // a date fixed after the finish stays where it is and moves nothing else
    p = addTask(p, null, { name: 'Fija', duration: 2 * DAY, constraint: { type: 'mso', date: at(4, 10, 9) } }).project;
    expect([when(row(p, 'Fija').start), row(p, 'Fija').slack, when(row(p, 'A').start)]).toEqual(['10/04/2026 09:00', 0, '24/03/2026 17:00']);
  });

  it('does not level a project that goes backwards', () => {
    const r = levelResources(back());
    expect(r.moved).toEqual([]);
    expect(r.warnings[0]).toMatch(/fecha de fin/);
  });
});

describe('updating the project', () => {
  const plan4 = () => plan(['Hecha', 2], ['A medias', 10, '1'], ['Futura', 2, '2'], ['Atrasada', 2]);

  it('sets the percent complete each task should have by a date', () => {
    const p = plan4();
    const r = updateProgress(p, schedule(p), at(3, 6, 17), 'percent');
    expect(r.project.tasks.map((t) => t.percent)).toEqual([100, 28, 0, 100]);
    expect(r.changed).toBe(3);
    const only = updateProgress(p, schedule(p), at(3, 6, 17), 'complete');
    expect(only.project.tasks.map((t) => t.percent)).toEqual([100, 0, 0, 100]);
    const some = updateProgress(p, schedule(p), at(3, 6, 17), 'percent', [id(p, 'Atrasada')]);
    expect(some.project.tasks.map((t) => t.percent)).toEqual([0, 0, 0, 100]);
  });

  it('moves the work not done after the date: a split for what is under way, a constraint for what has not started', () => {
    let p = plan(['Hecha', 2], ['A medias', 10], ['Sucesora', 2, '2'], ['Atrasada', 2]);
    p = updateTask(updateTask(p, id(p, 'Hecha'), { percent: 100 }), id(p, 'A medias'), { percent: 20 });
    const r = updateProgress(p, schedule(p), at(3, 16, 8), 'reschedule');
    const q = r.project;
    expect(r.changed).toBe(2);
    expect(row(q, 'A medias').segments.map((x) => [when(x.start), when(x.finish)])).toEqual([
      ['02/03/2026 09:00', '03/03/2026 19:00'],
      ['16/03/2026 09:00', '25/03/2026 19:00'],
    ]);
    expect(when(row(q, 'Sucesora').start)).toBe('26/03/2026 09:00');
    expect([task(q, 'Atrasada').constraint.type, when(row(q, 'Atrasada').start)]).toEqual(['snet', '16/03/2026 09:00']);
    // a second time there is nothing left to move
    expect(updateProgress(q, schedule(q), at(3, 16, 8), 'reschedule').changed).toBe(0);
  });
});

describe('rates and overtime', () => {
  const rated = () => {
    let p = withResource(plan(['Normal', 10]), { name: 'Ana', rate: 10, overtimeRate: 20, costPerUse: 5 });
    p = assignResource(p, id(p, 'Normal'), 'Ana');
    return p;
  };

  it('makes the task shorter with overtime, paid at its rate', () => {
    expect(row(rated(), 'Normal').cost).toBe(805);
    const base = rated();
    const r = schedule(setOvertime(base, base.tasks[0]!.id, 'Ana', 960)).tasks[0]!;
    expect([r.duration, r.work, r.cost, when(r.finish)]).toEqual([3840, 4800, 965, '11/03/2026 19:00']);
  });

  it('takes the rates of the day, and of the cost rate table chosen', () => {
    let p = rated();
    const t = p.tasks[0]!.id;
    p = setOvertime(p, t, 'Ana', 960);
    p = { ...p, resources: [{ ...p.resources[0]!, rates: [{ table: 0, from: dayOf(2026, 3, 9), rate: 12, overtimeRate: 24, costPerUse: 5 }, { table: 1, from: null, rate: 30, overtimeRate: 45, costPerUse: 7 }] }] };
    expect(schedule(p).cost).toBeCloseTo(1037, 6);
    const b = updateTask(p, t, { assignments: [{ ...p.tasks[0]!.assignments[0]!, rateTable: 1 }] });
    expect(schedule(b).cost).toBeCloseTo(2647, 6);
    expect(ratesOn(p.resources[0]!, 0, dayOf(2026, 3, 8)).rate).toBe(10);
    expect(ratesOn(p.resources[0]!, 2, dayOf(2026, 3, 8)).rate).toBe(0);
  });

  it('keeps the length of a task of fixed duration', () => {
    let p = rated();
    p = updateTask(p, p.tasks[0]!.id, { duration: 2400, type: 'duration' });
    p = setOvertime(p, p.tasks[0]!.id, 'Ana', 480);
    const r = schedule(p).tasks[0]!;
    expect([r.duration, r.work, r.cost]).toEqual([2400, 2400, 485]);
    expect(schedule(setOvertime(p, p.tasks[0]!.id, 'Ana', 0)).tasks[0]!.work).toBe(2400);
  });

  it('recalculates with the duration, the work and fixed work, and never has more overtime than work', () => {
    let p = rated();
    const t = p.tasks[0]!.id;
    p = setOvertime(p, t, 'Ana', 960);
    const shorter = setDuration(p, t, 2400);
    expect([derive(shorter.tasks[0]!, p.resources).work, derive(shorter.tasks[0]!, p.resources).duration]).toEqual([3360, 2400]);
    const more = setWork(p, t, 4800 + 480);
    expect(derive(more.tasks[0]!, p.resources).duration).toBe(4320);
    const fixed = rated();
    const work = setOvertime(updateTask(fixed, fixed.tasks[0]!.id, { type: 'work', work: 4800 }), fixed.tasks[0]!.id, 'Ana', 960);
    expect(schedule(work).tasks[0]!.duration).toBe(3840);
    expect(setOvertime(p, t, 'Ana', 99999).tasks[0]!.assignments[0]!.overtime).toBe(4800);
  });

  it('does not count overtime as over-allocation', () => {
    let p = rated();
    p = updateTask(p, p.tasks[0]!.id, { type: 'duration' });
    p = setOvertime(p, p.tasks[0]!.id, 'Ana', 2400);
    expect(schedule(p).overallocations).toEqual([]);
  });
});

describe('work contours', () => {
  const one = (extra: Partial<Task> = {}) => {
    let p = withResource(plan(['T', 10]), { name: 'Ana', rate: 10 });
    p = assignResource(p, id(p, 'T'), 'Ana');
    return updateTask(p, p.tasks[0]!.id, extra);
  };
  const shape = (c: Contour) => {
    const p = one();
    return setContour(p, p.tasks[0]!.id, 'Ana', c);
  };

  it('stretches a task of fixed units by the average of the contour', () => {
    const lengths: [Contour, number, string][] = [
      ['back', 8000, '24/03/2026 16:20'],
      ['front', 8000, '24/03/2026 16:20'],
      ['doublePeak', 9600, '27/03/2026 19:00'],
      ['earlyPeak', 9600, '27/03/2026 19:00'],
      ['latePeak', 9600, '27/03/2026 19:00'],
      ['bell', 9600, '27/03/2026 19:00'],
      ['turtle', 6857, '20/03/2026 11:17'],
    ];
    for (const [c, duration, finish] of lengths) {
      const p = one();
      const q = setContour(p, p.tasks[0]!.id, 'Ana', c);
      const r = schedule(q).tasks[0]!;
      expect([r.duration, Math.round(r.work), when(r.finish)], c).toEqual([duration, 4800, finish]);
    }
  });

  it('spreads the work day by day as Project does', () => {
    const p = one();
    const s = schedule(setContour(p, p.tasks[0]!.id, 'Ana', 'bell'));
    const days = [...s.assignments[0]!.days.work.values()].map((v) => Math.round(v));
    expect(days.slice(0, 10)).toEqual([48, 48, 96, 96, 192, 192, 384, 384, 480, 480]);
  });

  it('changes the work of a task of fixed duration, and follows a new duration', () => {
    const p = one({ type: 'duration' });
    const q = setContour(p, p.tasks[0]!.id, 'Ana', 'bell');
    expect([schedule(q).tasks[0]!.duration, Math.round(schedule(q).tasks[0]!.work)]).toEqual([4800, 2400]);
    const r = shape('back');
    const short = setDuration(r, r.tasks[0]!.id, 2400);
    expect(Math.round(schedule(short).tasks[0]!.work)).toBe(1440);
    // and flat again gives the first length back
    const flat = setContour(r, r.tasks[0]!.id, 'Ana', undefined);
    expect(Math.abs(schedule(flat).tasks[0]!.duration - 4800)).toBeLessThanOrEqual(1);
  });

  it('keeps the work of the others, who finish sooner', () => {
    let p = withResource(one(), { name: 'Beto', rate: 10 });
    p = updateTask(p, p.tasks[0]!.id, { assignments: [...p.tasks[0]!.assignments, { resource: 'Beto', units: 1, actualWork: null, actualCost: null }] });
    const q = setContour(p, p.tasks[0]!.id, 'Ana', 'back');
    const s = schedule(q);
    expect(s.tasks[0]!.duration).toBe(8000);
    expect(s.assignments.map((a) => Math.round(a.work))).toEqual([4800, 4800]);
    expect(Math.max(...s.assignments[1]!.days.work.keys())).toBe(dayOf(2026, 3, 13));
  });
});

describe('changing who works on a task', () => {
  it('keeps how a resource that stays was working, and shortens the task when the longest leaves', () => {
    let p = withResource(withResource(plan(['T', 10]), { name: 'Ana', rate: 10 }), { name: 'Beto', rate: 10 });
    p = assignResource(p, p.tasks[0]!.id, 'Ana');
    p = updateTask(p, p.tasks[0]!.id, { assignments: [...p.tasks[0]!.assignments, { resource: 'Beto', units: 1, actualWork: null, actualCost: null }] });
    p = setContour(p, p.tasks[0]!.id, 'Ana', 'back');
    p = setOvertime(p, p.tasks[0]!.id, 'Beto', 60);
    const again = assignResource(p, p.tasks[0]!.id, 'Ana', 1);
    expect(again.tasks[0]!.assignments.find((a) => a.resource === 'Ana')!.contour).toBe('back');
    const alone = setAssignments(p, p.tasks[0]!.id, p.tasks[0]!.assignments.filter((a) => a.resource === 'Beto'));
    const beto = alone.tasks[0]!.assignments[0]!;
    expect([beto.span, beto.overtime]).toEqual([undefined, 60]);
    expect(Math.abs(schedule(alone).tasks[0]!.duration - 4800)).toBeLessThanOrEqual(120);
  });
});

describe('availability by dates', () => {
  const ana: Partial<Resource> & { name: string } = {
    name: 'Ana',
    availability: [
      { from: null, to: dayOf(2026, 3, 6), units: 1 },
      { from: dayOf(2026, 3, 9), to: dayOf(2026, 3, 13), units: 0.5 },
    ],
  };

  it('gives the units of each day, none outside the periods', () => {
    const r = withResource(plan(), ana).resources[0]!;
    expect([3, 6, 7, 9, 13, 16].map((d) => unitsOn(r, dayOf(2026, 3, d)))).toEqual([1, 1, 0, 0.5, 0.5, 0]);
  });

  it('marks what goes over them and levels against them', () => {
    let p = withResource(plan(['Semana 1', 5], ['Semana 2', 5, '1']), ana);
    p = assignResource(assignResource(p, id(p, 'Semana 1'), 'Ana'), id(p, 'Semana 2'), 'Ana', 0.5);
    expect(schedule(p).overallocations).toEqual([]);
    const full = assignResource(p, id(p, 'Semana 2'), 'Ana', 1);
    const over = schedule(full).overallocations;
    expect(over.map((o) => [o.from, o.to, o.peak])).toEqual([[dayOf(2026, 3, 9), dayOf(2026, 3, 13), 2]]);
  });
});

describe('recurring tasks', () => {
  const weekly: Recurrence = { freq: 'weekly', every: 1, days: [1, 4], from: dayOf(2026, 3, 3), count: 4, duration: 60 };
  const working = (d: number) => ![0, 6].includes((((d + 4) % 7) + 7) % 7);
  const dates = (r: Recurrence) => occurrences(r, working).map((d) => formatTime(timeOf(d), false));

  it('finds the days of every pattern', () => {
    expect(dates(weekly)).toEqual(['05/03/2026', '09/03/2026', '12/03/2026', '16/03/2026']);
    expect(dates({ freq: 'daily', every: 2, from: dayOf(2026, 3, 6), count: 3, duration: DAY })).toEqual(['06/03/2026', '08/03/2026', '10/03/2026']);
    expect(dates({ freq: 'daily', every: 2, workdays: true, from: dayOf(2026, 3, 6), count: 3, duration: DAY })).toEqual(['06/03/2026', '10/03/2026', '12/03/2026']);
    expect(dates({ freq: 'monthly', every: 1, day: 31, from: dayOf(2026, 1, 1), count: 3, duration: DAY })).toEqual(['31/01/2026', '28/02/2026', '31/03/2026']);
    expect(dates({ freq: 'monthly', every: 2, nth: { week: 5, dow: 5 }, from: dayOf(2026, 3, 1), until: dayOf(2026, 7, 31), duration: DAY })).toEqual(['27/03/2026', '29/05/2026', '31/07/2026']);
    expect(dates({ freq: 'monthly', every: 1, nth: { week: 2, dow: 2 }, from: dayOf(2026, 3, 11), count: 2, duration: DAY })).toEqual(['14/04/2026', '12/05/2026']);
    expect(dates({ freq: 'yearly', every: 1, month: 1, day: 29, from: dayOf(2026, 3, 1), count: 3, duration: DAY })).toEqual(['28/02/2027', '29/02/2028', '28/02/2029']);
    expect(occurrences({ freq: 'daily', every: 1, from: 0, until: 100000, duration: 1 }, working)).toHaveLength(500);
    expect(occurrences({ ...weekly, count: undefined, until: dayOf(2026, 3, 1) }, working)).toEqual([]);
  });

  it('inserts a summary with a task for each time, on its day or the next working one', () => {
    const base = plan(['Antes', 1], ['Después', 1]);
    const r = insertRecurring(base, 1, 'Reunión', { ...weekly, days: [6], count: 2, from: dayOf(2026, 3, 2) });
    expect(r.error).toBeUndefined();
    expect(r.project.tasks.map((t) => [t.name, t.outline])).toEqual([['Antes', 1], ['Reunión', 1], ['Reunión 1', 2], ['Reunión 2', 2], ['Después', 1]]);
    // Saturdays are not worked: Mondays after them
    expect(schedule(r.project).tasks.slice(2, 4).map((t) => when(t.start))).toEqual(['09/03/2026 09:00', '16/03/2026 09:00']);
    expect(insertRecurring(base, 0, 'x', { ...weekly, count: undefined, until: 0 }).error).toBeTruthy();
  });

  it('makes the tasks again when it is changed, keeping what was done to them', () => {
    const r = insertRecurring(plan(['Antes', 1]), 1, 'Reunión', weekly);
    let p = updateTask(r.project, r.project.tasks[2]!.id, { percent: 100, notes: 'hecha' });
    p = updateTask(p, p.tasks[3]!.id, { name: 'La grande' });
    p = setPredecessors(p, 0, '6').project;
    const e = editRecurring(p, p.tasks[1]!.id, 'Comité', { ...weekly, count: 2, duration: 120 });
    const q = e.project;
    expect(q.tasks.map((t) => t.name)).toEqual(['Antes', 'Comité', 'Comité 1', 'La grande']);
    expect([q.tasks[2]!.percent, q.tasks[2]!.notes, q.tasks[2]!.duration, q.tasks[2]!.id]).toEqual([100, 'hecha', 120, p.tasks[2]!.id]);
    expect(q.tasks[0]!.links).toEqual([]);
  });
});

describe('saving and Project XML', () => {
  const rich = (): Project => {
    let p = withResource(plan(['A', 5], ['B', 3, '1'], ['C', 2, '2']), { name: 'Ana', rate: 10, overtimeRate: 20, costPerUse: 5, rates: [{ table: 0, from: dayOf(2026, 3, 9), rate: 12, overtimeRate: 24, costPerUse: 5 }, { table: 1, from: null, rate: 30, overtimeRate: 45, costPerUse: 7 }], availability: [{ from: null, to: dayOf(2026, 6, 30), units: 1 }, { from: dayOf(2026, 7, 1), to: null, units: 0.5 }] });
    p = withResource(p, { name: 'Viaje', type: 'cost' });
    p = assignResource(p, id(p, 'A'), 'Ana');
    p = assignResource(p, id(p, 'C'), 'Ana');
    p = assignResource(p, id(p, 'A'), 'Viaje', 33);
    p = setOvertime(p, id(p, 'A'), 'Ana', 480);
    p = setContour(p, id(p, 'C'), 'Ana', 'bell');
    p = updateTask(p, id(p, 'C'), { assignments: [{ ...task(p, 'C').assignments[0]!, rateTable: 1 }], fixedCost: 100.5 });
    p = off(p, 'B');
    return insertRecurring(p, 3, 'Reunión', { freq: 'weekly', every: 1, days: [1], from: dayOf(2026, 3, 9), count: 2, duration: 60 }).project;
  };

  it('keeps everything in the .novaplan file', () => {
    const p: Project = { ...rich(), fromFinish: true, finish: at(5, 29, 19) };
    const q = parseProject(serializeProject(p));
    expect(q.tasks).toEqual(p.tasks);
    expect(q.resources).toEqual(p.resources);
    expect([q.fromFinish, q.finish]).toEqual([true, p.finish]);
  });

  it('refuses damaged values', () => {
    const raw = JSON.parse(serializeProject(rich()));
    raw.tasks[0].assignments[0] = { ...raw.tasks[0].assignments[0], contour: 'zigzag', span: 7, rateTable: 9, overtime: -3 };
    raw.resources[0].rates = [{ table: 12 }];
    raw.tasks[3].recurrence = { freq: 'never', from: 'x' };
    raw.fromFinish = true;
    const q = parseProject(JSON.stringify(raw));
    expect(Object.keys(q.tasks[0]!.assignments[0]!).sort()).toEqual(['actualCost', 'actualWork', 'resource', 'units']);
    expect([q.resources[0]!.rates, q.tasks[3]!.recurrence, q.fromFinish]).toEqual([undefined, undefined, undefined]);
  });

  it('goes to Project XML and back with the same dates and costs', () => {
    const p = rich();
    const a = schedule(p);
    const { project, warnings } = importMspdi(exportMspdi(p));
    const b = schedule(project);
    expect(warnings).toEqual([]);
    expect(b.tasks.map((t) => [t.start, t.finish, Math.round(t.work), Math.round(t.cost * 100), t.inactive])).toEqual(a.tasks.map((t) => [t.start, t.finish, Math.round(t.work), Math.round(t.cost * 100), t.inactive]));
    expect(project.resources.map((r) => [r.type, r.rate, r.overtimeRate, r.costPerUse])).toEqual(p.resources.map((r) => [r.type, r.rate, r.overtimeRate, r.costPerUse]));
    expect(project.resources[0]!.availability).toEqual(p.resources[0]!.availability);
    expect(project.resources[0]!.rates).toEqual(p.resources[0]!.rates);
  });

  it('writes amounts in hundredths, and reads the files of earlier versions as they were written', () => {
    const xml = exportMspdi(rich());
    expect(xml).toContain('<FixedCost>10050</FixedCost>');
    expect(xml).toContain('<CostPerUse>500</CostPerUse>');
    expect(xml).toContain('<StandardRate>10</StandardRate>');
    const before = `<Project xmlns="http://schemas.microsoft.com/project"><Tasks><Task><UID>1</UID><Name>A</Name><OutlineLevel>1</OutlineLevel><Duration>PT8H0M0S</Duration><FixedCost>100.5</FixedCost></Task></Tasks><Resources><Resource><UID>0</UID><Name>Sin asignar</Name></Resource><Resource><UID>1</UID><Name>Ana</Name><Type>1</Type><StandardRate>10</StandardRate><CostPerUse>5</CostPerUse></Resource></Resources></Project>`;
    const q = importMspdi(before).project;
    expect([q.tasks[0]!.fixedCost, q.resources[0]!.costPerUse]).toEqual([100.5, 5]);
  });

  it('carries the pauses of split tasks, before and after the work gets to them', () => {
    let p = withResource(plan(['Sin empezar', 4], ['Sin recursos', 4], ['Avanzada', 4], ['Pausa por delante', 4]), { name: 'Ana', rate: 10 });
    for (const k of [0, 2, 3]) p = assignResource(p, p.tasks[k]!.id, 'Ana');
    for (const t of p.tasks) p = updateTask(p, t.id, { splits: [{ after: 2 * DAY, gap: 3 * DAY }] });
    p = updateTask(updateTask(p, id(p, 'Avanzada'), { percent: 75 }), id(p, 'Pausa por delante'), { percent: 25 });
    const xml = exportMspdi(p);
    const q = importMspdi(xml).project;
    expect(q.tasks.map((t) => t.splits)).toEqual(p.tasks.map((t) => t.splits));
    // only the pause the work has got to is a "stop and resume"
    expect(xml.split('<ResumeValid>1</ResumeValid>')).toHaveLength(2);
  });

  it('reads the pauses of a task that Project saved before it started', () => {
    const slot = (from: string, to: string, hours: number) => `<TimephasedData><Type>1</Type><UID>1</UID><Start>${from}</Start><Finish>${to}</Finish><Unit>1</Unit><Value>PT${hours}H0M0S</Value></TimephasedData>`;
    const days = slot('2026-03-02T08:00:00', '2026-03-03T08:00:00', 8) + slot('2026-03-03T08:00:00', '2026-03-04T08:00:00', 8) + slot('2026-03-04T08:00:00', '2026-03-09T08:00:00', 0) + slot('2026-03-09T08:00:00', '2026-03-10T08:00:00', 8) + slot('2026-03-10T08:00:00', '2026-03-10T17:00:00', 8);
    const xml = `<Project xmlns="http://schemas.microsoft.com/project"><StartDate>2026-03-02T08:00:00</StartDate><Tasks><Task><UID>1</UID><Name>Dividida</Name><OutlineLevel>1</OutlineLevel><Start>2026-03-02T08:00:00</Start><Duration>PT32H0M0S</Duration></Task></Tasks><Assignments><Assignment><UID>1</UID><TaskUID>1</TaskUID><ResourceUID>-65535</ResourceUID><WorkContour>8</WorkContour>${days}</Assignment></Assignments></Project>`;
    const r = importMspdi(xml);
    expect([r.project.tasks[0]!.splits, r.warnings]).toEqual([[{ after: 2 * DAY, gap: 3 * DAY }], []]);
  });

  it('carries the direction of the schedule', () => {
    const p: Project = { ...plan(['A', 2]), fromFinish: true, finish: at(3, 31, 17) };
    const q = importMspdi(exportMspdi(p)).project;
    expect([q.fromFinish, q.finish]).toEqual([true, p.finish]);
    expect(timeOfIso('2026-03-31T17:00:00')).toBe(p.finish);
  });
});
