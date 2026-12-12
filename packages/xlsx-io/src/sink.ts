import { BUILTIN_FORMATS, parseFormula, type CFRule, type DataValidation, type Style, Workbook } from '@suitenova/calc-engine';
import { isEmptyStyle } from './binstyle';

/** Where the binary readers (.xls, .xlsb) put what they find: values with their number format, merged cells, and the sheets by order. */
export class Sink {
  readonly wb = new Workbook();
  private ids: number[] = [];
  readonly names: string[] = [];
  date1904 = false;
  formulas = 0;
  addSheet(name: string): void {
    const clean = name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || `Hoja${this.ids.length + 1}`;
    this.names.push(clean);
    if (this.ids.length === 0) {
      const id = this.wb.sheets[0]!.id;
      this.wb.renameSheet(id, clean);
      this.ids.push(id);
    } else this.ids.push(this.wb.addSheet(clean).id);
  }
  get count(): number {
    return this.ids.length;
  }
  /** Cell styles of the file by their number (XF), made by the reader. */
  xfStyles: Style[] = [];
  /** The sheet that has the given position, to put objects on it. */
  sheetAt(sheet: number) {
    return this.sheetOf(sheet);
  }
  private sheetOf(sheet: number) {
    const id = this.ids[sheet];
    return id === undefined ? undefined : this.wb.sheets.find((s) => s.id === id);
  }
  private applyStyle(sheet: number, row: number, col: number, xf: number | undefined): void {
    const st = xf === undefined ? undefined : this.xfStyles[xf];
    if (!st || isEmptyStyle(st)) return;
    const sh = this.sheetOf(sheet);
    if (!sh) return;
    const key = row * 16384 + col;
    const id = this.wb.styles.intern(st);
    const cell = sh.cells.get(key);
    if (cell) cell.style = id;
    else sh.cells.set(key, { value: null, style: id });
  }
  /** Adds the style of the next XF: what is the default font of the book is not kept as a choice of the cell. */
  addXf(st: Style): void {
    const d = this.wb.defaultFont;
    if (st.fontName === d.name) delete st.fontName;
    if (st.fontSize === d.size) delete st.fontSize;
    this.xfStyles.push(st);
  }
  /** An empty cell that has a style (a fill, a border). */
  blank(sheet: number, row: number, col: number, xf: number): void {
    this.applyStyle(sheet, row, col, xf);
  }
  put(sheet: number, row: number, col: number, value: number | string | boolean | { error: string }, xf?: number): void {
    const id = this.ids[sheet];
    if (id === undefined) return;
    const fmt = xf === undefined ? undefined : this.xfStyles[xf]?.numFmt;
    let text: string;
    if (typeof value === 'number') text = String(value + (this.date1904 && fmt && /[ymdh]/i.test(fmt.replace(/"[^"]*"/g, '')) ? 1462 : 0));
    else if (typeof value === 'boolean') text = value ? 'TRUE' : 'FALSE';
    else if (typeof value === 'object') text = value.error;
    else text = /^[=+\-@'\d]/.test(value) || /^(true|false|#)/i.test(value) ? `'${value}` : value;
    this.wb.setInput(id, row, col, text);
    this.applyStyle(sheet, row, col, xf);
  }
  setColWidth(sheet: number, col: number, px: number): void {
    this.sheetOf(sheet)?.colWidths.set(col, px);
  }
  setRowHeight(sheet: number, row: number, px: number): void {
    this.sheetOf(sheet)?.rowHeights.set(row, px);
  }
  hideRow(sheet: number, row: number): void {
    this.sheetOf(sheet)?.hiddenRows.add(row);
  }
  hideCol(sheet: number, col: number): void {
    this.sheetOf(sheet)?.hiddenCols.add(col);
  }
  /** A formula (text in the language of the engine) in a cell that already holds its last value. */
  formula(sheet: number, row: number, col: number, text: string): void {
    const id = this.ids[sheet];
    if (id === undefined) return;
    this.wb.setInput(id, row, col, text);
    this.formulas++;
  }
  /** A defined name; `sheet` is the order of the sheet it belongs to, or undefined for the whole book. */
  defineName(name: string, formula: string, sheet?: number): void {
    const text = formula.replace(/^=/, '');
    try {
      const def = { name, text, ast: parseFormula(text) };
      const id = sheet === undefined ? undefined : this.ids[sheet];
      const scope = id === undefined ? undefined : this.wb.sheets.find((s) => s.id === id);
      if (scope) scope.names.set(name.toLowerCase(), def);
      else this.wb.names.set(name.toLowerCase(), def);
    } catch {
      /* a name that does not parse is left out */
    }
  }
  /** A conditional formatting rule of a sheet. */
  addCondFormat(sheet: number, r: CFRule): void {
    this.sheetOf(sheet)?.condFormats.push(r);
  }
  /** A data validation of a sheet. */
  addValidation(sheet: number, v: DataValidation): void {
    this.sheetOf(sheet)?.validations.push(v);
  }
  merge(sheet: number, r1: number, c1: number, r2: number, c2: number): void {
    const id = this.ids[sheet];
    if (id !== undefined && (r2 > r1 || c2 > c1)) this.wb.sheets.find((s) => s.id === id)!.merges.push({ r1, c1, r2, c2 });
  }
}

export const builtinFormat = (id: number): string | undefined => BUILTIN_FORMATS[id];

/** Number stored as an RK value (30 bits). */
export function decodeRk(v: number): number {
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const b = new DataView(new ArrayBuffer(8));
    b.setUint32(4, (v & 0xfffffffc) >>> 0, true);
    n = b.getFloat64(0, true);
  }
  return v & 1 ? n / 100 : n;
}

export const ERROR_CODES: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
