/** Evaluate Formula: the formula is evaluated one piece at a time, leftmost and innermost first. */
import { cellKey } from './addr';
import type { Node } from './ast';
import { printFormula, type PrintOptions } from './formula';
import { numberToText } from './coerce';
import { CalcError } from './values';
import type { Scalar } from './values';
import type { Workbook } from './workbook';

export interface EvalState {
  ast: Node;
  sheetId: number;
  row: number;
  col: number;
  /** The formula as it was, to start over. */
  original: Node;
  steps: number;
}

export interface EvalView {
  text: string;
  /** The piece that «Evaluar» will replace with its value, as offsets into `text`. */
  from: number;
  to: number;
  /** Nothing left to evaluate: `text` is the result. */
  done: boolean;
}

const LITERAL = new Set(['num', 'str', 'bool', 'err']);
/** Functions that need the reference itself, not the values in it. */
const KEEP_REFS = new Set(['ROW', 'COLUMN', 'ROWS', 'COLUMNS', 'OFFSET', 'INDEX', 'SUMIF', 'SUMIFS', 'COUNTIF', 'COUNTIFS', 'AVERAGEIF', 'AVERAGEIFS', 'MAXIFS', 'MINIFS', 'AREAS', 'ISREF', 'CELL', 'SUBTOTAL', 'AGGREGATE', 'INDIRECT', 'FORMULATEXT', 'ISFORMULA', 'SHEET', 'SHEETS']);

/** The node to evaluate next inside `n`, or null when `n` is itself a literal. */
function target(n: Node): Node | null {
  if (LITERAL.has(n.t)) return null;
  if (n.t === 'arr' && n.rows.every((r) => r.every((x) => LITERAL.has(x.t)))) return null;
  if (n.t === 'call') {
    const name = n.name.toUpperCase();
    if (name === 'IF' && n.args.length >= 2) {
      const t0 = target(n.args[0]!);
      return t0 ?? n;
    }
    const keep = KEEP_REFS.has(name);
    for (const a of n.args) {
      if (keep && (a.t === 'ref' || a.t === 'range' || a.t === 'name' || a.t === 'tref')) continue;
      const t = target(a);
      if (t) return t;
    }
    return n;
  }
  const kids = children(n);
  for (const k of kids) {
    const t = target(k);
    if (t) return t;
  }
  return n;
}

function children(n: Node): Node[] {
  switch (n.t) {
    case 'un':
    case 'pct':
    case 'implicit':
      return [n.e];
    case 'bin':
    case 'isect':
    case 'rangeop':
      return [n.l, n.r];
    case 'union':
      return n.parts;
    case 'callv':
      return [n.fn, ...n.args];
    case 'arr':
      return n.rows.flat();
    default:
      return [];
  }
}

const MARK = '\u0001EVAL\u0001';

function replace(root: Node, from: Node, to: Node): Node {
  if (root === from) return to;
  const r = (x: Node) => replace(x, from, to);
  switch (root.t) {
    case 'un':
    case 'pct':
    case 'implicit':
      return { ...root, e: r(root.e) };
    case 'bin':
      return { ...root, l: r(root.l), r: r(root.r) };
    case 'isect':
    case 'rangeop':
      return { ...root, l: r(root.l), r: r(root.r) };
    case 'union':
      return { ...root, parts: root.parts.map(r) };
    case 'callv':
      return { ...root, fn: r(root.fn), args: root.args.map(r) };
    case 'call':
      return { ...root, args: root.args.map(r) };
    case 'arr':
      return { ...root, rows: root.rows.map((row) => row.map(r)) };
    default:
      return root;
  }
}

function literal(v: Scalar | Scalar[][]): Node {
  const one = (x: Scalar): Node => (x instanceof CalcError ? { t: 'err', v: x } : typeof x === 'number' ? { t: 'num', v: x } : typeof x === 'boolean' ? { t: 'bool', v: x } : { t: 'str', v: x === null ? '' : String(x) });
  if (Array.isArray(v)) return { t: 'arr', rows: v.map((r) => r.map(one)) };
  return one(v);
}

export function evalFrom(sheetId: number, row: number, col: number, ast: Node): EvalState {
  return { ast, original: ast, sheetId, row, col, steps: 0 };
}

export function evalView(st: EvalState, o: PrintOptions = {}): EvalView {
  const t = target(st.ast);
  if (!t) {
    const text = printFormula(st.ast, o);
    return { text, from: 0, to: text.length, done: true };
  }
  const marked = printFormula(replace(st.ast, t, { t: 'name', name: MARK }), o);
  const at = marked.indexOf(MARK);
  const inner = printFormula(t, o);
  return { text: marked.slice(0, at) + inner + marked.slice(at + MARK.length), from: at, to: at + inner.length, done: false };
}

/** Evaluates the underlined piece and puts its value in its place. */
export function evalStep(wb: Workbook, st: EvalState): EvalState {
  const t = target(st.ast);
  if (!t) return st;
  let next: Node;
  if (t.t === 'call' && t.name.toUpperCase() === 'IF' && t.args.length >= 2 && LITERAL.has(t.args[0]!.t)) {
    const c = t.args[0]!;
    const truthy = c.t === 'bool' ? c.v : c.t === 'num' ? c.v !== 0 : c.t === 'str' ? c.v.toUpperCase() === 'TRUE' : false;
    const bad = c.t === 'err' || (c.t === 'str' && !['TRUE', 'FALSE'].includes(c.v.toUpperCase()));
    next = bad ? literal(wb.evaluateAst(t, st.sheetId, st.row, st.col)) : truthy ? t.args[1]! : (t.args[2] ?? { t: 'bool', v: false });
  } else {
    next = literal(wb.evaluateAst(t, st.sheetId, st.row, st.col));
  }
  return { ...st, ast: replace(st.ast, t, next), steps: st.steps + 1 };
}

export function evalRestart(st: EvalState): EvalState {
  return { ...st, ast: st.original, steps: 0 };
}

/** Result as Excel shows it in the box: text between quotes, TRUE/FALSE, errors. */
export function evalResultText(v: Scalar): string {
  return typeof v === 'number' ? numberToText(v) : String(v);
}

/** The cell the underlined piece is a reference to, when «Entrar en» can go inside its formula. */
export function evalStepInto(wb: Workbook, st: EvalState): EvalState | null {
  const t = target(st.ast);
  if (!t || t.t !== 'ref' || t.sheetEnd !== undefined) return null;
  const sheet = t.sheet === undefined ? wb.sheets.find((x) => x.id === st.sheetId) : wb.sheetByName(t.sheet);
  const f = sheet?.cells.get(cellKey(t.a.row, t.a.col))?.formula;
  if (!sheet || !f) return null;
  return { ast: f.ast, original: f.ast, sheetId: sheet.id, row: t.a.row, col: t.a.col, steps: 0 };
}
