/** The month calendar: each task as a bar over the days it takes; dragging a bar moves it. */
import { t } from '@suitenova/core-ui';
import { dateOfDay, dayOfTime, filteredRows, formatTime, nowIn, type Day } from '@suitenova/plan-core';
import { useState, useSyncExternalStore } from 'react';
import type { PlanCtl } from './ctl';
import { addMonths, daysOf, monthStart, monthWeeks, weekBars } from './layout';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
/** Bars shown in a week before the rest are listed under "more". */
const LANES = 4;
const LANE_H = 20;

export function CalendarView({ ctl, onOpen }: { ctl: PlanCtl; onOpen: () => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  /** The day whose full list is open. */
  const [more, setMore] = useState<Day | null>(null);
  const ctx = ctl.ctx;
  const project = ctl.preview ?? ctl.project;
  if (!ctx) return null;
  const s = ctx.s;
  const month = ctl.calendarMonth ?? monthStart(dayOfTime(project.start));
  const today = dayOfTime(nowIn(project.timeZone));
  const shown = filteredRows(ctx, project.view.filter)
    .filter((i) => ctl.calendarSummaries || !s.tasks[i]!.summary)
    .map((index) => ({ index, ...daysOf(s.tasks[index]!) }));
  const title = `${t(MONTHS[dateOfDay(month).getUTCMonth()]!)} ${dateOfDay(month).getUTCFullYear()}`;
  const next = addMonths(month, 1);

  /** Drag a bar over the days: the task starts as many days later as the pointer went. */
  const drag = (e: React.MouseEvent, index: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    ctl.select(index);
    if (s.tasks[index]!.summary) return;
    const dayAt = (x: number, y: number): Day | null => {
      for (const el of document.elementsFromPoint(x, y)) {
        const d = (el as HTMLElement).dataset?.day;
        if (d) return Number(d);
      }
      return null;
    };
    const from = dayAt(e.clientX, e.clientY);
    const start = s.tasks[index]!.start;
    let moved = 0;
    const move = (ev: MouseEvent) => {
      const to = dayAt(ev.clientX, ev.clientY);
      if (from === null || to === null || to - from === moved) return;
      moved = to - from;
      ctl.previewMove(index, start + moved * 1440);
    };
    const end = (apply: boolean) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('keydown', key, true);
      ctl.endGesture(apply && moved !== 0);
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

  const bar = (index: number) => {
    const st = s.tasks[index]!;
    const task = project.tasks[index]!;
    return {
      className: `pl-calbar${st.summary ? ' is-summary' : ''}${st.milestone ? ' is-milestone' : ''}${ctl.showCritical && st.critical && !st.summary ? ' is-critical' : ''}${st.inactive ? ' is-inactive' : ''}${ctl.selected.includes(index) ? ' is-sel' : ''}`,
      title: `${task.name}\n${formatTime(st.start)} – ${formatTime(st.finish)}`,
      color: st.inactive ? undefined : task.format?.bar,
      name: `${st.milestone ? '◆ ' : ''}${task.name || t('(sin nombre)')}`,
    };
  };

  return (
    <div className="pl-view pl-calendar">
      <div className="pl-calhead">
        <button type="button" className="nv-btn nv-btn--small" aria-label={t('Mes anterior')} onClick={() => ctl.setCalendarMonth(addMonths(month, -1))}>
          ‹
        </button>
        <h2 aria-live="polite">{title}</h2>
        <button type="button" className="nv-btn nv-btn--small" aria-label={t('Mes siguiente')} onClick={() => ctl.setCalendarMonth(addMonths(month, 1))}>
          ›
        </button>
        <button type="button" className="nv-btn nv-btn--small" onClick={() => ctl.setCalendarMonth(monthStart(today))}>
          {t('Hoy')}
        </button>
        <button type="button" className="nv-btn nv-btn--small" onClick={() => ctl.setCalendarMonth(null)}>
          {t('Comienzo del proyecto')}
        </button>
        <label>
          <input type="checkbox" checked={ctl.calendarSummaries} onChange={(e) => ctl.setCalendarSummaries(e.target.checked)} /> {t('Mostrar resúmenes')}
        </label>
      </div>
      <div className="pl-calgrid" role="grid" aria-label={t('Calendario')}>
        <div className="pl-calweekdays" role="row">
          {WEEKDAYS.map((d) => (
            <div key={d} role="columnheader">
              {t(d)}
            </div>
          ))}
        </div>
        {monthWeeks(month).map((week) => {
          const bars = weekBars(week[0]!, shown);
          return (
            <div key={week[0]} className="pl-calweek" role="row">
              {week.map((d) => {
                const hidden = bars.filter((b) => b.lane >= LANES && d - week[0]! >= b.column && d - week[0]! < b.column + b.span);
                const out = d < month || d >= next;
                return (
                  <div key={d} role="gridcell" data-day={d} className={`pl-calday${out ? ' is-out' : ''}${s.calendars.default.periodsOf(d).length === 0 ? ' is-off' : ''}${d === today ? ' is-today' : ''}`}>
                    <span className="pl-calnum">{dateOfDay(d).getUTCDate()}</span>
                    {hidden.length > 0 && (
                      <button type="button" className="pl-calmore" aria-expanded={more === d} onClick={() => setMore(more === d ? null : d)}>
                        {t('+{n} más', { n: hidden.length })}
                      </button>
                    )}
                    {more === d && (
                      <ul className="pl-calpop" aria-label={t('Todas las tareas del día')}>
                        {shown
                          .filter((x) => x.first <= d && x.last >= d)
                          .map((x) => {
                            const b = bar(x.index);
                            return (
                              <li key={x.index}>
                                <button
                                  type="button"
                                  className={b.className}
                                  title={b.title}
                                  onClick={() => {
                                    ctl.select(x.index);
                                    setMore(null);
                                  }}
                                  onDoubleClick={onOpen}
                                >
                                  {b.name}
                                </button>
                              </li>
                            );
                          })}
                      </ul>
                    )}
                  </div>
                );
              })}
              {bars
                .filter((b) => b.lane < LANES)
                .map((b) => {
                  const look = bar(b.index);
                  return (
                    <button
                      key={b.index}
                      type="button"
                      data-task={b.index}
                      className={`${look.className}${b.before ? ' goes-before' : ''}${b.after ? ' goes-after' : ''}`}
                      title={look.title}
                      style={{ left: `calc(${(b.column / 7) * 100}% + 2px)`, width: `calc(${(b.span / 7) * 100}% - 4px)`, top: 22 + b.lane * LANE_H, ...(look.color ? { background: look.color, borderColor: look.color } : {}) }}
                      onMouseDown={(e) => drag(e, b.index)}
                      onDoubleClick={() => {
                        ctl.select(b.index);
                        onOpen();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          ctl.select(b.index);
                          onOpen();
                        } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey) {
                          ctl.select(b.index);
                          ctl.moveTask(b.index, e.key === 'ArrowLeft' ? -1 : 1);
                        } else if (e.key === ' ') ctl.select(b.index);
                        else return;
                        e.preventDefault();
                      }}
                    >
                      {look.name}
                    </button>
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
