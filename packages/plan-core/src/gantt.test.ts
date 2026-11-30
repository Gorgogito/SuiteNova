import { describe, expect, it } from 'vitest';
import { CalendarSet, dayOf, newProject, newTask, parseProject, percentAt, progressPoint, progressTime, sanitizeGantt, schedule, serializeProject, textStyleOf, timeOf, type GanttSettings, type Project } from './index';

const MON = dayOf(2025, 3, 3);
const T = (d: number, h: number) => timeOf(MON + d, h * 60);

/** One task of five working days from Monday 3 March 2025 at 08:00. */
function week(percent = 0): Project {
  const p = newProject('Prueba', T(0, 8));
  p.tasks = [{ ...newTask('A'), duration: 5 * 480, percent }];
  return p;
}
const first = (p: Project) => {
  const s = schedule(p);
  return { s: s.tasks[0]!, cal: new CalendarSet(p.calendars, p.calendar).get(null) };
};

describe('progress in working time', () => {
  it('reaches the middle of the third day at half of a week, not half of the calendar', () => {
    const { s, cal } = first(week());
    expect(progressTime(s, 0, cal)).toBe(T(0, 8));
    expect(progressTime(s, 50, cal)).toBe(T(2, 12));
    expect(progressTime(s, 100, cal)).toBe(T(4, 17));
    expect(percentAt(s, T(2, 12), cal)).toBeCloseTo(50);
    expect(percentAt(s, T(0, 0), cal)).toBe(0);
    expect(percentAt(s, T(9, 0), cal)).toBe(100);
  });

  it('skips the weekend', () => {
    const p = week();
    p.tasks[0]!.duration = 10 * 480;
    const { s, cal } = first(p);
    // half of two weeks is the end of the first one
    expect(progressTime(s, 50, cal)).toBe(T(4, 17));
    expect(percentAt(s, T(5, 12), cal)).toBeCloseTo(50);
  });

  it('points at where each task stands on the status date', () => {
    const status = T(2, 17);
    const at = (percent: number) => {
      const { s, cal } = first(week(percent));
      return progressPoint(s, status, cal);
    };
    // late: nothing done; behind; ahead
    expect(at(0)).toBe(T(0, 8));
    expect(at(20)).toBe(T(0, 17));
    expect(at(80)).toBe(T(3, 17));
    // done, scheduled to end after the status date
    expect(at(100)).toBe(T(4, 17));
    const done = first(week(100));
    expect(progressPoint(done.s, T(8, 8), done.cal)).toBeNull();
    // not due yet
    const later = first(week());
    expect(progressPoint(later.s, T(-3, 8), later.cal)).toBeNull();
    expect(progressPoint({ ...later.s, summary: true }, status, later.cal)).toBeNull();
  });
});

describe('the look of the chart', () => {
  const settings: GanttSettings = {
    bars: { task: { color: '#112233', shape: 'thin', pattern: 'stripes' } },
    labels: { task: { left: 'start', right: '' } },
    grid: { rows: false, color: '#aabbcc' },
    text: { all: { italic: true }, summary: { bold: false, color: '#000000' }, critical: { color: '#ff0000' } },
    timescale: [{ unit: 'quarter', count: 1, format: 'q yyyy' }, { unit: 'month', count: 2, format: 'mmm' }],
    tracking: true,
    slack: true,
    progressLine: 'status',
  };

  it('is saved with the project and read back, also what belongs to each task', () => {
    const p = week();
    p.layout = { gantt: settings };
    p.tasks[0]!.format = { bar: '#00ff00', text: { bold: true, fill: '#ffff00' } };
    const back = parseProject(serializeProject(p));
    expect(back.layout!.gantt).toEqual(settings);
    expect(back.tasks[0]!.format).toEqual(p.tasks[0]!.format);
  });

  it('drops what is not valid in a damaged file', () => {
    expect(sanitizeGantt(null)).toBeUndefined();
    expect(sanitizeGantt({ bars: { task: { color: 'red', shape: 'round' }, nope: {} }, grid: { rows: 'yes' }, tracking: 1, progressLine: 'never', text: [] })).toBeUndefined();
    expect(sanitizeGantt({ timescale: [{ unit: 'eon' }, { unit: 'week', count: -3, format: 'x' }, { unit: 'day' }, { unit: 'hour' }] })).toEqual({ timescale: [{ unit: 'week', count: 1, format: 'd' }, { unit: 'day', count: 1, format: 'letter d' }] });
    const raw = JSON.parse(serializeProject(week()));
    raw.tasks[0].format = { bar: 'url(#x)', text: { color: 'javascript:1' } };
    expect(parseProject(JSON.stringify(raw)).tasks[0]!.format).toBeUndefined();
  });

  it('lays the text styles one over another', () => {
    expect(textStyleOf(settings, { summary: false, milestone: false, critical: false }, undefined)).toEqual({ italic: true });
    expect(textStyleOf(settings, { summary: true, milestone: false, critical: true }, undefined)).toEqual({ italic: true, bold: false, color: '#ff0000' });
    expect(textStyleOf(settings, { summary: false, milestone: false, critical: true }, { text: { color: '#00ff00', italic: false } })).toEqual({ italic: false, color: '#00ff00' });
    expect(textStyleOf(undefined, { summary: true, milestone: false, critical: false }, undefined)).toEqual({});
  });
});
