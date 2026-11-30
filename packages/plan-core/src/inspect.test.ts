import { describe, expect, it } from 'vitest';
import { dayOf, inspectTask, linkTasks, newAssignment, newCalendar, newProject, newResource, newTask, parseProject, schedule, serializeProject, timeOf, type Project, type Task } from './index';

const MON = dayOf(2025, 3, 3);
const T = (d: number, h: number) => timeOf(MON + d, h * 60);
const D = 480;

function project(tasks: Partial<Task>[]): Project {
  const p = newProject('Prueba', T(0, 8));
  p.tasks = tasks.map((t, i) => ({ ...newTask(t.name ?? `T${i + 1}`), duration: D, ...t }));
  return p;
}
const why = (p: Project, i: number) => inspectTask(p, schedule(p), i)!;
const driving = (p: Project, i: number) => why(p, i).factors.filter((f) => f.driving).map((f) => f.kind + (f.task !== undefined ? `:${f.task}` : ''));
const link = (p: Project, a: number, b: number, type: 'FS' | 'SS' | 'FF' | 'SF' = 'FS', lag = 0) => linkTasks(p, p.tasks[a]!.id, p.tasks[b]!.id, type, lag).project;

describe('why a task starts when it does', () => {
  it('says that an inactive predecessor passes on what it followed, and that an inactive task has no problems', () => {
    let p = project([{ duration: 2 * D }, { duration: 3 * D }, { deadline: T(0, 8) }]);
    p = link(link(p, 0, 1), 1, 2);
    p = { ...p, tasks: p.tasks.map((t, i) => (i === 1 ? { ...t, inactive: true } : t)) };
    const r = why(p, 2);
    expect(r.factors.find((f) => f.kind === 'link')).toMatchObject({ bridged: true, driving: true, allows: T(2, 8) });
    expect([r.inactive, r.start]).toEqual([false, T(2, 8)]);
    expect([why(p, 1).inactive, why(p, 1).problems]).toEqual([true, []]);
  });

  it('says that the finish of the project holds a task of one scheduled backwards', () => {
    const p: Project = { ...project([{ constraint: { type: 'alap', date: null } }, { constraint: { type: 'asap', date: null } }]), fromFinish: true, finish: T(4, 17) };
    expect(driving(p, 0)).toEqual(['projectFinish']);
    expect(driving(p, 1)).toEqual(['projectStart']);
  });

  it('says the start of the project when nothing else holds it', () => {
    expect(driving(project([{}]), 0)).toEqual(['projectStart']);
  });

  it('names the predecessor that decides, among several', () => {
    let p = project([{ duration: 2 * D }, { duration: 3 * D }, {}]);
    p = link(p, 0, 2);
    p = link(p, 1, 2);
    expect(driving(p, 2)).toEqual(['link:1']);
    const r = why(p, 2);
    expect(r.factors.map((f) => f.allows)).toEqual([T(0, 8), T(2, 8), T(3, 8)]);
    expect(r.start).toBe(T(3, 8));
  });

  it('takes the other kinds of link and their lags into account', () => {
    let p = project([{ duration: 3 * D }, { duration: D }, { duration: D }]);
    p = link(p, 0, 1, 'FF');
    p = link(p, 0, 2, 'SS', D);
    expect(driving(p, 1)).toEqual(['link:0']);
    expect(why(p, 1).factors[1]!.allows).toBe(T(2, 8));
    expect(why(p, 2).factors[1]!.allows).toBe(T(1, 8));
  });

  it('shows a constraint, a fixed date in conflict with the links, and a missed deadline', () => {
    expect(driving(project([{ constraint: { type: 'snet', date: T(2, 8) } }]), 0)).toEqual(['constraint']);
    let p = project([{ duration: 5 * D }, { constraint: { type: 'mso', date: T(1, 8) }, deadline: T(1, 12) }]);
    p = link(p, 0, 1);
    const r = why(p, 1);
    expect(r.factors.find((f) => f.driving)).toMatchObject({ kind: 'constraint', constraint: 'mso' });
    expect(r.problems.map((x) => x.kind)).toEqual(['deadline', 'conflict']);
    expect(r.problems.find((x) => x.kind === 'conflict')!.date).toBe(T(7, 8));
  });

  it('explains manual dates, leveling and "as late as possible"', () => {
    let p = project([{ duration: 3 * D }, { manual: true, manualStart: T(0, 8) }]);
    p = link(p, 0, 1);
    expect(driving(p, 1)).toEqual(['manual']);
    expect(why(p, 1).problems[0]).toMatchObject({ kind: 'manualAgainstLinks', date: T(3, 8) });
    expect(driving(project([{ levelDelay: 2 * D }]), 0)).toEqual(['leveling']);
    expect(driving(project([{ duration: 3 * D }, { constraint: { type: 'alap', date: null } }]), 1)).toEqual(['alap']);
  });

  it('says what a summary takes its start from, and that links to it are ignored', () => {
    const p = project([{ name: 'Resumen' }, { outline: 2, constraint: { type: 'snet', date: T(2, 8) } }, { outline: 2, constraint: { type: 'snet', date: T(1, 8) } }, {}]);
    expect(driving(p, 0)).toEqual(['summary:2']);
    p.tasks[3]!.links = [{ task: p.tasks[0]!.id, type: 'FS', lag: 0 }];
    expect(why(p, 3).problems).toEqual([{ kind: 'ignoredLink', task: 0 }]);
  });

  it('reports over-allocated people and the calendar that applies', () => {
    const p = project([{}, {}]);
    const ana = newResource('Ana');
    p.resources = [ana];
    p.tasks.forEach((t) => (t.assignments = [newAssignment(ana.id)]));
    expect(why(p, 0).problems).toEqual([{ kind: 'overallocated', resource: ana.id }]);
    const cal = newCalendar('Turno');
    p.calendars.push(cal);
    p.tasks[1]!.calendar = cal.id;
    expect(why(p, 1).calendar).toMatchObject({ name: 'Turno', own: true, elapsed: false });
    expect(why(p, 0).calendar).toMatchObject({ name: 'Estándar', own: false });
  });

  it('always finds something that decides the start', () => {
    // a mix of everything: whatever the combination, one factor is marked
    let p = project(Array.from({ length: 8 }, (_, i) => ({ duration: ((i % 3) + 1) * D })));
    p = link(p, 0, 1);
    p = link(p, 1, 2, 'SS', -240);
    p = link(p, 2, 3, 'FF', D);
    p = link(p, 3, 4, 'SF', 2 * D);
    p.tasks[5]!.constraint = { type: 'fnet', date: T(9, 17) };
    p.tasks[6]!.constraint = { type: 'mfo', date: T(4, 17) };
    p.tasks[7]!.elapsed = true;
    for (let i = 0; i < p.tasks.length; i++) expect(why(p, i).factors.filter((f) => f.driving).length, `task ${i}`).toBeGreaterThan(0);
  });
});

describe('tasks on the timeline', () => {
  it('keeps the mark in the file and drops a wrong one', () => {
    const p = project([{ timeline: 'callout' }, {}]);
    expect(parseProject(serializeProject(p)).tasks.map((t) => t.timeline)).toEqual(['callout', undefined]);
    const raw = JSON.parse(serializeProject(p));
    raw.tasks[0].timeline = 'big';
    expect(parseProject(JSON.stringify(raw)).tasks[0]!.timeline).toBeUndefined();
  });
});
