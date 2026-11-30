/** The key to the bars printed with the Gantt chart: one entry for each kind of mark that the chart on show has. */
import { gridOn, type FieldContext, type GanttSettings } from '@suitenova/plan-core';
import { DEFAULT_COLORS, paintOf, paintStyle } from './bars';
import type { LegendItem, PrintChart } from './print';

type Style = ReturnType<typeof paintStyle>;

const css = (style: Style): string => {
  if (!style) return '';
  const names: Record<string, string> = { fill: 'fill', stroke: 'stroke', strokeWidth: 'stroke-width' };
  return ` style="${Object.entries(style).map(([k, v]) => `${names[k] ?? k}:${v}`).join(';')}"`;
};

/** Whether a line across the chart (today, the status date) falls within the part that is printed. */
export function lineInView(chart: PrintChart | null, name: string): boolean {
  const line = chart && new RegExp(`<line[^>]*class="${name}"[^>]*>`).exec(chart.body);
  const x = line ? /\sx1="(-?[\d.]+)"/.exec(line[0]) : null;
  return !!x && Number(x[1]) >= (chart!.left ?? 0) && Number(x[1]) <= chart!.width;
}

/** `rows` are the positions in the project of the tasks that are printed; `lines` the ones across the chart that show. */
export function ganttLegend(ctx: FieldContext, settings: GanttSettings, opts: { rows: number[]; critical: boolean; baseline: number; lines: { today: boolean; status: boolean }; tr: (s: string) => string }): LegendItem[] {
  const tasks = opts.rows.flatMap((i) => (ctx.s.tasks[i] ? [{ s: ctx.s.tasks[i]!, t: ctx.p.tasks[i]! }] : []));
  const some = (test: (x: (typeof tasks)[number]) => boolean) => tasks.some(test);
  const style = (kind: Parameters<typeof paintOf>[1], flags: { critical?: boolean; manual?: boolean } = {}) => css(paintStyle(paintOf(settings, kind, flags), DEFAULT_COLORS[flags.critical ? 'critical' : kind]));
  const bar = (cls: string, extra: string) => `<g class="pl-bar${cls}"><rect x="1" y="2" width="28" height="8" rx="2" class="pl-body"${extra}/></g>`;
  const line = (cls: string) => `<line x1="15" x2="15" y1="0" y2="12" class="${cls}"/>`;
  const out: LegendItem[] = [];
  const add = (when: boolean, label: string, svg: string) => {
    if (when) out.push({ label: opts.tr(label), svg });
  };
  const plain = (x: (typeof tasks)[number]) => !x.s.summary && !x.s.milestone && !x.s.inactive;
  const critical = (x: (typeof tasks)[number]) => opts.critical && x.s.critical;
  add(some((x) => plain(x) && !critical(x) && !x.s.manual), 'Tarea', bar('', style('task')));
  add(some((x) => plain(x) && critical(x)), 'Tarea crítica', bar(' is-critical', style('critical', { critical: true })));
  add(some((x) => plain(x) && x.s.manual && !critical(x)), 'Tarea manual', bar(' is-manual', style('manual', { manual: true })));
  add(some((x) => plain(x) && x.s.segments.length > 1), 'Tarea dividida', `<rect x="1" y="2" width="9" height="8" class="pl-body"/><line x1="10" x2="20" y1="6" y2="6" class="pl-splitline"/><rect x="20" y="2" width="9" height="8" class="pl-body"/>`);
  const summary = style('summary');
  add(some((x) => x.s.summary), 'Resumen', `<rect x="2" y="2" width="26" height="5" class="pl-summary"${summary}/><path d="M2,7 v4 l5,-4 z M28,7 v4 l-5,-4 z" class="pl-summary"${summary}/>`);
  add(some((x) => x.s.milestone && !x.s.summary), 'Hito', `<path d="M15,0 l6,6 l-6,6 l-6,-6 z" class="pl-milestone"${style('milestone')}/>`);
  add(some((x) => plain(x) && x.s.percent > 0), 'Avance', `<rect x="1" y="2" width="28" height="8" rx="2" class="pl-body"/><rect x="1" y="4" width="17" height="4" class="pl-progress"${style('progress')}/>`);
  add(some((x) => x.s.inactive), 'Tarea inactiva', `<rect x="1" y="2" width="28" height="8" rx="2" style="fill:none;stroke:#8a8a8a;stroke-width:1.5"/>`);
  const saved = ctx.p.baselines[opts.baseline]?.tasks;
  add(!!saved && some((x) => !!saved[x.s.id]), 'Línea base', `<rect x="1" y="4" width="28" height="4" class="pl-baseline"${style('baseline')}/>`);
  add(!!settings.slack && some((x) => !x.s.summary && x.s.slack > 0), 'Holgura', `<rect x="1" y="5" width="28" height="2" class="pl-slack"${style('slack')}/>`);
  add(some((x) => x.t.deadline !== null && !x.s.summary), 'Fecha límite', `<path d="M11,2 h8 l-4,7 z" class="pl-deadline"/>`);
  add(gridOn(settings, 'today') && opts.lines.today, 'Hoy', line('pl-today'));
  add(gridOn(settings, 'status') && opts.lines.status, 'Fecha de estado', line('pl-status'));
  add(!!settings.progressLine && settings.progressLine !== 'none', 'Línea de progreso', `<path d="M2,2 L10,10 L18,3 L28,8" class="pl-progressline"/>`);
  return out;
}
