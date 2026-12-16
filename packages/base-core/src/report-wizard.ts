import { GROUP_PERIODS, type GroupPeriod } from './report-period';
import { addGroup, contentWidth, defaultReportLayout, type Band, type ReportControl, type ReportLayout } from './report-layout';

export type ReportWizardStyle = 'tabular' | 'columnar';
export type SummaryFn = 'sum' | 'avg' | 'min' | 'max' | 'count';
export const SUMMARY_FNS: SummaryFn[] = ['sum', 'avg', 'min', 'max', 'count'];
export const SUMMARY_NAMES: Record<SummaryFn, string> = { sum: 'Suma', avg: 'Promedio', min: 'Mínimo', max: 'Máximo', count: 'Recuento' };

export interface ReportWizardOptions {
  title: string;
  /** The fields shown, in order. */
  fields: string[];
  /** Grouping levels, outermost first. A date field can be grouped by period. */
  groups?: { field: string; period?: GroupPeriod; interval?: number }[];
  /** Order of the records inside the innermost group. */
  sort?: { field: string; desc?: boolean }[];
  /** Fields to total (numeric ones) and how. Shown in each group footer and at the end of the report. */
  totals?: string[];
  summary?: SummaryFn;
  style?: ReportWizardStyle;
  landscape?: boolean;
  /** Which of the fields are numbers, and which of those have decimals. */
  numeric?: string[];
  decimal?: string[];
}

const SUMMARY_FN_EXPR: Record<SummaryFn, string> = { sum: 'Sum', avg: 'Avg', min: 'Min', max: 'Max', count: 'Count' };

/** The report that Access's report wizard would make: grouping (also by period), sort, totals and a tabular or columnar layout. It is an ordinary layout that can be edited. */
export function buildReportLayout(o: ReportWizardOptions): ReportLayout {
  const fields = o.fields.length ? o.fields : [];
  const totals = (o.totals ?? []).filter((f) => fields.includes(f));
  const fn = o.summary ?? 'sum';
  let l = defaultReportLayout(fields, { title: o.title, landscape: o.landscape, numeric: o.numeric, decimal: o.decimal });
  for (const g of o.groups ?? []) {
    if (!g.field || l.groups.some((x) => x.field === g.field)) continue;
    l = addGroup(l, g.field);
    const level = l.groups.length - 1;
    l = {
      ...l,
      groups: l.groups.map((x, i) => (i === level ? { ...x, ...(g.period && GROUP_PERIODS.includes(g.period) ? { period: g.period, ...(g.interval && g.interval > 1 ? { interval: Math.floor(g.interval) } : {}) } : {}) } : x)),
    };
  }
  if (o.sort?.length) l = { ...l, sort: o.sort.filter((s) => fields.includes(s.field)).map((s) => ({ field: s.field, ...(s.desc ? { desc: true } : {}) })) };
  const W = contentWidth(l);
  const colW = Math.max(60, Math.floor(W / Math.max(1, fields.length)));
  const numeric = new Set([...(o.numeric ?? []), ...(o.decimal ?? [])]);

  if (o.style === 'columnar') {
    // each record as a block: the name of the field on the left and its value on the right
    const det = l.bands.find((b) => b.kind === 'detail')!;
    const ph = l.bands.find((b) => b.kind === 'pageHeader')!;
    const rows = fields.length;
    const labelW = Math.min(160, Math.floor(W / 3));
    l = {
      ...l,
      bands: l.bands.map((b) => (b.id === det.id ? { ...b, height: rows * 22 + 12 } : b.id === ph.id ? { ...b, height: 0 } : b)),
      controls: [
        ...l.controls.filter((c) => c.band !== det.id && c.band !== ph.id),
        ...fields.flatMap((f, i): ReportControl[] => [
          { id: `wl${i}`, name: `Etiqueta${i + 1}`, band: det.id, x: 0, y: 4 + i * 22, w: labelW - 8, h: 20, type: 'label', text: f, bold: true },
          { id: `wf${i}`, name: `Campo${i + 1}`, band: det.id, x: labelW, y: 4 + i * 22, w: Math.min(W - labelW, 360), h: 20, type: 'field', field: f, align: numeric.has(f) ? 'right' : 'left', ...(o.decimal?.includes(f) ? { format: 'dec2' as const } : {}) },
        ]),
        { id: 'wsep', name: 'Separador', band: det.id, x: 0, y: rows * 22 + 8, w: W, h: 0, type: 'line' },
      ],
    };
  }

  if (totals.length) {
    const label = SUMMARY_NAMES[fn];
    const place = (band: Band, tag: string, y: number): ReportControl[] => [
      { id: `${tag}l`, name: `${tag}Etiqueta`, band: band.id, x: 0, y, w: colW - 8, h: 20, type: 'label', text: label, bold: true },
      ...totals.map((f, k): ReportControl => {
        const i = fields.indexOf(f);
        return { id: `${tag}${k}`, name: `${tag}${k + 1}`, band: band.id, x: o.style === 'columnar' ? colW * (k + 1) : i * colW, y, w: colW - 8, h: 20, type: 'calc', expr: `=${SUMMARY_FN_EXPR[fn]}([${f}])`, bold: true, align: 'right', format: fn === 'count' ? 'int' : o.decimal?.includes(f) || fn === 'avg' ? 'dec2' : '' };
      }),
    ];
    const extra: ReportControl[] = [];
    const bands = l.bands.map((b) => {
      if (b.kind === 'groupFooter') {
        extra.push(...place(b, `Pie${b.level ?? 0}`, 3));
        return { ...b, height: 26 };
      }
      if (b.kind === 'reportFooter') {
        extra.push(...place(b, 'Total', 6));
        return { ...b, height: 32 };
      }
      return b;
    });
    l = { ...l, bands, controls: [...l.controls.filter((c) => !/^(Subtotal|Total)/.test(c.name)), ...extra] };
  }
  return l;
}
