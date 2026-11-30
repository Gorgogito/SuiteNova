/** Inactive and recurring tasks, updating the project and scheduling from the finish, as the program does them. */
import { dayOf, newResource, timeOf, formatTime, taskValue } from '@suitenova/plan-core';
import { describe, expect, it } from 'vitest';
import { planCommands, type PlanUI } from './commands';
import { PlanCtl } from './ctl';
import { describeChange } from './recorder';

const T = (d: number, minute = 480) => timeOf(dayOf(2025, 3, d), minute);

/** A project from Monday 3 March 2025: A (2 days), B (3 days, after A) and C (1 day, after B). */
function sample(): PlanCtl {
  const ctl = new PlanCtl();
  ctl.project = { ...ctl.project, start: T(3), resources: [{ ...newResource('Ana'), id: 'ana', rate: 10, overtimeRate: 20 }] };
  for (const [name, duration] of [['A', 960], ['B', 1440], ['C', 480]] as const) ctl.add({ name, duration });
  ctl.commitCell(1, 'predecessors', '1');
  ctl.commitCell(2, 'predecessors', '2');
  return ctl;
}
const starts = (ctl: PlanCtl) => ctl.sched!.tasks.map((t) => formatTime(t.start, false));
const command = (ctl: PlanCtl, id: string) => planCommands({ ctl, openDialog: () => undefined } as unknown as PlanUI).find((c) => c.id === id)!;

describe('inactive tasks in the program', () => {
  it('the command inactivates and activates the selected tasks, in one step', () => {
    const ctl = sample();
    ctl.select(1);
    const c = command(ctl, 'plan.task.active');
    expect(c.checked!()).toBe(false);
    c.run();
    expect([c.checked!(), starts(ctl)[2]]).toEqual([true, '05/03/2025']);
    expect(taskValue(ctl.ctx!, 1, 'active')).toBe(false);
    ctl.undo();
    expect(starts(ctl)[2]).toBe('10/03/2025');
    c.run();
    c.run();
    expect(ctl.project.tasks[1]!.inactive).toBeUndefined();
  });

  it('is written in the table and refused for work under way', () => {
    const ctl = sample();
    expect(ctl.commitCell(1, 'active', 'No')).toBeNull();
    expect(ctl.project.tasks[1]!.inactive).toBe(true);
    expect(ctl.commitCell(1, 'percent', '50')).toMatch(/inactiva/);
    ctl.select(1);
    ctl.setPercent(100);
    expect(ctl.project.tasks[1]!.percent).toBe(0);
    ctl.commitCell(0, 'percent', '50');
    expect(ctl.commitCell(0, 'active', 'No')).toMatch(/avance/);
    ctl.select(0);
    ctl.toggleActive();
    expect([ctl.project.tasks[0]!.inactive, ctl.message]).toEqual([undefined, 'Las tareas con avance no se pueden desactivar.']);
  });

  it('is recorded in a macro, and a macro can set it', () => {
    const ctl = sample();
    const before = ctl.project;
    ctl.select(1);
    ctl.toggleActive();
    expect(describeChange(before, ctl.project)).toEqual({ lines: ['ActiveProject.Tasks(2).Active = False'], unsupported: [] });
    ctl.macros = [{ name: 'M', code: 'Sub Prueba()\n  ActiveProject.Tasks(2).Active = True\n  ActiveProject.Resources(1).OvertimeRate = 33\nEnd Sub' }];
    ctl.contentEnabled = true;
    expect(ctl.macroRt.run('Prueba').error ?? '').toBe('');
    expect([ctl.project.tasks[1]!.inactive, ctl.project.resources[0]!.overtimeRate]).toEqual([undefined, 33]);
  });

  it('says that a macro cannot tell how a resource works on a task', () => {
    const ctl = sample();
    ctl.commitCell(0, 'resources', 'Ana');
    const before = ctl.project;
    ctl.patch(0, { assignments: [{ ...before.tasks[0]!.assignments[0]!, overtime: 60 }] });
    expect(describeChange(before, ctl.project).unsupported).toEqual(['horas extra, contornos y tablas de costos de las asignaciones']);
  });
});

describe('scheduling from the finish in the program', () => {
  const backwards = () => {
    const ctl = sample();
    ctl.commit({ ...ctl.project, fromFinish: true, finish: T(28, 1020) });
    return ctl;
  };

  it('keeps the start of the project at what comes out', () => {
    const ctl = backwards();
    expect(starts(ctl)).toEqual(['21/03/2025', '25/03/2025', '28/03/2025']);
    expect(formatTime(ctl.project.start, false)).toBe('21/03/2025');
    ctl.commit({ ...ctl.project, finish: T(21, 1020) });
    expect([starts(ctl)[0], formatTime(ctl.project.start, false)]).toEqual(['14/03/2025', '14/03/2025']);
  });

  it('writes a date as a limit on that side, and new tasks as late as possible', () => {
    const ctl = backwards();
    ctl.add({ name: 'Nueva' });
    expect(ctl.project.tasks[3]!.constraint.type).toBe('alap');
    ctl.commitCell(3, 'finish', '19/03/2025');
    expect(ctl.project.tasks[3]!.constraint.type).toBe('fnlt');
    ctl.commitCell(3, 'start', '18/03/2025');
    expect(ctl.project.tasks[3]!.constraint.type).toBe('snlt');
    expect(starts(ctl)[3]).toBe('18/03/2025');
    // dragged on the chart or the calendar
    ctl.moveTask(3, -4);
    expect([ctl.project.tasks[3]!.constraint.type, starts(ctl)[3]]).toEqual(['snlt', '14/03/2025']);
  });
});

describe('updating the project from the program', () => {
  it('marks the selected tasks on track at the status date', () => {
    const ctl = sample();
    ctl.setStatusDate(T(5, 1020));
    ctl.selectAll();
    ctl.markOnTrack();
    expect(ctl.project.tasks.map((t) => t.percent)).toEqual([100, 33, 0]);
    expect(ctl.message).toMatch(/2 tareas actualizadas/);
    ctl.undo();
    expect(ctl.project.tasks.map((t) => t.percent)).toEqual([0, 0, 0]);
  });

  it('reschedules what is not done, for all or only the selected tasks', () => {
    const ctl = sample();
    ctl.select(0);
    expect(ctl.updateProgress(T(17), 'reschedule', true)).toBe(1);
    expect(starts(ctl)).toEqual(['17/03/2025', '19/03/2025', '24/03/2025']);
    expect(ctl.updateProgress(T(17), 'reschedule', false)).toBe(0);
  });
});

describe('editing who works on a task', () => {
  it('keeps overtime, contour and rate table through the table and the team planner', () => {
    const ctl = sample();
    ctl.commit({ ...ctl.project, resources: [...ctl.project.resources, { ...newResource('Beto'), id: 'beto' }] });
    ctl.commitCell(0, 'resources', 'Ana');
    ctl.patch(0, { assignments: [{ ...ctl.project.tasks[0]!.assignments[0]!, overtime: 60, contour: 'bell', rateTable: 1 }] });
    ctl.commitCell(0, 'resources', 'Ana[50%]');
    expect(ctl.project.tasks[0]!.assignments[0]).toMatchObject({ units: 0.5, overtime: 60, contour: 'bell', rateTable: 1 });
    ctl.plannerMove(0, 'ana', 'beto', 0);
    const moved = ctl.project.tasks[0]!.assignments[0]!;
    expect(moved).toMatchObject({ resource: 'beto', overtime: 60, contour: 'bell' });
    expect(moved.rateTable).toBeUndefined();
  });
});

describe('recurring tasks in the program', () => {
  it('creates one before the selected row and changes it', () => {
    const ctl = sample();
    ctl.select(2);
    expect(ctl.saveRecurring('Control', { freq: 'weekly', every: 1, days: [1], from: dayOf(2025, 3, 3), count: 3, duration: 60 })).toBeNull();
    expect(ctl.project.tasks.map((t) => t.name)).toEqual(['A', 'B', 'Control', 'Control 1', 'Control 2', 'Control 3', 'C']);
    expect(ctl.active).toBe(2);
    expect(ctl.saveRecurring('Control', { freq: 'weekly', every: 2, days: [1], from: dayOf(2025, 3, 3), count: 2, duration: 60 }, ctl.activeTask!.id)).toBeNull();
    expect(ctl.project.tasks).toHaveLength(6);
    expect(starts(ctl).slice(3, 5)).toEqual(['03/03/2025', '17/03/2025']);
    expect(ctl.saveRecurring('X', { freq: 'daily', every: 1, from: 10, until: 1, duration: 60 })).toMatch(/ninguna vez/);
  });
});
