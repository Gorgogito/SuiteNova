/** What-if tools that work on plain numbers and text: Goal Seek, Consolidate, the linear forecast and Flash Fill. */
import type { Scalar } from '@suitenova/calc-engine';

// ------------------------------------------------------------------------------------------------ Goal Seek
export interface GoalResult {
  found: boolean;
  x: number;
  fx: number;
  iterations: number;
}

/**
 * Newton's method with a numerical slope, stopping when the value is within 0.001 of the goal (Excel's default Maximum Change).
 * `f` returns null when the formula does not give a number.
 */
export function goalSeek(f: (x: number) => number | null, goal: number, x0: number, tolerance = 0.001, maxIter = 100): GoalResult {
  let x = x0;
  let fx = f(x);
  for (let i = 0; i <= maxIter; i++) {
    if (fx === null || !Number.isFinite(fx)) return { found: false, x, fx: fx ?? NaN, iterations: i };
    if (Math.abs(fx - goal) < tolerance) return { found: true, x, fx, iterations: i };
    const h = Math.max(Math.abs(x) * 1e-6, 1e-6);
    const f2 = f(x + h);
    if (f2 === null || !Number.isFinite(f2)) return { found: false, x, fx, iterations: i };
    const slope = (f2 - fx) / h;
    if (slope === 0) {
      // flat here: step aside and try again
      x += 1;
      fx = f(x);
      continue;
    }
    let step = (goal - fx) / slope;
    // damp wild steps so a poor start does not jump to infinity
    const cap = Math.max(1e6, Math.abs(x) * 100);
    if (Math.abs(step) > cap) step = Math.sign(step) * cap;
    let nx = x + step;
    let nf = f(nx);
    // if the step made things worse, halve it a few times
    for (let k = 0; k < 20 && nf !== null && Number.isFinite(nf) && Math.abs(nf - goal) > Math.abs(fx - goal) * 1.5 && Math.abs(nf - goal) >= tolerance; k++) {
      step /= 2;
      nx = x + step;
      nf = f(nx);
    }
    x = nx;
    fx = nf;
  }
  return { found: false, x, fx: fx ?? NaN, iterations: maxIter };
}

// ------------------------------------------------------------------------------------------------ Consolidate
export type ConsolidateFn = 'SUM' | 'COUNT' | 'COUNTA' | 'AVERAGE' | 'MAX' | 'MIN' | 'PRODUCT' | 'STDEV' | 'STDEVP' | 'VAR' | 'VARP';
export const CONSOLIDATE_FUNCTIONS: { fn: ConsolidateFn; label: string }[] = [
  { fn: 'SUM', label: 'Suma' },
  { fn: 'COUNTA', label: 'Cuenta' },
  { fn: 'AVERAGE', label: 'Promedio' },
  { fn: 'MAX', label: 'Máx' },
  { fn: 'MIN', label: 'Mín' },
  { fn: 'PRODUCT', label: 'Producto' },
  { fn: 'COUNT', label: 'Contar números' },
  { fn: 'STDEV', label: 'Desvest' },
  { fn: 'STDEVP', label: 'Desvestp' },
  { fn: 'VAR', label: 'Var' },
  { fn: 'VARP', label: 'Varp' },
];

function reduce(fn: ConsolidateFn, values: Scalar[]): Scalar {
  const nums = values.filter((v): v is number => typeof v === 'number');
  const n = nums.length;
  const sum = nums.reduce((a, b) => a + b, 0);
  const varOf = (sample: boolean): number | null => {
    if (n < (sample ? 2 : 1)) return null;
    const m = sum / n;
    return nums.reduce((a, b) => a + (b - m) ** 2, 0) / (sample ? n - 1 : n);
  };
  switch (fn) {
    case 'SUM': return sum;
    case 'COUNT': return n;
    case 'COUNTA': return values.filter((v) => v !== null && v !== '').length;
    case 'AVERAGE': return n ? sum / n : null;
    case 'MAX': return n ? Math.max(...nums) : null;
    case 'MIN': return n ? Math.min(...nums) : null;
    case 'PRODUCT': return n ? nums.reduce((a, b) => a * b, 1) : null;
    case 'STDEV': { const v = varOf(true); return v === null ? null : Math.sqrt(v); }
    case 'STDEVP': { const v = varOf(false); return v === null ? null : Math.sqrt(v); }
    case 'VAR': return varOf(true);
    case 'VARP': return varOf(false);
  }
}

/** By position: every source has the same shape and the cells in the same place are combined. */
export function consolidateByPosition(sources: Scalar[][][], fn: ConsolidateFn): Scalar[][] {
  const h = Math.max(...sources.map((s) => s.length));
  const w = Math.max(...sources.map((s) => Math.max(0, ...s.map((r) => r.length))));
  return Array.from({ length: h }, (_x, i) => Array.from({ length: w }, (_y, j) => reduce(fn, sources.map((s) => s[i]?.[j] ?? null).filter((v) => v !== null))));
}

/** By category: the top row and/or the left column carry the labels; equal labels (case blind) are combined, in order of appearance. */
export function consolidateByLabels(sources: Scalar[][][], fn: ConsolidateFn, topRow: boolean, leftColumn: boolean): Scalar[][] {
  const key = (v: Scalar) => String(v ?? '').trim().toLowerCase();
  const colLabels: Scalar[] = [];
  const rowLabels: Scalar[] = [];
  type Cell = Scalar[];
  const acc = new Map<string, Cell>();
  const colIdx = new Map<string, number>();
  const rowIdx = new Map<string, number>();
  for (const s of sources) {
    const heads = topRow ? (s[0] ?? []).slice(leftColumn ? 1 : 0) : (s[0] ?? []).slice(leftColumn ? 1 : 0).map((_v, j) => j);
    const body = s.slice(topRow ? 1 : 0);
    body.forEach((line, i) => {
      const rl: Scalar = leftColumn ? (line[0] ?? null) : i;
      const rk = leftColumn ? key(rl) : `#${i}`;
      if (!rowIdx.has(rk)) { rowIdx.set(rk, rowLabels.length); rowLabels.push(rl); }
      line.slice(leftColumn ? 1 : 0).forEach((v, j) => {
        const cl = heads[j] ?? j;
        const ck = topRow ? key(cl) : `#${j}`;
        if (!colIdx.has(ck)) { colIdx.set(ck, colLabels.length); colLabels.push(cl); }
        if (v === null) return;
        const k = `${rk}\u0001${ck}`;
        const list = acc.get(k) ?? [];
        list.push(v);
        acc.set(k, list);
      });
    });
  }
  const out: Scalar[][] = [];
  if (topRow) out.push([...(leftColumn ? [null] : []), ...colLabels]);
  rowLabels.forEach((rl, i) => {
    const rk = [...rowIdx.entries()].find(([, idx]) => idx === i)![0];
    out.push([...(leftColumn ? [rl] : []), ...colLabels.map((_c, j) => {
      const ck = [...colIdx.entries()].find(([, idx]) => idx === j)![0];
      const list = acc.get(`${rk}\u0001${ck}`);
      return list ? reduce(fn, list) : null;
    })]);
  });
  return out;
}

// ------------------------------------------------------------------------------------------------ Forecast (linear)
export interface LinearFit {
  slope: number;
  intercept: number;
  /** Standard error of the estimate. */
  se: number;
  n: number;
  meanX: number;
  sxx: number;
}

export function linearFit(xs: number[], ys: number[]): LinearFit | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i]! - (intercept + slope * xs[i]!)) ** 2;
  return { slope, intercept, se: n > 2 ? Math.sqrt(sse / (n - 2)) : 0, n, meanX: mx, sxx };
}

// ------------------------------------------------------------------------------------------------ Flash Fill
type Transform = 'as' | 'upper' | 'lower' | 'proper' | 'initial';
type Part =
  | { kind: 'lit'; text: string }
  | { kind: 'token'; col: number; index: number; fromEnd: boolean; tf: Transform }
  | { kind: 'tail'; col: number; index: number; fromEnd: boolean }
  | { kind: 'slice'; col: number; from: number; to: number; fromEnd: boolean };

const TOKEN = /[\p{L}\p{N}]+/gu;
const tokens = (s: string): string[] => s.match(TOKEN) ?? [];
/** Where each word starts: the tail from word k is the text after the k-th separator (Excel's reading of "the rest"). */
const starts = (s: string): number[] => [...s.matchAll(TOKEN)].map((m) => m.index!);
const proper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const applyTf = (s: string, tf: Transform): string => (tf === 'upper' ? s.toUpperCase() : tf === 'lower' ? s.toLowerCase() : tf === 'proper' ? proper(s) : tf === 'initial' ? s.charAt(0) : s);

function render(parts: Part[], row: string[]): string | null {
  let out = '';
  for (const p of parts) {
    if (p.kind === 'lit') out += p.text;
    else if (p.kind === 'token') {
      const toks = tokens(row[p.col] ?? '');
      const tok = toks[p.fromEnd ? toks.length - 1 - p.index : p.index];
      if (tok === undefined) return null;
      out += applyTf(tok, p.tf);
    } else if (p.kind === 'tail') {
      const s = row[p.col] ?? '';
      const st = starts(s);
      const at = st[p.fromEnd ? st.length - 1 - p.index : p.index];
      if (at === undefined) return null;
      out += s.slice(at);
    } else {
      const s = row[p.col] ?? '';
      const a = p.fromEnd ? s.length - p.from : p.from;
      const b = p.fromEnd ? s.length - p.to : p.to;
      if (a < 0 || b > s.length || a >= b) return null;
      out += s.slice(a, b);
    }
  }
  return out;
}

/** Every way a piece of the example output at `pos` can be taken from the source row, longest first. */
function candidates(row: string[], target: string, pos: number): { part: Part; len: number }[] {
  const out: { part: Part; len: number }[] = [];
  const rest = target.slice(pos);
  row.forEach((cell, col) => {
    const toks = tokens(cell);
    const st = starts(cell);
    st.forEach((at, index) => {
      const tail = cell.slice(at);
      if (index > 0 && tail.length > 1 && rest.startsWith(tail)) out.push({ part: { kind: 'tail', col, index, fromEnd: false }, len: tail.length });
    });
    toks.forEach((tok, index) => {
      for (const tf of ['as', 'upper', 'lower', 'proper', 'initial'] as Transform[]) {
        const text = applyTf(tok, tf);
        if (text && rest.startsWith(text) && (tf !== 'initial' || tok.length > 1)) {
          // an "as" match that is only a case variant is reported by the transform that gives it exactly
          if (tf === 'as' || text !== tok) out.push({ part: { kind: 'token', col, index, fromEnd: false, tf }, len: text.length });
        }
      }
    });
    // fixed positions of the raw text (numbers such as phone numbers)
    for (let a = 0; a < cell.length; a++) {
      for (let b = cell.length; b > a + 1; b--) {
        const sub = cell.slice(a, b);
        if (rest.startsWith(sub) && /^\p{N}+$/u.test(sub)) {
          out.push({ part: { kind: 'slice', col, from: a, to: b, fromEnd: false }, len: sub.length });
          break;
        }
      }
    }
  });
  return out.sort((x, y) => y.len - x.len);
}

/** A program from one example, or null when nothing in the row explains the output. */
function learnOne(row: string[], target: string): Part[] | null {
  const parts: Part[] = [];
  let pos = 0;
  let lit = '';
  const flush = () => { if (lit) { parts.push({ kind: 'lit', text: lit }); lit = ''; } };
  while (pos < target.length) {
    const c = candidates(row, target, pos)[0];
    if (c && c.len >= 1) {
      flush();
      parts.push(c.part);
      pos += c.len;
    } else {
      lit += target[pos]!;
      pos++;
    }
  }
  flush();
  // a program made only of literals explains nothing
  return parts.some((p) => p.kind !== 'lit') ? parts : null;
}

/** Variants of a program that count the token from the end instead (so "last word" works as well as "second word"). */
function variants(parts: Part[], row: string[]): Part[][] {
  const flip = parts.map((p) => {
    if (p.kind === 'token') {
      const n = tokens(row[p.col] ?? '').length;
      return { ...p, fromEnd: true, index: n - 1 - p.index } as Part;
    }
    if (p.kind === 'tail') return { ...p, fromEnd: true, index: starts(row[p.col] ?? '').length - 1 - p.index } as Part;
    if (p.kind === 'slice') return { ...p, fromEnd: true, from: (row[p.col] ?? '').length - p.from, to: (row[p.col] ?? '').length - p.to } as Part;
    return p;
  });
  return [parts, flip];
}

/**
 * Flash Fill: `examples` pairs source rows with the output typed by the user; returns the output for each of `rows`
 * (null where no pattern applies). Programs are checked against every example before they are used.
 */
export function flashFill(examples: { row: string[]; out: string }[], rows: string[][]): (string | null)[] {
  let best: Part[] | null = null;
  const first = examples[0];
  if (first) {
    const learnt = learnOne(first.row, first.out);
    if (learnt) {
      for (const prog of variants(learnt, first.row)) {
        if (examples.every((e) => render(prog, e.row) === e.out)) {
          best = prog;
          break;
        }
      }
      // from the start fails on the other examples, from the end too: try the second example's reading
      if (!best && examples[1]) {
        const alt = learnOne(examples[1].row, examples[1].out);
        if (alt) for (const prog of variants(alt, examples[1].row)) if (examples.every((e) => render(prog, e.row) === e.out)) { best = prog; break; }
      }
    }
  }
  return rows.map((r) => (best ? render(best, r) : null));
}
