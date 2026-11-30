import { describe, expect, it } from 'vitest';
import { dayOf, linkTasks, moveTasks, newProject, newTask, parseProject, serializeProject, timeOf, type Project, type Task } from './index';

function project(tasks: [string, number][]): Project {
  const p = newProject('Prueba', timeOf(dayOf(2025, 3, 3), 480));
  p.tasks = tasks.map(([name, outline]): Task => ({ ...newTask(name, outline) }));
  return p;
}
/** A · B (C, D) · E */
const sample = () => project([['A', 1], ['B', 1], ['C', 2], ['D', 2], ['E', 1]]);
const shape = (p: Project) => p.tasks.map((t) => `${'.'.repeat(t.outline - 1)}${t.name}`).join(' ');
const move = (p: Project, names: string[], before: number) => moveTasks(p, p.tasks.filter((t) => names.includes(t.name)).map((t) => t.id), before);

describe('moving tasks', () => {
  it('takes a branch up or down, to the level of the place', () => {
    const p = sample();
    expect(shape(move(p, ['E'], 0).project)).toBe('E A B .C .D');
    expect(shape(move(p, ['B'], 0).project)).toBe('B .C .D A E');
    expect(shape(move(p, ['A'], 5).project)).toBe('B .C .D E A');
    // between sub-tasks, it becomes one of them
    expect(shape(move(p, ['E'], 3).project)).toBe('A B .C .E .D');
    // out of the summary, it comes back to the top level
    expect(shape(move(p, ['C'], 4).project)).toBe('A B .D C E');
    expect(shape(move(p, ['C'], 0).project)).toBe('C A B .D E');
    expect(move(p, ['E'], 0)).toMatchObject({ index: 0, count: 1 });
  });

  it('moves several branches together, in their order', () => {
    const r = move(sample(), ['E', 'A'], 3);
    expect(shape(r.project)).toBe('B .C .A .E .D');
    expect(r).toMatchObject({ index: 2, count: 2 });
    // a chosen sub-task goes with its summary, not twice
    expect(shape(move(sample(), ['B', 'C'], 0).project)).toBe('B .C .D A E');
  });

  it('keeps its own level at the end when it can', () => {
    expect(shape(move(sample(), ['C'], 5).project)).toBe('A B .D E .C');
    const p = project([['A', 1], ['B', 2], ['C', 1]]);
    expect(shape(move(p, ['A'], 3).project)).toBe('C A .B');
  });

  it('does nothing onto itself, and keeps the links', () => {
    const p = sample();
    for (const before of [1, 2, 3]) expect(move(p, ['B'], before).project).toBe(p);
    expect(move(p, ['B'], 4).project).toBe(p);
    expect(move(p, ['E'], 5).project).toBe(p);
    expect(move(p, [], 0).project).toBe(p);
    const linked = linkTasks(p, p.tasks[0]!.id, p.tasks[4]!.id).project;
    const moved = move(linked, ['E'], 0).project;
    expect(moved.tasks[0]!.links).toEqual(linked.tasks[4]!.links);
  });
});

describe('the layout of the table in the file', () => {
  it('is saved and read back', () => {
    const p: Project = { ...sample(), layout: { columns: ['name', 'cost'], widths: { name: 300 }, split: 420 } };
    expect(parseProject(serializeProject(p)).layout).toEqual(p.layout);
    expect(parseProject(serializeProject(sample())).layout).toBeUndefined();
  });

  it('is repaired when damaged', () => {
    const raw = JSON.parse(serializeProject(sample()));
    raw.layout = { columns: ['name', 3, 'name', ''], widths: { name: 1e9, cost: 'x', percent: -4 }, split: -1 };
    expect(parseProject(JSON.stringify(raw)).layout).toEqual({ columns: ['name'], widths: { name: 1200, percent: 24 } });
    raw.layout = 'nada';
    expect(parseProject(JSON.stringify(raw)).layout).toBeUndefined();
  });
});
