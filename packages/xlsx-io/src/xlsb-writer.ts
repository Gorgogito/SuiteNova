import JSZip from 'jszip';
import { CalcError, type Scalar, type Workbook } from '@suitenova/calc-engine';
import { BinStyleBook, BORDER_CODE, H_CODE, V_CODE } from './binstyle-write';
import { encodeFormula } from './ptg-write';
import type { WrittenBinary } from './xls-writer';

const ERR: Record<string, number> = { '#NULL!': 0, '#DIV/0!': 7, '#VALUE!': 15, '#REF!': 23, '#NAME?': 29, '#NUM!': 36, '#N/A': 42 };
const keyRow = (k: number) => Math.floor(k / 16384);
const keyCol = (k: number) => k % 16384;
const MAX_ROW = 1048575;
const MAX_COL = 16383;

class Out {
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
  /** XLWideString: 32-bit length and UTF-16 text. */
  wide(s: string): this {
    this.u32(s.length);
    for (let i = 0; i < s.length; i++) this.u16(s.charCodeAt(i));
    return this;
  }
  /** BrtColor of the system: index 64 is the foreground and 65 the background. */
  sysColor(index: number): this {
    return this.u8(0x03).u8(index).u16(0).u32(0xff000000);
  }
  /** BrtColor: an RGB colour, or the automatic one. */
  color(hex: string | undefined): this {
    if (!hex) return this.u8(0x01).u8(0).u16(0).u32(0);
    const h = hex.replace('#', '');
    return this.u8(0x05).u8(0).u16(0).u8(parseInt(h.slice(0, 2), 16)).u8(parseInt(h.slice(2, 4), 16)).u8(parseInt(h.slice(4, 6), 16)).u8(0xff);
  }
}

/** A record of BIFF12: the type and the length use 7 bits per byte. */
function rec(type: number, data: ArrayLike<number> = []): number[] {
  const out: number[] = [];
  if (type < 0x80) out.push(type);
  else out.push((type & 0x7f) | 0x80, type >> 7);
  let n = data.length;
  do {
    const b = n & 0x7f;
    n >>= 7;
    out.push(n ? b | 0x80 : b);
  } while (n);
  for (let i = 0; i < data.length; i++) out.push(data[i]!);
  return out;
}

/** Saves the book as Excel binary (.xlsb): values, formulas, number formats, fonts, colours, fills, borders, alignment, merged cells, widths, heights and hidden rows and columns. */
export async function writeXlsb(wb: Workbook): Promise<WrittenBinary> {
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
  let formulaValues = 0;

  const sheetBins = sheets.map((sheet) => {
    const keys = [...sheet.cells.keys()].filter((k) => keyRow(k) <= MAX_ROW && keyCol(k) <= MAX_COL).sort((a, b) => a - b);
    const byRow = new Map<number, number[]>();
    for (const k of keys) {
      const r = keyRow(k);
      (byRow.get(r) ?? byRow.set(r, []).get(r)!).push(k);
    }
    const rowNums = [...new Set([...byRow.keys(), ...sheet.rowHeights.keys(), ...sheet.hiddenRows])].filter((r) => r <= MAX_ROW).sort((a, b) => a - b);
    const o: number[] = [];
    o.push(...rec(129), ...rec(147, Uint8Array.from('c904020040000000000000ffffffffffffffff00000000'.match(/../g)!.map((x) => parseInt(x, 16)))));
    let lastCol = 0;
    for (const k of keys) lastCol = Math.max(lastCol, keyCol(k));
    o.push(...rec(148, new Out().u32(rowNums.length ? rowNums[0]! : 0).u32(rowNums.length ? rowNums[rowNums.length - 1]! : 0).u32(0).u32(lastCol).b));
    o.push(...rec(133), ...rec(137, new Out().u16(0x039c).u32(0).u32(0).u32(0).u8(0x40).u8(0).u8(0).u8(0).u16(100).u16(0).u16(0).u16(0).u32(0).b), ...rec(152, new Out().u32(3).u32(0).u32(0).u32(0).u32(1).u32(0).u32(0).u32(0).u32(0).b), ...rec(138), ...rec(134));
    o.push(...rec(485, new Out().u32(0xffffffff).u16(10).u16(300).u32(0).b));
    const cols = [...new Set([...sheet.colWidths.keys(), ...sheet.hiddenCols])].filter((c) => c <= MAX_COL).sort((a, b) => a - b);
    if (cols.length) {
      o.push(...rec(390));
      for (const c of cols) {
        const w = sheet.colWidths.get(c);
        o.push(...rec(60, new Out().u32(c).u32(c).u32(w !== undefined ? Math.max(0, Math.round(((w - 5) / 7) * 256)) : 2340).u32(0).u16((w !== undefined ? 2 : 0) | (sheet.hiddenCols.has(c) ? 1 : 0)).b));
      }
      o.push(...rec(391));
    }
    o.push(...rec(145));
    for (const r of rowNums) {
      const h = sheet.rowHeights.get(r);
      const inRow = byRow.get(r) ?? [];
      const row = new Out().u32(r).u32(0).u16(h !== undefined ? Math.round(((h * 72) / 96) * 20) : 300).u8(0).u8((h !== undefined ? 0x20 : 0) | (sheet.hiddenRows.has(r) ? 0x10 : 0)).u8(0);
      if (inRow.length) row.u32(1).u32(keyCol(inRow[0]!)).u32(keyCol(inRow[inRow.length - 1]!));
      else row.u32(0);
      o.push(...rec(0, row.b));
      for (const k of inRow) {
        const c = sheet.cells.get(k)!;
        const col = keyCol(k);
        const head = () => new Out().u32(col).u32(book.xfOf(c.style));
        const v: Scalar = c.value;
        const spilled = sheet.spills.get(k);
        if (c.formula && !c.formula.cse && !(spilled && (spilled.rows > 1 || spilled.cols > 1))) {
          const rgce = encodeFormula(c.formula.text, { wide: true, sheetIndex: (n) => sheetIx.get(n.toLowerCase()) ?? -1, xti: xtiOf });
          if (rgce) {
            const tail = (b: Out) => b.u16(0).u32(rgce.length).bytes(rgce).u32(0);
            if (typeof v === 'number') o.push(...rec(9, tail(head().f64(v)).b));
            else if (typeof v === 'boolean') o.push(...rec(10, tail(head().u8(v ? 1 : 0)).b));
            else if (v instanceof CalcError) o.push(...rec(11, tail(head().u8(ERR[v.code] ?? 15)).b));
            else o.push(...rec(8, tail(head().wide(typeof v === 'string' ? v.slice(0, 32767) : '')).b));
            continue;
          }
          formulaValues++;
        }
        if (typeof v === 'number') o.push(...rec(5, head().f64(v).b));
        else if (typeof v === 'boolean') o.push(...rec(4, head().u8(v ? 1 : 0).b));
        else if (v instanceof CalcError) o.push(...rec(3, head().u8(ERR[v.code] ?? 15).b));
        else if (typeof v === 'string' && v !== '') {
          const s = v.slice(0, 32767);
          let i = strIx.get(s);
          if (i === undefined) {
            i = strings.length;
            strings.push(s);
            strIx.set(s, i);
          }
          strRefs++;
          o.push(...rec(7, head().u32(i).b));
        } else o.push(...rec(1, head().b));
      }
    }
    o.push(...rec(146));
    const merges = sheet.merges.filter((m) => m.r2 <= MAX_ROW && m.c2 <= MAX_COL);
    if (merges.length) {
      o.push(...rec(177, new Out().u32(merges.length).b));
      for (const m of merges) o.push(...rec(176, new Out().u32(m.r1).u32(m.r2).u32(m.c1).u32(m.c2).b));
      o.push(...rec(178));
    }
    o.push(...rec(130));
    return Uint8Array.from(o);
  });
  if (formulaValues) warnings.push(`${formulaValues} fórmula(s) con nombres, tablas, matrices o funciones que Nova no sabe codificar en .xlsb se guardaron como su valor.`);

  // ----- workbook.bin -----
  const w: number[] = [];
  w.push(...rec(131), ...rec(128, new Out().bytes(new Array(16).fill(0)).wide('xl').wide('7').wide('7').wide('30809').b), ...rec(153, new Out().u32(0x00010020).u32(0x028c0d).wide('').b));
  w.push(...rec(135), ...rec(158, new Out().u32(0x186).u32(0x186).u32(0x69f0).u32(0x3bf1).u32(600).u32(0).u32(0).u8(0x78).b), ...rec(136));
  w.push(...rec(143));
  sheets.forEach((s, i) => w.push(...rec(156, new Out().u32(s.state === 'hidden' ? 1 : s.state === 'veryHidden' ? 2 : 0).u32(i + 1).wide(`rId${i + 1}`).wide(s.name).b)));
  w.push(...rec(144));
  if (xtis.length) {
    w.push(...rec(353), ...rec(357));
    const x = new Out().u32(xtis.length);
    for (const s of xtis) x.u32(0).u32(s).u32(s);
    w.push(...rec(362, x.b), ...rec(354));
  }
  w.push(...rec(157, new Out().u32(0x2ea35).u32(1).u32(100).f64(0.001).u32(16).u16(0x6a).b), ...rec(132));

  // ----- styles.bin -----
  const fills: (string | undefined)[] = [undefined, undefined];
  const borders: string[] = [JSON.stringify([undefined, undefined, undefined, undefined])];
  const fillOf = (c: string | undefined): number => {
    if (!c) return 0;
    let i = fills.findIndex((f, k) => k > 1 && f === c);
    if (i < 0) {
      i = fills.length;
      fills.push(c);
    }
    return i;
  };
  const borderOf = (x: { top?: unknown; right?: unknown; bottom?: unknown; left?: unknown }): number => {
    const key = JSON.stringify([x.top, x.bottom, x.left, x.right]);
    let i = borders.indexOf(key);
    if (i < 0) {
      i = borders.length;
      borders.push(key);
    }
    return i;
  };
  const xfRecs = book.xfs.map((x) => {
    const fill = fillOf(x.fill);
    const bd = borderOf(x);
    const rot = x.rotation === 255 ? 255 : x.rotation > 0 ? x.rotation : x.rotation < 0 ? 90 - x.rotation : 0;
    const flags = (H_CODE[x.hAlign ?? 'general'] ?? 0) | ((V_CODE[x.vAlign ?? 'bottom'] ?? 2) << 3) | (x.wrap ? 64 : 0) | (x.locked ? 0x1000 : 0) | (x.hidden ? 0x2000 : 0);
    const apply = (x.fmt ? 1 : 0) | (x.font ? 2 : 0) | (fill ? 4 : 0) | (bd ? 8 : 0) | (flags & 0x7f ? 16 : 0);
    return new Out().u16(0).u16(x.fmt).u16(x.font).u16(fill).u16(bd).u8(rot).u8(Math.min(15, x.indent)).u16(flags).u16(apply).b;
  });
  const s: number[] = [];
  s.push(...rec(278));
  if (book.customFormats.length) {
    s.push(...rec(615, new Out().u32(book.customFormats.length).b));
    book.customFormats.forEach((code, i) => s.push(...rec(44, new Out().u16(164 + i).wide(code).b)));
    s.push(...rec(616));
  }
  s.push(...rec(611, new Out().u32(book.fonts.length).b));
  for (const f of book.fonts) s.push(...rec(43, new Out().u16(Math.round(f.size * 20)).u16((f.italic ? 2 : 0) | (f.strike ? 8 : 0)).u16(f.bold ? 700 : 400).u16(0).u8(f.underline ? 1 : 0).u8(2).u8(0).u8(0).color(f.color ?? '#000000').u8(2).wide(f.name).b));
  s.push(...rec(612));
  s.push(...rec(603, new Out().u32(fills.length).b));
  fills.forEach((c, i) => {
    const o = new Out().u32(i === 1 ? 17 : c ? 1 : 0);
    if (i < 2) o.sysColor(64).sysColor(65);
    else o.color(c).sysColor(65);
    o.u32(0).f64(0).f64(0).f64(0).f64(0).f64(0).u32(0);
    s.push(...rec(45, o.b));
  });
  s.push(...rec(604));
  s.push(...rec(613, new Out().u32(borders.length).b));
  const sideOf = (o: Out, side: { style: string; color?: string } | undefined) => o.u16(side ? (BORDER_CODE[side.style] ?? 1) : 0).color(side?.color);
  for (const b of borders) {
    const [top, bottom, left, right] = JSON.parse(b) as ({ style: string; color?: string } | null)[];
    const o = new Out().u8(0);
    for (const sd of [top, bottom, left, right]) sideOf(o, sd ?? undefined);
    sideOf(o, undefined);
    s.push(...rec(46, o.b));
  }
  s.push(...rec(614));
  s.push(...rec(626, new Out().u32(1).b), ...rec(47, new Out().u16(0xffff).u16(0).u16(0).u16(0).u16(0).u8(0).u8(0).u16(0x1010).u16(0).b), ...rec(627));
  s.push(...rec(617, new Out().u32(xfRecs.length).b));
  for (const x of xfRecs) s.push(...rec(47, x));
  s.push(...rec(618));
  s.push(...rec(619, new Out().u32(1).b), ...rec(48, new Out().u32(0).u16(1).u8(0).u8(0).wide('Normal').b), ...rec(620));
  s.push(...rec(505, new Out().u32(0).b), ...rec(506), ...rec(279));

  // ----- sharedStrings.bin -----
  const ss: number[] = [...rec(159, new Out().u32(strRefs).u32(strings.length).b)];
  for (const t of strings) ss.push(...rec(19, new Out().u8(0).wide(t).b));
  ss.push(...rec(160));

  const zip = new JSZip();
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/><Override PartName="/xl/workbook.bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/>${sheets.map((_s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.bin" ContentType="application/vnd.ms-excel.worksheet"/>`).join('')}<Override PartName="/xl/styles.bin" ContentType="application/vnd.ms-excel.styles"/><Override PartName="/xl/sharedStrings.bin" ContentType="application/vnd.ms-excel.sharedStrings"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.bin"/></Relationships>`);
  zip.file('xl/_rels/workbook.bin.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_s, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.bin"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.bin"/><Relationship Id="rId${sheets.length + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.bin"/></Relationships>`);
  zip.file('xl/workbook.bin', Uint8Array.from(w));
  zip.file('xl/styles.bin', Uint8Array.from(s));
  zip.file('xl/sharedStrings.bin', Uint8Array.from(ss));
  sheetBins.forEach((b, i) => zip.file(`xl/worksheets/sheet${i + 1}.bin`, b));
  return { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), warnings };
}
