import { describe, expect, it } from 'vitest';
import { bandOf, buildReportLayout, paginate, renderReportLayout, validateReportLayout, type Row } from './index';

const data: Row[] = [
  { fecha: '2025-01-05', zona: 'N', total: 10 },
  { fecha: '2025-02-10', zona: 'S', total: 20 },
  { fecha: '2025-02-20', zona: 'N', total: 5 },
] as Row[];

describe('report wizard', () => {
  it('builds a tabular report grouped by month with totals in the group footer and at the end', () => {
    const l = buildReportLayout({ title: 'Ventas', fields: ['fecha', 'zona', 'total'], groups: [{ field: 'fecha', period: 'month' }], totals: ['total'], summary: 'sum', numeric: ['total'] });
    expect(l.groups).toEqual([{ field: 'fecha', period: 'month' }]);
    expect(bandOf(l, 'groupFooter', 0)!.height).toBeGreaterThan(0);
    expect(bandOf(l, 'reportFooter')!.height).toBeGreaterThan(0);
    expect(validateReportLayout(l, ['fecha', 'zona', 'total'])).toEqual([]);
    const html = renderReportLayout(l, { columns: ['fecha', 'zona', 'total'], rows: data }, { now: new Date(2025, 5, 1) });
    expect(html).toContain('enero 2025');
    expect(html).toContain('febrero 2025');
    expect(html).toContain('>35</div>'); // the total of the report
    expect(html).toContain('>25</div>'); // february
  });
  it('averages, with the interval and sort', () => {
    const l = buildReportLayout({ title: 'T', fields: ['fecha', 'total'], groups: [{ field: 'fecha', period: 'month', interval: 3 }], sort: [{ field: 'total', desc: true }], totals: ['total'], summary: 'avg' });
    expect(l.groups[0]!.interval).toBe(3);
    expect(l.sort).toEqual([{ field: 'total', desc: true }]);
    const html = renderReportLayout(l, { columns: ['fecha', 'total'], rows: data });
    expect(html).toContain('11,67');
  });
  it('the columnar style puts each field on its own line in the detail', () => {
    const l = buildReportLayout({ title: 'T', fields: ['fecha', 'zona', 'total'], style: 'columnar' });
    const det = bandOf(l, 'detail')!;
    expect(det.height).toBeGreaterThan(66);
    expect(l.controls.filter((c) => c.band === det.id && c.type === 'field')).toHaveLength(3);
    expect(paginate(l, { columns: [], rows: data })[0]!.rows).toHaveLength(3);
  });
  it('ignores totals and groups that are not among the fields', () => {
    const l = buildReportLayout({ title: 'T', fields: ['zona', 'total'], totals: ['nada'], groups: [{ field: 'zona' }, { field: 'zona' }] });
    expect(l.groups).toHaveLength(1);
    expect(bandOf(l, 'reportFooter')!.height).toBe(0);
  });
});
