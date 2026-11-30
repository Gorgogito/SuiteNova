/** The calendar, the team planner and the timeline: where things go and what moving them changes. */
import { dayOf, dowOf, newResource, timeOf } from '@suitenova/plan-core';
import { describe, expect, it } from 'vitest';
import { PlanCtl } from './ctl';
import { addMonths, daysOf, monthStart, monthWeeks, packLanes, timelineLanes, weekBars, type TimelineItem } from './layout';
import { describeChange } from './recorder';

const day = (m: number, d: number) => dayOf(2025, m, d);
const T = (m: number, d: number, minute = 480) => timeOf(day(m, d), minute);

/** A project from Monday 3 March 2025: A (2 days), B (3 days, after A), C (1 day) and a milestone. */
function sample(): PlanCtl {
  const ctl = new PlanCtl();
  ctl.project = { ...ctl.project, start: T(3, 3) };
  for (const [name, duration] of [['A', 960], ['B', 1440], ['C', 480], ['Fin', 0]] as const) ctl.add({ name, duration });
  ctl.commitCell(1, 'predecessors', '1');
  ctl.commitCell(3, 'predecessors', '2');
  return ctl;
}
const start = (ctl: PlanCtl, i: number) => ctl.sched!.tasks[i]!.start;

describe('placing bars', () => {
  it('shares lanes between items that do not touch', () => {
    const placed = packLanes([[0, 3], [1, 2], [3, 5], [2, 4]], (x) => x[0]!, (x) => x[1]!);
    expect(placed.map((p) => [p.item[0], p.lane])).toEqual([[0, 0], [1, 1], [2, 1], [3, 0]]);
  });

  it('lays out the weeks of a month from Monday', () => {
    const weeks = monthWeeks(monthStart(day(3, 20)));
    expect(weeks).toHaveLength(6);
    expect([weeks[0]![0], weeks[5]![6]]).toEqual([day(2, 24), day(4, 6)]);
    expect(weeks.every((w) => dowOf(w[0]!) === 1 && w.length === 7)).toBe(true);
    // a month that starts on Monday and has four weeks
    expect(monthWeeks(dayOf(2027, 2, 1))).toHaveLength(4);
    expect(addMonths(day(12, 1), 1)).toBe(dayOf(2026, 1, 1));
    expect(addMonths(day(1, 1), -1)).toBe(dayOf(2024, 12, 1));
  });

  it('cuts the bar of a task at the ends of each week', () => {
    const tasks = [{ index: 0, first: day(3, 5), last: day(3, 12) }, { index: 1, first: day(3, 6), last: day(3, 6) }];
    expect(weekBars(day(3, 3), tasks)).toEqual([
      { index: 0, column: 2, span: 5, lane: 0, before: false, after: true },
      { index: 1, column: 3, span: 1, lane: 1, before: false, after: false },
    ]);
    expect(weekBars(day(3, 10), tasks)).toEqual([{ index: 0, column: 0, span: 3, lane: 0, before: true, after: false }]);
    expect(weekBars(day(3, 17), tasks)).toEqual([]);
  });

  it('counts a finish at midnight on the day before', () => {
    expect(daysOf({ start: T(3, 3, 0), finish: T(3, 5, 0) })).toEqual({ first: day(3, 3), last: day(3, 4) });
    expect(daysOf({ start: T(3, 3), finish: T(3, 3) })).toEqual({ first: day(3, 3), last: day(3, 3) });
  });

  it('keeps the labels of the timeline apart and inside the drawing', () => {
    const item = (index: number, x1: number, x2: number, kind: TimelineItem['kind']): TimelineItem => ({ index, x1, x2, kind, text: 100 });
    const r = timelineLanes([item(0, 10, 200, 'bar'), item(1, 150, 300, 'bar'), item(2, 202, 280, 'bar'), item(3, 0, 20, 'callout'), item(4, 30, 60, 'callout'), item(5, 990, 990, 'milestone')], 1000);
    expect(r.bars.map((b) => [b.index, b.lane])).toEqual([[0, 0], [1, 1], [2, 0]]);
    expect(r.callouts.map((c) => [c.left, c.lane])).toEqual([[4, 0], [4, 1]]);
    expect(r.milestones[0]!.left).toBe(896);
  });
});

describe('moving from the calendar and the team planner', () => {
  it('moves a task some days as one step, with a constraint or its manual dates', () => {
    const ctl = sample();
    ctl.moveTask(2, 3);
    expect(start(ctl, 2)).toBe(T(3, 6));
    expect(ctl.project.tasks[2]!.constraint.type).toBe('snet');
    ctl.undo();
    expect(start(ctl, 2)).toBe(T(3, 3));
    ctl.select(2);
    ctl.setManual(true);
    ctl.moveTask(2, 1);
    expect(ctl.project.tasks[2]!.manualStart).toBe(T(3, 4));
  });

  it('a drag in steps is measured from where the task was', () => {
    const ctl = sample();
    for (const days of [1, 2, 3]) ctl.previewMove(2, T(3, 3) + days * 1440);
    ctl.endGesture(true);
    expect(start(ctl, 2)).toBe(T(3, 6));
    expect(ctl.sched!.tasks[2]!.finish).toBe(T(3, 6, 1020));
  });

  it('gives a task to someone else, to nobody, or moves it, in one step', () => {
    const ctl = sample();
    const [ana, beto] = [newResource('Ana'), newResource('Beto')];
    ctl.commit({ ...ctl.project, resources: [ana, beto] });
    ctl.commitCell(2, 'resources', 'Ana[50%]');
    const before = ctl.project;
    ctl.plannerMove(2, ana.id, beto.id, 2);
    expect(ctl.project.tasks[2]!.assignments.map((a) => [a.resource, a.units])).toEqual([[beto.id, 0.5]]);
    expect(start(ctl, 2)).toBe(T(3, 5));
    ctl.undo();
    expect(ctl.project).toBe(before);
    ctl.plannerMove(2, ana.id, null, 0);
    expect(ctl.project.tasks[2]!.assignments).toEqual([]);
    ctl.plannerMove(2, null, ana.id, 0);
    expect(ctl.project.tasks[2]!.assignments.map((a) => a.units)).toEqual([1]);
    // to someone who already has it: it only leaves the other
    ctl.commitCell(2, 'resources', 'Ana; Beto');
    ctl.plannerMove(2, ana.id, beto.id, 0);
    expect(ctl.project.tasks[2]!.assignments.map((a) => a.resource)).toEqual([beto.id]);
    const still = ctl.project;
    ctl.plannerMove(2, beto.id, beto.id, 0);
    expect(ctl.project).toBe(still);
  });
});

describe('the timeline', () => {
  it('shows and takes off the selected tasks, and starts with summaries and milestones', () => {
    const ctl = sample();
    ctl.select(1);
    ctl.shift(1);
    ctl.addOverviewToTimeline();
    expect(ctl.project.tasks.map((t) => t.timeline)).toEqual(['bar', undefined, undefined, 'bar']);
    ctl.selectRow(2);
    ctl.setTimeline('callout');
    expect(ctl.project.tasks[2]!.timeline).toBe('callout');
    ctl.setTimeline(undefined);
    expect('timeline' in ctl.project.tasks[2]!).toBe(false);
    ctl.undo();
    expect(ctl.project.tasks[2]!.timeline).toBe('callout');
    const next = { ...ctl.project, tasks: ctl.project.tasks.map((t) => ({ ...t, timeline: 'bar' as const })) };
    expect(describeChange(ctl.project, next).unsupported).toEqual(['línea de tiempo']);
  });

  it('takes every task of a short project without summaries or milestones', () => {
    const ctl = new PlanCtl();
    ctl.add({ name: 'Una', duration: 480 });
    ctl.add({ name: 'Otra', duration: 480 });
    ctl.addOverviewToTimeline();
    expect(ctl.project.tasks.map((t) => t.timeline)).toEqual(['bar', 'bar']);
  });
});
