import type { PivotAgg, PivotDef, PivotShowAs, Scalar, Workbook } from '@suitenova/calc-engine';
import { CalcError, formatA1 } from '@suitenova/calc-engine';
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
  if (def.calcFields?.length || def.dateRanges && Object.keys(def.dateRanges).length) return false;
  if (Object.keys(def.groups).length) return false;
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
}

/** The three parts of a native pivot table: cache definition, cache records and the table. Null when the source cannot be read. */
export function pivotParts(wb: Workbook, def: PivotDef, cacheId: number, rid: string): PivotParts | null {
  const data = wb.pivotData(def);
  if (!data) return null;
  const H = data.headers;
  const idx = (f: string) => H.indexOf(f);
  const onAxis = new Set([...def.rows, ...def.cols, ...def.filters]);
  // shared items: for every field on an axis or with any text, the distinct values in first-appearance order
  const shared: Scalar[][] = H.map(() => []);
  const sharedIx: Map<string, number>[] = H.map(() => new Map());
  const useShared = H.map((name, i) => onAxis.has(name) || data.rows.some((r) => kindOf(r[i] ?? null) === 's' || kindOf(r[i] ?? null) === 'b' || kindOf(r[i] ?? null) === 'e'));
  data.rows.forEach((r) => H.forEach((_h, i) => {
    if (!useShared[i]) return;
    const v = r[i] ?? null;
    const k = keyOf(v);
    if (!sharedIx[i]!.has(k)) {
      sharedIx[i]!.set(k, shared[i]!.length);
      shared[i]!.push(v);
    }
  }));

  const fieldsXml = H.map((name, i) => {
    if (useShared[i]) {
      const items = shared[i]!;
      const kinds = new Set(items.map(kindOf));
      const attrs = [kinds.has('m') ? 'containsBlank="1"' : '', kinds.has('s') ? '' : 'containsString="0"', kinds.has('n') ? 'containsNumber="1"' : ''].filter(Boolean).join(' ');
      return `<cacheField name="${escapeXml(name)}" numFmtId="0"><sharedItems${attrs ? ' ' + attrs : ''} count="${items.length}">${items.map(itemXml).join('')}</sharedItems></cacheField>`;
    }
    const nums = data.rows.map((r) => r[i]).filter((v): v is number => typeof v === 'number');
    const blank = data.rows.some((r) => kindOf(r[i] ?? null) === 'm');
    const ints = nums.every(Number.isInteger);
    const a = [blank ? 'containsBlank="1"' : 'containsSemiMixedTypes="0"', 'containsString="0"', 'containsNumber="1"', ints ? 'containsInteger="1"' : '', nums.length ? `minValue="${Math.min(...nums)}" maxValue="${Math.max(...nums)}"` : ''].filter(Boolean).join(' ');
    return `<cacheField name="${escapeXml(name)}" numFmtId="0"><sharedItems ${a}/></cacheField>`;
  }).join('');
  const src = 'table' in def.source ? `<worksheetSource name="${escapeXml(def.source.table)}"/>` : `<worksheetSource ref="${escapeXml(def.source.ref.replace(/\$/g, ''))}" sheet="${escapeXml(def.source.sheet)}"/>`;
  const cacheDefinition =
    HEAD + `<pivotCacheDefinition xmlns="${NS}" xmlns:r="${NS_R}" r:id="${rid}" refreshOnLoad="1" refreshedBy="SuiteNova" createdVersion="8" refreshedVersion="8" minRefreshableVersion="3" recordCount="${data.rows.length}"><cacheSource type="worksheet">${src}</cacheSource><cacheFields count="${H.length}">${fieldsXml}</cacheFields></pivotCacheDefinition>`;
  const records = data.rows
    .map((r) => '<r>' + H.map((_h, i) => (useShared[i] ? `<x v="${sharedIx[i]!.get(keyOf(r[i] ?? null))}"/>` : itemXml(r[i] ?? null))).join('') + '</r>')
    .join('');
  const cacheRecords = HEAD + `<pivotCacheRecords xmlns="${NS}" xmlns:r="${NS_R}" count="${data.rows.length}">${records}</pivotCacheRecords>`;

  // the table
  const dataIdx = def.values.map((v) => idx(v.field));
  const itemOrder = (i: number): number[] => {
    const dir = def.sort[H[i]!] === 'desc' ? -1 : 1;
    return shared[i]!.map((_v, k) => k).sort((a, b) => dir * order(shared[i]![a]!, shared[i]![b]!));
  };
  const pivotFields = H.map((name, i) => {
    const axis = def.rows.includes(name) ? 'axisRow' : def.cols.includes(name) ? 'axisCol' : def.filters.includes(name) ? 'axisPage' : '';
    const isData = dataIdx.includes(i);
    const a = [axis ? `axis="${axis}"` : '', isData ? 'dataField="1"' : '', def.layout !== 'compact' && axis ? 'compact="0"' : '', def.layout === 'tabular' && axis ? 'outline="0"' : '', def.subtotals ? '' : axis ? 'defaultSubtotal="0"' : '', 'showAll="0"'];
    const sel = def.selection[name];
    const multi = axis === 'axisPage' && sel && sel.length > 1;
    if (def.sort[name]) a.push(`sortType="${def.sort[name] === 'desc' ? 'descending' : 'ascending'}"`);
    if (multi) a.push('multipleItemSelectionAllowed="1"');
    if (!axis) return `<pivotField ${a.filter(Boolean).join(' ')}/>`;
    const items = itemOrder(i)
      .map((k) => {
        const hidden = sel && !sel.includes(String(shared[i]![k] ?? '')) && !(axis === 'axisPage' && sel.length === 1);
        return `<item${hidden ? ' h="1"' : ''} x="${k}"/>`;
      })
      .join('');
    return `<pivotField ${a.filter(Boolean).join(' ')}><items count="${shared[i]!.length + 1}">${items}<item t="default"/></items></pivotField>`;
  }).join('');
  const rowF = def.rows.map((f) => `<field x="${idx(f)}"/>`);
  const colF = def.cols.map((f) => `<field x="${idx(f)}"/>`);
  const valuesInRows = false; // SuiteNova always puts several data fields side by side
  if (def.values.length > 1) (valuesInRows ? rowF : colF).push('<field x="-2"/>');
  const pageFields = def.filters
    .map((f) => {
      const i = idx(f);
      const sel = def.selection[f];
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
  const table =
    HEAD +
    `<pivotTableDefinition xmlns="${NS}" name="${escapeXml(def.name)}" cacheId="${cacheId}" dataCaption="Valores" updatedVersion="8" minRefreshableVersion="3" createdVersion="8"${valuesInRows ? ' dataOnRows="1"' : ''}${def.grandRows ? '' : ' colGrandTotals="0"'}${def.grandCols ? '' : ' rowGrandTotals="0"'}${def.layout === 'compact' ? '' : ' compact="0"'}${def.layout === 'tabular' ? ' outline="0"' : ' outline="1"'}${def.repeatLabels ? ' fillDownLabels="1"' : ''}><location ref="${ref}" firstHeaderRow="${def.cols.length || def.values.length > 1 ? 1 : 0}" firstDataRow="${def.cols.length ? 2 : 1}" firstDataCol="1"${def.filters.length ? ` rowPageCount="${def.filters.length}" colPageCount="1"` : ''}/><pivotFields count="${H.length}">${pivotFields}</pivotFields>` +
    (rowF.length ? `<rowFields count="${rowF.length}">${rowF.join('')}</rowFields>` : '') +
    (colF.length ? `<colFields count="${colF.length}">${colF.join('')}</colFields>` : '') +
    (pageFields ? `<pageFields count="${def.filters.length}">${pageFields}</pageFields>` : '') +
    (dataFields ? `<dataFields count="${def.values.length}">${dataFields}</dataFields>` : '') +
    `<pivotTableStyleInfo name="${escapeXml(def.style)}" showRowHeaders="${def.rowHeaders ? 1 : 0}" showColHeaders="${def.colHeaders ? 1 : 0}" showRowStripes="${def.rowStripes ? 1 : 0}" showColStripes="${def.colStripes ? 1 : 0}" showLastColumn="1"/></pivotTableDefinition>`;
  return { cacheDefinition, cacheRecords, table };
}
