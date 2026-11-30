import {
  addTask, assignResource, deleteTasks, fieldContext, filteredRows, formatDate, groupTasks, insertProject, linkTasks, moveBranch, newProject, nowIn, schedule, setBaseline, shiftOutline, splitTask, subtreeEnd, unlinkTasks, updateTask, wouldCycle,
  branchIds, copyTasks, formatTable, freshTask, insertTask, moveTasks, parentsOf, parseTable, pasteTasks, readTaskClip, writeTaskClip, type TableLayout,
  newAssignment, setAssignments, sanitizeFormat, sanitizeGantt, textStyleOf, type GanttSettings, type TaskFormat, type TextStyle, type TimeTier,
  clearBaseline, clearLeveling, levelResources, removeSplits, setLinkLanguage,
  editRecurring, insertRecurring, setActive, updateProgress, type Recurrence, type UpdateMode,
  type LevelOptions, type CustomReport, type Step,
  type Day, type FieldContext, type GroupNode, type Project, type Schedule, type Task, type Time,
} from '@suitenova/plan-core';
import { getLocale, t } from '@suitenova/core-ui';
import { DEFAULT_COLUMNS, applyCell, canStartWith, cellText, clearCell, columnDef, isEditable, type ColumnDef } from './columns';
import { writeRows, type RowWrite, type Written } from './paste';
import { MAX_PPD, MIN_PPD, SCALE_TIERS, zoomLevel } from './timescale';
import { applyOpenPolicy, type SignatureInfo } from '../macros/security';
import { MacroRecorder } from '../macros/recorder';
import { PlanRuntime } from './macros';
import { recordChange } from './recorder';

export type Scale = 'hour' | 'day' | 'week' | 'month';
export type PlanView = 'gantt' | 'calendar' | 'timeline' | 'teamPlanner' | 'network' | 'taskUsage' | 'resourceSheet' | 'resourceUsage' | 'resourceGraph' | 'reports';
export type Column = string;

/** Pixels per calendar day for each timeline scale. */
export const PX_PER_DAY: Record<Scale, number> = { hour: 288, day: 28, week: 9, month: 3 };
export const ROW_H = 28;

// predecessors are written in the language of the program: "2FC+1d" in Spanish, "2FS+1d" in English
setLinkLanguage(getLocale);

const MAX_UNDO = 100;

export const fmtDate = (d: Day): string => formatDate(d);

/** What copying puts on the clipboard: text for any program and, for whole tasks, the tasks themselves. */
export interface Copied {
  text: string;
  payload: string | null;
}

export const MIN_COLUMN = 24;
export const MAX_COLUMN = 1200;

/** The project with a task made to start at `start`: its dates when it is manual, "not before" otherwise. */
function startingAt(p: Project, i: number, start: Time, length: number): Project {
  const task = p.tasks[i]!;
  return task.manual ? updateTask(p, task.id, { manualStart: start, manualFinish: start + length }) : updateTask(p, task.id, { constraint: { type: p.fromFinish ? 'snlt' : 'snet', date: start } });
}

const sameText = (a: string, b: string) => a.replace(/\r\n?/g, '\n').replace(/\n+$/, '') === b.replace(/\r\n?/g, '\n').replace(/\n+$/, '');

export type DisplayRow =
  | { key: string; kind: 'task'; index: number }
  | { key: string; kind: 'group'; depth: number; label: string; node: GroupNode; collapsed: boolean };

export class PlanCtl {
  project: Project = newProject('Proyecto nuevo');
  /** Rows (indexes into project.tasks) that are selected; the last one is the active row. */
  selected: number[] = [];
  /** Column of the cell with the keyboard, and the other end of a range of columns (null = only that one). */
  cursorCol: Column = 'name';
  anchorCol: Column | null = null;
  /** The row a range of rows starts from. */
  private anchorRow = -1;
  /** Whole tasks are selected (by their number), not some of their cells. */
  wholeRows = false;
  /** The cursor is on the blank row after the last task, where writing starts a new one. */
  onEntry = false;
  /** What was copied last in this window. */
  clip: Copied | null = null;
  collapsed = new Set<string>();
  collapsedGroups = new Set<string>();
  view: PlanView = 'gantt';
  scale: Scale = 'week';
  showCritical = true;
  /** Baseline drawn under the bars and used for variances and earned value (0 = "Baseline"). */
  baselineShown = 0;
  columns: string[] = [...DEFAULT_COLUMNS];
  /** Widths of the columns that were resized, and the width of the table beside the chart (null = all of it). */
  widths: Record<string, number> = {};
  split: number | null = null;
  /** The month of the calendar view (its first day); null = the one the project starts in. */
  calendarMonth: Day | null = null;
  calendarSummaries = false;
  /** The form of the selected task under the view, and the inspector beside it. */
  details = false;
  inspector = false;
  /** How the Gantt chart looks. */
  gantt: GanttSettings = {};
  /** Pixels per day chosen by zooming; null = the width of the scale. */
  dayWidth: number | null = null;
  /** The resource the last search stopped on. */
  foundResource: string | null = null;
  /** The report on screen: a built-in one or one of the project's. */
  reportId: string = 'overview';
  /** Time unit of the usage tables and the resource graph. */
  usageStep: Step = 'week';
  fileName: string | null = null;
  filePath: string | null = null;
  dirty = false;
  /** The project as it was last written to its file; null after opening another one. */
  savedProject: Project | null = null;
  /** How many cell edits have been refused (to know whether what was being typed went in). */
  refused = 0;
  /** Shown while a bar is being dragged; the real project changes once on release. */
  preview: Project | null = null;
  message = '';
  /** The templates are offered over a new, empty window. */
  welcome = false;
  closeWelcome(): void {
    if (!this.welcome) return;
    this.welcome = false;
    this.touch();
  }
  /** Nothing has been written, opened or saved here yet: a template can take this window. */
  get pristine(): boolean {
    return !this.dirty && !this.filePath && !this.fileName && !this.project.tasks.length && !this.project.resources.length && !this.macros.length;
  }
  /** Draw every row and day (used to print); normally only the visible part is drawn. */
  fullRender = false;
  /** The macro modules of the project (Nova Basic with the objects of a project manager). */
  macros: { name: string; code: string }[] = [];
  /** Active content (macros) may run. A file that arrives with macros starts with it disabled. */
  contentEnabled = true;
  macroSignature?: SignatureInfo;
  private runtime: PlanRuntime | null = null;
  get macroRt(): PlanRuntime {
    return (this.runtime ??= new PlanRuntime(this));
  }
  /** The macro being recorded, if any: every change of the project is translated to code (see `describeChange`). */
  recording: MacroRecorder | null = null;
  startRecording(name: string, description: string): void {
    if (this.recording) return;
    this.recording = new MacroRecorder(name, description, 'Project');
    this.touch();
  }
  pauseRecording(): void {
    if (!this.recording) return;
    this.recording.paused = !this.recording.paused;
    this.touch();
  }
  /** Ends the recording and writes the macro in the module of recorded macros. */
  stopRecording(): void {
    const r = this.recording;
    if (!r) return;
    this.recording = null;
    const module = r.saveInto(this.macros);
    this.dirty = true;
    this.message = r.isEmpty ? t('No se grabó ninguna acción en «{n}».', { n: r.name }) : t('La macro «{n}» se guardó en el módulo «{m}».', { n: r.name, m: module });
    this.touch();
  }
  enableContent(): void {
    this.contentEnabled = true;
    this.touch();
  }
  /** The layout of the table, when it is not the one a project starts with. */
  private get layout(): TableLayout | null {
    const plain = this.columns.join() === DEFAULT_COLUMNS.join();
    const widths = Object.keys(this.widths).length > 0;
    const gantt = sanitizeGantt(this.gantt);
    if (plain && !widths && this.split === null && !gantt) return null;
    return { ...(plain ? {} : { columns: this.columns }), ...(widths ? { widths: this.widths } : {}), ...(this.split === null ? {} : { split: this.split }), ...(gantt ? { gantt } : {}) };
  }
  /** The project to save: with its macros and the layout of the table. */
  get saved(): Project {
    const layout = this.layout;
    return this.macros.length || layout ? { ...this.project, ...(this.macros.length ? { macros: this.macros } : {}), ...(layout ? { layout } : {}) } : this.project;
  }
  private past: Project[] = [];
  private future: Project[] = [];
  private version = 0;
  private listeners = new Set<() => void>();
  private cache: { project: Project; result: Schedule | { error: string } } | null = null;
  private ctxCache: { result: Schedule; baseline: number; ctx: FieldContext } | null = null;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getVersion = (): number => this.version;
  touch(): void {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  /** The schedule of what is on screen (the preview while dragging). Errors (no working time) come back as a message. */
  get result(): Schedule | { error: string } {
    const p = this.preview ?? this.project;
    if (this.cache?.project !== p) {
      try {
        const result = schedule(p);
        // scheduled from the finish, the start is a result: everything that reads it finds it up to date
        if (p.fromFinish) p.start = result.start;
        this.cache = { project: p, result };
      } catch (e) {
        this.cache = { project: p, result: { error: (e as Error).message } };
      }
    }
    return this.cache.result;
  }
  get sched(): Schedule | null {
    const r = this.result;
    return 'error' in r ? null : r;
  }
  /** Field values (with earned value against the baseline on show) for the schedule on screen. */
  get ctx(): FieldContext | null {
    const s = this.sched;
    if (!s) return null;
    if (this.ctxCache?.result !== s || this.ctxCache.baseline !== this.baselineShown) this.ctxCache = { result: s, baseline: this.baselineShown, ctx: fieldContext(this.preview ?? this.project, s, { baseline: this.baselineShown, now: nowIn(this.project.timeZone) }) };
    return this.ctxCache.ctx;
  }

  get docTitle(): string {
    return `${this.fileName ?? this.project.name}${this.dirty ? ' •' : ''}`;
  }

  // ---------- history ----------

  /** Replace the project, remembering the old one for undo. */
  commit(next: Project): void {
    if (next === this.project) return;
    this.welcome = false;
    if (this.recording && !this.macroRt.running) recordChange(this.recording, this.project, next);
    this.past.push(this.project);
    if (this.past.length > MAX_UNDO) this.past.shift();
    this.future = [];
    this.project = next;
    this.preview = null;
    this.dirty = true;
    this.fixSelection();
    this.touch();
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  /** Runs `fn` so that everything it changes is one undo step (the macros use it). */
  undoGroup(fn: () => void): void {
    const before = this.past.length;
    try {
      fn();
    } finally {
      if (this.past.length > before) {
        // the first entry is the project before the macro; the rest are the steps in between
        const first = this.past[before]!;
        this.past.splice(before);
        this.past.push(first);
      }
    }
  }
  undo(): void {
    const p = this.past.pop();
    if (!p) return;
    if (this.recording && !this.macroRt.running) this.recording.unsupported('deshacer');
    this.future.push(this.project);
    this.project = p;
    this.preview = null;
    this.dirty = true;
    this.fixSelection();
    this.touch();
  }
  redo(): void {
    const p = this.future.pop();
    if (!p) return;
    if (this.recording && !this.macroRt.running) this.recording.unsupported('rehacer');
    this.past.push(this.project);
    this.project = p;
    this.preview = null;
    this.dirty = true;
    this.fixSelection();
    this.touch();
  }
  private fixSelection(): void {
    const n = this.project.tasks.length;
    this.selected = this.selected.filter((i) => i < n);
  }

  load(loaded: Project, name: string | null, path: string | null): void {
    const { macros, layout, ...p } = loaded;
    this.welcome = false;
    this.macros = macros ?? [];
    const columns = layout?.columns?.filter((id) => columnDef(p, id)) ?? [];
    this.columns = columns.length ? columns : [...DEFAULT_COLUMNS];
    this.widths = { ...layout?.widths };
    this.split = layout?.split ?? null;
    this.gantt = layout?.gantt ?? {};
    this.dayWidth = null;
    this.calendarMonth = null;
    this.foundResource = null;
    applyOpenPolicy(this, this.macros, path);
    this.project = p;
    this.past = [];
    this.future = [];
    this.preview = null;
    this.selected = [];
    this.cursorCol = 'name';
    this.anchorCol = null;
    this.wholeRows = false;
    this.onEntry = false;
    this.collapsed = new Set();
    this.collapsedGroups = new Set();
    this.baselineShown = 0;
    this.fileName = name;
    this.filePath = path;
    this.dirty = false;
    this.savedProject = null;
    this.message = '';
    this.touch();
  }
  /** `written` is the project that went into the file: changes made while it was being written are still unsaved. */
  markSaved(name: string, path: string | null, written: Project = this.project): void {
    this.fileName = name;
    this.filePath = path;
    this.savedProject = written;
    this.dirty = this.project !== written;
    this.touch();
  }
  /** Is what is on screen the same as what was saved? */
  get upToDate(): boolean {
    return !this.dirty && this.savedProject === this.project;
  }
  reset(): void {
    this.load(newProject('Proyecto nuevo'), null, null);
  }

  say(msg: string): void {
    this.message = msg;
    this.touch();
  }

  // ---------- views ----------

  setView(v: PlanView): void {
    this.view = v;
    this.touch();
  }
  setScale(s: Scale): void {
    this.scale = s;
    this.dayWidth = null;
    this.touch();
  }
  /** Pixels per day of the chart (before the zoom of the window). */
  get ppd(): number {
    return this.dayWidth ?? PX_PER_DAY[this.scale];
  }
  /** Widen or narrow the days; the time marks follow. */
  setDayWidth(ppd: number): void {
    const next = Math.max(MIN_PPD, Math.min(MAX_PPD, ppd));
    this.dayWidth = next;
    this.scale = zoomLevel(next).scale;
    this.touch();
  }
  zoomChart(factor: number): void {
    this.setDayWidth(this.ppd * factor);
  }
  /** The tiers of time marks on show. */
  get tiers(): TimeTier[] {
    return this.gantt.timescale ?? (this.dayWidth === null ? SCALE_TIERS[this.scale] : zoomLevel(this.dayWidth).tiers);
  }
  /** Change the look of the chart; it goes into the file but is not an edit of the plan. */
  setGantt(patch: Partial<GanttSettings>): void {
    const next = sanitizeGantt({ ...this.gantt, ...patch }) ?? {};
    if (JSON.stringify(next) === JSON.stringify(sanitizeGantt(this.gantt) ?? {})) return;
    this.gantt = next;
    this.changedLayout();
  }

  // ---------- the look of single tasks ----------

  /** The style of the text of the task at row `i`, all rules applied. */
  textStyle(i: number): TextStyle {
    const s = this.sched?.tasks[i];
    const task = (this.preview ?? this.project).tasks[i];
    if (!s || !task) return {};
    return textStyleOf(this.gantt, { summary: s.summary, milestone: s.milestone, critical: this.showCritical && s.critical }, task.format);
  }
  /** Give the selected tasks a format of their own (one undo step); `change` receives the one each has. */
  formatSelected(change: (format: TaskFormat) => TaskFormat): void {
    if (!this.selected.length) return;
    let changed = false;
    const rows = new Set(this.selected);
    const tasks = this.project.tasks.map((task, i) => {
      if (!rows.has(i)) return task;
      const format = sanitizeFormat(change(task.format ?? {}));
      if (JSON.stringify(format) === JSON.stringify(task.format)) return task;
      changed = true;
      const next = { ...task, format };
      if (!format) delete next.format;
      return next;
    });
    if (changed) this.commit({ ...this.project, tasks });
  }
  /** Bold or italic for the selected tasks: off when the active one has it, on otherwise. */
  toggleText(key: 'bold' | 'italic'): void {
    const i = this.active;
    if (i < 0) return;
    const s = this.sched?.tasks[i];
    // summaries are bold unless something says otherwise
    const now = this.textStyle(i)[key] ?? (key === 'bold' && !!s?.summary);
    this.formatSelected((f) => ({ ...f, text: { ...f.text, [key]: !now } }));
  }
  setReport(id: string): void {
    this.reportId = id;
    this.view = 'reports';
    this.touch();
  }
  /** Add a report of the user's, or change it, and show it. */
  saveReport(report: CustomReport): void {
    const list = this.project.reports ?? [];
    const next = list.some((r) => r.id === report.id) ? list.map((r) => (r.id === report.id ? report : r)) : [...list, report];
    if (JSON.stringify(next) !== JSON.stringify(list)) this.commit({ ...this.project, reports: next });
    this.setReport(report.id);
  }
  deleteReport(id: string): void {
    const list = this.project.reports ?? [];
    if (!list.some((r) => r.id === id)) return;
    const rest = list.filter((r) => r.id !== id);
    const next: Project = { ...this.project, reports: rest };
    if (!rest.length) delete next.reports;
    this.commit(next);
    this.setReport('overview');
  }
  /** Take what a spreadsheet brought in: one undo step, or another project when it made a new one. */
  applyImport(project: Project, replace: boolean): void {
    if (replace) {
      this.load(project, null, null);
      this.dirty = true;
      this.touch();
    } else this.commit(project);
  }
  setUsageStep(s: Step): void {
    this.usageStep = s;
    this.touch();
  }
  setShowCritical(on: boolean): void {
    this.showCritical = on;
    this.touch();
  }
  setBaselineShown(i: number): void {
    this.baselineShown = Math.max(0, Math.min(this.project.baselines.length - 1, i));
    this.touch();
  }
  setColumns(cols: string[]): void {
    const next = cols.length ? cols : ['name'];
    if (next.join() === this.columns.join()) return;
    this.columns = next;
    this.changedLayout();
  }
  /** The layout of the table goes into the file, but it is not an edit of the plan: undo leaves it alone. */
  private changedLayout(): void {
    this.dirty = true;
    this.touch();
  }
  /** The columns on show, with the widths they have. */
  columnDefs(): ColumnDef[] {
    const p = this.preview ?? this.project;
    return this.columns.flatMap((id) => {
      const c = columnDef(p, id);
      return c ? [{ ...c, width: this.widths[id] ?? c.width }] : [];
    });
  }
  /** null goes back to the width the column starts with. */
  setWidth(id: Column, width: number | null): void {
    const next = width === null ? undefined : Math.max(MIN_COLUMN, Math.min(MAX_COLUMN, Math.round(width)));
    if (this.widths[id] === next) return;
    const widths = { ...this.widths };
    if (next === undefined) delete widths[id];
    else widths[id] = next;
    this.widths = widths;
    this.changedLayout();
  }
  setSplit(split: number | null): void {
    const next = split === null ? null : Math.round(split);
    if (next === this.split) return;
    this.split = next;
    this.changedLayout();
  }
  /** Put the column before the one now at position `to` (the number of columns = at the end). */
  moveColumn(id: Column, to: number): void {
    const from = this.columns.indexOf(id);
    if (from < 0) return;
    const next = this.columns.filter((c) => c !== id);
    next.splice(Math.max(0, to > from ? to - 1 : to), 0, id);
    this.setColumns(next);
  }
  insertColumn(id: Column, at: number): void {
    if (this.columns.includes(id) || !columnDef(this.project, id)) return;
    const next = [...this.columns];
    next.splice(Math.max(0, Math.min(next.length, at)), 0, id);
    this.cursorCol = id;
    this.anchorCol = null;
    this.setColumns(next);
  }
  hideColumn(id: Column): void {
    const i = this.columns.indexOf(id);
    if (i < 0 || this.columns.length < 2) return;
    const next = this.columns.filter((c) => c !== id);
    if (this.cursorCol === id) this.cursorCol = next[Math.min(i, next.length - 1)]!;
    this.anchorCol = null;
    this.setColumns(next);
  }

  /** Show a task that a search or the spelling stopped on: open what hides it and put the cursor on the cell. */
  reveal(i: number, col: Column): void {
    const t = this.project.tasks;
    if (!t[i]) return;
    const parents = parentsOf(t);
    const open = new Set(this.collapsed);
    for (let k = parents[i]!; k >= 0; k = parents[k]!) open.delete(t[k]!.id);
    this.collapsed = open;
    this.collapsedGroups = new Set();
    this.view = 'gantt';
    this.selectCell(i, this.columns.includes(col) ? col : this.columns.includes('name') ? 'name' : this.columns[0]!);
  }

  /** Drag whole tasks so that they come before the task now at `before`. */
  moveRows(ids: string[], before: number): void {
    if (this.grouped) {
      this.say('Quita la agrupación para mover tareas.');
      return;
    }
    const r = moveTasks(this.project, ids, before);
    if (r.project === this.project) return;
    this.commit(r.project);
    this.selected = Array.from({ length: r.count }, (_, k) => r.index + r.count - 1 - k);
    this.anchorRow = r.index;
    this.onEntry = false;
    this.wholeRows = true;
    this.touch();
  }
  setFilter(id: string | null): void {
    this.commit({ ...this.project, view: { ...this.project.view, filter: id && id !== 'all' ? id : null } });
  }
  setGroup(id: string | null): void {
    this.collapsedGroups = new Set();
    this.commit({ ...this.project, view: { ...this.project.view, group: id } });
  }

  // ---------- selection and rows ----------

  get active(): number {
    return this.selected.length ? this.selected[this.selected.length - 1]! : -1;
  }
  get activeTask(): Task | null {
    return this.project.tasks[this.active] ?? null;
  }
  select(i: number, mode: 'one' | 'toggle' | 'range' = 'one'): void {
    if (i < 0 || i >= this.project.tasks.length) return;
    if (mode !== 'range') {
      this.selected = mode === 'one' ? [i] : this.selected.includes(i) ? this.selected.filter((x) => x !== i) : [...this.selected, i];
      this.anchorRow = i;
    } else {
      // from where the selection started to here; the keyboard goes along
      const from = this.selected.includes(this.anchorRow) ? this.anchorRow : this.active < 0 ? i : this.active;
      this.anchorRow = from;
      const rows = this.visibleRows();
      const pa = rows.indexOf(from);
      const pi = rows.indexOf(i);
      const [lo, hi] = pa < pi ? [pa, pi] : [pi, pa];
      const range = lo < 0 ? [i] : rows.slice(lo, hi + 1);
      this.selected = [from, ...range.filter((r) => r !== from && r !== i), ...(i === from ? [] : [i])];
    }
    this.onEntry = false;
    this.wholeRows = false;
    if (mode === 'one') this.anchorCol = null;
    this.touch();
  }
  /** The column with the keyboard (the first one when it is not on show any more). */
  get cursor(): Column {
    return this.columns.includes(this.cursorCol) ? this.cursorCol : this.columns[0]!;
  }
  /** The row with the keyboard; the number of tasks stands for the blank row. */
  get cursorRow(): number {
    return this.onEntry || !this.project.tasks.length ? this.project.tasks.length : this.active;
  }
  get selectedColumns(): Column[] {
    if (this.wholeRows) return this.columns;
    const a = this.columns.indexOf(this.cursor);
    const b = this.anchorCol === null ? a : this.columns.indexOf(this.anchorCol);
    return b < 0 ? [this.cursor] : this.columns.slice(Math.min(a, b), Math.max(a, b) + 1);
  }
  /** The selected rows, as they are seen. */
  selectedInOrder(): number[] {
    const sel = new Set(this.selected);
    return this.visibleRows().filter((i) => sel.has(i));
  }
  setCursor(col: Column, extend = false): void {
    this.anchorCol = extend ? (this.anchorCol ?? this.cursor) : null;
    this.cursorCol = col;
    this.wholeRows = false;
    this.touch();
  }
  selectCell(row: number, col: Column, mode: 'one' | 'toggle' | 'range' = 'one'): void {
    if (row >= this.project.tasks.length) return this.goEntry(col);
    const anchor = mode === 'range' ? (this.anchorCol ?? this.cursor) : null;
    this.select(row, mode);
    this.cursorCol = col;
    this.anchorCol = anchor;
    this.touch();
  }
  selectRow(i: number, mode: 'one' | 'toggle' | 'range' = 'one'): void {
    this.select(i, mode);
    this.wholeRows = true;
    this.touch();
  }
  selectAll(): void {
    this.selected = this.visibleRows().reverse();
    this.anchorRow = this.active;
    this.onEntry = false;
    this.wholeRows = true;
    this.touch();
  }
  goEntry(col?: Column): void {
    if (this.grouped) return;
    if (col) this.cursorCol = col;
    this.onEntry = true;
    this.selected = [];
    this.wholeRows = false;
    this.anchorCol = null;
    this.touch();
  }
  moveSelection(delta: number, extend = false): void {
    const rows = this.visibleRows();
    const stops = extend || this.grouped ? rows : [...rows, this.project.tasks.length];
    if (!stops.length) return;
    const cur = stops.indexOf(this.cursorRow);
    const next = stops[Math.max(0, Math.min(stops.length - 1, (cur < 0 ? (delta > 0 ? -1 : stops.length) : cur) + delta))]!;
    const whole = this.wholeRows;
    const anchor = this.anchorCol;
    if (next === this.project.tasks.length) return this.goEntry();
    this.select(next, extend ? 'range' : 'one');
    if (extend) {
      this.wholeRows = whole;
      this.anchorCol = anchor;
      this.touch();
    }
  }
  /** To the next or previous cell, going on to the next row; false at the first and last cells of the table. */
  moveCell(delta: 1 | -1): boolean {
    const i = this.columns.indexOf(this.cursor) + delta;
    if (i >= 0 && i < this.columns.length) {
      this.setCursor(this.columns[i]!);
      return true;
    }
    const rows = this.visibleRows();
    const stops = this.grouped ? rows : [...rows, this.project.tasks.length];
    const row = stops[stops.indexOf(this.cursorRow) + delta];
    if (row === undefined) return false;
    this.selectCell(row, this.columns[delta > 0 ? 0 : this.columns.length - 1]!);
    return true;
  }

  /** The rows of the table in order: tasks (not hidden by a filter or a collapsed summary) and group headings. */
  display(): DisplayRow[] {
    const ctx = this.ctx;
    const p = this.preview ?? this.project;
    if (!ctx) return [];
    const passing = filteredRows(ctx, p.view.filter);
    const grp = p.view.group ? p.groups.find((g) => g.id === p.view.group) : undefined;
    if (grp && grp.levels.length) {
      const out: DisplayRow[] = [];
      const walk = (nodes: GroupNode[], depth: number, path: string) => {
        for (const n of nodes) {
          const key = `${path}/${n.key}`;
          const collapsed = this.collapsedGroups.has(key);
          out.push({ key, kind: 'group', depth, label: n.label, node: n, collapsed });
          if (collapsed) continue;
          if (n.children.length) walk(n.children, depth + 1, key);
          else for (const i of n.tasks) out.push({ key: `t${i}`, kind: 'task', index: i });
        }
      };
      walk(groupTasks(ctx, grp, passing), 0, 'g');
      return out;
    }
    const out: DisplayRow[] = [];
    const t = p.tasks;
    const set = new Set(passing);
    for (let i = 0; i < t.length; i++) {
      if (!set.has(i)) continue;
      out.push({ key: `t${i}`, kind: 'task', index: i });
      if (this.collapsed.has(t[i]!.id) && i + 1 < t.length && t[i + 1]!.outline > t[i]!.outline) i = subtreeEnd(t, i) - 1;
    }
    return out;
  }
  /** Indexes of the task rows on screen, in order. */
  visibleRows(): number[] {
    return this.display().flatMap((r) => (r.kind === 'task' ? [r.index] : []));
  }
  get grouped(): boolean {
    const p = this.project;
    return !!p.view.group && p.groups.some((g) => g.id === p.view.group);
  }
  toggleCollapse(i: number): void {
    const t = this.project.tasks[i];
    if (!t) return;
    if (this.collapsed.has(t.id)) this.collapsed.delete(t.id);
    else this.collapsed.add(t.id);
    this.collapsed = new Set(this.collapsed);
    // a selected row hidden by the collapse would be invisible
    const vis = new Set(this.visibleRows());
    this.selected = this.selected.filter((s) => vis.has(s));
    this.touch();
  }
  toggleGroup(key: string): void {
    if (this.collapsedGroups.has(key)) this.collapsedGroups.delete(key);
    else this.collapsedGroups.add(key);
    this.collapsedGroups = new Set(this.collapsedGroups);
    this.touch();
  }
  setAllCollapsed(on: boolean): void {
    const t = this.project.tasks;
    this.collapsed = on ? new Set(t.filter((_, i) => i + 1 < t.length && t[i + 1]!.outline > t[i]!.outline).map((x) => x.id)) : new Set();
    const vis = new Set(this.visibleRows());
    this.selected = this.selected.filter((s) => vis.has(s));
    this.touch();
  }

  // ---------- task editing ----------

  add(init: Partial<Task> = {}): void {
    if (this.grouped) {
      this.say('Quita la agrupación para añadir tareas.');
      return;
    }
    const r = addTask(this.project, this.active >= 0 ? this.active : null, init);
    this.commit(r.project);
    this.selected = [r.index];
    this.onEntry = false;
    this.wholeRows = false;
    this.anchorCol = null;
    this.touch();
  }
  /** The Insert key: an empty task above each selected row (at the end from the blank row). */
  insert(): void {
    if (this.grouped) {
      this.say('Quita la agrupación para añadir tareas.');
      return;
    }
    const at = this.selected.length ? Math.min(...this.selected) : this.project.tasks.length;
    let p = this.project;
    const count = Math.max(1, this.selected.length);
    for (let k = 0; k < count; k++) p = insertTask(p, at + k).project;
    this.commit(p);
    this.selected = Array.from({ length: count }, (_, k) => at + count - 1 - k);
    this.onEntry = false;
    this.wholeRows = false;
    this.anchorCol = null;
    this.cursorCol = this.columns.includes('name') ? 'name' : this.columns[0]!;
    this.touch();
  }
  addMilestone(): void {
    this.add({ name: 'Hito nuevo', duration: 0 });
  }
  deleteSelected(): void {
    if (!this.selected.length) return;
    const ids = this.selected.map((i) => this.project.tasks[i]!.id);
    const first = Math.min(...this.selected);
    this.commit(deleteTasks(this.project, ids));
    this.selected = this.project.tasks.length ? [Math.min(first, this.project.tasks.length - 1)] : [];
    if (!this.selected.length) this.wholeRows = false;
    this.touch();
  }
  canShift(delta: 1 | -1): boolean {
    if (this.active < 0 || this.grouped) return false;
    return shiftOutline(this.project, this.active, delta) !== this.project;
  }
  shift(delta: 1 | -1): void {
    if (this.active < 0) return;
    this.commit(shiftOutline(this.project, this.active, delta));
  }
  canMove(dir: -1 | 1): boolean {
    return this.active >= 0 && !this.grouped && moveBranch(this.project, this.active, dir).project !== this.project;
  }
  move(dir: -1 | 1): void {
    if (this.active < 0) return;
    const r = moveBranch(this.project, this.active, dir);
    if (r.project === this.project) return;
    this.commit(r.project);
    this.selected = [r.index];
    this.touch();
  }
  patch(index: number, patch: Partial<Task>): void {
    const t = this.project.tasks[index];
    if (t) this.commit(updateTask(this.project, t.id, patch));
  }
  setPercent(percent: number): void {
    if (!this.selected.length) return;
    let p = this.project;
    const s = this.sched;
    for (const i of this.selected) {
      const t = p.tasks[i]!;
      // percent on a summary is calculated from its children; an inactive task does not advance
      if (s?.tasks[i]?.summary || (percent > 0 && s?.tasks[i]?.inactive)) continue;
      p = updateTask(p, t.id, { percent });
    }
    this.commit(p);
  }
  /** Manual or automatic scheduling for the selected tasks. */
  setManual(on: boolean): void {
    const s = this.sched;
    if (!s || !this.selected.length) return;
    let p = this.project;
    for (const i of this.selected) {
      const st = s.tasks[i]!;
      if (st.summary) continue;
      p = updateTask(p, p.tasks[i]!.id, on ? { manual: true, manualStart: st.start, manualFinish: st.finish } : { manual: false, manualStart: null, manualFinish: null });
    }
    this.commit(p);
  }

  /** Inactivate the selected tasks, or activate them when they all are inactive. */
  toggleActive(): void {
    const s = this.sched;
    if (!s || !this.selected.length) return;
    const ids = this.selected.map((i) => this.project.tasks[i]!.id);
    const activate = this.selected.every((i) => s.tasks[i]!.inactive);
    const r = setActive(this.project, ids, activate);
    this.commit(r.project);
    if (r.refused) this.say('Las tareas con avance no se pueden desactivar.');
  }

  /** "Update project": give the tasks the progress they should have by a date, or move what is not done after it. */
  updateProgress(date: Time, mode: UpdateMode, onlySelected: boolean): number {
    const s = this.sched;
    if (!s) return 0;
    const ids = onlySelected ? this.selected.map((i) => this.project.tasks[i]!.id) : undefined;
    const r = updateProgress(this.project, s, date, mode, ids);
    this.commit(r.project);
    return r.changed;
  }
  /** The selected tasks advance as planned up to the status date (today when there is none). */
  markOnTrack(): void {
    const n = this.updateProgress(this.project.statusDate ?? nowIn(this.project.timeZone), 'percent', true);
    this.say(n ? (n === 1 ? t('1 tarea actualizada.') : t('{n} tareas actualizadas.', { n })) : t('Ninguna tarea necesitaba cambios a esa fecha.'));
  }

  /** Create a recurring task before the selected row, or change the one with that id. Returns what is wrong, if anything. */
  saveRecurring(name: string, recurrence: Recurrence, id?: string): string | null {
    const at = this.active >= 0 ? this.active : this.project.tasks.length;
    const r = id ? editRecurring(this.project, id, name, recurrence) : insertRecurring(this.project, at, name, recurrence);
    if (r.error) return r.error;
    this.commit(r.project);
    this.select(r.index);
    return null;
  }

  /** Link the selected tasks one after the other in row order (finish-to-start). */
  linkSelected(): string | null {
    const rows = [...this.selected].sort((a, b) => a - b);
    if (rows.length < 2) return 'Selecciona al menos dos tareas (Ctrl+clic) para vincularlas.';
    let p = this.project;
    for (let k = 1; k < rows.length; k++) {
      const r = linkTasks(p, p.tasks[rows[k - 1]!]!.id, p.tasks[rows[k]!]!.id);
      if (r.error && !/ya están vinculadas/.test(r.error)) return r.error;
      p = r.project;
    }
    this.commit(p);
    return null;
  }
  linkPair(from: string, to: string): string | null {
    const r = linkTasks(this.project, from, to);
    if (r.error) return r.error;
    this.commit(r.project);
    return null;
  }
  canUnlink(): boolean {
    const ids = new Set(this.selected.map((i) => this.project.tasks[i]!.id));
    return this.project.tasks.some((t, i) => this.selected.includes(i) && t.links.length > 0) || this.project.tasks.some((t) => t.links.some((l) => ids.has(l.task)));
  }
  /** Remove every link that touches the selected tasks. */
  unlinkSelected(): void {
    const ids = new Set(this.selected.map((i) => this.project.tasks[i]!.id));
    let p = this.project;
    for (const t of this.project.tasks) for (const l of t.links) if (ids.has(t.id) || ids.has(l.task)) p = unlinkTasks(p, l.task, t.id);
    this.commit(p);
  }

  // ---------- cell editing ----------

  cellEditable(i: number, col: Column): boolean {
    if (i === this.project.tasks.length) return !this.grouped && canStartWith(this.project, col);
    return isEditable({ p: this.project }, i, col);
  }
  /** Returns an error message, or null when the text was accepted. */
  commitCell(i: number, col: Column, text: string): string | null {
    if (!this.cellEditable(i, col)) return null;
    const p = this.project;
    const n = p.tasks.length;
    let r: ReturnType<typeof applyCell>;
    if (i === n) {
      // writing on the blank row starts a task there
      if (!text.trim()) return null;
      const task = freshTask(p, '', p.tasks[n - 1]?.outline ?? 1);
      r = applyCell({ p: { ...p, tasks: [...p.tasks, task] } }, n, col, text);
    } else r = applyCell({ p, s: this.sched ?? undefined }, i, col, text);
    if ('error' in r) {
      this.refused++;
      return r.error;
    }
    this.commit(r.project);
    // the keyboard goes with the new task unless it has already been taken somewhere else
    if (i === n && (this.onEntry || n === 0)) {
      this.selected = [n];
      this.onEntry = false;
      this.wholeRows = false;
      this.touch();
    }
    return null;
  }

  // ---------- several cells and the clipboard ----------

  /** The Delete key: whole tasks are removed; cells are emptied. */
  clearSelection(): void {
    if (this.wholeRows) return this.deleteSelected();
    let p = this.project;
    for (const i of this.selectedInOrder()) for (const col of this.selectedColumns) p = clearCell({ p }, i, col) ?? p;
    this.commit(p);
  }

  private written(w: Written): void {
    const first = w.errors[0];
    this.commit(w.project);
    if (!first) return this.say('');
    this.refused++;
    const column = t(columnDef(w.project, first.column)?.label ?? first.column);
    const vars = { n: w.errors.length, row: first.index + 1, column, error: t(first.error) };
    this.say(w.errors.length === 1 ? t('Fila {row}, {column}: {error}', vars) : t('No se aceptaron {n} celdas. La primera, en la fila {row} ({column}): {error}', vars));
  }

  /** The row whose cells "fill down" copies, and the rows that receive them. */
  private fillRows(): { source: number; targets: number[] } | null {
    if (this.onEntry) return null;
    const rows = this.selectedInOrder();
    if (rows.length > 1) return { source: rows[0]!, targets: rows.slice(1) };
    const all = this.visibleRows();
    const above = all[all.indexOf(rows[0] ?? -1) - 1];
    return above === undefined ? null : { source: above, targets: rows };
  }
  get canFillDown(): boolean {
    return this.view === 'gantt' && !!this.fillRows();
  }
  /** Repeat the cells of the first selected row (or of the one above) in the rows below. */
  fillDown(): void {
    const f = this.fillRows();
    const ctx = this.ctx;
    if (!f || !ctx) return;
    const cols = (this.wholeRows ? [this.cursor] : this.selectedColumns).filter((c) => canStartWith(this.project, c));
    const values = cols.map((c): [string, string] => [c, cellText(ctx, f.source, c)]);
    if (!values.length) return this.say('Esa celda no se puede rellenar hacia abajo.');
    this.written(writeRows(this.project, f.targets.map((index) => ({ index, values }))));
  }

  /** What copying the selection takes; null when there is nothing selected. `cut` marks tasks that are going to be moved. */
  copy(cut = false): Copied | null {
    const ctx = this.ctx;
    if (!ctx || this.onEntry || !this.selected.length) return null;
    let rows = this.selectedInOrder();
    let payload: string | null = null;
    if (this.wholeRows) {
      const ids = rows.map((i) => this.project.tasks[i]!.id);
      const inside = new Set(branchIds(this.project, ids));
      rows = this.project.tasks.flatMap((x, i) => (inside.has(x.id) ? [i] : []));
      payload = writeTaskClip(copyTasks(this.project, ids, cut));
    }
    const text = formatTable(rows.map((i) => this.selectedColumns.map((c) => cellText(ctx, i, c))));
    this.clip = { text, payload };
    return this.clip;
  }
  cut(): Copied | null {
    const data = this.copy(true);
    if (data) this.clearSelection();
    return data;
  }

  /** Paste what comes from the clipboard (or what was copied here). False when there was nothing to paste. */
  paste(incoming?: Copied): boolean {
    let data = incoming ?? this.clip;
    // the buttons only get the text back: when it is the one this window copied, the tasks come with it
    if (data && !data.payload && this.clip?.payload && sameText(data.text, this.clip.text)) data = this.clip;
    if (!data) return false;
    const n = this.project.tasks.length;
    const tasks = data.payload ? readTaskClip(data.payload) : null;
    if (tasks) {
      if (this.grouped) {
        this.say('Quita la agrupación para añadir tareas.');
        return true;
      }
      const r = pasteTasks(this.project, this.selected.length ? Math.min(...this.selected) : n, tasks);
      this.commit(r.project);
      this.selected = Array.from({ length: r.count }, (_, k) => r.index + r.count - 1 - k);
      this.onEntry = false;
      this.wholeRows = true;
      this.say('');
      return true;
    }
    const grid = parseTable(data.text);
    if (!grid.length) return false;
    const order = this.visibleRows();
    const columns = this.columns;
    const chosen = this.selectedInOrder();
    // one value over several cells goes into all of them
    if (grid.length === 1 && grid[0]!.length === 1 && (chosen.length > 1 || this.selectedColumns.length > 1) && !this.onEntry) {
      const cols = this.wholeRows ? [this.cursor] : this.selectedColumns;
      this.written(writeRows(this.project, chosen.map((index) => ({ index, values: cols.map((c): [string, string] => [c, grid[0]![0]!]) }))));
      return true;
    }
    const left = this.wholeRows ? 0 : columns.indexOf(this.selectedColumns[0]!);
    const top = chosen.length && !this.onEntry ? order.indexOf(chosen[0]!) : order.length;
    const rows: RowWrite[] = [];
    grid.forEach((cells, r) => {
      const at = top + r;
      const index = at < order.length ? order[at]! : n + (at - order.length);
      if (index >= n && this.grouped) return;
      rows.push({ index, values: cells.flatMap((v, k): [string, string][] => (columns[left + k] ? [[columns[left + k]!, v]] : [])) });
    });
    if (!rows.length) return false;
    this.written(writeRows(this.project, rows));
    // what was pasted stays selected, with the keyboard on its first cell
    const width = Math.max(...grid.map((c) => c.length));
    this.selected = rows.map((r) => r.index).filter((i) => i < this.project.tasks.length).reverse();
    this.onEntry = false;
    this.wholeRows = false;
    this.cursorCol = columns[left]!;
    this.anchorCol = width > 1 ? columns[Math.min(columns.length - 1, left + width - 1)]! : null;
    this.touch();
    return true;
  }

  // ---------- bar gestures ----------

  /** Drag the bar to start at `time`: a "start no earlier than" constraint (the dates themselves for a manual task). */
  previewMove(index: number, time: Time): void {
    // measured against the project as it is, not against an earlier step of the same drag
    const st = this.preview ? schedule(this.project).tasks[index] : this.sched?.tasks[index];
    if (!this.project.tasks[index] || !st) return;
    this.preview = startingAt(this.project, index, time, st.finish - st.start);
    this.touch();
  }

  // ---------- the other views ----------

  setCalendarMonth(month: Day | null): void {
    this.calendarMonth = month;
    this.touch();
  }
  setCalendarSummaries(on: boolean): void {
    this.calendarSummaries = on;
    this.touch();
  }
  toggleDetails(): void {
    this.details = !this.details;
    this.touch();
  }
  toggleInspector(): void {
    this.inspector = !this.inspector;
    this.touch();
  }
  /** Move a task a number of days (the calendar view). */
  moveTask(i: number, days: number): void {
    const st = this.sched?.tasks[i];
    if (!st || st.summary || !days) return;
    this.commit(startingAt(this.project, i, st.start + days * 1440, st.finish - st.start));
  }
  /**
   * The team planner: take a task from one person (null = nobody) and give it to another, and move it a number of days,
   * as one step.
   */
  plannerMove(i: number, from: string | null, to: string | null, days: number): void {
    const task = this.project.tasks[i];
    const st = this.sched?.tasks[i];
    if (!task || !st || st.summary) return;
    let next = this.project;
    if (from !== to) {
      const left = task.assignments.find((a) => a.resource === from);
      const list = task.assignments.filter((a) => a.resource !== from);
      // dropped on someone who already works on it, it only leaves the other
      // the way of working goes with the task; what was already done and the rates belong to the one who leaves
      if (to && !list.some((a) => a.resource === to)) list.push(left ? { ...left, resource: to, actualWork: null, actualCost: null, rateTable: undefined } : newAssignment(to, 1));
      next = setAssignments(next, task.id, list);
    }
    if (days) next = startingAt(next, i, st.start + days * 1440, st.finish - st.start);
    this.commit(next);
    this.select(i);
  }
  /** Show the selected tasks on the timeline (as bars or callouts), or take them off (undefined). */
  setTimeline(mode: 'bar' | 'callout' | undefined): void {
    const rows = new Set(this.selected);
    let changed = false;
    const tasks = this.project.tasks.map((task, i) => {
      if (!rows.has(i) || task.timeline === mode) return task;
      changed = true;
      const next = { ...task, timeline: mode };
      if (!mode) delete next.timeline;
      return next;
    });
    if (changed) this.commit({ ...this.project, tasks });
  }
  /** Put the top summaries and the milestones on the timeline (every task of a short project that has neither). */
  addOverviewToTimeline(): void {
    const s = this.sched;
    if (!s) return;
    let wanted = s.tasks.flatMap((x, i) => ((x.summary && x.outline === 1) || x.milestone ? [i] : []));
    if (!wanted.length) wanted = s.tasks.slice(0, 12).map((_, i) => i);
    const rows = new Set(wanted);
    this.commit({ ...this.project, tasks: this.project.tasks.map((task, i) => (rows.has(i) ? { ...task, timeline: task.timeline ?? 'bar' } : task)) });
  }
  previewDuration(index: number, minutes: number): void {
    const t = this.project.tasks[index];
    if (!t) return;
    const duration = Math.max(this.scale === 'hour' ? 30 : 60, minutes);
    // dragged to another length, it is not a guess any more
    this.preview = updateTask(this.project, t.id, duration === t.duration ? { duration } : { duration, estimated: undefined });
    this.touch();
  }
  previewPercent(index: number, percent: number): void {
    const t = this.project.tasks[index];
    if (!t) return;
    this.preview = updateTask(this.project, t.id, { percent: Math.max(0, Math.min(100, Math.round(percent))) });
    this.touch();
  }
  endGesture(apply: boolean): void {
    const p = this.preview;
    this.preview = null;
    if (apply && p) this.commit(p);
    else this.touch();
  }

  // ---------- project level ----------

  /** Save the plan as baseline `index`; `onlySelected` saves just the selected tasks and keeps the rest of the old baseline. */
  saveBaseline(index: number, onlySelected = false): void {
    const s = this.sched;
    if (!s) return;
    const ids = onlySelected ? this.selected.map((i) => this.project.tasks[i]!.id) : undefined;
    this.commit(setBaseline(this.project, s, index, nowIn(this.project.timeZone), ids));
  }
  deleteBaseline(index: number): void {
    if (this.baselineShown === index) this.baselineShown = 0;
    this.commit(clearBaseline(this.project, index));
  }
  setStatusDate(t: Time | null): void {
    this.commit({ ...this.project, statusDate: t });
  }
  setStatusToday(): void {
    this.setStatusDate(nowIn(this.project.timeZone));
  }
  wouldCycle(from: string, to: string): boolean {
    return wouldCycle(this.project, from, to);
  }

  /** Split the active task: it stops at `splitAt` and goes on at `resumeAt`. */
  splitActive(splitAt: Time, resumeAt: Time): string | null {
    const s = this.sched;
    const t = this.activeTask;
    if (!s || !t) return 'Selecciona una tarea.';
    const r = splitTask(this.project, s, t.id, splitAt, resumeAt);
    if (r.error) return r.error;
    this.commit(r.project);
    return null;
  }
  removeSplitsActive(): void {
    const t = this.activeTask;
    if (t && t.splits.length) this.commit(removeSplits(this.project, t.id));
  }

  /** Insert another project as a summary task under the active task. */
  insertSubproject(other: Project, path: string | null, stamp?: string): string[] {
    const r = insertProject(this.project, other, this.active >= 0 ? this.active : null, path, path ? { live: true, stamp } : {});
    this.commit(r.project);
    this.selected = [r.index];
    this.touch();
    return r.warnings;
  }

  /** Level the resources; returns what happened, ready to show. */
  levelResources(opts: LevelOptions): string {
    const r = levelResources(this.project, opts);
    this.commit(r.project);
    const head = r.moved.length ? t('Nivelación hecha: {n} tareas con retraso.', { n: r.moved.length }) : t('No hizo falta retrasar ninguna tarea.');
    return r.warnings.length ? `${head} ${r.warnings[0]}` : head;
  }
  clearLevel(): void {
    this.commit(clearLeveling(this.project));
    this.say(t('Se quitaron los retrasos de nivelación.'));
  }
  /** The summary under the cursor follows its file (or stops following it). */
  toggleSubprojectLive(): void {
    const task = this.activeTask;
    if (!task?.subproject?.path) return;
    const live = !task.subproject.live;
    this.commit(updateTask(this.project, task.id, { subproject: { ...task.subproject, live: live || undefined } }));
  }

  assign(taskId: string, resourceId: string, units = 1): void {
    this.commit(assignResource(this.project, taskId, resourceId, units));
  }
}
