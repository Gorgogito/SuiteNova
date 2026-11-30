/** The team planner: a row per person with their tasks along the time; dragging gives a task to someone else or moves it. */
import { t } from '@suitenova/core-ui';
import { dayOfTime, dowOf, formatTime, type Day, type Time } from '@suitenova/plan-core';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PlanCtl } from './ctl';
import { daysOf, packLanes } from './layout';
import { HEAD_H, centred, timescale, zoomLevel } from './timescale';

const NAME_W = 190;
const LANE_H = 26;
/** The days are this many times wider than on the Gantt chart, so that the name fits in the block of a task. */
export const PLANNER_ZOOM = 3;
/** The key of the row of the tasks nobody works on. */
const NOBODY = '';

export function TeamPlanner({ ctl, zoom, onOpen }: { ctl: PlanCtl; zoom: number; onOpen: () => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  /** A block being dragged: how far, and the row under the pointer. */
  const [dragged, setDragged] = useState<{ index: number; from: string; dx: number; dy: number; to: string } | null>(null);
  useLayoutEffect(() => {
    const w = scroller.current?.clientWidth;
    if (w && w !== width) setWidth(w);
  });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if ((!e.ctrlKey && !e.metaKey) || !e.deltaY) return;
      e.preventDefault();
      ctl.zoomChart(e.deltaY < 0 ? 1.2 : 1 / 1.2);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [ctl]);

  const s = ctl.sched;
  const project = ctl.preview ?? ctl.project;
  const ppd = (ctl.ppd * PLANNER_ZOOM * zoom) / 100;
  let lo: Day = dayOfTime(s && s.tasks.length ? Math.min(s.start, project.start) : project.start) - 3;
  lo -= (dowOf(lo) + 6) % 7;
  const hi: Day = Math.max(dayOfTime(s && s.tasks.length ? s.finish : project.start) + 21, lo + Math.ceil((width - NAME_W) / ppd));
  const chartW = Math.ceil((hi - lo) * ppd);
  const x = (tm: Time) => (tm / 1440 - lo) * ppd;
  const tiers = ctl.gantt.timescale ?? zoomLevel(ctl.ppd * PLANNER_ZOOM).tiers;
  // the start of the project comes into view when the scale changes
  const start = dayOfTime(project.start);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, (start - lo) * ppd - 12);
  }, [ctl.scale, zoom, start]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null;
  const isOff = (d: Day) => s.calendars.default.periodsOf(d).length === 0;
  const marks = timescale(tiers, lo, hi, lo, hi, ppd, isOff);
  const bottom = marks[marks.length - 1]!;
  const people = project.resources.filter((r) => r.type === 'work');
  const working = new Set(people.map((r) => r.id));
  // inactive tasks take nobody's time
  const leaves = s.tasks.map((st, index) => ({ st, index })).filter((x2) => !x2.st.summary && !x2.st.inactive);
  const rows = [...people.map((r) => ({ id: r.id, name: r.name })), { id: NOBODY, name: t('Sin asignar') }].map((row) => {
    const mine = leaves.filter(({ index }) => {
      const a = project.tasks[index]!.assignments;
      return row.id === NOBODY ? !a.some((y) => working.has(y.resource)) : a.some((y) => y.resource === row.id);
    });
    // a block is at least wide enough to be seen and taken hold of
    const placed = packLanes(
      mine,
      (m) => x(m.st.start),
      (m) => Math.max(x(m.st.finish), x(m.st.start) + 14),
    );
    return { ...row, placed, lanes: Math.max(1, ...placed.map((p) => p.lane + 1)) };
  });

  const drag = (e: React.MouseEvent, index: number, from: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    ctl.select(index);
    (e.currentTarget as HTMLElement).focus();
    const x0 = e.clientX;
    const y0 = e.clientY;
    let last: { dx: number; dy: number; to: string } | null = null;
    const move = (ev: MouseEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!last && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      let to = from;
      for (const el of document.elementsFromPoint(ev.clientX, ev.clientY)) {
        const row = (el as HTMLElement).dataset?.person;
        if (row !== undefined) {
          to = row;
          break;
        }
      }
      last = { dx, dy, to };
      setDragged({ index, from, ...last });
    };
    const end = (apply: boolean) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('keydown', key, true);
      setDragged(null);
      if (apply && last) ctl.plannerMove(index, from || null, last.to || null, Math.round(last.dx / ppd));
    };
    const up = () => end(true);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      end(false);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('keydown', key, true);
  };

  const keys = (e: React.KeyboardEvent, index: number, from: string) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const at = rows.findIndex((r) => r.id === from);
    if (e.key === 'Enter') {
      ctl.select(index);
      onOpen();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') ctl.plannerMove(index, from || null, from || null, e.key === 'ArrowLeft' ? -1 : 1);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const to = rows[at + (e.key === 'ArrowUp' ? -1 : 1)];
      if (to) ctl.plannerMove(index, from || null, to.id || null, 0);
    } else return;
    e.preventDefault();
  };

  return (
    <div className="pl-view pl-planner" ref={scroller}>
      <div style={{ width: NAME_W + chartW }}>
        <div className="pl-planhead" style={{ height: HEAD_H }}>
          <div className="pl-planname pl-planname--head" style={{ width: NAME_W }}>
            {t('Recurso')}
          </div>
          <svg width={chartW} height={HEAD_H} aria-hidden="true">
            {marks.map((tier, level) => {
              const h = HEAD_H / marks.length;
              const mid = centred(tiers[level]!);
              return tier.map((m, i) => (
                <g key={`${level}-${i}`}>
                  <line x1={m.x} x2={m.x} y1={level * h} y2={(level + 1) * h} className="pl-line" />
                  <text x={m.x + (mid ? m.w / 2 : 4)} y={level * h + h / 2 + 4} textAnchor={mid ? 'middle' : 'start'} className="pl-htext">
                    {m.label.replace('\n', ' ')}
                  </text>
                </g>
              ));
            })}
          </svg>
        </div>
        {rows.map((row) => (
          <div key={row.id} className={`pl-planrow${dragged && dragged.to === row.id && dragged.to !== dragged.from ? ' is-drop' : ''}`} role="group" aria-label={row.name} data-person={row.id} style={{ height: row.lanes * LANE_H + 8 }}>
            <div className="pl-planname" style={{ width: NAME_W }}>
              {row.name}
              {s.overallocations.some((o) => o.resource === row.id) && (
                <span className="pl-planover" title={t('Sobreasignado')}>
                  {' '}
                  ⚠
                </span>
              )}
            </div>
            <div className="pl-planlane" style={{ width: chartW }}>
              {ppd >= 4 && bottom.filter((m) => m.weekend).map((m, i) => <div key={`w${i}`} className="pl-planoff" style={{ left: m.x, width: m.w }} />)}
              {s.overallocations
                .filter((o) => o.resource === row.id)
                .map((o) => (
                  <div key={o.from} className="pl-planoverday" style={{ left: (o.from - lo) * ppd, width: (o.to - o.from + 1) * ppd }} />
                ))}
              {row.placed.map(({ item, lane }) => {
                const task = project.tasks[item.index]!;
                const st = item.st;
                const moving = dragged?.index === item.index && dragged.from === row.id ? dragged : null;
                const { first, last } = daysOf(st);
                const over = s.overallocations.some((o) => o.resource === row.id && o.to >= first && o.from <= last);
                const units = task.assignments.find((a) => a.resource === row.id)?.units;
                return (
                  <button
                    key={item.index}
                    type="button"
                    data-task={item.index}
                    className={`pl-planblock${st.milestone ? ' is-milestone' : ''}${over ? ' is-over' : ''}${ctl.selected.includes(item.index) ? ' is-sel' : ''}${moving ? ' is-moving' : ''}`}
                    style={{ left: x(st.start), width: Math.max(14, x(st.finish) - x(st.start)), top: 4 + lane * LANE_H, ...(task.format?.bar ? { background: task.format.bar, borderColor: task.format.bar } : {}), ...(moving ? { transform: `translate(${moving.dx}px, ${moving.dy}px)` } : {}) }}
                    title={`${task.name}\n${formatTime(st.start)} – ${formatTime(st.finish)}${units !== undefined && units !== 1 ? `\n${Math.round(units * 100)} %` : ''}`}
                    aria-label={`${task.name}, ${row.name}`}
                    onMouseDown={(e) => drag(e, item.index, row.id)}
                    onDoubleClick={() => {
                      ctl.select(item.index);
                      onOpen();
                    }}
                    onFocus={() => !ctl.selected.includes(item.index) && ctl.select(item.index)}
                    onKeyDown={(e) => keys(e, item.index, row.id)}
                  >
                    {task.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
