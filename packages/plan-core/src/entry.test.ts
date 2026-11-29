import { describe, expect, it } from 'vitest';
import {
  addTask, branchIds, copyTasks, dayOf, deleteTasks, exportMspdi, formatDuration, formatTable, importMspdi, insertTask, isEstimated, linkTasks, newAssignment, newCalendar, newProject, newResource, newTask, parseDateTime, parseDuration, parsePredecessors,
  parseProject, parseTable, pasteTasks, readTaskClip, serializeProject, setBaseline, setDuration, schedule, timeOf, writeTaskClip, type Project, type Task,
} from './index';

const MON = timeOf(dayOf(2025, 3, 3), 480);

function project(tasks: Partial<Task>[]): Project {
  const p = newProject('Prueba', MON);
  p.tasks = tasks.map((t, i) => ({ ...newTask(t.name ?? `T${i + 1}`), ...t }));
  return p;
}
const names = (p: Project) => p.tasks.map((t) => t.name);
const outlines = (p: Project) => p.tasks.map((t) => t.outline);
const link = (p: Project, a: number, b: number) => linkTasks(p, p.tasks[a]!.id, p.tasks[b]!.id).project;
const preds = (p: Project, i: number) => p.tasks[i]!.links.map((l) => p.tasks.find((t) => t.id === l.task)!.name);

describe('durations as people type them', () => {
  const p = newProject();
  const read = (s: string) => parseDuration(s, p);

  it('takes the short forms of Project in Spanish', () => {
    expect(['2s', '2sem', '2 sem.', '1ms', '1me', '1 mes', '90m', '90min', '90 mins', '4 horas', '3 días'].map((s) => read(s)?.minutes)).toEqual([4800, 4800, 4800, 9600, 9600, 9600, 90, 90, 90, 240, 1440]);
    for (const s of ['2dt', '2ed', '2 díast']) expect(read(s)).toEqual({ minutes: 2880, elapsed: true });
    expect(read('1st')).toEqual({ minutes: 7 * 1440, elapsed: true });
    expect(read('3a')).toBeNull();
    expect(read('3t')).toBeNull();
  });

  it('marks a guess with a question mark and writes it back', () => {
    for (const s of ['4?', '4d?', '4 d ?']) expect(read(s)).toEqual({ minutes: 1920, elapsed: false, estimated: true });
    expect(read('2 sem.?')).toEqual({ minutes: 4800, elapsed: false, estimated: true });
    expect(formatDuration(1920, false, p, true)).toBe('4d?');
  });

  it('accepts the elapsed mark in the lag of a link', () => {
    const q = project([{}, {}]);
    expect(parsePredecessors('1FC+3dt', q, 1).links[0]).toMatchObject({ lag: 3 * 1440, elapsed: true });
    expect(parsePredecessors('1FC+1s', q, 1).links[0]).toMatchObject({ lag: 2400 });
  });

  it('starts new tasks as a guess, until a duration is written', () => {
    const a = addTask(newProject(), null);
    expect(a.project.tasks[0]).toMatchObject({ duration: 480, estimated: true });
    const b = addTask(newProject(), null, { duration: 960 });
    expect(b.project.tasks[0]!.estimated).toBeUndefined();
    const id = a.project.tasks[0]!.id;
    expect(setDuration(a.project, id, 960).tasks[0]!.estimated).toBeUndefined();
    expect(setDuration(a.project, id, 960, false, true).tasks[0]!.estimated).toBe(true);
  });

  it('shows a summary as a guess while one of its tasks is, and keeps it in the files', () => {
    const p2 = project([{ name: 'R' }, { name: 'a', outline: 2, estimated: true }, { name: 'b', outline: 2 }, { name: 'c' }]);
    expect(p2.tasks.map((_, i) => isEstimated(p2, i))).toEqual([true, true, false, false]);
    expect(parseProject(serializeProject(p2)).tasks.map((t) => !!t.estimated)).toEqual([false, true, false, false]);
    const xml = exportMspdi(p2);
    expect(xml).toMatch(/<DurationFormat>39<\/DurationFormat>/);
    expect(importMspdi(xml).project.tasks.map((t) => !!t.estimated)).toEqual([false, true, false, false]);
  });
});

describe('Project XML as Project writes it', () => {
  // the elements as Project 16 saved them on 2026-11-29
  const task = (uid: number, name: string, extra: string) => `<Task><UID>${uid}</UID><ID>${uid}</ID><Name>${name}</Name><OutlineLevel>1</OutlineLevel>${extra}</Task>`;
  const link = (uid: number, lag: number, format: number) => `<PredecessorLink><PredecessorUID>${uid}</PredecessorUID><Type>1</Type><LinkLag>${lag}</LinkLag><LagFormat>${format}</LagFormat></PredecessorLink>`;
  const xml = `<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><Name>De Project</Name><StartDate>2026-03-02T08:00:00</StartDate><Tasks>${[
    task(1, 'Estimada', '<Duration>PT24H0M0S</Duration><DurationFormat>39</DurationFormat><Estimated>1</Estimated>'),
    task(2, 'Segura', `<Duration>PT16H0M0S</Duration><DurationFormat>7</DurationFormat><Estimated>0</Estimated>${link(1, 50, 19)}`),
    task(3, 'Transcurrida', '<Duration>PT48H0M0S</Duration><DurationFormat>40</DurationFormat><Estimated>1</Estimated>'),
    task(4, 'Retrasos', `<Duration>PT8H0M0S</Duration><DurationFormat>7</DurationFormat>${link(2, 9600, 7)}${link(3, 14400, 8)}`),
  ].join('')}</Tasks></Project>`;

  it('reads estimated durations and lags in percent, working time and elapsed time', () => {
    const p = importMspdi(xml).project;
    expect(p.tasks.map((t) => [t.duration, t.elapsed, !!t.estimated])).toEqual([[1440, false, true], [960, false, false], [2880, true, true], [480, false, false]]);
    expect(p.tasks[1]!.links[0]).toMatchObject({ lag: 50, percent: true });
    expect(p.tasks[3]!.links.map((l) => [l.lag, !!l.elapsed, !!l.percent])).toEqual([[960, false, false], [1440, true, false]]);
  });

  it('writes them back the same way, and says the file was not edited elsewhere', () => {
    const out = exportMspdi(importMspdi(xml).project);
    expect(out).toMatch(/<LinkLag>50<\/LinkLag>\s*<LagFormat>19</);
    expect(out).toMatch(/<LinkLag>9600<\/LinkLag>\s*<LagFormat>7</);
    expect(out).toContain('<ProjectExternallyEdited>0</ProjectExternallyEdited>');
  });
});

describe('dates as people type them', () => {
  const today = dayOf(2026, 11, 29); // a Sunday
  const read = (s: string) => {
    const t = parseDateTime(s, 480, today);
    return t === null ? null : new Date(t * 60000).toISOString().slice(0, 16).replace('T', ' ');
  };

  it('keeps the full forms', () => {
    expect(read('14/03/2025')).toBe('2025-03-14 08:00');
    expect(read('14.3.25 10:30')).toBe('2025-03-14 10:30');
    expect(read('2025-03-14T10:30')).toBe('2025-03-14 10:30');
    for (const s of ['31/02/2025', '14/13/2025', '14/03/2025 25:00', 'pronto', '', '9 de nada']) expect(read(s)).toBeNull();
  });

  // checked against Project in Spanish on 2026-11-29
  it('gives a date without a year this year, or the next one when its month has gone by', () => {
    expect(read('1/11')).toBe('2026-11-01 08:00');
    expect(read('31/12')).toBe('2026-12-31 08:00');
    expect(read('1/10')).toBe('2027-10-01 08:00');
    expect(read('9/3')).toBe('2027-03-09 08:00');
    expect(read('9')).toBe('2026-11-09 08:00');
    expect(read('9/3 14:30')).toBe('2027-03-09 14:30');
  });

  it('reads month names, weekdays and today', () => {
    for (const s of ['9 mar 2026', '9 marzo 2026', '9 de marzo de 2026', '9-mar-26', 'marzo 9, 2026', 'March 9 2026', 'lunes 9/3/26', 'lun 9/3/2026', 'Mon, 9/3/26']) expect(read(s), s).toBe('2026-03-09 08:00');
    for (const s of ['9 mar', '9-mar', 'mar 9', 'vie 9/3', 'mar 9/3']) expect(read(s), s).toBe('2027-03-09 08:00');
    expect(read('hoy')).toBe('2026-11-29 08:00');
    expect(read('Mañana')).toBe('2026-11-30 08:00');
    expect(['dom', 'lun', 'Miércoles', 'sab', 'viernes 17:00'].map((s) => read(s))).toEqual(['2026-11-29 08:00', '2026-11-30 08:00', '2026-12-02 08:00', '2026-12-05 08:00', '2026-12-04 17:00']);
  });
});

describe('copying tasks', () => {
  /** Uno → Fase (Dos → Tres) → Cuatro */
  function sample(): Project {
    let p = project([{ name: 'Uno' }, { name: 'Fase' }, { name: 'Dos', outline: 2 }, { name: 'Tres', outline: 2 }, { name: 'Cuatro' }]);
    p = link(p, 0, 2);
    p = link(p, 2, 3);
    p = link(p, 3, 4);
    return p;
  }

  it('copies a summary with everything under it and the links among them', () => {
    const p = sample();
    expect(branchIds(p, [p.tasks[1]!.id])).toHaveLength(3);
    const r = pasteTasks(p, 5, copyTasks(p, [p.tasks[1]!.id]));
    expect(names(r.project)).toEqual(['Uno', 'Fase', 'Dos', 'Tres', 'Cuatro', 'Fase', 'Dos', 'Tres']);
    expect(outlines(r.project)).toEqual([1, 1, 2, 2, 1, 1, 2, 2]);
    expect(r).toMatchObject({ index: 5, count: 3 });
    expect(new Set(r.project.tasks.map((t) => t.id)).size).toBe(8);
    // the link with a task outside the copy stays behind
    expect(preds(r.project, 6)).toEqual([]);
    expect(preds(r.project, 7)).toEqual(['Dos']);
    expect(r.project.tasks[7]!.links[0]!.task).toBe(r.project.tasks[6]!.id);
  });

  it('takes the level of the place where it goes, without jumping levels', () => {
    const p = sample();
    const sub = pasteTasks(p, 3, copyTasks(p, [p.tasks[4]!.id]));
    expect(outlines(sub.project)).toEqual([1, 1, 2, 2, 2, 1]);
    const top = pasteTasks(p, 0, copyTasks(p, [p.tasks[2]!.id, p.tasks[3]!.id]));
    expect(outlines(top.project)).toEqual([1, 1, 1, 1, 2, 2, 1]);
    const mixed = copyTasks(p, [p.tasks[2]!.id, p.tasks[4]!.id]);
    expect(mixed.project.tasks.map((t) => t.outline)).toEqual([1, 1]);
  });

  it('moves a cut task with its links and its baseline', () => {
    let p = sample();
    p = setBaseline(p, schedule(p), 0, MON);
    const clip = copyTasks(p, [p.tasks[3]!.id], true);
    const gone = deleteTasks(p, [p.tasks[3]!.id]);
    const r = pasteTasks(gone, 1, clip);
    expect(names(r.project)).toEqual(['Uno', 'Tres', 'Fase', 'Dos', 'Cuatro']);
    expect(r.project.tasks[1]!.id).toBe(p.tasks[3]!.id);
    expect(preds(r.project, 1)).toEqual(['Dos']);
    expect(preds(r.project, 4)).toEqual(['Tres']);
    expect(r.project.baselines[0]!.tasks[p.tasks[3]!.id]).toEqual(p.baselines[0]!.tasks[p.tasks[3]!.id]);
    // a second paste is a copy
    const again = pasteTasks(r.project, 5, clip);
    expect(again.project.tasks[5]!.id).not.toBe(p.tasks[3]!.id);
    expect(preds(again.project, 5)).toEqual([]);
  });

  it('goes to another project with its resources, calendars and fields, matched by name', () => {
    const p = sample();
    const cal = newCalendar('Turno');
    const ana = { ...newResource('Ana'), calendar: cal.id, rate: 10 };
    const beto = newResource('Beto');
    p.calendars.push(cal);
    p.resources.push(ana, beto, newResource('Nadie'));
    p.customFields.push({ id: 'f1', name: 'Zona', target: 'task', type: 'text' });
    p.tasks[0] = { ...p.tasks[0]!, calendar: cal.id, custom: { f1: 'Norte' }, assignments: [newAssignment(ana.id), newAssignment(beto.id, 0.5)] };
    const text = writeTaskClip(copyTasks(p, [p.tasks[0]!.id]));
    const other = project([{ name: 'Ya estaba' }]);
    const theirBeto = newResource('beto');
    other.resources.push(theirBeto);
    const r = pasteTasks(other, 1, readTaskClip(text)!);
    expect(r.project.resources.map((x) => x.name)).toEqual(['beto', 'Ana']);
    const t = r.project.tasks[1]!;
    expect(t.assignments.map((a) => [r.project.resources.find((x) => x.id === a.resource)!.name, a.units])).toEqual([['Ana', 1], ['beto', 0.5]]);
    expect(r.project.calendars.map((c) => c.name)).toEqual(['Estándar', 'Turno']);
    expect(t.calendar).toBe(r.project.calendars[1]!.id);
    expect(r.project.resources[1]!.calendar).toBe(t.calendar);
    expect(r.project.customFields.map((c) => c.name)).toEqual(['Zona']);
    expect(t.custom[r.project.customFields[0]!.id]).toBe('Norte');
    expect(() => schedule(r.project)).not.toThrow();
  });

  it('refuses clipboard text that is not ours or is damaged', () => {
    for (const bad of ['', 'hola', '{}', '{"format":"novaplan-tasks","project":"{"}', '{"format":"novaplan-tasks","project":3}']) expect(readTaskClip(bad)).toBeNull();
    const p = sample();
    const raw = JSON.parse(writeTaskClip(copyTasks(p, [p.tasks[0]!.id], true)));
    raw.outside = [{ to: 1 }, null, { to: 'x', link: { task: 'y', type: 'XX', lag: 0 } }];
    raw.baselines = [{ a: { start: 'x' } }, null];
    const clip = readTaskClip(JSON.stringify(raw))!;
    expect(clip.outside).toEqual([]);
    expect(clip.baselines).toEqual([{}, {}]);
  });

  it('inserts an empty task at a place, at its level', () => {
    const p = sample();
    const r = insertTask(p, 3);
    expect(r.project.tasks[3]).toMatchObject({ name: '', outline: 2, estimated: true });
    expect(insertTask(p, 99).index).toBe(5);
  });
});

describe('tables of cells', () => {
  it('writes and reads tabs, quotes and line breaks as spreadsheets do', () => {
    const rows = [['a', 'con\ttab', 'dos\r\nlíneas'], ['"entre comillas"', 'a 3" de altura', ''], ['', '', 'z']];
    expect(parseTable(formatTable(rows))).toEqual(rows);
    expect(parseTable('uno\tdos\r\ntres\tcuatro\r\n')).toEqual([['uno', 'dos'], ['tres', 'cuatro']]);
    expect(parseTable('uno\n\ntres\n')).toEqual([['uno'], [''], ['tres']]);
    expect(parseTable('a\t')).toEqual([['a', '']]);
    expect(parseTable('"sin cerrar\tb')).toEqual([['"sin cerrar', 'b']]);
    expect(parseTable('"Casa" grande')).toEqual([['"Casa" grande']]);
    expect(parseTable('')).toEqual([]);
  });
});
