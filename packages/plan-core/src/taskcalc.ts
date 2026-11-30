import type { Assignment, Contour, Resource, Task } from './model';

/** Percent of its units that a resource works in each tenth of its time, as in Microsoft Project. */
export const CONTOURS: Record<Contour, number[]> = {
  back: [10, 15, 25, 50, 50, 75, 75, 100, 100, 100],
  front: [100, 100, 100, 75, 75, 50, 50, 25, 15, 10],
  doublePeak: [25, 50, 100, 50, 25, 25, 50, 100, 50, 25],
  earlyPeak: [25, 50, 100, 100, 75, 50, 50, 25, 15, 10],
  latePeak: [10, 15, 25, 50, 50, 75, 100, 100, 50, 25],
  bell: [10, 20, 40, 80, 100, 100, 80, 40, 20, 10],
  turtle: [25, 50, 75, 100, 100, 100, 100, 75, 50, 25],
};

/** The share of its units a resource works on average (flat = 1). */
export const contourAverage = (c: Contour | undefined): number => (c ? CONTOURS[c].reduce((a, x) => a + x, 0) / 1000 : 1);

/** What an assignment really puts into each minute of the task: its units, over the part it works, along its contour. */
export const loadOf = (a: Pick<Assignment, 'units' | 'span' | 'contour'>): number => a.units * (a.span ?? 1) * contourAverage(a.contour);

const workAssignments = (t: Task, resources: Resource[]): Assignment[] => t.assignments.filter((a) => resources.find((x) => x.id === a.resource)?.type === 'work');

/** Sum of the units of the work resources assigned to a task (1 = one full-time person). */
export const sumUnits = (t: Task, resources: Resource[]): number => workAssignments(t, resources).reduce((u, a) => u + a.units, 0);

/** The same, counting what each of them really works (spans and contours). */
export const effectiveUnits = (t: Task, resources: Resource[]): number => workAssignments(t, resources).reduce((u, a) => u + loadOf(a), 0);

/** Minutes of overtime of the work resources of a task. */
export const overtimeOf = (t: Task, resources: Resource[]): number => workAssignments(t, resources).reduce((u, a) => u + Math.max(0, a.overtime ?? 0), 0);

export interface Derived {
  /** Working (or elapsed) minutes the task lasts. */
  duration: number;
  /** Planned work in minutes, overtime included. */
  work: number;
  /** What the work resources really put into each minute. */
  units: number;
  /** Minutes of the work that are overtime. */
  overtime: number;
}

/**
 * Duration and work follow the task type, as in Microsoft Project: with fixed work (or effort-driven fixed units and a
 * work value) the duration is the regular work / units; otherwise the duration is the one entered and
 * work = units × duration, plus the overtime. A task of fixed duration with overtime keeps its total work as given.
 */
export function derive(t: Task, resources: Resource[]): Derived {
  const units = effectiveUnits(t, resources);
  const asked = overtimeOf(t, resources);
  const workFixed = t.work !== null && (t.type === 'work' || (t.type === 'units' && t.effortDriven));
  if (workFixed && units > 0) {
    const overtime = Math.min(asked, t.work!);
    return { duration: Math.max(0, Math.ceil((t.work! - overtime) / units - 1e-9)), work: t.work!, units, overtime };
  }
  if (t.type === 'work' && t.work !== null) return { duration: Math.max(0, t.duration), work: t.work, units, overtime: Math.min(asked, t.work) };
  const duration = Math.max(0, Math.round(t.duration));
  if (t.type === 'duration' && t.work !== null && asked > 0) return { duration, work: t.work, units, overtime: Math.min(asked, t.work) };
  return { duration, work: units * duration + asked, units, overtime: asked };
}
