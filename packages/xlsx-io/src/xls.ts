import type { Rect, Style } from '@suitenova/calc-engine';
import { anchorRect, parseBlips, parseShapes, parseXlsChart, type ChartRec, type XlsAnchor } from './xls-draw';
import { decryptXls } from './xls-crypt';
import { toValidation } from './binvalid';
import { parseXlsDxfn, toCondFormat } from './binfmt';
import { readCfbStream } from './cfb';
import { decodePtg, isExp, type PtgContext } from './ptg';
import type { ReadResult } from './reader';
import { borderOf, hAlignOf, indexedColor, textColor, vAlignOf } from './binstyle';
import { builtinFormat, decodeRk, ERROR_CODES, Sink } from './sink';

interface Rec {
  type: number;
  start: number;
  data: DataView;
  /** Data of the CONTINUE records that follow, in order. */
  cont: DataView[];
}

function* records(buf: Uint8Array, from = 0): Generator<Rec> {
  let p = from;
  while (p + 4 <= buf.length) {
    const type = buf[p]! | (buf[p + 1]! << 8);
    const len = buf[p + 2]! | (buf[p + 3]! << 8);
    const mk = (a: number, n: number) => new DataView(buf.buffer, buf.byteOffset + a, Math.min(n, buf.length - a));
    const rec: Rec = { type, start: p, data: mk(p + 4, len), cont: [] };
    let q = p + 4 + len;
    while (q + 4 <= buf.length && (buf[q]! | (buf[q + 1]! << 8)) === 0x3c) {
      const cl = buf[q + 2]! | (buf[q + 3]! << 8);
      rec.cont.push(mk(q + 4, cl));
      q += 4 + cl;
    }
    yield rec;
    p = q;
  }
}

/** Reads text from a record that may continue in the next ones (the flag byte of the encoding is repeated at each break). */
class Chunks {
  private i = 0;
  private p = 0;
  constructor(private parts: DataView[]) {}
  get done(): boolean {
    return this.i >= this.parts.length;
  }
  private roll(): void {
    while (this.i < this.parts.length && this.p >= this.parts[this.i]!.byteLength) {
      this.i++;
      this.p = 0;
    }
  }
  u8(): number {
    this.roll();
    return this.i < this.parts.length ? this.parts[this.i]!.getUint8(this.p++) : 0;
  }
  u16(): number {
    return this.u8() | (this.u8() << 8);
  }
  u32(): number {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number): void {
    for (let k = 0; k < n; k++) this.u8();
  }
  chars(n: number, wide: boolean): string {
    let s = '';
    let w = wide;
    for (let k = 0; k < n; k++) {
      const before = this.i;
      this.roll();
      // at the start of a continued part the encoding byte comes first
      if (this.i !== before && this.p === 0 && this.i < this.parts.length) w = (this.u8() & 1) !== 0;
      s += String.fromCharCode(w ? this.u16() : this.u8());
    }
    return s;
  }
  /** XLUnicodeString with a 16 bit length (SST, FORMAT, LABEL). */
  string(): string {
    const cch = this.u16();
    return this.rest(cch);
  }
  rest(cch: number): string {
    const flags = this.u8();
    const runs = flags & 8 ? this.u16() : 0;
    const ext = flags & 4 ? this.u32() : 0;
    const s = this.chars(cch, (flags & 1) !== 0);
    this.skip(runs * 4 + ext);
    return s;
  }
}

/** Opens a workbook of Excel 97–2003 (.xls): values, text, dates, errors, number formats, merged cells and sheet names. Formulas are kept as their last value. */
export async function readXls(data: Uint8Array | ArrayBuffer, password?: string): Promise<ReadResult> {
  const file = data instanceof Uint8Array ? data : new Uint8Array(data);
  const raw = readCfbStream(file, ['Workbook', 'Book']);
  const wbk = raw && decryptXls(raw, password);
  if (!wbk) throw new Error('El archivo .xls no tiene datos de libro (¿es de una versión de Excel anterior a 97?).');
  const sink = new Sink();
  const sheets: { name: string; pos: number }[] = [];
  const sst: string[] = [];
  const fmts = new Map<number, string>();
  const fonts: Style[] = [];
  const fontIcv: number[] = [];
  const palette = new Map<number, string>();
  const supInternal: boolean[] = [];
  let xti: PtgContext['xti'] = [];
  const externNames: string[][] = [];
  const xfRecords: DataView[] = [];
  const nameRecs: { name: string; hidden: boolean; builtin: boolean; itab: number; rgce: Uint8Array }[] = [];

  let blips: ReturnType<typeof parseBlips> = [];
  const joined = (r: Rec): Uint8Array => {
    const parts = [r.data, ...r.cont];
    const out = new Uint8Array(parts.reduce((n, x) => n + x.byteLength, 0));
    let o = 0;
    for (const x of parts) {
      out.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength), o);
      o += x.byteLength;
    }
    return out;
  };
  let lostDrawings = 0;
  // the global part: from the first record to the first EOF
  for (const r of records(wbk)) {
    const d = r.data;
    if (r.type === 0x0a) break;
    if (r.type === 0xeb) blips = parseBlips(joined(r));
    if (r.type === 0x22) sink.date1904 = d.getUint16(0, true) === 1;
    else if (r.type === 0x85) {
      const cch = d.getUint8(6);
      const wide = (d.getUint8(7) & 1) !== 0;
      let name = '';
      for (let i = 0; i < cch; i++) name += String.fromCharCode(wide ? d.getUint16(8 + i * 2, true) : d.getUint8(8 + i));
      sheets.push({ name, pos: d.getUint32(0, true) });
    } else if (r.type === 0x41e) fmts.set(d.getUint16(0, true), (() => { const c = new Chunks([d, ...r.cont]); c.skip(2); return c.string(); })());
    else if (r.type === 0x1ae) {
      supInternal.push(d.getUint16(2, true) === 0x0401);
      externNames.push([]);
    } else if (r.type === 0x18) {
      const cch = d.getUint8(3);
      const cce = d.getUint16(4, true);
      const flags = d.getUint16(0, true);
      const wide = (d.getUint8(14) & 1) !== 0;
      let nm = '';
      for (let k = 0; k < cch; k++) nm += String.fromCharCode(wide ? d.getUint16(15 + k * 2, true) : d.getUint8(15 + k));
      const at = 15 + (wide ? cch * 2 : cch);
      nameRecs.push({ name: nm, hidden: (flags & 1) !== 0, builtin: (flags & 0x20) !== 0, itab: d.getUint16(8, true), rgce: new Uint8Array(d.buffer, d.byteOffset + at, Math.min(cce, d.byteLength - at)) });
    } else if (r.type === 0x23) {
      const cch = d.getUint8(6);
      const wide = (d.getUint8(7) & 1) !== 0;
      let nm = '';
      for (let k = 0; k < cch; k++) nm += String.fromCharCode(wide ? d.getUint16(8 + k * 2, true) : d.getUint8(8 + k));
      externNames[externNames.length - 1]?.push(nm);
    }
    else if (r.type === 0x17) {
      const n = d.getUint16(0, true);
      xti = [];
      for (let k = 0; k < n; k++) {
        const sup = d.getUint16(2 + k * 6, true);
        xti.push(supInternal[sup] ? { sup, first: d.getInt16(4 + k * 6, true), last: d.getInt16(6 + k * 6, true) } : null);
      }
    } else if (r.type === 0x31) {
      const grbit = d.getUint16(2, true);
      const st: Style = { fontSize: d.getUint16(0, true) / 20 };
      if (d.getUint16(6, true) >= 700) st.bold = true;
      if (grbit & 2) st.italic = true;
      if (grbit & 8) st.strike = true;
      if (d.getUint8(10)) st.underline = true;
      fontIcv.push(d.getUint16(4, true));
      const cch = d.getUint8(14);
      const wide = (d.getUint8(15) & 1) !== 0;
      let nm = '';
      for (let k = 0; k < cch; k++) nm += String.fromCharCode(wide ? d.getUint16(16 + k * 2, true) : d.getUint8(16 + k));
      if (nm) st.fontName = nm;
      fonts.push(st);
    } else if (r.type === 0x92) {
      const n = d.getUint16(0, true);
      for (let k = 0; k < n; k++) palette.set(8 + k, [d.getUint8(2 + k * 4), d.getUint8(3 + k * 4), d.getUint8(4 + k * 4)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase());
    } else if (r.type === 0xe0) xfRecords.push(d);
    else if (r.type === 0xfc) {
      const c = new Chunks([d, ...r.cont]);
      c.skip(4);
      const unique = c.u32();
      for (let k = 0; k < unique && !c.done; k++) sst.push(c.string());
    }
  }
  // the styles of the cells: the font (the fourth slot of the list does not exist in the file), format, fill, borders and alignment
  for (const d of xfRecords) {
    const fi = d.getUint16(0, true);
    const fx = fi >= 4 ? fi - 1 : fi;
    const st: Style = { ...(fonts[fx] ?? {}) };
    // the colour of the font is read now: the palette of the file comes after the fonts
    const fc = textColor(indexedColor(fontIcv[fx] ?? 0x7fff, palette));
    if (fc) st.color = fc;
    const id = d.getUint16(2, true);
    const code = id === 0 ? undefined : (fmts.get(id) ?? builtinFormat(id));
    if (code && code !== 'General') st.numFmt = code;
    const al = d.getUint8(6);
    const h = hAlignOf(al & 7);
    if (h) st.hAlign = h;
    const v = vAlignOf((al >> 4) & 7);
    if (v && v !== 'bottom') st.vAlign = v;
    if (al & 8) st.wrap = true;
    const ind = d.getUint8(8) & 15;
    if (ind) st.indent = ind;
    const rot = d.getUint8(7);
    if (rot === 255) st.rotation = 255;
    else if (rot > 0 && rot <= 90) st.rotation = rot;
    else if (rot > 90 && rot <= 180) st.rotation = -(rot - 90);
    const dg = d.getUint16(10, true);
    const c1 = d.getUint16(12, true);
    const c2 = d.getUint32(14, true);
    const left = borderOf(dg & 15, indexedColor(c1 & 127, palette));
    const right = borderOf((dg >> 4) & 15, indexedColor((c1 >> 7) & 127, palette));
    const top = borderOf((dg >> 8) & 15, indexedColor(c2 & 127, palette));
    const bottom = borderOf((dg >> 12) & 15, indexedColor((c2 >> 7) & 127, palette));
    if (left) st.left = left;
    if (right) st.right = right;
    if (top) st.top = top;
    if (bottom) st.bottom = bottom;
    if (((c2 >>> 26) & 63) === 1) {
      const bg = indexedColor(d.getUint16(18, true) & 127, palette);
      if (bg) st.bg = bg;
    }
    if ((d.getUint16(4, true) & 1) === 0) st.locked = false;
    sink.addXf(st);
  }

  // defined names first: formulas use them
  const ctxOf = (row: number, col: number): PtgContext => ({ sheetNames: sink.names, xti, externNames, names: nameRecs.map((n) => n.name), wide: false, base: { row, col } });
  for (const n of nameRecs) {
    if (n.hidden || n.builtin || n.name.startsWith('_xlfn.')) continue;
    const text = decodePtg(n.rgce, ctxOf(0, 0));
    if (text) sink.defineName(n.name, text, n.itab > 0 ? n.itab - 1 : undefined);
  }
  let formulas = 0;
  let lostFormulas = 0;
  let lostRules = 0;
  let cfPending = 0;
  let cfSeq = 0;
  let cfRanges: Rect[] = [];
  let validations = 0;
  let lostValidations = 0;
  // every sheet exists before the first formula is read: they refer to each other
  sheets.forEach((sh) => sink.addSheet(sh.name));
  sheets.forEach((sh, si) => {
    let pendingString: { row: number; col: number; xf: number } | null = null;
    const fcells: { row: number; col: number; rgce: Uint8Array }[] = [];
    const shared: { r1: number; r2: number; c1: number; c2: number; rgce: Uint8Array }[] = [];
    let depth = 0;
    let shape: { pib?: number; anchor?: XlsAnchor } | undefined;
    let pendingChart: XlsAnchor | null = null;
    let chartRecs: ChartRec[] | null = null;
    let drawn = 0;
    for (const r of records(wbk, sh.pos)) {
      const d = r.data;
      if (r.type === 0x809) {
        depth++;
        if (depth === 2 && pendingChart) chartRecs = [];
        continue;
      }
      if (r.type === 0x0a) {
        if (--depth <= 0) break;
        if (depth === 1 && chartRecs && pendingChart) {
          const def = parseXlsChart(chartRecs, (g) => decodePtg(g, ctxOf(0, 0)));
          const sheetObj = sink.sheetAt(si);
          const rect = sheetObj && anchorRect(sheetObj, pendingChart);
          if (def && sheetObj && rect) sheetObj.charts.push({ ...def, id: `chart-xls-${sheetObj.id}-${++drawn}`, ...rect } as never);
          else lostDrawings++;
          chartRecs = null;
          pendingChart = null;
        }
        continue;
      }
      if (depth >= 2) {
        chartRecs?.push({ type: r.type, data: d });
        continue;
      }
      switch (r.type) {
        case 0xec:
          shape = parseShapes(joined(r)).filter((s) => s.anchor).pop() ?? shape;
          break;
        case 0x5d: {
          // an object: the kind tells what the last drawing record was
          const ot = d.byteLength >= 6 && d.getUint16(0, true) === 0x15 ? d.getUint16(4, true) : 0;
          const sheetObj = sink.sheetAt(si);
          if (ot === 8 && shape && sheetObj) {
            const blip = shape.pib ? blips[shape.pib - 1] : null;
            const rect = shape.anchor && anchorRect(sheetObj, shape.anchor);
            if (blip && rect) sheetObj.images.push({ id: `img-xls-${sheetObj.id}-${++drawn}`, media: sink.wb.addMedia(blip.mime, blip.data), ...rect });
            else lostDrawings++;
          } else if (ot === 5 && shape?.anchor) pendingChart = shape.anchor;
          else if (ot === 5) lostDrawings++;
          break;
        }
        case 0xfd: // text from the shared strings
          sink.put(si, d.getUint16(0, true), d.getUint16(2, true), sst[d.getUint32(6, true)] ?? '', d.getUint16(4, true));
          break;
        case 0x204: // text in the cell itself
          sink.put(si, d.getUint16(0, true), d.getUint16(2, true), new Chunks([new DataView(d.buffer, d.byteOffset + 6, d.byteLength - 6)]).string(), d.getUint16(4, true));
          break;
        case 0x201:
          sink.blank(si, d.getUint16(0, true), d.getUint16(2, true), d.getUint16(4, true));
          break;
        case 0xbe: {
          const row = d.getUint16(0, true);
          const first = d.getUint16(2, true);
          const n = (d.byteLength - 6) / 2;
          for (let k = 0; k < n; k++) sink.blank(si, row, first + k, d.getUint16(4 + k * 2, true));
          break;
        }
        case 0x7d: {
          // column widths and hidden columns
          const px = Math.round((d.getUint16(4, true) / 256) * 7 + 5);
          for (let c = d.getUint16(0, true); c <= Math.min(d.getUint16(2, true), 255); c++) {
            if (px > 5) sink.setColWidth(si, c, px);
            if (d.getUint16(8, true) & 1) sink.hideCol(si, c);
          }
          break;
        }
        case 0x208: {
          // row heights (only the ones the user set) and hidden rows
          const flags = d.getUint16(12, true);
          const row = d.getUint16(0, true);
          if (flags & 0x40) sink.setRowHeight(si, row, Math.round((((d.getUint16(6, true) & 0x7fff) / 20) * 96) / 72));
          if (flags & 0x20) sink.hideRow(si, row);
          break;
        }
        case 0x203:
          sink.put(si, d.getUint16(0, true), d.getUint16(2, true), d.getFloat64(6, true), d.getUint16(4, true));
          break;
        case 0x27e:
          sink.put(si, d.getUint16(0, true), d.getUint16(2, true), decodeRk(d.getUint32(6, true)), d.getUint16(4, true));
          break;
        case 0xbd: {
          const row = d.getUint16(0, true);
          const first = d.getUint16(2, true);
          const n = (d.byteLength - 6) / 6;
          for (let k = 0; k < n; k++) sink.put(si, row, first + k, decodeRk(d.getUint32(6 + k * 6, true)), d.getUint16(4 + k * 6, true));
          break;
        }
        case 0x205:
          if (d.getUint8(7)) sink.put(si, d.getUint16(0, true), d.getUint16(2, true), { error: ERROR_CODES[d.getUint8(6)] ?? '#VALUE!' }, d.getUint16(4, true));
          else sink.put(si, d.getUint16(0, true), d.getUint16(2, true), d.getUint8(6) !== 0, d.getUint16(4, true));
          break;
        case 0x06: {
          formulas++;
          const row = d.getUint16(0, true);
          const col = d.getUint16(2, true);
          const cce = d.getUint16(20, true);
          if (22 + cce <= d.byteLength) fcells.push({ row, col, rgce: new Uint8Array(d.buffer, d.byteOffset + 22, cce) });
          if (d.getUint16(12, true) === 0xffff) {
            const kind = d.getUint8(6);
            if (kind === 0) pendingString = { row, col, xf: d.getUint16(4, true) };
            else if (kind === 1) sink.put(si, row, col, d.getUint8(8) !== 0, d.getUint16(4, true));
            else if (kind === 2) sink.put(si, row, col, { error: ERROR_CODES[d.getUint8(8)] ?? '#VALUE!' }, d.getUint16(4, true));
          } else sink.put(si, row, col, d.getFloat64(6, true), d.getUint16(4, true));
          break;
        }
        case 0x4bc: {
          const cce = d.getUint16(8, true);
          shared.push({ r1: d.getUint16(0, true), r2: d.getUint16(2, true), c1: d.getUint8(4), c2: d.getUint8(5), rgce: new Uint8Array(d.buffer, d.byteOffset + 10, cce) });
          break;
        }
        case 0x207:
          if (pendingString) {
            sink.put(si, pendingString.row, pendingString.col, new Chunks([d, ...r.cont]).string(), pendingString.xf);
            pendingString = null;
          }
          break;
        case 0x1b0: {
          // conditional formatting header: how many rules follow and the ranges they cover
          lostRules += cfPending;
          cfPending = d.getUint16(0, true);
          const n = d.getUint16(12, true);
          cfRanges = [];
          for (let k = 0; k < n; k++) cfRanges.push({ r1: d.getUint16(14 + k * 8, true), r2: d.getUint16(16 + k * 8, true), c1: d.getUint16(18 + k * 8, true), c2: Math.min(d.getUint16(20 + k * 8, true), 16383) });
          break;
        }
        case 0x1b1: {
          // a rule on the value of the cell or on a formula, with its format
          if (cfPending > 0) cfPending--;
          const ct = d.getUint8(0);
          const cce1 = d.getUint16(2, true);
          const cce2 = d.getUint16(4, true);
          const fmtSize = d.byteLength - 6 - cce1 - cce2;
          const base = cfRanges[0] ?? { r1: 0, c1: 0 };
          const g = (from: number, n: number) => (n ? decodePtg(new Uint8Array(d.buffer, d.byteOffset + from, n), ctxOf(base.r1, base.c1)) : null);
          const f1 = g(6 + fmtSize, cce1);
          const f2 = g(6 + fmtSize + cce1, cce2);
          const raw = {
            iType: ct === 1 ? 1 : 2,
            iTemplate: ct === 1 ? 0 : 1,
            dxfId: -1,
            priority: ++cfSeq,
            param: d.getUint8(1),
            stopIfTrue: false,
            flags: 0,
            formulas: [f1 ?? '', ...(f2 ? [f2] : [])],
            ranges: cfRanges,
            values: [],
            colors: [],
            format: parseXlsDxfn(d, 6, fmtSize, palette),
          };
          const rule = (ct === 1 || ct === 2) && f1 ? toCondFormat(raw) : null;
          if (rule) sink.addCondFormat(si, rule);
          else lostRules++;
          break;
        }
        case 0x1be: {
          // data validation: flags, four messages, two formulas and the ranges it covers
          const c = new Chunks([d, ...r.cont]);
          const flags = c.u32();
          const promptTitle = c.string();
          const errorTitle = c.string();
          const prompt = c.string();
          const error = c.string();
          const rgceOf = () => {
            const cce = c.u16();
            c.skip(2);
            const b = new Uint8Array(cce);
            for (let k = 0; k < cce; k++) b[k] = c.u8();
            return b;
          };
          const g1 = rgceOf();
          const g2 = rgceOf();
          const cref = c.u16();
          const ranges: Rect[] = [];
          for (let k = 0; k < cref; k++) {
            const r1 = c.u16();
            const r2 = c.u16();
            const c1 = c.u16();
            const c2 = c.u16();
            ranges.push({ r1, c1, r2, c2: Math.min(c2, 16383) });
          }
          const base = ranges[0] ?? { r1: 0, c1: 0 };
          const text = (b: Uint8Array) => (b.length ? decodePtg(b, ctxOf(base.r1, base.c1)) : null);
          validations++;
          const v = toValidation(validations, { flags, promptTitle, prompt, errorTitle, error, f1: text(g1), f2: text(g2), ranges }, ',');
          if (v) sink.addValidation(si, v);
          else lostValidations++;
          break;
        }
        case 0xe5: {
          const n = d.getUint16(0, true);
          for (let k = 0; k < n; k++) sink.merge(si, d.getUint16(2 + k * 8, true), d.getUint16(6 + k * 8, true), d.getUint16(4 + k * 8, true), d.getUint16(8 + k * 8, true));
          break;
        }
      }
    }
    // formulas: the value is already in the cell; the formula goes over it where it can be translated
    let lost = 0;
    for (const f of fcells) {
      let rgce = f.rgce;
      if (isExp(rgce)) {
        const sh = shared.find((s) => f.row >= s.r1 && f.row <= s.r2 && f.col >= s.c1 && f.col <= s.c2);
        if (!sh) {
          lost++;
          continue;
        }
        rgce = sh.rgce;
      }
      const text = decodePtg(rgce, ctxOf(f.row, f.col));
      if (text) sink.formula(si, f.row, f.col, text);
      else lost++;
    }
    lostFormulas += lost;
  });
  lostRules += cfPending;
  const warnings: string[] = [];
  if (lostDrawings) warnings.push(`${lostDrawings} gráfico(s) o imagen(es) de un archivo .xls no se pudieron importar (formatos de imagen vectoriales o gráficos con un diseño que Nova no dibuja).`);
  if (lostRules) warnings.push(`${lostRules} regla(s) de formato condicional de un archivo .xls (escalas de color, barras de datos, conjuntos de iconos, primeros y últimos, texto, duplicados, fechas y similares) no se importan.`);
  if (lostValidations) warnings.push(`${lostValidations} validación(es) de datos de un archivo .xls no se pudieron traducir.`);
  if (lostFormulas) warnings.push(`${lostFormulas} fórmula(s) de un archivo .xls (con nombres definidos, matrices u otros libros) se abren como su último valor.`);
  return { workbook: sink.wb, warnings };
}
