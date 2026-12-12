import { CalcError, E } from './values';

/**
 * Calculated fields of a pivot table (PivotTable Analyze > Fields, Items & Sets): a formula over other fields, such as
 * `=Ventas*0.2` or `=IF(Costo>0, Ventas/Costo, 0)`. As in Excel it is worked out on the *sums* of the fields of each cell
 * of the pivot, not record by record. Field names with spaces are written between single quotes.
 */
export interface CompiledCalc {
  /** The fields the formula uses. */
  refs: string[];
  run(get: (field: string) => number): number | CalcError;
}

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string; quoted: boolean } | { t: 'op'; v: string };

function tokenize(text: string): Tok[] | string {
  const out: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(i));
      if (!m) return `Número no válido en «${text.slice(i, i + 6)}».`;
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if (ch === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) return 'Falta cerrar una comilla simple.';
      out.push({ t: 'id', v: text.slice(i + 1, end), quoted: true });
      i = end + 1;
    } else if (/[\p{L}_]/u.test(ch)) {
      const m = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(text.slice(i))!;
      out.push({ t: 'id', v: m[0], quoted: false });
      i += m[0].length;
    } else if ('<>=!'.includes(ch)) {
      const two = text.slice(i, i + 2);
      const op = ['<=', '>=', '<>'].includes(two) ? two : ch;
      out.push({ t: 'op', v: op });
      i += op.length;
    } else if ('+-*/^(),'.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i++;
    } else return `Carácter no válido: «${ch}».`;
  }
  return out;
}

type Ast = { k: 'num'; v: number } | { k: 'ref'; name: string } | { k: 'un'; a: Ast } | { k: 'bin'; op: string; a: Ast; b: Ast } | { k: 'fn'; name: string; args: Ast[] };

const FUNCTIONS: Record<string, [number, number]> = { ABS: [1, 1], SQRT: [1, 1], ROUND: [2, 2], MAX: [1, 8], MIN: [1, 8], IF: [3, 3], SUM: [1, 8], AVERAGE: [1, 8] };

/** Compile the formula; a string is the reason it cannot be used. `fields` are the names the formula may use. */
export function compileCalc(formula: string, fields: string[]): CompiledCalc | string {
  const text = formula.trim().replace(/^=/, '');
  if (!text) return 'Escribe una fórmula.';
  const toks = tokenize(text);
  if (typeof toks === 'string') return toks;
  const known = new Map(fields.map((f) => [f.toLowerCase(), f]));
  let p = 0;
  let error = '';
  const fail = (m: string): Ast => {
    if (!error) error = m;
    return { k: 'num', v: 0 };
  };
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && (peek() as { v: string }).v === v;
  const refs = new Set<string>();

  const cmp = (): Ast => {
    let a = sum();
    while (peek()?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes((peek() as { v: string }).v)) {
      const op = (toks[p++] as { v: string }).v;
      a = { k: 'bin', op, a, b: sum() };
    }
    return a;
  };
  const sum = (): Ast => {
    let a = prod();
    while (isOp('+') || isOp('-')) {
      const op = (toks[p++] as { v: string }).v;
      a = { k: 'bin', op, a, b: prod() };
    }
    return a;
  };
  const prod = (): Ast => {
    let a = pow();
    while (isOp('*') || isOp('/')) {
      const op = (toks[p++] as { v: string }).v;
      a = { k: 'bin', op, a, b: pow() };
    }
    return a;
  };
  const pow = (): Ast => {
    const a = unary();
    if (isOp('^')) {
      p++;
      return { k: 'bin', op: '^', a, b: pow() };
    }
    return a;
  };
  const unary = (): Ast => {
    if (isOp('-')) {
      p++;
      return { k: 'un', a: unary() };
    }
    if (isOp('+')) {
      p++;
      return unary();
    }
    return atom();
  };
  const atom = (): Ast => {
    const tk = toks[p++];
    if (!tk) return fail('La fórmula termina antes de tiempo.');
    if (tk.t === 'num') return { k: 'num', v: tk.v };
    if (tk.t === 'op') {
      if (tk.v === '(') {
        const a = cmp();
        if (isOp(')')) p++;
        else fail('Falta un paréntesis de cierre.');
        return a;
      }
      return fail(`No se esperaba «${tk.v}».`);
    }
    if (!tk.quoted && isOp('(')) {
      const name = tk.v.toUpperCase();
      const spec = FUNCTIONS[name];
      if (!spec) return fail(`Función desconocida: ${tk.v}.`);
      p++;
      const args: Ast[] = [];
      if (!isOp(')')) {
        args.push(cmp());
        while (isOp(',')) {
          p++;
          args.push(cmp());
        }
      }
      if (isOp(')')) p++;
      else fail('Falta un paréntesis de cierre.');
      if (args.length < spec[0] || args.length > spec[1]) fail(`${name} no admite ${args.length} argumentos.`);
      return { k: 'fn', name, args };
    }
    const field = known.get(tk.v.toLowerCase());
    if (!field) return fail(`No existe el campo «${tk.v}».`);
    refs.add(field);
    return { k: 'ref', name: field };
  };

  const ast = cmp();
  if (!error && p < toks.length) fail('Sobra texto al final de la fórmula.');
  if (error) return error;
  if (!refs.size) return 'La fórmula debe usar al menos un campo.';

  const evalAst = (n: Ast, get: (f: string) => number): number | CalcError => {
    switch (n.k) {
      case 'num':
        return n.v;
      case 'ref':
        return get(n.name);
      case 'un': {
        const v = evalAst(n.a, get);
        return v instanceof CalcError ? v : -v;
      }
      case 'bin': {
        const a = evalAst(n.a, get);
        if (a instanceof CalcError) return a;
        const b = evalAst(n.b, get);
        if (b instanceof CalcError) return b;
        switch (n.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b === 0 ? E.DIV0 : a / b;
          case '^': {
            const r = Math.pow(a, b);
            return Number.isFinite(r) ? r : E.NUM;
          }
          case '=': return a === b ? 1 : 0;
          case '<>': return a !== b ? 1 : 0;
          case '<': return a < b ? 1 : 0;
          case '>': return a > b ? 1 : 0;
          case '<=': return a <= b ? 1 : 0;
          default: return a >= b ? 1 : 0;
        }
      }
      case 'fn': {
        if (n.name === 'IF') {
          const c = evalAst(n.args[0]!, get);
          if (c instanceof CalcError) return c;
          return evalAst(n.args[c !== 0 ? 1 : 2]!, get);
        }
        const vals: number[] = [];
        for (const a of n.args) {
          const v = evalAst(a, get);
          if (v instanceof CalcError) return v;
          vals.push(v);
        }
        switch (n.name) {
          case 'ABS': return Math.abs(vals[0]!);
          case 'SQRT': return vals[0]! < 0 ? E.NUM : Math.sqrt(vals[0]!);
          case 'ROUND': {
            const f = Math.pow(10, vals[1]!);
            return Math.round(vals[0]! * f) / f;
          }
          case 'MAX': return Math.max(...vals);
          case 'MIN': return Math.min(...vals);
          case 'SUM': return vals.reduce((x, y) => x + y, 0);
          default: return vals.reduce((x, y) => x + y, 0) / vals.length;
        }
      }
    }
  };
  return { refs: [...refs], run: (get) => evalAst(ast, get) };
}
