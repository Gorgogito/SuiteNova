import { ymdFromSerial, cellKey, levelOf, maxLevel, outlineGroups } from '@suitenova/calc-engine';
import { nativePivot, pivotParts } from './pivot-write';
import { dataTableFormula, scenariosXml } from './whatif-io';
import { auditXml } from './audit-io';
import {
  BUILTIN_FORMATS,
  CalcError,
  MAX_COLS,
  chartSource,
  formatA1,
  formatRect,
  keyCol,
  keyRow,
  type Border,
  type ChartDef,
  type Scalar,
  type Sheet,
  type Style,
  shapeAccent,
  type Workbook,
} from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { CT_CHARTEX, CT_CHARTEX_COLORS, CT_CHARTEX_STYLE, REL_CHARTEX, REL_CHARTEX_COLORS, REL_CHARTEX_STYLE, chartExColorsXml, chartExStyleXml, chartExXml, chartXml, dmlParser, isExType, parseChart, parseChartEx, rewriteChart } from '@suitenova/chart-core';
import { drawingXml, type DrawingItem } from './charts-io';
import { PART_TYPES, parseDataModel, setDrawingRelId, writeDataModel } from '@suitenova/smartart-core';
import { commentsXml, guidOf, hyperlinksXml, pageXml, personsXml, printNames, REL_PERSON, REL_THREADED, sparklinesExtXml, tableXml, threadedXml, validationsXml, vmlXml } from './objects-io';
import { toFileFormula } from './fileformula';
import { quoteSheetName } from './sheetname';
import { buildSuitePart } from './suite-part';
import { autoFilterXml, cfExtXml, cfRuleXml, dxfXml } from './filter-cf-io';
import { sheetProtectionXml, workbookProtectionXml } from './protect-io';
import { escapeXml } from './xml';
import { themeRefAttrs } from './colors';
import { writeThemeXml, type ColorRef } from '@suitenova/theme-core';

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const hex = (c: string | undefined): string | undefined => (c ? `FF${c.replace('#', '').toUpperCase()}` : undefined);
const colWidthFromPx = (px: number) => Math.max(0, Math.round(((px - 5) / 7) * 100) / 100);
const pxToPt = (px: number) => Math.round(((px * 72) / 96) * 100) / 100;

class StyleBuilder {
  fonts: string[] = [];
  fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  borders: string[] = [];
  numFmts = new Map<string, number>();
  xfs: string[] = [];
  private idx = new Map<string, number>();
  private fontIdx = new Map<string, number>();
  private fillIdx = new Map<string, number>();
  private borderIdx = new Map<string, number>();
  private nextFmt = 164;
  dxfs: string[] = [];
  private dxfIdx = new Map<string, number>();
  private builtin = new Map<string, number>();

  constructor(private wb: Workbook) {
    for (const [id, code] of Object.entries(BUILTIN_FORMATS)) {
      const n = Number(id);
      if (n !== 14 && n < 50 && !this.builtin.has(code)) this.builtin.set(code, n);
    }
    this.fontXml({});
    this.borderXml({});
    this.xfFor(0);
  }

  private fontXml(st: Style): number {
    const df = this.wb.defaultFont;
    const xml =
      '<font>' +
      (st.bold ? '<b/>' : '') +
      (st.italic ? '<i/>' : '') +
      (st.strike ? '<strike/>' : '') +
      (st.underline ? '<u/>' : '') +
      `<sz val="${st.fontSize ?? df.size}"/>` +
      (st.colorRef ? `<color${themeRefAttrs(st.colorRef)}/>` : st.color ? `<color rgb="${hex(st.color)}"/>` : '<color theme="1"/>') +
      `<name val="${escapeXml(st.fontName ?? df.name)}"/><family val="2"/>` +
      (st.fontTheme ? `<scheme val="${st.fontTheme}"/>` : !st.fontName && this.wb.defaultFontThemed ? '<scheme val="minor"/>' : '') +
      '</font>';
    let i = this.fontIdx.get(xml);
    if (i === undefined) {
      i = this.fonts.length;
      this.fonts.push(xml);
      this.fontIdx.set(xml, i);
    }
    return i;
  }

  private fillXml(bg: string | undefined, ref?: ColorRef): number {
    if (!bg) return 0;
    const xml = `<fill><patternFill patternType="solid"><fgColor ${ref ? themeRefAttrs(ref).trim() : `rgb="${hex(bg)}"`}/><bgColor indexed="64"/></patternFill></fill>`;
    let i = this.fillIdx.get(xml);
    if (i === undefined) {
      i = this.fills.length;
      this.fills.push(xml);
      this.fillIdx.set(xml, i);
    }
    return i;
  }

  private borderXml(st: Style): number {
    const side = (tag: string, b: Border | undefined) => (b ? `<${tag} style="${b.style}"><color ${b.ref ? themeRefAttrs(b.ref).trim() : b.color ? `rgb="${hex(b.color)}"` : 'auto="1"'}/></${tag}>` : `<${tag}/>`);
    const xml = `<border>${side('left', st.left)}${side('right', st.right)}${side('top', st.top)}${side('bottom', st.bottom)}<diagonal/></border>`;
    let i = this.borderIdx.get(xml);
    if (i === undefined) {
      i = this.borders.length;
      this.borders.push(xml);
      this.borderIdx.set(xml, i);
    }
    return i;
  }

  private numFmtId(code: string | undefined): number {
    if (!code || code === 'General') return 0;
    const b = this.builtin.get(code);
    if (b !== undefined) return b;
    let id = this.numFmts.get(code);
    if (id === undefined) {
      id = this.nextFmt++;
      this.numFmts.set(code, id);
    }
    return id;
  }

  /** Index of a differential format given as XML (for colour filters on «no fill»). */
  dxfRaw(xml: string): number {
    let i = this.dxfIdx.get(xml);
    if (i === undefined) {
      i = this.dxfs.length;
      this.dxfs.push(xml);
      this.dxfIdx.set(xml, i);
    }
    return i;
  }

  /** Index of a differential format (conditional formatting) in styles.xml. */
  dxfFor(f: Parameters<typeof dxfXml>[0]): number {
    const xml = dxfXml(f, f.numFmt ? this.numFmtId(f.numFmt) : undefined);
    let i = this.dxfIdx.get(xml);
    if (i === undefined) {
      i = this.dxfs.length;
      this.dxfs.push(xml);
      this.dxfIdx.set(xml, i);
    }
    return i;
  }

  /** xf index for an engine style id. */
  xfFor(styleId: number): number {
    const cached = this.idx.get(String(styleId));
    if (cached !== undefined) return cached;
    const st = this.wb.styles.get(styleId);
    const font = this.fontXml(st);
    const fill = this.fillXml(st.bg, st.bgRef);
    const border = this.borderXml(st);
    const fmt = this.numFmtId(st.numFmt);
    const hasAlign = st.hAlign || st.vAlign || st.wrap || st.indent || st.rotation;
    const textRotation = st.rotation === undefined || st.rotation === 0 ? '' : st.rotation === 255 ? ' textRotation="255"' : ` textRotation="${st.rotation > 0 ? st.rotation : 90 - st.rotation}"`;
    const align = hasAlign
      ? `<alignment${st.hAlign ? ` horizontal="${st.hAlign}"` : ''}${st.vAlign ? ` vertical="${st.vAlign === 'middle' ? 'center' : st.vAlign}"` : ''}${st.wrap ? ' wrapText="1"' : ''}${st.indent ? ` indent="${st.indent}"` : ''}${textRotation}/>`
      : '';
    const prot = st.locked === false || st.hidden ? `<protection locked="${st.locked === false ? 0 : 1}"${st.hidden ? ' hidden="1"' : ''}/>` : '';
    const inner = align + prot;
    const xml = `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${hasAlign ? ' applyAlignment="1"' : ''}${prot ? ' applyProtection="1"' : ''}${inner ? '>' + inner + '</xf>' : '/>'}`;
    const i = this.xfs.length;
    this.xfs.push(xml);
    this.idx.set(String(styleId), i);
    return i;
  }

  toXml(): string {
    const fmts = [...this.numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`).join('');
    return (
      XML_HEAD +
      `<styleSheet xmlns="${NS_MAIN}">` +
      (fmts ? `<numFmts count="${this.numFmts.size}">${fmts}</numFmts>` : '') +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      (this.dxfs.length ? `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` : '') +
      '</styleSheet>'
    );
  }
}

class StringTable {
  private map = new Map<string, number>();
  list: string[] = [];
  count = 0;
  index(s: string): number {
    this.count++;
    let i = this.map.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(s);
      this.map.set(s, i);
    }
    return i;
  }
  toXml(): string {
    const items = this.list.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('');
    return `${XML_HEAD}<sst xmlns="${NS_MAIN}" count="${this.count}" uniqueCount="${this.list.length}">${items}</sst>`;
  }
}

interface WriteState {
  wb: Workbook;
  styles: StyleBuilder;
  strings: StringTable;
  usesDynamicArrays: boolean;
}

/** La parte de un gráfico: nueva, o la original con los cambios fusionados si el gráfico vino de otro programa. */
function chartPartXml(c: ChartDef, wb: Workbook, sheetId: number, ex: boolean): string {
  const src = chartSource(wb, sheetId);
  if (!c.rawXml) return ex ? chartExXml(c, src) : chartXml(c, src);
  const doc = dmlParser.parse(c.rawXml);
  const wasEx = doc?.chartSpace?.chartData !== undefined;
  const before = wasEx ? parseChartEx(doc) : parseChart(doc);
  if (wasEx !== ex || 'skip' in before) return ex ? chartExXml(c, src) : chartXml(c, src);
  const merged = rewriteChart(c.rawXml, { spec: before.def, src }, { spec: c, src }, ex);
  // las partes que el original enlazaba (formas del gráfico, libro externo) no se llevan al libro nuevo
  return merged.replace(/<c:userShapes[^>]*\/>/g, '').replace(/<c:externalData[^>]*>[\s\S]*?<\/c:externalData>/g, '');
}

function numText(n: number): string {
  return Number.isFinite(n) ? String(n) : '0';
}

interface SheetParts {
  drawingRId?: string;
  legacyRId?: string;
  tableRIds: string[];
  /** Register an external address; returns the relationship id. */
  externalRel: (url: string) => string;
  /** Extra extension elements (slicer lists…). */
  extra: string;
}

function sheetXml(st: WriteState, sheet: Sheet, parts: SheetParts): string {
  const { styles, strings } = st;
  const keys = [...sheet.cells.keys()].sort((a, b) => a - b);
  const rows: string[] = [];
  // rows that only carry a height or hidden flag still need a <row> element
  const layoutRows = new Set<number>([...sheet.rowHeights.keys(), ...sheet.hiddenRows, ...sheet.filterHidden, ...(sheet.outline?.rows.keys() ?? [])]);
  const collapsedRows = new Set(outlineGroups(sheet, 'row').filter((g) => g.collapsed && g.summary >= 0).map((g) => g.summary));
  const collapsedCols = new Set(outlineGroups(sheet, 'col').filter((g) => g.collapsed && g.summary >= 0).map((g) => g.summary));
  const dataTableAt = new Map<number, NonNullable<Sheet['dataTables']>[number]>((sheet.dataTables ?? []).map((d) => [cellKey(d.ref.r1, d.ref.c1), d]));
  const byRow = new Map<number, string[]>();
  let maxR = 0;
  let maxC = 0;
  for (const k of keys) {
    const c = sheet.cells.get(k)!;
    const r = keyRow(k);
    const col = keyCol(k);
    let cells = byRow.get(r);
    if (!cells) byRow.set(r, (cells = []));
    maxR = Math.max(maxR, r);
    maxC = Math.max(maxC, col);
    const ref = formatA1(r, col);
    const s = styles.xfFor(c.style);
    const sAttr = s ? ` s="${s}"` : '';
    const v: Scalar = c.value;
    let t = '';
    let vXml = '';
    if (v instanceof CalcError) {
      t = ' t="e"';
      vXml = `<v>${v.code}</v>`;
    } else if (typeof v === 'string') {
      if (c.formula) {
        t = ' t="str"';
        vXml = `<v>${escapeXml(v)}</v>`;
      } else {
        t = ' t="s"';
        vXml = `<v>${strings.index(v)}</v>`;
      }
    } else if (typeof v === 'boolean') {
      t = ' t="b"';
      vXml = `<v>${v ? 1 : 0}</v>`;
    } else if (typeof v === 'number') {
      vXml = `<v>${numText(v)}</v>`;
    }
    if (c.formula) {
      const ext = sheet.spills.get(k);
      const text = escapeXml(toFileFormula(c.formula.text, st.wb.tableContaining(sheet.id, r, col)?.table.name));
      if (c.formula.cse) {
        // legacy array formula: t="array" over its range, without the dynamic-array metadata
        const refCse = ext ? formatRect({ r1: r, c1: col, r2: r + ext.rows - 1, c2: col + ext.cols - 1 }) : ref;
        cells.push(`<c r="${ref}"${sAttr}${t}><f t="array" ref="${refCse}">${text}</f>${vXml}</c>`);
      } else if (ext && (ext.rows > 1 || ext.cols > 1)) {
        st.usesDynamicArrays = true;
        const ref2 = formatRect({ r1: r, c1: col, r2: r + ext.rows - 1, c2: col + ext.cols - 1 });
        cells.push(`<c r="${ref}"${sAttr}${t} cm="1"><f t="array" ref="${ref2}">${text}</f>${vXml}</c>`);
      } else {
        cells.push(`<c r="${ref}"${sAttr}${t}><f>${text}</f>${vXml}</c>`);
      }
    } else if (dataTableAt.has(k)) {
      cells.push(`<c r="${ref}"${sAttr}${t}>${dataTableFormula(dataTableAt.get(k)!)}${vXml}</c>`);
    } else if (vXml || s) {
      cells.push(`<c r="${ref}"${sAttr}${t}>${vXml}</c>`);
    }
  }
  for (const r of layoutRows) if (!byRow.has(r)) byRow.set(r, []);
  for (const r of [...byRow.keys()].sort((a, b) => a - b)) {
    const h = sheet.rowHeights.get(r);
    const hidden = sheet.hiddenRows.has(r) || sheet.filterHidden.has(r);
    const lvl = levelOf(sheet, 'row', r);
    rows.push(`<row r="${r + 1}"${h ? ` ht="${pxToPt(h)}" customHeight="1"` : ''}${hidden ? ' hidden="1"' : ''}${lvl ? ` outlineLevel="${lvl}"` : ''}${collapsedRows.has(r) ? ' collapsed="1"' : ''}>${byRow.get(r)!.join('')}</row>`);
  }

  // column widths, grouping equal neighbours
  const cols: string[] = [];
  const colKeys = new Set<number>([...sheet.colWidths.keys(), ...sheet.hiddenCols, ...(sheet.outline?.cols.keys() ?? []), ...collapsedCols]);
  const sorted = [...colKeys].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; ) {
    const c0 = sorted[i]!;
    const w = sheet.colWidths.get(c0);
    const hid = sheet.hiddenCols.has(c0);
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1 && sheet.colWidths.get(sorted[j + 1]!) === w && sheet.hiddenCols.has(sorted[j + 1]!) === hid && levelOf(sheet, 'col', sorted[j + 1]!) === levelOf(sheet, 'col', c0) && collapsedCols.has(sorted[j + 1]!) === collapsedCols.has(c0)) j++;
    cols.push(`<col min="${c0 + 1}" max="${sorted[j]! + 1}" width="${w !== undefined ? colWidthFromPx(w) : 8.43}"${w !== undefined ? ' customWidth="1"' : ''}${hid ? ' hidden="1"' : ''}${levelOf(sheet, 'col', c0) ? ` outlineLevel="${levelOf(sheet, 'col', c0)}"` : ''}${collapsedCols.has(c0) ? ' collapsed="1"' : ''}/>`);
    i = j + 1;
  }

  const f = sheet.freeze;
  const sp = sheet.split;
  const pane =
    sp && !f.rows && !f.cols
      ? `<pane${sp.x ? ` xSplit="${sp.x * 15 + 390}"` : ''}${sp.y ? ` ySplit="${sp.y * 15 + 300}"` : ''} topLeftCell="${formatA1(Math.floor(sp.y / 20), Math.floor(sp.x / 64))}" activePane="${sp.x && sp.y ? 'bottomRight' : sp.y ? 'bottomLeft' : 'topRight'}" state="split"/>`
      : f.rows || f.cols
      ? `<pane${f.cols ? ` xSplit="${f.cols}"` : ''}${f.rows ? ` ySplit="${f.rows}"` : ''} topLeftCell="${formatA1(f.rows, f.cols)}" activePane="${f.rows && f.cols ? 'bottomRight' : f.rows ? 'bottomLeft' : 'topRight'}" state="frozen"/>`
      : '';
  const colorDxf = (kind: 'cell' | 'font', color: string | null): number =>
    color ? st.styles.dxfFor(kind === 'cell' ? { bg: color } : { color }) : st.styles.dxfRaw(kind === 'cell' ? '<dxf><fill><patternFill patternType="none"/></fill></dxf>' : '<dxf><font><color auto="1"/></font></dxf>');
  const autoFilter = sheet.autoFilter ? autoFilterXml(sheet.autoFilter, colorDxf) : '';
  const condFormats = [...sheet.condFormats]
    .sort((x, y) => x.priority - y.priority)
    .map((r) => cfRuleXml(r, r.format && Object.keys(r.format).length ? st.styles.dxfFor(r.format) : undefined))
    .join('');
  const merges = sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${formatRect(m)}"/>`).join('')}</mergeCells>` : '';
  const dim = keys.length ? `<dimension ref="A1:${formatA1(maxR, Math.min(maxC, MAX_COLS - 1))}"/>` : '<dimension ref="A1"/>';
  const page = pageXml(sheet);
  const outlinePr = sheet.outline && (!sheet.outline.summaryBelow || !sheet.outline.summaryRight) ? `<outlinePr${sheet.outline.summaryBelow ? '' : ' summaryBelow="0"'}${sheet.outline.summaryRight ? '' : ' summaryRight="0"'}/>` : '';
  const sparkExt = sparklinesExtXml(sheet);
  const ext = sparkExt + cfExtXml(sheet.condFormats) + parts.extra;

  return (
    XML_HEAD +
    `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    (sheet.tabColor || page.sheetPr || outlinePr ? `<sheetPr>${sheet.tabColor ? `<tabColor rgb="${hex(sheet.tabColor)}"/>` : ''}${outlinePr}${page.sheetPr}</sheetPr>` : '') +
    dim +
    `<sheetViews><sheetView${sheet.showGrid ? '' : ' showGridLines="0"'}${sheet.showHeadings === false ? ' showRowColHeaders="0"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"${maxLevel(sheet, 'row') ? ` outlineLevelRow="${maxLevel(sheet, 'row')}"` : ''}${maxLevel(sheet, 'col') ? ` outlineLevelCol="${maxLevel(sheet, 'col')}"` : ''}/>` +
    (cols.length ? `<cols>${cols.join('')}</cols>` : '') +
    `<sheetData>${rows.join('')}</sheetData>` +
    sheetProtectionXml(sheet.protection) +
    scenariosXml(sheet) +
    autoFilter +
    customSheetViewsXml(st.wb, sheet) +
    merges +
    condFormats +
    validationsXml(sheet) +
    hyperlinksXml(sheet, parts.externalRel) +
    page.options +
    page.breaks +
    auditXml(sheet) +
    (parts.drawingRId ? `<drawing r:id="${parts.drawingRId}"/>` : '') +
    (parts.legacyRId ? `<legacyDrawing r:id="${parts.legacyRId}"/>` : '') +
    (parts.tableRIds.length ? `<tableParts count="${parts.tableRIds.length}">${parts.tableRIds.map((r) => `<tablePart r:id="${r}"/>`).join('')}</tableParts>` : '') +
    (ext ? `<extLst>${ext}</extLst>` : '') +
    '</worksheet>'
  );
}

const METADATA_XML =
  XML_HEAD +
  `<metadata xmlns="${NS_MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">` +
  '<metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes>' +
  '<futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata>' +
  '<cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata>' +
  '</metadata>';

/** Serialise a workbook as .xlsx (Office Open XML, 1900 date system). */
/** `hidden` names the sheets that are written but not shown among the tabs. */
export async function writeXlsx(wb: Workbook, extras: { customJson?: string; hidden?: string[] } = {}): Promise<Uint8Array> {
  const hidden = new Set(extras.hidden ?? []);
  extras = { customJson: extras.customJson ?? buildSuitePart(wb) };
  const st: WriteState = { wb, styles: new StyleBuilder(wb), strings: new StringTable(), usesDynamicArrays: false };
  const zip = new JSZip();
  // no folder entries in the package: Office does not write them
  const put = (name: string, data: string | Uint8Array) => zip.file(name, data, { createFolders: false });
  
  const sheetFiles = wb.sheets.map((sh, i) => ({ sheet: sh, path: `xl/worksheets/sheet${i + 1}.xml`, n: i + 1 }));
  const types: string[] = [];
  const mediaExts = new Set<string>();
  let drawingCount = 0;
  let diagramCount = 0;
  let chartCount = 0;
  let commentCount = 0;
  let threadedCount = 0;
  // the people who wrote in conversations, one id each for the whole workbook
  const people = [...new Set(wb.sheets.flatMap((sh) => (sh.threads ?? []).flatMap((t) => t.messages.map((m) => m.author || 'Autor'))))];
  const personId = (name: string): string => guidOf(`persona:${name || 'Autor'}`);
  let tableCount = 0;
  const pivotCaches: { cacheId: number; rid: string; target: string }[] = [];
  // pivot tables written as Excel's own (their parts are made first: the slicers of the sheet refer to them), and the slicer parts
  const nativePivots = new Map<string, { k: number; parts: ReturnType<typeof pivotParts> & object; name: string; tab: number }>();
  const slicerCaches: { rid: string; target: string; name: string; table?: boolean }[] = [];
  let slicerPartCount = 0;
  let slicerCacheCount = 0;
  let timelineCount = 0;
  const timelineCaches: { rid: string; target: string; name: string }[] = [];
  let mediaCount = 0;
  const mediaFile = new Map<string, string>();
  /** The originals and edits of the edited pictures, by the name of the file that shows them (Excel ignores them). */
  const pictureOrig = new Map<string, { orig: string; edits: unknown }>();
  const REL_BASE = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const relsXml = (list: { id: string; type: string; target: string; external?: boolean }[]) =>
    `${XML_HEAD}<Relationships xmlns="${REL_BASE}">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${escapeXml(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/webp': 'webp' };

  sheetFiles.forEach(({ sheet, path, n }) => {
    const rels: { id: string; type: string; target: string; external?: boolean }[] = [];
    const nextId = () => `rId${rels.length + 1}`;
    // charts and pictures share one drawing part
    const items: DrawingItem[] = [];
    const drawingRels: { id: string; type: string; target: string }[] = [];
    for (const def of sheet.pivots) {
      if (!nativePivot(def)) continue;
      const k = nativePivots.size + 1;
      const tlFields = sheet.slicers.filter((sl) => sl.timeline && sl.target.kind === 'pivot' && sl.target.id === def.id).map((sl) => sl.field);
      const parts = pivotParts(wb, def, k, 'rId1', tlFields);
      // a date range Excel could not hold (the field is not made of dates) would be lost when it refreshes the table
      if (parts && Object.keys(def.dateRanges ?? {}).some((f) => !parts.dateBounds[f])) continue;
      if (parts) nativePivots.set(def.id, { k, parts, name: def.name, tab: n });
    }
    // the slicers of pivot tables that went in as such become Excel's slicers; the rest stay in the suite's own part
    const nativeSlicers = sheet.slicers.filter((sl) => {
      if (sl.target.kind === 'table') {
        const t = sheet.tables.find((x) => x.id === sl.target.id);
        return !!t && !sl.timeline && t.columns.some((c) => c.name === sl.field);
      }
      const pv = sl.target.kind === 'pivot' ? nativePivots.get(sl.target.id) : undefined;
      return !!pv && !sl.timeline && (pv.parts.fieldLabels[pv.parts.fieldNames.indexOf(sl.field)]?.length ?? 0) > 0;
    });
    const nativeTimelines = sheet.slicers.filter((sl) => {
      const pv = sl.target.kind === 'pivot' ? nativePivots.get(sl.target.id) : undefined;
      return !!sl.timeline && !!pv && !!pv.parts.dateBounds[sl.field];
    });
    if (sheet.charts.length || sheet.images.length || sheet.shapes.length || nativeSlicers.length || nativeTimelines.length) {
      const dn = ++drawingCount;
      sheet.charts.forEach((c, i) => {
        const k = ++chartCount;
        const rid = `rId${drawingRels.length + 1}`;
        if (isExType(c.type)) {
          drawingRels.push({ id: rid, type: REL_CHARTEX, target: `../charts/chartEx${k}.xml` });
          put(`xl/charts/chartEx${k}.xml`, chartPartXml(c, wb, sheet.id, true));
          types.push(`<Override PartName="/xl/charts/chartEx${k}.xml" ContentType="${CT_CHARTEX}"/>`);
          // Excel no abre un gráfico de Office 2016 sin sus partes de estilo y de colores
          put(`xl/charts/style${k}.xml`, chartExStyleXml());
          put(`xl/charts/colors${k}.xml`, chartExColorsXml());
          put(`xl/charts/_rels/chartEx${k}.xml.rels`, relsXml([{ id: 'rId1', type: REL_CHARTEX_STYLE, target: `style${k}.xml` }, { id: 'rId2', type: REL_CHARTEX_COLORS, target: `colors${k}.xml` }]));
          types.push(`<Override PartName="/xl/charts/style${k}.xml" ContentType="${CT_CHARTEX_STYLE}"/>`, `<Override PartName="/xl/charts/colors${k}.xml" ContentType="${CT_CHARTEX_COLORS}"/>`);
        } else {
          drawingRels.push({ id: rid, type: `${NS_REL}/chart`, target: `../charts/chart${k}.xml` });
          put(`xl/charts/chart${k}.xml`, chartPartXml(c, wb, sheet.id, false));
          types.push(`<Override PartName="/xl/charts/chart${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
        }
        items.push({ kind: 'chart', ex: isExType(c.type), rId: rid, x: c.x, y: c.y, width: c.width, height: c.height, name: `Gráfico ${i + 1}` });
      });
      sheet.images.forEach((img, i) => {
        if (img.smartart) {
          const p = img.smartart;
          const n = ++diagramCount;
          const slot = (key: 'data' | 'layout' | 'style' | 'colors' | 'drawing', xml: string): string => {
            const t = PART_TYPES[key];
            const rid = `rId${drawingRels.length + 1}`;
            drawingRels.push({ id: rid, type: t.rel, target: `../${t.dir}${n}.xml` });
            put(`xl/${t.dir}${n}.xml`, xml);
            types.push(`<Override PartName="/xl/${t.dir}${n}.xml" ContentType="${t.content}"/>`);
            return rid;
          };
          let dataXml = p.data;
          const drawingRid = p.drawing ? slot('drawing', p.drawing) : null;
          try {
            const dm = parseDataModel(p.data);
            setDrawingRelId(dm, drawingRid);
            dataXml = writeDataModel(dm);
          } catch {
            /* los datos se guardan tal cual */
          }
          const dgm = { dm: slot('data', dataXml), lo: slot('layout', p.layout), qs: slot('style', p.style), cs: slot('colors', p.colors) };
          items.push({ kind: 'smartart', dgm, rId: '', x: img.x, y: img.y, width: img.width, height: img.height, name: img.name ?? `Diagrama ${n}`, alt: img.alt });
          return;
        }
        const media = wb.media.get(img.media);
        const ext = media ? EXT[media.mime] : undefined;
        if (!media || !ext) return;
        let file = mediaFile.get(img.media);
        if (!file) {
          file = `image${++mediaCount}.${ext}`;
          mediaFile.set(img.media, file);
          put(`xl/media/${file}`, media.data);
          mediaExts.add(ext);
        }
        const rid = `rId${drawingRels.length + 1}`;
        drawingRels.push({ id: rid, type: `${NS_REL}/image`, target: `../media/${file}` });
        if (img.orig && img.edits && wb.media.has(img.orig)) pictureOrig.set(file, { orig: img.orig, edits: img.edits });
        // an SVG icon: its SVG hangs from the PNG (Excel shows the SVG; a reader without SVG shows the PNG)
        let svgRId: string | undefined;
        const svgMedia = img.svg && !img.edits ? wb.media.get(img.svg) : undefined;
        if (svgMedia && svgMedia.mime === 'image/svg+xml') {
          let svgFile = mediaFile.get(img.svg!);
          if (!svgFile) {
            svgFile = `image${++mediaCount}.svg`;
            mediaFile.set(img.svg!, svgFile);
            put(`xl/media/${svgFile}`, svgMedia.data);
            mediaExts.add('svg');
          }
          svgRId = `rId${drawingRels.length + 1}`;
          drawingRels.push({ id: svgRId, type: `${NS_REL}/image`, target: `../media/${svgFile}` });
        }
        items.push({ kind: 'pic', rId: rid, ...(svgRId ? { svgRId } : {}), x: img.x, y: img.y, width: img.width, height: img.height, name: img.name ?? `Imagen ${i + 1}`, alt: img.alt, img });
      });
      // the picture of an equation: its media and a relationship of the drawing
      const mathFallback = (s: (typeof sheet.shapes)[number]): string => {
        const media = s.math?.fallback ? wb.media.get(s.math.fallback) : undefined;
        const ext = media ? EXT[media.mime] : undefined;
        if (!media || !ext || !s.math?.fallback) return '';
        let file = mediaFile.get(s.math.fallback);
        if (!file) {
          file = `image${++mediaCount}.${ext}`;
          mediaFile.set(s.math.fallback, file);
          put(`xl/media/${file}`, media.data);
          mediaExts.add(ext);
        }
        const rid = `rId${drawingRels.length + 1}`;
        drawingRels.push({ id: rid, type: `${NS_REL}/image`, target: `../media/${file}` });
        return rid;
      };
      const doneGroups = new Set<string>();
      let groupN = 0;
      sheet.shapes.forEach((s, i) => {
        if (!s.group) {
          items.push({ kind: 'shape', shape: s, rId: mathFallback(s), x: s.x, y: s.y, width: s.width, height: s.height, name: s.name ?? `Forma ${i + 1}` });
          return;
        }
        if (doneGroups.has(s.group)) return;
        doneGroups.add(s.group);
        const members = sheet.shapes.filter((o) => o.group === s.group);
        if (members.length < 2) {
          items.push({ kind: 'shape', shape: { ...s, group: undefined }, rId: '', x: s.x, y: s.y, width: s.width, height: s.height, name: s.name ?? `Forma ${i + 1}` });
          return;
        }
        const x1 = Math.min(...members.map((m) => m.x));
        const y1 = Math.min(...members.map((m) => m.y));
        items.push({ kind: 'group', group: members, rId: '', x: x1, y: y1, width: Math.max(...members.map((m) => m.x + m.width)) - x1, height: Math.max(...members.map((m) => m.y + m.height)) - y1, name: `Grupo ${++groupN}` });
      });
      nativeSlicers.forEach((sl) => items.push({ kind: 'slicer', rId: '', x: sl.x, y: sl.y, width: sl.width, height: sl.height, name: sl.name }));
      nativeTimelines.forEach((sl) => items.push({ kind: 'timeline', rId: '', x: sl.x, y: sl.y, width: sl.width, height: sl.height, name: sl.name }));
      put(`xl/drawings/drawing${dn}.xml`, drawingXml(sheet, items, shapeAccent(wb.theme)));
      put(`xl/drawings/_rels/drawing${dn}.xml.rels`, relsXml(drawingRels));
      types.push(`<Override PartName="/xl/drawings/drawing${dn}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
      rels.push({ id: nextId(), type: `${NS_REL}/drawing`, target: `../drawings/drawing${dn}.xml` });
    }
    const drawingRId = rels.length ? rels[rels.length - 1]!.id : undefined;

    let legacyRId: string | undefined;
    if (sheet.comments.length || (sheet.threads ?? []).length) {
      const k = ++commentCount;
      put(`xl/comments${k}.xml`, commentsXml(sheet));
      put(`xl/drawings/vmlDrawing${k}.vml`, vmlXml(sheet));
      types.push(`<Override PartName="/xl/comments${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`);
      rels.push({ id: nextId(), type: `${NS_REL}/vmlDrawing`, target: `../drawings/vmlDrawing${k}.vml` });
      legacyRId = rels[rels.length - 1]!.id;
      rels.push({ id: nextId(), type: `${NS_REL}/comments`, target: `../comments${k}.xml` });
      if ((sheet.threads ?? []).length) {
        const q = ++threadedCount;
        put(`xl/threadedComments/threadedComment${q}.xml`, threadedXml(sheet, personId));
        types.push(`<Override PartName="/xl/threadedComments/threadedComment${q}.xml" ContentType="application/vnd.ms-excel.threadedcomments+xml"/>`);
        rels.push({ id: nextId(), type: REL_THREADED, target: `../threadedComments/threadedComment${q}.xml` });
      }
    }

    const tableRIds: string[] = [];
    const tableNumber = new Map<string, number>();
    for (const t of sheet.tables) {
      const k = ++tableCount;
      tableNumber.set(t.id, k);
      put(`xl/tables/table${k}.xml`, tableXml(t, k));
      types.push(`<Override PartName="/xl/tables/table${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`);
      rels.push({ id: nextId(), type: `${NS_REL}/table`, target: `../tables/table${k}.xml` });
      tableRIds.push(rels[rels.length - 1]!.id);
    }

    // pivot tables Excel can hold are written as such; Excel draws them again when the file opens
    for (const def of sheet.pivots) {
      const made = nativePivots.get(def.id);
      if (!made) continue;
      const { k, parts } = made;
      put(`xl/pivotCache/pivotCacheDefinition${k}.xml`, parts.cacheDefinition);
      put(`xl/pivotCache/pivotCacheRecords${k}.xml`, parts.cacheRecords);
      put(`xl/pivotCache/_rels/pivotCacheDefinition${k}.xml.rels`, relsXml([{ id: 'rId1', type: `${NS_REL}/pivotCacheRecords`, target: `pivotCacheRecords${k}.xml` }]));
      put(`xl/pivotTables/pivotTable${k}.xml`, parts.table);
      put(`xl/pivotTables/_rels/pivotTable${k}.xml.rels`, relsXml([{ id: 'rId1', type: `${NS_REL}/pivotCacheDefinition`, target: `../pivotCache/pivotCacheDefinition${k}.xml` }]));
      types.push(
        `<Override PartName="/xl/pivotCache/pivotCacheDefinition${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml"/>`,
        `<Override PartName="/xl/pivotCache/pivotCacheRecords${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheRecords+xml"/>`,
        `<Override PartName="/xl/pivotTables/pivotTable${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml"/>`,
      );
      rels.push({ id: nextId(), type: `${NS_REL}/pivotTable`, target: `../pivotTables/pivotTable${k}.xml` });
      pivotCaches.push({ cacheId: k, rid: `rIdPv${k}`, target: `pivotCache/pivotCacheDefinition${k}.xml` });
    }

    const external = new Map<string, string>();
    const externalRel = (url: string): string => {
      let id = external.get(url);
      if (!id) {
        id = nextId();
        rels.push({ id, type: `${NS_REL}/hyperlink`, target: url, external: true });
        external.set(url, id);
      }
      return id;
    };
    let slicerExt = '';
    if (nativeSlicers.length) {
      const sn = ++slicerPartCount;
      const NS14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main';
      const entries = nativeSlicers.map((sl) => {
        if (sl.target.kind === 'table') {
          // a slicer of a table: the cache names the table and the column; the items kept are the filter of the table
          const t = sheet.tables.find((x) => x.id === sl.target.id)!;
          const m = ++slicerCacheCount;
          const cname = `Slicer_${m}_${sl.field.replace(/[^\p{L}\p{N}_]/gu, '_')}`;
          const col = t.columns.findIndex((c) => c.name === sl.field) + 1;
          put(`xl/slicerCaches/slicerCache${m}.xml`, `${XML_HEAD}<slicerCacheDefinition xmlns="${NS14}" xmlns:x="${NS_MAIN}" name="${escapeXml(cname)}" sourceName="${escapeXml(sl.field)}"><extLst><x:ext uri="{2F2917AC-EB37-4324-AD4E-5DD8C200BD13}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:tableSlicerCache tableId="${tableNumber.get(t.id)}" column="${col}"/></x:ext></extLst></slicerCacheDefinition>`);
          types.push(`<Override PartName="/xl/slicerCaches/slicerCache${m}.xml" ContentType="application/vnd.ms-excel.slicerCache+xml"/>`);
          slicerCaches.push({ rid: `rIdSc${m}`, target: `slicerCaches/slicerCache${m}.xml`, name: cname, table: true });
          return `<slicer name="${escapeXml(sl.name)}" cache="${escapeXml(cname)}" caption="${escapeXml(sl.caption || sl.field)}"${sl.columns > 1 ? ` columnCount="${sl.columns}"` : ''} rowHeight="241300"/>`;
        }
        const pv = nativePivots.get(sl.target.id)!;
        const fi = pv.parts.fieldNames.indexOf(sl.field);
        const labels = pv.parts.fieldLabels[fi]!;
        const m = ++slicerCacheCount;
        const cname = `Slicer_${m}_${sl.field.replace(/[^\p{L}\p{N}_]/gu, '_')}`;
        const chosen = sl.selected ? new Set(sl.selected) : null;
        put(`xl/slicerCaches/slicerCache${m}.xml`, `${XML_HEAD}<slicerCacheDefinition xmlns="${NS14}" name="${escapeXml(cname)}" sourceName="${escapeXml(sl.field)}"><pivotTables><pivotTable tabId="${pv.tab}" name="${escapeXml(pv.name)}"/></pivotTables><data><tabular pivotCacheId="${pv.parts.slicerCacheId}"><items count="${labels.length}">${labels.map((l, x) => `<i x="${x}"${!chosen || chosen.has(l) ? ' s="1"' : ''}/>`).join('')}</items></tabular></data></slicerCacheDefinition>`);
        types.push(`<Override PartName="/xl/slicerCaches/slicerCache${m}.xml" ContentType="application/vnd.ms-excel.slicerCache+xml"/>`);
        slicerCaches.push({ rid: `rIdSc${m}`, target: `slicerCaches/slicerCache${m}.xml`, name: cname });
        return `<slicer name="${escapeXml(sl.name)}" cache="${escapeXml(cname)}" caption="${escapeXml(sl.caption || sl.field)}"${sl.columns > 1 ? ` columnCount="${sl.columns}"` : ''} rowHeight="241300"/>`;
      });
      put(`xl/slicers/slicer${sn}.xml`, `${XML_HEAD}<slicers xmlns="${NS14}">${entries.join('')}</slicers>`);
      types.push(`<Override PartName="/xl/slicers/slicer${sn}.xml" ContentType="application/vnd.ms-excel.slicer+xml"/>`);
      rels.push({ id: nextId(), type: 'http://schemas.microsoft.com/office/2007/relationships/slicer', target: `../slicers/slicer${sn}.xml` });
      slicerExt = `<ext uri="{A8765BA9-456A-4dab-B4F3-ACF838C121DE}" xmlns:x14="${NS14}"><x14:slicerList><x14:slicer r:id="${rels[rels.length - 1]!.id}"/></x14:slicerList></ext>`;
    }
    if (nativeTimelines.length) {
      const tn = ++slicerPartCount;
      const NS15 = 'http://schemas.microsoft.com/office/spreadsheetml/2010/11/main';
      const dt = (serial: number): string => {
        const { y, m, d } = ymdFromSerial(serial);
        return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00`;
      };
      const entries = nativeTimelines.map((sl) => {
        const pv = nativePivots.get(sl.target.id)!;
        const b = pv.parts.dateBounds[sl.field]!;
        const m = ++timelineCount;
        const cname = `NativeTimeline_${sl.field.replace(/[^\p{L}\p{N}_]/gu, '_')}${m > 1 ? `_${m}` : ''}`;
        const level = ['years', 'quarters', 'months', 'days'].indexOf(sl.timeline!.level);
        const from = sl.timeline!.from;
        const to = sl.timeline!.to;
        const ranged = from !== undefined && to !== undefined;
        put(`xl/timelineCaches/timelineCache${m}.xml`, `${XML_HEAD}<timelineCacheDefinition xmlns="${NS15}" name="${escapeXml(cname)}" sourceName="${escapeXml(sl.field)}"><pivotTables><pivotTable tabId="${pv.tab}" name="${escapeXml(pv.name)}"/></pivotTables><state name="Timeline_${escapeXml(sl.field)}" pivotCacheId="${pv.parts.slicerCacheId}" minimalRefreshVersion="6" lastRefreshVersion="6" filterType="${ranged ? 'dateBetween' : 'unknown'}"><selection startDate="${dt(ranged ? from! : b.min)}" endDate="${dt(ranged ? to! : b.max + 1)}"/><bounds startDate="${dt(b.min)}" endDate="${dt(b.max + 1)}"/></state></timelineCacheDefinition>`);
        types.push(`<Override PartName="/xl/timelineCaches/timelineCache${m}.xml" ContentType="application/vnd.ms-excel.timelineCache+xml"/>`);
        timelineCaches.push({ rid: `rIdTl${m}`, target: `timelineCaches/timelineCache${m}.xml`, name: cname });
        return `<timeline name="${escapeXml(sl.name)}" cache="${escapeXml(cname)}" caption="${escapeXml(sl.caption || sl.field)}" level="${level}" selectionLevel="${level}" scrollPosition="${dt(ranged ? from! : b.min)}" style="TimeSlicerStyleLight1"/>`;
      });
      put(`xl/timelines/timeline${tn}.xml`, `${XML_HEAD}<timelines xmlns="${NS15}">${entries.join('')}</timelines>`);
      types.push(`<Override PartName="/xl/timelines/timeline${tn}.xml" ContentType="application/vnd.ms-excel.timeline+xml"/>`);
      rels.push({ id: nextId(), type: 'http://schemas.microsoft.com/office/2011/relationships/timeline', target: `../timelines/timeline${tn}.xml` });
      slicerExt += `<ext uri="{7E03D99C-DC04-49d9-9315-930204A7B6E9}" xmlns:x15="${NS15}"><x15:timelineRefs><x15:timelineRef r:id="${rels[rels.length - 1]!.id}"/></x15:timelineRefs></ext>`;
    }
    const xml = sheetXml(st, sheet, { drawingRId, legacyRId, tableRIds, externalRel, extra: slicerExt });
    put(path, xml);
    if (rels.length) put(`xl/worksheets/_rels/sheet${n}.xml.rels`, relsXml(rels));
  });

  put('xl/styles.xml', st.styles.toXml());
  put('xl/theme/theme1.xml', writeThemeXml(wb.theme));
  put('xl/sharedStrings.xml', st.strings.toXml());
  if (st.usesDynamicArrays) put('xl/metadata.xml', METADATA_XML);

  const fileTexts = (text: string) => escapeXml(toFileFormula(text));
  const names =
    [...wb.names.entries()].map(([, def]) => `<definedName name="${escapeXml(def.name)}">${fileTexts(def.text)}</definedName>`).join('') +
    sheetFiles
      .flatMap(({ sheet }, i) => [...sheet.names.values()].map((def) => `<definedName name="${escapeXml(def.name)}" localSheetId="${i}">${fileTexts(def.text)}</definedName>`))
      .join('') +
    sheetFiles.flatMap(({ sheet }, i) => printNames(sheet, i, quoteSheetName)).join('') +
    slicerCaches.map((c) => `<definedName name="${escapeXml(c.name)}">#N/A</definedName>`).join('') +
    timelineCaches.map((c) => `<definedName name="${escapeXml(c.name)}">#N/A</definedName>`).join('');
  put(
    'xl/workbook.xml',
    XML_HEAD +
      `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><workbookPr/>${workbookProtectionXml(wb.protection)}<bookViews><workbookView/></bookViews><sheets>` +
      sheetFiles.map(({ sheet }, i) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${i + 1}"${sheet.state === 'veryHidden' ? ' state="veryHidden"' : hidden.has(sheet.name) || sheet.state === 'hidden' ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('') +
      '</sheets>' +
      (names ? `<definedNames>${names}</definedNames>` : '') +
      calcPrXml(wb) + customWorkbookViewsXml(wb) + (pivotCaches.length ? `<pivotCaches>${pivotCaches.map((c) => `<pivotCache cacheId="${c.cacheId}" r:id="${c.rid}"/>`).join('')}</pivotCaches>` : '') + ((slicerCaches.length || timelineCaches.length) ? `<extLst>${slicerCaches.some((c) => !c.table) ? `<ext uri="{BBE1A952-AA13-448e-AADC-164F8A28A991}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:slicerCaches>${slicerCaches.filter((c) => !c.table).map((c) => `<x14:slicerCache r:id="${c.rid}"/>`).join('')}</x14:slicerCaches></ext>` : ''}${timelineCaches.length ? `<ext uri="{D0CA8CA8-9F24-4464-BF8E-62219DCF47F9}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:timelineCacheRefs>${timelineCaches.map((c) => `<x15:timelineCacheRef r:id="${c.rid}"/>`).join('')}</x15:timelineCacheRefs></ext>` : ''}${slicerCaches.some((c) => c.table) ? `<ext uri="{46BE6895-7355-4a93-B00E-2C351335B9C9}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:slicerCaches xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">${slicerCaches.filter((c) => c.table).map((c) => `<x14:slicerCache r:id="${c.rid}"/>`).join('')}</x15:slicerCaches></ext>` : ''}</extLst>` : '') + '</workbook>',
  );

  const n = sheetFiles.length;
  let relId = n;
  const wbRels = sheetFiles.map((_s, i) => ({ id: `rId${i + 1}`, type: `${NS_REL}/worksheet`, target: `worksheets/sheet${i + 1}.xml` }));
  wbRels.push({ id: `rId${++relId}`, type: `${NS_REL}/styles`, target: 'styles.xml' });
  wbRels.push({ id: `rId${++relId}`, type: `${NS_REL}/sharedStrings`, target: 'sharedStrings.xml' });
  wbRels.push({ id: `rId${++relId}`, type: `${NS_REL}/theme`, target: 'theme/theme1.xml' });
  if (people.length) {
    put('xl/persons/person.xml', personsXml(people, personId));
    types.push('<Override PartName="/xl/persons/person.xml" ContentType="application/vnd.ms-excel.person+xml"/>');
    wbRels.push({ id: `rId${++relId}`, type: REL_PERSON, target: 'persons/person.xml' });
  }
  for (const c of pivotCaches) wbRels.push({ id: c.rid, type: `${NS_REL}/pivotCacheDefinition`, target: c.target });
  for (const c of timelineCaches) wbRels.push({ id: c.rid, type: 'http://schemas.microsoft.com/office/2011/relationships/timelineCache', target: c.target });
  for (const c of slicerCaches) wbRels.push({ id: c.rid, type: 'http://schemas.microsoft.com/office/2007/relationships/slicerCache', target: c.target });
  if (st.usesDynamicArrays) wbRels.push({ id: `rId${++relId}`, type: `${NS_REL}/sheetMetadata`, target: 'metadata.xml' });
  if (pictureOrig.size) {
    const index: Record<string, { file: string; edits: unknown }> = {};
    const byKey = new Map<string, string>();
    let n = 0;
    for (const [name, p] of pictureOrig) {
      const m = wb.media.get(p.orig)!;
      const ext = EXT[m.mime];
      if (!ext) continue;
      let file = byKey.get(p.orig);
      if (!file) {
        file = `novaorig${++n}.${ext}`;
        put(`customXml/media/${file}`, m.data);
        mediaExts.add(ext);
        byKey.set(p.orig, file);
      }
      index[name] = { file, edits: p.edits };
    }
    wbRels.push({ id: `rId${++relId}`, type: `${NS_REL}/customXml`, target: '../customXml/novaPictures1.xml' });
    put('customXml/novaPictures1.xml', `${XML_HEAD}<suitenova xmlns="urn:suitenova:pictures:1"><![CDATA[${JSON.stringify(index).replace(/]]>/g, ']]]]><![CDATA[>')}]]></suitenova>`);
    put('customXml/novaPicturesProps1.xml', `${XML_HEAD}<ds:datastoreItem ds:itemID="{3C5E7A91-2B4D-4F68-9A0C-6E1D8B2F4A59}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="urn:suitenova:pictures:1"/></ds:schemaRefs></ds:datastoreItem>`);
    put('customXml/_rels/novaPictures1.xml.rels', relsXml([{ id: 'rId1', type: `${NS_REL}/customXmlProps`, target: 'novaPicturesProps1.xml' }]));
    types.push('<Override PartName="/customXml/novaPicturesProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>');
  }
  if (extras.customJson) {
    wbRels.push({ id: `rId${++relId}`, type: `${NS_REL}/customXml`, target: '../customXml/item1.xml' });
    put('customXml/item1.xml', `${XML_HEAD}<suitenova xmlns="urn:suitenova:calc:1"><![CDATA[${extras.customJson.replace(/]]>/g, ']]]]><![CDATA[>')}]]></suitenova>`);
    put('customXml/itemProps1.xml', `${XML_HEAD}<ds:datastoreItem ds:itemID="{5C3E1A7B-0D2F-4B6A-9E41-6A2B7C0D9F11}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="urn:suitenova:calc:1"/></ds:schemaRefs></ds:datastoreItem>`);
    put('customXml/_rels/item1.xml.rels', relsXml([{ id: 'rId1', type: `${NS_REL}/customXmlProps`, target: 'itemProps1.xml' }]));
    types.push('<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>');
  }
  put('xl/_rels/workbook.xml.rels', relsXml(wbRels));

  put(
    '_rels/.rels',
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${NS_REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`,
  );
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  put(
    'docProps/core.xml',
    `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>SuiteNova</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
  );
  put('docProps/app.xml', `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SuiteNova Nova Calc</Application></Properties>`);

  const MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
  const ct =
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    (commentCount ? '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' : '') +
    [...mediaExts].map((e) => `<Default Extension="${e}" ContentType="${MIME[e]}"/>`).join('') +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheetFiles.map((_s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    types.join('') +
    (st.usesDynamicArrays ? '<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/>' : '') +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>';
  put('[Content_Types].xml', ct);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

/** The calculation options of the book: manual or automatic, iteration. Excel recalculates on opening because the cached values are Nova's own. */
/** A stable identifier for a view, so Excel and this suite agree on which is which. */
export function viewGuid(name: string, sheetIndex: number): string {
  let h = 2166136261;
  const text = `${sheetIndex}:${name}`;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  const hex = (n: number) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const a = hex(h);
  const b = hex(Math.imul(h, 2654435761));
  const c = hex(Math.imul(h, 40503));
  const d = hex(Math.imul(h, 69069) + 1);
  return `{${a}-${b.slice(0, 4)}-${b.slice(4)}-${c.slice(0, 4)}-${c.slice(4)}${d}}`;
}

/** The names of the custom views (Excel lists them from here; the rest of each view is in the suite part). */
function customWorkbookViewsXml(wb: Workbook): string {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const v of wb.customViews) {
    const idx = wb.sheets.findIndex((s) => s.id === v.sheetId);
    if (idx < 0) continue;
    const guid = viewGuid(v.name, idx);
    if (seen.has(guid)) continue;
    seen.add(guid);
    items.push(`<customWorkbookView name="${escapeXml(v.name)}" guid="${guid}" xWindow="26" yWindow="26" windowWidth="1808" windowHeight="1023" activeSheetId="${idx + 1}"/>`);
  }
  return items.length ? `<customWorkbookViews>${items.join('')}</customWorkbookViews>` : '';
}

function customSheetViewsXml(wb: Workbook, sheet: Sheet): string {
  const idx = wb.sheets.indexOf(sheet);
  const mine = wb.customViews.filter((v) => v.sheetId === sheet.id);
  if (!mine.length) return '';
  return `<customSheetViews>${mine
    .map((v) => {
      const a = v.sel.active;
      const cell = formatA1(a.row, a.col);
      return `<customSheetView guid="${viewGuid(v.name, idx)}" scale="${v.zoom}"${v.hiddenRows.length ? ' hiddenRows="1"' : ''}${v.hiddenCols.length ? ' hiddenColumns="1"' : ''}><selection activeCell="${cell}" sqref="${cell}"/></customSheetView>`;
    })
    .join('')}</customSheetViews>`;
}

function calcPrXml(wb: Workbook): string {
  const c = wb.calc;
  const mode = c.mode === 'manual' ? ' calcMode="manual"' : c.mode === 'autoNoTable' ? ' calcMode="autoNoTable"' : '';
  const iter = c.iterate ? ` iterate="1" iterateCount="${c.maxIterations}" iterateDelta="${c.maxChange}"` : '';
  const ref = c.r1c1 ? ' refMode="R1C1"' : '';
  return `<calcPr calcId="191029"${mode}${iter}${ref} fullCalcOnLoad="1"/>`;
}
