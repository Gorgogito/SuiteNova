import { CalendarSet } from './calendar';
import { dateOfDay, dayOf, dowOf, newId, newTask, subtreeEnd, timeOf, type Day, type Project, type Recurrence, type Task } from './model';

/** The most times a series may repeat. */
export const MAX_OCCURRENCES = 500;

const daysInMonth = (y: number, m: number): number => dateOfDay(dayOf(y, m + 2, 1) - 1).getUTCDate();

/** The day of a month that a monthly or yearly series falls on. */
function dayInMonth(r: Recurrence, y: number, m: number): Day {
  const length = daysInMonth(y, m);
  if (r.nth) {
    const first = dayOf(y, m + 1, 1);
    const offset = (r.nth.dow - dowOf(first) + 7) % 7;
    if (r.nth.week >= 5) return first + offset + 7 * Math.floor((length - 1 - offset) / 7);
    return first + offset + 7 * (Math.max(1, r.nth.week) - 1);
  }
  return dayOf(y, m + 1, Math.max(1, Math.min(r.day ?? 1, length)));
}

/** The days a series falls on, before moving the ones that are not working days. */
export function occurrences(r: Recurrence, isWorking: (d: Day) => boolean): Day[] {
  const every = Math.max(1, Math.round(r.every));
  const limit = r.count !== undefined ? Math.max(0, Math.min(MAX_OCCURRENCES, Math.round(r.count))) : MAX_OCCURRENCES;
  const last = r.count === undefined ? (r.until ?? r.from) : Infinity;
  const out: Day[] = [];
  /** False once the series is over. */
  const add = (d: Day): boolean => {
    if (d < r.from) return true;
    if (out.length >= limit || d > last) return false;
    out.push(d);
    return true;
  };
  // no series needs to look further than this
  const horizon = r.from + 366 * 200;
  if (r.freq === 'daily') {
    if (r.workdays) {
      for (let d = r.from, n = 0; d < horizon; d++) {
        if (!isWorking(d)) continue;
        if (n++ % every === 0 && !add(d)) break;
      }
    } else for (let d = r.from; d < horizon && add(d); d += every);
  } else if (r.freq === 'weekly') {
    const monday = r.from - ((dowOf(r.from) + 6) % 7);
    const days = [...new Set(r.days?.length ? r.days : [dowOf(r.from)])].map((d) => (d + 6) % 7).sort((a, b) => a - b);
    for (let week = monday; week < horizon; week += 7 * every) if (!days.every((d) => add(week + d))) break;
  } else {
    const start = dateOfDay(r.from);
    let y = start.getUTCFullYear();
    let m = r.freq === 'yearly' ? (r.month ?? start.getUTCMonth()) : start.getUTCMonth();
    for (let k = 0; k < 2400 && y < 2200; k++) {
      if (!add(dayInMonth(r, y, m))) break;
      if (r.freq === 'yearly') y += every;
      else {
        m += every;
        y += Math.floor(m / 12);
        m %= 12;
      }
    }
  }
  return out;
}

/** The sub-tasks of a series: each one is held to its day (or the next working one) by a constraint, as in Project. */
function childrenOf(p: Project, name: string, outline: number, r: Recurrence): Task[] {
  const cal = new CalendarSet(p.calendars, p.calendar, p.timeZone).default;
  const days = occurrences(r, (d) => cal.periodsOf(d).length > 0);
  return days.map((day, k) => ({
    ...newTask(`${name} ${k + 1}`, outline),
    duration: Math.max(0, Math.round(r.duration)),
    elapsed: !!r.elapsed,
    constraint: { type: p.fromFinish ? ('mso' as const) : ('snet' as const), date: cal.nextStart(timeOf(day)) },
  }));
}

export interface RecurringResult {
  project: Project;
  /** Row of the summary task. */
  index: number;
  /** Times the task repeats. */
  count: number;
  error?: string;
}

const none = (p: Project, index: number): RecurringResult => ({ project: p, index, count: 0, error: 'Con esos datos la tarea no se repite ninguna vez.' });

/** Insert a recurring task before row `at` (at the end when there is none): a summary with a sub-task per time. */
export function insertRecurring(p: Project, at: number, name: string, r: Recurrence): RecurringResult {
  const index = Math.max(0, Math.min(p.tasks.length, at));
  const outline = Math.min(8, p.tasks[index]?.outline ?? 1);
  const children = childrenOf(p, name, outline + 1, r);
  if (!children.length) return none(p, index);
  const summary: Task = { ...newTask(name, outline), recurrence: r };
  const tasks = [...p.tasks];
  tasks.splice(index, 0, summary, ...children);
  return { project: { ...p, tasks }, index, count: children.length };
}

/** Change a recurring task: its sub-tasks are made again, keeping what was done to the ones with the same number. */
export function editRecurring(p: Project, id: string, name: string, r: Recurrence): RecurringResult {
  const index = p.tasks.findIndex((t) => t.id === id);
  const summary = p.tasks[index];
  if (!summary) return { project: p, index: -1, count: 0, error: 'La tarea no existe.' };
  const end = subtreeEnd(p.tasks, index);
  const old = p.tasks.slice(index + 1, end).filter((t) => t.outline === summary.outline + 1);
  const made = childrenOf(p, name, summary.outline + 1, r);
  if (!made.length) return none(p, index);
  const children = made.map((t, k) => {
    const was = old[k];
    if (!was) return { ...t, id: newId('t') };
    // a name the user changed stays
    const renamed = was.name !== `${summary.name} ${k + 1}`;
    return { ...was, name: renamed ? was.name : t.name, duration: t.duration, elapsed: t.elapsed, constraint: t.constraint };
  });
  const kept = new Set(children.map((t) => t.id));
  const gone = new Set(p.tasks.slice(index + 1, end).map((t) => t.id).filter((x) => !kept.has(x)));
  const tasks = [...p.tasks.slice(0, index), { ...summary, name, recurrence: r }, ...children, ...p.tasks.slice(end)].map((t) => (t.links.some((l) => gone.has(l.task)) ? { ...t, links: t.links.filter((l) => !gone.has(l.task)) } : t));
  return { project: { ...p, tasks }, index, count: children.length };
}
