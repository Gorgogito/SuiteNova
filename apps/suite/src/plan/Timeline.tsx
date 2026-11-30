/**
 * The timeline: the tasks chosen for it, over one line from the start to the end of the project, to show the plan at a
 * glance. It is drawn with its own colours on white, so that its picture can be pasted anywhere.
 */
import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { dayOfTime, formatDate, formatTime, nowIn, type Time } from '@suitenova/plan-core';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PlanCtl } from './ctl';
import { timelineLanes, type TimelineItem, type TimelinePlaced } from './layout';
import { timescale } from './timescale';

const MARGIN = 90;
const BAR_H = 30;
const CALLOUT_H = 40;
const MILE_H = 34;
const FONT = "'Segoe UI', Calibri, sans-serif";
const textWidth = (s: string, size = 11) => s.length * size * 0.58;

export function TimelineView({ ctl, onOpen }: { ctl: PlanCtl; onOpen: () => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(600, el.clientWidth - 24));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const s = ctl.sched;
  const p = ctl.project;
  if (!s) return null;
  const chosen = p.tasks.flatMap((task, index) => (task.timeline && !s.tasks[index]!.inactive ? [{ task, index, st: s.tasks[index]! }] : []));

  // the line goes from the start to the end of the project (and of whatever is shown)
  const from: Time = s.tasks.length ? Math.min(s.start, ...chosen.map((c) => c.st.start)) : p.start;
  const to: Time = Math.max(s.tasks.length ? s.finish : from, from + 1440, ...chosen.map((c) => c.st.finish));
  const days = (to - from) / 1440;
  const ppd = (width - 2 * MARGIN) / days;
  const x = (tm: Time) => MARGIN + ((tm - from) / 1440) * ppd;
  const dates = (c: (typeof chosen)[number]) => (c.st.milestone ? formatDate(dayOfTime(c.st.finish)) : `${formatDate(dayOfTime(c.st.start))} – ${formatDate(dayOfTime(c.st.finish))}`);
  const items: TimelineItem[] = chosen.map((c) => {
    const kind = c.task.timeline === 'callout' ? 'callout' : c.st.milestone ? 'milestone' : 'bar';
    return { index: c.index, x1: x(c.st.start), x2: x(c.st.finish), kind, text: Math.max(textWidth(c.task.name, 12), textWidth(dates(c))) + 16 };
  });
  const lanes = timelineLanes(items, width);
  const count = (list: TimelinePlaced[]) => list.reduce((a, i) => Math.max(a, i.lane + 1), 0);
  const calloutsH = count(lanes.callouts) * CALLOUT_H;
  const bandTop = 24 + calloutsH;
  const bandH = Math.max(1, count(lanes.bars)) * BAR_H + 8;
  const axis = bandTop + bandH;
  const height = axis + 26 + count(lanes.milestones) * MILE_H + 12;
  const unit = days > 1100 ? { unit: 'year' as const, count: 1, format: 'yyyy' } : days > 400 ? { unit: 'quarter' as const, count: 1, format: 'q yyyy' } : days > 45 ? { unit: 'month' as const, count: 1, format: 'mmm yyyy' } : { unit: 'week' as const, count: 1, format: 'd mmm' };
  const lo = dayOfTime(from);
  const [marks] = timescale([unit], lo, lo + Math.ceil(days) + 1, lo, lo + Math.ceil(days) + 1, ppd, () => false);
  const today = nowIn(p.timeZone);
  const color = (index: number) => p.tasks[index]!.format?.bar ?? (s.tasks[index]!.summary ? '#3b3b3b' : s.tasks[index]!.milestone ? '#242424' : '#2f6fc4');
  const of = (index: number) => chosen.find((c) => c.index === index)!;

  const item = (index: number, children: React.ReactNode) => {
    const c = of(index);
    const sel = ctl.selected.includes(index);
    return (
      <g
        key={index}
        className="pl-tlitem"
        data-task={index}
        data-kind={c.task.timeline === 'callout' ? 'callout' : c.st.milestone ? 'milestone' : 'bar'}
        role="button"
        tabIndex={0}
        aria-pressed={sel}
        aria-label={`${c.task.name}, ${dates(c)}`}
        onClick={(e) => ctl.select(index, e.ctrlKey || e.metaKey ? 'toggle' : 'one')}
        onDoubleClick={() => {
          ctl.select(index);
          onOpen();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            ctl.select(index);
            onOpen();
          } else if (e.key === ' ') ctl.select(index);
          else if (e.key === 'Delete') {
            ctl.select(index);
            ctl.setTimeline(undefined);
          } else return;
          e.preventDefault();
        }}
      >
        <title>{`${c.task.name}\n${formatTime(c.st.start)} – ${formatTime(c.st.finish)}`}</title>
        {children}
      </g>
    );
  };

  return (
    <div className="pl-view pl-timeline" ref={box}>
      {chosen.length === 0 && (
        <div className="pl-tlempty">
          <p>{t('Todavía no hay tareas en la línea de tiempo. Selecciona tareas y usa «Agregar a la línea de tiempo».')}</p>
          <Button appearance="primary" disabled={!p.tasks.length} onClick={() => ctl.addOverviewToTimeline()}>
            {t('Agregar los resúmenes y los hitos')}
          </Button>
        </div>
      )}
      <svg className="pl-tlsvg" xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT} role="group" aria-label={t('Línea de tiempo')}>
        <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
        <rect x={MARGIN} y={bandTop} width={width - 2 * MARGIN} height={bandH} fill="#eef2f8" stroke="#c3cede" />
        {marks!.map((m, i) => (
          <g key={i}>
            <line x1={MARGIN + m.x} x2={MARGIN + m.x} y1={axis} y2={axis + 5} stroke="#8a94a6" />
            {m.x + textWidth(m.label, 10) < width - 2 * MARGIN && (
              <text x={MARGIN + m.x + 3} y={axis + 16} fontSize={10} fill="#5a6372">
                {m.label}
              </text>
            )}
          </g>
        ))}
        <text x={MARGIN - 8} y={bandTop + bandH / 2 - 3} textAnchor="end" fontSize={10} fill="#5a6372">
          {t('Comienzo')}
        </text>
        <text x={MARGIN - 8} y={bandTop + bandH / 2 + 11} textAnchor="end" fontSize={11} fontWeight={600} fill="#242424">
          {formatDate(dayOfTime(from))}
        </text>
        <text x={width - MARGIN + 8} y={bandTop + bandH / 2 - 3} fontSize={10} fill="#5a6372">
          {t('Fin')}
        </text>
        <text x={width - MARGIN + 8} y={bandTop + bandH / 2 + 11} fontSize={11} fontWeight={600} fill="#242424">
          {formatDate(dayOfTime(to))}
        </text>
        {today >= from && today <= to && (
          <g className="pl-tltoday">
            <line x1={x(today)} x2={x(today)} y1={bandTop - 8} y2={axis} stroke="#d13438" strokeWidth={1.5} />
            <text x={x(today)} y={bandTop - 11} textAnchor="middle" fontSize={10} fill="#d13438">
              {t('Hoy')}
            </text>
          </g>
        )}
        {lanes.bars.map((b) => {
          const c = of(b.index);
          const w = Math.max(6, b.x2 - b.x1);
          const y = bandTop + 4 + b.lane * BAR_H;
          const fits = textWidth(c.task.name) < w - 8;
          return item(
            b.index,
            <>
              <rect x={b.x1} y={y} width={w} height={BAR_H - 4} rx={3} fill={color(b.index)} stroke={ctl.selected.includes(b.index) ? '#000000' : 'none'} strokeWidth={2} />
              {fits && (
                <text x={b.x1 + w / 2} y={y + (textWidth(dates(c), 9) < w - 8 ? 12 : 17)} textAnchor="middle" fontSize={11} fontWeight={600} fill="#ffffff">
                  {c.task.name}
                </text>
              )}
              {fits && textWidth(dates(c), 9) < w - 8 && (
                <text x={b.x1 + w / 2} y={y + 22} textAnchor="middle" fontSize={9} fill="#ffffff">
                  {dates(c)}
                </text>
              )}
            </>,
          );
        })}
        {lanes.callouts.map((b) => {
          const c = of(b.index);
          const y = bandTop - 16 - (b.lane + 1) * CALLOUT_H + 8;
          const anchor = (b.x1 + b.x2) / 2;
          return item(
            b.index,
            <>
              <line x1={anchor} x2={anchor} y1={y + CALLOUT_H - 8} y2={bandTop} stroke={color(b.index)} strokeWidth={1.2} />
              <rect x={b.left} y={y} width={b.text} height={CALLOUT_H - 8} rx={3} fill="#ffffff" stroke={color(b.index)} strokeWidth={ctl.selected.includes(b.index) ? 2.5 : 1.2} />
              <text x={b.left + b.text / 2} y={y + 14} textAnchor="middle" fontSize={12} fontWeight={600} fill="#242424">
                {c.task.name}
              </text>
              <text x={b.left + b.text / 2} y={y + 27} textAnchor="middle" fontSize={10} fill="#5a6372">
                {dates(c)}
              </text>
              {c.st.milestone ? <path d={`M${anchor},${bandTop - 6} l6,6 l-6,6 l-6,-6 z`} fill={color(b.index)} /> : <rect x={b.x1} y={bandTop - 3} width={Math.max(3, b.x2 - b.x1)} height={4} fill={color(b.index)} />}
            </>,
          );
        })}
        {lanes.milestones.map((b) => {
          const c = of(b.index);
          const y = axis + 24 + b.lane * MILE_H;
          return item(
            b.index,
            <>
              <line x1={b.x1} x2={b.x1} y1={axis} y2={y} stroke="#8a94a6" strokeDasharray="2 2" />
              <path d={`M${b.x1},${axis - 8} l8,8 l-8,8 l-8,-8 z`} fill={color(b.index)} stroke={ctl.selected.includes(b.index) ? '#d19400' : '#ffffff'} strokeWidth={ctl.selected.includes(b.index) ? 2.5 : 1} />
              <text x={b.left + b.text / 2} y={y + 12} textAnchor="middle" fontSize={12} fontWeight={600} fill="#242424">
                {c.task.name}
              </text>
              <text x={b.left + b.text / 2} y={y + 25} textAnchor="middle" fontSize={10} fill="#5a6372">
                {dates(c)}
              </text>
            </>,
          );
        })}
      </svg>
    </div>
  );
}

/** The picture of the timeline on screen, at twice its size. */
export async function timelinePng(): Promise<Blob> {
  const svg = document.querySelector<SVGSVGElement>('svg.pl-tlsvg');
  if (!svg) throw new Error(t('No hay ninguna línea de tiempo a la vista.'));
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll('title').forEach((n) => n.remove());
  const w = svg.width.baseVal.value;
  const h = svg.height.baseVal.value;
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w * 2;
    canvas.height = h * 2;
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('No se pudo dibujar la imagen.')))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
