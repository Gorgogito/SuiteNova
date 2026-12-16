import { describe, expect, it } from 'vitest';
import { addGroup, bandOf, defaultReportLayout, paginate, periodKey, periodLabel, renderReportLayout, sortRows, type ReportLayout, type Row } from './index';

const rows = (dates: string[]): Row[] => dates.map((fecha, i) => ({ fecha, total: i + 1 }) as Row);

describe('groups of dates by period', () => {
  it('builds sortable keys for each period', () => {
    expect(periodKey('2025-03-15', 'year')).toBe('2025');
    expect(periodKey('2025-03-15', 'quarter')).toBe('2025-Q1');
    expect(periodKey('2025-11-02', 'quarter')).toBe('2025-Q4');
    expect(periodKey('2025-03-15 14:35', 'month')).toBe('2025-03');
    expect(periodKey('2025-03-15', 'day')).toBe('2025-03-15');
    expect(periodKey('2025-03-15 14:35:10', 'hour')).toBe('2025-03-15 14');
    expect(periodKey('2025-03-15 14:35', 'minute', 15)).toBe('2025-03-15 14:30');
  });
  it('joins several periods with the interval', () => {
    expect(periodKey('2025-05-10', 'month', 3)).toBe('2025-04'); // 1-3, 4-6, 7-9, 10-12
    expect(periodKey('2025-03-10', 'month', 3)).toBe('2025-01');
    expect(periodKey('2027-01-01', 'year', 5)).toBe('2025');
    expect(periodKey('2025-03-15', 'day', 7)).toBe(periodKey('2025-03-18', 'day', 7) === periodKey('2025-03-15', 'day', 7) ? periodKey('2025-03-15', 'day', 7) : '?');
  });
  it('weeks start on Sunday and week 1 holds 1 January', () => {
    expect(periodKey('2025-01-01', 'week')).toBe('2025-W01'); // Wednesday
    expect(periodKey('2025-01-04', 'week')).toBe('2025-W01'); // Saturday
    expect(periodKey('2025-01-05', 'week')).toBe('2025-W02'); // Sunday
    // the week numbers Access itself gives (Format(date, "ww"), measured on Access 16)
    expect(periodKey('2025-03-02', 'week')).toBe('2025-W10');
    expect(periodKey('2025-12-27', 'week')).toBe('2025-W52');
    expect(periodKey('2025-12-28', 'week')).toBe('2025-W53');
    expect(periodKey('2026-01-01', 'week')).toBe('2026-W01');
  });
  it('keeps what is not a date as its own group', () => {
    expect(periodKey('sin fecha', 'month')).toBe('sin fecha');
    expect(periodKey(null, 'month')).toBe('');
  });
  it('labels the groups for reading', () => {
    expect(periodLabel('2025-03', 'month')).toBe('marzo 2025');
    expect(periodLabel('2025-Q2', 'quarter')).toBe('T2 2025');
    expect(periodLabel('2025-W10', 'week')).toBe('Semana 10 de 2025');
    expect(periodLabel('2025-03-05', 'day')).toBe('05/03/2025');
    expect(periodLabel('2025-04', 'month', 3)).toBe('abril 2025 – junio');
  });
});

describe('a report grouped by period', () => {
  const make = (period: ReportLayout['groups'][number]['period'], interval?: number) => {
    let l = defaultReportLayout(['fecha', 'total']);
    l = addGroup(l, 'fecha');
    return { ...l, groups: [{ field: 'fecha', period, interval }] };
  };
  const data = rows(['2025-03-20', '2025-01-05', '2025-03-02', '2025-02-11', '2025-01-30']);

  it('sorts and groups the records by month', () => {
    const l = make('month');
    expect(sortRows(l, data).map((r) => r.fecha)).toEqual(['2025-01-05', '2025-01-30', '2025-02-11', '2025-03-20', '2025-03-02']);
    const heads = paginate(l, { columns: ['fecha', 'total'], rows: data }).flatMap((p) => p.blocks).filter((b) => b.band.kind === 'groupHeader');
    expect(heads).toHaveLength(3);
  });
  it('groups by quarter with one header', () => {
    const l = make('quarter');
    const heads = paginate(l, { columns: ['fecha', 'total'], rows: data }).flatMap((p) => p.blocks).filter((b) => b.band.kind === 'groupHeader');
    expect(heads).toHaveLength(1);
  });
  it('shows the period in the group header instead of the date of its first record', () => {
    const html = renderReportLayout(make('month'), { columns: ['fecha', 'total'], rows: data });
    expect(html).toContain('enero 2025');
    expect(html).toContain('marzo 2025');
  });
});

describe('forced page breaks and report view', () => {
  const base = (): ReportLayout => {
    const l = addGroup(defaultReportLayout(['zona', 'total']), 'zona');
    return l;
  };
  const data: Row[] = [{ zona: 'A', total: 1 }, { zona: 'A', total: 2 }, { zona: 'B', total: 3 }, { zona: 'C', total: 4 }] as Row[];
  it('starts a new page before each group header', () => {
    const l = base();
    const gh = bandOf(l, 'groupHeader', 0)!;
    const withBreak = { ...l, bands: l.bands.map((b) => (b.id === gh.id ? { ...b, forceNewPage: 'before' as const } : b)) };
    expect(paginate(l, { columns: ['zona', 'total'], rows: data })).toHaveLength(1);
    const pages = paginate(withBreak, { columns: ['zona', 'total'], rows: data });
    expect(pages).toHaveLength(4); // the report header alone, then one page for each group
    expect(pages[1]!.rows).toHaveLength(2);
  });
  it('starts a new page after the footer of a group', () => {
    const l = base();
    const gf = bandOf(l, 'groupFooter', 0)!;
    const withBreak = { ...l, bands: l.bands.map((b) => (b.id === gf.id ? { ...b, height: 20, forceNewPage: 'after' as const } : b)) };
    expect(paginate(withBreak, { columns: ['zona', 'total'], rows: data })).toHaveLength(3);
  });
  it('the report view puts everything on one page and ignores the forced breaks', () => {
    const l = base();
    const gh = bandOf(l, 'groupHeader', 0)!;
    const withBreak = { ...l, bands: l.bands.map((b) => (b.id === gh.id ? { ...b, forceNewPage: 'both' as const } : b)) };
    const many: Row[] = Array.from({ length: 200 }, (_, i) => ({ zona: i < 100 ? 'A' : 'B', total: i }) as Row);
    expect(paginate(withBreak, { columns: ['zona', 'total'], rows: many }).length).toBeGreaterThan(3);
    expect(paginate(withBreak, { columns: ['zona', 'total'], rows: many }, { continuous: true })).toHaveLength(1);
    const html = renderReportLayout(withBreak, { columns: ['zona', 'total'], rows: many }, { continuous: true });
    expect((html.match(/<section class="pg"/g) ?? []).length).toBe(1);
  });
});
