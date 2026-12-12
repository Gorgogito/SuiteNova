import { newOutline, normRect, serialFromYMD } from '@suitenova/calc-engine';
import { parseAudit } from './audit-io';
import { parseDataTable, parseScenarios } from './whatif-io';
import { parseSheetProtection, parseWorkbookProtection } from './protect-io';
import {
  BUILTIN_FORMATS,
  CalcError,
  E,
  MAX_COLS,
  cellKey,
  isDateFormat,
  formatA1,
  parseA1,
  parseFormula,
  printFormula,
  shiftRefs,
  type Border,
  type Rect,
  type BorderStyle,
  type HAlign,
  type Scalar,
  type Sheet,
  type Style,
  type VAlign,
  Workbook,
  type SheetImage,
} from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { readThemeXml, officeTheme } from '@suitenova/theme-core';
import { DEFAULT_THEME, resolveColor, themeRefOf, type ColorSpec } from './colors';
import { parseChart, parseChartEx } from '@suitenova/chart-core';
import { parseGroup, parseMathAnchor, parseShape } from './shapes-io';
import { anchorToRect } from './charts-io';
import { applySuitePart } from './suite-part';
import { parseCache, parsePivotTable, type CacheInfo } from './pivot-io';
import { parseAutoFilter, parseConditionalFormatting, parseDxfs } from './filter-cf-io';
import { parseComments, parseHyperlinks, parseSparklines, parseTable, parseThreaded, parseValidations, readPage, parseX14Validations } from './objects-io';
import { asArray, attr, parser, textOf, toggle, type XNode } from './xml';
import { drawingRelId, drawingSvg, parseDataModel, partsShapes, type SmartArtParts } from '@suitenova/smartart-core';

export interface ReadResult {
  workbook: Workbook;
  /** What the suite itself stored in the file for things Excel has no place for (macros, slicers…); undefined for files from elsewhere. */
  custom?: string;
  /** Things that exist in the file but SuiteNova does not support yet. */
  warnings: string[];
}

const COL_PX = 7;
const colWidthToPx = (chars: number) => Math.round(chars * COL_PX + 5);
const ptToPx = (pt: number) => Math.round((pt * 96) / 72);

/** Remove the _xlfn./_xlws. prefixes Excel adds to newer functions. */
export function stripXlfn(f: string): string {
  return f.replace(/_xlfn\.(_xlws\.)?/g, '').replace(/_xlws\./g, '').replace(/_xlpm\./g, '');
}

function relPath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

const spec = (n: XNode): ColorSpec => ({ rgb: attr(n, 'rgb'), theme: attr(n, 'theme'), indexed: attr(n, 'indexed'), tint: attr(n, 'tint') });
const refOf = (n: XNode) => (n ? themeRefOf(spec(n)) : undefined);
const color = (n: XNode, theme: string[]): string | undefined =>
  n ? resolveColor({ rgb: attr(n, 'rgb'), theme: attr(n, 'theme'), indexed: attr(n, 'indexed'), tint: attr(n, 'tint') } satisfies ColorSpec, theme) : undefined;

interface StyleSheet {
  xfs: number[]; // xf index -> engine style id
  dxfs: ReturnType<typeof parseDxfs>;
}

function loadStyles(wb: Workbook, doc: XNode, theme: string[]): StyleSheet {
  const ss = doc?.styleSheet ?? {};
  const numFmts = new Map<number, string>();
  for (const nf of asArray(ss.numFmts?.numFmt)) numFmts.set(Number(attr(nf, 'numFmtId')), attr(nf, 'formatCode') ?? 'General');

  const fonts = asArray(ss.fonts?.font);
  const defFont = fonts[0];
  if (defFont) {
    wb.defaultFont = { name: attr(defFont.name, 'val') ?? 'Calibri', size: Number(attr(defFont.sz, 'val') ?? 11) };
    wb.defaultFontThemed = attr(defFont.scheme, 'val') === 'minor';
  }
  const fontStyles: Style[] = fonts.map((f: XNode) => {
    const st: Style = {};
    const name = attr(f.name, 'val');
    const sz = attr(f.sz, 'val');
    if (name && name !== wb.defaultFont.name) st.fontName = name;
    const scheme = attr(f.scheme, 'val');
    // a font that is the heading font of the theme (or a body font that is not the one of the workbook) follows the theme too
    if (scheme === 'major' || (scheme === 'minor' && st.fontName)) st.fontTheme = scheme;
    if (sz && Number(sz) !== wb.defaultFont.size) st.fontSize = Number(sz);
    if (toggle(f.b)) st.bold = true;
    if (toggle(f.i)) st.italic = true;
    if (f.u !== undefined && attr(f.u, 'val') !== 'none') st.underline = true;
    if (toggle(f.strike)) st.strike = true;
    const c = color(f.color, theme);
    const ref = refOf(f.color);
    // dark 1 without a tint is the text colour of the workbook («automatic»): it is not a colour of the cell
    if (ref && !(ref.slot === 'dk1' && !ref.tint)) {
      st.colorRef = ref;
      if (c) st.color = c;
    } else if (c && !(ref && ref.slot === 'dk1') && c !== '#000000') st.color = c;
    return st;
  });

  const fills: ({ bg: string; ref?: ReturnType<typeof refOf> } | undefined)[] = asArray(ss.fills?.fill).map((f: XNode) => {
    const p = f.patternFill;
    if (!p || attr(p, 'patternType') !== 'solid') return undefined;
    const bg = color(p.fgColor, theme);
    return bg ? { bg, ref: refOf(p.fgColor) } : undefined;
  });

  const border = (n: XNode): Border | undefined => {
    const style = attr(n, 'style') as BorderStyle | undefined;
    if (!style) return undefined;
    const known: BorderStyle[] = ['thin', 'medium', 'thick', 'dashed', 'dotted', 'double', 'hair'];
    const b: Border = { style: known.includes(style) ? style : 'thin' };
    const c = color(n.color, theme);
    if (c) b.color = c;
    const ref = refOf(n.color);
    if (ref && c) b.ref = ref;
    return b;
  };
  const borders = asArray(ss.borders?.border).map((b: XNode) => ({ top: border(b.top), right: border(b.right), bottom: border(b.bottom), left: border(b.left) }));

  const xfs: number[] = asArray(ss.cellXfs?.xf).map((xf: XNode) => {
    const st: Style = { ...(fontStyles[Number(attr(xf, 'fontId') ?? 0)] ?? {}) };
    const id = Number(attr(xf, 'numFmtId') ?? 0);
    const code = numFmts.get(id) ?? BUILTIN_FORMATS[id];
    if (code && code !== 'General') st.numFmt = code;
    const fill = fills[Number(attr(xf, 'fillId') ?? 0)];
    if (fill) {
      st.bg = fill.bg;
      if (fill.ref) st.bgRef = fill.ref;
    }
    const b = borders[Number(attr(xf, 'borderId') ?? 0)];
    if (b?.top) st.top = b.top;
    if (b?.right) st.right = b.right;
    if (b?.bottom) st.bottom = b.bottom;
    if (b?.left) st.left = b.left;
    const pr = xf.protection;
    if (pr) {
      const lk = attr(pr, 'locked');
      if (lk === '0' || lk === 'false') st.locked = false;
      const hd = attr(pr, 'hidden');
      if (hd === '1' || hd === 'true') st.hidden = true;
    }
    const al = xf.alignment;
    if (al) {
      const h = attr(al, 'horizontal');
      if (h && h !== 'general') st.hAlign = (h === 'centerContinuous' ? 'center' : h) as HAlign;
      const v = attr(al, 'vertical');
      if (v === 'top' || v === 'center' || v === 'bottom') st.vAlign = (v === 'center' ? 'middle' : v) as VAlign;
      if (attr(al, 'wrapText') === '1' || attr(al, 'wrapText') === 'true') st.wrap = true;
      const ind = Number(attr(al, 'indent') ?? 0);
      if (ind > 0) st.indent = ind;
      // textRotation: 0-90 counter-clockwise, 91-180 clockwise (value - 90), 255 stacked
      const rot = Number(attr(al, 'textRotation') ?? 0);
      if (rot === 255) st.rotation = 255;
      else if (rot > 0 && rot <= 90) st.rotation = rot;
      else if (rot > 90 && rot <= 180) st.rotation = -(rot - 90);
    }
    return wb.styles.intern(st);
  });
  return { xfs, dxfs: parseDxfs(ss.dxfs, theme) };
}

function loadSharedStrings(doc: XNode): string[] {
  return asArray(doc?.sst?.si).map((si: XNode) => {
    if (si.t !== undefined) return textOf(si.t);
    return asArray(si.r)
      .map((r: XNode) => textOf(r.t))
      .join('');
  });
}

function parseRef(ref: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const [a, b] = ref.split(':');
  const p1 = parseA1(a ?? '');
  const p2 = parseA1(b ?? a ?? '');
  return p1 && p2 ? { r1: Math.min(p1.row, p2.row), c1: Math.min(p1.col, p2.col), r2: Math.max(p1.row, p2.row), c2: Math.max(p1.col, p2.col) } : null;
}

interface SharedFormula {
  row: number;
  col: number;
  ast: ReturnType<typeof parseFormula>;
}

const extUnknown = new Map<number, string[]>();
/** Slicers of the file being read: their definitions by sheet, where each sits in the drawing, and which table each table id of the file is. */
const slicerImport = {
  defs: new Map<number, { name: string; cache: string; caption: string; columns: number; level?: number }[]>(),
  frames: new Map<string, { x: number; y: number; width: number; height: number }>(),
  tables: new Map<string, string>(),
  /** Pivot tables of the sheets: the part of each. */
  pivots: [] as { sheet: Sheet; path: string }[],
  /** Labels of the items of each field of each pivot table, as the slicers of it number them ("Pivot:Field"). */
  pivotItems: new Map<string, string[]>(),
};

/** First node with this name anywhere inside a parsed element. */
function findNode(node: XNode, name: string): XNode | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findNode(n, name);
      if (r) return r;
    }
    return undefined;
  }
  if (node[name] !== undefined) return Array.isArray(node[name]) ? node[name][0] : node[name];
  for (const k of Object.keys(node)) {
    if (k.startsWith('@_')) continue;
    const r = findNode(node[k], name);
    if (r) return r;
  }
  return undefined;
}

/** Pivot tables of Excel: each one becomes a live definition over the values the file already holds in the sheet. */
async function importPivotTables(wbDoc: XNode, read: Reader, wbPath: string, warnings: string[]): Promise<void> {
  if (!slicerImport.pivots.length) return;
  const rels = await relsOf(read, wbPath);
  const caches = new Map<string, CacheInfo>();
  for (const pc of asArray(wbDoc.workbook.pivotCaches?.pivotCache)) {
    const path = rels.get(attr(pc, 'id') ?? '');
    const def = path ? (await read(path))?.pivotCacheDefinition : undefined;
    if (def) caches.set(attr(pc, 'cacheId') ?? '', parseCache(def));
  }
  let lost = 0;
  for (const { sheet, path } of slicerImport.pivots) {
    const doc = await read(path);
    const cache = caches.get(attr(doc?.pivotTableDefinition, 'cacheId') ?? '');
    const def = cache ? parsePivotTable(doc, cache) : null;
    if (def) {
      sheet.pivots.push(def);
      cache!.fields.forEach((f) => f.items && slicerImport.pivotItems.set(`${def.name}:${f.name}`, f.items));
    } else lost++;
  }
  if (lost) warnings.push(`${lost} tabla(s) dinámica(s) de Excel no se pudieron leer (origen externo o de modelo de datos); se abren como valores.`);
}

/** Slicers of tables (Excel 2010): the sheet's slicers, the cache that says which table column each filters, and the frame in the drawing. */
async function importTableSlicers(sheets: Sheet[], read: Reader, wbPath: string, warnings: string[]): Promise<Set<number>> {
  const handled = new Set<number>();
  const caches = new Map<string, { table?: string; column: number; source: string; pivot?: string; items?: { x: number; s: boolean }[]; timeline?: { from?: number; to?: number } }>();
  // a date as Excel writes it in a timeline (2023-03-01T00:00:00) is a serial
  const serialOf = (v: string | undefined): number | undefined => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
    return m ? serialFromYMD(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
  };
  for (const r of (await rawRelsOf(read, wbPath)).values()) {
    if (r.type.endsWith('/timelineCache')) {
      const doc = await read(r.path);
      const def = doc?.timelineCacheDefinition;
      const pv = findNode(def, 'pivotTable');
      const state = findNode(def, 'state');
      const sel = findNode(state, 'selection');
      if (def && pv) {
        const between = attr(state, 'filterType') === 'dateBetween';
        caches.set(attr(def, 'name') ?? '', { column: 0, source: attr(def, 'sourceName') ?? '', pivot: attr(pv, 'name'), timeline: between ? { from: serialOf(attr(sel, 'startDate')), to: serialOf(attr(sel, 'endDate')) } : {} });
      }
      continue;
    }
    if (!r.type.endsWith('/slicerCache')) continue;
    const doc = await read(r.path);
    const def = doc?.slicerCacheDefinition;
    const ts = findNode(def, 'tableSlicerCache');
    const pv = findNode(def, 'pivotTable');
    if (def && ts) caches.set(attr(def, 'name') ?? '', { table: attr(ts, 'tableId'), column: Number(attr(ts, 'column') ?? 1), source: attr(def, 'sourceName') ?? '' });
    else if (def && pv) caches.set(attr(def, 'name') ?? '', { column: 0, source: attr(def, 'sourceName') ?? '', pivot: attr(pv, 'name'), items: asArray(findNode(def, 'items')?.i).map((i: XNode) => ({ x: Number(attr(i, 'x')), s: attr(i, 's') === '1' })) });
  }
  let skipped = 0;
  for (const sheet of sheets) {
    const defs = slicerImport.defs.get(sheet.id) ?? [];
    for (const d of defs) {
      const cache = caches.get(d.cache);
      if (cache?.pivot && cache.timeline) {
        // a timeline of a pivot table: the range it keeps becomes a date range of the table
        const owner = sheets.flatMap((sh) => sh.pivots).find((p) => p.name === cache.pivot);
        const prect = slicerImport.frames.get(`${sheet.id}:${d.name}`);
        if (!owner || !prect) {
          skipped++;
          continue;
        }
        const level = (['years', 'quarters', 'months', 'days'] as const)[d.level ?? 2] ?? 'months';
        const { from, to } = cache.timeline;
        const ranged = from !== undefined && to !== undefined;
        sheet.slicers.push({ id: `sl-imp-${sheet.id}-${sheet.slicers.length + 1}`, name: d.name, caption: d.caption || cache.source, target: { kind: 'pivot', id: owner.id }, field: cache.source, selected: null, x: prect.x, y: prect.y, width: prect.width, height: prect.height, columns: 1, timeline: { level, ...(ranged ? { from, to } : {}) } });
        if (ranged) owner.dateRanges = { ...(owner.dateRanges ?? {}), [cache.source]: { from: from!, to: to! } };
        handled.add(sheet.id);
        continue;
      }
      if (cache?.pivot) {
        // a slicer of a pivot table: the items it keeps are the selected ones
        const owner = sheets.flatMap((sh) => sh.pivots).find((p) => p.name === cache.pivot);
        const prect = slicerImport.frames.get(`${sheet.id}:${d.name}`);
        const labels = slicerImport.pivotItems.get(`${cache.pivot}:${cache.source}`);
        if (!owner || !prect || !labels) {
          skipped++;
          continue;
        }
        const keep = cache.items?.filter((i) => i.s).flatMap((i) => labels[i.x] ?? []) ?? [];
        const all = !cache.items || keep.length >= (cache.items?.length ?? 0);
        sheet.slicers.push({ id: `sl-imp-${sheet.id}-${sheet.slicers.length + 1}`, name: d.name, caption: d.caption || cache.source, target: { kind: 'pivot', id: owner.id }, field: cache.source, selected: all ? null : keep, x: prect.x, y: prect.y, width: prect.width, height: prect.height, columns: d.columns });
        if (!all) owner.selection[cache.source] = keep;
        handled.add(sheet.id);
        continue;
      }
      const tableId = cache?.table ? slicerImport.tables.get(cache.table) : undefined;
      const table = tableId ? sheet.tables.find((t) => t.id === tableId) : undefined;
      const rect = slicerImport.frames.get(`${sheet.id}:${d.name}`);
      if (!cache || !table || !rect) {
        skipped++;
        continue;
      }
      // the file names the column by its id (1, 2, 3…) and by its name: the name is what is trusted
      const colIndex = Math.max(0, table.columns.findIndex((c) => c.name === cache.source) >= 0 ? table.columns.findIndex((c) => c.name === cache.source) : cache.column - 1);
      const field = table.columns[colIndex]?.name;
      if (!field) {
        skipped++;
        continue;
      }
      const abs = normRect(table.ref).c1 + colIndex;
      const values = table.filter?.columns[abs]?.values;
      sheet.slicers.push({ id: `sl-imp-${sheet.id}-${sheet.slicers.length + 1}`, name: d.name, caption: d.caption || field, target: { kind: 'table', id: table.id }, field, selected: values ? [...values] : null, x: rect.x, y: rect.y, width: rect.width, height: rect.height, columns: d.columns });
      handled.add(sheet.id);
    }
  }
  if (skipped) warnings.push(`${skipped} segmentación(es) no se pudieron importar (origen no reconocido).`);
  return handled;
}


function loadSheet(wb: Workbook, sheet: Sheet, doc: XNode, strings: string[], xfs: number[], dxfs: ReturnType<typeof parseDxfs>, theme: string[], date1904: boolean, warnings: string[]): void {
  const ws = doc?.worksheet ?? {};
  if (ws.sheetPr?.tabColor) {
    const c = color(ws.sheetPr.tabColor, DEFAULT_THEME);
    if (c) sheet.tabColor = c;
  }
  const view = asArray(ws.sheetViews?.sheetView)[0];
  if (view) {
    if (attr(view, 'showGridLines') === '0' || attr(view, 'showGridLines') === 'false') sheet.showGrid = false;
    if (attr(view, 'showRowColHeaders') === '0' || attr(view, 'showRowColHeaders') === 'false') sheet.showHeadings = false;
    const pane = asArray(view.pane)[0];
    if (pane && attr(pane, 'state') === 'split') {
      const x = Number(attr(pane, 'xSplit') ?? 0) > 0 ? Math.round((Number(attr(pane, 'xSplit')) - 390) / 15) : 0;
      const y = Number(attr(pane, 'ySplit') ?? 0) > 0 ? Math.round((Number(attr(pane, 'ySplit')) - 300) / 15) : 0;
      if (x > 0 || y > 0) sheet.split = { x: Math.max(0, x), y: Math.max(0, y) };
    }
    if (pane && (attr(pane, 'state') === 'frozen' || attr(pane, 'state') === 'frozenSplit')) {
      sheet.freeze = { rows: Number(attr(pane, 'ySplit') ?? 0) | 0, cols: Number(attr(pane, 'xSplit') ?? 0) | 0 };
    }
  }
  for (const col of asArray(ws.cols?.col)) {
    const min = Number(attr(col, 'min')) - 1;
    const max = Math.min(Number(attr(col, 'max')) - 1, MAX_COLS - 1, min + 1023);
    const width = attr(col, 'width');
    const hidden = attr(col, 'hidden') === '1' || attr(col, 'hidden') === 'true';
    for (let c = min; c <= max; c++) {
      if (width !== undefined) sheet.colWidths.set(c, colWidthToPx(Number(width)));
      if (hidden) sheet.hiddenCols.add(c);
      const lvl = Number(attr(col, 'outlineLevel') ?? 0) | 0;
      if (lvl > 0) (sheet.outline ??= newOutline()).cols.set(c, Math.min(lvl, 7));
    }
  }
  if (ws.sheetPr?.outlinePr !== undefined) {
    const o = (sheet.outline ??= newOutline());
    if (attr(ws.sheetPr.outlinePr, 'summaryBelow') === '0') o.summaryBelow = false;
    if (attr(ws.sheetPr.outlinePr, 'summaryRight') === '0') o.summaryRight = false;
  }

  const shared = new Map<string, SharedFormula>();
  const arrays: { anchor: number; rect: NonNullable<ReturnType<typeof parseRef>> }[] = [];

  let rowIdx = -1;
  for (const row of asArray(ws.sheetData?.row)) {
    const rAttr = attr(row, 'r');
    rowIdx = rAttr ? Number(rAttr) - 1 : rowIdx + 1;
    const ht = attr(row, 'ht');
    if (ht !== undefined && (attr(row, 'customHeight') === '1' || attr(row, 'customHeight') === 'true')) sheet.rowHeights.set(rowIdx, ptToPx(Number(ht)));
    if (attr(row, 'hidden') === '1' || attr(row, 'hidden') === 'true') sheet.hiddenRows.add(rowIdx);
    const rowLvl = Number(attr(row, 'outlineLevel') ?? 0) | 0;
    if (rowLvl > 0) (sheet.outline ??= newOutline()).rows.set(rowIdx, Math.min(rowLvl, 7));

    let colIdx = -1;
    for (const c of asArray(row.c)) {
      const ref = attr(c, 'r');
      let r = rowIdx;
      let col: number;
      if (ref) {
        const p = parseA1(ref);
        if (!p) continue;
        r = p.row;
        col = p.col;
      } else col = colIdx + 1;
      colIdx = col;

      const style = xfs[Number(attr(c, 's') ?? 0)] ?? 0;
      const t = attr(c, 't') ?? 'n';
      const vText = c.v === undefined ? undefined : textOf(c.v);
      let value: Scalar = null;
      switch (t) {
        case 's':
          value = vText === undefined ? null : (strings[Number(vText)] ?? '');
          break;
        case 'str':
          value = vText ?? '';
          break;
        case 'inlineStr':
          value = c.is ? (c.is.t !== undefined ? textOf(c.is.t) : asArray(c.is.r).map((x: XNode) => textOf(x.t)).join('')) : '';
          break;
        case 'b':
          value = vText === '1' || vText === 'true';
          break;
        case 'e':
          value = CalcError.parse(vText ?? '') ?? E.VALUE;
          break;
        case 'd': {
          const d = vText ? Date.parse(vText) : NaN;
          value = Number.isNaN(d) ? null : d / 86_400_000 + 25_569;
          break;
        }
        default:
          if (vText !== undefined && vText !== '') {
            const n = Number(vText);
            value = Number.isNaN(n) ? null : n;
          }
      }
      if (date1904 && typeof value === 'number' && isDateFormat(wb.styles.get(style).numFmt)) value += 1462;

      let formula: string | undefined;
      let cse = false;
      const f = asArray(c.f)[0];
      if (f !== undefined) {
        const ftype = attr(f, 't');
        const text = stripXlfn(textOf(f));
        try {
          if (ftype === 'dataTable') {
            const rect = parseRef(attr(f, 'ref') ?? '');
            if (rect) (sheet.dataTables ??= []).push(parseDataTable(f, rect));
          } else if (ftype === 'shared') {
            const si = attr(f, 'si') ?? '';
            if (text !== '') {
              shared.set(si, { row: r, col, ast: parseFormula(text) });
              formula = text;
            } else {
              const m = shared.get(si);
              if (m) formula = printFormula(shiftRefs(m.ast, r - m.row, col - m.col));
            }
          } else if (text !== '') {
            formula = text;
            if (ftype === 'array') {
              cse = attr(c, 'cm') === undefined; // without the dynamic-array flag it is a Ctrl+Shift+Enter formula
              const rect = parseRef(attr(f, 'ref') ?? '');
              if (rect && (rect.r2 > rect.r1 || rect.c2 > rect.c1)) arrays.push({ anchor: cellKey(r, col), rect });
            }
          }
          if (formula !== undefined) {
            const ast = parseFormula(formula);
            // table references and @ are shown in their short form, not the one stored in files
            if (/\[|SINGLE\(/.test(formula)) formula = printFormula(ast);
          }
        } catch {
          warnings.push(`Fórmula no soportada en ${sheet.name}!${ref ?? ''}: =${text}`);
          formula = undefined;
          value = E.NAME;
        }
      }
      if (value === null && formula === undefined && style === 0) continue;
      wb.loadCell(sheet.id, r, col, { value, formula, style, ...(cse && formula !== undefined ? { cse: true } : {}) });
    }
  }

  // legacy / dynamic array formulas: the other cells of the range become spill children with cached values
  for (const { anchor, rect } of arrays) {
    const h = rect.r2 - rect.r1 + 1;
    const w = rect.c2 - rect.c1 + 1;
    sheet.spills.set(anchor, { rows: h, cols: w });
    for (let i = 0; i < h; i++) {
      for (let j = 0; j < w; j++) {
        if (!i && !j) continue;
        const k = cellKey(rect.r1 + i, rect.c1 + j);
        const existing = sheet.cells.get(k);
        if (existing) existing.spillOf = anchor;
        else sheet.cells.set(k, { value: null, style: 0, spillOf: anchor });
      }
    }
  }

  for (const mc of asArray(ws.mergeCells?.mergeCell)) {
    const rect = parseRef(attr(mc, 'ref') ?? '');
    if (rect) sheet.merges.push(rect);
  }

  if (ws.scenarios !== undefined) {
    const sc = parseScenarios(ws.scenarios);
    if (sc.length) sheet.scenarios = sc;
  }

  if (ws.conditionalFormatting !== undefined) {
    const { rules, skipped } = parseConditionalFormatting(asArray(ws.conditionalFormatting), dxfs, theme, ws.extLst);
    sheet.condFormats.push(...rules);
    if (skipped.length) warnings.push(`La hoja "${sheet.name}" tiene reglas de formato condicional no soportadas (${[...new Set(skipped)].join(', ')}); se omitieron.`);
  }
  parseAudit(ws, sheet);
  if (ws.sheetProtection !== undefined) {
    const pr = parseSheetProtection(ws.sheetProtection);
    if (pr) sheet.protection = pr;
  }
  if (ws.autoFilter !== undefined) {
    const { filter, skipped } = parseAutoFilter(ws.autoFilter, dxfs);
    if (filter) {
      sheet.autoFilter = filter;
      // rows the file marks as hidden inside the filter range were hidden by the filter, not by hand
      for (const r of [...sheet.hiddenRows]) if (r > filter.range.r1 && r <= filter.range.r2) {
        sheet.hiddenRows.delete(r);
        sheet.filterHidden.add(r);
      }
    }
    if (skipped.length) warnings.push(`La hoja "${sheet.name}" tiene filtros no soportados (${[...new Set(skipped)].join(', ')}); se conservan solo los demás.`);
  }

  readPage(ws, sheet);
  if (ws.dataValidations !== undefined) sheet.validations.push(...parseValidations(ws.dataValidations));
  // extensions: sparklines and the data validations Excel keeps there (rules that point at other sheets)
  const known = new Set(['{05C60535-1F16-4fd2-B633-F4F36F0B64E0}', '{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}', '{78C0D931-6437-407d-A8EE-F0AAD7539E65}']);
  const unknown: string[] = [];
  for (const ext of asArray(ws.extLst?.ext)) {
    const uri = attr(ext, 'uri') ?? '';
    if (!known.has(uri)) unknown.push(uri);
  }
  // reglas de formato condicional de Excel 2010 que no son barras de datos (conjuntos de iconos personalizados, etc.)
  const x14Other = new Set<string>();
  for (const ext of asArray(ws.extLst?.ext))
    for (const cf of asArray(ext?.conditionalFormattings?.conditionalFormatting))
      for (const cr of asArray(cf?.cfRule)) if (attr(cr, 'type') !== 'dataBar') x14Other.add(attr(cr, 'type') ?? 'desconocido');
  if (x14Other.size) warnings.push(`La hoja "${sheet.name}" tiene reglas de formato condicional de Excel 2010 no soportadas (${[...x14Other].join(', ')}); se omitieron.`);
  if (ws.extLst !== undefined) {
    sheet.sparklines.push(...parseSparklines(ws.extLst));
    sheet.validations.push(...parseX14Validations(ws.extLst));
  }
  // slicer and pivot parts are read with the sheet's relationships; anything else in extLst is not understood
  extUnknown.set(sheet.id, unknown);
  void wb;
}

type Reader = (path: string) => Promise<XNode | undefined>;

async function relsOf(read: Reader, part: string): Promise<Map<string, string>> {
  const dir = part.split('/').slice(0, -1).join('/');
  const file = part.split('/').pop()!;
  const doc = await read(`${dir}/_rels/${file}.rels`);
  const map = new Map<string, string>();
  for (const rel of asArray(doc?.Relationships?.Relationship)) map.set(attr(rel, 'Id') ?? '', relPath(part, attr(rel, 'Target') ?? ''));
  return map;
}

interface RawRel {
  type: string;
  target: string;
  external: boolean;
  path: string;
}

async function rawRelsOf(read: Reader, part: string): Promise<Map<string, RawRel>> {
  const dir = part.split('/').slice(0, -1).join('/');
  const file = part.split('/').pop()!;
  const doc = await read(`${dir}/_rels/${file}.rels`);
  const map = new Map<string, RawRel>();
  for (const rel of asArray(doc?.Relationships?.Relationship)) {
    const target = attr(rel, 'Target') ?? '';
    map.set(attr(rel, 'Id') ?? '', { type: attr(rel, 'Type') ?? '', target, external: attr(rel, 'TargetMode') === 'External', path: relPath(part, target) });
  }
  return map;
}

const MIME_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };

/** Hyperlinks, comments, tables, pictures: the parts a worksheet refers to. */
async function loadSheetParts(
  wb: Workbook,
  sheet: Sheet,
  ws: XNode,
  sheetPart: string,
  read: Reader,
  zip: JSZip,
  persons: Map<string, string>,
  _warnings: string[],
  tableCounter: { n: number },
): Promise<void> {
  const rels = await rawRelsOf(read, sheetPart);
  if (ws.hyperlinks !== undefined) {
    const external = new Map<string, string>();
    for (const [id, r] of rels) if (r.external) external.set(id, r.target);
    sheet.hyperlinks.push(...parseHyperlinks(ws.hyperlinks, external));
  }
  // notes and conversations (threaded comments). Excel keeps a stand-in note for each conversation (author «tc={id}») for older versions: it is
  // not a note of the person, so it is dropped when the conversation is there
  let notes: ReturnType<typeof parseComments> = [];
  let threads: ReturnType<typeof parseThreaded> = [];
  for (const r of rels.values()) {
    if (r.type.endsWith('/comments')) notes = parseComments(await read(r.path));
    else if (r.type.endsWith('/threadedComment')) threads = parseThreaded(await read(r.path), persons);
    else if (r.type.endsWith('/pivotTable')) slicerImport.pivots.push({ sheet, path: r.path });
    else if (r.type.endsWith('/timeline')) {
      const list = asArray((await read(r.path))?.timelines?.timeline).map((s: XNode) => ({ name: attr(s, 'name') ?? '', cache: attr(s, 'cache') ?? '', caption: attr(s, 'caption') ?? '', columns: 1, level: Number(attr(s, 'level') ?? 2) }));
      slicerImport.defs.set(sheet.id, [...(slicerImport.defs.get(sheet.id) ?? []), ...list]);
    } else if (r.type.endsWith('/slicer')) {
      const list = asArray((await read(r.path))?.slicers?.slicer).map((s: XNode) => ({ name: attr(s, 'name') ?? '', cache: attr(s, 'cache') ?? '', caption: attr(s, 'caption') ?? '', columns: Number(attr(s, 'columnCount') ?? 1) || 1 }));
      slicerImport.defs.set(sheet.id, [...(slicerImport.defs.get(sheet.id) ?? []), ...list]);
    }
  }
  const talking = new Set(threads.map((t) => formatA1(t.row, t.col)));
  for (const c of notes) {
    if (talking.has(formatA1(c.row, c.col)) && /^tc=/.test(c.author)) continue;
    sheet.comments.push(c);
  }
  sheet.threads.push(...threads);
  for (const tp of asArray(ws.tableParts?.tablePart)) {
    const r = rels.get(attr(tp, 'id') ?? '');
    if (!r) continue;
    const tdoc = await read(r.path);
    const t = parseTable(tdoc, `t${++tableCounter.n}`);
    if (t) {
      sheet.tables.push(t);
      const xmlId = attr(tdoc?.table, 'id');
      if (xmlId) slicerImport.tables.set(xmlId, t.id);
    }
  }
  // pictures are read with the drawing (loadDrawing)
  void wb;
  void zip;
}

/** Charts anchored in the sheet's drawing; other drawing objects are reported as unsupported. */
export async function loadDrawing(wb: Workbook, sheet: Sheet, drawingRef: XNode, sheetPart: string, read: Reader, zip: JSZip, warnings: string[], theme: string[], chartNames: Map<string, string> = new Map()): Promise<void> {
  const rels = await relsOf(read, sheetPart);
  const drawingPath = rels.get(attr(drawingRef, 'id') ?? '');
  if (!drawingPath) return;
  let drawing = await read(drawingPath);
  // las ecuaciones (`a14:m`) se leen del texto del dibujo: el análisis por objetos pierde el orden de sus partes
  const mathRaw: string[] = [];
  const rawXml = zip.file(drawingPath) ? await zip.file(drawingPath)!.async('string') : '';
  if (rawXml.includes('<a14:m')) {
    drawing = parser.parse(rawXml.replace(/<a14:m>([\s\S]*?)<\/a14:m>/g, (_m, inner: string) => `<a14:m nova="${mathRaw.push(inner.trim()) - 1}"/>`));
  }
  const drawingRels = await relsOf(read, drawingPath);
  const anchors = [...asArray(drawing?.wsDr?.twoCellAnchor), ...asArray(drawing?.wsDr?.oneCellAnchor), ...asArray(drawing?.wsDr?.absoluteAnchor)];
  let skippedPictures = 0;
  let unsupportedShapes = 0;
  let n = 0;
  let p = 0;
  let s = 0;
  let g = 0;
  for (const a of anchors) {
    const frame = a.graphicFrame ?? asArray(a.AlternateContent?.Choice)[0]?.graphicFrame;
    const slicerRef = frame?.graphic?.graphicData?.slicer ?? frame?.graphic?.graphicData?.timeslicer;
    if (slicerRef !== undefined) {
      const where = anchorToRect(sheet, a);
      const nm = attr(slicerRef, 'name');
      if (where && nm) slicerImport.frames.set(`${sheet.id}:${nm}`, where);
      continue;
    }
    const chartRef = frame?.graphic?.graphicData?.chart;
    if (!chartRef && a.grpSp !== undefined) {
      const frame = anchorToRect(sheet, a);
      if (frame) {
        const members = parseGroup(a.grpSp, frame, theme);
        const gid = `grp-imp-${sheet.id}-${++g}`;
        for (const m of members) {
          sheet.shapes.push({ ...m.shape, id: `shape-imp-${sheet.id}-${++s}`, ...m.rect, ...(members.length > 1 ? { group: gid } : {}) });
          if (m.unsupported) unsupportedShapes++;
        }
      }
      continue;
    }
    if (!chartRef && a.AlternateContent !== undefined && mathRaw.length) {
      const eq = parseMathAnchor(a, mathRaw, theme);
      const rect = anchorToRect(sheet, a);
      if (eq && rect) {
        const path = eq.embed ? drawingRels.get(eq.embed) : undefined;
        const file = path ? zip.file(path) : null;
        const mime = MIME_BY_EXT[(path ?? '').split('.').pop()!.toLowerCase()];
        const fallback = file && mime ? wb.addMedia(mime, await file.async('uint8array')) : undefined;
        sheet.shapes.push({ ...eq.shape, ...(fallback && eq.shape.math ? { math: { ...eq.shape.math, fallback } } : {}), id: `shape-imp-${sheet.id}-${++s}`, ...rect });
        continue;
      }
    }
    if (!chartRef && (a.sp !== undefined || a.cxnSp !== undefined)) {
      const parsed = parseShape(a, theme);
      const rect = anchorToRect(sheet, a);
      if (parsed && rect) {
        sheet.shapes.push({ ...parsed.shape, id: `shape-imp-${sheet.id}-${++s}`, ...rect });
        if (parsed.unsupported) unsupportedShapes++;
      }
      continue;
    }
    const dgm = frame?.graphic?.graphicData?.relIds;
    if (!chartRef && dgm !== undefined) {
      const rect = anchorToRect(sheet, a);
      const text = async (id: string | undefined): Promise<string | undefined> => {
        const path = id ? drawingRels.get(id) : undefined;
        return path ? await zip.file(path)?.async('string') : undefined;
      };
      const data = await text(attr(dgm, 'dm'));
      const layout = await text(attr(dgm, 'lo'));
      const style = await text(attr(dgm, 'qs'));
      const colors = await text(attr(dgm, 'cs'));
      if (!rect || !data || !layout || !style || !colors) {
        warnings.push(`Un SmartArt de "${sheet.name}" está incompleto y no se importó.`);
        continue;
      }
      const parts: SmartArtParts = { data, layout, style, colors };
      try {
        const drawing = await text(drawingRelId(parseDataModel(data)));
        if (drawing) parts.drawing = drawing;
      } catch {
        warnings.push(`Un SmartArt de "${sheet.name}" tiene datos que Nova Calc no entiende y no se importó.`);
        continue;
      }
      const svg = drawingSvg(partsShapes(parts), rect.width * 0.75, rect.height * 0.75, { width: rect.width, height: rect.height });
      const cNv = frame?.nvGraphicFramePr?.cNvPr;
      sheet.images.push({ id: `img-imp-${sheet.id}-${++p}`, media: wb.addMedia('image/svg+xml', new TextEncoder().encode(svg)), name: attr(cNv, 'name'), alt: attr(cNv, 'descr'), ...rect, smartart: parts });
      if (!parts.drawing) warnings.push(`Un SmartArt de "${sheet.name}" no trae su dibujo guardado y aparece vacío hasta que se edite.`);
      continue;
    }
    if (!chartRef) {
      if (a.pic !== undefined) {
        const embed = attr(a.pic.blipFill?.blip, 'embed');
        const path = embed ? drawingRels.get(embed) : undefined;
        const file = path ? zip.file(path) : null;
        const mime = MIME_BY_EXT[(path ?? '').split('.').pop()!.toLowerCase()];
        let rect = anchorToRect(sheet, a);
        if (rect) {
          // a turned picture is anchored by the box it covers; the box before turning is `a:xfrm`'s `ext`, around the same centre
          const xf = a.pic.spPr?.xfrm;
          const rot = ((Number(attr(xf, 'rot') ?? 0) || 0) / 60000) % 360;
          const ew = Number(attr(xf?.ext, 'cx') ?? 0) / 9525;
          const eh = Number(attr(xf?.ext, 'cy') ?? 0) / 9525;
          if (Math.abs(rot) > 0.05 && ew > 0 && eh > 0) rect = { x: rect.x + rect.width / 2 - ew / 2, y: rect.y + rect.height / 2 - eh / 2, width: ew, height: eh };
        }
        if (file && mime && rect) {
          const data = await file.async('uint8array');
          const cNv = a.pic.nvPicPr?.cNvPr;
          const originals = await pictureOriginals(zip, wb);
          const made = originals.get(path!.split('/').pop()!);
          // an SVG hung from the picture (`asvg:svgBlip`, an icon): the SVG is kept next to the PNG
          const exts = asArray(a.pic.blipFill?.blip?.extLst?.ext);
          const svgEmbed = exts.map((e) => attr(e?.svgBlip, 'embed')).find(Boolean);
          const svgPath = svgEmbed ? drawingRels.get(svgEmbed) : undefined;
          const svgFile = svgPath && /\.svg$/i.test(svgPath) ? zip.file(svgPath) : null;
          const svg = svgFile ? wb.addMedia('image/svg+xml', await svgFile.async('uint8array')) : undefined;
          sheet.images.push({ id: `img-imp-${sheet.id}-${++p}`, media: wb.addMedia(mime, data), ...(svg ? { svg } : {}), name: attr(cNv, 'name'), alt: attr(cNv, 'descr'), ...rect, ...(made ? { orig: made.orig, edits: made.edits } : {}), ...pictureFrame(a) });
        } else skippedPictures++;
      }
      continue;
    }
    const chartPath = drawingRels.get(attr(chartRef, 'id') ?? '');
    const rect = anchorToRect(sheet, a);
    if (!chartPath || !rect) continue;
    const doc = await read(chartPath);
    const parsed = doc?.chartSpace?.chartData !== undefined ? parseChartEx(doc) : parseChart(doc, theme);
    if ('skip' in parsed) {
      warnings.push(`Un gráfico de "${sheet.name}" no se importó: ${parsed.skip}.`);
      continue;
    }
    // los nombres ocultos `_xlchart.*` de los gráficos de Office 2016 se sustituyen por el rango que nombran
    const unname = (t: string | undefined) => (t && chartNames.has(t) ? chartNames.get(t) : t);
    const def = { ...parsed.def, series: parsed.def.series.map((sr) => ({ ...sr, values: unname(sr.values) ?? sr.values, categories: unname(sr.categories), nameRef: unname(sr.nameRef) })) };
    // el XML original se guarda para escribirlo de vuelta con los cambios fusionados (salvo los de Office 2016 con nombres ocultos)
    const rawXml = chartNames.size && /_xlchart\./.test(JSON.stringify(doc)) ? undefined : await zip.file(chartPath)?.async('string');
    sheet.charts.push({ ...def, ...(rawXml ? { rawXml } : {}), id: `chart-imp-${sheet.id}-${++n}`, ...rect });
  }
  if (unsupportedShapes) warnings.push(`La hoja "${sheet.name}" tiene ${unsupportedShapes} forma(s) con una geometría que Nova Calc no dibuja (estrellas, llamadas, etc.): se importaron como rectángulos.`);
  if (skippedPictures) warnings.push(`La hoja "${sheet.name}" tiene ${skippedPictures} imagen(es) en un formato que no se puede importar (por ejemplo vectorial).`);
}

function rectsOfText(text: string): Rect[] {
  const out: Rect[] = [];
  let node;
  try {
    node = parseFormula(text);
  } catch {
    return out;
  }
  const visit = (n: ReturnType<typeof parseFormula>) => {
    if (n.t === 'ref') out.push({ r1: n.a.row, c1: n.a.col, r2: n.a.row, c2: n.a.col });
    else if (n.t === 'range') out.push({ r1: Math.min(n.a.row, n.b.row), c1: Math.min(n.a.col, n.b.col), r2: Math.max(n.a.row, n.b.row), c2: Math.max(n.a.col, n.b.col) });
    else if (n.t === 'union') n.parts.forEach(visit);
  };
  visit(node);
  return out;
}

function readPrintArea(sheet: Sheet, text: string): void {
  sheet.print.areas = rectsOfText(text.includes(',') ? `(${text})` : text).filter((r) => r.r2 < 1_048_575 || r.c2 < 16_383);
}

function readPrintTitles(sheet: Sheet, text: string): void {
  let node;
  try {
    node = parseFormula(text.includes(',') ? `(${text})` : text);
  } catch {
    return;
  }
  const parts = node.t === 'union' ? node.parts : [node];
  for (const p of parts) {
    if (p.t !== 'range') continue;
    if (p.whole === 'row') sheet.print.titleRows = { r1: p.a.row, r2: p.b.row };
    else if (p.whole === 'col') sheet.print.titleCols = { c1: p.a.col, c2: p.b.col };
  }
}

/** Read an .xlsx workbook. Cached values are kept; call `workbook.recalcAll()` to recompute. */
/** The originals and edits Nova keeps of its edited pictures (`customXml/novaPictures1.xml`), by the name of the media file that shows them. */
const originalsCache = new WeakMap<JSZip, Promise<Map<string, { orig: string; edits: unknown }>>>();
function pictureOriginals(zip: JSZip, wb: Workbook): Promise<Map<string, { orig: string; edits: unknown }>> {
  let p = originalsCache.get(zip);
  if (!p) {
    p = (async () => {
      const out = new Map<string, { orig: string; edits: unknown }>();
      const part = zip.file('customXml/novaPictures1.xml');
      const xml = part ? await part.async('string') : '';
      const m = xml.includes('urn:suitenova:pictures:1') ? /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(xml.replace(/\]\]\]\]><!\[CDATA\[>/g, ']]>')) : null;
      if (!m) return out;
      try {
        const index = JSON.parse(m[1]!) as Record<string, { file: string; edits: unknown }>;
        for (const [name, v] of Object.entries(index)) {
          const f = zip.file(`customXml/media/${v.file}`);
          const mime = MIME_BY_EXT[v.file.split('.').pop()!.toLowerCase()];
          if (f && mime) out.set(name, { orig: wb.addMedia(mime, await f.async('uint8array')), edits: v.edits });
        }
      } catch {
        /* the pictures stay as they are */
      }
      return out;
    })();
    originalsCache.set(zip, p);
  }
  return p;
}

/** Crop, shape, outline, shadow, rotation, flips and the way a picture follows the cells, as the model keeps them. */
function pictureFrame(a: XNode): Partial<SheetImage> {
  const out: Partial<SheetImage> = {};
  const pic = a.pic;
  const src = pic?.blipFill?.srcRect;
  if (src) {
    const v = (k: string) => Math.max(0, Number(attr(src, k) ?? 0) || 0);
    const crop = { l: v('l'), t: v('t'), r: v('r'), b: v('b') };
    if (crop.l || crop.t || crop.r || crop.b) out.crop = crop;
  }
  const sp = pic?.spPr;
  const prst = attr(sp?.prstGeom, 'prst');
  if (prst && prst !== 'rect') out.shape = prst;
  const rot = ((((Number(attr(sp?.xfrm, 'rot') ?? 0) || 0) / 60000) % 360) + 360) % 360;
  if (rot > 0.05) out.rotation = Math.round(rot * 10) / 10;
  if (attr(sp?.xfrm, 'flipH') === '1') out.flipH = true;
  if (attr(sp?.xfrm, 'flipV') === '1') out.flipV = true;
  const ln = sp?.ln;
  const lc = attr(ln?.solidFill?.srgbClr, 'val');
  if (ln && !ln.noFill && lc) {
    const dash = { dash: 'dash', sysDash: 'dash', sysDot: 'dot', dot: 'dot', dashDot: 'dashdot', sysDashDot: 'dashdot' }[String(attr(ln.prstDash, 'val'))] as 'dash' | 'dot' | 'dashdot' | undefined;
    out.border = { color: `#${lc.toLowerCase()}`, width: Math.round(((Number(attr(ln, 'w') ?? 12700) || 12700) / 12700) * 100) / 100, ...(dash ? { dash } : {}) };
  }
  const sh = sp?.effectLst?.outerShdw;
  if (sh) {
    const c = attr(sh.srgbClr, 'val');
    const al = attr(sh.srgbClr?.alpha, 'val');
    out.shadow = { color: c ? `#${c.toLowerCase()}` : '#000000', blur: (Number(attr(sh, 'blurRad') ?? 0) || 0) / 12700, dist: (Number(attr(sh, 'dist') ?? 0) || 0) / 12700, angle: (Number(attr(sh, 'dir') ?? 0) || 0) / 60000, alpha: al ? Number(al) / 100000 : 1 };
  }
  const edit = attr(a, 'editAs');
  out.anchor = edit === 'absolute' ? 'absolute' : edit === 'oneCell' ? 'oneCell' : a.from && a.to ? 'twoCell' : 'oneCell';
  return out;
}

export async function readXlsx(data: Uint8Array | ArrayBuffer): Promise<ReadResult> {
  const zip = await JSZip.loadAsync(data);
  const read = async (path: string): Promise<XNode | undefined> => {
    const f = zip.file(path);
    if (!f) return undefined;
    return parser.parse(await f.async('string'));
  };

  const warnings: string[] = [];
  slicerImport.defs.clear();
  slicerImport.frames.clear();
  slicerImport.tables.clear();
  slicerImport.pivots = [];
  slicerImport.pivotItems.clear();
  const rootRels = await read('_rels/.rels');
  let wbPath = 'xl/workbook.xml';
  for (const rel of asArray(rootRels?.Relationships?.Relationship)) {
    if (String(attr(rel, 'Type')).endsWith('/officeDocument')) wbPath = (attr(rel, 'Target') ?? '').replace(/^\//, '');
  }
  const wbDoc = await read(wbPath);
  if (!wbDoc?.workbook) throw new Error('El archivo no es un libro de Excel válido (falta xl/workbook.xml).');
  const rels = new Map<string, string>();
  const relsDoc = await read(relPath(wbPath, `_rels/${wbPath.split('/').pop()}.rels`));
  for (const rel of asArray(relsDoc?.Relationships?.Relationship)) rels.set(attr(rel, 'Id') ?? '', relPath(wbPath, attr(rel, 'Target') ?? ''));

  // theme colours
  let theme = DEFAULT_THEME;
  const themePath = [...rels.values()].find((p) => /theme\/theme\d*\.xml$/.test(p));
  if (themePath) {
    const th = await read(themePath);
    const scheme = th?.theme?.themeElements?.clrScheme;
    if (scheme) {
      const pick = (k: string): string | undefined => {
        const n = scheme[k];
        return attr(n?.srgbClr, 'val') ?? attr(n?.sysClr, 'lastClr');
      };
      const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
      theme = order.map((k, i) => pick(k) ?? DEFAULT_THEME[i]!);
    }
  }

  // people named in threaded comments
  const persons = new Map<string, string>();
  const personPath = [...(await rawRelsOf(read, wbPath)).values()].find((r) => r.type.endsWith('/person'))?.path;
  if (personPath) for (const p of asArray((await read(personPath))?.personList?.person)) persons.set(attr(p, 'id') ?? '', attr(p, 'displayName') ?? '');

  const wb = new Workbook();
  if (themePath) {
    const raw = zip.file(themePath);
    if (raw) {
      try {
        wb.theme = readThemeXml(await raw.async('string'));
      } catch {
        wb.theme = officeTheme();
      }
    }
  }
  const stylesPath = [...rels.values()].find((p) => p.endsWith('styles.xml')) ?? 'xl/styles.xml';
  const { xfs, dxfs } = loadStyles(wb, await read(stylesPath), theme);
  const ssPath = [...rels.values()].find((p) => p.endsWith('sharedStrings.xml')) ?? 'xl/sharedStrings.xml';
  const strings = loadSharedStrings(await read(ssPath));
  const date1904 = attr(wbDoc.workbook.workbookPr, 'date1904') === '1' || attr(wbDoc.workbook.workbookPr, 'date1904') === 'true';

  const wbProt = parseWorkbookProtection(wbDoc.workbook.workbookProtection);
  const calcPr = wbDoc.workbook.calcPr;
  if (calcPr !== undefined) {
    const mode = attr(calcPr, 'calcMode');
    const iterate = attr(calcPr, 'iterate');
    wb.calc = {
      mode: mode === 'manual' ? 'manual' : mode === 'autoNoTable' ? 'autoNoTable' : 'auto',
      iterate: iterate === '1' || iterate === 'true',
      maxIterations: Number(attr(calcPr, 'iterateCount') ?? 100) || 100,
      maxChange: Number(attr(calcPr, 'iterateDelta') ?? 0.001) || 0.001,
      ...(attr(calcPr, 'refMode') === 'R1C1' ? { r1c1: true } : {}),
    };
  }
  if (wbProt) wb.protection = wbProt;

  const sheetDefs = asArray(wbDoc.workbook.sheets?.sheet);
  // Excel guarda las fórmulas de los gráficos de Office 2016 como nombres ocultos («_xlchart.v1.2» = Hoja1!$B$2:$B$6)
  const chartNames = new Map<string, string>();
  for (const dn of asArray(wbDoc.workbook.definedNames?.definedName)) {
    const nm = attr(dn, 'name') ?? '';
    if (nm.startsWith('_xlchart.')) chartNames.set(nm, stripXlfn(textOf(dn)));
  }
  const sheetByIndex: Sheet[] = [];
  const tableCounter = { n: 0 };
  let first = true;
  for (const def of sheetDefs) {
    const name = attr(def, 'name') ?? `Hoja${wb.sheets.length + 1}`;
    const target = rels.get(attr(def, 'id') ?? '');
    const sheet = first ? wb.sheets[0]! : wb.addSheet(name);
    if (first) wb.renameSheet(sheet.id, name);
    first = false;
    const vis = attr(def, 'state');
    if (vis === 'hidden' || vis === 'veryHidden') sheet.state = vis;
    if (!target) {
      warnings.push(`No se encontró el contenido de la hoja "${name}".`);
      continue;
    }
    const wsDoc = await read(target);
    loadSheet(wb, sheet, wsDoc, strings, xfs, dxfs, theme, date1904, warnings);
    await loadSheetParts(wb, sheet, wsDoc?.worksheet ?? {}, target, read, zip, persons, warnings, tableCounter);
    if (wsDoc?.worksheet?.drawing) await loadDrawing(wb, sheet, wsDoc.worksheet.drawing, target, read, zip, warnings, theme, chartNames);
    const unknown = extUnknown.get(sheet.id) ?? [];
    const labelOf = (uri: string) =>
      uri === '{A8765BA9-456A-4dab-B4F3-ACF838C121DE}' || uri === '{3A4CF648-6AED-40f4-86FF-DC5316D8AED3}' ? 'segmentaciones' : uri === '{78C0D931-6437-407d-A8EE-F0AAD7539E65}' ? 'formatos condicionales de Excel 2010 (barras de datos con eje, conjuntos de iconos extra)' : 'extensiones de Excel';
    for (const label of new Set(unknown.map(labelOf).filter((l) => l !== 'segmentaciones'))) warnings.push(`La hoja "${sheet.name}" contiene ${label}, que no se importan.`);
    sheetByIndex.push(sheet);
  }

  await importPivotTables(wbDoc, read, wbPath, warnings);
  await importTableSlicers(sheetByIndex, read, wbPath, warnings);

  for (const dn of asArray(wbDoc.workbook.definedNames?.definedName)) {
    const name = attr(dn, 'name') ?? '';
    const local = attr(dn, 'localSheetId');
    const scope = local === undefined ? undefined : sheetByIndex[Number(local)];
    const text = stripXlfn(textOf(dn));
    if (name === '_xlnm.Print_Area' && scope) {
      readPrintArea(scope, text);
      continue;
    }
    if (name === '_xlnm.Print_Titles' && scope) {
      readPrintTitles(scope, text);
      continue;
    }
    if (name.startsWith('_xlnm') || attr(dn, 'hidden') === '1') continue;
    if (local !== undefined && !scope) continue;
    try {
      const def = { name, text, ast: parseFormula(text) };
      if (scope) scope.names.set(name.toLowerCase(), def);
      else wb.names.set(name.toLowerCase(), def);
    } catch {
      warnings.push(`Nombre definido no soportado: ${name}`);
    }
  }

  // what the suite itself stored for things a workbook has no place for
  let custom: string | undefined;
  for (const r of (await rawRelsOf(read, wbPath)).values()) {
    if (!r.type.endsWith('/customXml')) continue;
    const doc = await read(r.path);
    const t = doc?.suitenova;
    if (t !== undefined) custom = textOf(t);
  }

  if (custom) applySuitePart(wb, custom, warnings);
  wb.rebuildDependencies();
  return { workbook: wb, warnings, custom };
}
