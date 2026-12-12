import { parseFormula, type Node } from '@suitenova/calc-engine';
import { FTAB } from './ftab';

export interface EncodeContext {
  /** BIFF12 (xlsb): wider rows and strings. */
  wide: boolean;
  /** Order of a sheet by its name; -1 when there is none. */
  sheetIndex: (name: string) => number;
  /** The number of the XTI entry for a sheet (it is created on first use). */
  xti: (sheet: number) => number;
}

const FUNCS = new Map<string, { idx: number; argc: number }>();
for (const [idx, f] of FTAB) FUNCS.set(f.name, { idx, argc: f.argc });

const ERR: Record<string, number> = { '#NULL!': 0, '#DIV/0!': 7, '#VALUE!': 15, '#REF!': 23, '#NAME?': 29, '#NUM!': 36, '#N/A': 42 };
const BIN: Record<string, [number, number]> = { '+': [0x03, 3], '-': [0x04, 3], '*': [0x05, 4], '/': [0x06, 4], '^': [0x07, 5], '&': [0x08, 2], '<': [0x09, 1], '<=': [0x0a, 1], '=': [0x0b, 1], '>=': [0x0c, 1], '>': [0x0d, 1], '<>': [0x0e, 1] };

class Fail extends Error {}

/** The tokens (ptg) of a formula for the binary formats; null when it has something they cannot hold here (names, arrays, tables, functions Excel 97 does not know). */
export function encodeFormula(text: string, ctx: EncodeContext, maxIdx = 1000): Uint8Array | null {
  let ast: Node;
  try {
    ast = parseFormula(text.replace(/^=/, ''));
  } catch {
    return null;
  }
  const out: number[] = [];
  const u8 = (v: number) => out.push(v & 255);
  const u16 = (v: number) => (u8(v), u8(v >> 8));
  const u32 = (v: number) => (u16(v), u16(v >>> 16));
  const f64 = (v: number) => {
    const b = new DataView(new ArrayBuffer(8));
    b.setFloat64(0, v, true);
    for (let i = 0; i < 8; i++) u8(b.getUint8(i));
  };
  const maxRow = ctx.wide ? 0xfffff : 0xffff;
  const maxCol = ctx.wide ? 0x3fff : 0xff;
  const cellField = (a: { row: number; col: number; absRow: boolean; absCol: boolean }) => {
    if (a.row > maxRow || a.col > maxCol) throw new Fail();
    if (ctx.wide) u32(a.row);
    else u16(a.row);
    u16(a.col | (a.absCol ? 0 : 0x4000) | (a.absRow ? 0 : 0x8000));
  };
  const areaFields = (a: Node & { t: 'range' }) => {
    let { a: p, b: q } = a;
    if (a.whole === 'col') {
      p = { ...p, row: 0, absRow: true };
      q = { ...q, row: maxRow, absRow: true };
    } else if (a.whole === 'row') {
      p = { ...p, col: 0, absCol: true };
      q = { ...q, col: maxCol, absCol: true };
    }
    if (p.row > maxRow || q.row > maxRow || p.col > maxCol || q.col > maxCol) throw new Fail();
    const rowRel = (c: typeof p) => (c.absRow ? 0 : 0x8000);
    const colRel = (c: typeof p) => (c.absCol ? 0 : 0x4000);
    if (ctx.wide) {
      u32(p.row);
      u32(q.row);
    } else {
      u16(p.row);
      u16(q.row);
    }
    u16(p.col | colRel(p) | rowRel(p));
    u16(q.col | colRel(q) | rowRel(q));
  };
  const sheetOf = (n: { sheet?: string; sheetEnd?: string }): number | undefined => {
    if (n.sheet === undefined) return undefined;
    if (n.sheetEnd !== undefined) throw new Fail();
    const i = ctx.sheetIndex(n.sheet);
    if (i < 0) throw new Fail();
    return ctx.xti(i);
  };
  const prec = (n: Node): number => (n.t === 'bin' ? BIN[n.op]![1] : n.t === 'un' || n.t === 'pct' ? 6 : 9);
  const walk = (n: Node, parent = 0, right = false, asArg = false): void => {
    const needParens = prec(n) < parent || (right && prec(n) === parent && n.t === 'bin');
    switch (n.t) {
      case 'num':
        if (Number.isInteger(n.v) && n.v >= 0 && n.v <= 65535) (u8(0x1e), u16(n.v));
        else (u8(0x1f), f64(n.v));
        break;
      case 'str':
        u8(0x17);
        if (ctx.wide) {
          if (n.v.length > 255) throw new Fail();
          u16(n.v.length);
          for (const ch of n.v) u16(ch.charCodeAt(0));
        } else {
          if (n.v.length > 255) throw new Fail();
          const wide = /[^\u0000-ÿ]/.test(n.v);
          u8(n.v.length);
          u8(wide ? 1 : 0);
          for (let i = 0; i < n.v.length; i++) (wide ? u16(n.v.charCodeAt(i)) : u8(n.v.charCodeAt(i)));
        }
        break;
      case 'bool':
        u8(0x1d);
        u8(n.v ? 1 : 0);
        break;
      case 'err':
        u8(0x1c);
        u8(ERR[n.v.code] ?? 15);
        break;
      case 'ref': {
        const x = sheetOf(n);
        if (x === undefined) u8(asArg ? 0x24 : 0x44);
        else (u8(asArg ? 0x3a : 0x5a), u16(x));
        cellField(n.a);
        break;
      }
      case 'range': {
        const x = sheetOf(n);
        if (x === undefined) u8(asArg ? 0x25 : 0x45);
        else (u8(asArg ? 0x3b : 0x5b), u16(x));
        areaFields(n);
        break;
      }
      case 'un':
        walk(n.e, 6);
        u8(n.op === '-' ? 0x13 : 0x12);
        break;
      case 'pct':
        walk(n.e, 6);
        u8(0x14);
        break;
      case 'bin': {
        const [code, p] = BIN[n.op]!;
        walk(n.l, p);
        walk(n.r, p, true);
        u8(code);
        break;
      }
      case 'implicit':
        walk(n.e);
        break;
      case 'union':
        n.parts.forEach((x, i) => {
          walk(x);
          if (i > 0) u8(0x10);
        });
        break;
      case 'isect':
        walk(n.l);
        walk(n.r);
        u8(0x0f);
        break;
      case 'rangeop':
        walk(n.l);
        walk(n.r);
        u8(0x11);
        break;
      case 'missing':
        u8(0x16);
        break;
      case 'call': {
        const f = FUNCS.get(n.name.toUpperCase());
        if (!f || f.idx > maxIdx) throw new Fail();
        n.args.forEach((x) => walk(x, 0, false, true));
        if (f.argc >= 0 && f.argc === n.args.length) (u8(0x41), u16(f.idx));
        else if (f.argc < 0 || f.argc !== n.args.length) {
          if (n.args.length > 254) throw new Fail();
          u8(0x42);
          u8(n.args.length);
          u16(f.idx);
        }
        break;
      }
      default:
        throw new Fail();
    }
    if (needParens) u8(0x15);
  };
  try {
    walk(ast);
  } catch (e) {
    if (e instanceof Fail) return null;
    throw e;
  }
  return Uint8Array.from(out);
}
