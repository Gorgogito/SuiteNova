/**
 * Reports made by the user: a list of blocks (figures of the project, text, tables and charts of tasks or resources) that
 * is kept in the project file and turned into the same kind of report as the built-in ones.
 */
import { BUILTIN_FILTERS, fieldContext, fieldsOf, formatValue, matchesFilter, resourceValue, taskValue, type FieldContext, type FieldDef, type Value } from './fields';
import { newId, type Project } from './model';
import { formatDuration, formatTime } from './ops';
import { buildReport, REPORTS, type Report, type ReportBlockRef, type ReportId, type ReportOptions } from './reports';
import type { Schedule } from './schedule';

export const METRICS = [
  { id: 'start', label: 'Comienzo' },
  { id: 'finish', label: 'Fin' },
  { id: 'duration', label: 'Duración' },
  { id: 'percent', label: '% completado' },
  { id: 'cost', label: 'Costo' },
  { id: 'actualCost', label: 'Costo real' },
  { id: 'remainingCost', label: 'Costo restante' },
  { id: 'work', label: 'Trabajo' },
  { id: 'actualWork', label: 'Trabajo real' },
  { id: 'remainingWork', label: 'Trabajo restante' },
  { id: 'tasks', label: 'Tareas' },
  { id: 'done', label: 'Tareas completadas' },
  { id: 'late', label: 'Tareas atrasadas' },
  { id: 'critical', label: 'Tareas críticas' },
  { id: 'milestones', label: 'Hitos' },
  { id: 'resources', label: 'Recursos' },
  { id: 'overallocated', label: 'Sobreasignados' },
] as const;
export type MetricId = (typeof METRICS)[number]['id'];

export const CHART_KINDS = ['bar', 'stack', 'line', 'pie'] as const;
export type CustomChartKind = (typeof CHART_KINDS)[number];
export type ReportScope = 'task' | 'resource';

/** Which rows a table or a chart shows. */
export interface RowChoice {
  scope: ReportScope;
  /** A filter of tasks, built-in or of the project (resources are not filtered). */
  filter: string | null;
  /** Field the rows are ordered by (null = the order of the project). */
  sort: string | null;
  desc: boolean;
  /** At most this many rows (null = all). */
  limit: number | null;
}

export type ReportBlock =
  | { kind: 'kpis'; metrics: MetricId[] }
  | { kind: 'text'; text: string }
  | ({ kind: 'table'; title: string; columns: string[] } & RowChoice)
  | ({ kind: 'chart'; title: string; chart: CustomChartKind; fields: string[] } & RowChoice);

export interface CustomReport {
  id: string;
  name: string;
  blocks: ReportBlock[];
}

export const MAX_REPORT_BLOCKS = 40;
/** A chart with more bars than this cannot be read. */
export const MAX_CHART_ROWS = 40;
const MAX_TABLE_ROWS = 2000;

const rows = (scope: ReportScope = 'task'): RowChoice => ({ scope, filter: null, sort: null, desc: false, limit: null });

export function newBlock(kind: ReportBlock['kind']): ReportBlock {
  switch (kind) {
    case 'kpis': return { kind, metrics: ['start', 'finish', 'percent', 'cost'] };
    case 'text': return { kind, text: '' };
    case 'table': return { kind, title: 'Tareas', columns: ['name', 'start', 'finish', 'percent'], ...rows() };
    default: return { kind: 'chart', title: 'Costo', chart: 'bar', fields: ['cost'], ...rows(), limit: 12 };
  }
}

export const newCustomReport = (name: string): CustomReport => ({ id: newId('rep'), name, blocks: [newBlock('kpis'), newBlock('table')] });

/** The fields that give a number, which are the ones a chart can draw. */
export const chartableFields = (p: Project, scope: ReportScope): FieldDef[] => fieldsOf(p, scope).filter((f) => ['number', 'cost', 'work', 'percent', 'duration'].includes(f.type) && f.id !== 'id' && f.id !== 'outline');

function metricValue(ctx: FieldContext, id: MetricId): { value: string; tone?: 'good' | 'bad' } {
  const { p, s, asOf } = ctx;
  const leaves = s.tasks.filter((t) => !t.summary && !t.inactive);
  const money = (v: number) => formatValue(ctx, 'cost', v);
  const hours = (v: number) => `${Math.round((v / 60) * 10) / 10} h`;
  const count = (n: number, bad = false) => ({ value: String(n), ...(bad ? { tone: n ? ('bad' as const) : ('good' as const) } : {}) });
  switch (id) {
    case 'start': return { value: formatTime(s.start) };
    case 'finish': return { value: formatTime(s.finish) };
    case 'duration': return { value: formatDuration(s.duration, false, p) };
    case 'percent': return { value: `${s.percent} %` };
    case 'cost': return { value: money(s.cost) };
    case 'actualCost': return { value: money(s.actualCost) };
    case 'remainingCost': return { value: money(Math.max(0, s.cost - s.actualCost)) };
    case 'work': return { value: hours(s.work) };
    case 'actualWork': return { value: hours(s.actualWork) };
    case 'remainingWork': return { value: hours(Math.max(0, s.work - s.actualWork)) };
    case 'tasks': return count(leaves.length);
    case 'done': return count(leaves.filter((t) => t.percent >= 100).length);
    case 'late': return count(leaves.filter((t) => t.percent < 100 && t.finish < asOf).length, true);
    case 'critical': return count(leaves.filter((t) => t.critical).length);
    case 'milestones': return count(s.tasks.filter((t) => t.milestone && !t.inactive).length);
    case 'resources': return count(p.resources.length);
    default: return count(new Set(s.overallocations.map((o) => o.resource)).size, true);
  }
}

/** The tasks (or resources) a block shows, as positions in the project. */
export function blockRows(ctx: FieldContext, choice: RowChoice, forChart: boolean): number[] {
  const { p, s } = ctx;
  let out: number[];
  if (choice.scope === 'resource') out = p.resources.map((_, i) => i);
  else {
    out = p.tasks.map((_, i) => i);
    const builtin = BUILTIN_FILTERS.find((f) => f.id === choice.filter);
    const own = p.filters.find((f) => f.id === choice.filter);
    if (builtin) out = out.filter((i) => builtin.test(ctx, i));
    else if (own) out = out.filter((i) => matchesFilter(ctx, own, i));
    // in a chart a summary would count its sub-tasks twice, unless summaries are what was asked for
    if (forChart && choice.filter !== 'summary') out = out.filter((i) => !s.tasks[i]!.summary && !s.tasks[i]!.inactive);
  }
  const value = (i: number, id: string) => (choice.scope === 'task' ? taskValue(ctx, i, id) : resourceValue(ctx, i, id));
  if (choice.sort) {
    const id = choice.sort;
    const dir = choice.desc ? -1 : 1;
    const order = (a: Value, b: Value): number => {
      // empty values go last, whichever the direction
      const ea = a === null || a === '';
      const eb = b === null || b === '';
      if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
      return dir * (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'es'));
    };
    out = [...out].sort((a, b) => order(value(a, id), value(b, id)) || a - b);
  }
  const limit = choice.limit ?? (forChart ? MAX_CHART_ROWS : MAX_TABLE_ROWS);
  return out.slice(0, Math.min(limit, forChart ? MAX_CHART_ROWS : MAX_TABLE_ROWS));
}

export function buildCustomReport(def: CustomReport, p: Project, s: Schedule, opts: ReportOptions = {}): Report {
  const ctx = fieldContext(p, s, { baseline: opts.baseline ?? 0, now: opts.now ?? Date.now() / 60000 });
  const report: Report = { id: def.id, title: def.name, kpis: [], charts: [], tables: [], layout: [] };
  const layout: ReportBlockRef[] = report.layout!;
  def.blocks.forEach((b, n) => {
    if (b.kind === 'text') {
      layout.push({ kind: 'text', text: b.text });
      return;
    }
    if (b.kind === 'kpis') {
      const from = report.kpis.length;
      for (const id of b.metrics) {
        const m = METRICS.find((x) => x.id === id);
        if (m) report.kpis.push({ label: m.label, ...metricValue(ctx, id) });
      }
      layout.push({ kind: 'kpis', from, to: report.kpis.length });
      return;
    }
    const fields = fieldsOf(p, b.scope);
    const nameOf = (i: number) => (b.scope === 'task' ? p.tasks[i]!.name || `#${i + 1}` : p.resources[i]!.name);
    const value = (i: number, id: string) => (b.scope === 'task' ? taskValue(ctx, i, id) : resourceValue(ctx, i, id));
    const list = blockRows(ctx, b, b.kind === 'chart');
    if (b.kind === 'table') {
      const cols = b.columns.flatMap((id) => fields.find((f) => f.id === id) ?? []);
      const cell = (i: number, f: FieldDef): string | number => {
        const v = value(i, f.id);
        if (f.id === 'name') {
          const indent = b.scope === 'task' && !b.sort ? '  '.repeat(p.tasks[i]!.outline - 1) : '';
          return indent + String(v ?? '');
        }
        if (f.type === 'number' || f.type === 'percent') return typeof v === 'number' ? Math.round(v * 100) / 100 : '';
        return formatValue(ctx, f.type, v, false);
      };
      layout.push({ kind: 'table', index: report.tables.length });
      report.tables.push({ title: b.title, columns: cols.map((f) => f.label), rows: list.map((i) => cols.map((f) => cell(i, f))) });
      return;
    }
    const cols = b.fields.flatMap((id) => fields.find((f) => f.id === id) ?? []);
    const used = b.chart === 'pie' ? cols.slice(0, 1) : cols;
    // work is drawn in hours and durations in days, so the axis can be read
    const scaled = (f: FieldDef, v: Value): number | null => {
      if (typeof v !== 'number') return null;
      const n = f.type === 'work' ? v / 60 : f.type === 'duration' ? v / p.minutesPerDay : v;
      return Math.round(n * 100) / 100;
    };
    const types = new Set(used.map((f) => f.type));
    const only = types.size === 1 ? [...types][0] : null;
    layout.push({ kind: 'chart', index: report.charts.length });
    report.charts.push({
      id: `c${n}`,
      kind: b.chart,
      title: b.title,
      categories: list.map(nameOf),
      series: used.map((f) => ({ name: f.label, data: list.map((i) => scaled(f, value(i, f.id))) })),
      ...(only === 'work' ? { unit: 'h' } : only === 'duration' ? { unit: 'd' } : only === 'percent' ? { unit: '%' } : {}),
    });
  });
  return report;
}

/** The report with that id: one of the user's or one of the built-in ones (the overview when there is none). */
export function reportById(id: string, p: Project, s: Schedule, opts: ReportOptions = {}): Report {
  const own = p.reports?.find((r) => r.id === id);
  if (own) return buildCustomReport(own, p, s, opts);
  return buildReport(REPORTS.some((r) => r.id === id) ? (id as ReportId) : 'overview', p, s, opts);
}

const text = (v: unknown, max: number, other = ''): string => (typeof v === 'string' ? v.slice(0, max) : other);
const strings = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : []);

/** The reports read from a file, leaving out what is not understood. */
export function sanitizeReports(raw: unknown): CustomReport[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  return raw.slice(0, 100).flatMap((r: any): CustomReport[] => {
    if (!r || typeof r !== 'object' || !Array.isArray(r.blocks)) return [];
    let id = typeof r.id === 'string' && r.id ? r.id : newId('rep');
    if (ids.has(id)) id = newId('rep');
    ids.add(id);
    const blocks = r.blocks.slice(0, MAX_REPORT_BLOCKS).flatMap((b: any): ReportBlock[] => {
      const choice: RowChoice = {
        scope: b?.scope === 'resource' ? 'resource' : 'task',
        filter: typeof b?.filter === 'string' ? b.filter : null,
        sort: typeof b?.sort === 'string' ? b.sort : null,
        desc: b?.desc === true,
        limit: typeof b?.limit === 'number' && b.limit >= 1 ? Math.min(MAX_TABLE_ROWS, Math.round(b.limit)) : null,
      };
      switch (b?.kind) {
        case 'kpis': return [{ kind: 'kpis', metrics: strings(b.metrics, METRICS.length).filter((m): m is MetricId => METRICS.some((x) => x.id === m)) }];
        case 'text': return [{ kind: 'text', text: text(b.text, 5000) }];
        case 'table': return [{ kind: 'table', title: text(b.title, 200), columns: strings(b.columns, 30), ...choice }];
        case 'chart': return [{ kind: 'chart', title: text(b.title, 200), chart: CHART_KINDS.includes(b.chart) ? b.chart : 'bar', fields: strings(b.fields, 6), ...choice }];
        default: return [];
      }
    });
    return [{ id, name: text(r.name, 200, 'Informe') || 'Informe', blocks }];
  });
}
