// The starting projects the program brings, and a project of the user used as the start of another.
import { describe, expect, it } from 'vitest';
import {
  PROJECT_TEMPLATES, addTask, asStartingPoint, assignResource, dayOf, dayOfTime, dowOf, insertRecurring, newProject, newResource, parseProject, projectTemplate, schedule, serializeProject, setBaseline,
  setPercent, timeOf, updateTask, type Project,
} from './index';

const monday = dayOf(2027, 1, 4);
const friday = dayOf(2027, 5, 14);

describe('starting projects', () => {
  it('has a blank one and several plans, with ids and texts of their own', () => {
    expect(PROJECT_TEMPLATES.map((t) => t.id)).toEqual(['blank', 'simple', 'construction', 'software', 'event', 'marketing', 'move']);
    expect(new Set(PROJECT_TEMPLATES.map((t) => t.name)).size).toBe(PROJECT_TEMPLATES.length);
    expect(PROJECT_TEMPLATES.every((t) => t.description.length > 10)).toBe(true);
    expect(projectTemplate('nada')).toBeUndefined();
  });

  it('builds plans that calculate without warnings and without overloading anybody', () => {
    for (const tpl of PROJECT_TEMPLATES) {
      for (const date of [monday, friday, dayOf(2028, 2, 26)]) {
        const p = tpl.build({ date });
        const s = schedule(p);
        expect(s.warnings, tpl.id).toEqual([]);
        expect(s.overallocations, `${tpl.id} ${date}`).toEqual([]);
        if (tpl.id === 'blank') {
          expect(p.tasks).toEqual([]);
          continue;
        }
        // phases with their tasks, at least one milestone or event, and everybody used
        expect(p.tasks.filter((t) => t.outline === 1).length, tpl.id).toBeGreaterThanOrEqual(4);
        const used = new Set(p.tasks.flatMap((t) => t.assignments.map((a) => a.resource)));
        expect(p.resources.filter((r) => !used.has(r.id)).map((r) => r.name), tpl.id).toEqual([]);
        expect(p.resources.every((r) => r.rate === 0)).toBe(true);
      }
    }
  });

  it('starts on the day given, or ends on it when it is planned backwards', () => {
    for (const tpl of PROJECT_TEMPLATES.filter((t) => t.id !== 'blank')) {
      const date = tpl.fromFinish ? friday : monday;
      const p = tpl.build({ date });
      const s = schedule(p);
      expect(dayOfTime(tpl.fromFinish ? s.finish : s.start), tpl.id).toBe(date);
      expect(!!p.fromFinish).toBe(!!tpl.fromFinish);
    }
    const event = projectTemplate('event')!.build({ date: friday });
    expect(event.tasks.every((t) => t.constraint.type === 'alap')).toBe(true);
    expect(event.finish).toBe(timeOf(friday, 1020));
  });

  it('takes its name, texts and currency from whoever asks', () => {
    const asked: string[] = [];
    const p = projectTemplate('software')!.build({ date: monday, name: '  Portal  ', currency: 'S/', say: (s) => (asked.push(s), `~${s}`) });
    expect([p.name, p.currency]).toEqual(['Portal', 'S/']);
    expect(p.tasks.every((t) => t.name.startsWith('~'))).toBe(true);
    expect(p.resources.every((r) => r.name.startsWith('~'))).toBe(true);
    expect(asked).toContain('Reunión de seguimiento');
    expect(projectTemplate('move')!.build({ date: monday, say: (s) => `~${s}` }).name).toBe('~Traslado de oficina');
  });

  it('puts the weekly meeting of the software plan at the top level, on Mondays', () => {
    const p = projectTemplate('software')!.build({ date: dayOf(2027, 1, 6) });
    const at = p.tasks.findIndex((t) => t.recurrence);
    expect([p.tasks[at]!.outline, p.tasks.length - at - 1]).toEqual([1, 10]);
    const s = schedule(p);
    expect(p.tasks.slice(at + 1).every((t, k) => t.outline === 2 && dowOf(dayOfTime(s.tasks[at + 1 + k]!.start)) === 1)).toBe(true);
  });

  it('survives being saved', () => {
    for (const tpl of PROJECT_TEMPLATES) {
      const p = tpl.build({ date: monday });
      const back = parseProject(serializeProject(p));
      expect(schedule(back).tasks.map((t) => [t.start, t.finish])).toEqual(schedule(p).tasks.map((t) => [t.start, t.finish]));
    }
  });
});

describe('a project as the start of another', () => {
  function used(): Project {
    let p = newProject('Anterior', timeOf(monday, 480));
    for (const name of ['Uno', 'Dos', 'Tres']) p = addTask(p, null, { name, duration: 960 }).project;
    const [a, b, c] = p.tasks.map((t) => t.id) as [string, string, string];
    p = { ...p, resources: [{ ...newResource('Ana'), id: 'ana', rate: 10 }], statusDate: timeOf(monday + 4, 1020), macros: [{ name: 'M', code: 'Sub X()\nEnd Sub' }] };
    p = assignResource(p, a, 'ana');
    p = updateTask(p, b, { links: [{ task: a, type: 'FS', lag: 480 }], deadline: timeOf(monday + 9, 1020), actualCost: 50 });
    p = updateTask(p, c, { constraint: { type: 'snet', date: timeOf(monday + 14, 480) }, actualStart: timeOf(monday + 14, 480) });
    p = insertRecurring(p, 3, 'Junta', { freq: 'weekly', every: 1, days: [1], from: monday, count: 3, duration: 60 }).project;
    p = setPercent(p, a, 100);
    p = setPercent(p, p.tasks[4]!.id, 100);
    p = setBaseline(p, schedule(p), 0, timeOf(monday, 480));
    return p;
  }

  it('moves the plan to the new date and forgets what happened', () => {
    const source = used();
    const p = asStartingPoint(source, { date: monday + 28, name: 'Siguiente' });
    expect([p.name, dayOfTime(p.start), p.statusDate, p.macros]).toEqual(['Siguiente', monday + 28, null, undefined]);
    expect(p.baselines.every((b) => b === null)).toBe(true);
    expect(p.tasks.map((t) => [t.percent, t.actualStart, t.actualCost])).toEqual(p.tasks.map(() => [0, null, null]));
    const s = schedule(p);
    const before = schedule(source);
    expect(s.tasks.map((t) => t.start)).toEqual(before.tasks.map((t) => t.start + 28 * 1440));
    expect(dayOfTime(p.tasks[1]!.deadline!)).toBe(monday + 37);
    expect(dayOfTime(p.tasks[2]!.constraint.date!)).toBe(monday + 42);
    expect(p.tasks[1]!.links).toEqual(source.tasks[1]!.links);
    expect(p.tasks[0]!.assignments).toEqual([{ resource: 'ana', units: 1, actualWork: null, actualCost: null }]);
    expect(p.resources).toEqual(source.resources);
    // the source is left as it was
    expect(source.tasks[0]!.percent).toBe(100);
  });

  it('keeps a weekly series on its weekday when the new start is another one', () => {
    const source = used();
    // a Wednesday
    const p = asStartingPoint(source, { date: monday + 30 });
    const at = p.tasks.findIndex((t) => t.recurrence);
    expect(p.tasks[at]!.recurrence!.from).toBe(monday + 30);
    expect(p.tasks.slice(at + 1).map((t) => dayOfTime(t.constraint.date!))).toEqual([monday + 35, monday + 42, monday + 49]);
    expect(p.tasks.slice(at + 1).map((t) => t.id)).toEqual(source.tasks.slice(at + 1).map((t) => t.id));
    expect(p.name).toBe('Anterior');
  });

  it('can leave the resources behind', () => {
    const p = asStartingPoint(used(), { date: monday, resources: false });
    expect(p.resources).toEqual([]);
    expect(p.tasks.every((t) => t.assignments.length === 0)).toBe(true);
  });

  it('moves the end of a project planned backwards', () => {
    const source = projectTemplate('event')!.build({ date: friday });
    const p = asStartingPoint(source, { date: friday + 70 });
    expect(dayOfTime(p.finish!)).toBe(friday + 70);
    expect(dayOfTime(schedule(p).finish)).toBe(friday + 70);
  });

  it('no longer reads an inserted project from its file', () => {
    let p = used();
    p = updateTask(p, p.tasks[0]!.id, { subproject: { name: 'Otro', path: 'C:\\otro.novaplan', live: true, stamp: 'x' } });
    expect(asStartingPoint(p, { date: monday }).tasks[0]!.subproject).toEqual({ name: 'Otro', path: 'C:\\otro.novaplan' });
  });
});
