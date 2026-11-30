import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { CalendarSet, normalizePeriods } from './calendar';
import {
  BASELINES, STANDARD_CALENDAR_ID, dayOfTime, isoOfTime, newAssignment, newId, newProject, newResource, newTask, standardCalendar, timeOf, timeOfIso,
  type Accrual, type CalendarDef, type ConstraintType, type Contour, type CustomFieldDef, type CustomFieldType, type LinkType, type Project, type Resource, type Task, type TaskType, type Time, type WorkPeriod,
} from './model';
import { contourAverage, derive } from './taskcalc';
import { isEstimated } from './ops';
import { schedule, type AssignmentCalc, type Segment } from './schedule';
import { frontLoad, shapeOf } from './spread';

const NS = 'http://schemas.microsoft.com/project';

/** "PT40H0M0S" / "P1DT4H" to minutes. */
export function parseIsoDuration(s: string): number {
  const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(s.trim());
  if (!m) return 0;
  return Math.round(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60);
}

/** Minutes (which may have a fraction) as Project writes a length of time. */
const isoDuration = (minutes: number): string => {
  const seconds = Math.round(Math.max(0, minutes) * 6000) / 100;
  return `PT${Math.floor(seconds / 3600)}H${Math.floor((seconds % 3600) / 60)}M${Math.round((seconds % 60) * 100) / 100}S`;
};
const arr = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

// MSPDI link type: 0 FF, 1 FS, 2 SF, 3 SS
const LINK_OUT: Record<LinkType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };
const LINK_IN: LinkType[] = ['FF', 'FS', 'SF', 'SS'];
// MSPDI constraint types: 0 ASAP, 1 ALAP, 2 MSO, 3 MFO, 4 SNET, 5 SNLT, 6 FNET, 7 FNLT
const CONSTRAINT_OUT: Record<ConstraintType, number> = { asap: 0, alap: 1, mso: 2, mfo: 3, snet: 4, snlt: 5, fnet: 6, fnlt: 7 };
const CONSTRAINT_IN: Record<number, ConstraintType> = { 0: 'asap', 1: 'alap', 2: 'mso', 3: 'mfo', 4: 'snet', 5: 'snlt', 6: 'fnet', 7: 'fnlt' };
const TYPE_OUT: Record<TaskType, number> = { units: 0, duration: 1, work: 2 };
const TYPE_IN: TaskType[] = ['units', 'duration', 'work'];
const ACCRUAL_OUT: Record<Accrual, number> = { start: 1, end: 2, prorated: 3 };
const ACCRUAL_IN: Record<number, Accrual> = { 1: 'start', 2: 'end', 3: 'prorated' };

/** Formats 4, 6, 8, 10, 12 (and the estimated variants +32) are elapsed units. */
const isElapsedFormat = (f: number): boolean => [4, 6, 8, 10, 12, 36, 38, 40, 42, 44].includes(f);

/** Work contours by their number in Project (0 is flat; 8, a hand-made one, has no equivalent here). */
const CONTOUR_IN: (Contour | undefined)[] = [undefined, 'back', 'front', 'doublePeak', 'earlyPeak', 'latePeak', 'bell', 'turtle'];

/** Project writes amounts of money in hundredths (rates per hour or unit are written as they are). */
const money = (v: number): number => Math.round(v * 10000) / 100;
/** Project's own "no limit" dates. */
/** The ISO 4217 code the schema asks for beside the symbol; XXX ("no currency") for a symbol that does not say. */
const CURRENCY_CODES: Record<string, string> = { '€': 'EUR', $: 'USD', US$: 'USD', 'S/': 'PEN', 'S/.': 'PEN', '£': 'GBP', '¥': 'JPY', R$: 'BRL', MX$: 'MXN', '₹': 'INR', '₩': 'KRW', Fr: 'CHF', Bs: 'BOB', Q: 'GTQ', '₡': 'CRC', '₲': 'PYG' };
export const currencyCode = (symbol: string): string => CURRENCY_CODES[symbol.trim()] ?? (/^[A-Z]{3}$/.test(symbol.trim()) ? symbol.trim() : 'XXX');
const FIRST = '1984-01-01T00:00:00';
const LAST = '2049-12-31T23:59:00';
const dayStart = (day: number): string => isoOfTime(timeOf(day, 0));

/** The cost rate tables of a resource as rows of dates, the way Project lists them. */
function ratesOut(r: Resource): object[] {
  const out: object[] = [];
  for (let table = 0; table < 5; table++) {
    const rows = (r.rates ?? []).filter((x) => x.table === table);
    const open = table === 0 ? undefined : rows.find((x) => x.from === null);
    const first = table === 0 ? { rate: r.rate, overtimeRate: r.overtimeRate ?? 0, costPerUse: r.costPerUse } : (open ?? { rate: 0, overtimeRate: 0, costPerUse: 0 });
    const later = rows.filter((x) => x.from !== null).sort((a, b) => a.from! - b.from!);
    if (table > 0 && !rows.length) continue;
    [{ ...first, from: null }, ...later].forEach((x, k) => {
      const next = later[k];
      out.push({
        RatesFrom: x.from === null ? FIRST : dayStart(x.from),
        RatesTo: next ? dayStart(next.from!) : LAST,
        RateTable: table,
        StandardRate: x.rate,
        // a material has no time unit, and the schema allows none to be written here
        ...(r.type === 'material' ? {} : { StandardRateFormat: 2 }),
        OvertimeRate: x.overtimeRate,
        OvertimeRateFormat: 2,
        CostPerUse: money(x.costPerUse),
      });
    });
  }
  return out;
}

const clock = (m: number): string => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
const minuteOfClock = (s: string): number => {
  const m = /^(\d{1,2}):(\d{2})/.exec(s.trim());
  return m ? +m[1]! * 60 + +m[2]! : 0;
};

/** The periods of a calendar for each day of the week after resolving its base calendar. */
function flatWeek(def: CalendarDef, set: CalendarSet): WorkPeriod[][] {
  const cal = set.get(def.id);
  // 1970-01-04 is a Sunday
  return Array.from({ length: 7 }, (_, i) => cal.periodsOf(3 + i));
}

function flatExceptions(def: CalendarDef, set: CalendarSet, depth = 0): CalendarDef['exceptions'] {
  const base = def.base && depth < 8 ? set.def(def.base) : undefined;
  return [...(base && base !== def ? flatExceptions(base, set, depth + 1) : []), ...def.exceptions];
}

export interface MspdiExportOptions {
  /**
   * Write the custom task fields and the full list of task splits as extended attributes. The field numbers are
   * not checked against Microsoft Project, so this is off unless asked for: NovaPlan reads them back, Project may not.
   */
  extendedFields?: boolean;
}

/** Kinds of extended attribute with how many Project has and the (unverified) number of the first. */
const EXT_KINDS: Record<string, { name: string; max: number; base: number }> = {
  text: { name: 'Text', max: 30, base: 188743731 },
  number: { name: 'Number', max: 20, base: 188743767 },
  cost: { name: 'Cost', max: 10, base: 188743786 },
  date: { name: 'Date', max: 10, base: 188743745 },
  flag: { name: 'Flag', max: 20, base: 188743752 },
  duration: { name: 'Duration', max: 10, base: 188743776 },
};
const SPLITS_ALIAS = 'NovaPlan:divisiones';

/**
 * Project follows an inserted project by opening its file, and asks for it when it cannot: only a Project file is marked
 * as one. Any other subproject (a .novaplan, an XML) travels as an ordinary summary task with its sub-tasks.
 */
function insertedProject(t: Task): { IsSubproject?: 1; SubprojectName?: string } {
  const file = t.subproject?.path ?? t.subproject?.name;
  return file && /\.mpp$/i.test(file) ? { IsSubproject: 1, SubprojectName: file } : {};
}

export function exportMspdi(p: Project, opts: MspdiExportOptions = {}): string {
  const s = schedule(p);
  const set = s.calendars;
  const uid = (id: string) => p.tasks.findIndex((t) => t.id === id) + 1;
  const ruid = (id: string) => p.resources.findIndex((r) => r.id === id) + 1;
  const cuid = (id: string | null) => {
    const i = p.calendars.findIndex((c) => c.id === (id ?? p.calendar));
    return (i < 0 ? 0 : i) + 1;
  };
  const times = (ps: WorkPeriod[]) => ({ WorkingTime: ps.slice(0, 5).map((x) => ({ FromTime: clock(x.from), ToTime: x.to >= 1440 ? '00:00:00' : clock(x.to) })) });
  const calendars = p.calendars.map((c, i) => {
    const week = flatWeek(c, set);
    const exceptions = flatExceptions(c, set);
    return {
      UID: i + 1,
      Name: c.name,
      IsBaseCalendar: 1,
      IsBaselineCalendar: 0,
      BaseCalendarUID: -1,
      WeekDays: { WeekDay: week.map((ps, k) => ({ DayType: k + 1, DayWorking: ps.length ? 1 : 0, ...(ps.length ? { WorkingTimes: times(ps) } : {}) })) },
      ...(exceptions.length
        ? {
            Exceptions: {
              Exception: exceptions.map((e, k) => ({
                EnteredByOccurrences: 0,
                TimePeriod: { FromDate: `${isoOfTime(timeOf(e.from, 0))}`, ToDate: `${isoOfTime(timeOf(e.to, 1439))}` },
                Name: e.name ?? `Excepción ${k + 1}`,
                DayWorking: e.periods.length ? 1 : 0,
                ...(e.periods.length ? { WorkingTimes: times(normalizePeriods(e.periods)) } : {}),
              })),
            },
          }
        : {}),
    };
  });

  // extended attributes: one per custom task field, plus one for the splits
  interface Ext { fieldId: number; name: string; alias: string; kind: string; custom: string | null }
  const ext: Ext[] = [];
  if (opts.extendedFields) {
    const used: Record<string, number> = {};
    const take = (kind: string, alias: string, custom: string | null) => {
      const k = EXT_KINDS[kind]!;
      const n = (used[kind] = (used[kind] ?? 0) + 1);
      if (n > k.max) return;
      ext.push({ fieldId: k.base + (n - 1) * (kind === 'text' ? 3 : 1), name: `${k.name}${n}`, alias, kind, custom });
    };
    for (const c of p.customFields.filter((x) => x.target === 'task')) take(c.type === 'list' ? 'text' : c.type, c.name, c.id);
    if (p.tasks.some((t) => t.splits.length)) take('text', SPLITS_ALIAS, null);
  }
  const extValue = (kind: string, v: unknown): string | null => {
    if (v === null || v === undefined || v === '') return null;
    if (kind === 'flag') return v ? '1' : '0';
    if (kind === 'date') return typeof v === 'number' ? isoOfTime(v) : null;
    if (kind === 'duration') return typeof v === 'number' ? isoDuration(v) : null;
    return String(v);
  };

  const bl = (i: number, id: string) => {
    const e = p.baselines[i]?.tasks[id];
    return e ? { Number: i, Start: isoOfTime(e.start), Finish: isoOfTime(e.finish), Duration: isoDuration(e.duration), DurationFormat: 7, Work: isoDuration(e.work), Cost: money(e.cost) } : null;
  };

  /** The stretches of a split task, joined across the pauses that the work done has not reached yet. */
  const reached = (i: number): Segment[] => {
    const st = s.tasks[i]!;
    const done = Math.round((st.duration * st.percent) / 100);
    const out: Segment[] = [];
    let worked = 0;
    for (const seg of st.segments) {
      const last = out[out.length - 1];
      if (last && done < worked) out[out.length - 1] = { start: last.start, finish: seg.finish };
      else if (last && done <= 0) out[out.length - 1] = { start: last.start, finish: seg.finish };
      else out.push(seg);
      worked += s.taskCalendars[i]!.workBetween(seg.start, seg.finish);
    }
    return out;
  };
  /** Where the work under way stopped and went on: the last pause it has reached. */
  const pause = (i: number) => {
    const parts = reached(i);
    return parts.length > 1 ? { Stop: isoOfTime(parts[parts.length - 2]!.finish), Resume: isoOfTime(parts[parts.length - 1]!.start) } : {};
  };

  const tasks = [
    { UID: 0, ID: 0, Name: p.name, Type: 1, IsNull: 0, OutlineNumber: '0', OutlineLevel: 0, Start: isoOfTime(s.start), Finish: isoOfTime(s.finish), Summary: 1 },
    ...p.tasks.map((t, i) => {
      const st = s.tasks[i]!;
      const baselines = Array.from({ length: BASELINES }, (_, k) => bl(k, t.id)).filter((x): x is NonNullable<ReturnType<typeof bl>> => x !== null);
      /** Working minutes already done and still to do. */
      const done = st.summary ? 0 : Math.round((st.duration * st.percent) / 100);
      return {
        UID: i + 1,
        ID: i + 1,
        Name: t.name,
        Active: st.inactive ? 0 : 1,
        Manual: t.manual ? 1 : 0,
        Type: TYPE_OUT[t.type],
        IsNull: 0,
        WBS: st.wbs,
        OutlineNumber: st.wbs,
        OutlineLevel: t.outline,
        Priority: t.priority ?? 500,
        Start: isoOfTime(st.start),
        Finish: isoOfTime(st.finish),
        Duration: isoDuration(st.duration),
        ...(t.manual && t.manualStart !== null ? { ManualStart: isoOfTime(t.manualStart) } : {}),
        ...(t.manual && t.manualFinish !== null ? { ManualFinish: isoOfTime(t.manualFinish) } : {}),
        ...(t.manual ? { ManualDuration: isoDuration(st.duration) } : {}),
        DurationFormat: (t.elapsed ? 8 : 7) + (isEstimated(p, i) ? 32 : 0),
        Work: isoDuration(st.work),
        // Project keeps only one interruption of a task here, and only once the work has got to it
        ...(!st.summary && reached(i).length > 1 ? { ...pause(i), ResumeValid: 1 } : {}),
        EffortDriven: t.effortDriven ? 1 : 0,
        Recurring: t.recurrence ? 1 : 0,
        Estimated: isEstimated(p, i) ? 1 : 0,
        Milestone: st.milestone ? 1 : 0,
        Summary: st.summary ? 1 : 0,
        Critical: st.critical ? 1 : 0,
        ...insertedProject(t),
        FixedCost: money(t.fixedCost),
        FixedCostAccrual: ACCRUAL_OUT[t.fixedCostAccrual],
        PercentComplete: Math.round(st.percent),
        PercentWorkComplete: st.work > 0 ? Math.round((st.actualWork / st.work) * 100) : Math.round(st.percent),
        Cost: money(st.cost),
        OvertimeWork: isoDuration(st.summary ? 0 : derive(t, p.resources).overtime),
        ...(st.actualStart !== null ? { ActualStart: isoOfTime(st.actualStart) } : {}),
        ...(st.actualFinish !== null ? { ActualFinish: isoOfTime(st.actualFinish) } : {}),
        ...(st.summary ? {} : { ActualDuration: isoDuration(done) }),
        ActualCost: money(st.actualCost),
        ActualWork: isoDuration(st.actualWork),
        ...(st.summary ? {} : { RemainingDuration: isoDuration(Math.max(0, st.duration - done)) }),
        RemainingWork: isoDuration(st.remainingWork),
        ConstraintType: CONSTRAINT_OUT[t.constraint.type],
        ...(t.calendar ? { CalendarUID: cuid(t.calendar) } : { CalendarUID: -1 }),
        ...(t.constraint.date !== null && t.constraint.type !== 'asap' && t.constraint.type !== 'alap' ? { ConstraintDate: isoOfTime(t.constraint.date) } : {}),
        ...(t.deadline !== null ? { Deadline: isoOfTime(t.deadline) } : {}),
        ...(t.levelDelay ? { LevelingDelay: t.levelDelay * 10, LevelingDelayFormat: 3 } : {}),
        // a task with its own calendar follows it alone, unless the project waits for the calendars of the resources:
        // Project would otherwise ask for both to be working
        ...(t.calendar && !st.summary && !p.resourceCalendars ? { IgnoreResourceCalendar: 1 } : {}),
        ...(t.notes ? { Notes: t.notes } : {}),
        ...(t.links.length
          ? {
              PredecessorLink: t.links
                .filter((l) => uid(l.task) > 0)
                .map((l) => ({ PredecessorUID: uid(l.task), Type: LINK_OUT[l.type], CrossProject: 0, LinkLag: Math.round(l.percent ? l.lag : l.lag * 10), LagFormat: l.percent ? (l.elapsed ? 20 : 19) : l.elapsed ? 8 : 7 })),
            }
          : {}),
        ...(() => {
          const values = ext
            .map((e) => {
              const v = e.custom ? extValue(e.kind, t.custom[e.custom]) : t.splits.length ? t.splits.map((x) => `${x.after}:${x.gap}`).join(';') : null;
              return v === null ? null : { FieldID: e.fieldId, Value: v };
            })
            .filter((x): x is { FieldID: number; Value: string } => x !== null);
          return values.length ? { ExtendedAttribute: values } : {};
        })(),
        ...(baselines.length ? { Baseline: baselines } : {}),
      };
    }),
  ];
  const resources = [
    // the row of "nobody", which Project writes without a name
    { UID: 0, ID: 0, Type: 1, IsNull: 0 },
    ...p.resources.map((r, i) => ({
      UID: i + 1,
      ID: i + 1,
      Name: r.name,
      Type: r.type === 'work' ? 1 : 0,
      IsNull: 0,
      ...(r.group ? { Group: r.group } : {}),
      ...(r.email ? { EmailAddress: r.email } : {}),
      MaxUnits: r.maxUnits,
      StandardRate: r.rate,
      // 2 = per hour, 8 = the rate of a material
      StandardRateFormat: r.type === 'material' ? 8 : 2,
      OvertimeRate: r.overtimeRate ?? 0,
      OvertimeRateFormat: 2,
      CostPerUse: money(r.costPerUse),
      ...(r.calendar ? { CalendarUID: cuid(r.calendar) } : {}),
      IsCostResource: r.type === 'cost' ? 1 : 0,
      ...(r.availability?.length ? { AvailabilityPeriods: { AvailabilityPeriod: r.availability.map((a) => ({ AvailableFrom: a.from === null ? FIRST : dayStart(a.from), AvailableTo: a.to === null ? LAST : isoOfTime(timeOf(a.to, 1439)), AvailableUnits: a.units })) } } : {}),
      ...(r.type !== 'cost' && (r.rates?.length || r.overtimeRate) ? { Rates: { Rate: ratesOut(r) } } : {}),
    })),
  ];
  /**
   * The regular work of each day, done (type 2) and to be done (type 1). Project takes from it how a contoured
   * assignment is spread and where a task is split (the days of a pause are left out).
   */
  const timephased = (i: number, days: AssignmentCalc['days'], uidOf: number): object[] => {
    const rows: object[] = [];
    const slot = (type: number, from: Time, to: Time, value: number) => {
      if (to > from) rows.push({ Type: type, UID: uidOf, Start: isoOfTime(from), Finish: isoOfTime(to), Unit: 1, Value: isoDuration(value) });
    };
    // a pause still ahead is written as days with no work; the days of one already passed are left out
    const parts = reached(i);
    for (const type of [2, 1]) {
      for (const seg of parts) {
        const first = dayOfTime(seg.start);
        const last = dayOfTime(Math.max(seg.start, seg.finish - 1));
        const clockOf = seg.start - timeOf(first, 0);
        for (let d = first; d <= last; d++) {
          const all = days.work.get(d) ?? 0;
          const regular = days.regular.get(d) ?? 0;
          const done = all > 0 ? ((days.actualWork.get(d) ?? 0) * regular) / all : 0;
          const value = type === 2 ? done : regular - done;
          if (value <= 0.01 && (type === 2 || done > 0.01)) continue;
          slot(type, d === first ? seg.start : timeOf(d, clockOf), d === last ? seg.finish : timeOf(d + 1, clockOf), value);
        }
      }
    }
    return rows;
  };
  /** The days of a split task without resources: all of its working time. */
  const ownDays = (i: number, percent: number): AssignmentCalc['days'] => {
    const work = shapeOf(s.taskCalendars[i]!, s.tasks[i]!.segments, false, s.tasks[i]!.start);
    const total = [...work.values()].reduce((a, b) => a + b, 0);
    return { work, regular: work, actualWork: frontLoad(work, (total * percent) / 100), cost: new Map(), actualCost: new Map() };
  };
  const assignments: object[] = [];
  // the assignments of inactive tasks are part of the plan too, although they weigh nothing
  const calcs = new Map(s.assignments.map((a) => [`${a.task}|${a.resource}`, a]));
  p.tasks.forEach((t, i) => {
    const st = s.tasks[i]!;
    if (st.summary) return;
    const split = st.segments.length > 1;
    for (const own of t.assignments) {
      const r = ruid(own.resource);
      if (r <= 0) continue;
      const a = calcs.get(`${i}|${own.resource}`);
      const type = p.resources[r - 1]!.type;
      const uidOf = assignments.length + 1;
      const pct = st.percent / 100;
      // Project writes the quantity of a material as hours of "work", and the amount of a cost as ten-thousandths of an hour
      const quantity = type === 'material' ? own.units * 60 : type === 'cost' ? own.units * 0.006 : 0;
      const work = type === 'work' ? (a ? a.work : derive(t, p.resources).work) : quantity;
      const overtime = type === 'work' ? (a?.overtime ?? own.overtime ?? 0) : 0;
      const actual = type === 'work' ? (a?.actualWork ?? 0) : quantity * pct;
      const actualOvertime = work > 0 ? (overtime * actual) / work : 0;
      assignments.push({
        UID: uidOf,
        TaskUID: i + 1,
        ResourceUID: r,
        ActualCost: money(a?.actualCost ?? 0),
        ActualOvertimeWork: isoDuration(actualOvertime),
        ActualWork: isoDuration(actual),
        Cost: money(a?.cost ?? (type === 'cost' ? own.units : 0)),
        CostRateTable: own.rateTable ?? 0,
        Finish: isoOfTime(st.finish),
        ...(type === 'work' ? {} : { HasFixedRateUnits: 1, FixedMaterial: type === 'material' ? 1 : 0 }),
        OvertimeWork: isoDuration(overtime),
        RegularWork: isoDuration(Math.max(0, work - overtime)),
        RemainingCost: money(a?.remainingCost ?? 0),
        RemainingOvertimeWork: isoDuration(overtime - actualOvertime),
        // Project reads the overtime apart from this: what is left in regular hours
        RemainingWork: isoDuration(Math.max(0, work - actual - (overtime - actualOvertime))),
        Start: isoOfTime(st.start),
        ...pause(i),
        ...(type === 'cost' ? {} : { Units: own.units }),
        Work: isoDuration(work),
        // Project cannot keep a named contour on a split task: it is then a hand-made one (8), given by the days
        WorkContour: own.contour ? (split ? 8 : CONTOUR_IN.indexOf(own.contour)) : 0,
        ...(a && type === 'work' && (own.contour || own.span !== undefined || split) ? { TimephasedData: timephased(i, a.days, uidOf) } : {}),
      });
    }
    if (split && !t.assignments.length) {
      const uidOf = assignments.length + 1;
      const done = Math.round((st.duration * st.percent) / 100);
      assignments.push({
        UID: uidOf,
        TaskUID: i + 1,
        ResourceUID: -65535,
        ActualWork: isoDuration(done),
        Finish: isoOfTime(st.finish),
        RemainingWork: isoDuration(st.duration - done),
        Start: isoOfTime(st.start),
        ...pause(i),
        Units: 1,
        Work: isoDuration(st.duration),
        TimephasedData: timephased(i, ownDays(i, st.percent), uidOf),
      });
    }
  });
  const doc = {
    '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8', '@_standalone': 'yes' },
    Project: {
      '@_xmlns': NS,
      SaveVersion: 12,
      Name: p.name,
      Title: p.name,
      CreationDate: new Date().toISOString().slice(0, 19),
      ScheduleFromStart: p.fromFinish ? 0 : 1,
      StartDate: isoOfTime(p.fromFinish ? s.start : p.start),
      FinishDate: isoOfTime(p.fromFinish && p.finish !== undefined ? p.finish : s.finish),
      // in the order of the schema
      CurrencySymbol: p.currency,
      CurrencyCode: currencyCode(p.currency),
      CalendarUID: cuid(null),
      DefaultStartTime: '08:00:00',
      DefaultFinishTime: '17:00:00',
      MinutesPerDay: p.minutesPerDay,
      MinutesPerWeek: p.minutesPerWeek,
      DaysPerMonth: p.daysPerMonth,
      ...(p.statusDate !== null ? { StatusDate: isoOfTime(p.statusDate) } : {}),
      // without this, Project takes the file as edited by someone else and recalculates it, leaving tasks with no length
      ProjectExternallyEdited: 0,
      ...(ext.length ? { ExtendedAttributes: { ExtendedAttribute: ext.map((e) => ({ FieldID: e.fieldId, FieldName: e.name, Alias: e.alias })) } } : {}),
      Calendars: { Calendar: calendars },
      Tasks: { Task: tasks },
      Resources: { Resource: resources },
      ...(assignments.length ? { Assignments: { Assignment: assignments } } : {}),
    },
  };
  return new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@_', format: true, suppressEmptyNode: false }).build(doc) as string;
}

export interface MspdiResult {
  project: Project;
  warnings: string[];
}

const CUSTOM_PREFIX: Record<string, CustomFieldType> = { text: 'text', number: 'number', cost: 'cost', flag: 'flag', date: 'date', duration: 'duration', start: 'date', finish: 'date' };

export function importMspdi(xml: string): MspdiResult {
  let doc: any;
  try {
    doc = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true, removeNSPrefix: true }).parse(xml);
  } catch {
    throw new Error('El archivo no es un XML válido.');
  }
  const root = doc?.Project;
  if (!root || typeof root !== 'object') throw new Error('No es un archivo de Microsoft Project XML (MSPDI). Los archivos .mpp no se pueden abrir: en Project, usa Archivo > Guardar como > XML.');
  const warnings: string[] = [];
  const minPerDay = Number(root.MinutesPerDay) > 0 ? Number(root.MinutesPerDay) : 480;
  const rawTasksAll = arr<any>(root.Tasks?.Task);
  const first = rawTasksAll.find((t) => String(t.UID) !== '0');
  const start = timeOfIso(String(root.StartDate ?? '')) ?? timeOfIso(String(first?.Start ?? '')) ?? timeOf(Math.floor(Date.now() / 86400000), 480);
  const p = newProject(String(root.Title ?? root.Name ?? 'Proyecto importado'), start);
  // Nova Plan used to write amounts of money as they are: its files are told apart by the name it gave to "nobody"
  const old = root.BuildNumber === undefined && arr<any>(root.Resources?.Resource).some((r) => String(r.UID) === '0' && String(r.Name) === 'Sin asignar');
  const cash = (v: unknown): number => (Number(v) || 0) / (old ? 1 : 100);
  if (String(root.ScheduleFromStart) === '0') {
    const finish: Time | null = timeOfIso(String(root.FinishDate ?? ''));
    if (finish !== null) {
      p.fromFinish = true;
      p.finish = finish;
    }
  }
  p.minutesPerDay = minPerDay;
  p.minutesPerWeek = Number(root.MinutesPerWeek) > 0 ? Number(root.MinutesPerWeek) : minPerDay * 5;
  p.daysPerMonth = Number(root.DaysPerMonth) > 0 ? Number(root.DaysPerMonth) : 20;
  if (root.CurrencySymbol) p.currency = String(root.CurrencySymbol);
  const status = timeOfIso(String(root.StatusDate ?? ''));
  p.statusDate = status;

  // calendars (a derived calendar keeps its base)
  const cals = arr<any>(root.Calendars?.Calendar);
  const calId = new Map<string, string>();
  p.calendars = [];
  for (const c of cals) {
    const def: CalendarDef = { id: newId('c'), name: String(c.Name ?? 'Calendario'), base: null, week: Array.from({ length: 7 }, () => null), exceptions: [] };
    calId.set(String(c.UID), def.id);
    p.calendars.push(def);
  }
  cals.forEach((c, i) => {
    const def = p.calendars[i]!;
    const baseUid = String(c.BaseCalendarUID ?? '-1');
    def.base = baseUid !== '-1' && calId.has(baseUid) && baseUid !== String(c.UID) ? calId.get(baseUid)! : null;
    const periodsOf = (w: any): WorkPeriod[] =>
      normalizePeriods(
        arr<any>(w?.WorkingTimes?.WorkingTime).map((x) => {
          const from = minuteOfClock(String(x.FromTime ?? '0:00'));
          let to = minuteOfClock(String(x.ToTime ?? '0:00'));
          if (to === 0 && from > 0) to = 1440;
          return { from, to };
        }),
      );
    for (const w of arr<any>(c.WeekDays?.WeekDay)) {
      const t = Number(w.DayType);
      if (t >= 1 && t <= 7) def.week[t - 1] = String(w.DayWorking) === '1' ? periodsOf(w) : [];
    }
    for (const e of arr<any>(c.Exceptions?.Exception)) {
      const a = timeOfIso(String(e.TimePeriod?.FromDate ?? ''));
      const b = timeOfIso(String(e.TimePeriod?.ToDate ?? ''));
      if (a === null || b === null || b < a || dayOfTime(b) - dayOfTime(a) > 3660) continue;
      def.exceptions.push({ from: dayOfTime(a), to: dayOfTime(b), periods: String(e.DayWorking) === '1' ? periodsOf(e) : [], name: e.Name ? String(e.Name) : undefined });
    }
  });
  // a base calendar that defines no week at all is just the standard one
  if (!p.calendars.length) p.calendars = [standardCalendar()];
  const projCal = calId.get(String(root.CalendarUID)) ?? p.calendars[0]!.id;
  p.calendar = projCal;
  // days a calendar without base leaves undefined work as in the standard calendar
  for (const c of p.calendars) if (c.base === null) c.week = c.week.map((w, k) => w ?? standardCalendar().week[k]!);

  // custom (extended) fields: type from the field name (Text1, Number2, Flag3, Cost1, Date4, Duration2)
  const custom = new Map<string, CustomFieldDef>();
  for (const e of arr<any>(root.ExtendedAttributes?.ExtendedAttribute)) {
    const name = String(e.FieldName ?? '');
    const kind = CUSTOM_PREFIX[name.replace(/\d+$/, '').toLowerCase()];
    if (!kind) continue;
    const def: CustomFieldDef = { id: newId('f'), name: String(e.Alias ?? name) || name, target: 'task', type: kind };
    custom.set(String(e.FieldID), def);
  }
  const customUsed = new Set<string>();

  const uidToId = new Map<string, string>();
  const rawTasks = rawTasksAll.filter((t) => String(t.UID) !== '0' && String(t.IsNull) !== '1');
  const tasks = rawTasks.map((r) => {
    const t = newTask(String(r.Name ?? ''), Math.max(1, Number(r.OutlineLevel) || 1));
    uidToId.set(String(r.UID), t.id);
    const fmt = Number(r.DurationFormat);
    t.elapsed = isElapsedFormat(fmt);
    t.duration = String(r.Summary) === '1' ? 0 : r.Duration ? parseIsoDuration(String(r.Duration)) : 0;
    if (String(r.Milestone) === '1') t.duration = 0;
    if (String(r.Estimated) === '1' && String(r.Summary) !== '1') t.estimated = true;
    t.type = TYPE_IN[Number(r.Type)] ?? 'units';
    t.effortDriven = String(r.EffortDriven) === '1';
    if (r.Work && String(r.Summary) !== '1' && (t.type === 'work' || t.effortDriven)) t.work = parseIsoDuration(String(r.Work));
    t.percent = Math.min(100, Math.max(0, Number(r.PercentComplete) || 0));
    if (r.Priority !== undefined && Number(r.Priority) !== 500 && Number.isFinite(Number(r.Priority))) t.priority = Math.min(1000, Math.max(0, Math.round(Number(r.Priority))));
    if (Number(r.LevelingDelay) > 0) t.levelDelay = Math.round(Number(r.LevelingDelay) / 10);
    t.fixedCost = cash(r.FixedCost);
    if (String(r.Active) === '0') t.inactive = true;
    t.fixedCostAccrual = ACCRUAL_IN[Number(r.FixedCostAccrual)] ?? 'prorated';
    t.notes = r.Notes ? String(r.Notes) : '';
    const ct = Number(r.ConstraintType) || 0;
    const cd = timeOfIso(String(r.ConstraintDate ?? ''));
    const mapped = CONSTRAINT_IN[ct];
    if (mapped === 'alap') t.constraint = { type: 'alap', date: null };
    else if (mapped && mapped !== 'asap' && cd !== null) t.constraint = { type: mapped, date: cd };
    t.deadline = timeOfIso(String(r.Deadline ?? ''));
    t.actualStart = timeOfIso(String(r.ActualStart ?? ''));
    t.actualFinish = timeOfIso(String(r.ActualFinish ?? ''));
    if (r.CalendarUID !== undefined && String(r.CalendarUID) !== '-1' && calId.has(String(r.CalendarUID)) && calId.get(String(r.CalendarUID)) !== projCal) t.calendar = calId.get(String(r.CalendarUID))!;
    if (String(r.Manual) === '1') {
      t.manual = true;
      t.manualStart = timeOfIso(String(r.ManualStart ?? r.Start ?? ''));
      t.manualFinish = timeOfIso(String(r.ManualFinish ?? r.Finish ?? ''));
      if (r.ManualDuration && String(r.Summary) !== '1') t.duration = parseIsoDuration(String(r.ManualDuration));
    }
    if (String(r.IsSubproject) === '1') t.subproject = { name: String(r.SubprojectName ?? 'Subproyecto'), path: null };
    for (const x of arr<any>(r.ExtendedAttribute)) {
      const def = custom.get(String(x.FieldID));
      if (def && def.name === SPLITS_ALIAS) {
        t.splits = String(x.Value ?? '').split(';').map((z) => z.split(':').map(Number)).filter((z) => z.length === 2 && z[0]! > 0 && z[1]! >= 0).map((z) => ({ after: Math.round(z[0]!), gap: Math.round(z[1]!) }));
        continue;
      }
      if (!def) continue;
      customUsed.add(String(x.FieldID));
      const v = String(x.Value ?? '');
      t.custom[def.id] = def.type === 'flag' ? v === '1' || v.toLowerCase() === 'true' : def.type === 'number' || def.type === 'cost' ? Number(v) || 0 : def.type === 'date' ? timeOfIso(v) : def.type === 'duration' ? parseIsoDuration(v) : v;
    }
    for (const b of arr<any>(r.Baseline)) {
      const n = Number(b.Number);
      const bs = timeOfIso(String(b.Start ?? ''));
      const bf = timeOfIso(String(b.Finish ?? ''));
      if (!(n >= 0 && n < BASELINES) || bs === null || bf === null) continue;
      const cur = (p.baselines[n] ??= { date: status ?? p.start, tasks: {} });
      cur.tasks[t.id] = { start: bs, finish: bf, duration: b.Duration ? parseIsoDuration(String(b.Duration)) : 0, work: b.Work ? parseIsoDuration(String(b.Work)) : 0, cost: cash(b.Cost) };
    }
    return t;
  });
  // Where a task is split: the days of its assignments show it (stretches with no work, or left out). Without them, the
  // stop and resume dates that Project writes tell one interruption. The full list may come in Nova Plan's own attribute
  const sets = new CalendarSet(p.calendars, projCal);
  const spreads = new Map<string, any[]>();
  for (const a of arr<any>(root.Assignments?.Assignment)) {
    // (a split task has a "hand-made" contour, 8; a named contour says nothing about pauses)
    if (a.TimephasedData && [0, 8].includes(Number(a.WorkContour) || 0)) spreads.set(String(a.TaskUID), [...(spreads.get(String(a.TaskUID)) ?? []), ...arr<any>(a.TimephasedData)]);
  }
  rawTasks.forEach((r, i) => {
    const t = tasks[i]!;
    if (t.splits.length || t.elapsed || String(r.Summary) === '1') return;
    const cal = sets.get(t.calendar ?? null);
    const slots = (spreads.get(String(r.UID)) ?? [])
      .filter((x) => String(x.Type) === '1' || String(x.Type) === '2')
      .map((x) => ({ from: timeOfIso(String(x.Start ?? '')), to: timeOfIso(String(x.Finish ?? '')), work: parseIsoDuration(String(x.Value ?? 'PT0H0M0S')) }))
      .filter((x): x is { from: Time; to: Time; work: number } => x.from !== null && x.to !== null && x.to > x.from)
      .sort((a, b) => a.from - b.from);
    let done = 0;
    let gap = 0;
    /** Up to where the slots seen so far reach. */
    let until: Time | null = null;
    const splits: { after: number; gap: number }[] = [];
    for (const x of slots) {
      if (x.work <= 0) continue;
      if (until !== null && x.from < until) {
        until = Math.max(until, x.to);
        continue;
      }
      if (until !== null) gap = cal.workBetween(until, x.from);
      if (gap > 0 && done > 0 && done < t.duration) splits.push({ after: done, gap });
      done += cal.workBetween(x.from, x.to);
      until = x.to;
    }
    // only a spread that covers the whole task says where it stops
    if (splits.length && Math.abs(done - t.duration) <= 1) {
      t.splits = splits;
      return;
    }
    if (!(String(r.ResumeValid) === '1' && r.Stop && r.Resume)) return;
    const a = timeOfIso(String(r.Start ?? ''));
    const stop = timeOfIso(String(r.Stop));
    const back = timeOfIso(String(r.Resume));
    if (a === null || stop === null || back === null || stop <= a || back < stop) return;
    const after = cal.workBetween(a, stop);
    if (after > 0 && after < t.duration) t.splits = [{ after, gap: cal.workBetween(stop, back) }];
  });
  if (tasks[0]) tasks[0].outline = 1;
  for (let i = 1; i < tasks.length; i++) tasks[i]!.outline = Math.min(tasks[i]!.outline, tasks[i - 1]!.outline + 1);
  rawTasks.forEach((r, i) => {
    for (const l of arr<any>(r.PredecessorLink)) {
      const from = uidToId.get(String(l.PredecessorUID));
      if (!from) continue;
      const type = LINK_IN[Number(l.Type)] ?? 'FS';
      const fmt = Number(l.LagFormat);
      // LinkLag is in tenths of a minute, except for a percentage, which is written as it is (formats 19 and 20, and
      // their estimated variants); otherwise the format only says how Project shows it
      const inPercent = [19, 20, 51, 52].includes(fmt);
      let lag = Math.round(Number(l.LinkLag || 0) / (inPercent ? 1 : 10));
      tasks[i]!.links.push({ task: from, type, lag, ...(inPercent ? { percent: true } : {}), ...(isElapsedFormat(fmt) ? { elapsed: true } : {}) });
    }
  });
  p.tasks = tasks;
  p.customFields = [...custom.entries()].filter(([k]) => customUsed.has(k) && custom.get(k)!.name !== SPLITS_ALIAS).map(([, d]) => d);

  const ruid = new Map<string, string>();
  for (const r of arr<any>(root.Resources?.Resource)) {
    if (String(r.UID) === '0' || String(r.IsNull) === '1' || !r.Name) continue;
    const res = newResource(String(r.Name));
    res.type = String(r.IsCostResource) === '1' || Number(r.Type) === 2 ? 'cost' : Number(r.Type) === 0 ? 'material' : 'work';
    res.maxUnits = r.MaxUnits !== undefined ? Number(r.MaxUnits) || 1 : 1;
    res.rate = res.type === 'cost' ? 0 : Number(r.StandardRate) || 0;
    // rates per day or week would need converting; Project writes per hour by default
    const perHour = (value: unknown, format: unknown): number => {
      const rf = Number(format);
      const v = Number(value) || 0;
      if (res.type !== 'work' || !rf || rf === 2) return v;
      if (rf > 4) {
        const text = `La tasa de "${res.name}" está en una unidad (mes o año) que no se admite: se ha dejado como tasa por hora.`;
        if (!warnings.includes(text)) warnings.push(text);
        return v;
      }
      return v * (rf === 1 ? 60 : rf === 3 ? 1 / (minPerDay / 60) : 1 / (p.minutesPerWeek / 60));
    };
    if (res.type === 'work') res.rate = perHour(r.StandardRate, r.StandardRateFormat);
    res.costPerUse = cash(r.CostPerUse);
    const overtimeRate = perHour(r.OvertimeRate, r.OvertimeRateFormat);
    if (overtimeRate > 0) res.overtimeRate = overtimeRate;
    const dayIn = (v: unknown): number | null => {
      const time = timeOfIso(String(v ?? ''));
      return time === null || time <= timeOfIso(FIRST)! || time >= timeOfIso('2049-01-01T00:00:00')! ? null : dayOfTime(time);
    };
    // the cost rate tables: the first row of table A holds the rates of the resource
    const rows = arr<any>(r.Rates?.Rate)
      .map((x) => ({ table: Number(x.RateTable) || 0, from: dayIn(x.RatesFrom), rate: perHour(x.StandardRate, x.StandardRateFormat), overtimeRate: perHour(x.OvertimeRate, x.OvertimeRateFormat), costPerUse: cash(x.CostPerUse) }))
      .filter((x) => x.table >= 0 && x.table < 5);
    const first = rows.find((x) => x.table === 0 && x.from === null);
    if (first && res.type !== 'cost') {
      res.rate = first.rate;
      res.costPerUse = first.costPerUse;
      if (first.overtimeRate > 0) res.overtimeRate = first.overtimeRate;
      else delete res.overtimeRate;
    }
    const rates = rows.filter((x) => x !== first && !(x.from === null && !x.rate && !x.overtimeRate && !x.costPerUse));
    if (rates.length && res.type !== 'cost') res.rates = rates;
    const periods = arr<any>(r.AvailabilityPeriods?.AvailabilityPeriod).map((x) => ({ from: dayIn(x.AvailableFrom), to: dayIn(x.AvailableTo), units: Math.max(0, Number(x.AvailableUnits) || 0) }));
    // one period without limits at the maximum units says nothing
    if (periods.length > 1 || periods.some((x) => x.from !== null || x.to !== null)) res.availability = periods;
    res.group = r.Group ? String(r.Group) : '';
    res.email = r.EmailAddress ? String(r.EmailAddress) : '';
    if (r.CalendarUID !== undefined && calId.has(String(r.CalendarUID)) && calId.get(String(r.CalendarUID)) !== projCal) res.calendar = calId.get(String(r.CalendarUID))!;
    ruid.set(String(r.UID), res.id);
    p.resources.push(res);
  }
  for (const a of arr<any>(root.Assignments?.Assignment)) {
    const tid = uidToId.get(String(a.TaskUID));
    const rid = ruid.get(String(a.ResourceUID));
    const task = tasks.find((t) => t.id === tid);
    if (!task || !rid) continue;
    const type = p.resources.find((x) => x.id === rid)!.type;
    // the amount of a cost resource is the cost of its assignment
    const asg = newAssignment(rid, type === 'cost' ? cash(a.Cost) : a.Units !== undefined ? Number(a.Units) || 1 : 1);
    if (a.ActualWork && parseIsoDuration(String(a.ActualWork)) > 0) asg.actualWork = parseIsoDuration(String(a.ActualWork));
    if (type === 'work') {
      const overtime = a.OvertimeWork ? parseIsoDuration(String(a.OvertimeWork)) : 0;
      if (overtime > 0) asg.overtime = overtime;
      const contour = CONTOUR_IN[Number(a.WorkContour) || 0];
      if (contour) asg.contour = contour;
      if (Number(a.WorkContour) === 8 && !task.splits.length) warnings.push(`"${task.name}": el contorno de trabajo hecho a mano no se admite: el trabajo se reparte de forma uniforme.`);
      // a resource that works less of the task than its units would in all of it takes only a part of it
      const work = a.Work ? parseIsoDuration(String(a.Work)) : 0;
      const summaryTask = rawTasks[tasks.indexOf(task)]?.Summary;
      if (work > 0 && asg.units > 0 && task.duration > 0 && String(summaryTask) !== '1' && Number(a.WorkContour) !== 8) {
        const share = Math.max(0, work - overtime) / (asg.units * contourAverage(contour) * task.duration);
        if (share > 0 && share < 0.995) asg.span = share;
      }
      // fixed duration with overtime keeps the total work as it is
      if (overtime > 0 && task.type === 'duration') {
        const raw = rawTasks[tasks.indexOf(task)];
        if (raw?.Work) task.work = parseIsoDuration(String(raw.Work));
      }
    }
    if (Number(a.CostRateTable) >= 1 && Number(a.CostRateTable) <= 4) asg.rateTable = Number(a.CostRateTable);
    task.assignments.push(asg);
  }
  if (tasks.length === 0) warnings.push('El proyecto no contiene tareas.');
  void STANDARD_CALENDAR_ID;
  return { project: p, warnings };
}
