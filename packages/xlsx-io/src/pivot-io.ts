import { newPivot, parseA1, type PivotAgg, type PivotDef, type PivotShowAs, type PivotValueField, BUILTIN_FORMATS } from '@suitenova/calc-engine';
import { asArray, attr, type XNode } from './xml';

const AGG: Record<string, PivotAgg> = { sum: 'sum', count: 'count', average: 'average', max: 'max', min: 'min', product: 'product', countNums: 'countNums', stdDev: 'stdev', stdDevp: 'stdevp', var: 'var', varp: 'varp' };
const SHOW: Record<string, PivotShowAs> = {
  percentOfTotal: 'percentOfGrand',
  percentOfCol: 'percentOfCol',
  percentOfRow: 'percentOfRow',
  percentOfParentRow: 'percentOfParentRow',
  percentOfParentCol: 'percentOfParentCol',
  runTotal: 'runningTotal',
  percentOfRunningTotal: 'percentRunning',
  rankAscending: 'rankAsc',
  rankDescending: 'rankDesc',
  index: 'index',
  difference: 'diff',
  percent: 'percentOf',
  percentDiff: 'percentDiff',
};

function parseRef(ref: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const [a, b] = ref.split(':');
  const p1 = parseA1(a ?? '');
  const p2 = parseA1(b ?? a ?? '');
  return p1 && p2 ? { r1: Math.min(p1.row, p2.row), c1: Math.min(p1.col, p2.col), r2: Math.max(p1.row, p2.row), c2: Math.max(p1.col, p2.col) } : null;
}

/** The fields of a pivot cache with the labels of their shared items (null where the file mixes types and the order is unknown). */
export interface CacheInfo {
  fields: { name: string; items: string[] | null }[];
  source: PivotDef['source'] | null;
}

export function parseCache(def: XNode): CacheInfo {
  const ws = def?.cacheSource?.worksheetSource;
  let source: PivotDef['source'] | null = null;
  if (ws) {
    const name = attr(ws, 'name');
    const ref = attr(ws, 'ref');
    const sheet = attr(ws, 'sheet');
    if (name) source = { table: name };
    else if (ref && sheet) source = { sheet, ref };
  }
  const fields = asArray(def?.cacheFields?.cacheField).map((cf: XNode) => {
    const si = cf?.sharedItems;
    const tags = si && typeof si === 'object' ? Object.keys(si).filter((k) => !k.startsWith('@_')) : [];
    let items: string[] | null = [];
    if (tags.length > 1) items = null;
    else if (tags.length === 1) items = asArray(si[tags[0]!]).map((n: XNode) => String(attr(n, 'v') ?? ''));
    return { name: attr(cf, 'name') ?? '', items };
  });
  return { fields, source };
}

/** A pivot table of Excel as a definition SuiteNova can keep alive; null when it cannot be understood. */
export function parsePivotTable(doc: XNode, cache: CacheInfo): PivotDef | null {
  const pt = doc?.pivotTableDefinition;
  const loc = pt?.location;
  if (!pt || !loc || !cache.source) return null;
  const rect = parseRef(attr(loc, 'ref') ?? '');
  if (!rect) return null;
  const nameOf = (i: number): string | undefined => cache.fields[i]?.name;
  const def = newPivot(`pv-xl-${attr(pt, 'name') ?? ''}`, attr(pt, 'name') ?? 'TablaDinámica', cache.source, rect.r1, rect.c1);
  def.size = { rows: rect.r2 - rect.r1 + 1, cols: rect.c2 - rect.c1 + 1 };
  const axis = (list: XNode): string[] =>
    asArray(list?.field)
      .map((f: XNode) => Number(attr(f, 'x')))
      .filter((i) => i >= 0)
      .flatMap((i) => nameOf(i) ?? []);
  def.rows = axis(pt.rowFields);
  def.cols = axis(pt.colFields);
  def.filters = asArray(pt.pageFields?.pageField).flatMap((p: XNode) => nameOf(Number(attr(p, 'fld'))) ?? []);

  const pfields = asArray(pt.pivotFields?.pivotField);
  pfields.forEach((pf: XNode, i: number) => {
    const name = nameOf(i);
    if (!name) return;
    const items = asArray(pf?.items?.item).filter((it: XNode) => attr(it, 't') === undefined || attr(it, 't') === 'data');
    const labels = cache.fields[i]?.items;
    if (labels && items.some((it: XNode) => attr(it, 'h') === '1')) {
      const keep = items.filter((it: XNode) => attr(it, 'h') !== '1').flatMap((it: XNode) => labels[Number(attr(it, 'x'))] ?? []);
      def.selection[name] = keep;
    }
    const st = attr(pf, 'sortType');
    if (st === 'ascending') def.sort[name] = 'asc';
    else if (st === 'descending') def.sort[name] = 'desc';
  });
  // the item picked in a page filter
  for (const p of asArray(pt.pageFields?.pageField)) {
    const i = Number(attr(p, 'fld'));
    const item = attr(p, 'item');
    const name = nameOf(i);
    const labels = cache.fields[i]?.items;
    if (name && item !== undefined && labels) {
      const pf = pfields[i];
      const items = asArray(pf?.items?.item);
      const x = Number(attr(items[Number(item)], 'x'));
      if (labels[x] !== undefined) def.selection[name] = [labels[x]!];
    }
  }

  for (const d of asArray(pt.dataFields?.dataField)) {
    const field = nameOf(Number(attr(d, 'fld')));
    if (!field) continue;
    const v: PivotValueField = { field, agg: AGG[attr(d, 'subtotal') ?? 'sum'] ?? 'sum' };
    const cap = attr(d, 'name');
    if (cap) v.name = cap;
    const nf = attr(d, 'numFmtId');
    if (nf && BUILTIN_FORMATS[Number(nf)]) v.numFmt = BUILTIN_FORMATS[Number(nf)];
    const show = SHOW[attr(d, 'showDataAs') ?? ''];
    if (show) {
      v.showAs = show;
      const bf = nameOf(Number(attr(d, 'baseField')));
      if (bf && ['runningTotal', 'percentRunning', 'rankAsc', 'rankDesc', 'diff', 'percentOf', 'percentDiff'].includes(show)) {
        v.baseField = bf;
        const bi = Number(attr(d, 'baseItem'));
        const labels = cache.fields[Number(attr(d, 'baseField'))]?.items;
        // 1048828 and 1048829 are Excel's "(previous)" and "(next)"
        if (bi === 1048828) v.baseItem = '(previous)';
        else if (bi === 1048829) v.baseItem = '(next)';
        else if (labels?.[bi] !== undefined) v.baseItem = labels[bi];
      }
    }
    def.values.push(v);
  }

  const rf = pfields[Number(attr(asArray(pt.rowFields?.field)[0], 'x'))];
  if (rf) def.layout = attr(rf, 'compact') !== '0' ? 'compact' : attr(rf, 'outline') === '0' ? 'tabular' : 'outline';
  else if (attr(pt, 'compact') === '0') def.layout = attr(pt, 'outline') === '1' ? 'outline' : 'tabular';
  // a grand total of columns is the row at the bottom
  if (attr(pt, 'colGrandTotals') === '0') def.grandRows = false;
  if (attr(pt, 'rowGrandTotals') === '0') def.grandCols = false;
  if (pfields.length && pfields.every((pf: XNode) => attr(pf, 'defaultSubtotal') === '0')) def.subtotals = false;
  if (attr(pt, 'fillDownLabels') === '1') def.repeatLabels = true;
  const style = pt.pivotTableStyleInfo;
  if (style) {
    def.style = attr(style, 'name') ?? def.style;
    def.rowHeaders = attr(style, 'showRowHeaders') !== '0';
    def.colHeaders = attr(style, 'showColHeaders') !== '0';
    def.rowStripes = attr(style, 'showRowStripes') === '1';
    def.colStripes = attr(style, 'showColStripes') === '1';
  }
  return def.values.length || def.rows.length || def.cols.length ? def : null;
}
