import JSZip from 'jszip';
import type { ReadResult } from './reader';
import { decodePtg, isExp, type PtgContext } from './ptg';
import type { Border, Style } from '@suitenova/calc-engine';
import { borderOf, brtColor, hAlignOf, textColor, vAlignOf } from './binstyle';
import { DEFAULT_THEME } from './colors';
import { builtinFormat, decodeRk, ERROR_CODES, Sink } from './sink';
import { loadDrawing } from './reader';
import { parser } from './xml';

interface Rec {
  type: number;
  data: DataView;
}

/** Records of a BIFF12 stream: a type of 1–2 bytes and a length of 1–4 bytes, both 7 bits per byte. */
function* records(buf: Uint8Array): Generator<Rec> {
  let p = 0;
  while (p < buf.length) {
    let type = buf[p++]!;
    if (type & 0x80) type = (type & 0x7f) | ((buf[p++]! & 0x7f) << 7);
    let len = 0;
    for (let i = 0; i < 4; i++) {
      const b = buf[p++]!;
      len |= (b & 0x7f) << (7 * i);
      if (!(b & 0x80)) break;
    }
    yield { type, data: new DataView(buf.buffer, buf.byteOffset + p, Math.min(len, buf.length - p)) };
    p += len;
  }
}

/** XLWideString: u32 length then UTF-16 text; returns the text and the position after it. */
function wide(d: DataView, p: number): [string, number] {
  const n = d.getUint32(p, true);
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint16(p + 4 + i * 2, true));
  return [s, p + 4 + n * 2];
}

const parseRels = (xml: string): Map<string, string> => {
  const m = new Map<string, string>();
  for (const r of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]*)"/.exec(r[0])?.[1];
    const target = /\bTarget="([^"]*)"/.exec(r[0])?.[1];
    if (id && target) m.set(id, target);
  }
  return m;
};

/** Opens a binary workbook (.xlsb): values, text, dates, errors, number formats, merged cells and sheet names. Formulas are kept as their last value. */
export async function readXlsb(data: Uint8Array | ArrayBuffer): Promise<ReadResult> {
  const zip = await JSZip.loadAsync(data);
  const bin = async (path: string): Promise<Uint8Array | null> => {
    const f = zip.file(path);
    return f ? f.async('uint8array') : null;
  };
  const wbBin = await bin('xl/workbook.bin');
  if (!wbBin) throw new Error('El archivo .xlsb no tiene xl/workbook.bin.');
  const sink = new Sink();
  const rels = parseRels((await zip.file('xl/_rels/workbook.bin.rels')?.async('string')) ?? '');

  const sheetsInfo: { name: string; path: string }[] = [];
  const supInternal: boolean[] = [];
  let xti: PtgContext['xti'] = [];
  const nameRecs: { name: string; hidden: boolean; builtin: boolean; itab: number; rgce: Uint8Array }[] = [];
  for (const r of records(wbBin)) {
    if (r.type === 153) sink.date1904 = (r.data.getUint32(0, true) & 1) !== 0;
    else if (r.type === 357 || r.type === 358 || r.type === 355 || r.type === 667) supInternal.push(r.type === 357);
    else if (r.type === 362) {
      const n = r.data.getUint32(0, true);
      xti = [];
      for (let k = 0; k < n; k++) {
        const sup = r.data.getUint32(4 + k * 12, true);
        xti.push(supInternal[sup] ? { sup, first: r.data.getInt32(8 + k * 12, true), last: r.data.getInt32(12 + k * 12, true) } : null);
      }
    } else if (r.type === 39) {
      const flags = r.data.getUint32(0, true);
      const [nm, q] = wide(r.data, 9);
      const cce = r.data.getUint32(q, true);
      const itab = r.data.getUint32(5, true);
      nameRecs.push({ name: nm, hidden: (flags & 1) !== 0, builtin: (flags & 0x20) !== 0, itab: itab === 0xffffffff ? -1 : itab, rgce: new Uint8Array(r.data.buffer, r.data.byteOffset + q + 4, Math.min(cce, r.data.byteLength - q - 4)) });
    } else if (r.type === 156) {
      const [rid, p] = wide(r.data, 8);
      const [name] = wide(r.data, p);
      const target = rels.get(rid);
      if (target) sheetsInfo.push({ name, path: target.startsWith('/') ? target.slice(1) : 'xl/' + target });
    }
  }

  const sst: string[] = [];
  const sstBin = await bin('xl/sharedStrings.bin');
  if (sstBin) for (const r of records(sstBin)) if (r.type === 19) sst.push(wide(r.data, 1)[0]);

  const fmts = new Map<number, string>();
  const fonts: Style[] = [];
  const fills: (string | undefined)[] = [];
  const borders: { top?: Border; right?: Border; bottom?: Border; left?: Border }[] = [];
  const stBin = await bin('xl/styles.bin');
  if (stBin) {
    let inXfs = false;
    for (const r of records(stBin)) {
      const d = r.data;
      if (r.type === 44) fmts.set(d.getUint16(0, true), wide(d, 2)[0]);
      else if (r.type === 43) {
        const st: Style = { fontSize: d.getUint16(0, true) / 20 };
        if (d.getUint16(4, true) >= 700) st.bold = true;
        if (d.getUint16(2, true) & 2) st.italic = true;
        if (d.getUint16(2, true) & 8) st.strike = true;
        if (d.getUint8(8)) st.underline = true;
        const col = textColor(brtColor(d, 12, DEFAULT_THEME));
        if (col) st.color = col;
        const nm = d.byteLength > 25 ? wide(d, 21)[0] : '';
        if (nm) st.fontName = nm;
        fonts.push(st);
      } else if (r.type === 45) fills.push(d.getUint32(0, true) === 1 ? brtColor(d, 4, DEFAULT_THEME) : undefined);
      else if (r.type === 46) {
        // flags, then for top, bottom, left and right: the style (2 bytes) and the colour (8)
        const side = (k: number) => borderOf(d.getUint16(1 + k * 10, true), brtColor(d, 3 + k * 10, DEFAULT_THEME));
        borders.push({ top: side(0), bottom: side(1), left: side(2), right: side(3) });
      } else if (r.type === 617) inXfs = true;
      else if (r.type === 618) inXfs = false;
      else if (r.type === 47 && inXfs) {
        const st: Style = { ...(fonts[d.getUint16(4, true)] ?? {}) };
        const id = d.getUint16(2, true);
        const code = id === 0 ? undefined : (fmts.get(id) ?? builtinFormat(id));
        if (code && code !== 'General') st.numFmt = code;
        const bg = fills[d.getUint16(6, true)];
        if (bg) st.bg = bg;
        const b = borders[d.getUint16(8, true)];
        if (b?.top) st.top = b.top;
        if (b?.right) st.right = b.right;
        if (b?.bottom) st.bottom = b.bottom;
        if (b?.left) st.left = b.left;
        const flags = d.getUint16(12, true);
        const h = hAlignOf(flags & 7);
        if (h) st.hAlign = h;
        const v = vAlignOf((flags >> 3) & 7);
        if (v && v !== 'bottom') st.vAlign = v;
        if (flags & 64) st.wrap = true;
        if (d.getUint8(11)) st.indent = d.getUint8(11);
        const rot = d.getUint8(10);
        if (rot === 255) st.rotation = 255;
        else if (rot > 0 && rot <= 90) st.rotation = rot;
        else if (rot > 90 && rot <= 180) st.rotation = -(rot - 90);
        sink.addXf(st);
      }
    }
  }

  const ctxOf = (row: number, col: number): PtgContext => ({ sheetNames: sink.names, xti, names: nameRecs.map((n) => n.name), wide: true, base: { row, col } });
  let formulas = 0;
  let lostFormulas = 0;
  const drawWarnings: string[] = [];
  for (const info of sheetsInfo) sink.addSheet(info.name);
  for (const n of nameRecs) {
    if (n.hidden || n.builtin || n.name.startsWith('_xlfn.')) continue;
    const text = decodePtg(n.rgce, ctxOf(0, 0));
    if (text) sink.defineName(n.name, text, n.itab >= 0 ? n.itab : undefined);
  }

  for (let si = 0; si < sheetsInfo.length; si++) {
    const info = sheetsInfo[si]!;
    const sb = await bin(info.path);
    if (!sb) continue;
    let row = 0;
    let drawingRid = '';
    const fcells: { row: number; col: number; rgce: Uint8Array }[] = [];
    const shared: { r1: number; r2: number; c1: number; c2: number; rgce: Uint8Array }[] = [];
    for (const r of records(sb)) {
      const d = r.data;
      switch (r.type) {
        case 0: {
          row = d.getUint32(0, true);
          const fl = d.getUint8(11);
          if (fl & 0x20) sink.setRowHeight(si, row, Math.round((d.getUint16(8, true) / 20) * 96 / 72));
          if (fl & 0x10) sink.hideRow(si, row);
          break;
        }
        case 1:
          sink.blank(si, row, d.getUint32(0, true), d.getUint32(4, true) & 0xffffff);
          break;
        case 60: {
          const px = Math.round((d.getUint32(8, true) / 256) * 7 + 5);
          for (let c = d.getUint32(0, true); c <= Math.min(d.getUint32(4, true), 255); c++) {
            if (px > 5) sink.setColWidth(si, c, px);
            if (d.getUint16(16, true) & 1) sink.hideCol(si, c);
          }
          break;
        }
        case 2: // RK
        case 5: // real
        case 6: // text
        case 7: // shared string
        case 4: // boolean
        case 3: // error
        case 8: // formula, text result
        case 9: // formula, number
        case 10: // formula, boolean
        case 11: {
          const col = d.getUint32(0, true);
          const xf = d.getUint32(4, true) & 0xffffff;
          
          if (r.type >= 8) {
            formulas++;
            // formula: flags (2 bytes) and the length of the tokens follow the value
            const at = r.type === 8 ? wide(d, 8)[1] : r.type === 9 ? 16 : 9;
            const cce = d.getUint32(at + 2, true);
            if (at + 6 + cce <= d.byteLength) fcells.push({ row, col, rgce: new Uint8Array(d.buffer, d.byteOffset + at + 6, cce) });
          }
          if (r.type === 2) sink.put(si, row, col, decodeRk(d.getUint32(8, true)), xf);
          else if (r.type === 5 || r.type === 9) sink.put(si, row, col, d.getFloat64(8, true), xf);
          else if (r.type === 6 || r.type === 8) sink.put(si, row, col, wide(d, 8)[0], xf);
          else if (r.type === 7) sink.put(si, row, col, sst[d.getUint32(8, true)] ?? '', xf);
          else if (r.type === 4 || r.type === 10) sink.put(si, row, col, d.getUint8(8) !== 0, xf);
          else sink.put(si, row, col, { error: ERROR_CODES[d.getUint8(8)] ?? '#VALUE!' }, xf);
          break;
        }
        case 427: {
          const cce = d.getUint32(16, true);
          shared.push({ r1: d.getUint32(0, true), r2: d.getUint32(4, true), c1: d.getUint32(8, true), c2: d.getUint32(12, true), rgce: new Uint8Array(d.buffer, d.byteOffset + 20, cce) });
          break;
        }
        case 550: // the drawing of the sheet (charts, pictures, shapes)
          drawingRid = wide(d, 0)[0];
          break;
        case 176: // merged cells
          sink.merge(si, d.getUint32(0, true), d.getUint32(8, true), d.getUint32(4, true), d.getUint32(12, true));
          break;
      }
    }
    if (drawingRid) {
      const read = async (path: string) => {
        const f = zip.file(path);
        return f ? parser.parse(await f.async('string')) : undefined;
      };
      try {
        await loadDrawing(sink.wb, sink.wb.sheets[si]!, { '@_id': drawingRid }, info.path, read, zip, drawWarnings, DEFAULT_THEME);
      } catch (e) {
        drawWarnings.push(`Los objetos de la hoja "${info.name}" no se pudieron importar: ${(e as Error).message}`);
      }
    }
    for (const f of fcells) {
      let rgce = f.rgce;
      if (isExp(rgce)) {
        const sh = shared.find((x) => f.row >= x.r1 && f.row <= x.r2 && f.col >= x.c1 && f.col <= x.c2);
        if (!sh) {
          lostFormulas++;
          continue;
        }
        rgce = sh.rgce;
      }
      const text = decodePtg(rgce, ctxOf(f.row, f.col));
      if (text) sink.formula(si, f.row, f.col, text);
      else lostFormulas++;
    }
  }
  const warnings = ['El formato condicional y las validaciones de un archivo .xlsb no se importan.', ...drawWarnings];
  if (lostFormulas) warnings.push(`${lostFormulas} fórmula(s) de un archivo .xlsb (matrices, nombres de otros libros u otras construcciones) se abren como su último valor.`);
  return { workbook: sink.wb, warnings };
}
