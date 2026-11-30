/** The look of the Gantt chart: time marks, zoom, styles, formats of single tasks and what is written on the bars. */
import { setLocale, getLocale } from '@suitenova/core-ui';
import { dayOf, parseProject, serializeProject, timeOf } from '@suitenova/plan-core';
import { describe, expect, it } from 'vitest';
import { labelText, labelsOf, over, paintOf, paintStyle } from './bars';
import { PlanCtl, PX_PER_DAY } from './ctl';
import { describeChange } from './recorder';
import { MAX_PPD, MIN_PPD, SCALE_TIERS, timescale, zoomLevel } from './timescale';
import './messages';

const day = (m: number, d: number, y = 2025) => dayOf(y, m, d);
const never = () => false;
const marks = (tiers: Parameters<typeof timescale>[0], from: number, to: number) => timescale(tiers, from, to, from, to, 10, never).map((t) => t.map((k) => k.label));

describe('time marks', () => {
  it('shows the tiers of the four scales', () => {
    const [top, bottom] = marks(SCALE_TIERS.week, day(2, 24), day(3, 17));
    expect(top).toEqual(['feb 2025', 'mar 2025']);
    expect(bottom).toEqual(['24', '3', '10']);
    expect(marks(SCALE_TIERS.day, day(3, 3), day(3, 6))[1]).toEqual(['L\n3', 'M\n4', 'X\n5']);
    expect(marks(SCALE_TIERS.month, day(11, 15, 2024), day(2, 10))).toEqual([['2024', '2025'], ['nov', 'dic', 'ene', 'feb']]);
    const hours = marks(SCALE_TIERS.hour, day(3, 3), day(3, 4));
    expect(hours[0]).toEqual(['L 3 mar 2025']);
    expect(hours[1]).toEqual(['00', '02', '04', '06', '08', '10', '12', '14', '16', '18', '20', '22']);
  });

  it('groups units and writes them as asked', () => {
    expect(marks([{ unit: 'quarter', count: 1, format: 'q yyyy' }], day(2, 1), day(10, 1))[0]).toEqual(['T1 2025', 'T2 2025', 'T3 2025']);
    expect(marks([{ unit: 'month', count: 3, format: 'mmm' }], day(1, 1), day(12, 31))[0]).toEqual(['ene', 'abr', 'jul', 'oct']);
    expect(marks([{ unit: 'week', count: 2, format: 'week' }], day(1, 6), day(2, 3))[0]!.length).toBeGreaterThanOrEqual(2);
    // the first ISO week of 2025 starts on 30 December 2024
    expect(marks([{ unit: 'week', count: 1, format: 'week' }], day(12, 30, 2024), day(1, 13))[0]).toEqual(['S1', 'S2']);
    expect(marks([{ unit: 'year', count: 5, format: 'yy' }], day(1, 1, 2024), day(1, 1, 2031))[0]).toEqual(['20', '25', '30']);
    expect(marks([{ unit: 'day', count: 1, format: 'ddd d' }], day(3, 3), day(3, 5))[0]).toEqual(['lun 3', 'mar 4']);
  });

  it('places the marks without gaps or overlaps, inside the chart', () => {
    for (const tiers of Object.values(SCALE_TIERS)) {
      const lo = day(1, 29);
      for (const tier of timescale(tiers, lo, day(4, 10), lo, day(4, 10), 7, never)) {
        expect(tier.length).toBeGreaterThan(0);
        for (let i = 0; i < tier.length; i++) {
          expect(tier[i]!.x).toBeGreaterThanOrEqual(0);
          if (i) expect(tier[i]!.x).toBeCloseTo(tier[i - 1]!.x + tier[i - 1]!.w);
        }
      }
    }
  });

  it('names months and quarters in the language of the program', () => {
    const locale = getLocale();
    setLocale('en');
    try {
      expect(marks(SCALE_TIERS.month, day(1, 1), day(2, 20))[1]).toEqual(['Jan', 'Feb']);
      expect(marks([{ unit: 'quarter', count: 1, format: 'q' }], day(1, 1), day(5, 1))[0]).toEqual(['Q1', 'Q2']);
    } finally {
      setLocale(locale);
    }
  });

  it('chooses the marks by the width of a day', () => {
    expect(zoomLevel(PX_PER_DAY.hour).tiers).toEqual(SCALE_TIERS.hour);
    expect(zoomLevel(PX_PER_DAY.day).scale).toBe('day');
    expect(zoomLevel(PX_PER_DAY.week).scale).toBe('week');
    expect(zoomLevel(PX_PER_DAY.month).scale).toBe('month');
    expect(zoomLevel(1).tiers.map((t) => t.unit)).toEqual(['year', 'quarter']);
    expect(zoomLevel(0.4).tiers.map((t) => t.unit)).toEqual(['year']);
  });
});

describe('zoom and settings', () => {
  it('zooms in steps, within limits, and a scale of the ribbon starts over', () => {
    const ctl = new PlanCtl();
    ctl.setScale('week');
    ctl.zoomChart(3);
    expect([ctl.ppd, ctl.scale]).toEqual([27, 'day']);
    ctl.zoomChart(1000);
    expect([ctl.ppd, ctl.scale]).toEqual([MAX_PPD, 'hour']);
    ctl.zoomChart(1e-9);
    expect([ctl.ppd, ctl.scale]).toEqual([MIN_PPD, 'month']);
    ctl.setScale('day');
    expect([ctl.ppd, ctl.dayWidth]).toEqual([PX_PER_DAY.day, null]);
    // zooming is looking, not changing the project
    expect(ctl.dirty).toBe(false);
  });

  it('keeps chosen tiers while zooming, and saves them with the project', () => {
    const ctl = new PlanCtl();
    ctl.setGantt({ timescale: [{ unit: 'month', count: 1, format: 'mmmm' }], tracking: true });
    ctl.zoomChart(4);
    expect(ctl.tiers).toHaveLength(1);
    expect(ctl.dirty).toBe(true);
    expect(ctl.canUndo).toBe(false);
    const other = new PlanCtl();
    other.load(parseProject(serializeProject(ctl.saved)), 'a.novaplan', null);
    expect(other.gantt).toEqual(ctl.gantt);
    other.setGantt({ timescale: undefined, tracking: false });
    expect([other.gantt, other.saved.layout]).toEqual([{}, undefined]);
    // setting what is already there changes nothing
    other.markSaved('a.novaplan', null);
    other.setGantt({ slack: false });
    expect(other.dirty).toBe(false);
  });
});

describe('formats of single tasks', () => {
  const sample = () => {
    const ctl = new PlanCtl();
    ctl.project = { ...ctl.project, start: timeOf(day(3, 3), 480) };
    for (const name of ['A', 'B', 'C']) ctl.add({ name, duration: 960 });
    return ctl;
  };

  it('toggles bold and italic of the selected tasks as one step', () => {
    const ctl = sample();
    ctl.selectRow(0);
    ctl.selectRow(1, 'range');
    ctl.toggleText('bold');
    expect(ctl.project.tasks.map((t) => t.format?.text?.bold)).toEqual([true, true, undefined]);
    ctl.toggleText('bold');
    expect(ctl.project.tasks[0]!.format).toEqual({ text: { bold: false } });
    ctl.undo();
    ctl.undo();
    expect(ctl.project.tasks.every((t) => !t.format)).toBe(true);
  });

  it('takes the bold of a summary away', () => {
    const ctl = sample();
    ctl.select(1);
    ctl.shift(1);
    ctl.selectCell(0, 'name');
    ctl.toggleText('bold');
    expect(ctl.textStyle(0).bold).toBe(false);
  });

  it('removes the format when nothing is left of it', () => {
    const ctl = sample();
    ctl.selectRow(2);
    ctl.formatSelected(() => ({ bar: '#ff0000' }));
    expect(ctl.project.tasks[2]!.format).toEqual({ bar: '#ff0000' });
    const before = ctl.project;
    ctl.formatSelected((f) => f);
    expect(ctl.project).toBe(before);
    ctl.formatSelected(() => ({ bar: undefined, text: {} }));
    expect('format' in ctl.project.tasks[2]!).toBe(false);
  });

  it('says in a recording that formats are not written', () => {
    const ctl = sample();
    const next = { ...ctl.project, tasks: ctl.project.tasks.map((t) => ({ ...t, format: { bar: '#ff0000' } })) };
    expect(describeChange(ctl.project, next).unsupported).toEqual(['formato de las tareas']);
  });

  it('copies the format with the task', () => {
    const ctl = sample();
    ctl.selectRow(0);
    ctl.formatSelected(() => ({ bar: '#ff0000' }));
    ctl.copy();
    ctl.goEntry();
    ctl.paste(ctl.clip!);
    expect(ctl.project.tasks[3]!.format).toEqual({ bar: '#ff0000' });
  });
});

describe('painting the bars', () => {
  it('gives a critical bar its own style, and a colour of the task wins', () => {
    const g = { bars: { task: { color: '#112233', shape: 'thin' as const }, manual: { color: '#00ff00' } } };
    expect(paintOf(g, 'task')).toEqual({ color: '#112233', shape: 'thin', pattern: 'solid' });
    // red from the style sheet, but still thin
    expect(paintOf(g, 'task', { critical: true })).toEqual({ color: undefined, shape: 'thin', pattern: 'solid' });
    expect(paintOf(g, 'task', { manual: true }).color).toBe('#00ff00');
    expect(paintOf(g, 'task', { critical: true }, '#abcdef').color).toBe('#abcdef');
    expect(paintOf({ bars: { milestone: { color: '#8000ff' } } }, 'milestone', { critical: true }).color).toBe('#8000ff');
    expect(paintStyle(paintOf({}, 'task'), '#000000')).toBeUndefined();
    expect(paintStyle({ shape: 'rounded', pattern: 'stripes' }, '#4a7bd0')).toEqual({ fill: 'url(#pl-pat-4a7bd0)', stroke: '#4a7bd0' });
    expect(paintStyle({ shape: 'rounded', pattern: 'hollow', color: '#ff0000' }, '#000000')).toMatchObject({ fill: 'transparent', stroke: '#ff0000' });
  });

  it('writes the name by default, how it goes in the tracking view, and what was chosen', () => {
    expect(labelsOf({}, 'task')).toEqual({ right: 'name' });
    expect(labelsOf({ tracking: true }, 'task')).toEqual({ right: 'percent' });
    expect(labelsOf({ tracking: true }, 'milestone')).toEqual({ right: 'finish' });
    expect(labelsOf({ tracking: true, labels: { task: { left: 'start' } } }, 'task')).toEqual({ left: 'start' });
    const ctl = new PlanCtl();
    ctl.project = { ...ctl.project, start: timeOf(day(3, 3), 480) };
    ctl.add({ name: 'A', duration: 960, percent: 40 });
    const ctx = ctl.ctx!;
    expect(['name', 'start', 'finish', 'percent', 'duration', '', 'nope'].map((f) => labelText(ctx, 0, f))).toEqual(['A', '03/03/2025', '04/03/2025', '40 %', '2d', '', '']);
  });

  it('writes in black or white over a colour', () => {
    expect([over('#000000'), over('#ffff00'), over('#4a7bd0')]).toEqual(['#ffffff', '#000000', '#ffffff']);
  });
});
