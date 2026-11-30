import { t } from '@suitenova/core-ui';
import { dayBasis, dayOfTime, dowOf, formatDuration, formatTime, gridOn, isEstimated, nowIn, percentAt, progressPoint, type Day, type ScheduledTask, type Time } from '@suitenova/plan-core';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cellText, type ColumnDef } from './columns';
import { BarDefs, GanttBar, labelKind, labelText, labelWidth, labelsOf, type BarGrip } from './bars';
import { ROW_H, type Column, type PlanCtl } from './ctl';
import { fittedWidth, screenMeasure } from './fit';
import type { PrintChart } from './print';
import { HEAD_H, centred, timescale } from './timescale';

export interface GanttHandle {
  /** The chart as drawn (all of it when `fullRender` is on), to be printed. */
  /** With `range`, only the part of the chart between those moments. */
  chart(range?: { from: Time; to: Time }): PrintChart | null;
  /** The moments at the two edges of the chart on screen. */
  visibleSpan(): { from: Time; to: Time } | null;
  /** Widen (> 1) or narrow the days, keeping the middle of the chart in place. */
  zoomBy(factor: number): void;
  /** Zoom so that the time between the two moments fills the chart. */
  zoomToSpan(from: Time, to: Time): void;
  scrollToDay(day: Day): void;
  scrollToSelection(): void;
}

const OVERSCAN = 8;
const ID_W = 36;
/** The narrowest the table can be made beside the chart (besides the numbers). */
const MIN_PANE = 90;

type Gesture =
  | { kind: 'move'; index: number; x0: number; start: Time; moved: boolean }
  | { kind: 'resize'; index: number; x0: number; duration: number }
  | { kind: 'progress'; index: number }
  | { kind: 'link'; id: string; x: number; y: number };

const yOf = (pos: number) => pos * ROW_H;

interface Geom {
  id: string;
  index: number;
  pos: number;
  x1: number;
  x2: number;
}

export const Gantt = forwardRef<GanttHandle, { ctl: PlanCtl; zoom: number; onMenu: (x: number, y: number) => void; onHeaderMenu: (column: Column | null, x: number, y: number) => void }>(function Gantt({ ctl, zoom, onMenu, onHeaderMenu }, ref) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const scroller = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [linkDrag, setLinkDrag] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [edit, setEdit] = useState<{ row: number; col: Column; text: string; original: string } | null>(null);
  /** A drag that is selecting cells or whole rows. */
  const picking = useRef<'cells' | 'rows' | null>(null);
  // what is on screen: only these rows and days are drawn, so a project with thousands of tasks stays light
  const [view, setView] = useState({ top: 0, left: 0, w: 1200, h: 600 });
  const raf = useRef(0);

  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    setView((v) => (v.top === el.scrollTop && v.left === el.scrollLeft && v.w === el.clientWidth && v.h === el.clientHeight ? v : { top: el.scrollTop, left: el.scrollLeft, w: el.clientWidth, h: el.clientHeight }));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
    };
  }, []);

  const sched = ctl.sched;
  const ctx = ctl.ctx;
  const project = ctl.preview ?? ctl.project;
  const display = ctl.display();
  const COLS = ctl.columnDefs();
  const TABLE_W = ID_W + COLS.reduce((a, c) => a + c.width, 0);
  // the part of the table that shows beside the chart, and how far it is scrolled sideways
  const minPane = Math.min(ID_W + MIN_PANE, TABLE_W);
  const paneW = ctl.split === null ? TABLE_W : Math.max(minPane, Math.min(ctl.split, TABLE_W));
  const [scrolled, setScrolled] = useState(0);
  const tx = Math.max(0, Math.min(scrolled, TABLE_W - paneW));
  const hbar = useRef<HTMLDivElement>(null);
  /** Where a dragged column or dragged rows would land. */
  const [columnDrop, setColumnDrop] = useState<number | null>(null);
  const [rowDrop, setRowDrop] = useState<number | null>(null);
  const columnDrag = useRef<{ id: Column; x0: number; to: number | null } | null>(null);
  const sizing = useRef<{ x0: number; width: number } | null>(null);
  const leftOf = (i: number) => ID_W + COLS.slice(0, i).reduce((a, c) => a + c.width, 0);
  const pos = new Map<number, number>();
  display.forEach((r, i) => {
    if (r.kind === 'task') pos.set(r.index, i);
  });
  const rowIndexes = display.flatMap((r) => (r.kind === 'task' ? [r.index] : []));
  const ppd = (ctl.ppd * zoom) / 100;
  const look = ctl.gantt;
  const tiers = ctl.tiers;
  const bottomUnit = tiers[tiers.length - 1]!.unit;
  /** The time and the place of the chart that a zoom has to keep together. */
  const anchor = useRef<{ day: number; offset: number } | null>(null);
  /** The last day the chart has to reach so that a zoom can be scrolled where it was asked to. */
  const reach = useRef(0);
  const mpd = project.minutesPerDay;

  // ---- timeline range (in days)
  const today = dayOfTime(nowIn(project.timeZone));
  let lo: Day = dayOfTime(project.start);
  let hi: Day = lo + 30;
  if (sched && sched.tasks.length) {
    lo = Math.min(dayOfTime(sched.start), dayOfTime(project.start));
    hi = Math.max(dayOfTime(sched.finish), hi - 20) + 1;
  }
  lo -= 3;
  lo -= (((dowOf(lo) + 6) % 7) + 7) % 7; // back to Monday
  hi += 21;
  if (ctx && Object.values(look.labels ?? {}).some((l) => l?.left)) {
    let room = 0;
    ctx.s.tasks.forEach((s, i) => (room = Math.max(room, labelWidth(labelText(ctx, i, labelsOf(look, labelKind(s)).left)))));
    if (room) lo -= Math.ceil((room + 16) / ppd / 7) * 7;
  }
  // the chart fills what is on screen, as a timeline that goes on
  hi = Math.max(hi, lo + Math.ceil((view.w - paneW) / ppd), Math.ceil(reach.current));
  const days = hi - lo;
  const width = Math.ceil(days * ppd);
  const x = (tm: Time) => (tm / 1440 - lo) * ppd;
  const xd = (d: Day) => (d - lo) * ppd;
  // the blank row after the last task, where writing starts a new one (not on paper, nor in a grouped table)
  const n = project.tasks.length;
  const entry = !ctl.fullRender && !ctl.grouped;
  if (entry) pos.set(n, display.length);
  const height = Math.max((display.length + (entry ? 1 : 0)) * ROW_H, ROW_H);

  // ---- window
  const full = ctl.fullRender;
  const firstPos = full ? 0 : Math.max(0, Math.floor((view.top - HEAD_H) / ROW_H) - OVERSCAN);
  const lastPos = full ? display.length : Math.min(display.length, Math.ceil((view.top + view.h - HEAD_H) / ROW_H) + OVERSCAN);
  const winDisplay = display.slice(firstPos, lastPos);
  const winTasks = winDisplay.flatMap((r) => (r.kind === 'task' ? [r.index] : []));
  const winSet = new Set(winTasks);
  const xFrom = full ? 0 : Math.max(0, view.left - paneW - 200);
  const xTo = full ? width : view.left + view.w + 200;
  const dFrom = Math.max(lo, lo + Math.floor(xFrom / ppd) - 1);
  const dTo = Math.min(hi, lo + Math.ceil(xTo / ppd) + 1);

  const isOff = (d: Day) => !!sched && sched.calendars.default.periodsOf(d).length === 0;
  /** The day (with its fraction) shown `offset` pixels after the table. */
  const dayAt = (offset: number) => lo + ((scroller.current?.scrollLeft ?? 0) + offset) / ppd;
  /** Remember what has to stay `offset` pixels after the table once the days are `next` pixels wide. */
  const keep = (day: number, offset: number, next: number) => {
    anchor.current = { day, offset };
    reach.current = day + view.w / next;
  };
  const zoomAt = (factor: number, offset: number) => {
    keep(dayAt(offset), offset, ppd * factor);
    ctl.zoomChart(factor);
  };

  useImperativeHandle(ref, () => ({
    visibleSpan() {
      const el = scroller.current;
      if (!el) return null;
      return { from: Math.round(dayAt(0) * 1440), to: Math.round(dayAt(Math.max(1, el.clientWidth - paneW)) * 1440) };
    },
    chart(range) {
      const layer = scroller.current?.querySelector('svg.pl-svg .pl-layer');
      const defs = scroller.current?.querySelector('svg.pl-svg defs');
      if (!layer || !defs) return null;
      // the chart ends after the last bar and what is written after it
      let right = 0;
      sched?.tasks.forEach((s, i) => {
        right = Math.max(right, x(s.finish) + 24 + (ctx ? labelWidth(labelText(ctx, i, labelsOf(look, labelKind(s)).right)) : 0));
        const dead = project.tasks[i]?.deadline;
        if (dead != null) right = Math.max(right, x(dead) + 8);
        const base = project.baselines[ctl.baselineShown]?.tasks[s.id];
        if (base) right = Math.max(right, x(base.finish) + 8);
        if (look.slack && s.slack > 0 && !s.summary) right = Math.max(right, x(sched.calendars.get(s.calendar).addWork(s.finish, s.slack)) + 8);
      });
      const snap = bottomUnit === 'hour' ? ppd : 7 * ppd;
      let left = 0;
      let end = Math.min(width, Math.ceil(right));
      if (range) {
        // the chart starts on a whole mark, so the time marks of every sheet line up
        left = Math.max(0, Math.floor(Math.max(0, x(range.from)) / snap) * snap);
        end = Math.max(left + 1, Math.min(width, Math.ceil(x(range.to))));
      }
      // written as XML, so the same drawing serves for the printed page and for a picture
      const xml = new XMLSerializer();
      const body = Array.from(layer.childNodes, (node) => xml.serializeToString(node)).join('');
      return { defs: xml.serializeToString(defs), body, left, width: end, ticks: timescale(tiers, lo, hi, lo, hi, ppd, isOff), snap, centred: tiers.map(centred) };
    },
    zoomBy(factor) {
      const el = scroller.current;
      if (el) zoomAt(factor, Math.max(0, el.clientWidth - paneW) / 2);
    },
    zoomToSpan(from, to) {
      const el = scroller.current;
      if (!el) return;
      const room = Math.max(240, el.clientWidth - paneW);
      // a margin at each side, and room for what is written after the last bar
      const span = Math.max(0.25, (to - from) / 1440);
      const next = (room - 140) / span;
      keep(from / 1440, 16, next);
      ctl.setDayWidth((next * 100) / zoom);
    },
    scrollToDay(day) {
      const el = scroller.current;
      if (el) el.scrollLeft = Math.max(0, xd(day) - (el.clientWidth - paneW) / 2);
    },
    scrollToSelection() {
      const el = scroller.current;
      const s = sched?.tasks[ctl.active];
      if (!el || !s) return;
      if (s.start) el.scrollLeft = Math.max(0, x(s.start) - 40);
      const p = pos.get(ctl.active);
      if (p !== undefined) el.scrollTop = Math.max(0, yOf(p) - 60);
    },
  }));

  // after a zoom the same moment stays where it was; otherwise the start of the project is brought into view when the
  // scale, the zoom of the window or the start change
  const startDay = dayOfTime(project.start);
  const shown = useRef('');
  useLayoutEffect(() => {
    const el = scroller.current;
    const key = `${ctl.scale}|${zoom}|${startDay}`;
    if (!el) return;
    if (anchor.current) {
      el.scrollLeft = Math.max(0, (anchor.current.day - lo) * ppd - anchor.current.offset);
      anchor.current = null;
    } else if (shown.current !== key) {
      reach.current = 0;
      el.scrollLeft = Math.max(0, (startDay - lo) * ppd - 12);
    }
    shown.current = key;
  }, [ctl.scale, zoom, startDay, ppd, lo]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ctrl + wheel over the chart zooms it around the pointer
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const offset = e.clientX - el.getBoundingClientRect().left - paneW;
      if (offset < 0 || !e.deltaY) return;
      e.preventDefault();
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, offset);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // ---- header ticks (visible part only)
  const marks = timescale(tiers, dFrom, dTo, lo, hi, ppd, isOff);
  const bottom = marks[marks.length - 1]!;
  // non-working time (shaded) on the hour scale
  const idle: { x: number; w: number }[] = [];
  if (sched && bottomUnit === 'hour' && gridOn(look, 'nonworking')) {
    for (let d = dFrom; d < dTo; d++) {
      let at = 0;
      for (const p of sched.calendars.default.periodsOf(d)) {
        if (p.from > at) idle.push({ x: xd(d) + (at / 1440) * ppd, w: ((p.from - at) / 1440) * ppd });
        at = p.to;
      }
      if (at < 1440) idle.push({ x: xd(d) + (at / 1440) * ppd, w: ((1440 - at) / 1440) * ppd });
    }
  }

  // ---- bars
  const geom = (r: number): Geom | null => {
    const s = sched?.tasks[r];
    const p = pos.get(r);
    if (!s || p === undefined) return null;
    const x1 = x(s.start);
    return { id: s.id, index: r, pos: p, x1, x2: s.milestone ? x1 : Math.max(x1 + 2, x(s.finish)) };
  };
  const bars: Geom[] = [];
  for (const r of winTasks) {
    const g = geom(r);
    if (g) bars.push(g);
  }

  const arrows: { d: string; key: string; critical: boolean }[] = [];
  if (sched && gridOn(look, 'links')) {
    const idIndex = new Map<string, number>();
    sched.tasks.forEach((s, i) => idIndex.set(s.id, i));
    const seen = new Set<string>();
    // one arrow per link that touches a drawn row; the other end may be outside the window
    const addArrows = (b: Geom) => {
      const links = project.tasks[b.index]!.links;
      for (const l of links) {
        const ai = idIndex.get(l.task);
        if (ai === undefined) continue;
        const a = geom(ai);
        const sa = sched.tasks[ai]!;
        const sb = sched.tasks[b.index]!;
        if (!a || sa.summary || sb.summary) continue;
        const key = `${l.task}>${b.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const fromEnd = l.type === 'FS' || l.type === 'FF';
        const x1 = fromEnd ? a.x2 : a.x1;
        const x2 = l.type === 'FS' || l.type === 'SS' ? b.x1 : b.x2;
        const y1 = yOf(a.pos) + ROW_H / 2;
        const y2 = yOf(b.pos) + ROW_H / 2;
        const out = fromEnd ? 8 : -8;
        const into = l.type === 'FS' || l.type === 'SS' ? -8 : 8;
        let d: string;
        if (l.type === 'FS' && x2 >= x1 + 14) d = `M${x1},${y1} H${x1 + 7} V${y2} H${x2 - 1}`;
        else {
          const ym = y2 > y1 ? yOf(b.pos) : yOf(b.pos) + ROW_H;
          d = `M${x1},${y1} H${x1 + out} V${ym} H${x2 + into} V${y2} H${x2 - (into > 0 ? -1 : 1)}`;
        }
        arrows.push({ d, key, critical: ctl.showCritical && sa.critical && sb.critical });
      }
    };
    for (const b of bars) addArrows(b);
    // links that start inside the window and end below or above it
    if (!full && rowIndexes.length > winTasks.length) {
      for (const r of winTasks) {
        const id = sched.tasks[r]!.id;
        for (let j = 0; j < project.tasks.length; j++) {
          if (winSet.has(j) || !pos.has(j)) continue;
          if (project.tasks[j]!.links.some((l) => l.task === id)) {
            const g = geom(j);
            if (g) addArrows(g);
          }
        }
      }
    }
  }

  // ---- gestures
  const timeAt = (clientX: number): number => {
    const svg = scroller.current!.querySelector('svg.pl-svg') as SVGSVGElement;
    return ((clientX - svg.getBoundingClientRect().left) / ppd + lo) * 1440;
  };
  const stepMin = ctl.scale === 'hour' ? 30 : 1440;
  // (the working time the scheduler used for the task, shared with its people when the project asks for it)
  const calOf = (s: ScheduledTask) => (s.summary ? sched!.calendars.get(s.calendar) : sched!.taskCalendars[s.index]!);

  const onBarDown = (e: React.PointerEvent, b: Geom, kind: BarGrip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const i = b.index;
    const s = sched!.tasks[i]!;
    if (kind === 'move' || kind === 'resize') ctl.select(i, e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one');
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (kind === 'move') gesture.current = { kind, index: i, x0: e.clientX, start: s.start, moved: false };
    else if (kind === 'resize') gesture.current = { kind, index: i, x0: e.clientX, duration: project.tasks[i]!.duration };
    else if (kind === 'progress') gesture.current = { kind, index: i };
    else {
      gesture.current = { kind, id: b.id, x: b.x2, y: yOf(b.pos) + ROW_H / 2 };
      setLinkDrag({ x1: b.x2, y1: yOf(b.pos) + ROW_H / 2, x2: b.x2, y2: yOf(b.pos) + ROW_H / 2 });
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !sched) return;
    if (g.kind === 'move') {
      const steps = Math.round(((e.clientX - g.x0) / ppd) * (1440 / stepMin));
      if (!g.moved && Math.abs(e.clientX - g.x0) < 4) return;
      g.moved = true;
      ctl.previewMove(g.index, g.start + steps * stepMin);
    } else if (g.kind === 'resize') {
      const steps = Math.round(((e.clientX - g.x0) / ppd) * (1440 / stepMin));
      // a step is half an hour on the hour scale and a whole working day otherwise
      ctl.previewDuration(g.index, g.duration + steps * (ctl.scale === 'hour' ? 30 : mpd));
    } else if (g.kind === 'progress') {
      const s = sched.tasks[g.index]!;
      ctl.previewPercent(g.index, Math.round(percentAt(s, timeAt(e.clientX), calOf(s)) / 5) * 5);
    } else {
      const svg = scroller.current!.querySelector('svg.pl-svg') as SVGSVGElement;
      const r = svg.getBoundingClientRect();
      setLinkDrag({ x1: g.x, y1: g.y, x2: e.clientX - r.left, y2: e.clientY - r.top - HEAD_H });
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === 'link') {
      setLinkDrag(null);
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-task-id]');
      const to = el?.getAttribute('data-task-id');
      if (to && to !== g.id) {
        const err = ctl.linkPair(g.id, to);
        ctl.say(err ?? '');
      }
      return;
    }
    if (g.kind === 'move' && !g.moved) {
      ctl.endGesture(false);
      return;
    }
    ctl.endGesture(true);
  };

  // ---- table editing
  const startEdit = (row: number, col: Column, initial?: string) => {
    if (!ctl.cellEditable(row, col)) return;
    const original = row < n && ctx ? cellText(ctx, row, col) : '';
    setEdit({ row, col, text: initial ?? original, original });
  };
  // the blur that fires when the input unmounts must not commit a cancelled edit
  const editRef = useRef(edit);
  editRef.current = edit;
  /** Returns false when what was written is not accepted. */
  const finishEdit = (accept: boolean): boolean => {
    const e = editRef.current;
    if (!e) return true;
    editRef.current = null;
    setEdit(null);
    // writing nothing new changes nothing (a date left as it was must not become a constraint)
    if (!accept || e.text === e.original) return true;
    const err = ctl.commitCell(e.row, e.col, e.text);
    ctl.say(err ?? '');
    return !err;
  };
  const focusGrid = () => scroller.current?.querySelector<HTMLElement>('.pl-table')?.focus();

  /** Keep the active row on screen while moving with the keyboard. */
  const cursorRow = ctl.cursorRow;
  useEffect(() => {
    const el = scroller.current;
    const p = pos.get(cursorRow);
    if (!el || p === undefined || full) return;
    const y = HEAD_H + yOf(p);
    if (y < el.scrollTop + HEAD_H) el.scrollTop = y - HEAD_H;
    else if (y + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW_H - el.clientHeight;
  }, [cursorRow]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The menu of the secondary button where the keyboard is. */
  const menuAtCursor = () => {
    const box = (scroller.current?.querySelector('.pl-td.is-cursor') ?? scroller.current?.querySelector('.pl-table'))?.getBoundingClientRect();
    if (box) onMenu(box.left + 12, box.bottom - 4);
  };

  const onGridKey = (ev: React.KeyboardEvent) => {
    const from = ev.target as HTMLElement;
    // a button of the table (to fold a summary) keeps Enter and the space bar; the rest still moves the cursor
    if (edit || from.tagName === 'INPUT' || from.getAttribute('role') === 'separator' || (from.tagName === 'BUTTON' && (ev.key === 'Enter' || ev.key === ' '))) return;
    const row = ctl.cursorRow;
    const col = ctl.cursor;
    const colIdx = COLS.findIndex((c) => c.id === col);
    const mod = ev.ctrlKey || ev.metaKey;
    switch (ev.key) {
      case 'ArrowDown': ctl.moveSelection(1, ev.shiftKey); break;
      case 'ArrowUp': ctl.moveSelection(-1, ev.shiftKey); break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        if (ev.altKey) return;
        const next = COLS[Math.max(0, Math.min(COLS.length - 1, colIdx + (ev.key === 'ArrowRight' ? 1 : -1)))]!;
        ctl.setCursor(next.id, ev.shiftKey && !ctl.onEntry);
        break;
      }
      case 'Enter': ctl.moveSelection(ev.shiftKey ? -1 : 1); break;
      case 'F2':
        if (ev.shiftKey) return;
        if (row >= 0) startEdit(row, col);
        break;
      case 'Tab':
        // past the first or the last cell the keyboard leaves the table
        if (mod || ev.altKey || !ctl.moveCell(ev.shiftKey ? -1 : 1)) return;
        break;
      case 'Delete':
        if (mod || ev.altKey) return;
        ctl.clearSelection();
        break;
      case 'Insert':
        if (mod || ev.shiftKey || ev.altKey) return;
        ctl.insert();
        break;
      case 'Home': ctl.selectCell(rowIndexes[0] ?? n, col); break;
      case 'End': ctl.selectCell(rowIndexes[rowIndexes.length - 1] ?? n, col); break;
      case 'ContextMenu': menuAtCursor(); break;
      case 'F10':
        if (!ev.shiftKey) return;
        menuAtCursor();
        break;
      default: {
        const key = ev.key.toLowerCase();
        if (mod && !ev.altKey && !ev.shiftKey && key === 'a') ctl.selectAll();
        else if (mod && !ev.altKey && !ev.shiftKey && key === 'd') ctl.fillDown();
        else if (ev.key === ' ' && ev.shiftKey && !mod && ctl.active >= 0) ctl.selectRow(ctl.active);
        // typing starts editing with that character
        else if (row >= 0 && ev.key.length === 1 && !mod && !ev.altKey && ctl.cellEditable(row, col)) startEdit(row, col, ev.key);
        else return;
      }
    }
    ev.preventDefault();
  };

  // ---- choosing cells with the pointer
  const modeOf = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => (e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one');
  const pressCell = (e: React.MouseEvent, r: number, c: Column) => {
    if ((e.target as HTMLElement).closest('input')) return;
    // the secondary button keeps a selection it is pressed on
    if (e.button === 2 && ctl.selected.includes(r) && ctl.selectedColumns.includes(c)) return;
    ctl.selectCell(r, c, e.button === 0 ? modeOf(e) : 'one');
    if (e.button === 0) picking.current = 'cells';
  };
  const dragRows = (r: number, y0: number) => {
    const ids = ctl.selected.map((i) => ctl.project.tasks[i]!.id);
    let at: number | null = null;
    const move = (ev: MouseEvent) => {
      const el = scroller.current;
      const body = el?.querySelector('.pl-tbody')?.getBoundingClientRect();
      if (!el || !body || (at === null && Math.abs(ev.clientY - y0) < 5)) return;
      const box = el.getBoundingClientRect();
      if (ev.clientY > box.bottom - ROW_H) el.scrollTop += ROW_H;
      else if (ev.clientY < box.top + HEAD_H + ROW_H / 2) el.scrollTop -= ROW_H;
      at = Math.max(0, Math.min(display.length, Math.round((ev.clientY - body.top) / ROW_H)));
      setRowDrop(at);
    };
    const end = (apply: boolean) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('keydown', key, true);
      setRowDrop(null);
      if (!apply) return;
      // a click without a drag chooses just that task
      if (at === null) return ctl.selectRow(r);
      const row = display[at];
      ctl.moveRows(ids, row && row.kind === 'task' ? row.index : ctl.project.tasks.length);
    };
    const up = () => end(true);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('keydown', key, true);
  };
  const pressRow = (e: React.MouseEvent, r: number) => {
    if (e.button === 2 && ctl.selected.includes(r) && ctl.wholeRows) return;
    if (e.button === 0 && modeOf(e) === 'one' && ctl.selected.includes(r) && ctl.wholeRows && !ctl.grouped) return dragRows(r, e.clientY);
    ctl.selectRow(r, e.button === 0 ? modeOf(e) : 'one');
    if (e.button === 0) picking.current = 'rows';
  };
  const enterCell = (e: React.MouseEvent, r: number, c: Column | null) => {
    if (!(e.buttons & 1) || !picking.current || edit) return void (picking.current = e.buttons & 1 ? picking.current : null);
    if (picking.current === 'rows') ctl.selectRow(r, 'range');
    else if (c !== null && (r !== ctl.active || c !== ctl.cursor)) ctl.selectCell(r, c, 'range');
  };
  const contextMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('input')) return;
    e.preventDefault();
    onMenu(e.clientX, e.clientY);
  };

  // the cell with the keyboard stays in the part of the table that shows
  useEffect(() => {
    const i = COLS.findIndex((c) => c.id === ctl.cursor);
    if (i < 0 || paneW >= TABLE_W) return;
    const left = leftOf(i);
    const right = left + COLS[i]!.width;
    if (left - tx < ID_W) setScrolled(left - ID_W);
    else if (right - tx > paneW) setScrolled(Math.min(left - ID_W, right - paneW));
  }, [ctl.cursorCol, ctl.cursorRow, paneW, edit?.col]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (hbar.current && Math.abs(hbar.current.scrollLeft - tx) >= 1) hbar.current.scrollLeft = tx;
  });
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>('.pl-table');
    if (!el || paneW >= TABLE_W) return;
    const wheel = (e: WheelEvent) => {
      const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (!dx) return;
      e.preventDefault();
      setScrolled((v) => Math.max(0, Math.min(TABLE_W - paneW, v + dx)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const setPane = (w: number) => ctl.setSplit(w >= TABLE_W ? null : Math.max(minPane, w));
  const fit = (id: Column) => ctl.setWidth(id, fittedWidth(ctl, id, screenMeasure(), t));
  /** A handle that is dragged sideways: `apply` receives the width it asks for. */
  const handle = (width: number, apply: (w: number) => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      sizing.current = { x0: e.clientX, width };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = sizing.current;
      if (s) apply(s.width + e.clientX - s.x0);
    },
    onPointerUp: () => (sizing.current = null),
    onPointerCancel: () => (sizing.current = null),
  });
  const columnAt = (clientX: number): number => {
    const row = scroller.current!.querySelector('.pl-thead')!.getBoundingClientRect();
    const x = clientX - row.left;
    let i = 0;
    while (i < COLS.length && x > leftOf(i) + COLS[i]!.width / 2) i++;
    return i;
  };
  const header = (c: ColumnDef) => (
    <div
      key={c.id}
      className="pl-th"
      role="columnheader"
      data-column={c.id}
      style={{ width: c.width }}
      onContextMenu={(e) => {
        e.preventDefault();
        onHeaderMenu(c.id, e.clientX, e.clientY);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        columnDrag.current = { id: c.id, x0: e.clientX, to: null };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = columnDrag.current;
        if (!d || (d.to === null && Math.abs(e.clientX - d.x0) < 6)) return;
        d.to = columnAt(e.clientX);
        setColumnDrop(d.to);
      }}
      onPointerUp={() => {
        const d = columnDrag.current;
        columnDrag.current = null;
        setColumnDrop(null);
        if (d && d.to !== null) ctl.moveColumn(d.id, d.to);
      }}
      onPointerCancel={() => {
        columnDrag.current = null;
        setColumnDrop(null);
      }}
    >
      <span className="pl-th-text">{t(c.label)}</span>
      <span
        className="pl-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('Ancho de la columna {column}', { column: t(c.label) })}
        aria-valuenow={c.width}
        tabIndex={-1}
        {...handle(c.width, (w) => ctl.setWidth(c.id, w))}
        onDoubleClick={(e) => {
          e.stopPropagation();
          fit(c.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') ctl.setWidth(c.id, c.width - 10);
          else if (e.key === 'ArrowRight') ctl.setWidth(c.id, c.width + 10);
          else if (e.key === 'Enter') fit(c.id);
          else return;
          e.preventDefault();
        }}
      />
    </div>
  );

  if (!sched || !ctx) {
    return (
      <div className="pl-empty" role="alert">
        {t('No se puede calcular el plan:')} {'error' in ctl.result ? ctl.result.error : ''}
      </div>
    );
  }

  const statusX = project.statusDate !== null ? x(project.statusDate) : null;
  const nowT = nowIn(project.timeZone);
  const select = (r: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => ctl.select(r, modeOf(e));
  const cols = ctl.selectedColumns;
  const several = !ctl.wholeRows && (ctl.selected.length > 1 || cols.length > 1);
  const cursor = ctl.cursor;
  const baseline = project.baselines[ctl.baselineShown];
  const todayX = bottomUnit === 'hour' ? x(nowT) : xd(today) + ppd / 2;
  // the line from the date of the reading that leans to where the work of each task really is
  let progressPath = '';
  if (look.progressLine === 'status' || look.progressLine === 'today') {
    const at = look.progressLine === 'status' ? (project.statusDate ?? nowT) : nowT;
    const sx = x(at);
    progressPath = `M${sx},${yOf(firstPos)}`;
    winDisplay.forEach((row, wi) => {
      if (row.kind !== 'task') return;
      const s = sched.tasks[row.index]!;
      const point = progressPoint(s, at, calOf(s));
      const top = yOf(firstPos + wi);
      if (point !== null) progressPath += ` L${sx},${top} L${x(point)},${top + ROW_H / 2} L${sx},${top + ROW_H}`;
    });
    progressPath += ` L${sx},${yOf(firstPos + winDisplay.length)}`;
  }

  function editor(r: number, c: ColumnDef) {
    if (!edit) return null;
    return (
      <input
        autoFocus
        className="pl-edit"
        aria-label={`${t(c.label)}, ${t('fila')} ${r + 1}`}
        value={edit.text}
        data-original={edit.original}
        onFocus={(e) => e.currentTarget.setSelectionRange(edit.text.length, edit.text.length)}
        onChange={(e) => setEdit({ ...edit, text: e.target.value })}
        onBlur={() => finishEdit(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            // on to the cell below (above with Shift), as in a spreadsheet
            if (finishEdit(true)) ctl.moveSelection(e.shiftKey ? -1 : 1);
            focusGrid();
          } else if (e.key === 'Tab') {
            e.preventDefault();
            if (finishEdit(true)) ctl.moveCell(e.shiftKey ? -1 : 1);
            focusGrid();
          } else if (e.key === 'Escape') {
            finishEdit(false);
            focusGrid();
          }
        }}
      />
    );
  }

  return (
    <div
      className="pl-scroller"
      ref={scroller}
      onKeyDown={onGridKey}
      onMouseUp={() => (picking.current = null)}
      onScroll={(e) => {
        const el = e.currentTarget;
        el.style.setProperty('--st', `${el.scrollTop}px`);
        cancelAnimationFrame(raf.current);
        raf.current = requestAnimationFrame(measure);
      }}
    >
      <div className="pl-inner" style={{ width: paneW + width, height: HEAD_H + height }}>
        {/* ---------- task table ---------- */}
        <div className="pl-table" style={{ width: paneW }} role="grid" aria-label={t('Tareas')} aria-rowcount={display.length + 1} tabIndex={0} aria-multiselectable="true" aria-activedescendant={entry && cursorRow === n ? `pl-row-${n}` : ctl.active >= 0 && winSet.has(ctl.active) ? `pl-row-${ctl.active}` : undefined}>
          <div className="pl-thead" role="row" style={{ height: HEAD_H, width: TABLE_W, transform: `translateX(${-tx}px)` }}>
            <div
              className="pl-th pl-th-id"
              role="columnheader"
              style={{ width: ID_W, transform: `translateX(${tx}px)` }}
              onContextMenu={(e) => {
                e.preventDefault();
                onHeaderMenu(null, e.clientX, e.clientY);
              }}
            >
              #
            </div>
            {COLS.map(header)}
            {columnDrop !== null && <div className="pl-coldrop" style={{ left: leftOf(columnDrop) - 1 }} />}
          </div>
          <div className="pl-tbody" style={{ height, width: TABLE_W, transform: `translateX(${-tx}px)` }}>
            {rowDrop !== null && <div className="pl-rowdrop" style={{ top: yOf(rowDrop) - 1 }} />}
            {winDisplay.map((row, wi) => {
              const dp = firstPos + wi;
              if (row.kind === 'group') {
                return (
                  <div key={row.key} role="row" className="pl-tr pl-group" style={{ height: ROW_H, top: yOf(dp) }} data-group={row.label}>
                    <div className="pl-td pl-id" style={{ width: ID_W, transform: `translateX(${tx}px)` }} />
                    <div className="pl-td" role="gridcell" style={{ width: TABLE_W - ID_W, paddingLeft: 4 + row.depth * 14 }}>
                      <button type="button" className="pl-fold" aria-label={row.collapsed ? t('Expandir') : t('Contraer')} aria-expanded={!row.collapsed} onClick={() => ctl.toggleGroup(row.key)}>
                        {row.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                      </button>
                      <span className="pl-text">
                        <strong>{row.label}</strong> — {row.node.totals.count === 1 ? t('1 tarea') : t('{n} tareas', { n: row.node.totals.count })}
                      </span>
                    </div>
                  </div>
                );
              }
              const r = row.index;
              const s = sched.tasks[r]!;
              const task = project.tasks[r]!;
              const isSel = ctl.selected.includes(r);
              const text = ctl.textStyle(r);
              const font: React.CSSProperties = { color: text.color, fontStyle: text.italic ? 'italic' : undefined, fontWeight: text.bold === undefined ? undefined : text.bold ? 700 : 400 };
              return (
                <div
                  key={task.id}
                  id={`pl-row-${r}`}
                  role="row"
                  aria-selected={isSel}
                  aria-rowindex={dp + 2}
                  data-row={r}
                  className={`pl-tr${isSel ? ' is-sel' : ''}${r === ctl.active ? ' is-active' : ''}${s.summary ? ' is-summary' : ''}${ctl.showCritical && s.critical ? ' is-critical' : ''}${s.inactive ? ' is-inactive' : ''}`}
                  style={{ height: ROW_H, top: yOf(dp) }}
                  onContextMenu={contextMenu}
                >
                  <div className="pl-td pl-id" role="rowheader" style={{ width: ID_W, transform: `translateX(${tx}px)` }} title={ctl.wholeRows && isSel ? t('Arrastra para mover la tarea') : t('Seleccionar la tarea entera')} onMouseDown={(e) => pressRow(e, r)} onMouseEnter={(e) => enterCell(e, r, null)}>
                    {r + 1}
                  </div>
                  {COLS.map((c) => {
                    const editing = edit?.row === r && edit.col === c.id;
                    const value = cellText(ctx, r, c.id);
                    const isName = c.id === 'name';
                    return (
                      <div
                        key={c.id}
                        role="gridcell"
                        aria-label={`${t(c.label)}, ${t('fila')} ${r + 1}`}
                        aria-selected={isSel && (ctl.wholeRows || cols.includes(c.id))}
                        className={`pl-td pl-${c.id.replace(':', '-')}${cursor === c.id && r === ctl.active ? ' is-cursor' : ''}${several && isSel && cols.includes(c.id) ? ' is-range' : ''}${c.align === 'right' ? ' pl-num' : ''}`}
                        // the fill of the task does not cover the mark of the selection
                        style={{ width: c.width, paddingLeft: isName && !ctl.grouped ? 4 + (task.outline - 1) * 14 : undefined, ...font, background: isSel ? undefined : text.fill }}
                        onMouseDown={(e) => pressCell(e, r, c.id)}
                        onMouseEnter={(e) => enterCell(e, r, c.id)}
                        onDoubleClick={() => startEdit(r, c.id)}
                      >
                        {isName &&
                          (s.summary && !ctl.grouped ? (
                            <button type="button" className="pl-fold" aria-label={ctl.collapsed.has(task.id) ? t('Expandir') : t('Contraer')} aria-expanded={!ctl.collapsed.has(task.id)} onClick={() => ctl.toggleCollapse(r)}>
                              {ctl.collapsed.has(task.id) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                            </button>
                          ) : (
                            <span className="pl-fold-gap" />
                          ))}
                        {editing ? (
                          editor(r, c)
                        ) : (
                          <span className="pl-text" title={value} style={font}>
                            {value}
                          </span>
                        )}
                        {isName && !editing && task.recurrence && (
                          <span className="pl-recur" role="img" aria-label={t('Tarea periódica')} title={t('Tarea periódica')}>
                            <RefreshCw size={11} />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {entry && sched && (
              <div id={`pl-row-${n}`} role="row" aria-rowindex={display.length + 2} aria-selected={cursorRow === n} className={`pl-entry${cursorRow === n ? ' is-active' : ''}`} style={{ height: ROW_H, top: yOf(display.length) }} onContextMenu={contextMenu}>
                <div className="pl-td pl-id" role="rowheader" style={{ width: ID_W, transform: `translateX(${tx}px)` }} />
                {COLS.map((c) => {
                  const editing = edit?.row === n && edit.col === c.id;
                  return (
                    <div
                      key={c.id}
                      role="gridcell"
                      aria-label={`${t(c.label)}, ${t('fila')} ${n + 1}`}
                      className={`pl-td pl-${c.id.replace(':', '-')}${cursor === c.id && cursorRow === n ? ' is-cursor' : ''}`}
                      style={{ width: c.width }}
                      onMouseDown={(e) => !(e.target as HTMLElement).closest('input') && ctl.goEntry(c.id)}
                      onDoubleClick={() => startEdit(n, c.id)}
                    >
                      {editing ? editor(n, c) : c.id === 'name' && n === 0 ? <span className="pl-text pl-placeholder">{t('Escribe aquí la primera tarea')}</span> : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div
            className="pl-split"
            role="separator"
            aria-orientation="vertical"
            aria-label={t('Ancho de la tabla')}
            aria-valuenow={Math.round(paneW)}
            aria-valuemin={minPane}
            aria-valuemax={TABLE_W}
            tabIndex={0}
            title={t('Arrastra para repartir el sitio entre la tabla y el diagrama; doble clic para ver la tabla entera.')}
            {...handle(paneW, setPane)}
            onDoubleClick={() => ctl.setSplit(null)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setPane(paneW - 40);
              else if (e.key === 'ArrowRight') setPane(paneW + 40);
              else if (e.key === 'Home') setPane(minPane);
              else if (e.key === 'End' || e.key === 'Enter') ctl.setSplit(null);
              else return;
              e.preventDefault();
            }}
          />
        </div>

        {/* ---------- chart ---------- */}
        <div className="pl-chart" style={{ width }}>
          <svg className="pl-svg" width={width} height={HEAD_H + height} onPointerMove={onMove} onPointerUp={onUp} role="img" aria-label={t('Diagrama de Gantt')}>
            <defs>
              <marker id="pl-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
              </marker>
              <BarDefs settings={look} tasks={project.tasks} />
            </defs>
            <g className="pl-layer" transform={`translate(0 ${HEAD_H})`}>
              {/* row stripes and non-working time */}
              {winDisplay.map((row, wi) => {
                const dp = firstPos + wi;
                const line = gridOn(look, 'rows') ? (look.grid?.color ? { stroke: look.grid.color } : undefined) : { stroke: 'none' };
                return row.kind === 'task' ? (
                  <rect key={row.key} x={xFrom} y={yOf(dp)} width={Math.max(0, xTo - xFrom)} height={ROW_H} className={`pl-rowbg${ctl.selected.includes(row.index) ? ' is-sel' : ''}`} style={line} data-task-id={sched.tasks[row.index]!.id} onPointerDown={(e) => e.button === 0 && select(row.index, e)} />
                ) : (
                  <rect key={row.key} x={xFrom} y={yOf(dp)} width={Math.max(0, xTo - xFrom)} height={ROW_H} className="pl-rowbg pl-grouprow" style={line} />
                );
              })}
              {bottomUnit === 'day' && gridOn(look, 'nonworking') && bottom.filter((b) => b.weekend).map((b, i) => <rect key={`w${i}`} x={b.x} y={0} width={b.w} height={height} className="pl-weekend" />)}
              {idle.map((b, i) => (
                <rect key={`i${i}`} x={b.x} y={0} width={b.w} height={height} className="pl-weekend" />
              ))}
              {gridOn(look, 'columns') && bottom.map((b, i) => (b.w > 0 ? <line key={`g${i}`} x1={b.x} x2={b.x} y1={0} y2={height} className="pl-grid" style={look.grid?.color ? { stroke: look.grid.color } : undefined} /> : null))}
              {gridOn(look, 'today') && today >= lo && today < hi && <line x1={todayX} x2={todayX} y1={0} y2={height} className="pl-today" data-testid="today" />}
              {gridOn(look, 'status') && statusX !== null && <line x1={statusX} x2={statusX} y1={0} y2={height} className="pl-status" data-testid="status" />}
              {gridOn(look, 'projectStart') && <line x1={x(sched.start)} x2={x(sched.start)} y1={0} y2={height} className="pl-pstart" />}
              {gridOn(look, 'projectFinish') && <line x1={x(sched.finish)} x2={x(sched.finish)} y1={0} y2={height} className="pl-pfinish" />}

              {/* group totals */}
              {winDisplay.map((row, wi) =>
                row.kind === 'group' && row.node.totals.start !== null && row.node.totals.finish !== null ? (
                  <rect key={`gs${row.key}`} x={x(row.node.totals.start)} y={yOf(firstPos + wi) + 10} width={Math.max(2, x(row.node.totals.finish) - x(row.node.totals.start))} height={6} className="pl-summary" />
                ) : null,
              )}

              {/* dependency arrows (below the bars) */}
              <g className="pl-arrows" fill="none">
                {arrows.map((a) => (
                  <path key={a.key} d={a.d} className={`pl-arrow${a.critical ? ' is-critical' : ''}`} markerEnd="url(#pl-arrow)" data-link={a.key} />
                ))}
              </g>

              {bars.map((b) => {
                const s = sched.tasks[b.index]!;
                const task = project.tasks[b.index]!;
                const title = `${task.name}\n${formatTime(s.start)} – ${formatTime(s.finish)} · ${formatDuration(s.duration, task.elapsed && !s.summary, dayBasis(project, s.summary ? null : task), isEstimated(project, b.index))} · ${Math.round(s.percent)} %`;
                return (
                  <GanttBar
                    key={s.id}
                    ctx={ctx}
                    settings={look}
                    s={s}
                    task={task}
                    cal={calOf(s)}
                    index={b.index}
                    top={yOf(b.pos)}
                    x1={b.x1}
                    x2={b.x2}
                    x={x}
                    baseline={baseline?.tasks[s.id]}
                    critical={ctl.showCritical && s.critical}
                    selected={ctl.selected.includes(b.index)}
                    title={title}
                    onGrip={(e, grip) => onBarDown(e, b, grip)}
                    onChoose={() => ctl.select(b.index)}
                    onMenu={(e) => {
                      if (!(ctl.selected.includes(b.index) && ctl.wholeRows)) ctl.selectRow(b.index);
                      contextMenu(e);
                    }}
                    pointer={{ onPointerMove: onMove, onPointerUp: onUp }}
                  />
                );
              })}
              {progressPath && <path d={progressPath} className="pl-progressline" data-testid="progressline" />}
              {linkDrag && <line x1={linkDrag.x1} y1={linkDrag.y1} x2={linkDrag.x2} y2={linkDrag.y2} className="pl-linkline" />}
            </g>
            {/* header: drawn last and moved with the vertical scroll so it stays in view */}
            <g className="pl-head" style={{ transform: 'translateY(var(--st, 0px))' }}>
              <rect x={0} y={0} width={width} height={HEAD_H} className="pl-head-bg" />
              {marks.map((tier, level) => {
                const tierH = HEAD_H / marks.length;
                const y0 = level * tierH;
                const mid = centred(tiers[level]!);
                return (
                  <g key={`tier${level}`}>
                    {level > 0 && <line x1={0} x2={width} y1={y0} y2={y0} className="pl-line" />}
                    {tier.map((h, i) => {
                      const lines = h.label.split('\n');
                      const small = level === marks.length - 1 && marks.length > 1;
                      return (
                        <g key={i}>
                          {h.weekend && <rect x={h.x} y={y0} width={h.w} height={tierH} className="pl-weekend-head" />}
                          <line x1={h.x} x2={h.x} y1={y0} y2={y0 + tierH} className="pl-line" />
                          {lines.map((ln, k) => (
                            <text key={k} x={h.x + (mid ? h.w / 2 : 4)} y={lines.length === 1 ? y0 + tierH / 2 + 4 : y0 + tierH / 2 - 2 + k * 10} textAnchor={mid ? 'middle' : 'start'} className={`pl-htext${small ? ' pl-htext--small' : ''}`}>
                              {ln}
                            </text>
                          ))}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      </div>
      {paneW < TABLE_W && (
        <div className="pl-hscroll" ref={hbar} style={{ width: paneW }} role="group" aria-label={t('Desplazar la tabla')} onScroll={(e) => setScrolled(e.currentTarget.scrollLeft)}>
          <div style={{ width: TABLE_W, height: 1 }} />
        </div>
      )}
    </div>
  );
});
