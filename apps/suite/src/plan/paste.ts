/** Writing a block of cells at once (pasting from a spreadsheet, filling down) as a single change. */
import { CalendarSet, freshTask, isSummary, parseDateTime, dayOfTime, nowIn, setDuration, type Project } from '@suitenova/plan-core';
import { applyCell, clearCell } from './columns';

/** The text to write in some columns of the task at row `index` (rows past the last one are new tasks). */
export interface RowWrite {
  index: number;
  values: [column: string, text: string][];
}

export interface CellError {
  index: number;
  column: string;
  error: string;
}

export interface Written {
  project: Project;
  errors: CellError[];
  /** Tasks added at the end. */
  added: number;
}

// what decides how the rest is read goes first; resources change the work that dates and durations are read against
const ORDER = ['name', 'type', 'manual', 'effortDriven', 'elapsed', 'duration', 'resources', 'start', 'finish'];
const rank = (column: string) => {
  const i = ORDER.indexOf(column);
  return i < 0 ? ORDER.length : i;
};

export function writeRows(start: Project, rows: RowWrite[]): Written {
  let p = start;
  const errors: CellError[] = [];
  // rows past the end become tasks, one after another, at the level of the last task
  const last = rows.reduce((a, r) => Math.max(a, r.index), -1);
  const added = Math.max(0, last + 1 - p.tasks.length);
  if (added) {
    const outline = p.tasks[p.tasks.length - 1]?.outline ?? 1;
    p = { ...p, tasks: [...p.tasks, ...Array.from({ length: added }, () => freshTask(p, '', outline))] };
  }

  const write = (index: number, column: string, text: string) => {
    // an empty cell empties
    if (!text.trim()) {
      p = clearCell({ p }, index, column) ?? p;
      return;
    }
    const r = applyCell({ p }, index, column, text);
    if ('error' in r) errors.push({ index, column, error: r.error });
    else p = r.project;
  };
  // a cell that cannot be written (a summary, a calculated column) is left alone; an empty one over an empty one too
  const writable = (index: number, column: string) => {
    const summary = isSummary(p.tasks, index);
    return !summary || column === 'name' || column === 'notes' || column.startsWith('custom:');
  };

  for (const row of rows) {
    const values = new Map(row.values);
    const sorted = [...values].filter(([c]) => c !== 'predecessors').sort((a, b) => rank(a[0]) - rank(b[0]));
    for (const [column, text] of sorted) {
      if (!writable(row.index, column)) continue;
      // a start and a finish pasted together are a start and a length: two constraints would not both fit
      if (column === 'finish' && values.get('start')?.trim() && text.trim() && !p.tasks[row.index]!.manual) {
        if (!values.has('duration')) lengthFrom(row.index, values.get('start')!, text);
        continue;
      }
      write(row.index, column, text);
    }
  }
  // links last: they may point at rows that were just added
  for (const row of rows) {
    const text = row.values.find(([c]) => c === 'predecessors')?.[1];
    if (text !== undefined && writable(row.index, 'predecessors')) write(row.index, 'predecessors', text);
  }
  return { project: p, errors, added };

  function lengthFrom(index: number, from: string, to: string) {
    const today = dayOfTime(nowIn(p.timeZone));
    const a = parseDateTime(from, 480, today);
    const b = parseDateTime(to, 1020, today);
    if (a === null || b === null || b < a) {
      errors.push({ index, column: 'finish', error: b === null ? 'Escribe una fecha como 14/03/2025, 14/3 10:30, 14 mar o lun.' : 'El fin no puede ser anterior al comienzo.' });
      return;
    }
    const t = p.tasks[index]!;
    const cals = new CalendarSet(p.calendars, p.calendar);
    const minutes = (t.elapsed ? cals.elapsed : cals.get(t.calendar)).workBetween(a, b);
    p = setDuration(p, t.id, minutes);
  }
}
