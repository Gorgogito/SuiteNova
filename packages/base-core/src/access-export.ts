import type { BaseDb, ColumnDef } from './db';

/*
 * What an Access file (.accdb) is built from. The desktop app hands this to a script that creates the file with Access's own engine
 * (DAO), so it only works where Access is installed. Tables, their data, keys, indexes, relations and queries go across; forms, reports,
 * macros and modules do not (they would have to be written in Access's own text format, which is not documented).
 */

export type DaoType = 'long' | 'counter' | 'double' | 'text' | 'memo' | 'yesno' | 'date' | 'currency' | 'binary';

export interface AccessColumn {
  name: string;
  type: DaoType;
  /** Text: the size (1 to 255). */
  size?: number;
  required: boolean;
  /** The default as an Access expression (`0`, `"x"`, `Now()`). */
  def?: string;
  hyperlink?: boolean;
  description?: string;
}
export interface AccessTable {
  name: string;
  columns: AccessColumn[];
  primaryKey: string[];
  indexes: { name: string; columns: string[]; unique: boolean }[];
  /** Values by column, in order; dates as `yyyy-mm-dd hh:mm:ss`, binary as `{ b64 }`. */
  rows: unknown[][];
}
export interface AccessExport {
  tables: AccessTable[];
  relations: { name: string; parent: string; child: string; columns: { parent: string; child: string }[]; cascadeDelete: boolean; cascadeUpdate: boolean }[];
  queries: { name: string; sql: string }[];
  /** What does not go across, to tell the person. */
  notes: string[];
}

const RESERVED = /[.!`\[\]]/g;
/** Access names: no dots, brackets, backticks or exclamation marks; 64 characters at most. */
export function accessName(n: string): string {
  return n.replace(RESERVED, '_').slice(0, 64);
}

function defaultOf(col: ColumnDef, type: DaoType): string | undefined {
  const d = col.defaultValue?.trim();
  if (!d || type === 'counter') return undefined;
  if (/^current_timestamp$/i.test(d)) return 'Now()';
  if (/^current_date$/i.test(d)) return 'Date()';
  const str = /^'(.*)'$/s.exec(d);
  if (str) return type === 'yesno' || type === 'long' || type === 'double' || type === 'currency' ? undefined : `"${str[1]!.replace(/''/g, "'").replace(/"/g, '""')}"`;
  if (/^-?\d+(\.\d+)?$/.test(d)) return type === 'yesno' ? (d === '0' ? 'False' : 'True') : d;
  return undefined;
}

function typeOf(col: ColumnDef, kind: string | undefined, longest: number): DaoType {
  const ty = col.type.toUpperCase();
  if (kind === 'currency') return 'currency';
  if (kind === 'memo' || kind === 'hyperlink' || kind === 'attachment') return 'memo';
  if (ty.includes('BOOL')) return 'yesno';
  if (ty.includes('INT')) return col.autoIncrement && col.primaryKey ? 'counter' : 'long';
  if (/REAL|FLOA|DOUB|NUM|DEC/.test(ty)) return 'double';
  if (ty.includes('DATE') || ty.includes('TIME')) return 'date';
  if (ty.includes('BLOB')) return 'binary';
  return longest > 255 ? 'memo' : 'text';
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/;

function valueOf(v: unknown, type: DaoType, notes: Set<string>, where: string): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Uint8Array) return { b64: btoa(String.fromCharCode(...v)) };
  switch (type) {
    case 'yesno':
      return v === 1 || v === true || v === '1' || v === 'true' ? true : false;
    case 'long':
    case 'counter': {
      const n = Number(v);
      if (Number.isInteger(n) && n >= -2147483648 && n <= 2147483647) return n;
      notes.add(`${where}: un valor no cabe en un número entero largo de Access (se dejó vacío).`);
      return null;
    }
    case 'double':
    case 'currency': {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    case 'date': {
      const m = DATE.exec(String(v));
      if (!m) {
        notes.add(`${where}: «${String(v).slice(0, 20)}» no es una fecha (se dejó vacío).`);
        return null;
      }
      return `${m[1]}-${m[2]}-${m[3]} ${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
    }
    default:
      return String(v);
  }
}

/** The tables (with data), relations and queries of the database, ready for the script that writes the .accdb. */
export function buildAccessExport(db: BaseDb, opts: { queries?: boolean } = {}): AccessExport {
  const notes = new Set<string>();
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const nameFor = (n: string) => {
    const hit = names.get(n);
    if (hit) return hit;
    let a = accessName(n);
    let i = 2;
    while (taken.has(a.toLowerCase())) a = accessName(n).slice(0, 60) + i++;
    taken.add(a.toLowerCase());
    names.set(n, a);
    if (a !== n) notes.add(`La tabla «${n}» se llama «${a}» en Access (nombre no permitido).`);
    return a;
  };
  const tables: AccessTable[] = [];
  for (const name of db.tableNames()) {
    if (/^_?nova_|^sqlite_/i.test(name)) continue;
    const cols = db.columns(name);
    const meta = db.getMeta(name);
    const data = db.readAllRows(name);
    const idx = new Map(data.columns.map((c, i) => [c, i]));
    const out: AccessColumn[] = [];
    const used = new Set<string>();
    const colName = (c: string) => {
      let a = accessName(c);
      let i = 2;
      while (used.has(a.toLowerCase())) a = accessName(c).slice(0, 60) + i++;
      used.add(a.toLowerCase());
      return a;
    };
    const conv: ((v: unknown) => unknown)[] = [];
    const order: number[] = [];
    for (const c of cols) {
      const fm = meta.fields?.[c.name];
      const i = idx.get(c.name);
      if (i === undefined) continue;
      let longest = 0;
      for (const r of data.rows) longest = Math.max(longest, typeof r[i] === 'string' ? (r[i] as string).length : 0);
      const type = typeOf(c, fm?.kind, longest);
      if (c.generated) notes.add(`«${name}.${c.name}» es un campo calculado: en Access llega como campo normal con el último valor.`);
      if (fm?.kind === 'attachment') notes.add(`«${name}.${c.name}» tiene datos adjuntos: en Access llegan como texto (no como campo de datos adjuntos).`);
      if (c.defaultValue && defaultOf(c, type) === undefined && type !== 'counter') notes.add(`«${name}.${c.name}»: el valor predeterminado ${c.defaultValue} no tiene equivalente y no se exportó.`);
      const a: AccessColumn = { name: colName(c.name), type, required: c.notNull && !c.primaryKey, ...(type === 'text' ? { size: 255 } : {}) };
      const d = defaultOf(c, type);
      if (d) a.def = d;
      if (fm?.kind === 'hyperlink') a.hyperlink = true;
      if (fm?.description) a.description = fm.description;
      out.push(a);
      order.push(i);
      conv.push((v) => valueOf(v, type, notes, `${name}.${c.name}`));
    }
    const rows = data.rows.map((r) => order.map((i, k) => conv[k]!(r[i])));
    const outName = (c: string) => out[cols.filter((x) => idx.has(x.name)).findIndex((x) => x.name === c)]?.name ?? accessName(c);
    const pk = cols.filter((c) => c.primaryKey).map((c) => outName(c.name));
    const pkSet = new Set(pk);
    const indexes = db
      .indexes(name)
      .filter((x) => (!x.auto || x.unique) && !x.partial && x.columns.every((c) => c !== null))
      .map((x) => ({ name: accessName(x.auto ? `UQ_${nameFor(name)}_${(x.columns as string[]).join('_')}` : x.name), columns: (x.columns as string[]).map(outName), unique: x.unique }))
      // the key of the table is already the primary key
      .filter((x) => !(x.columns.length === pk.length && x.columns.every((c) => pkSet.has(c)) && pk.length > 0));
    for (const x of db.indexes(name)) if (x.partial) notes.add(`El índice «${x.name}» de «${name}» es parcial: no se exportó.`);
    tables.push({ name: nameFor(name), columns: out, primaryKey: pk, indexes, rows });
  }
  const relations = db
    .relations()
    .filter((r) => names.has(r.child) && names.has(r.parent))
    .map((r, i) => ({
      name: accessName(`${nameFor(r.parent)}${nameFor(r.child)}${i + 1}`),
      parent: nameFor(r.parent),
      child: nameFor(r.child),
      columns: r.childCols.map((c, k) => ({ parent: accessName(r.parentCols[k]!), child: accessName(c) })),
      cascadeDelete: r.onDelete === 'CASCADE',
      cascadeUpdate: r.onUpdate === 'CASCADE',
    }));
  for (const r of db.relations()) if (r.onDelete === 'SET NULL' || r.onDelete === 'SET DEFAULT') notes.add(`La relación «${r.child}» → «${r.parent}» usa ${r.onDelete} al eliminar: Access solo tiene eliminar en cascada o restringir.`);
  const queries: { name: string; sql: string }[] = [];
  if (opts.queries !== false) {
    for (const n of db.objects('query')) {
      const def = db.getObject<{ mode?: string; sql?: string }>('query', n);
      if (def?.sql) queries.push({ name: accessName(n), sql: def.sql });
    }
  }
  notes.add('Los formularios, informes, macros y módulos no se exportan: Access no permite crearlos sin su propio formato de texto.');
  return { tables, relations, queries, notes: [...notes] };
}
