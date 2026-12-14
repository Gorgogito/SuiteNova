// La fórmula de un campo «=» fuera de una tabla: aritmética, comparaciones, funciones y nombres de marcadores.

type Token = { t: 'n'; v: number } | { t: 'name'; v: string } | { t: 'op'; v: string };

function tokens(src: string): Token[] | null {
  const out: Token[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([\p{L}_][\p{L}\p{N}_]*)|(<>|<=|>=|[-+*/^%(),;=<>]))/uy;
  let at = 0;
  const text = src.trimEnd();
  while (at < text.length) {
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m) return null;
    if (m[1] !== undefined) out.push({ t: 'n', v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: 'name', v: m[2] });
    else out.push({ t: 'op', v: m[3]! });
    at = re.lastIndex;
  }
  return out;
}

const FUNCTIONS: Record<string, (a: number[]) => number | null> = {
  ABS: (a) => (a.length === 1 ? Math.abs(a[0]!) : null),
  INT: (a) => (a.length === 1 ? Math.trunc(a[0]!) : null),
  ROUND: (a) => (a.length === 2 ? Math.round(a[0]! * 10 ** a[1]!) / 10 ** a[1]! : null),
  SIGN: (a) => (a.length === 1 ? Math.sign(a[0]!) : null),
  MOD: (a) => (a.length === 2 && a[1] !== 0 ? a[0]! % a[1]! : null),
  SUM: (a) => a.reduce((s, n) => s + n, 0),
  PRODUCT: (a) => a.reduce((s, n) => s * n, 1),
  AVERAGE: (a) => (a.length ? a.reduce((s, n) => s + n, 0) / a.length : null),
  MIN: (a) => (a.length ? Math.min(...a) : null),
  MAX: (a) => (a.length ? Math.max(...a) : null),
  COUNT: (a) => a.length,
  IF: (a) => (a.length === 3 ? (a[0] ? a[1]! : a[2]!) : null),
  AND: (a) => (a.every(Boolean) ? 1 : 0),
  OR: (a) => (a.some(Boolean) ? 1 : 0),
  NOT: (a) => (a.length === 1 ? (a[0] ? 0 : 1) : null),
  TRUE: () => 1,
  FALSE: () => 0,
};

/** The value of a formula, or null when it cannot be worked out. `value` gives the number a bookmark holds. */
export function fieldFormula(src: string, value: (name: string) => number | null): number | null {
  const list = tokens(src);
  if (!list?.length) return null;
  let i = 0;
  const peek = () => (list[i]?.t === 'op' ? (list[i] as { v: string }).v : null);
  const eat = (v: string) => (peek() === v ? (i++, true) : false);
  const fail = (): never => {
    throw new Error('formula');
  };
  const comparison = (): number => {
    let a = sum();
    for (;;) {
      const op = peek();
      if (!op || !['=', '<>', '<', '>', '<=', '>='].includes(op)) return a;
      i++;
      const b = sum();
      a = Number(op === '=' ? a === b : op === '<>' ? a !== b : op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b);
    }
  };
  const sum = (): number => {
    let a = product();
    for (;;) {
      if (eat('+')) a += product();
      else if (eat('-')) a -= product();
      else return a;
    }
  };
  const product = (): number => {
    let a = power();
    for (;;) {
      if (eat('*')) a *= power();
      else if (eat('/')) a /= power();
      else return a;
    }
  };
  const power = (): number => {
    const a = unary();
    return eat('^') ? a ** power() : a;
  };
  const unary = (): number => (eat('-') ? -unary() : eat('+') ? unary() : percent());
  const percent = (): number => {
    const a = atom();
    return eat('%') ? a / 100 : a;
  };
  const atom = (): number => {
    const tk = list[i++];
    if (!tk) return fail();
    if (tk.t === 'n') return tk.v;
    if (tk.t === 'op') {
      if (tk.v !== '(') return fail();
      const v = comparison();
      return eat(')') ? v : fail();
    }
    const fn = FUNCTIONS[tk.v.toUpperCase()];
    if (fn && peek() === '(') {
      i++;
      const args: number[] = [];
      if (!eat(')')) {
        do args.push(comparison());
        while (eat(',') || eat(';'));
        if (!eat(')')) fail();
      }
      return fn(args) ?? fail();
    }
    if (fn && (tk.v.toUpperCase() === 'TRUE' || tk.v.toUpperCase() === 'FALSE')) return fn([])!;
    return value(tk.v) ?? fail();
  };
  try {
    const out = comparison();
    return i === list.length && Number.isFinite(out) ? Math.round(out * 1e10) / 1e10 : null;
  } catch {
    return null;
  }
}
