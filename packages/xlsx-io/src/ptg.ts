import { formatA1 } from '@suitenova/calc-engine';
import { FTAB } from './ftab';

export interface PtgContext {
  /** Names of the sheets, in file order (for references to other sheets). */
  sheetNames: string[];
  /** The XTI table (EXTERNSHEET): first and last sheet of each entry; null for entries that are not in this book. */
  xti: ({ sup: number; first: number; last: number } | null)[];
  /** Names of the add-in (EXTERNNAME) of each supporting book: where the functions newer than the format are named. */
  externNames?: string[][];
  /** Defined names of the book, in file order (ptgName counts from 1). */
  names?: string[];
  /** True for the binary workbook (BIFF12): wider rows and strings. */
  wide: boolean;
  /** Cell the formula is in (for the relative references of shared formulas). */
  base: { row: number; col: number };
}

const ERR: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
const colName = (c: number): string => formatA1(0, c).replace(/\d+$/, '');
const quote = (n: string): string => (/^[A-Za-z_][\w.]*$/.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`);

interface Item {
  text: string;
  /** Precedence of the outermost operator: 1 comparison, 2 &, 3 + -, 4 * /, 5 ^, 9 anything that needs no brackets. */
  prec: number;
}

/** Whether a formula starts with the token that says "see the shared or array formula of the cell". */
export const isExp = (rgce: Uint8Array): boolean => rgce.length > 0 && rgce[0] === 0x01;

/** Translates the tokens of a formula (BIFF8 or BIFF12) to text; null when it holds something that is not understood. */
export function decodePtg(rgce: Uint8Array, ctx: PtgContext): string | null {
  const dv = new DataView(rgce.buffer, rgce.byteOffset, rgce.byteLength);
  const st: Item[] = [];
  let p = 0;
  const atom = (text: string): void => void st.push({ text, prec: 9 });
  const pop = (): Item | null => st.pop() ?? null;
  const sheetPrefix = (ixti: number): string | null => {
    const x = ctx.xti[ixti];
    if (!x || x.first < 0 || x.first >= ctx.sheetNames.length) return null;
    if (x.last !== x.first) return null;
    return quote(ctx.sheetNames[x.first]!) + '!';
  };
  /** One cell or the corners of an area as text, with its $ marks. */
  const cell = (row: number, colField: number, relativeForm: boolean): string => {
    const colRel = (colField & 0x4000) !== 0;
    const rowRel = (colField & 0x8000) !== 0;
    let c = colField & 0x3fff;
    let r = row;
    if (relativeForm) {
      if (rowRel) r = (ctx.base.row + (ctx.wide ? (r | 0) : (r << 16) >> 16) + 0x100000) % (ctx.wide ? 0x100000 : 0x10000);
      if (colRel) {
        const off = ctx.wide ? (c << 18) >> 18 : (c << 24) >> 24;
        c = (ctx.base.col + off + 0x4000) % 0x4000;
      }
    }
    return `${colRel ? '' : '$'}${colName(c)}${rowRel ? '' : '$'}${r + 1}`;
  };
  const rd = {
    ref: (rel: boolean): string => {
      const row = ctx.wide ? dv.getUint32(p, true) : dv.getUint16(p, true);
      const col = dv.getUint16(p + (ctx.wide ? 4 : 2), true);
      p += ctx.wide ? 6 : 4;
      return cell(row, col, rel);
    },
    area: (rel: boolean): string => {
      const w = ctx.wide ? 4 : 2;
      const r1 = ctx.wide ? dv.getUint32(p, true) : dv.getUint16(p, true);
      const r2 = ctx.wide ? dv.getUint32(p + w, true) : dv.getUint16(p + w, true);
      const c1 = dv.getUint16(p + 2 * w, true);
      const c2 = dv.getUint16(p + 2 * w + 2, true);
      p += 2 * w + 4;
      return `${cell(r1, c1, rel)}:${cell(r2, c2, rel)}`;
    },
  };
  const bin = (op: string, prec: number): boolean => {
    const b = pop();
    const a = pop();
    if (!a || !b) return false;
    const l = a.prec < prec ? `(${a.text})` : a.text;
    const r = b.prec <= prec && b.prec < 9 ? `(${b.text})` : b.text;
    st.push({ text: l + op + r, prec });
    return true;
  };
  const BIN: Record<number, [string, number]> = { 3: ['+', 3], 4: ['-', 3], 5: ['*', 4], 6: ['/', 4], 7: ['^', 5], 8: ['&', 2], 9: ['<', 1], 10: ['<=', 1], 11: ['=', 1], 12: ['>=', 1], 13: ['>', 1], 14: ['<>', 1] };
  try {
    while (p < rgce.length) {
      const t = dv.getUint8(p++);
      const b = t >= 0x20 ? (t & 0x1f) | 0x20 : t;
      if (BIN[t]) {
        if (!bin(BIN[t]![0], BIN[t]![1])) return null;
      } else if (t === 0x0f || t === 0x10 || t === 0x11) {
        const y = pop();
        const x = pop();
        if (!x || !y) return null;
        st.push({ text: x.text + (t === 0x0f ? ' ' : t === 0x10 ? ',' : ':') + y.text, prec: 9 });
      } else if (t === 0x12 || t === 0x13) {
        const x = pop();
        if (!x) return null;
        st.push({ text: (t === 0x13 ? '-' : '+') + (x.prec < 6 ? `(${x.text})` : x.text), prec: 6 });
      } else if (t === 0x14) {
        const x = pop();
        if (!x) return null;
        st.push({ text: (x.prec < 6 ? `(${x.text})` : x.text) + '%', prec: 6 });
      } else if (t === 0x15) {
        const x = pop();
        if (!x) return null;
        atom(`(${x.text})`);
      } else if (t === 0x16) atom('');
      else if (t === 0x17) {
        let s = '';
        if (ctx.wide) {
          const n = dv.getUint16(p, true);
          for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(p + 2 + i * 2, true));
          p += 2 + n * 2;
        } else {
          const n = dv.getUint8(p);
          const w = (dv.getUint8(p + 1) & 1) !== 0;
          for (let i = 0; i < n; i++) s += String.fromCharCode(w ? dv.getUint16(p + 2 + i * 2, true) : dv.getUint8(p + 2 + i));
          p += 2 + (w ? n * 2 : n);
        }
        atom(`"${s.replace(/"/g, '""')}"`);
      } else if (t === 0x19) {
        const kind = dv.getUint8(p++);
        if (kind === 0x04) {
          const n = dv.getUint16(p, true);
          p += 2 + (n + 1) * 2;
        } else {
          p += 2;
          if (kind === 0x10) {
            const x = pop();
            if (!x) return null;
            atom(`SUM(${x.text})`);
          }
        }
      } else if (t === 0x1c) atom(ERR[dv.getUint8(p++)] ?? '#VALUE!');
      else if (t === 0x1d) atom(dv.getUint8(p++) ? 'TRUE' : 'FALSE');
      else if (t === 0x1e) {
        atom(String(dv.getUint16(p, true)));
        p += 2;
      } else if (t === 0x1f) {
        atom(String(dv.getFloat64(p, true)));
        p += 8;
      } else if (t >= 0x26 && t <= 0x28) p += 6;
      else if (t === 0x29) p += 2;
      else if (b === 0x24 || b === 0x2c) atom(rd.ref(b === 0x2c));
      else if (b === 0x25 || b === 0x2d) atom(rd.area(b === 0x2d));
      else if (b === 0x2a) {
        p += ctx.wide ? 6 : 4;
        atom('#REF!');
      } else if (b === 0x2b) {
        p += ctx.wide ? 12 : 8;
        atom('#REF!');
      } else if (b === 0x3a || b === 0x3b || b === 0x3c || b === 0x3d) {
        const ixti = dv.getUint16(p, true);
        p += 2;
        const pre = sheetPrefix(ixti);
        if (b === 0x3a) {
          const r = rd.ref(false);
          if (!pre) return null;
          atom(pre + r);
        } else if (b === 0x3b) {
          const r = rd.area(false);
          if (!pre) return null;
          atom(pre + r);
        } else {
          p += b === 0x3c ? (ctx.wide ? 6 : 4) : ctx.wide ? 12 : 8;
          atom('#REF!');
        }
      } else if (b === 0x21 || b === 0x22) {
        let argc: number;
        let idx: number;
        if (b === 0x21) {
          idx = dv.getUint16(p, true);
          p += 2;
          argc = FTAB.get(idx)?.argc ?? -2;
        } else {
          argc = dv.getUint8(p) & 0x7f;
          idx = dv.getUint16(p + 1, true) & 0x7fff;
          p += 3;
        }
        if (idx === 255) {
          if (st.length < argc || argc < 1) return null;
          const all = st.splice(st.length - argc, argc).map((a) => a.text);
          if (!all[0]!.startsWith('\u0000')) return null;
          atom(`${all[0]!.slice(1)}(${all.slice(1).join(',')})`);
          continue;
        }
        const f = FTAB.get(idx);
        if (!f || argc < 0 || st.length < argc) return null;
        const args = st.splice(st.length - argc, argc).map((a) => a.text);
        atom(`${f.name}(${args.join(',')})`);
      } else if (b === 0x23) {
        const n = dv.getUint32(p, true);
        p += 4;
        const name = ctx.names?.[n - 1];
        if (!name) return null;
        atom(name.startsWith('_xlfn.') ? '\u0000' + name.slice(6) : name);
      } else if (b === 0x39) {
        // name of a function that has no number in this format (IFERROR, SUMIFS…): it is the first argument of the call
        const ixti = dv.getUint16(p, true);
        const n = dv.getUint32(p + 2, true);
        p += 6;
        const name = ctx.externNames?.[ctx.xti[ixti]?.sup ?? -1]?.[n - 1];
        if (!name) return null;
        atom('\u0000' + name);
      } else return null; // names, arrays, external references, shared formula tokens: not translated
    }
  } catch {
    return null;
  }
  return st.length === 1 ? '=' + st[0]!.text : null;
}
