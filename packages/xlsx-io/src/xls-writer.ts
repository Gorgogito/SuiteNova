import { CalcError, type Scalar, type Sheet, type Workbook } from '@suitenova/calc-engine';
import { BinStyleBook, BORDER_CODE, H_CODE, V_CODE } from './binstyle-write';
import { writeCfb } from './cfb-write';
import { encodeFormula } from './ptg-write';

const ERR: Record<string, number> = { '#NULL!': 0, '#DIV/0!': 7, '#VALUE!': 15, '#REF!': 23, '#NAME?': 29, '#NUM!': 36, '#N/A': 42 };
const keyRow = (k: number) => Math.floor(k / 16384);
const keyCol = (k: number) => k % 16384;
const MAX_ROW = 65535;
const MAX_COL = 255;

class Buf {
  readonly b: number[] = [];
  u8(v: number): this {
    this.b.push(v & 255);
    return this;
  }
  u16(v: number): this {
    return this.u8(v).u8(v >> 8);
  }
  u32(v: number): this {
    return this.u16(v).u16(v >>> 16);
  }
  f64(v: number): this {
    const d = new DataView(new ArrayBuffer(8));
    d.setFloat64(0, v, true);
    for (let i = 0; i < 8; i++) this.u8(d.getUint8(i));
    return this;
  }
  bytes(a: ArrayLike<number>): this {
    for (let i = 0; i < a.length; i++) this.b.push(a[i]!);
    return this;
  }
  /** XLUnicodeString: length (16 bits), encoding flag and the text. */
  str16(s: string): this {
    const wide = /[^\u0000-ÿ]/.test(s);
    this.u16(s.length).u8(wide ? 1 : 0);
    for (let i = 0; i < s.length; i++) wide ? this.u16(s.charCodeAt(i)) : this.u8(s.charCodeAt(i));
    return this;
  }
}

const record = (type: number, data: ArrayLike<number> = []): number[] => {
  const out = [type & 255, type >> 8, data.length & 255, data.length >> 8];
  for (let i = 0; i < data.length; i++) out.push(data[i]!);
  return out;
};

/** The shared strings with the CONTINUE records they need (a record holds up to 8224 bytes and a string is not cut except inside its characters). */
function sstRecords(strings: string[], totalRefs: number): number[] {
  const MAX = 8224;
  const out: number[] = [];
  let cur: number[] = [...new Buf().u32(totalRefs).u32(strings.length).b];
  let type = 0xfc;
  const flush = () => {
    out.push(...record(type, cur));
    cur = [];
    type = 0x3c;
  };
  for (const s of strings) {
    const wide = /[^\u0000-ÿ]/.test(s);
    const unit = wide ? 2 : 1;
    // the header (3 bytes) and at least one character must fit; otherwise a new record
    if (cur.length + 3 + unit > MAX) flush();
    cur.push(s.length & 255, s.length >> 8, wide ? 1 : 0);
    let i = 0;
    while (i < s.length) {
      let room = Math.floor((MAX - cur.length) / unit);
      if (room <= 0) {
        flush();
        cur.push(wide ? 1 : 0); // the encoding byte starts the continued part
        room = Math.floor((MAX - cur.length) / unit);
      }
      const n = Math.min(room, s.length - i);
      for (let k = 0; k < n; k++) {
        const c = s.charCodeAt(i + k);
        cur.push(c & 255);
        if (wide) cur.push(c >> 8);
      }
      i += n;
    }
  }
  if (cur.length) flush();
  return out;
}

export interface WrittenBinary {
  bytes: Uint8Array;
  warnings: string[];
}

/** Saves the book as Excel 97–2003 (.xls): values, formulas that Excel 97 knows, number formats, fonts, colours, borders, alignment, merged cells, widths, heights and hidden rows and columns. */
export function writeXls(wb: Workbook): WrittenBinary {
  const warnings: string[] = [];
  const book = new BinStyleBook(wb);
  const sheets = wb.sheets;
  const sheetIx = new Map(sheets.map((s, i) => [s.name.toLowerCase(), i]));
  const xtis: number[] = [];
  const xtiOf = (sheet: number): number => {
    let i = xtis.indexOf(sheet);
    if (i < 0) {
      i = xtis.length;
      xtis.push(sheet);
    }
    return i;
  };
  const strings: string[] = [];
  const strIx = new Map<string, number>();
  let strRefs = 0;
  let dropped = 0;
  let formulaValues = 0;

  // the cells of every sheet as records, in the order the file wants them
  const sheetBlocks = sheets.map((sheet) => {
    const keys = [...sheet.cells.keys()].filter((k) => {
      const ok = keyRow(k) <= MAX_ROW && keyCol(k) <= MAX_COL;
      if (!ok) dropped++;
      return ok;
    }).sort((a, b) => a - b);
    const cells: number[][] = [];
    const rowsSeen = new Map<number, { min: number; max: number }>();
    for (const k of keys) {
      const c = sheet.cells.get(k)!;
      const row = keyRow(k);
      const col = keyCol(k);
      const xf = 15 + book.xfOf(c.style);
      const rr = rowsSeen.get(row);
      if (rr) rr.max = col;
      else rowsSeen.set(row, { min: col, max: col });
      const v: Scalar = c.value;
      const head = new Buf().u16(row).u16(col).u16(xf);
      const spilled = sheet.spills.get(k);
      if (c.formula && !c.formula.cse && !(spilled && (spilled.rows > 1 || spilled.cols > 1))) {
        const rgce = encodeFormula(c.formula.text, { wide: false, sheetIndex: (n) => sheetIx.get(n.toLowerCase()) ?? -1, xti: xtiOf }, 367);
        if (rgce) {
          const res = new Buf();
          let extra: number[] | null = null;
          if (typeof v === 'number') res.f64(v);
          else if (typeof v === 'boolean') res.bytes([1, 0, v ? 1 : 0, 0, 0, 0, 0xff, 0xff]);
          else if (v instanceof CalcError) res.bytes([2, 0, ERR[v.code] ?? 15, 0, 0, 0, 0xff, 0xff]);
          else if (typeof v === 'string' && v !== '') {
            res.bytes([0, 0, 0, 0, 0, 0, 0xff, 0xff]);
            extra = record(0x207, new Buf().str16(v.slice(0, 32767)).b);
          } else res.bytes([3, 0, 0, 0, 0, 0, 0xff, 0xff]);
          cells.push([...record(0x06, head.bytes(res.b).u16(0).u32(0).u16(rgce.length).bytes(rgce).b), ...(extra ?? [])]);
          continue;
        }
        formulaValues++;
      }
      if (typeof v === 'number') cells.push(record(0x203, head.f64(v).b));
      else if (typeof v === 'boolean') cells.push(record(0x205, head.u8(v ? 1 : 0).u8(0).b));
      else if (v instanceof CalcError) cells.push(record(0x205, head.u8(ERR[v.code] ?? 15).u8(1).b));
      else if (typeof v === 'string' && v !== '') {
        const s = v.slice(0, 32767);
        let i = strIx.get(s);
        if (i === undefined) {
          i = strings.length;
          strings.push(s);
          strIx.set(s, i);
        }
        strRefs++;
        cells.push(record(0xfd, head.u32(i).b));
      } else cells.push(record(0x201, head.b)); // empty cell with a format
    }
    return { sheet, cells, rowsSeen };
  });
  if (dropped) warnings.push(`${dropped} celda(s) fuera de las 65 536 filas × 256 columnas del formato .xls no se guardaron.`);
  if (formulaValues) warnings.push(`${formulaValues} fórmula(s) con funciones o construcciones que Excel 97 no tiene (nombres, matrices, funciones nuevas) se guardaron como su valor.`);

  // ----- the book-level part -----
  const px2chars = (px: number) => Math.max(0, Math.round(((px - 5) / 7) * 256));
  const globals = (offsets: number[]): number[] => {
    const o: number[] = [];
    o.push(...record(0x809, new Buf().u16(0x0600).u16(0x0005).u16(0x4f5a).u16(0x07cd).u32(0x000200c1).u32(0x00000806).b));
    o.push(...record(0xe1, [0xb0, 0x04]), ...record(0xc1, [0, 0]), ...record(0xe2));
    o.push(...record(0x42, [0xb0, 0x04]), ...record(0x161, [0, 0]));
    o.push(...record(0x13d, new Buf().bytes(sheets.flatMap((_s, i) => [i + 1 & 255, 0])).b));
    o.push(...record(0x9c, [0x11, 0]), ...record(0x19, [0, 0]), ...record(0x12, [0, 0]), ...record(0x13, [0, 0]), ...record(0x1af, [0, 0]), ...record(0x1bc, [0, 0]));
    o.push(...record(0x3d, [0xff, 0x7f, 0xff, 0x7f, 0x00, 0x69, 0x41, 0x37, 0x38, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x58, 0x02]));
    o.push(...record(0x40, [0, 0]), ...record(0x8d, [0, 0]), ...record(0x22, [0, 0]), ...record(0x0e, [1, 0]), ...record(0x1b7, [0, 0]), ...record(0xda, [0, 0]));
    // fonts: the file counts them with a gap at 4
    const fonts = book.fonts;
    const writeFont = (f: (typeof fonts)[number]) => {
      const wide = /[^\u0000-ÿ]/.test(f.name);
      const pal = book.paletteIndex(f.color);
      const b = new Buf().u16(Math.round(f.size * 20)).u16((f.italic ? 2 : 0) | (f.strike ? 8 : 0)).u16(pal ?? 0x7fff).u16(f.bold ? 700 : 400).u16(0).u8(f.underline ? 1 : 0).u8(0).u8(0).u8(0).u8(f.name.length).u8(wide ? 1 : 0);
      for (let i = 0; i < f.name.length; i++) wide ? b.u16(f.name.charCodeAt(i)) : b.u8(f.name.charCodeAt(i));
      return record(0x31, b.b);
    };
    // the file numbers fonts 0–3 and then from 5: slot 4 does not exist, and at least four fonts are needed
    for (let p = 0; p < Math.max(4, fonts.length); p++) o.push(...writeFont(fonts[p] ?? fonts[0]!));
    for (const [i, code] of book.customFormats.entries()) {
      const b = new Buf().u16(164 + i).str16(code);
      o.push(...record(0x41e, b.b));
    }
    const fontFile = (i: number) => (i >= 4 ? i + 1 : i);
    // style XFs 0–14, then the default cell XF (15) and the others
    for (let i = 0; i < 15; i++) o.push(...record(0xe0, [0, 0, 0, 0, 0xf5, 0xff, 0x20, 0, 0, i === 0 ? 0 : 0xf4, 0, 0, 0, 0, 0, 0, 0, 0, 0xc0, 0x20]));
    for (const x of book.xfs) {
      const b = new Buf().u16(fontFile(x.font)).u16(x.fmt).u16((x.locked ? 1 : 0) | (x.hidden ? 2 : 0));
      const rot = x.rotation === 255 ? 255 : x.rotation > 0 ? x.rotation : x.rotation < 0 ? 90 - x.rotation : 0;
      b.u8((H_CODE[x.hAlign ?? 'general'] ?? 0) | (x.wrap ? 8 : 0) | ((V_CODE[x.vAlign ?? 'bottom'] ?? 2) << 4)).u8(rot).u8(Math.min(15, x.indent)).u8(0xfc);
      const bc = (side: typeof x.top) => (side ? (BORDER_CODE[side.style] ?? 1) : 0);
      const ci = (side: typeof x.top) => (side ? (book.paletteIndex(side.color) ?? 64) : 0);
      b.u16(bc(x.left) | (bc(x.right) << 4) | (bc(x.top) << 8) | (bc(x.bottom) << 12));
      b.u16(ci(x.left) | (ci(x.right) << 7));
      b.u32(ci(x.top) | (ci(x.bottom) << 7) | ((x.fill ? 1 : 0) << 26) | 0x02000000);
      const fore = x.fill ? (book.paletteIndex(x.fill) ?? 64) : 64;
      b.u16(fore | ((x.fill ? 64 : 65) << 7));
      o.push(...record(0xe0, b.b));
    }
    o.push(...record(0x293, [0, 0x80, 0, 0xff]));
    if (book.colors.length) {
      const pal = book.palette();
      const b = new Buf().u16(56);
      for (const c of pal) b.u8(parseInt(c.slice(0, 2), 16)).u8(parseInt(c.slice(2, 4), 16)).u8(parseInt(c.slice(4, 6), 16)).u8(0);
      o.push(...record(0x92, b.b));
    }
    sheets.forEach((s, i) => {
      const b = new Buf().u32(offsets[i] ?? 0).u8(s.state === 'hidden' ? 1 : s.state === 'veryHidden' ? 2 : 0).u8(0);
      const name = s.name.slice(0, 31);
      const wide = /[^\u0000-ÿ]/.test(name);
      b.u8(name.length).u8(wide ? 1 : 0);
      for (let k = 0; k < name.length; k++) wide ? b.u16(name.charCodeAt(k)) : b.u8(name.charCodeAt(k));
      o.push(...record(0x85, b.b));
    });
    if (xtis.length) {
      o.push(...record(0x1ae, [sheets.length & 255, sheets.length >> 8, 0x01, 0x04]));
      const b = new Buf().u16(xtis.length);
      for (const s of xtis) b.u16(0).u16(s).u16(s);
      o.push(...record(0x17, b.b));
    }
    if (strings.length) o.push(...sstRecords(strings, strRefs));
    o.push(...record(0x0a));
    return o;
  };

  const sheetStream = (blk: (typeof sheetBlocks)[number]): number[] => {
    const { sheet, cells, rowsSeen } = blk;
    const o: number[] = [];
    o.push(...record(0x809, new Buf().u16(0x0600).u16(0x0010).u16(0x4f5a).u16(0x07cd).u32(0x000200c1).u32(0x00000806).b));
    // column widths and hidden columns
    const cols = new Set<number>([...sheet.colWidths.keys(), ...sheet.hiddenCols].filter((c) => c <= MAX_COL));
    for (const c of [...cols].sort((a, b) => a - b)) {
      const w = sheet.colWidths.get(c);
      o.push(...record(0x7d, new Buf().u16(c).u16(c).u16(w !== undefined ? px2chars(w) : 2340).u16(15).u16(sheet.hiddenCols.has(c) ? 1 : 0).u16(0).b));
    }
    const rows = [...new Set([...rowsSeen.keys(), ...[...sheet.rowHeights.keys(), ...sheet.hiddenRows].filter((r) => r <= MAX_ROW)])].sort((a, b) => a - b);
    const lastRow = rows.length ? rows[rows.length - 1]! : -1;
    let lastCol = 0;
    for (const r of rowsSeen.values()) lastCol = Math.max(lastCol, r.max);
    o.push(...record(0x200, new Buf().u32(rows.length ? rows[0]! : 0).u32(lastRow + 1).u16(0).u16(lastCol + 1).u16(0).b));
    for (const r of rows) {
      const seen = rowsSeen.get(r);
      const h = sheet.rowHeights.get(r);
      const hidden = sheet.hiddenRows.has(r);
      o.push(...record(0x208, new Buf().u16(r).u16(seen?.min ?? 0).u16((seen?.max ?? -1) + 1).u16(h !== undefined ? Math.round(((h * 72) / 96) * 20) : 0xff).u16(0).u16(0).u16(0x100 | (hidden ? 0x20 : 0) | (h !== undefined ? 0x40 : 0)).u16(15).b));
    }
    for (const c of cells) o.push(...c);
    const merges = sheet.merges.filter((m) => m.r2 <= MAX_ROW && m.c2 <= MAX_COL);
    for (let i = 0; i < merges.length; i += 1026) {
      const part = merges.slice(i, i + 1026);
      const b = new Buf().u16(part.length);
      for (const m of part) b.u16(m.r1).u16(m.r2).u16(m.c1).u16(m.c2);
      o.push(...record(0xe5, b.b));
    }
    o.push(...record(0x23e, new Buf().u16(blk.sheet === wb.sheets[0] ? 0x06b6 : 0x04b6).u16(0).u16(0).u32(0x40).u16(0).u16(100).u32(0).b));
    o.push(...record(0x0a));
    return o;
  };

  const streams = sheetBlocks.map(sheetStream);
  const lengthOfGlobals = globals(sheets.map(() => 0)).length;
  const offsets: number[] = [];
  let at = lengthOfGlobals;
  for (const s of streams) {
    offsets.push(at);
    at += s.length;
  }
  const all = Uint8Array.from([...globals(offsets), ...streams.flat()]);
  return { bytes: writeCfb('Workbook', all), warnings };
}

export type { Sheet };
