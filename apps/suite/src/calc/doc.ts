import type { DocTheme } from '@suitenova/theme-core';
import { checkCell, CHECK_KINDS, type CheckKind } from './errcheck';
import { errorPrecedents, traceArrows, type Arrow, type TraceRoot } from './audit';
import { findSpecial, type SpecialOptions } from './gotospecial';
import type { HtmlGrid } from './htmlclip';
import { applyOpenPolicy, type SignatureInfo } from '../macros/security';
import {
  FormulaSyntaxError,
  MAX_COLS,
  MAX_ROWS,
  Workbook,
  rangeText,
  applyAutoFilter,
  canonicalFormula,
  cellKey,
  colToName,
  columnValues,
  hasActiveFilter,
  newRuleId,
  colOffsetPx,
  pivotChartRefs,
  rowOffsetPx,
  suggestChart,
  E,
  formatA1,
  formatRect,
  formatValue,
  adjustForCellShift,
  generalFit,
  functionRegistry,
  isDateFormat,
  isErr,
  isRowHidden,
  keyCol,
  keyRow,
  localizeFormula,
  printR1C1,
  r1c1ToA1,
  mapNode,
  normRect,
  parseA1,
  parseFormula,
  parseInput,
  printFormula,
  rectContains,
  shiftRefs,
  type AutoFilter,
  type CellSnap,
  type CFRule,
  type ChartDef,
  type ColumnFilter,
  type ColumnValue,
  type ChartType,
  type FormulaLocale,
  type Patch,
  type Rect,
  type Scalar,
  type Sheet,
  type Style,
  type AdvancedFilter,
  type SavedView,
  type DataTableDef,
  type Scenario,
  type OutlineGroup,
  advancedCopy,
  advancedMatches,
  clearOutline,
  groupLines,
  newOutline,
  outlineGroups,
  showLevels,
  toggleGroup,
  ungroupLines,
} from '@suitenova/calc-engine';
import { planSubtotals, type SubtotalOptions } from './subtotal';
import { consolidateByLabels, consolidateByPosition, flashFill, goalSeek, type ConsolidateFn } from './whatif';
import { parseRef, standaloneChart, type ChartClip } from '@suitenova/chart-core';
import { chartData } from './chartOption';
import { applyPreset, presetById } from '../chart/presets';
import { CalcRuntime } from './macros';
import { DocObjects, ENTRY_PENDING, overlaps } from './doc-objects';
import { MSG_BOOK, ProtectionGuard } from './protection';
import { fillSeries, seriesAfter, seriesCountFor, type SeriesOptions } from './series';
import { MacroRecorder } from '../macros/recorder';
import { CalcRecorder } from './recorder';
import { t } from '@suitenova/core-ui';
import { CalcImageOcr } from './ocr-images';
import { CalcReader } from './read-aloud';
import { findInText, replaceAllInText, type Compiled } from '@suitenova/find-core';

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;
}
function intersectRect(a: Rect, b: Rect): Rect | null {
  if (!rectsIntersect(a, b)) return null;
  return { r1: Math.max(a.r1, b.r1), c1: Math.max(a.c1, b.c1), r2: Math.min(a.r2, b.r2), c2: Math.min(a.c2, b.c2) };
}

/** The parts of `r` not covered by `cut` (up to four rectangles). */
export function subtractRect(r: Rect, cut: Rect): Rect[] {
  if (cut.r1 > r.r2 || cut.r2 < r.r1 || cut.c1 > r.c2 || cut.c2 < r.c1) return [r];
  const out: Rect[] = [];
  if (cut.r1 > r.r1) out.push({ ...r, r2: cut.r1 - 1 });
  if (cut.r2 < r.r2) out.push({ ...r, r1: cut.r2 + 1 });
  const r1 = Math.max(r.r1, cut.r1);
  const r2 = Math.min(r.r2, cut.r2);
  if (cut.c1 > r.c1) out.push({ r1, r2, c1: r.c1, c2: cut.c1 - 1 });
  if (cut.c2 < r.c2) out.push({ r1, r2, c1: cut.c2 + 1, c2: r.c2 });
  return out;
}

export interface CellPos {
  row: number;
  col: number;
}

export interface Selection {
  /** Highlighted ranges; the last one is the "current" one. */
  ranges: Rect[];
  active: CellPos;
  /** Fixed corner while extending with Shift/drag. */
  anchor: CellPos;
}

export interface SheetView {
  sel: Selection;
  scrollX: number;
  scrollY: number;
  /** Split: where the left and upper panes are scrolled to (absolute px at 100%). */
  leftX?: number;
  topY?: number;
}

export interface EditState {
  sheetId: number;
  row: number;
  col: number;
  text: string;
  /** "enter": arrows commit and move; "edit": arrows move the caret. */
  mode: 'enter' | 'edit';
  /** The formula bar (not the cell) has focus. */
  fromBar: boolean;
  caret?: number;
}

export interface ClipCell {
  value: Scalar;
  formula?: string;
  style: number;
}

export interface ClipData {
  sheetId: number;
  rect: Rect;
  cells: (ClipCell | null)[][];
  cut: boolean;
  tsv: string;
}

export type PasteMode = 'all' | 'values' | 'formulas' | 'formats' | 'transpose';

/** What the Paste Special dialog offers. */
export type PasteWhat = 'all' | 'formulas' | 'values' | 'formats' | 'comments' | 'validation' | 'allTheme' | 'allNoBorders' | 'colWidths' | 'formulasNumFmt' | 'valuesNumFmt';
export interface PasteOptions {
  what: PasteWhat;
  op: 'none' | 'add' | 'sub' | 'mul' | 'div';
  skipBlanks: boolean;
  transpose: boolean;
  /** Paste Link: the cells become references to the copied ones. */
  link: boolean;
}
export const PASTE_DEFAULTS: PasteOptions = { what: 'all', op: 'none', skipBlanks: false, transpose: false, link: false };
export function pasteOptionsOf(mode: PasteMode | PasteOptions): PasteOptions {
  if (typeof mode !== 'string') return mode;
  return mode === 'transpose' ? { ...PASTE_DEFAULTS, transpose: true } : { ...PASTE_DEFAULTS, what: mode };
}

interface HistoryEntry {
  label: string;
  patches: Patch[];
  viewBefore: { sheetId: number; sel: Selection };
  viewAfter: { sheetId: number; sel: Selection };
}

const cloneSel = (s: Selection): Selection => ({ ranges: s.ranges.map((r) => ({ ...r })), active: { ...s.active }, anchor: { ...s.anchor } });
const singleSel = (row: number, col: number): Selection => ({ ranges: [{ r1: row, c1: col, r2: row, c2: col }], active: { row, col }, anchor: { row, col } });

export interface FindOptions {
  matchCase?: boolean;
  wholeCell?: boolean;
  inFormulas?: boolean;
  allSheets?: boolean;
  backwards?: boolean;
  /** also the text read from pictures (OCR): found, never replaced */
  pictures?: boolean;
  /** A search compiled by find-core (Excel wildcards, regular expression…): takes the place of `query`, `matchCase` and `wholeCell`. */
  compiled?: Compiled;
  /** What the matches become (as `expandReplacement` reads it); with `compiled` it takes the place of the plain replacement. */
  template?: string;
  /** Go through the cells by columns instead of by rows (Excel's «Search: By Columns»). */
  byColumns?: boolean;
  /** Also the notes (comments) of the cells. */
  inNotes?: boolean;
}

/** A place where the search found something: a cell, or a picture of the sheet (its read text). */
export interface FindHit {
  sheetId: number;
  row: number;
  col: number;
  image?: string;
  /** What was found in, for the list of results. */
  text: string;
}

export interface CustomView {
  name: string;
  sheetId: number;
  hiddenRows: number[];
  hiddenCols: number[];
  autoFilter?: Sheet['autoFilter'];
  print: Sheet['print'];
  sel: Selection;
  zoom: number;
}

export class CalcDoc {
  wb: Workbook;
  activeSheetId: number;
  views = new Map<number, SheetView>();
  edit: EditState | null = null;
  fileName: string | null = null;
  filePath: string | null = null;
  /** The macro project (vbaProject.bin) of the .xlsm that was opened: kept as it is, never run. */
  vbaProject: Uint8Array | null = null;
  dirty = false;
  locale: FormulaLocale = 'es';
  showFormulas = false;
  /** View > Normal / Page Break Preview. */
  viewMode: 'normal' | 'pageBreak' | 'pageLayout' = 'normal';
  showFormulaBar = true;
  /** Custom views of this session (not saved in the file). */
  get customViews(): SavedView[] {
    return this.wb.customViews;
  }
  set customViews(v: SavedView[]) {
    this.wb.customViews = v;
  }
  clip: ClipData | null = null;
  /** Id of the chart that has focus (instead of a cell range). */
  selectedChart: string | null = null;
  /** Validation, links, notes, pictures, tables, sparklines, pivots, slicers and printing. */
  readonly x: DocObjects = new DocObjects(this);
  /** Protección de hojas y del libro: qué acciones se permiten. */
  readonly prot: ProtectionGuard = new ProtectionGuard(this);
  /** Runs the code modules of the workbook. */
  readonly macros: CalcRuntime = new CalcRuntime(this);
  /** The macro being recorded, if any (see `CalcRecorder`). */
  recording: MacroRecorder | null = null;
  private recorder: CalcRecorder | null = null;
  startRecording(name: string, description: string): void {
    if (this.recording) return;
    this.commitIfEditing();
    this.recording = new MacroRecorder(name, description, 'Excel');
    this.recorder = new CalcRecorder(this.recording, this);
    this.touch();
  }
  /** Pauses or resumes the recording. While paused the selection is not followed: the macro continues from where the user is. */
  pauseRecording(): void {
    if (!this.recording) return;
    this.recording.paused = !this.recording.paused;
    this.touch();
  }
  /** Ends the recording and writes the macro in the module of recorded macros. */
  stopRecording(): void {
    const r = this.recording;
    if (!r) return;
    this.commitIfEditing();
    this.recorder?.stop();
    this.recorder = null;
    this.recording = null;
    const module = r.saveInto(this.wb.macros);
    this.dirty = true;
    this.setNotice(r.isEmpty ? t('No se grabó ninguna acción en «{n}».', { n: r.name }) : t('La macro «{n}» se guardó en el módulo «{m}».', { n: r.name, m: module }));
  }
  /** Macros and functions of the code modules run only when this is true (a file that comes with code opens with it off). */
  contentEnabled = true;
  /** What the signature of the macros of the file says. */
  macroSignature?: SignatureInfo;
  /** A short message for the status bar (why something was not done). */
  notice: string | null = null;
  /** Format Painter: the styles of the copied block, waiting for the next selection (sticky = until Esc). */
  painter: { styles: number[][]; sticky: boolean } | null = null;
  /** Green triangles in the corner of the cells that break a rule (File > Options > Formulas > Error checking). */
  errorChecking = true;
  checkRules = new Set<CheckKind>(CHECK_KINDS);
  /** Errors the user chose to ignore (kept in the sheets, so the file keeps them): `sheet:row:col:kind`. */
  get ignoredChecks(): Set<string> {
    const out = new Set<string>();
    for (const s of this.wb.sheets) for (const k of s.audit?.ignored ?? []) out.add(`${s.id}:${k}`);
    return out;
  }

  resetIgnored(): void {
    for (const s of this.wb.sheets) s.audit?.ignored.clear();
    this.dirty = true;
    this.touch();
  }

  ignoreCheck(sheetId: number, row: number, col: number, kind: string): void {
    const s = this.wb.sheets.find((x) => x.id === sheetId);
    if (!s) return;
    (s.audit ??= { ignored: new Set(), watches: new Set() }).ignored.add(`${row}:${col}:${kind}`);
    this.dirty = true;
    this.touch();
  }
  private checkMemo: { version: number; sheetId: number; map: Map<number, CheckKind | null> } | null = null;

  /** The rule a cell breaks, for the green triangle (null when it breaks none or the check is off). */
  checkOf(row: number, col: number): CheckKind | null {
    if (!this.errorChecking) return null;
    let m = this.checkMemo;
    if (!m || m.version !== this.version || m.sheetId !== this.activeSheetId) {
      m = { version: this.version, sheetId: this.activeSheetId, map: new Map() };
      this.checkMemo = m;
    }
    const k = cellKey(row, col);
    if (m.map.has(k)) return m.map.get(k)!;
    let kind = checkCell(this.wb, this.sheet, row, col, this.checkRules);
    if (kind && this.sheet.audit?.ignored.has(`${row}:${col}:${kind}`)) kind = null;
    m.map.set(k, kind);
    return kind;
  }

  /** Watch window: cells followed from any sheet. */
  get watches(): { sheetId: number; row: number; col: number }[] {
    return this.wb.sheets.flatMap((s) => [...(s.audit?.watches ?? [])].map((k) => ({ sheetId: s.id, row: Number(k.split(':')[0]), col: Number(k.split(':')[1]) })));
  }
  watchOpen = false;

  addWatch(): void {
    const a = this.sel.active;
    if (this.watches.some((w) => w.sheetId === this.activeSheetId && w.row === a.row && w.col === a.col)) return;
    (this.sheet.audit ??= { ignored: new Set(), watches: new Set() }).watches.add(`${a.row}:${a.col}`);
    this.watchOpen = true;
    this.dirty = true;
    this.touch();
  }

  removeWatch(i: number): void {
    const w = this.watches[i];
    if (w) this.wb.sheets.find((x) => x.id === w.sheetId)?.audit?.watches.delete(`${w.row}:${w.col}`);
    this.dirty = true;
    this.touch();
  }

  /** Cells whose auditing arrows are shown (Formulas > Trace Precedents / Dependents). */
  traceRoots: TraceRoot[] = [];
  /** Where the arrows were painted (screen pixels), to follow one with a double click. */
  arrowSegs: { x1: number; y1: number; x2: number; y2: number; go: { sheetId: number; row: number; col: number } }[] = [];

  /** Double click on an arrow: go to the cell it comes from (a precedent) or reaches (a dependent). */
  followArrow(x: number, y: number): boolean {
    for (const s of this.arrowSegs) {
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (y - s.y1) * dy) / len2));
      if (Math.hypot(x - (s.x1 + t * dx), y - (s.y1 + t * dy)) > 5) continue;
      this.activateSheet(s.go.sheetId);
      this.selectCell(s.go.row, s.go.col);
      return true;
    }
    return false;
  }
  private arrowCache: { version: number; sheetId: number; roots: TraceRoot[]; arrows: Arrow[] } | null = null;

  /** The arrows to paint on the active sheet. */
  get arrows(): Arrow[] {
    if (!this.traceRoots.length) return [];
    const c = this.arrowCache;
    if (c && c.version === this.version && c.roots === this.traceRoots) return c.arrows;
    const arrows = traceArrows(this.wb, this.traceRoots);
    this.arrowCache = { version: this.version, sheetId: this.activeSheetId, roots: this.traceRoots, arrows };
    return arrows;
  }

  /** One more level of precedents (or dependents) of the active cell. Returns a message when there is nothing to trace. */
  trace(kind: 'prec' | 'dep'): string | null {
    const a = this.sel.active;
    const me = { sheetId: this.activeSheetId, row: a.row, col: a.col };
    const found = this.traceRoots.find((r) => r.sheetId === me.sheetId && r.row === me.row && r.col === me.col);
    const root: TraceRoot = found ? { ...found } : { ...me, prec: 0, dep: 0 };
    root[kind] += 1;
    const next = [...this.traceRoots.filter((r) => r !== found), root];
    const before = traceArrows(this.wb, this.traceRoots).length;
    const after = traceArrows(this.wb, next).length;
    if (after === before) return kind === 'prec' ? (this.sheet.cells.get(cellKey(a.row, a.col))?.formula ? 'Esta celda no tiene más precedentes.' : 'La celda activa no contiene una fórmula con referencias.') : 'Esta celda no tiene más dependientes.';
    this.traceRoots = next;
    this.touch();
    return null;
  }

  /** Arrows to the cells that make the active cell an error. */
  traceError(): string | null {
    const a = this.sel.active;
    const me = { sheetId: this.activeSheetId, row: a.row, col: a.col };
    const sources = errorPrecedents(this.wb, me);
    const v = this.sheet.cells.get(cellKey(a.row, a.col))?.value;
    if (!(typeof v === 'object' && v !== null && 'code' in (v as object))) return 'La celda activa no contiene un error.';
    this.traceRoots = [...this.traceRoots, { ...me, prec: 1, dep: 0 }, ...sources.map((s) => ({ ...s, prec: 1, dep: 0 }))];
    this.touch();
    return null;
  }

  removeArrows(): void {
    if (!this.traceRoots.length) return;
    this.traceRoots = [];
    this.touch();
  }
  /** The table whose filter menu is open (the sheet's own filter when null). */
  filterTable: string | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private listeners = new Set<() => void>();
  private version = 0;
  /** Bumped when column widths / row heights / merges change (grid must rebuild axes). */
  layoutVersion = 0;

  private unsubscribeWb: (() => void) | null = null;
  /** Column where the current run of Tab presses started (Enter returns there). */
  private tabOrigin: number | null = null;

  constructor(wb = new Workbook()) {
    this.wb = wb;
    this.activeSheetId = wb.sheets[0]!.id;
    this.unsubscribeWb = wb.subscribe(() => this.touch());
    this.hookMacros();
  }

  private hookMacros(): void {
    this.wb.userFunction = (name, args) => (this.contentEnabled ? this.macros.userFunction(name, args) : undefined);
  }

  /** The user trusts the code of this file: macros and user functions may run. */
  enableContent(): void {
    this.contentEnabled = true;
    this.wb.recalcAll();
    if (this.macros.hasProcedure('Workbook_Open')) {
      const r = this.macros.run('Workbook_Open');
      if (!r.ok) this.setNotice(r.error ?? null);
    }
    this.touch();
  }

  /** Replace the whole workbook (opening a file). Resets selection, history and clipboard. */
  load(wb: Workbook, name: string | null, path: string | null): void {
    // what was being read is not in the workbook that is opened
    this.reader?.stop();
    this.unsubscribeWb?.();
    this.wb = wb;
    this.unsubscribeWb = wb.subscribe(() => this.touch());
    this.hookMacros();
    // code that comes with a file does not run until the user says so
    applyOpenPolicy(this, wb.macros, path);
    this.macros.clearConsole();
    this.activeSheetId = wb.sheets[0]!.id;
    this.views.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.edit = null;
    this.clip = null;
    this.fileName = name;
    this.filePath = path;
    this.vbaProject = null;
    this.dirty = false;
    this.layoutVersion++;
    this.imageOcr.resetBaseline();
    this.touch();
  }

  setNotice(message: string | null): void {
    this.notice = message;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = message ? setTimeout(() => this.setNotice(null), 6000) : null;
    this.touch();
  }

  /** Is any of these cells part of a pivot table (whose cells cannot be changed one by one)? Says so when it is. */
  blockedByPivot(rects: Rect[], sheetId = this.activeSheetId): boolean {
    const sheet = this.wb.sheet(sheetId);
    for (const r of rects) {
      const n = normRect(r);
      for (const p of sheet.pivots) {
        if (p.size && overlaps(n, { r1: p.row, c1: p.col, r2: p.row + p.size.rows - 1, c2: p.col + p.size.cols - 1 })) {
          this.setNotice('No se puede cambiar esta parte de una tabla dinámica. Use la lista de campos para modificarla.');
          return true;
        }
      }
    }
    return false;
  }

  // ---------------------------------------------------------------------------------- subscription
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getVersion = (): number => this.version;
  touch(): void {
    this.version++;
    this.listeners.forEach((l) => l());
    this.imageOcr.schedule();
  }

  /** The text read from the pictures (OCR): copy it, find it, read again. */
  readonly imageOcr = new CalcImageOcr(this);

  /** Told after a cell is entered (for «Hablar celdas al pulsar Intro»). */
  onCommitted: ((sheetId: number, row: number, col: number) => void) | null = null;

  /** «Hablar celdas»: the selected cells are read with the shared reader. */
  readonly reader = new CalcReader(this);

  /** Keeps the reading of a picture (derived data, kept with the picture's content: not an undoable step). */
  setImageOcr(media: string, ocr: unknown): void {
    const m = this.wb.media.get(media);
    if (!m) return;
    m.ocr = ocr;
    this.touch();
  }

  /**
   * Puts a table of text (from a picture) in the sheet with its top-left cell at the active cell, as if typed (numbers become numbers), in one undo
   * step; selects what was put. Returns how many cells were written.
   */
  insertTable(rows: string[][]): number {
    const w = Math.max(0, ...rows.map((r) => r.length));
    if (!rows.length || !w) return 0;
    const { row, col } = this.sel.active;
    const rect = { r1: row, c1: col, r2: Math.min(MAX_ROWS - 1, row + rows.length - 1), c2: Math.min(MAX_COLS - 1, col + w - 1) };
    if (this.blockedByPivot([rect]) || !this.prot.canEdit([rect], this.activeSheetId)) return 0;
    let n = 0;
    this.run('Datos desde imagen', () => {
      const patches: Patch[] = [];
      rows.forEach((cells, i) =>
        cells.forEach((text, j) => {
          if (row + i > rect.r2 || col + j > rect.c2 || text === '') return;
          patches.push(this.writeTyped(this.activeSheetId, row + i, col + j, text));
          n++;
        }),
      );
      return patches;
    });
    this.view.sel = { ranges: [rect], active: { row, col }, anchor: { row, col } };
    this.touch();
    return n;
  }

  // ---------------------------------------------------------------------------------- basics
  get sheet(): Sheet {
    return this.wb.sheet(this.activeSheetId);
  }

  get view(): SheetView {
    let v = this.views.get(this.activeSheetId);
    if (!v) this.views.set(this.activeSheetId, (v = { sel: singleSel(0, 0), scrollX: 0, scrollY: 0 }));
    return v;
  }

  get sel(): Selection {
    return this.view.sel;
  }

  get activeRange(): Rect {
    return this.sel.ranges[this.sel.ranges.length - 1]!;
  }

  get decimalComma(): boolean {
    return this.locale === 'es';
  }

  get title(): string {
    return (this.fileName ?? 'Libro1') + (this.dirty ? ' *' : '');
  }

  activateSheet(id: number): void {
    if (!this.wb.sheets.some((s) => s.id === id)) return;
    this.commitIfEditing();
    if (this.group.size && !this.group.has(id)) this.group = new Set();
    if (id !== this.activeSheetId) {
      this.activeSheetId = id;
      // what was selected or open belongs to the sheet that was left
      this.x.selectedImage = null;
      this.x.selectedSlicer = null;
      this.selectedChart = null;
      const home = this.x.pivotPane ? this.wb.pivotById(this.x.pivotPane) : undefined;
      if (!home || home.sheet.id !== id) this.x.pivotPane = null;
    }
    this.touch();
  }

  /** Writes typed pieces (Text to Columns, text import) from a cell on, as one step of undo. */
  writeGrid(row: number, col: number, grid: { value: Scalar; numFmt?: string }[][], label: string): void {
    const id = this.activeSheetId;
    this.run(label, () =>
      this.wb.transact(() => {
        grid.forEach((line, i) => {
          line.forEach((v, j) => {
            const r = row + i;
            const c = col + j;
            if (r >= MAX_ROWS || c >= MAX_COLS) return;
            if (v.value === null) {
              this.wb.setInput(id, r, c, '');
              return;
            }
            let style = this.wb.getCell(id, r, c)?.style ?? 0;
            if (v.numFmt && !this.wb.styles.get(style).numFmt) style = this.wb.styles.derive(style, { numFmt: v.numFmt });
            this.wb.setCell(id, r, c, { value: v.value, style });
          });
        });
      }),
    );
  }

  /** Writes `NAME(` at the caret (starting a formula when nothing is being edited): what the Function Library menus and the dialog do. */
  insertFunction(local: string): void {
    const text = `${local}(`;
    if (this.edit) {
      const e = this.edit;
      const isF = e.text.startsWith('=');
      const caret = e.caret ?? e.text.length;
      const base = isF ? e.text : `=${e.text}`;
      const at = caret + (isF ? 0 : 1);
      this.setEditText(base.slice(0, at) + text + base.slice(at), at + text.length);
    } else this.beginEdit({ text: `=${text}`, mode: 'edit' });
  }

  // ---------------------------------------------------------------------------------- display text
  /** Reference style R1C1 (F1C1 in Spanish) instead of A1. */
  get r1c1(): boolean {
    return !!this.wb.calc.r1c1;
  }

  private get refLetter(): string {
    return this.locale === 'es' ? 'F' : 'R';
  }

  /** Stored formula (canonical, A1) as it is shown: localised and, in R1C1 style, relative to its cell. */
  formulaText(canonical: string, row: number, col: number): string {
    return localizeFormula(canonical, this.locale, this.r1c1 ? { row, col, letter: this.refLetter } : undefined);
  }

  /** Typed formula text (no "=") in the display style → A1 style, ready for the locale conversion. */
  toA1Text(text: string, row: number, col: number): string {
    return this.r1c1 ? r1c1ToA1(text, row, col, this.refLetter) : text;
  }

  display(sheetId: number, row: number, col: number, numFmt?: string): { text: string; color?: string; value: Scalar; style: Style } {
    const c = this.wb.getCell(sheetId, row, col);
    const style = this.wb.styles.get(c?.style ?? 0);
    const value = c?.value ?? null;
    if (this.showFormulas && c?.formula) return { text: `=${this.formulaText(c.formula.text, row, col)}`, value, style };
    const f = formatValue(value, numFmt ?? style.numFmt, this.locale);
    // General shows as many digits as the column has room for
    if (typeof value === 'number' && !(numFmt ?? style.numFmt) && f.text.length > 4) {
      const fit = generalFit(value, this.generalChars(sheetId, col, style), this.locale);
      if (fit !== null) return { text: fit, color: f.color, value, style };
    }
    return { text: f.text, color: f.color, value, style };
  }

  private isDateResult(sheetId: number, row: number, col: number): boolean {
    return isDateFormat(this.wb.getStyle(sheetId, row, col).numFmt);
  }

  /** How many digits fit in a column, as Excel counts them for General (a character is 7 px of Calibri 11). */
  private generalChars(sheetId: number, col: number, style: Style): number {
    const px = this.wb.colWidth(sheetId, col);
    const unit = 7 * ((style.fontSize ?? 11) / 11) * (style.bold ? 1.05 : 1);
    return Math.max(1, Math.floor((px - 5) / unit));
  }

  /** Text shown in the formula bar / cell editor for a cell. */
  editText(sheetId: number, row: number, col: number): string {
    if (this.prot.formulaHidden(sheetId, row, col)) return '';
    let c = this.wb.getCell(sheetId, row, col);
    // every cell of a legacy array formula shows the formula of the range
    if (c?.spillOf !== undefined && this.isLegacyArray(sheetId, row, col)) c = this.wb.getCell(sheetId, keyRow(c.spillOf), keyCol(c.spillOf));
    if (!c) return '';
    if (c.formula) return `=${this.formulaText(c.formula.text, row, col)}`;
    const v = c.value;
    if (typeof v === 'number') {
      const fmt = this.wb.styles.get(c.style).numFmt;
      if (isDateFormat(fmt)) {
        const hasTime = Math.abs(v - Math.floor(v)) > 1e-9;
        const code = Math.floor(v) === 0 ? 'hh:mm:ss' : this.locale === 'es' ? (hasTime ? 'dd/mm/yyyy hh:mm:ss' : 'dd/mm/yyyy') : hasTime ? 'm/d/yyyy hh:mm:ss' : 'm/d/yyyy';
        return formatValue(v, code, this.locale).text;
      }
      if (fmt && /%/.test(fmt)) return formatValue(v, '0.##########%', this.locale).text.replace(/[.,]$/, '');
      const s = String(v);
      return this.decimalComma ? s.replace('.', ',') : s;
    }
    if (typeof v === 'string') return this.wb.getInputText(sheetId, row, col);
    if (typeof v === 'boolean') return this.locale === 'es' ? (v ? 'VERDADERO' : 'FALSO') : v ? 'TRUE' : 'FALSE';
    return isErr(v) ? v.code : '';
  }

  // ---------------------------------------------------------------------------------- selection
  private mergeAt(row: number, col: number): Rect | undefined {
    return this.sheet.merges.find((m) => rectContains(m, row, col));
  }

  /** Grow a rectangle until it contains whole merged cells. */
  expandForMerges(r: Rect): Rect {
    let cur = normRect(r);
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of this.sheet.merges) {
        const overlaps = m.r1 <= cur.r2 && m.r2 >= cur.r1 && m.c1 <= cur.c2 && m.c2 >= cur.c1;
        if (overlaps && (m.r1 < cur.r1 || m.r2 > cur.r2 || m.c1 < cur.c1 || m.c2 > cur.c2)) {
          cur = { r1: Math.min(cur.r1, m.r1), c1: Math.min(cur.c1, m.c1), r2: Math.max(cur.r2, m.r2), c2: Math.max(cur.c2, m.c2) };
          changed = true;
        }
      }
    }
    return cur;
  }

  selectCell(row: number, col: number, opts: { extend?: boolean; add?: boolean } = {}): void {
    row = Math.max(0, Math.min(MAX_ROWS - 1, row));
    col = Math.max(0, Math.min(MAX_COLS - 1, col));
    this.tabOrigin = null;
    this.selectedChart = null;
    this.x.selectedImage = null;
    this.x.selectedSlicer = null;
    const v = this.view;
    if (opts.extend) {
      const r = this.expandForMerges({ r1: v.sel.anchor.row, c1: v.sel.anchor.col, r2: row, c2: col });
      v.sel.ranges[v.sel.ranges.length - 1] = r;
    } else {
      const m = this.mergeAt(row, col);
      const r = m ? { ...m } : { r1: row, c1: col, r2: row, c2: col };
      const prev = opts.add ? v.sel.ranges : [];
      v.sel = { ranges: [...prev, r], active: { row: m ? m.r1 : row, col: m ? m.c1 : col }, anchor: { row: m ? m.r1 : row, col: m ? m.c1 : col } };
    }
    this.touch();
  }

  selectRange(r: Rect, active?: CellPos): void {
    this.selectedChart = null;
    this.x.selectedImage = null;
    this.x.selectedSlicer = null;
    const n = this.expandForMerges(r);
    const a = active ?? { row: n.r1, col: n.c1 };
    this.view.sel = { ranges: [n], active: a, anchor: { row: n.r1, col: n.c1 } };
    this.touch();
  }

  selectRows(r1: number, r2: number, add = false): void {
    const r = { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: 0, c2: MAX_COLS - 1 };
    const v = this.view;
    v.sel = { ranges: add ? [...v.sel.ranges, r] : [r], active: { row: r.r1, col: v.sel.active.col }, anchor: { row: r1, col: 0 } };
    this.touch();
  }

  selectCols(c1: number, c2: number, add = false): void {
    const r = { c1: Math.min(c1, c2), c2: Math.max(c1, c2), r1: 0, r2: MAX_ROWS - 1 };
    const v = this.view;
    v.sel = { ranges: add ? [...v.sel.ranges, r] : [r], active: { row: v.sel.active.row, col: r.c1 }, anchor: { row: 0, col: c1 } };
    this.touch();
  }

  selectAll(): void {
    this.view.sel = { ranges: [{ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }], active: { ...this.sel.active }, anchor: { row: 0, col: 0 } };
    this.touch();
  }

  /** Jump over a block of data like Ctrl+Arrow. */
  private edgeJump(row: number, col: number, dr: number, dc: number): CellPos {
    const filled = (r: number, c: number) => {
      const cell = this.sheet.cells.get(cellKey(r, c));
      return !!cell && (cell.value !== null || !!cell.formula);
    };
    const inb = (r: number, c: number) => r >= 0 && c >= 0 && r < MAX_ROWS && c < MAX_COLS;
    let r = row;
    let c = col;
    const next = () => ({ r: r + dr, c: c + dc });
    let n = next();
    if (!inb(n.r, n.c)) return { row, col };
    if (filled(r, c) && filled(n.r, n.c)) {
      while (inb(n.r, n.c) && filled(n.r, n.c)) {
        r = n.r;
        c = n.c;
        n = next();
      }
    } else {
      r = n.r;
      c = n.c;
      const limitR = dr > 0 ? Math.max(this.sheet.maxRow, r) : 0;
      const limitC = dc > 0 ? Math.max(this.sheet.maxCol, c) : 0;
      while (inb(r, c) && !filled(r, c)) {
        if ((dr > 0 && r >= limitR) || (dr < 0 && r <= 0) || (dc > 0 && c >= limitC) || (dc < 0 && c <= 0)) break;
        r += dr;
        c += dc;
      }
    }
    return { row: Math.max(0, Math.min(MAX_ROWS - 1, r)), col: Math.max(0, Math.min(MAX_COLS - 1, c)) };
  }

  moveActive(dr: number, dc: number, opts: { extend?: boolean; jump?: boolean } = {}): void {
    const { sel } = this.view;
    // when extending, move the free corner; otherwise the active cell
    const cur = opts.extend ? (() => {
      const r = this.activeRange;
      return { row: sel.anchor.row === r.r1 ? r.r2 : r.r1, col: sel.anchor.col === r.c1 ? r.c2 : r.c1 };
    })() : sel.active;
    let target: CellPos;
    if (opts.jump) target = this.edgeJump(cur.row, cur.col, dr, dc);
    else {
      let row = cur.row;
      let col = cur.col;
      // skip over merged blocks and hidden rows/columns
      const m = !opts.extend ? this.mergeAt(row, col) : undefined;
      if (m) {
        row = dr > 0 ? m.r2 : dr < 0 ? m.r1 : row;
        col = dc > 0 ? m.c2 : dc < 0 ? m.c1 : col;
      }
      row += dr;
      col += dc;
      while (row >= 0 && row < MAX_ROWS && isRowHidden(this.sheet, row) && dr !== 0) row += dr;
      while (col >= 0 && col < MAX_COLS && this.sheet.hiddenCols.has(col) && dc !== 0) col += dc;
      target = { row: Math.max(0, Math.min(MAX_ROWS - 1, row)), col: Math.max(0, Math.min(MAX_COLS - 1, col)) };
    }
    this.selectCell(target.row, target.col, { extend: opts.extend });
  }

  /** Enter / Shift+Enter in navigation mode: after a run of Tab entries it returns to the column where the run began. */
  moveEnter(up: boolean): void {
    const origin = this.tabOrigin;
    if (origin !== null) this.selectCell(this.sel.active.row + (up ? -1 : 1), origin);
    else this.moveActive(up ? -1 : 1, 0);
  }

  /** Gives the workbook another theme (or only its colours, fonts or effects): one step of the undo, and the colours that point at it follow. */
  setTheme(next: DocTheme, label = 'Tema'): void {
    this.commitIfEditing();
    this.run(label, () => this.wb.setTheme(next));
  }

  // ---------------------------------------------------------------------------------- history
  /** Run a mutation as one undoable step. */
  run(label: string, fn: () => Patch | Patch[] | void): void {
    const before = { sheetId: this.activeSheetId, sel: cloneSel(this.sel) };
    const result = fn();
    const list: Patch[] = result === undefined ? [] : result.length > 0 && Array.isArray(result[0]) ? (result as Patch[]) : [result as Patch];
    // grouped sheets: the same change in every sheet of the group (what happens to the sheets themselves is not repeated)
    const others = this.groupIds().filter((id) => id !== this.activeSheetId);
    if (others.length && this.groupIds().includes(this.activeSheetId) && !/hoja|pestaña|Inmovilizar|Tema|Vista/i.test(label)) {
      const ops = list.flat();
      if (ops.some((o) => o.k === 'cell' || o.k === 'meta')) list.push(this.wb.mirrorPatch(ops, this.activeSheetId, others));
    }
    // the results of the data tables follow the cells they depend on (one step of undo with the change)
    if (list.some((p) => p.length > 0) && this.wb.calc.mode === 'auto' && this.wb.sheets.some((x) => x.dataTables?.length)) list.push(this.wb.refreshDataTables());
    const patches = list.filter((p) => p.length > 0);
    if (!patches.length) return;
    this.undoStack.push({ label, patches, viewBefore: before, viewAfter: { sheetId: this.activeSheetId, sel: cloneSel(this.sel) } });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
    this.dirty = true;
    this.noteLayout(patches);
    this.touch();
  }

  private noteLayout(patches: Patch[]): void {
    if (patches.some((p) => p.some((o) => o.k !== 'cell'))) this.layoutVersion++;
  }

  /** The last two changes become one step of undo (an empty comment and the text written in it). */
  mergeLastUndo(): void {
    const b = this.undoStack.pop();
    const a = this.undoStack.pop();
    if (a && b) this.undoStack.push({ label: a.label, patches: [...a.patches, ...b.patches], viewBefore: a.viewBefore, viewAfter: b.viewAfter });
    else if (b) this.undoStack.push(b);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }
  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }

  undo(): void {
    this.commitIfEditing();
    const e = this.undoStack.pop();
    if (!e) return;
    for (const p of [...e.patches].reverse()) this.wb.applyPatch(p, true);
    this.restoreView(e.viewBefore);
    this.redoStack.push(e);
    this.layoutVersion++;
    this.dirty = true;
    this.touch();
  }

  redo(): void {
    this.commitIfEditing();
    const e = this.redoStack.pop();
    if (!e) return;
    for (const p of e.patches) this.wb.applyPatch(p, false);
    this.restoreView(e.viewAfter);
    this.undoStack.push(e);
    this.layoutVersion++;
    this.dirty = true;
    this.touch();
  }

  private restoreView(v: { sheetId: number; sel: Selection }): void {
    if (this.wb.sheets.some((s) => s.id === v.sheetId)) {
      this.activeSheetId = v.sheetId;
      this.view.sel = cloneSel(v.sel);
    }
  }

  markSaved(name: string, path: string | null): void {
    this.fileName = name;
    this.filePath = path;
    this.dirty = false;
    this.touch();
  }

  // ---------------------------------------------------------------------------------- editing
  beginEdit(opts: { text?: string; mode?: 'enter' | 'edit'; fromBar?: boolean } = {}): void {
    if (this.edit) return;
    const { row, col } = this.sel.active;
    const c = this.wb.getCell(this.activeSheetId, row, col);
    if (c?.spillOf !== undefined) {
      // spilled results are read-only; a part of a legacy array formula says so, as Excel does
      if (this.isLegacyArray(this.activeSheetId, row, col)) this.setNotice('No se puede cambiar parte de una matriz.');
      return;
    }
    if (!this.prot.canEdit([{ r1: row, c1: col, r2: row, c2: col }], this.activeSheetId)) return;
    const text = opts.text ?? this.editText(this.activeSheetId, row, col);
    this.edit = { sheetId: this.activeSheetId, row, col, text, mode: opts.mode ?? (opts.text === undefined ? 'edit' : 'enter'), fromBar: opts.fromBar ?? false };
    this.touch();
  }

  setEditText(text: string, caret?: number): void {
    if (!this.edit) return;
    this.edit = { ...this.edit, text, caret };
    this.touch();
  }

  setEditMode(mode: 'enter' | 'edit'): void {
    if (this.edit) {
      this.edit = { ...this.edit, mode };
      this.touch();
    }
  }

  cancelEdit(): void {
    if (this.edit) {
      this.edit = null;
      this.touch();
    }
  }

  /** Convert what the user typed into the canonical text stored by the engine. */
  private canonicalInput(text: string, row: number, col: number): { kind: 'formula'; text: string } | { kind: 'value'; value: Scalar; numFmt?: string } {
    if (text.startsWith('=') && text.length > 1) return { kind: 'formula', text: canonicalFormula(this.toA1Text(text.slice(1), row, col), this.locale) };
    const p = parseInput(text, { decimalComma: this.decimalComma, dateOrder: this.locale === 'es' ? 'dmy' : 'mdy' });
    return { kind: 'value', value: p.value, numFmt: p.numFmt };
  }

  /** Write typed text into a cell (formula bar / editor / paste). Throws FormulaSyntaxError for bad formulas. */
  /**
   * Las celdas con texto (sin fórmulas) que se revisan: la selección si abarca varias celdas, y si no la hoja entera, en orden de lectura.
   * Es lo que recorre el cuadro de ortografía (F7), como en Excel.
   */
  textCells(): { sheetId: number; row: number; col: number; text: string }[] {
    const id = this.activeSheetId;
    const cells = this.wb.cellsOf(id);
    if (!cells) return [];
    const r = normRect(this.sel.ranges[this.sel.ranges.length - 1] ?? { r1: this.sel.active.row, c1: this.sel.active.col, r2: this.sel.active.row, c2: this.sel.active.col });
    const many = r.r2 > r.r1 || r.c2 > r.c1;
    const out: { sheetId: number; row: number; col: number; text: string }[] = [];
    for (const [k, c] of cells) {
      if (typeof c.value !== 'string' || !c.value.trim()) continue;
      const row = keyRow(k);
      const col = keyCol(k);
      if (many && (row < r.r1 || row > r.r2 || col < r.c1 || col > r.c2)) continue;
      if (this.wb.formulaText(id, row, col) !== undefined) continue;
      out.push({ sheetId: id, row, col, text: c.value });
    }
    return out.sort((a, b) => a.row - b.row || a.col - b.col);
  }

  /** Cambia el texto de varias celdas de una vez (un solo paso para deshacer), respetando la protección de la hoja. */
  setCellsText(changes: { sheetId: number; row: number; col: number; text: string }[]): void {
    const ok = changes.filter((c) => this.prot.canEdit([{ r1: c.row, c1: c.col, r2: c.row, c2: c.col }], c.sheetId));
    if (!ok.length) return;
    this.run('Corregir ortografía', () => ok.map((c) => this.writeTyped(c.sheetId, c.row, c.col, c.text)));
  }

  private writeTyped(sheetId: number, row: number, col: number, text: string, array = false): Patch {
    if (text === '') return this.wb.setInput(sheetId, row, col, '');
    const c = this.canonicalInput(text, row, col);
    if (c.kind === 'formula') return array ? this.wb.setArrayInput(sheetId, row, col, `=${c.text}`) : this.wb.setInput(sheetId, row, col, `=${c.text}`);
    // typed text that looks like a number must not be reinterpreted by the engine's own parser
    const old = this.wb.getCell(sheetId, row, col);
    let style = old?.style ?? 0;
    if (c.numFmt && !this.wb.styles.get(style).numFmt) style = this.wb.styles.derive(style, { numFmt: c.numFmt });
    return this.wb.setCell(sheetId, row, col, { value: c.value, style });
  }

  /** Commit the open editor. Returns an error message if the formula is invalid (the editor stays open). */
  commitEdit(move: 'down' | 'right' | 'up' | 'left' | 'none' = 'none', opts: { force?: boolean; array?: boolean; fill?: boolean } = {}): string | null {
    const e = this.edit;
    if (!e) return null;
    if (this.blockedByPivot([{ r1: e.row, c1: e.col, r2: e.row, c2: e.col }], e.sheetId)) {
      this.edit = null;
      this.touch();
      return null;
    }
    if (!this.prot.canEdit([{ r1: e.row, c1: e.col, r2: e.row, c2: e.col }], e.sheetId)) {
      this.edit = null;
      this.touch();
      return null;
    }
    // a typed value must satisfy the data validation rule of its cell
    if (!opts.force && this.wb.sheet(e.sheetId).validations.length) {
      let value: Scalar | undefined;
      if (e.text === '') value = null;
      else {
        try {
          const c = this.canonicalInput(e.text, e.row, e.col);
          if (c.kind === 'value') value = c.value;
        } catch {
          value = undefined;
        }
      }
      if (value !== undefined) {
        const alert = this.x.checkEntry(e.sheetId, e.row, e.col, value, move);
        if (alert) {
          this.x.alert = alert;
          this.touch();
          return ENTRY_PENDING;
        }
      }
    }
    let error: string | null = null;
    this.run('Escribir en la celda', () => {
      try {
        const patch = this.writeTyped(e.sheetId, e.row, e.col, e.text, opts.array);
        const extra: Patch[] = [];
        // a line break typed with Alt+Enter turns on text wrapping, as in Excel
        if (e.text.includes('\n') && !this.wb.getStyle(e.sheetId, e.row, e.col).wrap) extra.push(this.wb.formatRange(e.sheetId, { r1: e.row, c1: e.col, r2: e.row, c2: e.col }, { wrap: true }));
        if (this.wb.getStyle(e.sheetId, e.row, e.col).wrap) this.autoFitRow(e.sheetId, e.row);
        const widen = this.widenForEntry(e.sheetId, e.row, e.col);
        if (widen) extra.push(widen);
        if (opts.fill) extra.push(...this.fillSelectionFrom(e.sheetId, e.row, e.col));
        return [patch, ...extra, ...this.x.afterEntry(e.sheetId, e.row, e.col, e.text)];
      } catch (err) {
        error = err instanceof FormulaSyntaxError ? err.message : String(err);
        return [];
      }
    });
    if (error) return error;
    this.edit = null;
    this.x.alert = null;
    this.macros.onChange(e.sheetId, e.row, e.col);
    this.onCommitted?.(e.sheetId, e.row, e.col);
    const origin = this.tabOrigin ?? e.col;
    if (move === 'down' && this.tabOrigin !== null) {
      this.selectCell(e.row + 1, this.tabOrigin);
    } else if (move !== 'none') {
      const dir = { down: [1, 0], up: [-1, 0], right: [0, 1], left: [0, -1] }[move];
      this.moveActive(dir[0]!, dir[1]!);
      if (move === 'right' || move === 'left') this.tabOrigin = origin;
    } else this.touch();
    return null;
  }

  /** Excel widens a column that still has its default width when a number or date typed in it would show as ####. */
  private widenForEntry(sheetId: number, row: number, col: number): Patch | null {
    const sheet = this.wb.sheet(sheetId);
    if (sheet.colWidths.has(col)) return null;
    if (this.wb.getCell(sheetId, row, col)?.formula && !this.isDateResult(sheetId, row, col)) return null;
    const d = this.display(sheetId, row, col);
    if (typeof d.value !== 'number' || d.style.wrap) return null;
    // a General number is shown whole when the column grows (up to 11 digits); other formats need their own text
    const text = d.style.numFmt ? d.text : formatValue(d.value, undefined, this.locale).text;
    const needed = Math.round(text.length * (d.style.bold ? 7.4 : 6.8) * ((d.style.fontSize ?? 11) / 11) + 12);
    if (needed <= this.wb.colWidth(sheetId, col)) return null;
    return this.wb.editLayout(sheetId, (sh) => {
      sh.colWidths.set(col, Math.min(800, needed));
    });
  }

  /** Ctrl+Enter: the cell just entered is copied into the rest of the selection. */
  private fillSelectionFrom(sheetId: number, row: number, col: number): Patch[] {
    const src = this.snapshotCell(sheetId, row, col);
    const out: Patch[] = [];
    for (const r of this.sel.ranges) {
      for (let rr = r.r1; rr <= r.r2; rr++) {
        for (let cc = r.c1; cc <= r.c2; cc++) {
          if ((rr === row && cc === col) || !this.prot.canEdit([{ r1: rr, c1: cc, r2: rr, c2: cc }], sheetId)) continue;
          out.push(this.pasteCell(sheetId, rr, cc, src, 'all', rr - row, cc - col));
        }
      }
    }
    return out;
  }

  /** Ctrl+; and Ctrl+Shift+: enter the current date or time as a fixed value. */
  enterNow(kind: 'date' | 'time'): void {
    if (this.edit) return;
    const { row, col } = this.sel.active;
    const text = this.nowText(kind);
    this.run('Escribir en la celda', () => {
      if (!this.prot.canEdit([{ r1: row, c1: col, r2: row, c2: col }])) return [];
      const patch = this.writeTyped(this.activeSheetId, row, col, text);
      const widen = this.widenForEntry(this.activeSheetId, row, col);
      return widen ? [patch, widen] : [patch];
    });
  }

  /** The current date or time as the user would type it in the current language. */
  nowText(kind: 'date' | 'time'): string {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    if (kind === 'time') return `${d.getHours()}:${p(d.getMinutes())}`;
    return this.locale === 'es' ? `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}` : `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  }

  /** Copiar formato: remembers the look of the selection; the next selection receives it. */
  startPainter(sticky: boolean): void {
    this.commitIfEditing();
    const r = normRect(this.activeRange);
    const rows = Math.min(r.r2 - r.r1 + 1, 2000);
    const cols = Math.min(r.c2 - r.c1 + 1, 200);
    const styles: number[][] = [];
    for (let i = 0; i < rows; i++) {
      const line: number[] = [];
      for (let j = 0; j < cols; j++) line.push(this.wb.getCell(this.activeSheetId, r.r1 + i, r.c1 + j)?.style ?? 0);
      styles.push(line);
    }
    this.painter = { styles, sticky };
    this.touch();
  }

  cancelPainter(): void {
    if (!this.painter) return;
    this.painter = null;
    this.touch();
  }

  /** The selection is made: give it the remembered look (tiled when the selection is larger, the size of the source when it is one cell). */
  applyPainter(): void {
    const p = this.painter;
    if (!p) return;
    const h = p.styles.length;
    const w = p.styles[0]?.length ?? 0;
    if (!h || !w) return this.cancelPainter();
    if (!p.sticky) this.painter = null;
    if (!this.prot.canEdit(this.sel.ranges)) return this.touch();
    const id = this.activeSheetId;
    const r = normRect(this.activeRange);
    const single = r.r1 === r.r2 && r.c1 === r.c2;
    const area: Rect = single ? { r1: r.r1, c1: r.c1, r2: Math.min(MAX_ROWS - 1, r.r1 + h - 1), c2: Math.min(MAX_COLS - 1, r.c1 + w - 1) } : r;
    this.run('Copiar formato', () => {
      const patches: Patch[] = [];
      for (let row = area.r1; row <= area.r2; row++) {
        for (let col = area.c1; col <= area.c2; col++) {
          const style = p.styles[(row - area.r1) % h]![(col - area.c1) % w]!;
          const c = this.wb.getCell(id, row, col);
          if ((c?.style ?? 0) === style) continue;
          patches.push(this.pasteCell(id, row, col, { value: null, style }, 'formats', 0, 0));
        }
      }
      return patches;
    });
    if (single && (h > 1 || w > 1)) this.selectRange(area, { row: area.r1, col: area.c1 });
    this.touch();
  }

  /** Ir a especial: selects the cells of a kind. Returns a message when there are none. */
  goToSpecial(o: SpecialOptions): string | null {
    this.commitIfEditing();
    const found = findSpecial(this, o);
    if (!found) return 'No se encontraron celdas.';
    const first = found[0]!;
    this.view.sel = { ranges: found.slice(0, 5000), active: { row: first.r1, col: first.c1 }, anchor: { row: first.r1, col: first.c1 } };
    this.touch();
    return null;
  }

  /** Is there something copied inside Nova Calc (with formulas, formats and the rest)? */
  hasOwnClip(): boolean {
    return this.clip !== null;
  }

  /** Is this text what our own copy left on the clipboard (so the internal copy, with its formulas and formats, is used)? */
  isOwnClip(text: string): boolean {
    return !!this.clip && text === this.clip.tsv;
  }

  /** Is the cell a legacy array formula (entered with Ctrl+Shift+Enter)? */
  isLegacyArray(sheetId: number, row: number, col: number): boolean {
    const c = this.wb.getCell(sheetId, row, col);
    if (c?.formula) return c.formula.cse === true;
    if (c?.spillOf === undefined) return false;
    const anchor = this.wb.getCell(sheetId, keyRow(c.spillOf), keyCol(c.spillOf));
    return anchor?.formula?.cse === true;
  }

  commitIfEditing(): void {
    if (this.edit && this.commitEdit() !== null) this.cancelEdit();
  }

  /** Grow the row so wrapped text fits (only when the row has no explicit height). */
  autoFitRow(sheetId: number, row: number): void {
    const s = this.wb.sheet(sheetId);
    if (s.rowHeights.has(row)) return;
    let lines = 1;
    for (let c = 0; c <= s.maxCol; c++) {
      const cell = s.cells.get(cellKey(row, c));
      if (!cell || !this.wb.styles.get(cell.style).wrap || typeof cell.value !== 'string') continue;
      const width = Math.max(20, this.wb.colWidth(sheetId, c) - 6);
      const approxChars = Math.max(1, Math.floor(width / 6.5));
      const n = cell.value.split('\n').reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / approxChars)), 0);
      lines = Math.max(lines, n);
    }
    if (lines > 1) {
      this.wb.editLayout(sheetId, (sh) => sh.rowHeights.set(row, Math.min(409 * 1.333, lines * 16 + 4)));
      this.layoutVersion++;
    }
  }

  // ---------------------------------------------------------------------------------- clearing / formatting
  private eachRange<T>(fn: (r: Rect) => T): T[] {
    return this.sel.ranges.map((r) => fn(normRect(r)));
  }

  clearContents(): void {
    this.commitIfEditing();
    if (!this.prot.canEdit(this.sel.ranges)) return;
    if (this.blockedByPivot(this.sel.ranges)) return;
    this.run('Borrar contenido', () => this.eachRange((r) => this.wb.clear(this.activeSheetId, r, 'contents')));
  }

  clearAll(what: 'all' | 'formats' | 'contents'): void {
    if (what === 'formats' ? !this.prot.allowed('formatCells') : !this.prot.canEdit(this.sel.ranges)) return;
    if (what !== 'formats' && this.blockedByPivot(this.sel.ranges)) return;
    this.run(what === 'all' ? 'Borrar todo' : what === 'formats' ? 'Borrar formatos' : 'Borrar contenido', () => this.eachRange((r) => this.wb.clear(this.activeSheetId, r, what)));
  }

  /** Orientación del texto: sets the angle (0 straight, -90 to 90, 255 stacked) and makes the rows that have no height of their own tall enough. */
  setRotation(deg: number): void {
    if (!this.prot.allowed('formatCells')) return;
    this.commitIfEditing();
    const id = this.activeSheetId;
    this.run('Orientación del texto', () => {
      const patches: Patch[] = this.eachRange((r) => this.wb.formatRange(id, r, { rotation: deg === 0 ? undefined : deg }));
      const heights = new Map<number, number>();
      if (deg !== 0) {
        for (const r of this.sel.ranges.map(normRect)) {
          for (let row = r.r1; row <= Math.min(r.r2, this.sheet.maxRow); row++) {
            if (this.sheet.rowHeights.has(row)) continue;
            let need = 0;
            for (let col = r.c1; col <= Math.min(r.c2, this.sheet.maxCol); col++) {
              const text = this.display(id, row, col).text.split('\n')[0] ?? '';
              const st = this.wb.getStyle(id, row, col);
              const fs = (st.fontSize ?? 11) / 11;
              const tw = text.length * 6.8 * fs * (st.bold ? 1.08 : 1);
              const th = 16 * fs;
              need = Math.max(need, deg === 255 ? text.length * th : Math.abs(Math.sin((deg * Math.PI) / 180)) * tw + Math.abs(Math.cos((deg * Math.PI) / 180)) * th);
            }
            if (need + 4 > 20) heights.set(row, Math.min(409 * 1.333, Math.ceil(need + 4)));
          }
        }
      }
      if (heights.size) patches.push(this.wb.editLayout(id, (s) => heights.forEach((h, row) => s.rowHeights.set(row, h))));
      return patches;
    });
  }

  applyStyle(patch: Partial<Record<keyof Style, unknown>>, label = 'Aplicar formato'): void {
    if (!this.prot.allowed('formatCells')) return;
    this.commitIfEditing();
    this.run(label, () => this.eachRange((r) => this.wb.formatRange(this.activeSheetId, r, patch)));
  }

  /** Toggle a boolean style on the whole selection, based on the active cell's current state. */
  toggleStyle(key: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap'): void {
    const cur = this.wb.getStyle(this.activeSheetId, this.sel.active.row, this.sel.active.col)[key];
    this.applyStyle({ [key]: cur ? undefined : true }, 'Formato de fuente');
    if (key === 'wrap') {
      const r = this.activeRange;
      for (let row = r.r1; row <= Math.min(r.r2, r.r1 + 2000); row++) this.autoFitRow(this.activeSheetId, row);
    }
  }

  currentStyle(): Style {
    return this.wb.getStyle(this.activeSheetId, this.sel.active.row, this.sel.active.col);
  }

  setBorders(kind: 'all' | 'outer' | 'none' | 'top' | 'bottom' | 'left' | 'right' | 'thickOuter' | 'topBottom' | 'inner'): void {
    if (!this.prot.allowed('formatCells')) return;
    this.commitIfEditing();
    const thin = { style: 'thin' as const, color: '#000000' };
    const thick = { style: 'thick' as const, color: '#000000' };
    this.run('Bordes', () =>
      this.eachRange((r) => {
        const patches: Patch[] = [];
        const id = this.activeSheetId;
        if (kind === 'none') return this.wb.formatRange(id, r, { top: undefined, right: undefined, bottom: undefined, left: undefined });
        if (kind === 'all') return this.wb.formatRange(id, r, { top: thin, right: thin, bottom: thin, left: thin });
        const b = kind === 'thickOuter' ? thick : thin;
        const edge = (rect: Rect, side: 'top' | 'right' | 'bottom' | 'left') => patches.push(this.wb.formatRange(id, rect, { [side]: b }));
        const wantTop = kind === 'outer' || kind === 'thickOuter' || kind === 'top' || kind === 'topBottom';
        const wantBottom = kind === 'outer' || kind === 'thickOuter' || kind === 'bottom' || kind === 'topBottom';
        const wantLeft = kind === 'outer' || kind === 'thickOuter' || kind === 'left';
        const wantRight = kind === 'outer' || kind === 'thickOuter' || kind === 'right';
        if (wantTop) edge({ ...r, r2: r.r1 }, 'top');
        if (wantBottom) edge({ ...r, r1: r.r2 }, 'bottom');
        if (wantLeft) edge({ ...r, c2: r.c1 }, 'left');
        if (wantRight) edge({ ...r, c1: r.c2 }, 'right');
        if (kind === 'inner') {
          patches.push(this.wb.formatRange(id, r, { top: thin, left: thin }));
        }
        return patches.flat();
      }),
    );
  }

  merge(centre: boolean): void {
    if (!this.prot.allowed('formatCells')) return;
    this.commitIfEditing();
    const r = this.activeRange;
    if (r.r1 === r.r2 && r.c1 === r.c2) return;
    this.run('Combinar celdas', () => {
      const id = this.activeSheetId;
      const patches: Patch[] = [];
      // clear everything but the top-left cell
      for (let row = r.r1; row <= r.r2; row++) {
        for (let col = r.c1; col <= r.c2; col++) {
          if ((row !== r.r1 || col !== r.c1) && this.wb.getCell(id, row, col)) patches.push(this.wb.setCell(id, row, col, { value: null, style: this.wb.getCell(id, row, col)!.style }));
        }
      }
      patches.push(
        this.wb.editLayout(id, (s) => {
          s.merges = s.merges.filter((m) => !(m.r1 <= r.r2 && m.r2 >= r.r1 && m.c1 <= r.c2 && m.c2 >= r.c1));
          s.merges.push({ ...r });
        }),
      );
      if (centre) patches.push(this.wb.formatRange(id, { ...r, r2: r.r1, c2: r.c1 }, { hAlign: 'center' }));
      return patches;
    });
    this.selectCell(r.r1, r.c1);
  }

  /** The layout change that merges an area (used when pasting merged cells from HTML). */
  private mergeRectPatches(id: number, r: Rect): Patch[] {
    return [
      this.wb.editLayout(id, (s) => {
        s.merges = s.merges.filter((m) => !(m.r1 <= r.r2 && m.r2 >= r.r1 && m.c1 <= r.c2 && m.c2 >= r.c1));
        s.merges.push({ ...r });
      }),
    ];
  }

  unmerge(): void {
    if (!this.prot.allowed('formatCells')) return;
    const r = this.activeRange;
    this.run('Separar celdas', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        s.merges = s.merges.filter((m) => !(m.r1 <= r.r2 && m.r2 >= r.r1 && m.c1 <= r.c2 && m.c2 >= r.c1));
      }),
    );
  }

  get activeIsMerged(): boolean {
    return this.sheet.merges.some((m) => rectContains(m, this.sel.active.row, this.sel.active.col));
  }

  // ---------------------------------------------------------------------------------- layout
  setColWidth(cols: number[], px: number): void {
    if (!this.prot.allowed('formatColumns')) return;
    this.run('Ancho de columna', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        for (const c of cols) s.colWidths.set(c, Math.max(4, Math.round(px)));
      }),
    );
  }
  setRowHeight(rows: number[], px: number): void {
    if (!this.prot.allowed('formatRows')) return;
    this.run('Alto de fila', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        for (const r of rows) s.rowHeights.set(r, Math.max(4, Math.round(px)));
      }),
    );
  }

  /** Columns covered by the current selection (whole columns if selected, else spanned columns). */
  selectedCols(): number[] {
    const out = new Set<number>();
    for (const r of this.sel.ranges) for (let c = r.c1; c <= Math.min(r.c2, r.c1 + 2000); c++) out.add(c);
    return [...out];
  }
  selectedRows(): number[] {
    const out = new Set<number>();
    for (const r of this.sel.ranges) for (let c = r.r1; c <= Math.min(r.r2, r.r1 + 20000); c++) out.add(c);
    return [...out];
  }

  setHidden(axis: 'row' | 'col', hide: boolean): void {
    if (!this.prot.allowed(axis === 'row' ? 'formatRows' : 'formatColumns')) return;
    this.run(hide ? (axis === 'row' ? 'Ocultar filas' : 'Ocultar columnas') : 'Mostrar', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        const set = axis === 'row' ? s.hiddenRows : s.hiddenCols;
        const items = axis === 'row' ? this.selectedRows() : this.selectedCols();
        if (hide) items.forEach((i) => set.add(i));
        else {
          // unhide the selection and its neighbours, like Excel's "Unhide"
          const lo = Math.max(0, Math.min(...items) - 1);
          const hi = Math.max(...items) + 1;
          for (let i = lo; i <= hi; i++) set.delete(i);
        }
      }),
    );
  }

  autoFitColumns(): void {
    if (!this.prot.allowed('formatColumns')) return;
    this.run('Autoajustar ancho', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        for (const c of this.selectedCols()) {
          let longest = 0;
          for (const [k, cell] of s.cells) {
            if (keyCol(k) !== c) continue;
            const d = this.display(this.activeSheetId, keyRow(k), c);
            longest = Math.max(longest, ...d.text.split('\n').map((l) => l.length * (d.style.bold ? 7.4 : 6.8) * ((d.style.fontSize ?? 11) / 11)));
            void cell;
          }
          if (longest > 0) s.colWidths.set(c, Math.min(800, Math.max(24, Math.round(longest + 12))));
        }
      }),
    );
  }

  freezePanes(mode: 'none' | 'top' | 'first' | 'cursor'): void {
    const { row, col } = this.sel.active;
    delete this.sheet.split;
    this.run('Inmovilizar paneles', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        if (mode === 'none') s.freeze = { rows: 0, cols: 0 };
        else if (mode === 'top') s.freeze = { rows: 1, cols: 0 };
        else if (mode === 'first') s.freeze = { rows: 0, cols: 1 };
        else s.freeze = { rows: row, cols: col };
      }),
    );
  }

  toggleGridlines(): void {
    this.sheet.showGrid = !this.sheet.showGrid;
    this.touch();
  }

  // ---------------------------------------------------------------------------------- clipboard
  private snapshotCell(sheetId: number, row: number, col: number): ClipCell | null {
    const c = this.wb.getCell(sheetId, row, col);
    if (!c) return null;
    return { value: c.value, formula: c.formula?.text, style: c.style };
  }

  private tsvOf(sheetId: number, r: Rect): string {
    const lines: string[] = [];
    for (let row = r.r1; row <= r.r2; row++) {
      const cols: string[] = [];
      for (let col = r.c1; col <= r.c2; col++) {
        const t = this.display(sheetId, row, col).text;
        cols.push(/[\t\n\r"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
      }
      lines.push(cols.join('\t'));
    }
    return lines.join('\r\n');
  }

  /** Copy (or cut) the current range. Returns the text for the system clipboard. */
  copy(cut = false): string {
    this.commitIfEditing();
    const r = normRect(this.activeRange);
    const rows = Math.min(r.r2, this.sheet.maxRow) - r.r1 + 1;
    const cols = Math.min(r.c2, this.sheet.maxCol) - r.c1 + 1;
    const rect: Rect = { r1: r.r1, c1: r.c1, r2: r.r1 + Math.max(0, rows - 1), c2: r.c1 + Math.max(0, cols - 1) };
    const cells: (ClipCell | null)[][] = [];
    for (let row = rect.r1; row <= rect.r2; row++) {
      const line: (ClipCell | null)[] = [];
      for (let col = rect.c1; col <= rect.c2; col++) line.push(this.snapshotCell(this.activeSheetId, row, col));
      cells.push(line);
    }
    const tsv = this.tsvOf(this.activeSheetId, rect);
    this.clip = { sheetId: this.activeSheetId, rect, cells, cut, tsv };
    this.touch();
    return tsv;
  }

  /** The copied cells as an HTML table with their look, for Excel, Word and web pages. */
  clipHtml(): string {
    const c = this.clip;
    if (!c) return '';
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rows: string[] = [];
    for (let i = 0; i < c.cells.length; i++) {
      const tds: string[] = [];
      for (let j = 0; j < (c.cells[i]?.length ?? 0); j++) {
        const st = this.wb.styles.get(c.cells[i]![j]?.style ?? 0);
        const css: string[] = [];
        if (st.bold) css.push('font-weight:700');
        if (st.italic) css.push('font-style:italic');
        const deco = [st.underline ? 'underline' : '', st.strike ? 'line-through' : ''].filter(Boolean).join(' ');
        if (deco) css.push(`text-decoration:${deco}`);
        if (st.color) css.push(`color:${st.color}`);
        if (st.bg) css.push(`background:${st.bg}`);
        if (st.hAlign && st.hAlign !== 'general') css.push(`text-align:${st.hAlign}`);
        for (const side of ['top', 'right', 'bottom', 'left'] as const) {
          const b = st[side];
          if (!b) continue;
          const w = b.style === 'thick' ? '3px' : b.style === 'medium' ? '2px' : b.style === 'double' ? '3px' : '1px';
          const kind = b.style === 'dashed' || b.style === 'dotted' || b.style === 'double' ? b.style : 'solid';
          css.push(`border-${side}:${w} ${kind} ${b.color ?? '#000000'}`);
        }
        if (st.fontName) css.push(`font-family:${st.fontName}`);
        if (st.fontSize) css.push(`font-size:${st.fontSize}pt`);
        const text = this.display(c.sheetId, c.rect.r1 + i, c.rect.c1 + j).text;
        tds.push(`<td${css.length ? ` style="${css.join(';')}"` : ''}>${esc(text)}</td>`);
      }
      rows.push(`<tr>${tds.join('')}</tr>`);
    }
    return `<table>${rows.join('')}</table>`;
  }

  clearClipboardMarks(): void {
    if (this.clip) {
      this.clip = null;
      this.touch();
    }
  }

  /** Parse tab-separated text from the system clipboard (with quoted fields). */
  static parseTsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else quoted = false;
        } else field += ch;
      } else if (ch === '"' && field === '') quoted = true;
      else if (ch === '\t') {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else field += ch;
    }
    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  /** Paste. `systemText` is what the OS clipboard holds; if it matches our last copy, formulas/styles are used. */
  paste(systemText: string | null, modeArg: PasteMode | PasteOptions = 'all', html?: HtmlGrid | null): string | null {
    this.commitIfEditing();
    const mode = pasteOptionsOf(modeArg);
    {
      const inner = this.clip && (systemText === null || systemText === this.clip.tsv) ? this.clip : null;
      const lines = inner ? null : (systemText ?? '').replace(/\r?\n$/, '').split(/\r?\n/);
      let h = inner ? inner.cells.length : (lines?.length ?? 1);
      let w = inner ? (inner.cells[0]?.length ?? 1) : Math.max(1, ...(lines ?? []).map((l) => l.split('\t').length));
      if (mode.transpose) [h, w] = [w, h];
      const sel = this.activeRange;
      if (!this.prot.canEdit([{ r1: sel.r1, c1: sel.c1, r2: Math.max(sel.r2, sel.r1 + h - 1), c2: Math.max(sel.c2, sel.c1 + w - 1) }])) return null;
    }
    const target = this.sel.active;
    const id = this.activeSheetId;
    const internal = this.clip && (systemText === null || systemText === this.clip.tsv) ? this.clip : null;
    let error: string | null = null;

    this.run('Pegar', () => {
      const patches: Patch[] = [];
      if (internal) {
        const src = internal;
        const h = src.cells.length;
        const w = src.cells[0]?.length ?? 0;
        const transpose = mode.transpose;
        const th = transpose ? w : h;
        const tw = transpose ? h : w;
        // if the destination selection is a multiple of the source, tile the source
        const sel = this.activeRange;
        const reps = !transpose && sel.r2 - sel.r1 + 1 >= h && sel.c2 - sel.c1 + 1 >= w && (sel.r2 - sel.r1 + 1) % h === 0 && (sel.c2 - sel.c1 + 1) % w === 0 && h * w > 0 ? { r: (sel.r2 - sel.r1 + 1) / h, c: (sel.c2 - sel.c1 + 1) / w } : { r: 1, c: 1 };
        const origin = reps.r * reps.c > 1 ? { row: sel.r1, col: sel.c1 } : target;
        if (origin.row + th * reps.r > MAX_ROWS || origin.col + tw * reps.c > MAX_COLS) {
          error = 'No se puede pegar fuera de los límites de la hoja.';
          return [];
        }
        const sameSheetMove = src.cut && src.sheetId === id;
        const moved: Patch[] = [];
        for (let rr = 0; rr < reps.r; rr++) {
          for (let rc = 0; rc < reps.c; rc++) {
            for (let i = 0; i < th; i++) {
              for (let j = 0; j < tw; j++) {
                const cell = transpose ? src.cells[j]?.[i] : src.cells[i]?.[j];
                const row = origin.row + rr * th + i;
                const col = origin.col + rc * tw + j;
                const dRow = row - (src.rect.r1 + (transpose ? j : i));
                const dCol = col - (src.rect.c1 + (transpose ? i : j));
                if (this.wb.getCell(id, row, col)?.spillOf !== undefined) continue;
                patches.push(this.pasteCell(id, row, col, cell ?? null, mode, src.cut ? 0 : dRow, src.cut ? 0 : dCol, !src.cut && mode.link ? { sheetId: src.sheetId, row: src.rect.r1 + (transpose ? j : i), col: src.rect.c1 + (transpose ? i : j) } : undefined));
              }
            }
          }
        }
        if (reps.r * reps.c === 1) patches.push(...this.pasteExtras(id, mode, src, origin, th, tw));
        if (src.cut) {
          // remove the originals (except where the paste landed on them) and redirect references
          const dest: Rect = { r1: origin.row, c1: origin.col, r2: origin.row + th - 1, c2: origin.col + tw - 1 };
          for (let row = src.rect.r1; row <= src.rect.r2; row++) {
            for (let col = src.rect.c1; col <= src.rect.c2; col++) {
              if (src.sheetId === id && rectContains(dest, row, col)) continue;
              if (this.wb.getCell(src.sheetId, row, col)) moved.push(this.wb.setCell(src.sheetId, row, col, null));
            }
          }
          patches.push(...moved);
          if (sameSheetMove && !transpose) patches.push(...this.redirectReferences(src.sheetId, src.rect, origin.row - src.rect.r1, origin.col - src.rect.c1));
          this.clip = null;
        }
        this.selectRange({ r1: origin.row, c1: origin.col, r2: origin.row + th * reps.r - 1, c2: origin.col + tw * reps.c - 1 }, { row: origin.row, col: origin.col });
        return patches;
      }

      const text = html ? html.text.map((r) => Array.from({ length: Math.max(0, ...html.text.map((x) => x.length)) }, (_x, i) => r?.[i] ?? '').join('\t')).join('\n') : (systemText ?? '');
      const grid = html ? html.text.map((r) => Array.from({ length: Math.max(0, ...html.text.map((x) => x.length)) }, (_x, i) => r?.[i] ?? '')) : CalcDoc.parseTsv(text);
      const gh = grid.length;
      const gw = Math.max(0, ...grid.map((r) => r.length));
      if (!gh || !gw) return [];
      if (target.row + gh > MAX_ROWS || target.col + gw > MAX_COLS) {
        error = 'No se puede pegar fuera de los límites de la hoja.';
        return [];
      }
      for (let i = 0; i < gh; i++) {
        for (let j = 0; j < gw; j++) {
          const t = grid[i]![j] ?? '';
          try {
            if (this.wb.getCell(id, target.row + i, target.col + j)?.spillOf !== undefined) continue;
            if (mode.what === 'formats' || mode.what === 'comments' || mode.what === 'validation' || mode.what === 'colWidths') continue;
            patches.push(this.writeTyped(id, target.row + i, target.col + j, t));
            const look = html?.style[i]?.[j];
            if (look && Object.keys(look).length) patches.push(this.wb.formatRange(id, { r1: target.row + i, c1: target.col + j, r2: target.row + i, c2: target.col + j }, look));
          } catch {
            patches.push(this.wb.setCell(id, target.row + i, target.col + j, { value: t, style: this.wb.getCell(id, target.row + i, target.col + j)?.style ?? 0 }));
          }
        }
      }
      for (const m of html?.merges ?? []) {
        if (m.rows * m.cols > 1) patches.push(...this.mergeRectPatches(id, { r1: target.row + m.r, c1: target.col + m.c, r2: target.row + m.r + m.rows - 1, c2: target.col + m.c + m.cols - 1 }));
      }
      this.selectRange({ r1: target.row, c1: target.col, r2: target.row + gh - 1, c2: target.col + gw - 1 }, target);
      return patches;
    });
    return error;
  }

  private pasteCell(sheetId: number, row: number, col: number, cell: ClipCell | null, oArg: PasteMode | PasteOptions, dRow: number, dCol: number, link?: { sheetId: number; row: number; col: number }): Patch {
    const o = pasteOptionsOf(oArg);
    const existing = this.wb.getCell(sheetId, row, col);
    const keepStyle = existing?.style ?? 0;
    const what = o.what;
    if (what === 'comments' || what === 'validation' || what === 'colWidths') return [];
    if (o.skipBlanks && (!cell || (cell.value === null && cell.formula === undefined))) return [];
    if (what === 'formats') return this.wb.setCell(sheetId, row, col, existing ? { value: existing.formula ? null : existing.value, formula: existing.formula?.text, style: cell?.style ?? 0, cse: existing.formula?.cse } : cell && cell.style ? { value: null, style: cell.style } : null);
    const keepsStyle = what === 'values' || what === 'formulas' || what === 'valuesNumFmt' || what === 'formulasNumFmt';
    if (!cell) {
      // pasting an empty source cell clears the destination
      if (keepsStyle) return existing ? this.wb.setCell(sheetId, row, col, { value: null, style: keepStyle }) : [];
      return existing ? this.wb.setCell(sheetId, row, col, null) : [];
    }
    let formula = cell.formula;
    if (formula && (dRow || dCol)) formula = printFormula(shiftRefs(parseFormula(formula), dRow, dCol));
    let style = keepsStyle ? keepStyle : cell.style;
    if (what === 'valuesNumFmt' || what === 'formulasNumFmt') style = this.wb.styles.derive(keepStyle, { numFmt: this.wb.styles.get(cell.style).numFmt });
    if (what === 'allNoBorders') {
      const es = this.wb.styles.get(keepStyle);
      style = this.wb.styles.derive(cell.style, { top: es.top, right: es.right, bottom: es.bottom, left: es.left });
    }
    const valuesOnly = what === 'values' || what === 'valuesNumFmt';
    if (link) {
      const prefix = link.sheetId === sheetId ? '' : `'${this.wb.sheet(link.sheetId).name.replace(/'/g, "''")}'!`;
      return this.wb.setCell(sheetId, row, col, { value: null, formula: prefix + formatA1(link.row, link.col), style });
    }
    if (o.op !== 'none') {
      // the operation combines the copied number with what is already there
      if (typeof cell.value !== 'number') return [];
      const sym = { add: '+', sub: '-', mul: '*', div: '/' }[o.op];
      if (existing?.formula) return this.wb.setCell(sheetId, row, col, { value: null, formula: `(${existing.formula.text})${sym}${cell.value}`, style });
      const cur = existing?.value ?? null;
      if (cur !== null && typeof cur !== 'number') return [];
      const a = cur ?? 0;
      const b = cell.value;
      const r = o.op === 'add' ? a + b : o.op === 'sub' ? a - b : o.op === 'mul' ? a * b : b === 0 ? E.DIV0 : a / b;
      return this.wb.setCell(sheetId, row, col, { value: r, style });
    }
    if (valuesOnly) return this.wb.setCell(sheetId, row, col, { value: cell.value, style });
    return this.wb.setCell(sheetId, row, col, formula ? { value: null, formula, style } : { value: cell.value, style });
  }

  /** Paste Special parts that do not live in the cells: comments, validation and column widths of the copied block. */
  private pasteExtras(id: number, o: PasteOptions, src: ClipData, origin: CellPos, th: number, tw: number): Patch[] {
    if (o.what !== 'comments' && o.what !== 'validation' && o.what !== 'colWidths' && o.what !== 'all' && o.what !== 'allTheme' && o.what !== 'allNoBorders') return [];
    const out: Patch[] = [];
    const sh = this.wb.sheet(src.sheetId);
    const dRow = origin.row - src.rect.r1;
    const dCol = origin.col - src.rect.c1;
    const map = (r: number, c: number) => (o.transpose ? { row: origin.row + (c - src.rect.c1), col: origin.col + (r - src.rect.r1) } : { row: r + dRow, col: c + dCol });
    const dest: Rect = { r1: origin.row, c1: origin.col, r2: origin.row + th - 1, c2: origin.col + tw - 1 };
    if (o.what === 'comments' || o.what === 'all' || o.what === 'allTheme' || o.what === 'allNoBorders') {
      const moved = sh.comments.filter((c) => rectContains(src.rect, c.row, c.col));
      if (moved.length || o.what === 'comments') {
        out.push(
          this.wb.editLayout(id, (s) => {
            if (o.what === 'comments') s.comments = s.comments.filter((c) => !rectContains(dest, c.row, c.col));
            for (const c of moved) {
              const p = map(c.row, c.col);
              s.comments = s.comments.filter((x) => !(x.row === p.row && x.col === p.col));
              s.comments.push({ ...c, row: p.row, col: p.col });
            }
          }),
        );
      }
    }
    if (o.what === 'validation' || o.what === 'all' || o.what === 'allTheme' || o.what === 'allNoBorders') {
      const rules = sh.validations.filter((v) => v.ranges.some((r) => rectsIntersect(r, src.rect)));
      if (rules.length || o.what === 'validation') {
        out.push(
          this.wb.editLayout(id, (s) => {
            s.validations = s.validations.map((v) => ({ ...v, ranges: v.ranges.flatMap((r) => subtractRect(r, dest)) })).filter((v) => v.ranges.length);
            for (const v of rules) {
              const parts: Rect[] = [];
              for (const r of v.ranges) {
                const x = intersectRect(r, src.rect);
                if (!x) continue;
                const a = map(x.r1, x.c1);
                const b = map(x.r2, x.c2);
                parts.push(normRect({ r1: a.row, c1: a.col, r2: b.row, c2: b.col }));
              }
              if (parts.length) s.validations.push({ ...v, id: `${v.id}-p${s.validations.length}`, ranges: parts });
            }
          }),
        );
      }
    }
    if (o.what === 'colWidths') {
      const widths = new Map<number, number>();
      for (let c = src.rect.c1; c <= src.rect.c2; c++) widths.set(c, this.wb.colWidth(src.sheetId, c));
      out.push(
        this.wb.editLayout(id, (s) => {
          for (const [c, w] of widths) s.colWidths.set(c + dCol, w);
        }),
      );
    }
    return out;
  }

  /** After a cut-paste within a sheet, make formulas that referenced the moved block follow it. */
  private redirectReferences(sheetId: number, src: Rect, dRow: number, dCol: number): Patch[] {
    const patches: Patch[] = [];
    const sheetName = this.wb.sheet(sheetId).name.toLowerCase();
    const inside = (row: number, col: number) => rectContains(src, row, col);
    for (const s of this.wb.sheets) {
      const edits: { row: number; col: number; formula: string; style: number }[] = [];
      for (const [k, c] of s.cells) {
        if (!c.formula) continue;
        let changed = false;
        const ast = mapNode(c.formula.ast, (n) => {
          const sheetOk = (name?: string) => (name ?? s.name).toLowerCase() === sheetName;
          if (n.t === 'ref' && sheetOk(n.sheet) && inside(n.a.row, n.a.col)) {
            changed = true;
            return { ...n, a: { ...n.a, row: n.a.row + dRow, col: n.a.col + dCol } };
          }
          if (n.t === 'range' && sheetOk(n.sheet) && !n.whole && inside(n.a.row, n.a.col) && inside(n.b.row, n.b.col)) {
            changed = true;
            return { ...n, a: { ...n.a, row: n.a.row + dRow, col: n.a.col + dCol }, b: { ...n.b, row: n.b.row + dRow, col: n.b.col + dCol } };
          }
          return undefined;
        });
        if (changed) edits.push({ row: keyRow(k), col: keyCol(k), formula: printFormula(ast), style: c.style });
      }
      for (const e of edits) patches.push(this.wb.setCell(s.id, e.row, e.col, { value: null, formula: e.formula, style: e.style }));
    }
    return patches;
  }

  // ---------------------------------------------------------------------------------- fill
  fillDown(): void {
    this.fillDir('down');
  }
  fillRight(): void {
    this.fillDir('right');
  }

  fillUp(): void {
    this.fillBackwards('up');
  }
  fillLeft(): void {
    this.fillBackwards('left');
  }

  /** Rellenar hacia arriba / a la izquierda: the last row (or column) of the selection is copied to the others. */
  private fillBackwards(dir: 'up' | 'left'): void {
    this.commitIfEditing();
    if (!this.prot.canEdit(this.sel.ranges)) return;
    this.run(dir === 'up' ? 'Rellenar hacia arriba' : 'Rellenar hacia la izquierda', () =>
      this.eachRange((r) => {
        const patches: Patch[] = [];
        const id = this.activeSheetId;
        if (dir === 'up' ? r.r1 === r.r2 : r.c1 === r.c2) return [];
        if (dir === 'up') {
          for (let col = r.c1; col <= r.c2; col++) {
            const src = this.snapshotCell(id, r.r2, col);
            for (let row = r.r1; row < r.r2; row++) patches.push(this.pasteCell(id, row, col, src, 'all', row - r.r2, 0));
          }
        } else {
          for (let row = r.r1; row <= r.r2; row++) {
            const src = this.snapshotCell(id, row, r.c2);
            for (let col = r.c1; col < r.c2; col++) patches.push(this.pasteCell(id, row, col, src, 'all', 0, col - r.c2));
          }
        }
        return patches.flat();
      }),
    );
  }

  /** Rellenar > Series: each column (or row) of the selection is filled from its first cell with a linear, growth or date series. Returns an error message. */
  fillSeriesWith(by: 'cols' | 'rows', o: SeriesOptions): string | null {
    this.commitIfEditing();
    if (!this.prot.canEdit(this.sel.ranges)) return null;
    const id = this.activeSheetId;
    let error: string | null = null;
    this.run('Rellenar series', () =>
      this.eachRange((r) => {
        const patches: Patch[] = [];
        const lines = by === 'cols' ? r.c2 - r.c1 + 1 : r.r2 - r.r1 + 1;
        const len = by === 'cols' ? r.r2 - r.r1 : r.c2 - r.c1;
        for (let l = 0; l < lines; l++) {
          const row0 = by === 'cols' ? r.r1 : r.r1 + l;
          const col0 = by === 'cols' ? r.c1 + l : r.c1;
          const seed = this.snapshotCell(id, row0, col0);
          if (!seed || seed.formula !== undefined || (typeof seed.value !== 'number' && o.type !== 'auto')) {
            error = 'El primer valor de la serie debe ser un número o una fecha.';
            return [];
          }
          let values: Scalar[];
          let count = len;
          if (len === 0) {
            count = typeof seed.value === 'number' ? seriesCountFor(seed.value, o) : 0;
            if (!count) {
              error = 'Indique un límite que se alcance con el incremento.';
              return [];
            }
          }
          if (o.type === 'auto') values = fillSeries([seed.value], count, { increment: true });
          else values = seriesAfter(seed.value as number, count, o);
          values.forEach((v, k) => {
            const row = by === 'cols' ? row0 + k + 1 : row0;
            const col = by === 'cols' ? col0 : col0 + k + 1;
            if (row < MAX_ROWS && col < MAX_COLS) patches.push(this.pasteCell(id, row, col, { value: v, style: seed.style }, 'all', 0, 0));
          });
          // cells after the limit are left empty, as Excel leaves them as they were
        }
        return patches.flat();
      }),
    );
    return error;
  }

  /** Rellenar > Justificar: the text of a column of cells is redistributed in lines that fit the width of the selection. Returns an error message. */
  justify(): string | null {
    this.commitIfEditing();
    const r = normRect(this.activeRange);
    if (!this.prot.canEdit(this.sel.ranges)) return null;
    const id = this.activeSheetId;
    const words: string[] = [];
    for (let row = r.r1; row <= r.r2; row++) {
      const v = this.wb.getValue(id, row, r.c1);
      if (typeof v === 'string' && v.trim()) words.push(...v.trim().split(/\s+/));
      else if (v !== null && typeof v !== 'string') return 'Solo se puede justificar texto.';
    }
    if (!words.length) return null;
    let px = 0;
    for (let c = r.c1; c <= r.c2; c++) px += this.wb.colWidth(id, c);
    const chars = Math.max(4, Math.floor((px - 6) / 6.8));
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      if (cur && (cur + ' ' + w).length > chars) {
        lines.push(cur);
        cur = w;
      } else cur = cur ? cur + ' ' + w : w;
    }
    if (cur) lines.push(cur);
    const need = r.r1 + lines.length - 1;
    if (need >= MAX_ROWS) return 'No hay sitio para justificar el texto.';
    for (let row = r.r2 + 1; row <= need; row++) if (this.wb.getCell(id, row, r.c1)?.value != null) return 'El texto no cabe: hay celdas con datos debajo del rango.';
    this.run('Justificar', () => {
      const patches: Patch[] = [];
      for (let row = r.r1; row <= Math.max(r.r2, need); row++) {
        const text = lines[row - r.r1];
        patches.push(this.wb.setCell(id, row, r.c1, text === undefined ? (this.wb.getCell(id, row, r.c1) ? { value: null, style: this.wb.getCell(id, row, r.c1)!.style } : null) : { value: text, style: this.wb.getCell(id, row, r.c1)?.style ?? 0 }));
      }
      return patches;
    });
    return null;
  }

  private fillDir(dir: 'down' | 'right'): void {
    this.commitIfEditing();
    if (!this.prot.canEdit(this.sel.ranges)) return;
    this.run(dir === 'down' ? 'Rellenar hacia abajo' : 'Rellenar hacia la derecha', () =>
      this.eachRange((r) => {
        const patches: Patch[] = [];
        const id = this.activeSheetId;
        if (dir === 'down' && r.r1 === r.r2) return [];
        if (dir === 'right' && r.c1 === r.c2) return [];
        const lines = dir === 'down' ? r.c2 - r.c1 + 1 : r.r2 - r.r1 + 1;
        const len = dir === 'down' ? r.r2 - r.r1 : r.c2 - r.c1;
        for (let l = 0; l < lines; l++) {
          const srcRow = dir === 'down' ? r.r1 : r.r1 + l;
          const srcCol = dir === 'down' ? r.c1 + l : r.c1;
          const src = this.snapshotCell(id, srcRow, srcCol);
          for (let k = 1; k <= len; k++) {
            const row = dir === 'down' ? srcRow + k : srcRow;
            const col = dir === 'down' ? srcCol : srcCol + k;
            patches.push(this.pasteCell(id, row, col, src, 'all', dir === 'down' ? k : 0, dir === 'right' ? k : 0));
          }
        }
        return patches.flat();
      }),
    );
  }

  /** Extend `src` to `target` (the fill handle). Target must share rows or columns with src. */
  fillTo(src: Rect, target: Rect, opts: { increment?: boolean } = {}): void {
    this.commitIfEditing();
    if (!this.prot.canEdit([target])) return;
    const id = this.activeSheetId;
    const s = normRect(src);
    const t = normRect(target);
    const down = t.r2 > s.r2 && t.c1 === s.c1 && t.c2 === s.c2;
    const up = t.r1 < s.r1 && t.c1 === s.c1 && t.c2 === s.c2;
    const right = t.c2 > s.c2 && t.r1 === s.r1 && t.r2 === s.r2;
    const left = t.c1 < s.c1 && t.r1 === s.r1 && t.r2 === s.r2;
    if (!down && !up && !right && !left) return;
    const vertical = down || up;
    const forward = down || right;
    this.run('Rellenar', () => {
      const patches: Patch[] = [];
      const lines = vertical ? s.c2 - s.c1 + 1 : s.r2 - s.r1 + 1;
      const n = vertical ? s.r2 - s.r1 + 1 : s.c2 - s.c1 + 1;
      const extra = vertical ? (down ? t.r2 - s.r2 : s.r1 - t.r1) : right ? t.c2 - s.c2 : s.c1 - t.c1;
      for (let l = 0; l < lines; l++) {
        // source cells in the order the fill walks through them
        const entries = Array.from({ length: n }, (_x, i) => {
          const row = vertical ? s.r1 + i : s.r1 + l;
          const col = vertical ? s.c1 + l : s.c1 + i;
          return { row, col, cell: this.snapshotCell(id, row, col) };
        });
        if (!forward) entries.reverse();
        const plain = entries.every((e) => e.cell && !e.cell.formula);
        const series = plain ? fillSeries(entries.map((e) => e.cell!.value), extra, { increment: opts.increment }) : null;
        for (let k = 1; k <= extra; k++) {
          const row = vertical ? (down ? s.r2 + k : s.r1 - k) : s.r1 + l;
          const col = vertical ? s.c1 + l : right ? s.c2 + k : s.c1 - k;
          const from = entries[(k - 1) % n]!;
          if (series && from.cell) patches.push(this.wb.setCell(id, row, col, { value: series[k - 1] ?? null, style: from.cell.style }));
          else patches.push(this.pasteCell(id, row, col, from.cell, 'all', row - from.row, col - from.col));
        }
      }
      this.selectRange({ r1: Math.min(s.r1, t.r1), c1: Math.min(s.c1, t.c1), r2: Math.max(s.r2, t.r2), c2: Math.max(s.c2, t.c2) }, this.sel.active);
      return patches;
    });
  }

  // ---------------------------------------------------------------------------------- structure
  /** Insertar celdas / Eliminar celdas: the cells of the selection are added or removed and the ones after them move. Returns an error message when it cannot be done. */
  shiftCells(dir: 'down' | 'right' | 'up' | 'left'): string | null {
    this.commitIfEditing();
    const id = this.activeSheetId;
    const r = normRect(this.activeRange);
    const insert = dir === 'down' || dir === 'right';
    const vertical = dir === 'down' || dir === 'up';
    if (!this.prot.allowed(insert ? (vertical ? 'insertRows' : 'insertColumns') : vertical ? 'deleteRows' : 'deleteColumns')) return null;
    if (this.blockedByPivot([r], id)) return null;
    const sheet = this.wb.sheet(id);
    const count = vertical ? r.r2 - r.r1 + 1 : r.c2 - r.c1 + 1;
    // the cells that move: everything beyond the rectangle along the shift
    const lastRow = Math.max(sheet.maxRow, r.r2);
    const lastCol = Math.max(sheet.maxCol, r.c2);
    const block: Rect = dir === 'down' ? { r1: r.r1, c1: r.c1, r2: lastRow, c2: r.c2 } : dir === 'right' ? { r1: r.r1, c1: r.c1, r2: r.r2, c2: lastCol } : dir === 'up' ? { r1: r.r2 + 1, c1: r.c1, r2: lastRow, c2: r.c2 } : { r1: r.r1, c1: r.c2 + 1, r2: r.r2, c2: lastCol };
    const dRow = dir === 'down' ? count : dir === 'up' ? -count : 0;
    const dCol = dir === 'right' ? count : dir === 'left' ? -count : 0;
    if (insert && (block.r2 + dRow >= MAX_ROWS || block.c2 + dCol >= MAX_COLS)) {
      const k = [...sheet.cells.keys()].some((q) => rectContains(block, keyRow(q), keyCol(q)) && (keyRow(q) + dRow >= MAX_ROWS || keyCol(q) + dCol >= MAX_COLS));
      if (k) return 'No se pueden insertar celdas: habría datos que saldrían de la hoja.';
    }
    const touched = (rect: Rect) => this.wb.sheet(id).merges.some((m) => rectsIntersect(m, rect) && !(rectContains(rect, m.r1, m.c1) && rectContains(rect, m.r2, m.c2)));
    if (touched(insert ? block : { r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 })) return 'No se puede cambiar parte de una celda combinada.';
    for (const [k, c] of sheet.cells) if (c.spillOf !== undefined && (rectContains(r, keyRow(k), keyCol(k)) || rectContains(block, keyRow(k), keyCol(k)))) return 'No se puede cambiar parte de una matriz.';
    this.run(insert ? 'Insertar celdas' : 'Eliminar celdas', () => {
      const patches: Patch[] = [];
      const moving: { row: number; col: number; snap: { value: Scalar; formula?: string; style: number; cse?: boolean } }[] = [];
      for (const [k, c] of sheet.cells) {
        const row = keyRow(k);
        const col = keyCol(k);
        if (!insert && rectContains(r, row, col)) {
          patches.push(this.wb.setCell(id, row, col, null));
          continue;
        }
        if (rectContains(block, row, col)) moving.push({ row, col, snap: { value: c.formula ? null : c.value, formula: c.formula?.text, style: c.style, cse: c.formula?.cse } });
      }
      // far cells first so that nothing is written over a cell that has not moved yet
      const along = (m: { row: number; col: number }) => (dRow ? m.row : m.col);
      moving.sort((x, y) => along(x) - along(y));
      const order = dRow > 0 || dCol > 0 ? moving.reverse() : moving;
      for (const m of order) {
        patches.push(this.wb.setCell(id, m.row, m.col, null));
        patches.push(this.wb.setCell(id, m.row + dRow, m.col + dCol, m.snap));
      }
      // merges, notes and validation of the moved block go with it
      patches.push(
        this.wb.editLayout(id, (s) => {
          s.merges = s.merges.map((m) => (rectContains(block, m.r1, m.c1) ? { r1: m.r1 + dRow, c1: m.c1 + dCol, r2: m.r2 + dRow, c2: m.c2 + dCol } : m)).filter((m) => insert || !rectContains(r, m.r1, m.c1));
          s.comments = s.comments.filter((c) => insert || !rectContains(r, c.row, c.col)).map((c) => (rectContains(block, c.row, c.col) ? { ...c, row: c.row + dRow, col: c.col + dCol } : c));
        }),
      );
      // references follow the cells (and a range that spans the place grows or shrinks)
      const shift = { sheet: sheet.name, rect: r, dir };
      for (const s of this.wb.sheets) {
        const edits: { row: number; col: number; formula: string; style: number; cse?: boolean }[] = [];
        for (const [k, c] of s.cells) {
          if (!c.formula) continue;
          const text = printFormula(adjustForCellShift(c.formula.ast, s.name, shift));
          if (text !== c.formula.text) edits.push({ row: keyRow(k), col: keyCol(k), formula: text, style: c.style, cse: c.formula.cse });
        }
        for (const e of edits) patches.push(this.wb.setCell(s.id, e.row, e.col, { value: null, formula: e.formula, style: e.style, cse: e.cse }));
      }
      return patches;
    });
    return null;
  }

  insertRows(): void {
    this.commitIfEditing();
    const r = this.activeRange;
    if (!this.prot.allowed('insertRows')) return;
    const n = r.r2 - r.r1 + 1;
    this.run('Insertar filas', () => this.wb.shiftStructure(this.activeSheetId, 'row', r.r1, n));
  }
  insertCols(): void {
    this.commitIfEditing();
    const r = this.activeRange;
    if (!this.prot.allowed('insertColumns')) return;
    const n = r.c2 - r.c1 + 1;
    this.run('Insertar columnas', () => this.wb.shiftStructure(this.activeSheetId, 'col', r.c1, n));
  }
  deleteRows(): void {
    this.commitIfEditing();
    const r = this.activeRange;
    if (!this.prot.allowed('deleteRows') || this.prot.hasLockedCells([{ r1: r.r1, r2: r.r2, c1: 0, c2: MAX_COLS - 1 }])) return;
    this.run('Eliminar filas', () => this.wb.shiftStructure(this.activeSheetId, 'row', r.r1, -(r.r2 - r.r1 + 1)));
  }
  deleteCols(): void {
    this.commitIfEditing();
    const r = this.activeRange;
    if (!this.prot.allowed('deleteColumns') || this.prot.hasLockedCells([{ r1: 0, r2: MAX_ROWS - 1, c1: r.c1, c2: r.c2 }])) return;
    this.run('Eliminar columnas', () => this.wb.shiftStructure(this.activeSheetId, 'col', r.c1, -(r.c2 - r.c1 + 1)));
  }

  // ---------------------------------------------------------------------------------- sheets
  addSheet(): void {
    if (!this.prot.structureOpen()) return;
    this.commitIfEditing();
    const s = this.wb.addSheet();
    this.activeSheetId = s.id;
    this.dirty = true;
    this.touch();
  }

  renameSheet(id: number, name: string): string | null {
    if (!this.prot.structureOpen()) return MSG_BOOK;
    const clean = name.trim();
    if (!clean || /[\\/?*[\]:]/.test(clean) || clean.length > 31) return 'El nombre de la hoja no es válido (máx. 31 caracteres, sin \\ / ? * [ ] :).';
    try {
      this.wb.renameSheet(id, clean);
    } catch (e) {
      return (e as Error).message;
    }
    this.dirty = true;
    this.touch();
    return null;
  }

  get visibleSheets(): Sheet[] {
    return this.wb.sheets.filter((s) => !s.state);
  }

  hideSheet(id: number): string | null {
    if (!this.prot.structureOpen()) return MSG_BOOK;
    if (this.visibleSheets.length <= 1) return t('El libro necesita al menos una hoja visible.');
    const idx = this.visibleSheets.findIndex((s) => s.id === id);
    this.wb.sheet(id).state = 'hidden';
    if (this.activeSheetId === id) this.activeSheetId = this.visibleSheets[Math.max(0, idx - 1)]!.id;
    this.dirty = true;
    this.touch();
    return null;
  }

  unhideSheet(id: number): void {
    if (!this.prot.structureOpen()) return;
    const s = this.wb.sheet(id);
    if (s.state === 'veryHidden') return;
    s.state = undefined;
    this.activeSheetId = id;
    this.dirty = true;
    this.touch();
  }

  /** Move or Copy Sheet: `before` is the sheet it goes in front of (null: at the end). */
  moveCopySheet(id: number, before: number | null, copy: boolean): void {
    if (!this.prot.structureOpen()) return;
    if (copy) this.duplicateSheet(id);
    const moving = copy ? this.activeSheetId : id;
    const sheets = this.wb.sheets.filter((s) => s.id !== moving);
    const at = before === null ? sheets.length : sheets.findIndex((s) => s.id === before);
    this.moveSheet(moving, at < 0 ? sheets.length : at);
    this.activateSheet(moving);
  }

  /** Grouped sheets (Ctrl or Shift on the tabs): what is typed or formatted in one is done in all of them. */
  group = new Set<number>();

  /** The ids of the sheets of the group that exist and are shown (empty when there is no group). */
  groupIds(): number[] {
    const ids = this.wb.sheets.filter((s) => this.group.has(s.id) && !s.state).map((s) => s.id);
    return ids.length > 1 ? ids : [];
  }

  get isGrouped(): boolean {
    return this.groupIds().includes(this.activeSheetId);
  }

  toggleGroup(id: number): void {
    const cur = new Set(this.groupIds().length ? this.groupIds() : [this.activeSheetId]);
    if (cur.has(id)) {
      if (id !== this.activeSheetId) cur.delete(id);
    } else cur.add(id);
    this.group = cur.size > 1 ? cur : new Set();
    this.touch();
  }

  groupRange(id: number): void {
    const list = this.wb.sheets.filter((s) => !s.state).map((s) => s.id);
    const a = list.indexOf(this.activeSheetId);
    const b = list.indexOf(id);
    if (a < 0 || b < 0) return;
    this.group = new Set(list.slice(Math.min(a, b), Math.max(a, b) + 1));
    if (this.group.size < 2) this.group = new Set();
    this.touch();
  }

  groupAll(): void {
    const list = this.wb.sheets.filter((s) => !s.state).map((s) => s.id);
    this.group = list.length > 1 ? new Set(list) : new Set();
    this.touch();
  }

  ungroup(): void {
    this.group = new Set();
    this.touch();
  }

  /** View > Split: panes of the given size in px at 100% (null removes the split). Freezing and splitting exclude each other. */
  setSplit(sp: { x: number; y: number } | null): void {
    const s = this.sheet;
    if (sp) s.freeze = { rows: 0, cols: 0 };
    if (sp) s.split = { x: Math.max(0, Math.round(sp.x)), y: Math.max(0, Math.round(sp.y)) };
    else delete s.split;
    this.view.leftX = 0;
    this.view.topY = 0;
    this.layoutVersion++;
    this.dirty = true;
    this.touch();
  }

  toggleHeadings(): void {
    const s = this.sheet;
    s.showHeadings = s.showHeadings === false ? true : false;
    this.layoutVersion++;
    this.dirty = true;
    this.touch();
  }

  setViewMode(mode: 'normal' | 'pageBreak' | 'pageLayout'): void {
    this.viewMode = mode;
    this.layoutVersion++;
    this.touch();
  }

  toggleFormulaBar(): void {
    this.showFormulaBar = !this.showFormulaBar;
    this.touch();
  }

  // ------------------------------------------------------------------------------------------ custom views
  saveCustomView(name: string, zoom: number): string | null {
    const nm = name.trim();
    if (!nm) return t('Escribe un nombre para la vista.');
    const s = this.sheet;
    const view: SavedView = {
      name: nm,
      sheetId: s.id,
      hiddenRows: [...s.hiddenRows],
      hiddenCols: [...s.hiddenCols],
      autoFilter: structuredClone(s.autoFilter),
      print: structuredClone(s.print),
      sel: cloneSel(this.sel),
      zoom,
    };
    this.customViews = [...this.customViews.filter((v) => !(v.name.toLowerCase() === nm.toLowerCase() && v.sheetId === s.id)), view];
    this.touch();
    return null;
  }

  showCustomView(name: string, sheetId: number): number | null {
    const v = this.customViews.find((x) => x.name === name && x.sheetId === sheetId);
    if (!v || !this.wb.sheets.some((s) => s.id === sheetId)) return null;
    this.activateSheet(sheetId);
    this.run('Vista personalizada', () =>
      this.wb.editLayout(sheetId, (s) => {
        s.hiddenRows = new Set(v.hiddenRows);
        s.hiddenCols = new Set(v.hiddenCols);
        s.autoFilter = structuredClone(v.autoFilter);
        s.print = structuredClone(v.print);
        applyAutoFilter(this.wb, s);
      }),
    );
    this.selectRange(v.sel.ranges[v.sel.ranges.length - 1]!, v.sel.active);
    return v.zoom;
  }

  deleteCustomView(name: string, sheetId: number): void {
    this.customViews = this.customViews.filter((v) => !(v.name === name && v.sheetId === sheetId));
    this.touch();
  }

  deleteSheet(id: number): void {
    if (!this.prot.structureOpen()) return;
    if (this.wb.sheets.length <= 1) return;
    const idx = this.wb.sheets.findIndex((s) => s.id === id);
    this.wb.removeSheet(id);
    this.views.delete(id);
    if (this.activeSheetId === id) this.activeSheetId = this.wb.sheets[Math.max(0, idx - 1)]!.id;
    // sheet removal is not undoable yet: clear history so undo cannot reference the sheet
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = true;
    this.touch();
  }

  duplicateSheet(id: number): void {
    if (!this.prot.structureOpen()) return;
    const src = this.wb.sheet(id);
    const idx = this.wb.sheets.indexOf(src);
    let name = `${src.name} (2)`;
    for (let i = 3; this.wb.sheetByName(name); i++) name = `${src.name} (${i})`;
    const copy = this.wb.addSheet(name, idx + 1);
    this.wb.transact(() => {
      for (const [k, c] of src.cells) {
        if (c.spillOf !== undefined) continue;
        this.wb.setCell(copy.id, keyRow(k), keyCol(k), { value: c.formula ? null : c.value, formula: c.formula?.text, style: c.style });
      }
    });
    copy.colWidths = new Map(src.colWidths);
    copy.rowHeights = new Map(src.rowHeights);
    copy.merges = src.merges.map((m) => ({ ...m }));
    copy.freeze = { ...src.freeze };
    copy.tabColor = src.tabColor;
    copy.hiddenRows = new Set(src.hiddenRows);
    copy.hiddenCols = new Set(src.hiddenCols);
    copy.condFormats = structuredClone(src.condFormats);
    copy.validations = structuredClone(src.validations);
    copy.hyperlinks = structuredClone(src.hyperlinks);
    copy.print = structuredClone(src.print);
    copy.showGrid = src.showGrid;
    copy.showHeadings = src.showHeadings;
    if (src.outline) copy.outline = { ...src.outline, rows: new Map(src.outline.rows), cols: new Map(src.outline.cols) };
    this.activeSheetId = copy.id;
    this.layoutVersion++;
    this.dirty = true;
    this.touch();
  }

  moveSheet(id: number, toIndex: number): void {
    if (!this.prot.structureOpen()) return;
    const from = this.wb.sheets.findIndex((s) => s.id === id);
    if (from < 0) return;
    const [s] = this.wb.sheets.splice(from, 1);
    this.wb.sheets.splice(Math.max(0, Math.min(this.wb.sheets.length, toIndex)), 0, s!);
    this.dirty = true;
    this.touch();
  }

  setTabColor(id: number, color: string | undefined): void {
    this.wb.sheet(id).tabColor = color;
    this.dirty = true;
    this.touch();
  }

  // ---------------------------------------------------------------------------------- data
  /** Sort the rows of a range by one column. Formulas keep working relative to their new row. */
  sortRange(rect: Rect, byCol: number, ascending: boolean, hasHeader: boolean): void {
    this.commitIfEditing();
    const r = normRect(rect);
    if (!this.prot.allowed('sort') || !this.prot.canEdit([r])) return;
    const id = this.activeSheetId;
    const top = hasHeader ? r.r1 + 1 : r.r1;
    if (top >= r.r2 || byCol < r.c1 || byCol > r.c2) return;
    this.run('Ordenar', () => {
      const rows: { from: number; key: Scalar; cells: (ClipCell | null)[] }[] = [];
      for (let row = top; row <= r.r2; row++) {
        rows.push({ from: row, key: this.wb.getValue(id, row, byCol), cells: Array.from({ length: r.c2 - r.c1 + 1 }, (_x, j) => this.snapshotCell(id, row, r.c1 + j)) });
      }
      const rank = (v: Scalar) => (v === null ? 4 : isErr(v) ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
      const cmp = (a: Scalar, b: Scalar): number => {
        const ra = rank(a);
        const rb = rank(b);
        if (ra !== rb) return ra - rb;
        if (typeof a === 'number' && typeof b === 'number') return a - b;
        if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, this.locale, { sensitivity: 'accent' });
        return Number(a) - Number(b);
      };
      const sorted = [...rows].sort((x, y) => {
        const blank = rank(x.key) === 4 || rank(y.key) === 4;
        const c = cmp(x.key, y.key);
        return blank ? c : ascending ? c : -c;
      });
      const patches: Patch[] = [];
      sorted.forEach((item, i) => {
        const newRow = top + i;
        item.cells.forEach((cell, j) => {
          patches.push(this.pasteCell(id, newRow, r.c1 + j, cell, 'all', newRow - item.from, 0));
        });
      });
      return patches;
    });
  }

  removeDuplicates(rect: Rect, hasHeader: boolean): number {
    const r = normRect(rect);
    if (!this.prot.canEdit([r])) return 0;
    const id = this.activeSheetId;
    const top = hasHeader ? r.r1 + 1 : r.r1;
    const seen = new Set<string>();
    const keep: number[] = [];
    for (let row = top; row <= r.r2; row++) {
      const key = Array.from({ length: r.c2 - r.c1 + 1 }, (_x, j) => {
        const v = this.wb.getValue(id, row, r.c1 + j);
        return typeof v === 'string' ? `s:${v.toLowerCase()}` : `${typeof v}:${String(v)}`;
      }).join('\u0001');
      if (!seen.has(key)) {
        seen.add(key);
        keep.push(row);
      }
    }
    const removed = r.r2 - top + 1 - keep.length;
    if (removed <= 0) return 0;
    this.run('Quitar duplicados', () => {
      const patches: Patch[] = [];
      const snaps = keep.map((row) => Array.from({ length: r.c2 - r.c1 + 1 }, (_x, j) => ({ cell: this.snapshotCell(id, row, r.c1 + j), row })));
      snaps.forEach((line, i) => line.forEach((s, j) => patches.push(this.pasteCell(id, top + i, r.c1 + j, s.cell, 'all', top + i - s.row, 0))));
      for (let row = top + keep.length; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) patches.push(this.wb.setCell(id, row, col, null));
      return patches;
    });
    return removed;
  }

  // ---------------------------------------------------------------------------------------------- outline and subtotals
  /** What the selection says about grouping: whole rows, whole columns, or unclear (Excel then asks). */
  get outlineAxis(): 'row' | 'col' | null {
    const r = this.activeRange;
    if (r.c1 === 0 && r.c2 === MAX_COLS - 1) return 'row';
    if (r.r1 === 0 && r.r2 === MAX_ROWS - 1) return 'col';
    return null;
  }

  groupLines(axis: 'row' | 'col'): void {
    this.commitIfEditing();
    if (!this.prot.allowed(axis === 'row' ? 'formatRows' : 'formatColumns')) return;
    const r = this.activeRange;
    const [a, b] = axis === 'row' ? [r.r1, r.r2] : [r.c1, r.c2];
    let ok = true;
    this.run('Agrupar', () => this.wb.editLayout(this.activeSheetId, (sh) => void (ok = groupLines(sh, axis, a, b))));
    if (!ok) this.setNotice(t('Un esquema admite como máximo 8 niveles.'));
  }

  ungroupLines(axis: 'row' | 'col'): void {
    this.commitIfEditing();
    if (!this.prot.allowed(axis === 'row' ? 'formatRows' : 'formatColumns')) return;
    const r = this.activeRange;
    const [a, b] = axis === 'row' ? [r.r1, r.r2] : [r.c1, r.c2];
    this.run('Desagrupar', () => this.wb.editLayout(this.activeSheetId, (sh) => ungroupLines(sh, axis, a, b)));
  }

  /** Data > Clear Outline: every level of the sheet goes, the lines that were hidden by a collapsed group are shown. */
  clearOutlineAll(): void {
    if (!this.sheet.outline) return;
    this.run('Borrar esquema', () =>
      this.wb.editLayout(this.activeSheetId, (sh) => {
        clearOutline(sh, 'row');
        clearOutline(sh, 'col');
      }),
    );
  }

  showOutlineLevel(axis: 'row' | 'col', n: number): void {
    this.run('Mostrar nivel', () => this.wb.editLayout(this.activeSheetId, (sh) => showLevels(sh, axis, n)));
  }

  toggleOutline(axis: 'row' | 'col', g: OutlineGroup): void {
    this.run(g.collapsed ? 'Expandir grupo' : 'Contraer grupo', () => this.wb.editLayout(this.activeSheetId, (sh) => toggleGroup(sh, axis, g)));
  }

  /** Expand or collapse every group at the cursor (Show Detail / Hide Detail). */
  showDetail(show: boolean): void {
    const r = this.activeRange;
    const rowG = outlineGroups(this.sheet, 'row').filter((g) => g.collapsed === show && g.from <= r.r2 && g.to >= r.r1);
    const row = this.sel.active.row;
    const pick = rowG.filter((g) => g.summary === row || (g.from <= row && g.to >= row)).sort((a, b) => b.level - a.level)[0];
    if (pick) this.toggleOutline('row', pick);
    else {
      const col = this.sel.active.col;
      const cg = outlineGroups(this.sheet, 'col').filter((g) => g.collapsed === show && (g.summary === col || (g.from <= col && g.to >= col))).sort((a, b) => b.level - a.level)[0];
      if (cg) this.toggleOutline('col', cg);
    }
  }

  /** The rows of a region that already are subtotals (a SUBTOTAL formula in any cell). */
  subtotalRowsIn(r: Rect): number[] {
    const id = this.activeSheetId;
    const rows: number[] = [];
    for (let row = r.r1 + 1; row <= r.r2; row++) {
      for (let col = r.c1; col <= r.c2; col++) {
        const f = this.wb.getCell(id, row, col)?.formula?.text;
        if (f && /^=?\s*SUBTOTAL\(/i.test(f)) {
          rows.push(row);
          break;
        }
      }
    }
    return rows;
  }

  /** Data > Subtotal. The first row of the region is the header and the rows must be sorted by the grouping column. */
  applySubtotals(rect: Rect, o: SubtotalOptions & { replace: boolean }): string | null {
    this.commitIfEditing();
    const r0 = normRect(rect);
    if (!this.prot.canEdit([r0])) return t('La hoja está protegida.');
    if (r0.r2 - r0.r1 < 1) return t('Necesitas una fila de encabezado y al menos una fila de datos.');
    const id = this.activeSheetId;
    let error: string | null = null;
    this.run('Subtotal', () =>
      this.wb.transact(() => {
        let r = r0;
        if (o.replace) {
          const old = this.subtotalRowsIn(r).sort((a, b) => b - a);
          for (const row of old) this.wb.shiftStructure(id, 'row', row, -1);
          r = { ...r, r2: r.r2 - old.length };
        }
        const existing = new Set(this.subtotalRowsIn(r));
        const dataRows: number[] = [];
        for (let row = r.r1 + 1; row <= r.r2; row++) dataRows.push(row);
        const groups = dataRows.map((row) => this.wb.getValue(id, row, r.c1 + o.groupCol) as Scalar);
        const plan = planSubtotals(groups, dataRows.map((row) => existing.has(row)), o, t);
        // new rows go in from the bottom up so the rows above keep their numbers
        const inserts = new Map<number, number>();
        let seen = 0;
        for (const e of plan) {
          if (e.kind === 'data') seen++;
          else inserts.set(seen, (inserts.get(seen) ?? 0) + 1);
        }
        for (const at of [...inserts.keys()].sort((a, b) => b - a)) this.wb.shiftStructure(id, 'row', r.r1 + 1 + at, inserts.get(at)!);
        const lastRow = r.r1 + plan.length;
        const levels = new Map<number, number>();
        plan.forEach((e, k) => {
          const row = r.r1 + 1 + k;
          if (e.kind === 'data') {
            levels.set(row, 2);
            return;
          }
          levels.set(row, e.kind === 'sub' ? 1 : 0);
          this.wb.setInput(id, row, r.c1 + o.groupCol, e.label);
          for (const c of o.totalCols) {
            const col = r.c1 + c;
            const range = formatRect({ r1: r.r1 + 1 + e.from, c1: col, r2: r.r1 + 1 + e.to, c2: col });
            this.wb.setInput(id, row, col, `=SUBTOTAL(${o.fn},${range})`);
          }
          this.wb.formatRange(id, { r1: row, r2: row, c1: r.c1, c2: r.c2 }, { bold: true });
        });
        this.wb.editLayout(id, (sh) => {
          const out = (sh.outline ??= newOutline());
          out.summaryBelow = o.below;
          for (let row = r.r1 + 1; row <= lastRow; row++) {
            const lv = levels.get(row) ?? 0;
            if (lv > 0) out.rows.set(row, lv);
            else out.rows.delete(row);
            sh.hiddenRows.delete(row);
          }
        });
        this.selectRange({ ...r, r2: lastRow });
      }),
    );
    return error;
  }

  /** Data > Subtotal > Remove All. */
  removeSubtotals(rect: Rect): number {
    this.commitIfEditing();
    const r = normRect(rect);
    const rows = this.subtotalRowsIn(r).sort((a, b) => b - a);
    if (!rows.length || !this.prot.canEdit([r])) return 0;
    const id = this.activeSheetId;
    this.run('Quitar subtotales', () =>
      this.wb.transact(() => {
        for (const row of rows) this.wb.shiftStructure(id, 'row', row, -1);
        this.wb.editLayout(id, (sh) => {
          for (let row = r.r1; row <= r.r2; row++) {
            sh.outline?.rows.delete(row);
            sh.hiddenRows.delete(row);
          }
        });
      }),
    );
    return rows.length;
  }

  /** Data > Advanced Filter. `copyTo` is the top-left cell of the destination, or null to filter in place. */
  applyAdvancedFilter(f: AdvancedFilter, copyTo: { row: number; col: number } | null): string | null {
    this.commitIfEditing();
    const id = this.activeSheetId;
    if (!copyTo) {
      if (!this.prot.allowed('autoFilter')) return t('La hoja está protegida.');
      let shown = 0;
      this.run('Filtro avanzado', () =>
        this.wb.editLayout(id, (sh) => {
          sh.advanced = f;
          sh.filterHidden = new Set();
          applyAutoFilter(this.wb, sh);
          shown = advancedMatches(sh, f).length;
        }),
      );
      this.setNotice(t('{n} registros de {total}', { n: shown, total: normRect(f.list).r2 - normRect(f.list).r1 }));
      return null;
    }
    const grid = advancedCopy(this.wb, this.sheet, f, null);
    const dest = { r1: copyTo.row, c1: copyTo.col, r2: copyTo.row + grid.length - 1, c2: copyTo.col + (grid[0]?.length ?? 1) - 1 };
    if (!this.prot.canEdit([dest])) return t('La hoja está protegida.');
    this.run('Filtro avanzado', () =>
      this.wb.transact(() => {
        grid.forEach((line, i) => line.forEach((v, j) => this.wb.setInput(id, copyTo.row + i, copyTo.col + j, v === null ? '' : typeof v === 'string' ? (v.startsWith('=') ? "'" + v : v) : String(v))));
      }),
    );
    return null;
  }

  /** A reference typed by the user: `B2:C9`, `Hoja2!B2:C9` or `'Mis datos'!B2:C9`. */
  resolveRange(text: string): { sheetId: number; rect: Rect } | null {
    const m = /^(?:(?:'((?:[^']|'')+)'|([^'!]+))!)?(.+)$/.exec(text.trim());
    if (!m) return null;
    const name = (m[1] ?? m[2])?.replace(/''/g, "'");
    const sheet = name ? this.wb.sheets.find((x) => x.name.toLowerCase() === name.toLowerCase()) : this.sheet;
    if (!sheet) return null;
    const [a, b] = m[3]!.replace(/\$/g, '').toUpperCase().split(':');
    const p = a ? parseA1(a) : null;
    const q = b ? parseA1(b) : p;
    if (!p || !q) return null;
    return { sheetId: sheet.id, rect: normRect({ r1: p.row, c1: p.col, r2: q.row, c2: q.col }) };
  }

  /** Data > Flash Fill (Ctrl+E): learns the pattern from the filled cells of the column and fills the empty ones below. */
  flashFill(): string | null {
    this.commitIfEditing();
    const id = this.activeSheetId;
    const col = this.sel.active.col;
    const at = this.sel.active.row;
    if (col === 0) return t('Relleno rápido necesita datos en las columnas a la izquierda.');
    const text = (r: number, c: number): string => {
      const v = this.wb.getValue(id, r, c);
      return v === null || v === undefined ? '' : this.display(id, r, c).text;
    };
    // the columns on the left that carry data on the cursor row (up to 6, contiguous)
    const srcCols: number[] = [];
    for (let c = col - 1; c >= 0 && srcCols.length < 6; c--) {
      let any = false;
      for (let r = Math.max(0, at - 3); r <= at + 3 && !any; r++) if (text(r, c) !== '') any = true;
      if (!any) break;
      srcCols.unshift(c);
    }
    if (!srcCols.length) return t('Relleno rápido necesita datos en las columnas a la izquierda.');
    const rowText = (r: number) => srcCols.map((c) => text(r, c));
    const hasSrc = (r: number) => rowText(r).some((x) => x !== '');
    // region: up from the cursor while the column has examples, down while the sources have data
    let top = at;
    while (top > 0 && (text(top - 1, col) !== '' || (hasSrc(top - 1) && top - 1 >= at - 1))) top--;
    let bottom = at;
    while (hasSrc(bottom + 1)) bottom++;
    const examples: { row: string[]; out: string }[] = [];
    const targets: number[] = [];
    for (let r = top; r <= bottom; r++) {
      if (!hasSrc(r)) continue;
      if (text(r, col) !== '') examples.push({ row: rowText(r), out: text(r, col) });
      else targets.push(r);
    }
    if (!examples.length) return t('Escribe primero un ejemplo del resultado en la columna.');
    if (!targets.length) return t('No hay celdas vacías que rellenar.');
    const out = flashFill(examples, targets.map((r) => rowText(r)));
    if (out.every((x) => x === null)) return t('No se detectó ningún patrón.');
    if (!this.prot.canEdit([{ r1: targets[0]!, r2: targets.at(-1)!, c1: col, c2: col }])) return t('La hoja está protegida.');
    this.run('Relleno rápido', () =>
      this.wb.transact(() => {
        targets.forEach((r, i) => {
          const v = out[i];
          if (v !== null && v !== undefined) this.wb.setCell(id, r, col, { value: v, style: this.wb.getCell(id, r, col)?.style ?? 0 });
        });
      }),
    );
    return null;
  }

  /** Data > What-If > Goal Seek. Nothing is changed unless a solution is found (or `apply` is false: only report). */
  goalSeek(setCell: string, goal: number, changeCell: string, apply = true): { ok: boolean; message: string; x?: number; fx?: number } {
    this.commitIfEditing();
    const s = this.resolveRange(setCell);
    const c = this.resolveRange(changeCell);
    if (!s || s.rect.r1 !== s.rect.r2 || s.rect.c1 !== s.rect.c2) return { ok: false, message: t('La celda que se define debe ser una sola celda.') };
    if (!c || c.rect.r1 !== c.rect.r2 || c.rect.c1 !== c.rect.c2) return { ok: false, message: t('La celda que cambia debe ser una sola celda.') };
    if (s.sheetId !== c.sheetId) return { ok: false, message: t('Las dos celdas deben estar en la misma hoja.') };
    const id = s.sheetId;
    if (!this.wb.getCell(id, s.rect.r1, s.rect.c1)?.formula) return { ok: false, message: t('La celda que se define debe contener una fórmula.') };
    const start = this.wb.getCell(id, c.rect.r1, c.rect.c1);
    if (start?.formula) return { ok: false, message: t('La celda que cambia debe contener un valor, no una fórmula.') };
    const x0 = typeof start?.value === 'number' ? start.value : 0;
    const undo: Patch[] = [];
    const f = (x: number): number | null => {
      undo.push(this.wb.setInput(id, c.rect.r1, c.rect.c1, String(x)));
      const v = this.wb.getValue(id, s.rect.r1, s.rect.c1);
      return typeof v === 'number' ? v : null;
    };
    const res = goalSeek(f, goal, x0);
    for (const p of undo.reverse()) this.wb.applyPatch(p, true);
    if (!res.found) return { ok: false, message: t('Buscar objetivo no encontró una solución.'), x: res.x, fx: res.fx };
    if (apply) {
      if (!this.prot.canEdit([c.rect])) return { ok: false, message: t('La hoja está protegida.') };
      this.run('Buscar objetivo', () => this.wb.setInput(id, c.rect.r1, c.rect.c1, String(res.x)));
    }
    return { ok: true, message: t('Buscar objetivo encontró una solución.'), x: res.x, fx: res.fx };
  }

  /** Data > Consolidate. The result goes in a destination cell of the active sheet (values, not links). */
  consolidate(sources: string[], fn: ConsolidateFn, byLabels: { top: boolean; left: boolean } | null, dest: string): string | null {
    this.commitIfEditing();
    const at = parseA1(dest.trim().toUpperCase());
    if (!at) return t('El destino debe ser una celda, por ejemplo B2.');
    const mats: Scalar[][][] = [];
    for (const text of sources) {
      const r = this.resolveRange(text);
      if (!r) return t('La referencia «{ref}» no es válida.', { ref: text });
      const m: Scalar[][] = [];
      for (let row = r.rect.r1; row <= r.rect.r2; row++) m.push(Array.from({ length: r.rect.c2 - r.rect.c1 + 1 }, (_x, j) => (this.wb.getValue(r.sheetId, row, r.rect.c1 + j) ?? null) as Scalar));
      mats.push(m);
    }
    if (!mats.length) return t('Agrega al menos una referencia.');
    const out = byLabels && (byLabels.top || byLabels.left) ? consolidateByLabels(mats, fn, byLabels.top, byLabels.left) : consolidateByPosition(mats, fn);
    const dr = { r1: at.row, c1: at.col, r2: at.row + out.length - 1, c2: at.col + Math.max(...out.map((l) => l.length)) - 1 };
    if (!this.prot.canEdit([dr])) return t('La hoja está protegida.');
    this.writeGrid(at.row, at.col, out.map((l) => l.map((v) => ({ value: v }))), 'Consolidar');
    this.selectRange(dr);
    return null;
  }

  /** Data > Forecast Sheet (linear): a new sheet with the history, the forecast and its confidence limits as formulas. */
  forecastSheet(valuesRef: string, timesRef: string, periods: number, confidence: number): string | null {
    this.commitIfEditing();
    const v = this.resolveRange(valuesRef);
    if (!v || v.rect.c1 !== v.rect.c2) return t('Los valores deben estar en una sola columna.');
    const tm = timesRef.trim() ? this.resolveRange(timesRef) : null;
    if (timesRef.trim() && (!tm || tm.rect.c1 !== tm.rect.c2 || tm.rect.r2 - tm.rect.r1 !== v.rect.r2 - v.rect.r1)) return t('La escala de tiempo debe ser una columna del mismo tamaño que los valores.');
    if (!this.prot.structureOpen()) return MSG_BOOK;
    const n = v.rect.r2 - v.rect.r1 + 1;
    const ys: number[] = [];
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const y = this.wb.getValue(v.sheetId, v.rect.r1 + i, v.rect.c1);
      const x = tm ? this.wb.getValue(tm.sheetId, tm.rect.r1 + i, tm.rect.c1) : i + 1;
      if (typeof y !== 'number' || typeof x !== 'number') return t('Los valores y la escala de tiempo deben ser números o fechas.');
      ys.push(y);
      xs.push(x);
    }
    if (n < 3) return t('Hacen falta al menos 3 puntos.');
    if (!Number.isInteger(periods) || periods < 1 || periods > 1000) return t('Los periodos a prever deben ser un entero de 1 a 1000.');
    if (!(confidence > 0 && confidence < 1)) return t('El nivel de confianza debe estar entre 0 y 1.');
    const diffs = xs.slice(1).map((x, i) => x - xs[i]!);
    const step = [...diffs].sort((a, b) => a - b)[Math.floor(diffs.length / 2)]!;
    if (!(step > 0)) return t('La escala de tiempo debe crecer.');
    const qual = (sheetId: number) => {
      const nm = this.wb.sheet(sheetId).name;
      return /^[A-Za-z_][\w.]*$/.test(nm) ? nm : `'${nm.replace(/'/g, "''")}'`;
    };
    const yRef = `${qual(v.sheetId)}!${formatRect(v.rect)}`;
    const xRef = tm ? `${qual(tm.sheetId)}!${formatRect(tm.rect)}` : null;
    const sh = this.wb.addSheet();
    const id = sh.id;
    this.activeSheetId = id;
    // when there is no time column the history is numbered 1..n on the new sheet itself
    const total = n + periods;
    const xs0 = xRef ?? `$A$2:$A$${n + 1}`;
    this.run('Hoja de previsión', () =>
      this.wb.transact(() => {
        ['Tiempo', 'Valor histórico', 'Previsión', 'Límite de confianza inferior', 'Límite de confianza superior'].forEach((h, j) => this.wb.setInput(id, 0, j, t(h)));
        for (let i = 0; i < total; i++) {
          const row = i + 1;
          const r1 = row + 1;
          if (i < n) {
            this.wb.setInput(id, row, 0, xRef ? `=${qual(tm!.sheetId)}!${formatA1(tm!.rect.r1 + i, tm!.rect.c1)}` : String(i + 1));
            this.wb.setInput(id, row, 1, `=${qual(v.sheetId)}!${formatA1(v.rect.r1 + i, v.rect.c1)}`);
          } else {
            this.wb.setInput(id, row, 0, `=A${r1 - 1}+${step}`);
          }
          if (i >= n - 1) {
            this.wb.setInput(id, row, 2, i === n - 1 ? `=B${r1}` : `=FORECAST.LINEAR(A${r1},${yRef},${xs0})`);
            if (i >= n) {
              const half = `T.INV.2T(${1 - confidence},${n - 2})*STEYX(${yRef},${xs0})*SQRT(1+1/${n}+(A${r1}-AVERAGE(${xs0}))^2/DEVSQ(${xs0}))`;
              this.wb.setInput(id, row, 3, `=C${r1}-${half}`);
              this.wb.setInput(id, row, 4, `=C${r1}+${half}`);
            } else {
              this.wb.setInput(id, row, 3, `=C${r1}`);
              this.wb.setInput(id, row, 4, `=C${r1}`);
            }
          }
        }
        this.wb.formatRange(id, { r1: 0, r2: 0, c1: 0, c2: 4 }, { bold: true });
      }),
    );
    this.wb.editLayout(id, (x) => [0, 1, 2, 3, 4].forEach((c) => x.colWidths.set(c, c === 0 ? 90 : 170)));
    this.selectCell(0, 0);
    this.dirty = true;
    this.touch();
    return null;
  }

  /** Data > What-If > Data Table. `block` includes the headers (the row of values above and the column on the left). */
  createDataTable(block: Rect, rowInput: string, colInput: string): string | null {
    this.commitIfEditing();
    const b = normRect(block);
    const id = this.activeSheetId;
    if (b.r2 - b.r1 < 1 || b.c2 - b.c1 < 1) return t('Selecciona el bloque completo: los valores de entrada y las fórmulas, con sus encabezados.');
    const cell = (text: string): { row: number; col: number } | null | undefined => {
      if (!text.trim()) return undefined;
      const r = this.resolveRange(text);
      return r && r.sheetId === id && r.rect.r1 === r.rect.r2 && r.rect.c1 === r.rect.c2 ? { row: r.rect.r1, col: r.rect.c1 } : null;
    };
    const ri = cell(rowInput);
    const ci = cell(colInput);
    if (ri === null || ci === null) return t('Las celdas de entrada deben ser una sola celda de esta hoja.');
    if (!ri && !ci) return t('Indica al menos una celda de entrada.');
    const ref = { r1: b.r1 + 1, c1: b.c1 + 1, r2: b.r2, c2: b.c2 };
    if (!this.prot.canEdit([ref])) return t('La hoja está protegida.');
    const def: DataTableDef = ri && ci ? { ref, dt2D: true, dtr: true, rowInput: ri, colInput: ci } : ri ? { ref, dt2D: false, dtr: true, rowInput: ri } : { ref, dt2D: false, dtr: false, colInput: ci! };
    this.run('Tabla de datos', () => [
      this.wb.editLayout(id, (sh) => {
        sh.dataTables = [...(sh.dataTables ?? []).filter((x) => !overlaps(x.ref, ref)), def];
      }),
      this.wb.refreshDataTables(),
    ]);
    this.selectRange(b);
    return null;
  }

  /** F9: the data tables are recalculated even in manual mode. */
  recalcDataTables(): void {
    if (this.wb.sheets.some((x) => x.dataTables?.length)) this.run('Calcular tablas de datos', () => this.wb.refreshDataTables());
  }

  /** Remove the data tables that touch the selection (their results stay as values). */
  removeDataTable(): void {
    const r = this.activeRange;
    if (!this.sheet.dataTables?.some((x) => overlaps(x.ref, r))) return;
    this.run('Quitar tabla de datos', () => this.wb.editLayout(this.activeSheetId, (sh) => void (sh.dataTables = sh.dataTables?.filter((x) => !overlaps(x.ref, r)))));
  }

  // ---------------------------------------------------------------------------------------------------- scenarios
  cellsOfListPublic(text: string): { row: number; col: number }[] | null {
    return this.cellsOfList(text);
  }

  /** Cells of a list like `B1:B3,D2`. */
  private cellsOfList(text: string): { row: number; col: number }[] | null {
    const out: { row: number; col: number }[] = [];
    for (const part of text.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
      const r = this.resolveRange(part);
      if (!r || r.sheetId !== this.activeSheetId) return null;
      for (let row = r.rect.r1; row <= r.rect.r2; row++) for (let col = r.rect.c1; col <= r.rect.c2; col++) out.push({ row, col });
    }
    return out;
  }

  addScenario(name: string, cellsText: string, comment: string, values?: string[]): string | null {
    this.commitIfEditing();
    const id = this.activeSheetId;
    const nm = name.trim();
    if (!nm) return t('Escribe un nombre para el escenario.');
    if (this.sheet.scenarios?.some((x) => x.name.toLowerCase() === nm.toLowerCase())) return t('Ya existe un escenario con ese nombre.');
    const cells = this.cellsOfList(cellsText);
    if (!cells || !cells.length) return t('Indica las celdas cambiantes de esta hoja, por ejemplo B1:B3.');
    if (cells.length > 32) return t('Un escenario admite hasta 32 celdas cambiantes.');
    const sc: Scenario = { name: nm, comment: comment.trim(), cells: cells.map((c, i) => ({ ...c, value: values?.[i] ?? this.editText(id, c.row, c.col) })) };
    this.run('Agregar escenario', () => this.wb.editLayout(id, (sh) => void (sh.scenarios = [...(sh.scenarios ?? []), sc])));
    return null;
  }

  deleteScenario(index: number): void {
    this.run('Eliminar escenario', () => this.wb.editLayout(this.activeSheetId, (sh) => void (sh.scenarios = (sh.scenarios ?? []).filter((_x, i) => i !== index))));
  }

  /** Put the values of a scenario in its changing cells. */
  showScenario(index: number): string | null {
    const sc = this.sheet.scenarios?.[index];
    if (!sc) return null;
    const id = this.activeSheetId;
    if (!this.prot.canEdit(sc.cells.map((c) => ({ r1: c.row, c1: c.col, r2: c.row, c2: c.col })))) return t('La hoja está protegida.');
    this.run('Mostrar escenario', () => sc.cells.map((c) => this.writeTyped(id, c.row, c.col, c.value)));
    return null;
  }

  /** A new sheet with the changing cells and the result cells under each scenario (values, not formulas). */
  scenarioSummary(resultsText: string): string | null {
    const id = this.activeSheetId;
    const list = this.sheet.scenarios ?? [];
    if (!list.length) return t('No hay escenarios.');
    const results = this.cellsOfList(resultsText);
    if (!results || !results.length) return t('Indica las celdas de resultado de esta hoja, por ejemplo B5.');
    const changing = [...new Map(list.flatMap((x) => x.cells).map((c) => [`${c.row},${c.col}`, c])).values()];
    const address = (c: { row: number; col: number }) => formatA1(c.row, c.col);
    // what each result is under each scenario: try the scenario, read, put everything back
    const shown = (sc: Scenario | null): string[] => {
      const undo: Patch[] = [];
      if (sc) for (const c of sc.cells) undo.push(this.writeTyped(id, c.row, c.col, c.value));
      const out = results.map((c) => this.display(id, c.row, c.col).text);
      for (const p of undo.reverse()) this.wb.applyPatch(p, true);
      return out;
    };
    const current = (c: { row: number; col: number }) => this.editText(id, c.row, c.col);
    const cols = [null, ...list];
    const summaryGrid: string[][] = [
      ['', '', t('Valores actuales'), ...list.map((x) => x.name)],
      [t('Celdas cambiantes:')],
      ...changing.map((c) => ['', address(c), current(c), ...list.map((x) => x.cells.find((y) => y.row === c.row && y.col === c.col)?.value ?? current(c))]),
      [t('Celdas de resultado:')],
      ...results.map((c, i) => ['', address(c), ...cols.map((sc) => shown(sc)[i]!)]),
    ];
    if (!this.prot.structureOpen()) return MSG_BOOK;
    const sh = this.wb.addSheet(t('Resumen del escenario'));
    this.activeSheetId = sh.id;
    this.run('Resumen del escenario', () =>
      this.wb.transact(() => {
        summaryGrid.forEach((line, i) => line.forEach((v, j) => v !== '' && this.wb.setInput(sh.id, i + 1, j + 1, v.startsWith('=') ? "'" + v : v)));
      }),
    );
    this.selectCell(0, 0);
    return null;
  }

  clearAdvancedFilter(): void {
    if (!this.sheet.advanced) return;
    this.run('Borrar filtro avanzado', () =>
      this.wb.editLayout(this.activeSheetId, (sh) => {
        sh.advanced = undefined;
        applyAutoFilter(this.wb, sh);
      }),
    );
  }

  autoSum(fn: 'SUM' | 'AVERAGE' | 'COUNT' | 'MAX' | 'MIN'): void {
    if (!this.prot.canEdit(this.sel.ranges)) return;
    this.commitIfEditing();
    const id = this.activeSheetId;
    const r = this.activeRange;
    this.run('Autosuma', () => {
      const single = r.r1 === r.r2 && r.c1 === r.c2;
      if (!single) {
        // multiple cells selected: put a total below each column (or right of a single row)
        const patches: Patch[] = [];
        if (r.r2 > r.r1 || r.c1 === r.c2) {
          for (let c = r.c1; c <= r.c2; c++) patches.push(this.wb.setInput(id, r.r2 + 1, c, `=${fn}(${formatRect({ r1: r.r1, c1: c, r2: r.r2, c2: c })})`));
          this.selectCell(r.r2 + 1, r.c1);
        } else {
          patches.push(this.wb.setInput(id, r.r1, r.c2 + 1, `=${fn}(${formatRect(r)})`));
          this.selectCell(r.r1, r.c2 + 1);
        }
        return patches;
      }
      // single cell: guess the block of numbers above, else to the left
      const { r1: row, c1: col } = r;
      const isNum = (rr: number, cc: number) => typeof this.wb.getValue(id, rr, cc) === 'number';
      let top = row - 1;
      while (top >= 0 && isNum(top, col)) top--;
      top++;
      let range: Rect | null = top < row ? { r1: top, c1: col, r2: row - 1, c2: col } : null;
      if (!range) {
        let left = col - 1;
        while (left >= 0 && isNum(row, left)) left--;
        left++;
        if (left < col) range = { r1: row, c1: left, r2: row, c2: col - 1 };
      }
      const text = range ? `=${fn}(${formatRect(range)})` : `=${fn}()`;
      const patch = this.wb.setInput(id, row, col, range ? text : '=' + fn + '(' + formatA1(row, col) + ')');
      return patch;
    });
  }

  /** The contiguous block of data around the active cell ("current region"), or null on an empty area. */
  usedBlock(): Rect | null {
    const id = this.activeSheetId;
    const filled = (r: number, c: number) => {
      if (r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS) return false;
      const cell = this.sheet.cells.get(cellKey(r, c));
      return !!cell && (cell.value !== null || !!cell.formula);
    };
    void id;
    let { row: r1, col: c1 } = this.sel.active;
    let r2 = r1;
    let c2 = c1;
    const ring = (a: number, b: number, c: number, e: number) => {
      for (let r = a; r <= c; r++) for (let cc = b; cc <= e; cc++) if (filled(r, cc)) return true;
      return false;
    };
    if (!filled(r1, c1) && !ring(r1 - 1, c1 - 1, r1 + 1, c1 + 1)) return null;
    let grew = true;
    while (grew) {
      grew = false;
      if (r1 > 0 && ring(r1 - 1, c1 - 1, r1 - 1, c2 + 1)) { r1--; grew = true; }
      if (ring(r2 + 1, c1 - 1, r2 + 1, c2 + 1) && r2 < this.sheet.maxRow) { r2++; grew = true; }
      if (c1 > 0 && ring(r1 - 1, c1 - 1, r2 + 1, c1 - 1)) { c1--; grew = true; }
      if (ring(r1 - 1, c2 + 1, r2 + 1, c2 + 1) && c2 < this.sheet.maxCol) { c2++; grew = true; }
    }
    return { r1: Math.max(0, r1), c1: Math.max(0, c1), r2, c2 };
  }

  /** Heuristic: first row is all text and the rows below hold numbers or dates. */
  looksLikeHeader(rect: Rect): boolean {
    const r = normRect(rect);
    if (r.r2 <= r.r1) return false;
    const id = this.activeSheetId;
    let texts = 0;
    for (let c = r.c1; c <= r.c2; c++) {
      const v = this.wb.getValue(id, r.r1, c);
      if (typeof v === 'string' && v !== '') texts++;
    }
    if (texts !== r.c2 - r.c1 + 1) return false;
    for (let c = r.c1; c <= r.c2; c++) {
      const below = this.wb.getValue(id, r.r1 + 1, c);
      if (typeof below !== 'string') return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------------- charts
  /** Create a chart from the selected cells (or the data block around the active cell). */
  insertChart(kind: ChartType | string): string | null {
    if (!this.prot.allowed('objects')) return this.notice;
    this.commitIfEditing();
    const chart = this.draftChart(kind);
    if (typeof chart === 'string') return chart;
    this.run('Insertar gráfico', () => this.wb.editCharts(this.activeSheetId, (cs) => cs.push(chart)));
    this.selectedChart = chart.id;
    this.touch();
    return null;
  }

  /** A chart of a pivot table (PivotChart): its series are the value columns of the table and follow it when it changes. */
  insertPivotChart(pivotId: string, kind: ChartType | string = 'column'): string | null {
    if (!this.prot.allowed('objects')) return this.notice;
    const found = this.wb.pivotById(pivotId);
    if (!found) return 'La tabla dinámica ya no existe.';
    const out = this.wb.pivotOutput(found.pivot);
    const preset = presetById(kind);
    if (!out || !preset) return 'No se pudo crear el gráfico dinámico.';
    const refs = pivotChartRefs(found.sheet.name, found.pivot.row, found.pivot.col, out.cells);
    if (!refs.series.length) return 'La tabla dinámica no tiene valores que representar.';
    const type: ChartType = preset.type === 'stock' || preset.type === 'surface' || preset.type === 'radar' ? 'line' : preset.type === 'doughnut' ? 'pie' : preset.type;
    const sheet = found.sheet;
    const base: ChartDef = {
      id: `chart-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
      type,
      legend: refs.series.length > 1 || type === 'pie',
      series: refs.series.map((s) => ({ values: s.values, ...(refs.categories ? { categories: refs.categories } : {}), ...(s.nameRef ? { nameRef: s.nameRef } : {}) })),
      pivotId,
      x: colOffsetPx(sheet, Math.min(found.pivot.col + out.cols + 1, MAX_COLS - 1)),
      y: rowOffsetPx(sheet, found.pivot.row),
      width: 480,
      height: 288,
    };
    const applied = applyPreset(base, preset);
    if (typeof applied === 'string') return applied;
    const chart = { ...applied, pivotId };
    this.run('Insertar gráfico dinámico', () => this.wb.editCharts(sheet.id, (cs) => cs.push(chart)));
    this.selectedChart = chart.id;
    this.touch();
    return null;
  }

  /** The chart that Insert would make for the selection (not inserted yet), or why it cannot be made. */
  draftChart(kind: ChartType | string): ChartDef | string {
    const preset = presetById(kind) ?? presetById(kind === 'column' ? 'column' : kind);
    if (!preset) return 'Tipo de gráfico desconocido.';
    // charts that need a special arrangement of the data start from a plain line chart of the selection
    const type: ChartType = preset.type === 'stock' || preset.type === 'surface' || preset.type === 'radar' ? 'line' : preset.type === 'doughnut' ? 'pie' : preset.type;
    const id = this.activeSheetId;
    const r = this.activeRange;
    const single = r.r1 === r.r2 && r.c1 === r.c2;
    const rect = single ? this.usedBlock() : normRect(r);
    if (!rect) return 'Selecciona las celdas con los datos que quieres representar.';
    const def = suggestChart(this.wb, id, rect, type);
    if (!def) return 'No hay datos numéricos en la selección para crear un gráfico.';
    const sheet = this.sheet;
    const made: ChartDef = {
      ...def,
      id: `chart-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
      x: colOffsetPx(sheet, Math.min(rect.c2 + 2, MAX_COLS - 1)),
      y: rowOffsetPx(sheet, rect.r1),
      width: 480,
      height: 288,
    };
    return applyPreset(made, preset);
  }

  /** El gráfico elegido con sus propios datos (rejilla y gráfico), para el portapapeles. */
  chartClip(): ChartClip | null {
    const c = this.chartById(this.selectedChart);
    return c ? standaloneChart(c, chartData(c, this.wb, this.activeSheetId, this.locale)) : null;
  }

  /** Pega un gráfico de otro documento: sus datos van a la hoja desde la celda activa y el gráfico apunta a ellos. */
  pasteChartClip(clip: ChartClip): string | null {
    if (!this.prot.allowed('objects')) return this.notice;
    const rows = clip.grid.length;
    const cols = Math.max(0, ...clip.grid.map((r) => r.length));
    if (!rows || !cols) return 'El gráfico no trae datos.';
    const id = this.activeSheetId;
    const sheet = this.sheet;
    const at = normRect(this.activeRange);
    const r0 = at.r1;
    const c0 = at.c1;
    const shift = (ref: string | undefined): string | undefined => {
      const p = ref ? parseRef(ref) : null;
      if (!p) return ref;
      return rangeText(sheet.name, { r1: p.rect.r1 + r0, c1: p.rect.c1 + c0, r2: p.rect.r2 + r0, c2: p.rect.c2 + c0 });
    };
    const rect: Rect = { r1: r0, c1: c0, r2: r0 + rows - 1, c2: c0 + cols - 1 };
    const chart: ChartDef = {
      ...clip.chart,
      series: clip.chart.series.map((s) => ({ ...s, values: shift(s.values) ?? s.values, categories: shift(s.categories), nameRef: shift(s.nameRef) })),
      id: `chart-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
      x: colOffsetPx(sheet, Math.min(rect.c2 + 2, MAX_COLS - 1)),
      y: rowOffsetPx(sheet, rect.r1),
      width: 480,
      height: 288,
    };
    this.run('Pegar gráfico', () => {
      clip.grid.forEach((row, r) =>
        row.forEach((v, c) => {
          if (v !== null && v !== undefined && v !== '') this.wb.setInput(id, r0 + r, c0 + c, String(v));
        }),
      );
      this.wb.editCharts(id, (cs) => cs.push(chart));
    });
    this.selectedChart = chart.id;
    this.touch();
    return null;
  }

  /** Change the selected chart into another kind, keeping its data. Returns why it cannot be done. */
  convertChart(presetId: string): string | null {
    if (!this.prot.allowed('objects')) return this.notice;
    const c = this.chartById(this.selectedChart);
    const preset = presetById(presetId);
    if (!c || !preset) return null;
    const next = applyPreset(c, preset);
    if (typeof next === 'string') return next;
    this.run('Tipo de gráfico', () =>
      this.wb.editCharts(this.activeSheetId, (cs) => {
        const i = cs.findIndex((x) => x.id === c.id);
        if (i >= 0) cs[i] = next;
      }),
    );
    return null;
  }

  chartById(id: string | null): ChartDef | undefined {
    return id ? this.sheet.charts.find((c) => c.id === id) : undefined;
  }

  updateChart(id: string, patch: Partial<Omit<ChartDef, 'id'>>, label = 'Modificar gráfico'): void {
    if (!this.prot.allowed('objects')) return;
    this.run(label, () =>
      this.wb.editCharts(this.activeSheetId, (cs) => {
        const i = cs.findIndex((c) => c.id === id);
        if (i >= 0) cs[i] = { ...cs[i]!, ...patch };
      }),
    );
  }

  deleteChart(id: string): void {
    if (!this.prot.allowed('objects')) return;
    this.run('Eliminar gráfico', () => this.wb.editCharts(this.activeSheetId, (cs) => void cs.splice(0, cs.length, ...cs.filter((c) => c.id !== id))));
    if (this.selectedChart === id) this.selectedChart = null;
    this.touch();
  }

  selectChart(id: string | null): void {
    this.selectedChart = id;
    this.touch();
  }

  // ---------------------------------------------------------------------------------- autofilter
  get autoFilter(): AutoFilter | undefined {
    if (this.filterTable) return this.sheet.tables.find((t) => t.id === this.filterTable)?.filter;
    return this.sheet.autoFilter;
  }

  get filterActive(): boolean {
    return !!this.sheet.autoFilter;
  }

  get hasColumnFilters(): boolean {
    return hasActiveFilter(this.sheet.autoFilter);
  }

  /** Turn the autofilter on for the selection (or the data block around the cursor), or off if it is on. */
  toggleAutoFilter(): string | null {
    if (!this.prot.allowed('autoFilter')) return this.notice;
    this.commitIfEditing();
    const id = this.activeSheetId;
    if (this.sheet.autoFilter) {
      this.run('Quitar filtro', () =>
        this.wb.editLayout(id, (s) => {
          s.autoFilter = undefined;
          s.filterHidden = new Set();
        }),
      );
      return null;
    }
    const r = this.activeRange;
    const single = r.r1 === r.r2 && r.c1 === r.c2;
    const rect = single ? this.usedBlock() : normRect(r);
    if (!rect || rect.r2 <= rect.r1) return 'Selecciona un rango con encabezados y al menos una fila de datos para aplicar el filtro.';
    this.run('Aplicar filtro', () =>
      this.wb.editLayout(id, (s) => {
        s.autoFilter = { range: rect, columns: {} };
        s.filterHidden = new Set();
      }),
    );
    return null;
  }

  /** Set (or with null clear) the filter of one column and refresh the hidden rows. */
  setColumnFilter(col: number, filter: ColumnFilter | null): void {
    if (!this.prot.allowed('autoFilter')) return;
    if (this.filterTable) {
      const id = this.filterTable;
      this.run(filter ? 'Filtrar' : 'Borrar filtro', () =>
        this.wb.editObjects(this.activeSheetId, (s) => {
          const t = s.tables.find((x) => x.id === id);
          if (!t?.filter) return;
          const columns = { ...t.filter.columns };
          if (filter) columns[col] = filter;
          else delete columns[col];
          t.filter = { ...t.filter, columns };
          applyAutoFilter(this.wb, s);
        }),
      );
      return;
    }
    const af = this.sheet.autoFilter;
    if (!af) return;
    this.run(filter ? 'Filtrar' : 'Borrar filtro', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        const columns = { ...s.autoFilter!.columns };
        if (filter) columns[col] = filter;
        else delete columns[col];
        s.autoFilter = { ...s.autoFilter!, columns };
        applyAutoFilter(this.wb, s);
      }),
    );
  }

  clearColumnFilters(): void {
    if (!this.prot.allowed('autoFilter')) return;
    if (!this.sheet.autoFilter) return;
    this.run('Borrar filtros', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        s.autoFilter = { ...s.autoFilter!, columns: {} };
        applyAutoFilter(this.wb, s);
      }),
    );
  }

  /** Re-evaluate the filters after the data changed (Excel does this only on request). */
  reapplyFilter(): void {
    if (!this.prot.allowed('autoFilter')) return;
    if (this.sheet.autoFilter) this.run('Volver a aplicar filtro', () => this.wb.reapplyFilter(this.activeSheetId));
  }

  filterValues(col: number): ColumnValue[] {
    const af = this.autoFilter;
    return af ? columnValues(this.wb, this.sheet, af, col) : [];
  }

  /** What the data rows of a filter column hold, to offer the filters that make sense (number, date or colour). */
  filterColumnInfo(col: number): { kind: 'date' | 'number' | 'text'; fills: string[]; fonts: string[]; blankFill: boolean; blankFont: boolean } {
    const out = { kind: 'text' as 'date' | 'number' | 'text', fills: [] as string[], fonts: [] as string[], blankFill: false, blankFont: false };
    const af = this.autoFilter;
    if (!af) return out;
    const r = normRect(af.range);
    let nums = 0;
    let dates = 0;
    const fills = new Set<string>();
    const fonts = new Set<string>();
    for (let row = r.r1 + 1; row <= r.r2 && row <= r.r1 + 20000; row++) {
      const c = this.sheet.cells.get(row * MAX_COLS + col);
      const st = this.wb.styles.get(c?.style ?? 0);
      if (typeof c?.value === 'number') {
        nums++;
        if (isDateFormat(st.numFmt)) dates++;
      }
      if (st.bg) fills.add(st.bg.toLowerCase());
      else out.blankFill = true;
      if (st.color) fonts.add(st.color.toLowerCase());
      else out.blankFont = true;
    }
    out.kind = dates > 0 && dates >= nums / 2 ? 'date' : nums > 0 ? 'number' : 'text';
    out.fills = [...fills];
    out.fonts = [...fonts];
    return out;
  }

  /** Text shown above a filter column: header cell text or its column letter. */
  filterHeaderLabel(col: number): string {
    const af = this.autoFilter;
    if (!af) return '';
    const h = this.wb.getValue(this.activeSheetId, normRect(af.range).r1, col);
    return typeof h === 'string' && h ? h : typeof h === 'number' ? String(h) : colToName(col);
  }

  sortByFilterColumn(col: number, ascending: boolean): void {
    if (!this.prot.allowed('sort')) return;
    const af = this.autoFilter;
    if (!af) return;
    const rect = normRect(af.range);
    // sortRange records its own history entry; the filter is re-evaluated as a second step
    this.sortRange(rect, col, ascending, true);
    this.run('Volver a aplicar filtro', () => this.wb.reapplyFilter(this.activeSheetId));
  }

  // ---------------------------------------------------------------------------------- conditional formatting
  get condFormats(): CFRule[] {
    return this.sheet.condFormats;
  }

  /** Add a rule with the highest priority (like Excel's "New rule"). */
  addCF(rule: Omit<CFRule, 'id' | 'priority'> & { id?: string }): string {
    if (!this.prot.allowed('formatCells')) return '';
    const id = rule.id ?? newRuleId();
    this.run('Formato condicional', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        for (const r of s.condFormats) r.priority++;
        s.condFormats.push({ ...rule, id, priority: 1 } as CFRule);
      }),
    );
    return id;
  }

  updateCF(id: string, rule: Partial<CFRule> & { type?: CFRule['type'] }, replace = false): void {
    if (!this.prot.allowed('formatCells')) return;
    this.run('Modificar regla', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        const i = s.condFormats.findIndex((r) => r.id === id);
        if (i < 0) return;
        const old = s.condFormats[i]!;
        s.condFormats[i] = (replace ? { ...rule, id, ranges: rule.ranges ?? old.ranges, priority: old.priority } : { ...old, ...rule, id }) as CFRule;
      }),
    );
  }

  deleteCF(id: string): void {
    if (!this.prot.allowed('formatCells')) return;
    this.run('Eliminar regla', () => this.wb.editLayout(this.activeSheetId, (s) => void (s.condFormats = s.condFormats.filter((r) => r.id !== id))));
  }

  /** Move a rule up (+1 priority) or down in the evaluation order. */
  moveCF(id: string, delta: -1 | 1): void {
    if (!this.prot.allowed('formatCells')) return;
    this.run('Prioridad de regla', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        const sorted = [...s.condFormats].sort((a, b) => a.priority - b.priority);
        const i = sorted.findIndex((r) => r.id === id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= sorted.length) return;
        [sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!];
        sorted.forEach((r, k) => (r.priority = k + 1));
      }),
    );
  }

  /** Remove the rules (or the parts of their ranges) that fall inside the selection, or all rules of the sheet. */
  clearCF(scope: 'selection' | 'sheet'): void {
    if (!this.prot.allowed('formatCells')) return;
    const sel = this.sel.ranges.map((r) => normRect(r));
    this.run('Borrar reglas', () =>
      this.wb.editLayout(this.activeSheetId, (s) => {
        if (scope === 'sheet') {
          s.condFormats = [];
          return;
        }
        s.condFormats = s.condFormats.flatMap((rule) => {
          let ranges = rule.ranges.map((r) => normRect(r));
          for (const cut of sel) ranges = ranges.flatMap((r) => subtractRect(r, cut));
          return ranges.length ? [{ ...rule, ranges }] : [];
        });
      }),
    );
  }

  // ---------------------------------------------------------------------------------- find / replace
  private cellText(sheetId: number, row: number, col: number, inFormulas: boolean): string {
    return inFormulas ? this.editText(sheetId, row, col) : this.display(sheetId, row, col).text;
  }

  private matcher(query: string, o: FindOptions): (t: string) => boolean {
    const c = o.compiled;
    if (c) return (t) => findInText(c, t).length > 0;
    const q = o.matchCase ? query : query.toLowerCase();
    return (t) => {
      const s = o.matchCase ? t : t.toLowerCase();
      return o.wholeCell ? s === q : s.includes(q);
    };
  }

  /** The place of a cell in the order of the search: by rows (the default) or by columns. */
  private rank(row: number, col: number, byColumns?: boolean): number {
    return byColumns ? col * MAX_ROWS + row : cellKey(row, col);
  }

  /** Every cell (and picture) that has the text, in the order of the search, starting with the active sheet. */
  findHits(query: string, o: FindOptions = {}): FindHit[] {
    if (!query && !o.compiled) return [];
    const test = this.matcher(query, o);
    const sheets = o.allSheets ? this.wb.sheets : [this.sheet];
    const start = Math.max(0, sheets.findIndex((s) => s.id === this.activeSheetId));
    const out: FindHit[] = [];
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[(start + i) % sheets.length]!;
      const list: { rank: number; hit: FindHit }[] = [];
      for (const k of sheet.cells.keys()) {
        const row = keyRow(k);
        const col = keyCol(k);
        if (isRowHidden(sheet, row) || sheet.hiddenCols.has(col)) continue;
        const text = this.cellText(sheet.id, row, col, !!o.inFormulas);
        if (test(text)) list.push({ rank: this.rank(row, col, o.byColumns), hit: { sheetId: sheet.id, row, col, text } });
      }
      if (o.inNotes) {
        for (const c of sheet.comments) {
          const rank = this.rank(c.row, c.col, o.byColumns);
          if (test(c.text) && !list.some((x) => x.rank === rank)) list.push({ rank, hit: { sheetId: sheet.id, row: c.row, col: c.col, text: c.text } });
        }
      }
      list.sort((a, b) => a.rank - b.rank);
      out.push(...list.map((x) => x.hit));
      if (o.pictures) {
        sheet.images.forEach((im) => {
          const text = (this.wb.media.get(im.media)?.ocr as { text?: unknown } | undefined)?.text;
          if (typeof text === 'string' && (o.compiled || !o.wholeCell ? test(text) : text.split(String.fromCharCode(10)).some(test))) out.push({ sheetId: sheet.id, row: 0, col: 0, image: im.id, text: text.split(String.fromCharCode(10)).find(test) ?? text });
        });
      }
    }
    return out;
  }

  /** Where a hit is in the order of the search, to know which one comes after the active cell. */
  hitIsAfterActive(h: FindHit, byColumns?: boolean): boolean {
    if (h.sheetId !== this.activeSheetId) return false;
    if (h.image) return true;
    return this.rank(h.row, h.col, byColumns) >= this.rank(this.sel.active.row, this.sel.active.col, byColumns);
  }

  selectHit(h: FindHit): void {
    if (h.sheetId !== this.activeSheetId) this.activeSheetId = h.sheetId;
    if (h.image) this.x.selectObject('image', h.image);
    else this.selectCell(h.row, h.col);
  }

  /** Replaces in one cell what the search finds in it (not in a picture). Returns whether it changed. */
  replaceHit(h: FindHit, o: FindOptions, replacement: string): boolean {
    if (h.image || !o.compiled) return false;
    const sheet = this.wb.sheets.find((s) => s.id === h.sheetId);
    if (!sheet || (sheet.protection && this.wb.styles.get(sheet.cells.get(cellKey(h.row, h.col))?.style ?? 0).locked !== false)) return false;
    const text = this.cellText(h.sheetId, h.row, h.col, !!o.inFormulas || !!sheet.cells.get(cellKey(h.row, h.col))?.formula);
    const next = replaceAllInText(o.compiled, text, o.template ?? replacement).text;
    if (next === text) return false;
    let ok = false;
    this.run('Reemplazar', () => {
      try {
        const p = this.writeTyped(h.sheetId, h.row, h.col, next);
        ok = true;
        return [p];
      } catch {
        return [];
      }
    });
    return ok;
  }

  /**
   * Select the next cell matching `query`, starting after the active cell (or after the selected picture); with `pictures`, a picture whose read text
   * matches (OCR) comes in the order too, after the cells of its sheet, and is selected. Returns whether one was found.
   */
  findNext(query: string, o: FindOptions = {}): boolean {
    if (!query) return false;
    const test = this.matcher(query, o);
    const sheets = o.allSheets ? this.wb.sheets : [this.sheet];
    const start = Math.max(0, sheets.findIndex((s) => s.id === this.activeSheetId));
    const sign = o.backwards ? -1 : 1;
    const BIG = 1e12;
    type Cand = { sheet: Sheet; rank: number; row: number; col: number; image?: string };
    const bySheet: Cand[][] = [];
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[(start + i) % sheets.length]!;
      const list: Cand[] = [];
      for (const k of sheet.cells.keys()) {
        const row = keyRow(k);
        const col = keyCol(k);
        if (isRowHidden(sheet, row) || sheet.hiddenCols.has(col)) continue;
        if (test(this.cellText(sheet.id, row, col, !!o.inFormulas))) list.push({ sheet, rank: k, row, col });
      }
      if (o.pictures) {
        sheet.images.forEach((im, n) => {
          const text = (this.wb.media.get(im.media)?.ocr as { text?: unknown } | undefined)?.text;
          if (typeof text !== 'string') return;
          if (o.wholeCell ? text.split('\n').some(test) : test(text)) list.push({ sheet, rank: BIG + n, row: 0, col: 0, image: im.id });
        });
      }
      bySheet.push(list.sort((x, y) => sign * (x.rank - y.rank)));
    }
    if (!bySheet.length) return false;
    // where the search is now: the active cell, or the selected picture (as a rank in its sheet)
    const here = this.x.selectedImage ? BIG + Math.max(0, this.sheet.images.findIndex((im) => im.id === this.x.selectedImage)) : cellKey(this.sel.active.row, this.sel.active.col);
    const after = (c: Cand) => sign * (c.rank - here) > 0;
    const first = bySheet[0]!;
    const order = [...first.filter(after), ...bySheet.slice(1).flat(), ...first.filter((c) => !after(c))];
    const hit = order[0];
    if (!hit) return false;
    if (hit.sheet.id !== this.activeSheetId) this.activeSheetId = hit.sheet.id;
    if (hit.image) this.x.selectObject('image', hit.image);
    else this.selectCell(hit.row, hit.col);
    return true;
  }

  replaceAll(query: string, replacement: string, o: FindOptions = {}): number {
    if (!query && !o.compiled) return 0;
    const test = this.matcher(query, o);
    const flags = o.matchCase ? 'g' : 'gi';
    const re = new RegExp(o.wholeCell ? '^' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$' : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    let count = 0;
    this.run('Reemplazar todo', () => {
      const patches: Patch[] = [];
      for (const sheet of o.allSheets ? this.wb.sheets : [this.sheet]) {
        for (const [k, c] of [...sheet.cells]) {
          if (c.spillOf !== undefined) continue;
          const row = keyRow(k);
          const col = keyCol(k);
          if (!c.formula && typeof c.value !== 'string' && o.inFormulas === false) continue;
          if (sheet.protection && this.wb.styles.get(c.style).locked !== false) continue;
          const text = this.cellText(sheet.id, row, col, !!o.inFormulas || !!c.formula);
          if (!test(text)) continue;
          const next = o.compiled ? replaceAllInText(o.compiled, text, o.template ?? replacement).text : text.replace(re, () => replacement);
          try {
            patches.push(this.writeTyped(sheet.id, row, col, next));
            count++;
          } catch {
            /* leave cells whose replacement is not a valid formula */
          }
        }
      }
      return patches;
    });
    return count;
  }

  // ---------------------------------------------------------------------------------- names & misc
  /** Resolve what the Name Box shows for the current selection. */
  nameBoxText(): string {
    const r = this.activeRange;
    const rect = normRect(r);
    if (rect.r1 === 0 && rect.r2 === MAX_ROWS - 1 && rect.c1 === 0 && rect.c2 === MAX_COLS - 1) return 'A1';
    for (const def of this.wb.namesFor(this.activeSheetId).map((n) => ({ name: n.name, ast: this.wb.definedName(n.name, this.activeSheetId)! }))) {
      if (def.ast.t === 'range' && (!def.ast.sheet || def.ast.sheet.toLowerCase() === this.sheet.name.toLowerCase())) {
        const a = def.ast.a;
        const b = def.ast.b;
        if (a.row === rect.r1 && a.col === rect.c1 && b.row === rect.r2 && b.col === rect.c2) return def.name;
      }
    }
    if (this.r1c1) {
      const abs = (r: number, c: number) => printR1C1({ row: r, col: c, absRow: true, absCol: true }, { row: 0, col: 0, letter: this.refLetter });
      if (rect.r1 === rect.r2 && rect.c1 === rect.c2) return abs(this.sel.active.row, this.sel.active.col);
      return `${abs(rect.r1, rect.c1)}:${abs(rect.r2, rect.c2)}`;
    }
    if (rect.r1 === rect.r2 && rect.c1 === rect.c2) return formatA1(this.sel.active.row, this.sel.active.col);
    return formatRect(rect);
  }

  /** Go to an address, range or defined name typed in the Name Box. */
  goTo(text: string): boolean {
    let t = text.trim();
    // in R1C1 style the box takes R2C3 (or R2C3:R4C5)
    if (this.r1c1 && /^[A-Za-z]+\d*[A-Za-z]*\d*(:[A-Za-z0-9]+)?$/.test(t) && !this.wb.definedName(t, this.activeSheetId)) {
      const conv = r1c1ToA1(t, this.sel.active.row, this.sel.active.col, this.refLetter);
      if (!conv.includes('#')) t = conv;
    }
    const nameAst = this.wb.definedName(t, this.activeSheetId);
    if (nameAst && (nameAst.t === 'ref' || nameAst.t === 'range')) {
      const sheet = nameAst.sheet ? this.wb.sheetByName(nameAst.sheet) : this.sheet;
      if (!sheet) return false;
      this.activeSheetId = sheet.id;
      const a = nameAst.a;
      const b = nameAst.t === 'range' ? nameAst.b : nameAst.a;
      this.selectRange({ r1: a.row, c1: a.col, r2: b.row, c2: b.col });
      return true;
    }
    const m = /^(?:(?:'([^']+)'|([^!]+))!)?(.+)$/.exec(t);
    if (!m) return false;
    const sheetName = m[1] ?? m[2];
    const target = sheetName ? this.wb.sheetByName(sheetName) : this.sheet;
    if (!target) return false;
    const parts = m[3]!.split(':');
    const a = parseA1(parts[0]!.toUpperCase());
    const b = parseA1((parts[1] ?? parts[0]!).toUpperCase());
    if (!a || !b) return false;
    this.activeSheetId = target.id;
    this.selectRange({ r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) }, { row: a.row, col: a.col });
    return true;
  }

  defineNameForSelection(name: string): string | null {
    if (!/^[A-Za-z_À-￿][\w.À-￿]*$/.test(name) || parseA1(name) || functionRegistry.has(name.toUpperCase())) return 'El nombre no es válido.';
    const r = normRect(this.activeRange);
    const a = formatA1(r.r1, r.c1, true, true);
    const text = r.r1 === r.r2 && r.c1 === r.c2 ? a : `${a}:${formatA1(r.r2, r.c2, true, true)}`;
    const sheetName = this.sheet.name;
    const q = /^[A-Za-z_][\w.]*$/.test(sheetName) ? sheetName : `'${sheetName.replace(/'/g, "''")}'`;
    this.wb.defineName(name, `${q}!${text}`);
    this.dirty = true;
    this.touch();
    return null;
  }

  /** Statistics of the numeric cells in the selection, for the status bar. */
  selectionStats(): { count: number; numeric: number; sum: number; avg: number; min: number; max: number } | null {
    const id = this.activeSheetId;
    let count = 0;
    let numeric = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    let cells = 0;
    for (const raw of this.sel.ranges) {
      const r = normRect(raw);
      cells += (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
      if (cells <= 1) continue;
      const area = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
      const visit = (v: Scalar) => {
        if (v === null) return;
        count++;
        if (typeof v === 'number') {
          numeric++;
          sum += v;
          if (v < min) min = v;
          if (v > max) max = v;
        }
      };
      if (area <= this.sheet.cells.size) {
        for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) visit(this.wb.getValue(id, row, col));
      } else {
        for (const [k, c] of this.sheet.cells) if (rectContains(r, keyRow(k), keyCol(k))) visit(c.value);
      }
    }
    if (cells <= 1 || count === 0) return null;
    return { count, numeric, sum, avg: numeric ? sum / numeric : 0, min, max };
  }
}

export type { CellSnap };
