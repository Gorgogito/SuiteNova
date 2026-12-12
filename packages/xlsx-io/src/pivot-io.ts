import { newPivot, parseA1, type PivotGroup, type PivotAgg, type PivotDef, type PivotShowAs, type PivotValueField, BUILTIN_FORMATS } from '@suitenova/calc-engine';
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
  fields: { name: string; items: string[] | null; /** A calculated field: its formula. */ formula?: string; /** A grouping made by Excel on a field (itself, for numbers, or the field it is based on, for dates). */ group?: { base: number; kind: PivotGroup['kind'] | null; start?: number; end?: number; step?: number } }[];
  source: PivotDef['source'] | null;
  /** Calculated items: the field, the shared item that is the new one and the formula as the file writes it (`Region[N]-Region[S]`). */
  calcItems: { field: number; item: number; formula: string }[];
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
  const calcItems = asArray(def?.calculatedItems?.calculatedItem).flatMap((ci: XNode) => {
    const ref = asArray(ci?.pivotArea?.references?.reference)[0];
    const x = asArray(ref?.x)[0];
    const formula = attr(ci, 'formula');
    return ref && x && formula ? [{ field: Number(attr(ref, 'field')), item: Number(attr(x, 'v')), formula }] : [];
  });
  const fields = asArray(def?.cacheFields?.cacheField).map((cf: XNode) => {
    const si = cf?.sharedItems;
    const tags = si && typeof si === 'object' ? Object.keys(si).filter((k) => !k.startsWith('@_')) : [];
    let items: string[] | null = [];
    if (tags.length > 1) items = null;
    else if (tags.length === 1) items = asArray(si[tags[0]!]).map((n: XNode) => String(attr(n, 'v') ?? ''));
    const fg = cf?.fieldGroup;
    const gi = fg?.groupItems;
    if (gi) items = asArray(gi.s).map((n: XNode) => String(attr(n, 'v') ?? ''));
    const out: CacheInfo['fields'][number] = { name: attr(cf, 'name') ?? '', items };
    const formula = attr(cf, 'formula');
    if (formula) out.formula = formula;
    if (fg && attr(fg, 'base') !== undefined && fg.rangePr) {
      const rp = fg.rangePr;
      const by = attr(rp, 'groupBy');
      const kind = by === 'years' ? 'year' : by === 'quarters' ? 'quarter' : by === 'months' ? 'month' : by === 'days' ? 'day' : by === undefined ? 'number' : null;
      out.group = { base: Number(attr(fg, 'base')), kind };
      if (kind === 'number') {
        if (attr(rp, 'autoStart') === '0') out.group.start = Number(attr(rp, 'startNum'));
        if (attr(rp, 'autoEnd') === '0') out.group.end = Number(attr(rp, 'endNum'));
        out.group.step = Number(attr(rp, 'groupInterval') ?? 1);
      }
    }
    return out;
  });
  return { fields, source, calcItems };
}

/** A pivot table of Excel as a definition SuiteNova can keep alive; null when it cannot be understood. */
export function parsePivotTable(doc: XNode, cache: CacheInfo): PivotDef | null {
  const pt = doc?.pivotTableDefinition;
  const loc = pt?.location;
  if (!pt || !loc || !cache.source) return null;
  const rect = parseRef(attr(loc, 'ref') ?? '');
  if (!rect) return null;
  // a group of dates is a field of its own in the cache: in a definition it is the field it is based on
  const nameOf = (i: number): string | undefined => {
    const g = cache.fields[i]?.group;
    return g && g.kind && g.kind !== 'number' ? cache.fields[g.base]?.name : cache.fields[i]?.name;
  };
  const def = newPivot(`pv-xl-${attr(pt, 'name') ?? ''}`, attr(pt, 'name') ?? 'TablaDinámica', cache.source, rect.r1, rect.c1);
  def.size = { rows: rect.r2 - rect.r1 + 1, cols: rect.c2 - rect.c1 + 1 };
  const axis = (list: XNode): string[] =>
    asArray(list?.field)
      .map((f: XNode) => Number(attr(f, 'x')))
      .filter((i) => i >= 0)
      .flatMap((i) => nameOf(i) ?? [])
      // two groupings of the same field (years and months) are one field here
      .filter((n, k, all) => all.indexOf(n) === k);
  def.rows = axis(pt.rowFields);
  def.cols = axis(pt.colFields);
  def.filters = asArray(pt.pageFields?.pageField).flatMap((p: XNode) => nameOf(Number(attr(p, 'fld'))) ?? []);

  // calculated items: the formula goes back to item names between quotes
  for (const ci of cache.calcItems) {
    const f = cache.fields[ci.field];
    const name = f?.items?.[ci.item];
    if (!f || !name) continue;
    const formula = '=' + ci.formula.replace(/(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_]*)\[([^\]]*)\]/gu, (_m, n: string) => `'${n}'`);
    (def.calcItems ??= []).push({ field: f.name, name, formula });
  }
  // calculated fields and groupings of the cache
  cache.fields.forEach((cf, i) => {
    if (cf.formula) (def.calcFields ??= []).push({ name: cf.name, formula: '=' + cf.formula });
    const g = cf.group;
    if (!g?.kind) return;
    const base = cache.fields[g.base]?.name;
    // one grouping per field: the first one an axis uses
    const used = [...def.rows, ...def.cols, ...def.filters];
    const onAxis = (g.kind === 'number' ? used.includes(cf.name) : used.includes(base ?? '')) && [pt.rowFields, pt.colFields, pt.pageFields].some((l) => asArray(l?.field ?? l?.pageField).some((x: XNode) => Number(attr(x, 'x') ?? attr(x, 'fld')) === i));
    if (!base || !onAxis || def.groups[base]) return;
    def.groups[base] = g.kind === 'number' ? { kind: 'number', ...(g.start !== undefined ? { start: g.start } : {}), ...(g.end !== undefined ? { end: g.end } : {}), step: g.step ?? 1 } : { kind: g.kind };
  });

  const pfields = asArray(pt.pivotFields?.pivotField);
  pfields.forEach((pf: XNode, i: number) => {
    const name = nameOf(i);
    if (!name) return;
    const st0 = attr(pf, 'sortType');
    if (cache.fields[i]?.group) {
      if (st0 === 'ascending') def.sort[name] = 'asc';
      else if (st0 === 'descending') def.sort[name] = 'desc';
      return;
    }
    const items = asArray(pf?.items?.item).filter((it: XNode) => (attr(it, 't') === undefined || attr(it, 't') === 'data') && attr(it, 'f') !== '1');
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
