import type { PivotDef, SavedView, SlicerDef, Workbook } from '@suitenova/calc-engine';

/**
 * What Excel has no place for goes in one extra part of the package (customXml): pivot table definitions with every option of
 * this suite, slicers, and macro modules. Excel ignores the part; this suite reads it back so nothing is lost on the way.
 */
export interface SuitePart {
  v: 1;
  pivots: { sheet: number; def: PivotDef }[];
  slicers: { sheet: number; def: SlicerDef }[];
  macros: { name: string; code: string }[];
  /** The text read from the pictures (OCR), by the key of the picture in the media store (which comes from its content). */
  ocr?: Record<string, unknown>;
  /** Custom views, with the parts Excel's own file has no room for (which rows are hidden). */
  views?: (Omit<SavedView, 'sheetId'> & { sheet: number })[];
  /** Charts that show a pivot table (by their place in the sheet's charts). */
  pivotCharts?: { sheet: number; index: number; pivotId: string }[];
}

export function buildSuitePart(wb: Workbook): string | undefined {
  const part: SuitePart = { v: 1, pivots: [], slicers: [], macros: wb.macros.map((m) => ({ name: m.name, code: m.code })) };
  wb.sheets.forEach((s, i) => {
    for (const def of s.pivots) part.pivots.push({ sheet: i, def });
    for (const def of s.slicers) part.slicers.push({ sheet: i, def });
  });
  const ocr: Record<string, unknown> = {};
  for (const [key, m] of wb.media) if (m.ocr) ocr[key] = m.ocr;
  if (Object.keys(ocr).length) part.ocr = ocr;
  const views = wb.customViews.flatMap((v) => {
    const sheet = wb.sheets.findIndex((s) => s.id === v.sheetId);
    return sheet < 0 ? [] : [{ ...v, sheet }];
  });
  if (views.length) part.views = views.map(({ sheetId: _s, ...rest }) => rest);
  const pivotCharts = wb.sheets.flatMap((s, i) => s.charts.flatMap((c, j) => (c.pivotId ? [{ sheet: i, index: j, pivotId: c.pivotId }] : [])));
  if (pivotCharts.length) part.pivotCharts = pivotCharts;
  if (!part.pivots.length && !part.slicers.length && !part.macros.length && !part.ocr && !part.views && !part.pivotCharts) return undefined;
  return JSON.stringify(part);
}

export function applySuitePart(wb: Workbook, json: string, warnings: string[]): void {
  let part: SuitePart;
  try {
    part = JSON.parse(json) as SuitePart;
  } catch {
    warnings.push('Los datos propios de SuiteNova del archivo están dañados y se ignoraron.');
    return;
  }
  if (part.v !== 1) return;
  for (const p of part.pivots ?? []) {
    const s = wb.sheets[p.sheet];
    if (s) {
      // the definition of the suite replaces the native one of the same pivot table
      s.pivots = s.pivots.filter((x) => x.name !== p.def.name);
      s.pivots.push(p.def);
    }
  }
  for (const p of part.slicers ?? []) {
    const s = wb.sheets[p.sheet];
    if (s) {
      // the definition of the suite replaces the native slicer of the same name
      s.slicers = s.slicers.filter((x) => x.name !== p.def.name);
      s.slicers.push(p.def);
    }
  }
  for (const pc of part.pivotCharts ?? []) {
    const c = wb.sheets[pc.sheet]?.charts[pc.index];
    if (c && typeof pc.pivotId === 'string') c.pivotId = pc.pivotId;
  }
  for (const v of part.views ?? []) {
    const s = wb.sheets[v.sheet];
    if (s && v.name) wb.customViews.push({ ...v, sheetId: s.id });
  }
  wb.macros = (part.macros ?? []).map((m) => ({ name: String(m.name), code: String(m.code) }));
  for (const [key, ocr] of Object.entries(part.ocr ?? {})) {
    const m = wb.media.get(key);
    if (m && ocr && typeof (ocr as { text?: unknown }).text === 'string') m.ocr = ocr;
  }
}
