/**
 * Copying tasks and cells. Tasks travel whole (with their sub-tasks, the links among them, their resources, calendars and
 * custom fields), so they can be pasted into the same project or into another one; cells travel as a table of text with
 * tabs, which is what spreadsheets put on the clipboard and read from it.
 */
import { newId, newProject, subtreeEnd, type Baseline, type BaselineEntry, type Link, type Project, type Task } from './model';
import { parseProject, serializeProject } from './io';
import { wouldCycle } from './ops';

/** A link between a copied task and one that stayed. */
export interface OutsideLink {
  /** Id of the successor. */
  to: string;
  link: Link;
}

export interface TaskClip {
  /** The copied tasks and what they use, as a project of their own. */
  project: Project;
  /** The tasks were cut: pasting them back where they were gives them their identity, outside links and baselines again. */
  cut: boolean;
  outside: OutsideLink[];
  /** Per baseline index, the saved values of the tasks that were cut. */
  baselines: Record<string, BaselineEntry>[];
}

/** The tasks with those ids and everything under them, in the order of the project. */
export function branchIds(p: Project, ids: string[]): string[] {
  const wanted = new Set(ids);
  const out = new Set<string>();
  p.tasks.forEach((t, i) => {
    if (wanted.has(t.id)) for (let k = i; k < subtreeEnd(p.tasks, i); k++) out.add(p.tasks[k]!.id);
  });
  return p.tasks.filter((t) => out.has(t.id)).map((t) => t.id);
}

export function copyTasks(p: Project, ids: string[], cut = false): TaskClip {
  const inside = new Set(branchIds(p, ids));
  const tasks = p.tasks.filter((t) => inside.has(t.id));
  // the copy starts at the top level, keeping the depths among its tasks
  const top = Math.min(...tasks.map((t) => t.outline), 9) - 1;
  let level = 0;
  const outlines = tasks.map((t) => (level = Math.max(1, Math.min(level + 1, t.outline - top))));
  const used = new Set(tasks.flatMap((t) => t.assignments.map((a) => a.resource)));
  const resources = p.resources.filter((r) => used.has(r.id));
  // calendars in use, with the ones they are based on
  const calendars = new Set<string>([p.calendar]);
  for (const id of [...tasks.map((t) => t.calendar), ...resources.map((r) => r.calendar)]) {
    for (let c = p.calendars.find((x) => x.id === id); c && !calendars.has(c.id); c = p.calendars.find((x) => x.id === c!.base)) calendars.add(c.id);
  }
  const clip: Project = {
    ...newProject(p.name, p.start),
    calendar: p.calendar,
    calendars: p.calendars.filter((c) => calendars.has(c.id)),
    minutesPerDay: p.minutesPerDay,
    minutesPerWeek: p.minutesPerWeek,
    daysPerMonth: p.daysPerMonth,
    tasks: tasks.map((t, i) => ({ ...t, outline: outlines[i]!, links: t.links.filter((l) => inside.has(l.task)) })),
    resources,
    customFields: p.customFields,
  };
  const outside: OutsideLink[] = [];
  if (cut) {
    for (const t of p.tasks) {
      for (const l of t.links) if (inside.has(t.id) !== inside.has(l.task)) outside.push({ to: t.id, link: l });
    }
  }
  const baselines = p.baselines.map((b) => (cut && b ? Object.fromEntries(Object.entries(b.tasks).filter(([id]) => inside.has(id))) : {}));
  return { project: clip, cut, outside, baselines };
}

const CLIP_FORMAT = 'novaplan-tasks';

export const writeTaskClip = (clip: TaskClip): string => JSON.stringify({ format: CLIP_FORMAT, project: serializeProject(clip.project), cut: clip.cut, outside: clip.outside, baselines: clip.baselines });

const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];

/** The tasks of a clipboard text of our own, checked; null when it is something else or damaged. */
export function readTaskClip(text: string): TaskClip | null {
  try {
    const raw = JSON.parse(text) as { format?: unknown; project?: unknown; cut?: unknown; outside?: unknown; baselines?: unknown };
    if (raw.format !== CLIP_FORMAT || typeof raw.project !== 'string') return null;
    const project = parseProject(raw.project);
    const outside = (Array.isArray(raw.outside) ? (raw.outside as OutsideLink[]) : []).filter(
      (o) => typeof o?.to === 'string' && typeof o.link?.task === 'string' && LINK_TYPES.includes(o.link.type) && Number.isFinite(o.link.lag),
    );
    const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    const baselines = (Array.isArray(raw.baselines) ? (raw.baselines as unknown[]) : []).map((b) =>
      Object.fromEntries(Object.entries((b ?? {}) as Record<string, BaselineEntry>).filter(([, e]) => e && [e.start, e.finish, e.duration, e.work, e.cost].every(num))),
    );
    return { project, cut: raw.cut === true, outside, baselines };
  } catch {
    return null;
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Insert the tasks of a clip before the task at `at` (at the end when `at` is past the last one). Resources, calendars and
 * custom fields are matched with the ones of the project (by identity, then by name) and added when missing.
 */
export function pasteTasks(p: Project, at: number, clip: TaskClip): { project: Project; index: number; count: number } {
  const src = clip.project;
  const index = Math.max(0, Math.min(p.tasks.length, at));
  if (!src.tasks.length) return { project: p, index, count: 0 };

  const calendars = [...p.calendars];
  const calendarMap = new Map<string, string>();
  const mapCalendar = (id: string | null): string | null => {
    if (id === null) return null;
    const known = calendarMap.get(id);
    if (known) return known;
    const theirs = src.calendars.find((c) => c.id === id);
    const mine = calendars.find((c) => c.id === id) ?? (theirs && calendars.find((c) => same(c.name, theirs.name)));
    if (mine) {
      calendarMap.set(id, mine.id);
      return mine.id;
    }
    if (!theirs) return null;
    calendarMap.set(id, theirs.id);
    calendars.push({ ...theirs, base: mapCalendar(theirs.base) });
    return theirs.id;
  };

  const customFields = [...p.customFields];
  const fieldMap = new Map<string, string>();
  for (const f of src.customFields) {
    const mine = customFields.find((c) => c.id === f.id) ?? customFields.find((c) => c.target === f.target && c.type === f.type && same(c.name, f.name));
    if (mine) fieldMap.set(f.id, mine.id);
    else if (src.tasks.some((t) => t.custom[f.id] != null) || src.resources.some((r) => r.custom[f.id] != null)) {
      customFields.push(f);
      fieldMap.set(f.id, f.id);
    }
  }
  const mapCustom = <T extends Record<string, unknown>>(values: T): T => Object.fromEntries(Object.entries(values).flatMap(([k, v]) => (fieldMap.has(k) ? [[fieldMap.get(k)!, v]] : []))) as T;

  const resources = [...p.resources];
  const resourceMap = new Map<string, string>();
  for (const r of src.resources) {
    const mine = resources.find((x) => x.id === r.id) ?? resources.find((x) => same(x.name, r.name));
    if (mine) resourceMap.set(r.id, mine.id);
    else {
      resources.push({ ...r, calendar: mapCalendar(r.calendar), custom: mapCustom(r.custom) });
      resourceMap.set(r.id, r.id);
    }
  }

  // cut tasks that are not in the project keep their identity: the paste is then a move
  const present = new Set(p.tasks.map((t) => t.id));
  const move = clip.cut && src.tasks.every((t) => !present.has(t.id));
  const ids = new Map(src.tasks.map((t) => [t.id, move ? t.id : newId('t')]));

  // the first one takes the level of the place; the rest keep their depth below it, never jumping a level
  const level = p.tasks[index]?.outline ?? p.tasks[index - 1]?.outline ?? 1;
  const delta = level - src.tasks[0]!.outline;
  let before = index > 0 ? p.tasks[index - 1]!.outline : 0;
  const pasted: Task[] = src.tasks.map((t) => {
    const outline = Math.max(1, Math.min(before + 1, 9, t.outline + delta));
    before = outline;
    const copy: Task = {
      ...t,
      id: ids.get(t.id)!,
      outline,
      calendar: mapCalendar(t.calendar),
      custom: mapCustom(t.custom),
      links: t.links.map((l) => ({ ...l, task: ids.get(l.task)! })).filter((l) => !!l.task),
      assignments: t.assignments.flatMap((a) => (resourceMap.has(a.resource) ? [{ ...a, resource: resourceMap.get(a.resource)! }] : [])),
    };
    if (!move) delete copy.origin;
    return copy;
  });
  const tasks = [...p.tasks];
  tasks.splice(index, 0, ...pasted);
  let next: Project = { ...p, tasks, resources, calendars, customFields };

  if (move) {
    for (const o of clip.outside) {
      const to = next.tasks.find((t) => t.id === o.to);
      if (!to || !next.tasks.some((t) => t.id === o.link.task) || to.links.some((l) => l.task === o.link.task) || wouldCycle(next, o.link.task, o.to)) continue;
      next = { ...next, tasks: next.tasks.map((t) => (t.id === o.to ? { ...t, links: [...t.links, o.link] } : t)) };
    }
    const baselines = next.baselines.map((b, i): Baseline | null => (b && clip.baselines[i] ? { ...b, tasks: { ...b.tasks, ...clip.baselines[i] } } : b));
    next = { ...next, baselines };
  }
  return { project: next, index, count: pasted.length };
}

// ---------- cells ----------

/** A table to text with tabs; a cell with a tab, a line break or a leading quote goes between quotes. */
export function formatTable(rows: string[][]): string {
  return rows.map((r) => r.map((c) => (/[\t\r\n]|^"/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\r\n');
}

/** Text with tabs (as copied from a spreadsheet) to rows of cells. The line break that closes the last row is not a row. */
export function parseTable(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    let cell = '';
    if (text[i] === '"') {
      let j = i + 1;
      let quoted = '';
      let closed = false;
      while (j < n) {
        if (text[j] === '"' && text[j + 1] === '"') {
          quoted += '"';
          j += 2;
        } else if (text[j] === '"') {
          closed = true;
          j++;
          break;
        } else quoted += text[j++];
      }
      // a quote that does not close a whole cell is just a character
      if (closed && (j >= n || '\t\r\n'.includes(text[j]!))) {
        cell = quoted;
        i = j;
      }
    }
    while (i < n && !'\t\r\n'.includes(text[i]!)) cell += text[i++];
    row.push(cell);
    if (i >= n) break;
    if (text[i] === '\t') {
      i++;
      if (i >= n) row.push('');
      continue;
    }
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}
