import type { PivotAgg, PivotDef, PivotShowAs, Scalar, Workbook } from '@suitenova/calc-engine';
import { CalcError, formatA1, serialFromYMD, ymdFromSerial } from '@suitenova/calc-engine';
import { escapeXml } from './xml';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const AGG: Record<PivotAgg, string> = { sum: 'sum', count: 'count', countNums: 'countNums', average: 'average', max: 'max', min: 'min', product: 'product', stdev: 'stdDev', stdevp: 'stdDevp', var: 'var', varp: 'varp' };
const SHOW: Partial<Record<PivotShowAs, string>> = {
  percentOfGrand: 'percentOfTotal',
  percentOfCol: 'percentOfCol',
  percentOfRow: 'percentOfRow',
  percentOfParentRow: 'percentOfParentRow',
  percentOfParentCol: 'percentOfParentCol',
  runningTotal: 'runTotal',
  percentRunning: 'percentOfRunningTotal',
  rankAsc: 'rankAscending',
  rankDesc: 'rankDescending',
  index: 'index',
  diff: 'difference',
  percentOf: 'percent',
  percentDiff: 'percentDiff',
};
const NUMFMT_IDS: Record<string, number> = { '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10 };

/** Whether Excel can hold this pivot table as it is (what it cannot is kept only in the suite's own part). */
export function nativePivot(def: PivotDef): boolean {
  if (def.values.some((v) => v.showAs && v.showAs !== 'normal' && !SHOW[v.showAs])) return false;
  return def.values.length > 0 || def.rows.length > 0 || def.cols.length > 0;
}

const kindOf = (v: Scalar): 's' | 'n' | 'b' | 'e' | 'm' => (v === null || v === '' ? 'm' : typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : v instanceof CalcError || typeof v === 'object' ? 'e' : 's');
const keyOf = (v: Scalar): string => `${kindOf(v)}:${typeof v === 'object' && v ? (v as CalcError).code : String(v)}`;
function itemXml(v: Scalar): string {
  const k = kindOf(v);
  if (k === 'm') return '<m/>';
  if (k === 'n') return `<n v="${v}"/>`;
  if (k === 'b') return `<b v="${v ? 1 : 0}"/>`;
  if (k === 'e') return `<e v="${escapeXml((v as CalcError).code)}"/>`;
  return `<s v="${escapeXml(String(v))}"/>`;
}
const order = (a: Scalar, b: Scalar): number => {
  const ka = kindOf(a);
  const kb = kindOf(b);
  if (ka === 'n' && kb === 'n') return (a as number) - (b as number);
  if (ka === 'n') return -1;
  if (kb === 'n') return 1;
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
};

export interface PivotParts {
  cacheDefinition: string;
  cacheRecords: string;
  /** The table, with `{cache}` standing for nothing: its relationship points at the cache definition. */
  table: string;
  /** The labels of the items of each field of the source, in the order of the cache (what a slicer numbers its items by). */
  fieldLabels: string[][];
  /** The names of the fields of the source. */
  fieldNames: string[];
  /** The number the slicers use to find this cache. */
  slicerCacheId: number;
  /** The first and last date of the fields a timeline filters (date serials). */
  dateBounds: Record<string, { min: number; max: number }>;
}

/** The three parts of a native pivot table: cache definition, cache records and the table. Null when the source cannot be read. */
export function pivotParts(wb: Workbook, def: PivotDef, cacheId: number, rid: string, dateFields: string[] = []): PivotParts | null {
  const data = wb.pivotData(def);
  if (!data) return null;
  const H = data.headers;
  const idx = (f: string) => H.indexOf(f);
  const onAxis = new Set([...def.rows, ...def.cols, ...def.filters]);
  // shared items: for every field on an axis or with any text, the distinct values in first-appearance order
  const shared: Scalar[][] = H.map(() => []);
  const sharedIx: Map<string, number>[] = H.map(() => new Map());
  // fields a timeline filters are dates in the cache (Excel needs it); they must hold only numbers and blanks
  const timelineIx = new Set<number>();
  const dateBounds: PivotParts['dateBounds'] = {};
  for (const f of dateFields) {
    const i = H.indexOf(f);
    if (i < 0) continue;
    const col = data.rows.map((r) => r[i] ?? null);
    const nums = col.filter((v): v is number => typeof v === 'number');
    if (!nums.length || col.some((v) => v !== null && v !== '' && typeof v !== 'number')) continue;
    timelineIx.add(i);
    dateBounds[f] = { min: Math.min(...nums), max: Math.max(...nums) };
  }
  const useShared = H.map((name, i) => timelineIx.has(i) || onAxis.has(name) || (def.groups[name] !== undefined && def.groups[name]!.kind !== 'number') || data.rows.some((r) => kindOf(r[i] ?? null) === 's' || kindOf(r[i] ?? null) === 'b' || kindOf(r[i] ?? null) === 'e'));
  data.rows.forEach((r) => H.forEach((_h, i) => {
    if (!useShared[i]) return;
    const v = r[i] ?? null;
    const k = keyOf(v);
    if (!sharedIx[i]!.has(k)) {
      sharedIx[i]!.set(k, shared[i]!.length);
      shared[i]!.push(v);
    }
  }));

  // calculated items: one more shared item of their field, marked as such; no record uses it
  const calcShared = new Set<string>();
  const calcItemsXml: string[] = [];
  for (const ci of def.calcItems ?? []) {
    const i = idx(ci.field);
    if (i < 0 || !useShared[i] || !ci.name.trim() || shared[i]!.includes(ci.name)) continue;
    shared[i]!.push(ci.name);
    const k = shared[i]!.length - 1;
    calcShared.add(`${i}:${k}`);
    const quote = (s: string) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) ? s : `'${s.replace(/'/g, "''")}'`);
    const formula = ci.formula.replace(/^=\s*/, '').replace(/'((?:[^']|'')*)'/g, (_m, n: string) => `${quote(ci.field)}[${n.replace(/''/g, "'")}]`);
    calcItemsXml.push(`<calculatedItem formula="${escapeXml(formula)}"><pivotArea cacheIndex="1" outline="0" fieldPosition="0"><references count="1"><reference field="${i}" count="1"><x v="${k}"/></reference></references></pivotArea></calculatedItem>`);
  }

  // grouped fields: dates by year, quarter, month or day get one more field of the cache (as Excel does); numbers are grouped in the field itself
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const iso = (n: number): string => {
    const { y, m, d } = ymdFromSerial(n);
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00`;
  };
  const calcNames = (def.calcFields ?? []).map((c) => c.name);
  interface Grp { base: number; name: string; extra: number; kind: 'year' | 'quarter' | 'month' | 'day' | 'number'; labels: string[]; xml: string }
  const grps: Grp[] = [];
  const dateBase = new Set<number>();
  for (const [field, g] of Object.entries(def.groups)) {
    const i = idx(field);
    if (i < 0 || !onAxis.has(field)) continue;
    const col = data.rows.map((r) => r[i] ?? null);
    const nums = col.filter((v): v is number => typeof v === 'number');
    if (!nums.length || col.some((v) => v !== null && v !== '' && typeof v !== 'number')) continue;
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    if (g.kind === 'number') {
      const step = g.step && g.step > 0 ? g.step : 1;
      const start = g.start ?? Math.floor(lo / step) * step;
      const end = g.end ?? Math.max(hi, start);
      const labels = [`<${start}`];
      for (let a = start; a <= end; a += step) labels.push(`${a}-${a + step - (Number.isInteger(step) ? 1 : 0)}`);
      labels.push(`>${end}`);
      grps.push({ base: i, name: field, extra: i, kind: 'number', labels, xml: `<fieldGroup base="${i}"><rangePr${g.start === undefined ? "" : " autoStart=\"0\""}${g.end === undefined ? "" : " autoEnd=\"0\""} startNum="${start}" endNum="${end}" groupInterval="${step}"/><groupItems count="${labels.length}">${labels.map((l) => `<s v="${escapeXml(l)}"/>`).join('')}</groupItems></fieldGroup>` });
      continue;
    }
    const y1 = ymdFromSerial(lo).y;
    const y2 = ymdFromSerial(hi).y;
    const by = { year: 'years', quarter: 'quarters', month: 'months', day: 'days' }[g.kind];
    const mid = g.kind === 'year' ? Array.from({ length: y2 - y1 + 1 }, (_v, k) => String(y1 + k)) : g.kind === 'quarter' ? [1, 2, 3, 4].map((q) => `Trim.${q}`) : g.kind === 'month' ? MONTHS.map((m) => m[0]!.toUpperCase() + m.slice(1)) : Array.from({ length: 366 }, (_v, k) => { const { m, d } = ymdFromSerial(serialFromYMD(2024, 1, 1) + k); return `${d}-${MONTHS[m - 1]}`; });
    const labels = [`<${iso(lo).slice(0, 10)}`, ...mid, `>${iso(hi + 1).slice(0, 10)}`];
    const label = { year: 'Años', quarter: 'Trimestres', month: 'Meses', day: 'Días' }[g.kind];
    dateBase.add(i);
    grps.push({ base: i, name: `${label} (${field})`, extra: -1, kind: g.kind, labels, xml: `<fieldGroup base="${i}"><rangePr groupBy="${by}" startDate="${iso(lo)}" endDate="${iso(hi + 1)}"/><groupItems count="${labels.length}">${labels.map((l) => `<s v="${escapeXml(l)}"/>`).join('')}</groupItems></fieldGroup>` });
  }
  // the numbering of the cache: the fields of the source, the calculated ones and then the groups that are fields of their own
  let next = H.length + calcNames.length;
  for (const g of grps) if (g.extra < 0) g.extra = next++;
  const totalFields = next;
  const groupOf = new Map<string, Grp>();
  for (const g of grps) groupOf.set(g.kind === 'number' ? H[g.base]! : H[g.base]! + '\u0000' + g.extra, g);
  const axisIndex = (name: string): number => {
    const g = grps.find((x) => H[x.base] === name);
    return g ? g.extra : idx(name);
  };
  const fieldIndex = (name: string): number => {
    const c = calcNames.indexOf(name);
    return c >= 0 ? H.length + c : idx(name);
  };

  const fieldsXml = H.map((name, i) => {
    if (dateBase.has(i)) {
      const g = grps.find((x) => x.base === i && x.extra >= 0 && x.kind !== 'number')!;
      const nums = [...new Set(data.rows.map((r) => r[i]).filter((v): v is number => typeof v === 'number'))];
      const blank = data.rows.some((r) => kindOf(r[i] ?? null) === 'm');
      const lo = Math.min(...nums);
      const hi = Math.max(...nums);
      return `<cacheField name="${escapeXml(name)}" numFmtId="14"><sharedItems containsSemiMixedTypes="${blank ? 1 : 0}" containsNonDate="0" containsDate="1" containsString="0"${blank ? ' containsBlank="1"' : ''} minDate="${iso(lo)}" maxDate="${iso(hi + 1)}" count="${shared[i]!.length}">${shared[i]!.map((v) => (typeof v === 'number' ? `<d v="${iso(v)}"/>` : '<m/>')).join('')}</sharedItems><fieldGroup par="${g.extra}"/></cacheField>`;
    }
    if (grps.some((x) => x.kind === 'number' && x.base === i)) {
      const g = grps.find((x) => x.kind === 'number' && x.base === i)!;
      const nums = data.rows.map((r) => r[i]).filter((v): v is number => typeof v === 'number');
      return `<cacheField name="${escapeXml(name)}" numFmtId="0"><sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1"${nums.every(Number.isInteger) ? ' containsInteger="1"' : ''} minValue="${Math.min(...nums)}" maxValue="${Math.max(...nums)}"/>${g.xml}</cacheField>`;
    }
    if (timelineIx.has(i)) {
      const items = shared[i]!;
      const blank = items.some((v) => kindOf(v) === 'm');
      const b = dateBounds[name]!;
      return `<cacheField name="${escapeXml(name)}" numFmtId="14"><sharedItems containsSemiMixedTypes="${blank ? 1 : 0}" containsNonDate="0" containsDate="1" containsString="0"${blank ? ' containsBlank="1"' : ''} minDate="${iso(b.min)}" maxDate="${iso(b.max + 1)}" count="${items.length}">${items.map((v) => (typeof v === 'number' ? `<d v="${iso(v)}"/>` : '<m/>')).join('')}</sharedItems></cacheField>`;
    }
    if (useShared[i]) {
      const items = shared[i]!;
      const kinds = new Set(items.map(kindOf));
      const attrs = [kinds.has('m') ? 'containsBlank="1"' : '', kinds.has('s') ? '' : 'containsString="0"', kinds.has('n') ? 'containsNumber="1"' : ''].filter(Boolean).join(' ');
      return `<cacheField name="${escapeXml(name)}" numFmtId="0"><sharedItems${attrs ? ' ' + attrs : ''} count="${items.length}">${items.map((v, k) => (calcShared.has(`${i}:${k}`) ? itemXml(v).replace('/>', ' f="1"/>') : itemXml(v))).join('')}</sharedItems></cacheField>`;
    }
    const nums = data.rows.map((r) => r[i]).filter((v): v is number => typeof v === 'number');
    const blank = data.rows.some((r) => kindOf(r[i] ?? null) === 'm');
    const ints = nums.every(Number.isInteger);
    const a = [blank ? 'containsBlank="1"' : 'containsSemiMixedTypes="0"', 'containsString="0"', 'containsNumber="1"', ints ? 'containsInteger="1"' : '', nums.length ? `minValue="${Math.min(...nums)}" maxValue="${Math.max(...nums)}"` : ''].filter(Boolean).join(' ');
    return `<cacheField name="${escapeXml(name)}" numFmtId="0"><sharedItems ${a}/></cacheField>`;
  }).join('');
  const calcXml = (def.calcFields ?? []).map((c) => `<cacheField name="${escapeXml(c.name)}" numFmtId="0" formula="${escapeXml(c.formula.replace(/^=\s*/, ''))}" databaseField="0"/>`).join('');
  const groupXml = grps.filter((g) => g.kind !== 'number').map((g) => `<cacheField name="${escapeXml(g.name)}" numFmtId="0" databaseField="0">${g.xml}</cacheField>`).join('');
  const src = 'table' in def.source ? `<worksheetSource name="${escapeXml(def.source.table)}"/>` : `<worksheetSource ref="${escapeXml(def.source.ref.replace(/\$/g, ''))}" sheet="${escapeXml(def.source.sheet)}"/>`;
  const cacheDefinition =
    HEAD + `<pivotCacheDefinition xmlns="${NS}" xmlns:r="${NS_R}" r:id="${rid}" refreshOnLoad="1" refreshedBy="SuiteNova" createdVersion="8" refreshedVersion="8" minRefreshableVersion="3" recordCount="${data.rows.length}"><cacheSource type="worksheet">${src}</cacheSource><cacheFields count="${totalFields}">${fieldsXml}${calcXml}${groupXml}</cacheFields>${calcItemsXml.length ? `<calculatedItems count="${calcItemsXml.length}">${calcItemsXml.join('')}</calculatedItems>` : ''}<extLst><ext uri="{725AE2AE-9491-48be-B2B4-4EB974FC3084}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:pivotCacheDefinition pivotCacheId="${600000000 + cacheId}"/></ext></extLst></pivotCacheDefinition>`;
  const records = data.rows
    .map((r) => '<r>' + H.map((_h, i) => (useShared[i] ? `<x v="${sharedIx[i]!.get(keyOf(r[i] ?? null))}"/>` : itemXml(r[i] ?? null))).join('') + '</r>')
    .join('');
  const cacheRecords = HEAD + `<pivotCacheRecords xmlns="${NS}" xmlns:r="${NS_R}" count="${data.rows.length}">${records}</pivotCacheRecords>`;

  // the table
  const dataIdx = def.values.map((v) => fieldIndex(v.field));
  const itemOrder = (i: number): number[] => {
    const dir = def.sort[H[i]!] === 'desc' ? -1 : 1;
    return shared[i]!.map((_v, k) => k).sort((a, b) => dir * order(shared[i]![a]!, shared[i]![b]!));
  };
  const sortAttr = (name: string): string[] => (def.sort[name] ? [`sortType="${def.sort[name] === 'desc' ? 'descending' : 'ascending'}"`] : []);
  const axisOf = (name: string) => (def.rows.includes(name) ? 'axisRow' : def.cols.includes(name) ? 'axisCol' : def.filters.includes(name) ? 'axisPage' : '');
  const attrsOf = (name: string, axis: string, isData: boolean): string[] => {
    const a = [axis ? `axis="${axis}"` : '', isData ? 'dataField="1"' : '', def.layout !== 'compact' && axis ? 'compact="0"' : '', def.layout === 'tabular' && axis ? 'outline="0"' : '', def.subtotals ? '' : axis ? 'defaultSubtotal="0"' : '', 'showAll="0"', ...sortAttr(name)];
    return a;
  };
  const groupItemsXml = (g: Grp, name: string, axis: string): string => {
    const sel = def.selection[name];
    const items = g.labels.map((l, k) => `<item${sel && !sel.includes(l) && !(axis === 'axisPage' && sel.length === 1) ? ' h="1"' : ''} x="${k}"/>`).join('');
    return `<items count="${g.labels.length + 1}">${items}<item t="default"/></items>`;
  };
  const pivotFields = H.map((name, i) => {
    const gNum = grps.find((x) => x.kind === 'number' && x.base === i);
    if (gNum) {
      const axis = axisOf(name);
      return `<pivotField ${attrsOf(name, axis, dataIdx.includes(i)).filter(Boolean).join(' ')}>${groupItemsXml(gNum, name, axis)}</pivotField>`;
    }
    if (dateBase.has(i)) return `<pivotField numFmtId="14"${dataIdx.includes(i) ? ' dataField="1"' : ''} showAll="0"><items count="${shared[i]!.length + 1}">${shared[i]!.map((_v, k) => `<item x="${k}"/>`).join('')}<item t="default"/></items></pivotField>`;
    const axis = def.rows.includes(name) ? 'axisRow' : def.cols.includes(name) ? 'axisCol' : def.filters.includes(name) ? 'axisPage' : '';
    const isData = dataIdx.includes(i);
    const a = [axis ? `axis="${axis}"` : '', isData ? 'dataField="1"' : '', def.layout !== 'compact' && axis ? 'compact="0"' : '', def.layout === 'tabular' && axis ? 'outline="0"' : '', def.subtotals ? '' : axis ? 'defaultSubtotal="0"' : '', 'showAll="0"'];
    const sel = def.selection[name];
    const multi = (axis === 'axisPage' || !axis) && sel && sel.length > 1;
    if (def.sort[name]) a.push(`sortType="${def.sort[name] === 'desc' ? 'descending' : 'ascending'}"`);
    if (multi) a.push('multipleItemSelectionAllowed="1"');
    // a field only a slicer or a selection filters still lists its items, the hidden ones marked
    if (timelineIx.has(i)) a.unshift('numFmtId="14"');
    if (!axis && !(sel && useShared[i]) && !timelineIx.has(i)) return `<pivotField ${a.filter(Boolean).join(' ')}/>`;
    const items = itemOrder(i)
      .map((k) => {
        const hidden = sel && !sel.includes(String(shared[i]![k] ?? '')) && !(axis === 'axisPage' && sel.length === 1);
        return `<item${hidden ? ' h="1"' : ''}${calcShared.has(`${i}:${k}`) ? ' f="1"' : ''} x="${k}"/>`;
      })
      .join('');
    return `<pivotField ${a.filter(Boolean).join(' ')}><items count="${shared[i]!.length + 1}">${items}<item t="default"/></items></pivotField>`;
  }).join('') +
    calcNames.map((_n, k) => `<pivotField${dataIdx.includes(H.length + k) ? ' dataField="1"' : ''} dragToRow="0" dragToCol="0" dragToPage="0" showAll="0" defaultSubtotal="0"/>`).join('') +
    grps.filter((g) => g.kind !== 'number').map((g) => {
      const name = H[g.base]!;
      const axis = axisOf(name);
      return `<pivotField ${attrsOf(name, axis, false).filter(Boolean).join(' ')}>${groupItemsXml(g, name, axis)}</pivotField>`;
    }).join('');
  const rowF = def.rows.map((f) => `<field x="${axisIndex(f)}"/>`);
  const colF = def.cols.map((f) => `<field x="${axisIndex(f)}"/>`);
  const valuesInRows = false; // SuiteNova always puts several data fields side by side
  if (def.values.length > 1) (valuesInRows ? rowF : colF).push('<field x="-2"/>');
  const pageFields = def.filters
    .map((f) => {
      const i = axisIndex(f);
      const gp = grps.find((x) => H[x.base] === f);
      const sel = def.selection[f];
      if (gp) return `<pageField fld="${i}"${sel && sel.length === 1 && gp.labels.indexOf(sel[0]!) >= 0 ? ` item="${gp.labels.indexOf(sel[0]!)}"` : ''} hier="-1"/>`;
      const item = sel && sel.length === 1 ? itemOrder(i).findIndex((k) => String(shared[i]![k] ?? '') === sel[0]) : -1;
      return `<pageField fld="${i}"${item >= 0 ? ` item="${item}"` : ''} hier="-1"/>`;
    })
    .join('');
  const dataFields = def.values
    .map((v, k) => {
      const caption = v.name ?? `${v.agg === 'sum' ? 'Suma' : v.agg === 'count' ? 'Cuenta' : v.agg === 'average' ? 'Promedio' : v.agg === 'max' ? 'Máx' : v.agg === 'min' ? 'Mín' : v.agg} de ${v.field}`;
      const a = [`name="${escapeXml(caption)}"`, `fld="${dataIdx[k]}"`];
      if (v.agg !== 'sum') a.push(`subtotal="${AGG[v.agg]}"`);
      if (v.showAs && v.showAs !== 'normal') {
        a.push(`showDataAs="${SHOW[v.showAs]}"`);
        const bi = v.baseField ? idx(v.baseField) : 0;
        let item = 0;
        if (v.baseItem === '(previous)') item = 1048828;
        else if (v.baseItem === '(next)') item = 1048829;
        else if (v.baseItem && bi >= 0) item = Math.max(0, shared[bi]!.findIndex((x) => String(x ?? '') === v.baseItem));
        a.push(`baseField="${Math.max(0, bi)}" baseItem="${item}"`);
      } else a.push('baseField="0" baseItem="0"');
      const fmt = v.numFmt ?? (v.showAs?.startsWith('percent') ? '0.00%' : v.showAs === 'index' ? '0.00' : v.showAs?.startsWith('rank') ? '0' : undefined);
      if (fmt && NUMFMT_IDS[fmt] !== undefined) a.push(`numFmtId="${NUMFMT_IDS[fmt]}"`);
      return `<dataField ${a.join(' ')}/>`;
    })
    .join('');
  const rows = def.size?.rows ?? 1;
  const cols = def.size?.cols ?? 1;
  const pageRows = def.filters.length ? def.filters.length + 1 : 0;
  const top = def.row + pageRows;
  const ref = `${formatA1(top, def.col)}:${formatA1(top + Math.max(0, rows - pageRows - 1), def.col + Math.max(0, cols - 1))}`;
  // a timeline keeps its range as a date filter of the table: this is what Excel applies when it refreshes
  const dateFilters = Object.entries(def.dateRanges ?? {}).filter(([f]) => dateBounds[f] && H.includes(f));
  const dateFiltersXml = dateFilters.length
    ? `<filters count="${dateFilters.length}">${dateFilters.map(([f, r], n) => `<filter fld="${H.indexOf(f)}" type="dateBetween" evalOrder="-1" id="${n + 1}"><autoFilter ref="A1"><filterColumn colId="0"><customFilters and="1"><customFilter operator="greaterThanOrEqual" val="${r.from}"/><customFilter operator="lessThanOrEqual" val="${r.to}"/></customFilters></filterColumn></autoFilter></filter>`).join('')}</filters>`
    : '';
  const table =
    HEAD +
    `<pivotTableDefinition xmlns="${NS}" name="${escapeXml(def.name)}" cacheId="${cacheId}" dataCaption="Valores" updatedVersion="8" minRefreshableVersion="3" createdVersion="8"${valuesInRows ? ' dataOnRows="1"' : ''}${def.grandRows ? '' : ' colGrandTotals="0"'}${def.grandCols ? '' : ' rowGrandTotals="0"'}${def.layout === 'compact' ? '' : ' compact="0"'}${def.layout === 'tabular' ? ' outline="0"' : ' outline="1"'}${def.repeatLabels ? ' fillDownLabels="1"' : ''}><location ref="${ref}" firstHeaderRow="${def.cols.length || def.values.length > 1 ? 1 : 0}" firstDataRow="${def.cols.length ? 2 : 1}" firstDataCol="1"${def.filters.length ? ` rowPageCount="${def.filters.length}" colPageCount="1"` : ''}/><pivotFields count="${totalFields}">${pivotFields}</pivotFields>` +
    (rowF.length ? `<rowFields count="${rowF.length}">${rowF.join('')}</rowFields>` : '') +
    (colF.length ? `<colFields count="${colF.length}">${colF.join('')}</colFields>` : '') +
    (pageFields ? `<pageFields count="${def.filters.length}">${pageFields}</pageFields>` : '') +
    (dataFields ? `<dataFields count="${def.values.length}">${dataFields}</dataFields>` : '') +
    `<pivotTableStyleInfo name="${escapeXml(def.style)}" showRowHeaders="${def.rowHeaders ? 1 : 0}" showColHeaders="${def.colHeaders ? 1 : 0}" showRowStripes="${def.rowStripes ? 1 : 0}" showColStripes="${def.colStripes ? 1 : 0}" showLastColumn="1"/>${dateFiltersXml}</pivotTableDefinition>`;
  return { cacheDefinition, cacheRecords, table, fieldLabels: shared.map((items) => items.map((v) => String(v ?? ''))), fieldNames: H, slicerCacheId: 600000000 + cacheId, dateBounds };
}
