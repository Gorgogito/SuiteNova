import { updateTask } from './ops';
import { subtreeEnd, type Project, type Task, type Time } from './model';
import { finishWithSplits, schedule, type Schedule } from './schedule';

/**
 * `percent`: set the percent complete each task should have by the date. `complete`: only mark 100 % what should be
 * finished. `reschedule`: move the work not done so that it starts after the date.
 */
export type UpdateMode = 'percent' | 'complete' | 'reschedule';

export interface UpdateResult {
  project: Project;
  /** Tasks that changed. */
  changed: number;
}

/** "Update project" of Microsoft Project, for the whole project or for `ids` (with their sub-tasks). */
export function updateProgress(p: Project, s: Schedule, date: Time, mode: UpdateMode, ids?: string[]): UpdateResult {
  const scope = ids ? new Set<number>() : null;
  if (scope) {
    p.tasks.forEach((t, i) => {
      if (ids!.includes(t.id)) for (let k = i; k < subtreeEnd(p.tasks, i); k++) scope.add(k);
    });
  }
  let next = p;
  let now = s;
  let changed = 0;
  for (let i = 0; i < p.tasks.length; i++) {
    if (scope && !scope.has(i)) continue;
    const task = next.tasks[i]!;
    // a rescheduled predecessor moves its successors: they are read as they stand now
    const st = now.tasks[i]!;
    if (st.summary || st.inactive || task.percent >= 100) continue;
    const cal = now.taskCalendars[i]!;
    let patch: Partial<Task> | null = null;
    if (mode !== 'reschedule') {
      let percent = task.percent;
      if (st.milestone ? st.start <= date : st.finish <= date) percent = 100;
      else if (mode === 'percent' && st.start < date && st.duration > 0) {
        const worked = st.segments.reduce((a, seg) => a + cal.workBetween(seg.start, Math.max(seg.start, Math.min(seg.finish, date))), 0);
        percent = Math.max(percent, Math.min(99, Math.round((worked / st.duration) * 100)));
      }
      if (percent !== task.percent) patch = { percent };
    } else if (task.percent <= 0) {
      if (st.start < date) {
        if (task.manual) {
          const start = cal.nextStart(date);
          patch = { manualStart: start, manualFinish: st.duration > 0 ? cal.addWork(start, st.duration) : start };
        } else patch = { constraint: { type: 'snet', date } };
      }
    } else if (st.duration > 0) {
      const done = Math.round((st.duration * task.percent) / 100);
      const doneAt = finishWithSplits(cal, st.start, done, task.splits.filter((x) => x.after < done)).finish;
      const here = task.splits.find((x) => x.after === done);
      const resumes = cal.nextStart(here ? cal.addWork(doneAt, Math.max(0, here.gap)) : doneAt);
      if (done > 0 && done < st.duration && resumes < cal.nextStart(date)) {
        if (task.manual) {
          patch = { manualStart: st.start, manualFinish: cal.addWork(cal.nextStart(date), st.duration - done) };
        } else {
          const splits = [...task.splits.filter((x) => x.after < done), { after: done, gap: cal.workBetween(doneAt, cal.nextStart(date)) }, ...task.splits.filter((x) => x.after > done)];
          patch = { splits };
        }
      }
    }
    if (!patch) continue;
    next = updateTask(next, task.id, patch);
    changed++;
    if (mode === 'reschedule') now = schedule(next);
  }
  return { project: next, changed };
}
