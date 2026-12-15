/**
 * Access SQL → SQLite. The database runs every statement through here: what SQLite already understands goes through untouched, what Access
 * writes differently (or what SQLite would answer with another result) is rewritten.
 */

export interface AccessContext {
  /** Runs a query and returns its first column (TRANSFORM needs the values of the PIVOT field). */
  distinct?: (sql: string) => unknown[];
  /** The names (in lower case) of the Yes/No fields: True is -1 in Access and 1 here. */
  booleans?: () => Set<string>;
  /** The SQLite text of a saved query with this name (null when there is none, or when a table has that name): it can be used as a table. */
  query?: (name: string) => string | null;
}

export interface FieldHint {
  table: string;
  column: string;
  kind: 'memo' | 'currency';
}

export interface Translated {
  sql: string;
  /** Access field types that SQLite cannot keep by itself (CREATE TABLE … MEMO, CURRENCY). */
  fields: FieldHint[];
}

type Kind = 'ws' | 'str' | 'dq' | 'brk' | 'tick' | 'date' | 'num' | 'word' | 'param' | 'punct' | 'raw';
interface Tok {
  k: Kind;
  t: string;
}
interface Group {
  k: 'group';
  items: Item[];
}
type Item = Tok | Group;

const isGroup = (i: Item | undefined): i is Group => !!i && i.k === 'group';
const low = (i: Item | undefined): string => (i && i.k === 'word' ? (i as Tok).t.toLowerCase() : i && i.k === 'punct' ? (i as Tok).t : '');
const raw = (t: string): Tok => ({ k: 'raw', t });
const ws: Tok = { k: 'ws', t: ' ' };
const lit = (s: string): string => `'${s.replace(/'/g, "''")}'`;
const ident = (s: string): string => `"${s.replace(/"/g, '""')}"`;
/** The name inside "…", […] or `…`. */
const bare = (i: Item): string => {
  if (isGroup(i)) return '';
  if (i.k === 'dq') return i.t.slice(1, -1).replace(/""/g, '"');
  return i.k === 'brk' || i.k === 'tick' ? i.t.slice(1, -1) : i.t;
};

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  const rules: [Kind, RegExp][] = [
    ['ws', /\s+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
    ['str', /'(?:[^']|'')*'?/y],
    ['dq', /"(?:[^"]|"")*"?/y],
    ['brk', /\[[^\]]*\]/y],
    ['tick', /`[^`]*`/y],
    ['date', /#\s*\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?)?\s*#/iy],
    ['num', /0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y],
    ['param', /[:@$][\p{L}_][\p{L}\p{N}_]*|\?\d*/uy],
    ['word', /[\p{L}_][\p{L}\p{N}_$]*/uy],
    ['punct', /<>|<=|>=|!=|==|\|\||<<|>>|[^]/y],
  ];
  let at = 0;
  while (at < src.length) {
    for (const [k, re] of rules) {
      re.lastIndex = at;
      const m = re.exec(src);
      if (m) {
        out.push({ k, t: m[0] });
        at = re.lastIndex;
        break;
      }
    }
  }
  return out;
}

function tree(toks: Tok[]): Item[] | null {
  const stack: Item[][] = [[]];
  for (const t of toks) {
    if (t.k === 'punct' && t.t === '(') {
      const g: Group = { k: 'group', items: [] };
      stack[stack.length - 1]!.push(g);
      stack.push(g.items);
    } else if (t.k === 'punct' && t.t === ')') {
      if (stack.length === 1) return null;
      stack.pop();
    } else stack[stack.length - 1]!.push(t);
  }
  return stack.length === 1 ? stack[0]! : null;
}

const text = (items: Item[]): string => items.map((i) => (isGroup(i) ? `(${text(i.items)})` : i.t)).join('');
const solid = (items: Item[]): Item[] => items.filter((i) => i.k !== 'ws');
/** Index of the first item at or after `from` that is one of these words (or punctuation). */
const find = (items: Item[], from: number, ...words: string[]): number => {
  for (let i = from; i < items.length; i++) if (words.includes(low(items[i]))) return i;
  return -1;
};
const splitBy = (items: Item[], sep: string): Item[][] => {
  const out: Item[][] = [[]];
  for (const i of items) {
    if (low(i) === sep) out.push([]);
    else out[out.length - 1]!.push(i);
  }
  return out;
};

// ------------------------------------------------------------------------------------------------ expressions

/** Words that end an expression. `left` and `right` are functions when a parenthesis follows. */
const KEYWORDS = new Set(
  ('select from where and or not is in like between as on join inner left right outer full cross natural using group order by having union intersect except all distinct values set into insert update delete ' +
    'create drop alter table view index trigger add column primary key foreign references constraint unique check default when then else end case limit offset exists asc desc null collate escape ' +
    'isnull notnull glob regexp match with recursive returning over partition window filter').split(' '),
);
const OPERATORS = new Set(['+', '-', '*', '/', '%', '||', '&', '\\', '^']);
const isOperator = (i: Item): boolean => (i.k === 'punct' && OPERATORS.has((i as Tok).t)) || low(i) === 'mod';

/** Can this item (with what follows) be part of an arithmetic expression? */
function isPart(items: Item[], at: number): boolean {
  const i = items[at]!;
  if (isGroup(i) || isOperator(i)) return true;
  if (i.k === 'punct') return i.t === '.' || i.t === '~';
  if (i.k !== 'word') return i.k !== 'ws';
  const w = i.t.toLowerCase();
  if (w === 'null') return true;
  if (w === 'left' || w === 'right') return isGroup(solid(items.slice(at + 1))[0]);
  return !KEYWORDS.has(w);
}

interface Node {
  sql: string;
  changed: boolean;
  /** It is text for sure: `+` joins it instead of adding. */
  isText?: boolean;
}

/** Re-write one run of operands and operators with the precedence of Access. Null when it is not a well formed expression. */
function arithmetic(items: Item[]): Node | null {
  const it = solid(items);
  let p = 0;
  const op = (): string => (p < it.length && isOperator(it[p]!) ? low(it[p]) : '');
  const piece = (i: Item): string => (isGroup(i) ? `(${text(i.items)})` : i.t);
  const primary = (): Node | null => {
    const i = it[p];
    if (!i || isOperator(i)) return null;
    p++;
    let sql = piece(i);
    if (i.k === 'word' && isGroup(it[p])) sql += piece(it[p++]!);
    while (it[p] && low(it[p]) === '.' && it[p + 1]) {
      sql += `.${piece(it[p + 1]!)}`;
      p += 2;
    }
    return { sql, changed: false, isText: i.k === 'str' && !/^'\s*[-+]?(\d+([.,]\d*)?|[.,]\d+)\s*'$/.test(i.t) };
  };
  const unary = (): Node | null => {
    const i = it[p];
    if (i && i.k === 'punct' && ['-', '+', '~'].includes(i.t)) {
      p++;
      const a = unary();
      return a && { sql: `${i.t}${a.sql}`, changed: a.changed };
    }
    let a = primary();
    while (a && op() === '^') {
      p++;
      const b = unary();
      a = b && { sql: `nova_pow(${a.sql}, ${b.sql})`, changed: true };
    }
    return a;
  };
  const level = (ops: string[], next: () => Node | null, build: (o: string, a: string, b: string, isText: boolean) => string | null, joins = false) => (): Node | null => {
    let a = next();
    while (a && ops.includes(op())) {
      const o = op();
      p++;
      const b: Node | null = next();
      if (!b) return null;
      const isText: boolean = joins && (o !== '-') && !!(a.isText || b.isText);
      const made = build(o, a.sql, b.sql, isText);
      a = { sql: made ?? `${a.sql} ${o} ${b.sql}`, changed: made !== null || a.changed || b.changed, isText };
    }
    return a;
  };
  // Access always divides with decimals; SQLite cuts when both are whole numbers
  const muldiv = level(['*', '/', '%'], unary, (o, a, b) => (o === '/' ? `${a} / ${/^\d+$/.test(b) ? `${b}.0` : /^[\d.eE+-]+$/.test(b) ? b : `CAST(${b} AS REAL)`}` : null));
  const idiv = level(['\\'], muldiv, (_o, a, b) => `(CAST(${a} AS INTEGER) / CAST(${b} AS INTEGER))`);
  const mod = level(['mod'], idiv, (_o, a, b) => `(CAST(${a} AS INTEGER) % CAST(${b} AS INTEGER))`);
  // with a text, + joins (and an empty value empties the result, unlike &)
  const add = level(['+', '-'], mod, (o, a, b, isText) => (o === '+' && isText ? `(${a} || ${b})` : null), true);
  const amp = level(['&', '||'], add, (o, a, b) => (o === '&' ? `nova_amp(${a}, ${b})` : null), true);
  const node = amp();
  return node && p === it.length ? node : null;
}

/** A lone "text" is a string for Access; SQLite would take it for a column when there is one. */
const asString = (i: Item, items: Item[], at: number): Item =>
  i.k === 'dq' && low(items[at - 1]) !== '.' && low(items[at + 1]) !== '.' ? { k: 'str', t: lit(bare(i)) } : i;

const strings = (items: Item[]): string[] =>
  items.flatMap((i) => {
    if (isGroup(i)) return strings(i.items);
    if (i.k === 'str' || i.k === 'dq') return [i.t.slice(1, -1)];
    // a piece already rewritten ('*' & x & '*') keeps its texts inside
    return i.k === 'raw' ? (i.t.match(/'(?:[^']|'')*'/g) ?? []).map((t) => t.slice(1, -1)) : [];
  });
const hasWildcard = (pattern: Item[]): boolean => {
  const s = strings(pattern);
  return s.some((x) => /[*?#[]/.test(x)) && !s.some((x) => x.includes('%'));
};

/** Rewrite one level (a statement, or what is inside a parenthesis). `clause` is the one the level is in. */
function rewrite(items: Item[], ctx: AccessContext, clause = ''): Item[] {
  // inner levels first
  const clauses: string[] = [];
  let current = clause;
  for (const i of items) {
    const w = low(i);
    if (['select', 'from', 'where', 'on', 'having', 'set', 'values', 'group', 'order'].includes(w)) current = w;
    clauses.push(current);
  }
  const inner = items.map((i, at) => (isGroup(i) ? { k: 'group' as const, items: rewrite(i.items, ctx, clauses[at]) } : i));

  // cut into expressions and what separates them
  const parts: { expr: boolean; items: Item[]; clause: string }[] = [];
  inner.forEach((i, at) => {
    const expr = i.k === 'ws' ? (parts[parts.length - 1]?.expr ?? false) : isPart(inner, at);
    const last = parts[parts.length - 1];
    if (last && last.expr === expr && expr) last.items.push(i);
    else if (i.k === 'ws' && last) last.items.push(i);
    else parts.push({ expr, items: [i], clause: clauses[at]! });
  });
  for (const part of parts) {
    if (!part.expr || !part.items.some(isOperator)) continue;
    const prepared = part.items.some((i) => low(i) === '&') ? solid(part.items).map((i, at, all) => asString(i, all, at)) : part.items;
    const node = arithmetic(prepared);
    if (node?.changed) part.items = [ws, raw(node.sql), ws];
  }

  const next = (from: number, dir: 1 | -1): number => {
    for (let k = from + dir; k >= 0 && k < parts.length; k += dir) if (solid(parts[k]!.items).length) return k;
    return -1;
  };
  for (let k = 0; k < parts.length; k++) {
    const part = parts[k]!;
    if (part.expr) continue;
    const word = low(solid(part.items)[0]);
    if (word === 'like') {
      const right = next(k, 1);
      let l = next(k, -1);
      const not = l >= 0 && low(solid(parts[l]!.items)[0]) === 'not';
      const notAt = l;
      if (not) l = next(l, -1);
      if (right < 0 || l < 0 || !parts[l]!.expr || !hasWildcard(parts[right]!.items)) continue;
      const pattern = solid(parts[right]!.items).map((i, at, all) => asString(i, all, at));
      parts[l]!.items = [ws, raw(`${not ? 'NOT ' : ''}nova_like(${text(parts[l]!.items).trim()}, ${text(pattern).trim()})`), ws];
      part.items = [];
      parts[right]!.items = [];
      if (not) parts[notAt]!.items = [];
    } else if (word === 'in' && ['where', 'on', 'having'].includes(part.clause)) {
      const right = next(k, 1);
      let l = next(k, -1);
      if (l >= 0 && low(solid(parts[l]!.items)[0]) === 'not') l = next(l, -1);
      const list = right >= 0 ? solid(parts[right]!.items)[0] : undefined;
      if (l >= 0 && parts[l]!.expr && isGroup(list) && low(solid(list.items)[0]) !== 'select' && strings(list.items).some((s) => /\p{L}/u.test(s))) parts[l]!.items = [...parts[l]!.items, raw(' COLLATE NOCASE ')];
    } else if (word === '=' || word === '<>') {
      const sides = [next(k, 1), next(k, -1)];
      for (const [a, b] of [sides, [...sides].reverse()]) {
        if (a! < 0 || b! < 0) continue;
        const value = solid(parts[a!]!.items);
        const field = solid(parts[b!]!.items).pop();
        if (value.length === 2 && low(value[0]) === '-' && value[1]!.k === 'num' && (value[1] as Tok).t === '1' && field && !isGroup(field) && ctx.booleans?.().has(bare(field).toLowerCase())) parts[a!]!.items = [ws, raw('1'), ws];
      }
      if (!['where', 'on', 'having'].includes(part.clause)) continue;
      // text compares without looking at upper and lower case, as in Access
      for (const side of [next(k, 1), next(k, -1)]) {
        const e = side >= 0 ? solid(parts[side]!.items) : [];
        if (e.length === 1 && (e[0]!.k === 'str' || e[0]!.k === 'dq') && /\p{L}/u.test(bare(e[0]!))) {
          parts[side]!.items = [...parts[side]!.items, raw(' COLLATE NOCASE ')];
          break;
        }
      }
    }
  }
  return parts.flatMap((p) => p.items);
}

// ------------------------------------------------------------------------------------------------ statements

function dateText(token: string): string {
  const m = /^#\s*(\d+)[-/.](\d+)[-/.](\d+)(?:\s+(\d+):(\d+)(?::(\d+))?\s*([ap])?\.?m?\.?)?\s*#$/i.exec(token)!;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Access writes the month first; with the year first it is the ISO order
  let [y, mo, d] = m[1]!.length === 4 ? [a, b, c] : [c, a, b];
  if (mo > 12 && d <= 12) [mo, d] = [d, mo];
  if (y < 100) y += y < 30 ? 2000 : 1900;
  const two = (n: number) => String(n).padStart(2, '0');
  let out = `${y}-${two(mo)}-${two(d)}`;
  if (m[4] !== undefined) {
    let h = Number(m[4]);
    if (m[7]) h = (h % 12) + (m[7].toLowerCase() === 'p' ? 12 : 0);
    out += ` ${two(h)}:${m[5]}:${two(Number(m[6] ?? 0))}`;
  }
  return out;
}

/** Changes that are about single words, at any depth. */
function words(items: Item[]): Item[] {
  return items.map((i, at) => {
    if (isGroup(i)) return { k: 'group', items: words(i.items) };
    if (i.k === 'date') return { k: 'str', t: lit(dateText(i.t)) };
    if (low(i) === 'isnull' && isGroup(solid(items.slice(at + 1))[0])) return raw('nova_isnull');
    if (['instr', 'replace', 'round'].includes(low(i)) && isGroup(solid(items.slice(at + 1))[0])) return raw(`nova_${low(i)}`);
    if (low(i) === 'distinctrow') return ws;
    return i;
  });
}

/** `WITH OWNERACCESS OPTION` (run with the permissions of the owner) means nothing here. */
function dropOwnerAccess(items: Item[]): Item[] {
  const out: Item[] = [];
  for (let at = 0; at < items.length; at++) {
    const i = items[at]!;
    if (isGroup(i)) {
      out.push({ k: 'group', items: dropOwnerAccess(i.items) });
      continue;
    }
    const rest = solid(items.slice(at));
    if (low(i) === 'with' && low(rest[1]) === 'owneraccess' && low(rest[2]) === 'option') {
      at = items.indexOf(rest[2]!, at);
      continue;
    }
    out.push(i);
  }
  return out;
}

/** A saved query written where a table goes (`FROM Activos`) is the query itself, as a subquery with the same name. */
function savedQueries(items: Item[], ctx: AccessContext): Item[] {
  if (!ctx.query) return items;
  const out: Item[] = [];
  for (let at = 0; at < items.length; at++) {
    const i = items[at]!;
    if (isGroup(i)) {
      out.push({ k: 'group', items: savedQueries(i.items, ctx) });
      continue;
    }
    out.push(i);
    if (!['from', 'join'].includes(low(i))) continue;
    // `FROM a, b` and `JOIN` both lead to a name; only the first name after the keyword is looked at
    let n = at + 1;
    while (items[n]?.k === 'ws') n++;
    const name = items[n];
    if (!name || isGroup(name) || !['word', 'brk', 'dq', 'tick'].includes(name.k) || (name.k === 'word' && KEYWORDS.has(low(name)))) continue;
    const sql = ctx.query(bare(name));
    if (sql === null) continue;
    let m = n + 1;
    while (items[m]?.k === 'ws') m++;
    const next = items[m];
    const alias = !!next && !isGroup(next) && (low(next) === 'as' || (next.k === 'word' && !KEYWORDS.has(low(next)) && !['.', ',', ';', ')'].includes(next.t)));
    out.push(...items.slice(at + 1, n), raw(`(${sql})${alias ? '' : ` AS ${ident(bare(name))}`}`));
    at = n;
  }
  return out;
}

/** `SELECT TOP n [PERCENT]` becomes a LIMIT at the end of its level. */
function top(items: Item[]): Item[] {
  const out = items.map((i) => (isGroup(i) ? { k: 'group' as const, items: top(i.items) } : i));
  const at = out.findIndex((i, k) => low(i) === 'top' && ['select', 'distinct', 'all'].includes(low(solid(out.slice(0, k)).pop())));
  if (at < 0) return out;
  const rest = solid(out.slice(at + 1));
  const n = rest[0];
  if (!n || n.k !== 'num') return out;
  if (find(out, 0, 'union', 'intersect', 'except') >= 0) throw new Error('TOP no se admite en una consulta de unión: use LIMIT al final.');
  const percent = low(rest[1]) === 'percent';
  const from = out.indexOf(n, at);
  const end = percent ? out.indexOf(rest[1]!, from) : from;
  let body = [...out.slice(0, at), ...out.slice(end + 1)];
  const tail: Item[] = [];
  while (body.length && (body[body.length - 1]!.k === 'ws' || low(body[body.length - 1]) === ';')) tail.unshift(body.pop()!);
  if (percent) {
    const q = text(body);
    body = [raw(`SELECT * FROM (${q}) LIMIT (SELECT CAST((count(*) * ${n.t} + 99) / 100 AS INTEGER) FROM (${q}))`)];
  } else body.push(raw(` LIMIT ${n.t}`));
  return [...body, ...tail];
}

/** `DELETE * FROM t` and `DELETE t.* FROM t`. */
function deleteStar(items: Item[]): Item[] {
  const s = solid(items);
  if (low(s[0]) !== 'delete') return items;
  const from = find(items, 0, 'from');
  if (from < 0) return items;
  return [s[0]!, ws, ...items.slice(from)];
}

/** `UPDATE a INNER JOIN b ON … SET a.x = b.y [WHERE …]` becomes SQLite's `UPDATE … FROM`. */
function updateJoin(items: Item[]): Item[] {
  if (low(solid(items)[0]) !== 'update') return items;
  const set = find(items, 0, 'set');
  const join = find(items, 0, 'join');
  if (set < 0 || join < 0 || join > set) return items;
  const unsupported = () => new Error('Una actualización con combinaciones solo admite dos tablas unidas con INNER JOIN.');
  const head = items.slice(items.indexOf(solid(items)[0]!) + 1, set);
  const on = find(head, 0, 'on');
  const j = find(head, 0, 'join');
  const before = solid(head.slice(0, j));
  if (low(before[before.length - 1]) === 'inner') before.pop();
  const after = solid(head.slice(j + 1, on));
  if (on < 0 || find(head, j + 1, 'join') >= 0 || before.some((i) => ['left', 'right'].includes(low(i)) || isGroup(i))) throw unsupported();
  const table = (t: Item[]) => {
    const names = t.filter((i) => low(i) !== 'as');
    if (!names.length || names.length > 2 || names.some(isGroup)) throw unsupported();
    return { name: bare(names[0]!), alias: bare(names[names.length - 1]!) };
  };
  let target = table(before);
  let other = table(after);
  const where = find(items, set, 'where');
  const semi = find(items, set, ';');
  const stop = semi < 0 ? items.length : semi;
  const assignments = splitBy(items.slice(set + 1, where < 0 ? stop : where), ',').map((a) => {
    const eq = find(a, 0, '=');
    if (eq < 0) throw unsupported();
    const left = solid(a.slice(0, eq));
    return { owner: left.length === 3 ? bare(left[0]!) : '', column: bare(left[left.length - 1]!), value: text(a.slice(eq + 1)).trim() };
  });
  const owners = new Set(assignments.map((a) => a.owner.toLowerCase()).filter(Boolean));
  if (owners.size > 1) throw new Error('Solo se pueden cambiar los campos de una de las dos tablas en cada consulta.');
  const owner = [...owners][0];
  if (owner && (other.alias.toLowerCase() === owner || other.name.toLowerCase() === owner)) [target, other] = [other, target];
  const cond = [`(${text(head.slice(on + 1)).trim()})`];
  if (where >= 0) cond.push(`(${text(items.slice(where + 1, stop)).trim()})`);
  const as = (t: { name: string; alias: string }) => `${ident(t.name)} AS ${ident(t.alias)}`;
  const sql = `UPDATE ${as(target)} SET ${assignments.map((a) => `${ident(a.column)} = ${a.value}`).join(', ')} FROM ${as(other)} WHERE ${cond.join(' AND ')}`;
  return [...tree(lex(sql))!, ...items.slice(stop)];
}

const TYPES: Record<string, string> = {
  counter: 'INTEGER', autoincrement: 'INTEGER', long: 'INTEGER', integer: 'INTEGER', int: 'INTEGER', short: 'INTEGER', smallint: 'INTEGER', byte: 'INTEGER',
  double: 'REAL', single: 'REAL', float: 'REAL', real: 'REAL', numeric: 'REAL', decimal: 'REAL', currency: 'REAL', money: 'REAL',
  text: 'TEXT', varchar: 'TEXT', char: 'TEXT', memo: 'TEXT', longtext: 'TEXT', longchar: 'TEXT',
  yesno: 'BOOLEAN', bit: 'BOOLEAN', logical: 'BOOLEAN', boolean: 'BOOLEAN', datetime: 'DATETIME', date: 'DATE',
};
const KINDS: Record<string, FieldHint['kind']> = { memo: 'memo', longtext: 'memo', longchar: 'memo', currency: 'currency', money: 'currency' };

/** One column of CREATE TABLE or ALTER TABLE, with the Access type names. */
function column(def: Item[], table: string, hints: FieldHint[]): string {
  const s = solid(def);
  const type = s[1];
  const w = low(type);
  if (!s[0] || !type || !(w in TYPES)) return text(def);
  if (KINDS[w]) hints.push({ table, column: bare(s[0]), kind: KINDS[w]! });
  const at = def.indexOf(type);
  let restAt = at + 1;
  const following = solid(def.slice(at + 1))[0];
  if (isGroup(following)) restAt = def.indexOf(following) + 1; // the size of TEXT(60)
  let rest = text(def.slice(restAt));
  if (w === 'counter' || w === 'autoincrement') rest = rest.replace(/\bPRIMARY\s+KEY\b/i, '$& AUTOINCREMENT');
  return `${text(def.slice(0, at))}${TYPES[w]}${rest}`;
}

function definition(items: Item[], hints: FieldHint[]): Item[] | null {
  const s = solid(items);
  const [first, second] = [low(s[0]), low(s[1])];
  if (first === 'create' && ['table', 'temp', 'temporary'].includes(second) && find(items, 0, 'select') < 0) {
    const g = items.find(isGroup);
    if (!g) return items;
    const at = items.indexOf(g);
    const name = bare(solid(items.slice(0, at)).pop()!);
    const body = splitBy(g.items, ',').map((d) => column(d, name, hints)).join(',');
    return [...items.slice(0, at), raw(`(${body})`), ...items.slice(at + 1)];
  }
  if (first === 'alter' && second === 'table') {
    const add = find(items, 0, 'add');
    if (add < 0) return items;
    let from = add + 1;
    const word = solid(items.slice(from))[0];
    if (low(word) === 'column') from = items.indexOf(word!, from) + 1;
    const semi = find(items, from, ';');
    const stop = semi < 0 ? items.length : semi;
    return [...items.slice(0, from), ws, raw(column(items.slice(from, stop), bare(s[2]!), hints).trim()), ...items.slice(stop)];
  }
  return null;
}

/** `TRANSFORM Sum(x) SELECT row FROM … GROUP BY row PIVOT col [IN (…)]`, the crosstab of Access. */
function crosstab(items: Item[], ctx: AccessContext): string {
  const select = find(items, 0, 'select');
  const pivot = find(items, 0, 'pivot');
  const from = find(items, select, 'from');
  const group = find(items, from, 'group');
  if (select < 0 || pivot < 0 || from < 0 || group < 0) throw new Error('TRANSFORM necesita SELECT … FROM … GROUP BY … PIVOT.');
  const value = solid(items.slice(1, select));
  const fn = value[0];
  const arg = value[1];
  if (value.length !== 2 || !fn || fn.k !== 'word' || !isGroup(arg)) throw new Error('TRANSFORM admite una sola función de agregado, por ejemplo Sum([Importe]).');
  const order = find(items, group, 'order');
  const inAt = find(items, pivot, 'in');
  const semi = find(items, pivot, ';');
  const stop = semi < 0 ? items.length : semi;
  const col = text(items.slice(pivot + 1, inAt < 0 ? stop : inAt)).trim();
  const source = text(items.slice(from, group)).trim();
  let values: unknown[];
  if (inAt >= 0) {
    const g = solid(items.slice(inAt + 1))[0];
    if (!isGroup(g)) throw new Error('PIVOT … IN necesita una lista entre paréntesis.');
    values = splitBy(g.items, ',').map((v) => {
      const t = text(v).trim();
      return /^["']/.test(t) ? t.slice(1, -1) : Number.isFinite(Number(t)) ? Number(t) : t;
    });
  } else values = ctx.distinct ? ctx.distinct(`SELECT DISTINCT ${col} ${source} ORDER BY 1`) : [];
  if (values.length > 200) throw new Error('La referencia cruzada tendría más de 200 columnas. Filtre los datos o elija otro campo de columna.');
  const inside = text(arg.items).trim();
  const cases = values.map((v) => {
    const test = v === null ? `(${col}) IS NULL` : `(${col}) = ${typeof v === 'number' ? v : lit(String(v))}`;
    const cell = `${fn.t}(CASE WHEN ${test} THEN ${inside === '*' ? '1' : inside} END)`;
    // a cell without records is empty in Access; Count would say 0
    return `${low(fn) === 'count' ? `NULLIF(${cell}, 0)` : cell} AS ${ident(v === null ? '<>' : String(v))}`;
  });
  const rows = text(items.slice(select + 1, from)).trim();
  return `SELECT ${[rows, ...cases].join(', ')} ${source} ${text(items.slice(group, order < 0 ? pivot : order)).trim()} ${order < 0 ? '' : text(items.slice(order, pivot)).trim()}`;
}

/** A column written as an expression keeps its own text as the name, not the rewritten one. */
function selectList(before: Item[], after: Item[]): Item[] {
  const range = (items: Item[]): [number, number] | null => {
    const s = find(items, 0, 'select');
    const f = s < 0 ? -1 : find(items, s, 'from', ';');
    return s < 0 ? null : [s + 1, f < 0 ? items.length : f];
  };
  const a = range(before);
  const b = range(after);
  if (!a || !b) return after;
  const old = splitBy(before.slice(...a), ',');
  const now = splitBy(after.slice(...b), ',');
  if (old.length !== now.length) return after;
  let renamed = false;
  const named = now.map((item, k) => {
    const was = text(old[k]!).trim();
    const is = text(item).trim();
    const s = solid(old[k]!);
    const last = s[s.length - 1];
    const prev = s[s.length - 2];
    const aliased = low(prev) === 'as' || (!!last && !!prev && !isGroup(last) && ['word', 'brk', 'dq'].includes(last.k) && !isOperator(prev) && low(prev) !== '.' && !KEYWORDS.has(low(prev)));
    const sameShape = was.replace(/\s+/g, ' ') === is.replace(/\s+/g, ' ');
    if (sameShape || aliased || !/nova_|CAST\(|\.0\b|\|\|/.test(is)) return ` ${is} `;
    renamed = true;
    return ` ${is} AS ${ident(was)} `;
  });
  if (!renamed) return after;
  return [...after.slice(0, b[0]), raw(named.join(',')), ws, ...after.slice(b[1])];
}

function statement(items: Item[], ctx: AccessContext, hints: FieldHint[]): string {
  const first = low(solid(items)[0]);
  if (!first) return text(items);
  const plain = savedQueries(words(dropOwnerAccess(items)), ctx);
  const ddl = definition(plain, hints);
  if (ddl) return text(ddl);
  if (first === 'create' && find(plain, 0, 'select') < 0) return text(plain);
  const made = selectInto(plain);
  if (made !== plain) return statement(made, ctx, hints);
  if (first === 'transform') return translateAccessSql(crosstab(plain, ctx), ctx).sql;
  const shaped = updateJoin(deleteStar(top(plain)));
  return text(selectList(shaped, rewrite(shaped, ctx)));
}

/** `SELECT … INTO new FROM …`, the make-table query of Access. */
function selectInto(items: Item[]): Item[] {
  const s = solid(items);
  const into = find(items, 0, 'into');
  if (low(s[0]) !== 'select' || into < 0) return items;
  const name = solid(items.slice(into + 1))[0];
  if (!name || isGroup(name)) return items;
  const rest = items.slice(items.indexOf(name, into) + 1);
  return [raw(`CREATE TABLE ${ident(bare(name))} AS `), ...items.slice(0, into), ...rest];
}

/** Cut at the `;` of the top level. A trigger has its own inside: from there on nothing is cut. */
function statements(items: Item[]): Item[][] {
  const out: Item[][] = [[]];
  let trigger = false;
  for (const i of items) {
    out[out.length - 1]!.push(i);
    if (low(i) === 'trigger') trigger = true;
    if (low(i) === ';' && !trigger) out.push([]);
  }
  return out;
}

export function translateAccessSql(sql: string, ctx: AccessContext = {}): Translated {
  const fields: FieldHint[] = [];
  const items = tree(lex(sql));
  // unbalanced parentheses: let SQLite say what is wrong
  if (!items) return { sql, fields };
  const params = new Map<string, string>();
  const out = statements(items).map((st) => {
    const s = solid(st);
    if (s.some((i) => low(i) === 'trigger') && low(s[0]) === 'create') return text(st);
    if (low(s[0]) === 'parameters') {
      for (const p of splitBy(st.slice(st.indexOf(s[0]!) + 1), ',')) {
        const name = solid(p)[0];
        if (name && !isGroup(name)) params.set(bare(name).toLowerCase(), bare(name).replace(/[^\p{L}\p{N}_]/gu, '_'));
      }
      return '';
    }
    const bind = (list: Item[]): Item[] =>
      list.map((i, at) => {
        if (isGroup(i)) return { k: 'group', items: bind(i.items) };
        if ((i.k !== 'brk' && i.k !== 'word') || low(list[at - 1]) === '.' || low(list[at + 1]) === '.') return i;
        const key = params.get(bare(i).toLowerCase());
        return key ? { k: 'param', t: `:${key}` } : i;
      });
    return statement(params.size ? bind(st) : st, ctx, fields);
  });
  return { sql: out.join(''), fields };
}
