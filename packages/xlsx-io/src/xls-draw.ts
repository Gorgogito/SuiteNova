// Pictures and charts of an Excel 97–2003 workbook: the Escher drawing records and the chart substreams.
import { colOffsetPx, rowOffsetPx, type ChartDef, type ChartType, type Sheet } from '@suitenova/calc-engine';

export interface XlsAnchor {
  c1: number;
  dx1: number;
  r1: number;
  dy1: number;
  c2: number;
  dx2: number;
  r2: number;
  dy2: number;
}

type Visit = (type: number, inst: number, from: number, to: number) => void;

/** Walks the Escher records of `buf`: containers are entered, the others are given to `visit` with the range of their data. */
function walk(buf: Uint8Array, from: number, to: number, visit: Visit): void {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let p = from;
  while (p + 8 <= to) {
    const verInst = dv.getUint16(p, true);
    const type = dv.getUint16(p + 2, true);
    const len = dv.getUint32(p + 4, true);
    const end = Math.min(p + 8 + len, to);
    visit(type, verInst >> 4, p + 8, end);
    if ((verInst & 15) === 15) walk(buf, p + 8, end, visit);
    p = end;
  }
}

/** The pictures of the drawing group, in the order Escher numbers them (the first is 1). */
export function parseBlips(buf: Uint8Array): ({ mime: string; data: Uint8Array } | null)[] {
  const out: ({ mime: string; data: Uint8Array } | null)[] = [];
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  walk(buf, 0, buf.length, (type, _inst, from, to) => {
    if (type !== 0xf007) return;
    // FBSE: 36 bytes, the name, then the picture
    const nameLen = buf[from + 33] ?? 0;
    const q = from + 36 + nameLen;
    if (q + 8 > to) {
      out.push(null);
      return;
    }
    const bt = dv.getUint16(q + 2, true);
    const inst = dv.getUint16(q, true) >> 4;
    let data = q + 8 + 16;
    let mime: string | null = null;
    if (bt === 0xf01d) {
      mime = 'image/jpeg';
      if (inst === 0x46b || inst === 0x6e3) data += 16;
      data += 1;
    } else if (bt === 0xf01e) {
      mime = 'image/png';
      if (inst === 0x6e1) data += 16;
      data += 1;
    }
    out.push(mime && data < to ? { mime, data: buf.slice(data, to) } : null);
  });
  return out;
}

export interface XlsShape {
  pib?: number;
  anchor?: XlsAnchor;
}

/** The shapes of a drawing record: which picture each uses and where it sits. */
export function parseShapes(buf: Uint8Array): XlsShape[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: XlsShape[] = [];
  let cur: XlsShape | null = null;
  walk(buf, 0, buf.length, (type, inst, from, to) => {
    if (type === 0xf004) {
      cur = {};
      out.push(cur);
    } else if (type === 0xf00b && cur) {
      for (let k = 0; k < inst && from + k * 6 + 6 <= to; k++) {
        const id = dv.getUint16(from + k * 6, true);
        if ((id & 0x3fff) === 0x104) cur.pib = dv.getUint32(from + k * 6 + 2, true);
      }
    } else if (type === 0xf010 && cur && to - from >= 18) {
      const g = (o: number) => dv.getUint16(from + o, true);
      cur.anchor = { c1: g(2), dx1: g(4), r1: g(6), dy1: g(8), c2: g(10), dx2: g(12), r2: g(14), dy2: g(16) };
    }
  });
  return out;
}

const colWidth = (sheet: Sheet, c: number) => colOffsetPx(sheet, c + 1) - colOffsetPx(sheet, c);
const rowHeight = (sheet: Sheet, r: number) => rowOffsetPx(sheet, r + 1) - rowOffsetPx(sheet, r);

/** Pixels of the box an anchor describes. */
export function anchorRect(sheet: Sheet, a: XlsAnchor): { x: number; y: number; width: number; height: number } | null {
  const x1 = colOffsetPx(sheet, a.c1) + (a.dx1 / 1024) * colWidth(sheet, a.c1);
  const y1 = rowOffsetPx(sheet, a.r1) + (a.dy1 / 256) * rowHeight(sheet, a.r1);
  const x2 = colOffsetPx(sheet, a.c2) + (a.dx2 / 1024) * colWidth(sheet, a.c2);
  const y2 = rowOffsetPx(sheet, a.r2) + (a.dy2 / 256) * rowHeight(sheet, a.r2);
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: Math.round(x1), y: Math.round(y1), width: Math.round(x2 - x1), height: Math.round(y2 - y1) };
}

export interface ChartRec {
  type: number;
  data: DataView;
}

/** The kind and the series of a chart out of the records of its substream. `decode` turns the tokens of a reference into text. */
export function parseXlsChart(recs: ChartRec[], decode: (rgce: Uint8Array) => string | null): Omit<ChartDef, 'id' | 'x' | 'y' | 'width' | 'height'> | null {
  let type: ChartType | null = null;
  let stacked = false;
  let percent = false;
  let legend = false;
  let title: string | undefined;
  const series: { values?: string; categories?: string; nameRef?: string; name?: string }[] = [];
  let depth = 0;
  let seriesDepth = -1;
  let inText = 0;
  let textValue: string | undefined;
  const setType = (t: ChartType) => {
    if (!type) type = t;
  };
  for (const r of recs) {
    const d = r.data;
    switch (r.type) {
      case 0x1033:
        depth++;
        break;
      case 0x1034:
        depth--;
        if (seriesDepth >= 0 && depth < seriesDepth) seriesDepth = -1;
        if (inText && depth < inText) {
          inText = 0;
          textValue = undefined;
        }
        break;
      case 0x1003:
        series.push({});
        seriesDepth = depth + 1;
        break;
      case 0x1025:
        inText = depth + 1;
        textValue = undefined;
        break;
      case 0x100d: {
        // SERIESTEXT: an id, then a short string
        const cch = d.getUint8(2);
        const wide = (d.getUint8(3) & 1) !== 0;
        let s = '';
        for (let i = 0; i < cch; i++) s += String.fromCharCode(wide ? d.getUint16(4 + i * 2, true) : d.getUint8(4 + i));
        textValue = s;
        break;
      }
      case 0x1027:
        if (d.getUint16(0, true) === 1 && textValue) title = textValue;
        break;
      case 0x1051: {
        if (seriesDepth < 0 || !series.length) break;
        const id = d.getUint8(0);
        const rt = d.getUint8(1);
        const cce = d.getUint16(6, true);
        if (rt !== 2 || !cce) break;
        const ref = decode(new Uint8Array(d.buffer, d.byteOffset + 8, cce))?.replace(/^=/, '');
        const s = series[series.length - 1]!;
        if (ref) {
          if (id === 0) s.nameRef = ref;
          else if (id === 1) s.values = ref;
          else if (id === 2) s.categories = ref;
        }
        break;
      }
      case 0x1015:
        legend = true;
        break;
      case 0x1017: {
        const g = d.getUint16(4, true);
        setType((g & 1) !== 0 ? 'bar' : 'column');
        stacked = (g & 2) !== 0 || (g & 4) !== 0;
        percent = (g & 4) !== 0;
        break;
      }
      case 0x1018: {
        const g = d.getUint16(0, true);
        setType('line');
        stacked = (g & 1) !== 0 || (g & 2) !== 0;
        percent = (g & 2) !== 0;
        break;
      }
      case 0x1019:
        setType(d.getUint16(2, true) > 0 ? 'doughnut' : 'pie');
        break;
      case 0x101a: {
        const g = d.getUint16(0, true);
        setType('area');
        stacked = (g & 1) !== 0 || (g & 2) !== 0;
        percent = (g & 2) !== 0;
        break;
      }
      case 0x101b:
        setType('scatter');
        break;
      case 0x103e:
        setType('radar');
        break;
    }
  }
  const ok = series.filter((s) => s.values);
  if (!type || !ok.length) return null;
  return {
    type,
    legend,
    ...(title ? { title } : {}),
    ...(stacked && ['column', 'bar', 'line', 'area'].includes(type) ? { stacked: true, ...(percent ? { percent: true } : {}) } : {}),
    series: ok.map((s) => ({ values: s.values!, ...(s.categories ? { categories: s.categories } : {}), ...(s.nameRef ? { nameRef: s.nameRef } : {}) })),
  } as never;
}
