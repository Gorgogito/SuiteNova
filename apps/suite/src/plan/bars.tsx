/** The bars of the Gantt chart: their colours and shapes, what is written beside them and the tracking view. */
import { t } from '@suitenova/core-ui';
import { formatTime, progressTime, type BarKind, type BarLabels, type BarPattern, type BarShape, type BaselineEntry, type Cal, type FieldContext, type GanttSettings, type Labelled, type ScheduledTask, type Task, type Time } from '@suitenova/plan-core';
import type { CSSProperties, MouseEvent, PointerEvent } from 'react';
import { cellText, columnDef } from './columns';
import { ROW_H } from './ctl';

/** The colours the chart starts with (what the style sheet paints), for the dialog and the striped patterns. */
export const DEFAULT_COLORS: Record<BarKind, string> = { task: '#4a7bd0', critical: '#e0545f', manual: '#4a7bd0', milestone: '#242424', summary: '#242424', progress: '#1b3d82', baseline: '#9a9a9a', slack: '#5f8f3e' };

export interface Paint {
  /** Absent = the colour of the style sheet. */
  color?: string;
  shape: BarShape;
  pattern: BarPattern;
}

/** How a kind of bar is painted. A critical or manual task takes those styles over its own; a colour of the task wins. */
export function paintOf(g: GanttSettings, kind: BarKind, flags: { critical?: boolean; manual?: boolean } = {}, own?: string): Paint {
  const base = g.bars?.[kind];
  const critical = flags.critical ? g.bars?.critical : undefined;
  const manual = flags.manual ? g.bars?.manual : undefined;
  // a critical bar is red unless told otherwise: the colour of normal bars does not hide it
  // (a milestone is only a point: the colour chosen for milestones is kept)
  const color = own ?? critical?.color ?? (flags.critical && kind !== 'milestone' ? undefined : (manual?.color ?? base?.color));
  return { color, shape: critical?.shape ?? manual?.shape ?? base?.shape ?? 'rounded', pattern: critical?.pattern ?? manual?.pattern ?? base?.pattern ?? 'solid' };
}

const patternId = (color: string) => `pl-pat-${color.slice(1)}`;

export function paintStyle(p: Paint, fallback: string): CSSProperties | undefined {
  if (p.pattern === 'stripes') return { fill: `url(#${patternId(p.color ?? fallback)})`, stroke: p.color ?? fallback };
  if (p.pattern === 'hollow') return { fill: 'transparent', stroke: p.color ?? fallback, strokeWidth: 2 };
  return p.color ? { fill: p.color, stroke: p.color } : undefined;
}

/** The striped fills in use (every colour a striped bar may need). */
export function BarDefs({ settings, tasks }: { settings: GanttSettings; tasks: Task[] }) {
  const striped = Object.values(settings.bars ?? {}).some((s) => s?.pattern === 'stripes');
  if (!striped) return null;
  const colors = new Set<string>([...Object.values(DEFAULT_COLORS), ...Object.values(settings.bars ?? {}).flatMap((s) => (s?.color ? [s.color] : [])), ...tasks.flatMap((x) => (x.format?.bar ? [x.format.bar] : []))]);
  return (
    <>
      {[...colors].map((c) => (
        <pattern key={c} id={patternId(c)} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={c} fillOpacity="0.3" />
          <rect width="3" height="6" fill={c} />
        </pattern>
      ))}
    </>
  );
}

export const labelKind = (s: Pick<ScheduledTask, 'summary' | 'milestone'>): Labelled => (s.summary ? 'summary' : s.milestone ? 'milestone' : 'task');

/** What is written around the bars of a kind: what was chosen, or the name (in the tracking view, how it goes). */
export function labelsOf(g: GanttSettings, kind: Labelled): BarLabels {
  return g.labels?.[kind] ?? (g.tracking ? { right: kind === 'milestone' ? 'finish' : 'percent' } : { right: 'name' });
}

/** The value of a field as it is written on the chart (dates without the hour). */
export function labelText(ctx: FieldContext, i: number, field: string | undefined): string {
  if (!field) return '';
  if (field === 'start' || field === 'finish') {
    const s = ctx.s.tasks[i];
    return s ? formatTime(s[field], false) : '';
  }
  if (!columnDef(ctx.p, field)) return '';
  const text = cellText(ctx, i, field);
  return field === 'percent' && text ? `${text} %` : text;
}

/** The width a label takes, roughly. */
export const labelWidth = (text: string): number => text.length * 6.5;

/** Black or white, whichever reads better over a colour. */
export function over(color: string): string {
  const n = parseInt(color.slice(1), 16);
  const light = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return light > 150 ? '#000000' : '#ffffff';
}

export type BarGrip = 'move' | 'resize' | 'progress' | 'link';

export interface BarProps {
  ctx: FieldContext;
  settings: GanttSettings;
  s: ScheduledTask;
  task: Task;
  /** The working calendar of the task. */
  cal: Cal;
  index: number;
  top: number;
  x1: number;
  x2: number;
  x: (time: Time) => number;
  baseline: BaselineEntry | undefined;
  critical: boolean;
  selected: boolean;
  title: string;
  onGrip: (e: PointerEvent, grip: BarGrip) => void;
  onChoose: () => void;
  onMenu: (e: MouseEvent) => void;
  pointer: { onPointerMove: (e: PointerEvent) => void; onPointerUp: (e: PointerEvent) => void };
}

const diamond = (x: number, y: number, r: number) => `M${x},${y} l${r},${r} l${-r},${r} l${-r},${-r} z`;

export function GanttBar({ ctx, settings, s, task, cal, index, top: y, x1, x2, x, baseline, critical, selected, title, onGrip, onChoose, onMenu, pointer }: BarProps) {
  const tracking = !!settings.tracking;
  const own = task.format?.bar;
  const kind = labelKind(s);
  const paint = paintOf(settings, kind, { critical: critical && !s.summary, manual: s.manual && !s.summary }, own);
  const fallback = DEFAULT_COLORS[critical && !s.summary ? 'critical' : kind];
  // an inactive task is only outlined (written into the shape, so that it also prints like that)
  const style = s.inactive ? { fill: 'transparent', stroke: '#8a8a8a', strokeWidth: 1.5 } : paintStyle(paint, fallback);
  const progress = paintOf(settings, 'progress');
  const based = paintOf(settings, 'baseline');
  const baseStyle = paintStyle(based, DEFAULT_COLORS.baseline);
  const parts = s.segments.length ? s.segments : [{ start: s.start, finish: s.finish }];
  // where the bar of a task goes within its row: the upper part when the baseline is drawn under it
  const thin = paint.shape === 'thin';
  const h = tracking ? (thin ? 6 : 10) : thin ? 6 : ROW_H - 16;
  const barY = y + (tracking ? (thin ? 6 : 4) : thin ? 11 : 6);
  const reached = s.percent > 0 ? x(progressTime(s, s.percent, cal)) : x1;
  const cls = `pl-bar${selected ? ' is-sel' : ''}${critical ? ' is-critical' : ''}${s.conflict ? ' is-conflict' : ''}${s.manual ? ' is-manual' : ''}${s.deadlineMissed ? ' is-late' : ''}${tracking ? ' is-tracking' : ''}${s.inactive ? ' is-inactive' : ''}`;
  const slackEnd = settings.slack && !s.summary && s.slack > 0 ? x(cal.addWork(s.finish, s.slack)) : null;
  const labels = labelsOf(settings, kind);
  const left = labelText(ctx, index, labels.left);
  const right = labelText(ctx, index, labels.right);
  const inside = labelText(ctx, index, labels.inside);
  const textY = tracking ? y + 13 : y + ROW_H / 2 + 4;

  return (
    <g onContextMenu={onMenu} className={cls} data-task-id={s.id} data-row={index} data-kind={kind} data-split={parts.length > 1 ? parts.length : undefined}>
      <title>{title}</title>
      {baseline && !s.summary && !s.milestone && (
        <rect x={x(baseline.start)} y={y + (tracking ? 16 : ROW_H - 8)} width={Math.max(2, x(baseline.finish) - x(baseline.start))} height={tracking ? 8 : 3} className="pl-baseline" style={baseStyle} />
      )}
      {baseline && tracking && s.summary && <rect x={x(baseline.start)} y={y + 18} width={Math.max(2, x(baseline.finish) - x(baseline.start))} height={4} className="pl-baseline" style={baseStyle} />}
      {baseline && s.milestone && !s.summary && <path d={diamond(x(baseline.finish), y + (tracking ? 13 : 5), tracking ? 6 : 8)} className="pl-baseline pl-baseline-milestone" />}
      {slackEnd !== null && <rect x={x2} y={y + (tracking ? 8 : ROW_H - 11)} width={Math.max(0, slackEnd - x2)} height={2} className="pl-slack" style={paintStyle(paintOf(settings, 'slack'), DEFAULT_COLORS.slack)} />}
      {s.milestone ? (
        <path d={diamond(x1, y + (tracking ? 3 : 5), tracking ? 6 : 8)} className="pl-milestone" style={style} onPointerDown={(e) => onGrip(e, 'move')} {...pointer} />
      ) : s.summary ? (
        <g onPointerDown={(e) => e.button === 0 && onChoose()}>
          <rect x={x1} y={y + (tracking ? 6 : 8)} width={Math.max(2, x2 - x1)} height={tracking ? 5 : 7} className="pl-summary" style={style} />
          <path d={`M${x1},${y + (tracking ? 11 : 15)} v${tracking ? 4 : 6} l6,${tracking ? -4 : -6} z M${x2},${y + (tracking ? 11 : 15)} v${tracking ? 4 : 6} l-6,${tracking ? -4 : -6} z`} className="pl-summary" style={style} />
        </g>
      ) : (
        <>
          {parts.length > 1 && parts.slice(1).map((pt, k) => <line key={`sp${k}`} x1={x(parts[k]!.finish)} x2={x(pt.start)} y1={barY + h / 2} y2={barY + h / 2} className="pl-splitline" />)}
          {parts.map((pt, k) => (
            <rect key={k} x={x(pt.start)} y={barY} width={Math.max(3, x(pt.finish) - x(pt.start))} height={h} rx={paint.shape === 'square' ? 0 : 2} className="pl-body" style={style} onPointerDown={(e) => onGrip(e, 'move')} {...pointer} />
          ))}
          {s.percent > 0 && !s.inactive && <rect x={x1} y={barY + Math.min(4, h / 3)} width={Math.max(0, reached - x1)} height={Math.max(2, h - 2 * Math.min(4, h / 3))} className="pl-progress" style={paintStyle(progress, DEFAULT_COLORS.progress)} pointerEvents="none" />}
          <rect x={x2 - 5} y={barY} width={6} height={h} className="pl-resize" onPointerDown={(e) => onGrip(e, 'resize')} {...pointer} />
          {!s.inactive && (
            <path d={`M${reached - 4},${barY + h + 5} h8 l-4,-5 z`} className="pl-progress-handle" onPointerDown={(e) => onGrip(e, 'progress')} {...pointer}>
              <title>{t('Arrastra para cambiar el % completado')}</title>
            </path>
          )}
        </>
      )}
      {task.deadline !== null && !s.summary && <path d={`M${x(task.deadline) - 4},${y + 1} h8 l-4,6 z`} className="pl-deadline" data-testid="deadline" />}
      {!s.summary && (
        <circle cx={x2 + 9} cy={barY + h / 2} r={4} className="pl-linkhandle" onPointerDown={(e) => onGrip(e, 'link')} {...pointer}>
          <title>{t('Arrastra hasta otra tarea para vincularla')}</title>
        </circle>
      )}
      {left && (
        <text x={x1 - (s.milestone ? 12 : 6)} y={textY} textAnchor="end" className="pl-label pl-label-left">
          {left}
        </text>
      )}
      {inside && !s.milestone && !s.summary && labelWidth(inside) < x2 - x1 - 4 && (
        <text x={(x1 + x2) / 2} y={barY + h / 2 + 3.5} textAnchor="middle" className="pl-label pl-label-inside" style={{ fill: paint.pattern === 'hollow' ? undefined : over(paint.color ?? fallback) }}>
          {inside}
        </text>
      )}
      {right && (
        <text x={x2 + 18} y={textY} className="pl-label">
          {right}
        </text>
      )}
    </g>
  );
}
