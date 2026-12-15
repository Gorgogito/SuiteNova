import type { SqlJsStatic } from 'sql.js';
import { BaseDb, createTableSql, newColumn, uniqueName, type ColumnDef, type RefAction } from './db';
import { newDesign } from './design';
import { MAX_ATTACHMENTS_PER_FIELD, MAX_ATTACHMENT_BYTES, type FieldKind, type FieldMeta, type Lookup, type TableMeta } from './tableprops';

/*
 * Opens an Access file (.accdb, .mdb) as a Nova Base database. The tables come with their data, keys, indexes and relationships; the
 * saved queries come back as SQL (rebuilt from the system tables of Access); the properties of the fields (default, required, caption,
 * description, format, validation rule, lookup) come back as the properties of Nova. Forms, reports, macros and modules are not read
 * here: the report lists what was left out. The file is read with `mdb-reader` (MIT), which cannot write Access files.
 */

export interface AccessReport {
  /** What Access said about itself */
  format: string;
  tables: { name: string; rows: number; fields: number }[];
  queries: { name: string; kind: string; ok: boolean; note?: string }[];
  relations: { name: string; ok: boolean; note?: string }[];
  /** objects that are not carried over, by kind */
  left: { kind: string; names: string[] }[];
  /** everything else that did not come across the way it was */
  notes: string[];
}

export class AccessPasswordError extends Error {
  constructor(readonly wrong: boolean) {
    super(wrong ? 'La contraseña no es correcta.' : 'La base de datos de Access tiene contraseña.');
  }
}

const SIGNATURE = /Standard (?:Jet|ACE) DB/;
/** Is this the content of an Access file? (the first bytes say it) */
export function isAccessFile(bytes: Uint8Array): boolean {
  if (bytes.length < 32 || bytes[0] !== 0) return false;
  return SIGNATURE.test(new TextDecoder('latin1').decode(bytes.subarray(4, 24)));
}

// ------------------------------------------------------------------------------------------------ Access system tables

type Row = Record<string, unknown>;
type Bytes = Uint8Array;

const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const view = (b: Bytes): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const utf16 = (b: Bytes, at: number, len: number): string => new TextDecoder('utf-16le').decode(b.subarray(at, at + len));

/** The kinds of object in MSysObjects (`Type`). */
const OBJECT_KIND: Record<number, string> = { 5: 'consulta', [-32768]: 'formulario', [-32764]: 'informe', [-32766]: 'macro', [-32761]: 'módulo', [-32758]: 'página de acceso a datos', 4: 'tabla vinculada (ODBC)', 6: 'tabla vinculada' };

// ------------------------------------------------------------------------------------------------ table definition: indexes

interface RawIndex {
  name: string;
  unique: boolean;
  primary: boolean;
  foreign: boolean;
  /** column names, with `desc` when the order is descending */
  columns: { name: string; desc: boolean }[];
}

interface RawTable {
  indexes: RawIndex[];
  /** column names that hold a hyperlink */
  hyperlinks: Set<string>;
}

/** The definition of a table, read from its pages (indexes and hyperlink fields: the reader library does not give them). */
function tableDefinition(file: Bytes, page: number): RawTable | null {
  const version = file[0x14]!;
  if (version === 0) return null; // Access 97 (Jet 3): another layout
  const size = 4096;
  const at = (p: number): Bytes => file.subarray(p * size, p * size + size);
  let first = at(page);
  if (first.length < size || first[0] !== 0x02 || first[1] !== 0x01) return null;
  const parts: Bytes[] = [first];
  const seen = new Set([page]);
  for (let next = view(first).getUint32(4, true); next; ) {
    if (seen.has(next) || next * size >= file.length) return null;
    seen.add(next);
    const p = at(next);
    parts.push(p.subarray(8));
    next = view(p).getUint32(4, true);
  }
  const buf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    buf.set(p, o);
    o += p.length;
  }
  const v = view(buf);
  const cols = v.getUint16(45, true);
  const logical = v.getUint32(47, true);
  const real = v.getUint32(51, true);
  if (cols > 4096 || logical > 1000 || real > 1000) return null;
  let p = 63 + real * 12;
  const defs: { id: number; flags: number }[] = [];
  for (let i = 0; i < cols; i++) {
    defs.push({ id: v.getUint16(p + 5, true), flags: buf[p + 15]! });
    p += 25;
  }
  const names: string[] = [];
  for (let i = 0; i < cols; i++) {
    const l = v.getUint16(p, true);
    names.push(utf16(buf, p + 2, l));
    p += 2 + l;
  }
  const byId = new Map(defs.map((d, i) => [d.id, names[i]!]));
  const hyperlinks = new Set(defs.flatMap((d, i) => (d.flags & 0x80 ? [names[i]!] : [])));
  const reals: { unique: boolean; columns: { name: string; desc: boolean }[] }[] = [];
  for (let i = 0; i < real; i++) {
    const columns: { name: string; desc: boolean }[] = [];
    for (let s = 0; s < 10; s++) {
      const id = v.getUint16(p + 4 + s * 3, true);
      if (id === 0xffff) continue;
      const name = byId.get(id);
      if (name === undefined) return null;
      columns.push({ name, desc: (buf[p + 6 + s * 3]! & 1) === 0 });
    }
    reals.push({ unique: (buf[p + 46]! & 1) === 1, columns });
    p += 52;
  }
  const logicals: { real: number; type: number }[] = [];
  for (let i = 0; i < logical; i++) {
    logicals.push({ real: v.getUint32(p + 8, true), type: buf[p + 23]! });
    p += 28;
  }
  const indexes: RawIndex[] = [];
  for (let i = 0; i < logical; i++) {
    const l = v.getUint16(p, true);
    const name = utf16(buf, p + 2, l);
    p += 2 + l;
    const lg = logicals[i]!;
    const r = reals[lg.real];
    if (!r) return null;
    indexes.push({ name, unique: r.unique, primary: lg.type === 1, foreign: lg.type === 2, columns: r.columns });
  }
  return { indexes, hyperlinks };
}

// ------------------------------------------------------------------------------------------------ properties of the fields

type Props = Map<string, string | number | boolean>;

/** The properties kept with a table (`LvProp` of MSysObjects): the table's own and each field's, by field name. */
function readProperties(blob: unknown): { table: Props; fields: Map<string, Props> } {
  const out = { table: new Map() as Props, fields: new Map<string, Props>() };
  if (!blob || typeof blob !== 'object') return out;
  const b = blob as Bytes;
  if (b.length < 8 || b[0] !== 0x4d || b[1] !== 0x52) return out; // "MR2"
  const v = view(b);
  const names: string[] = [];
  let pos = 4;
  while (pos + 6 <= b.length) {
    const len = v.getUint32(pos, true);
    const type = v.getUint16(pos + 4, true);
    if (len < 6 || pos + len > b.length) break;
    if (type === 0x80) {
      for (let p = pos + 6; p < pos + len; ) {
        const l = v.getUint16(p, true);
        names.push(utf16(b, p + 2, l));
        p += 2 + l;
      }
    } else {
      let p = pos + 6;
      const nameBlock = v.getUint32(p, true);
      const label = nameBlock >= 6 ? utf16(b, p + 6, v.getUint16(p + 4, true)) : '';
      p += nameBlock;
      const props: Props = new Map();
      while (p + 8 <= pos + len) {
        const rl = v.getUint16(p, true);
        if (rl < 8) break;
        const kind = b[p + 3]!;
        const name = names[v.getUint16(p + 4, true)];
        const vl = v.getUint16(p + 6, true);
        const raw = b.subarray(p + 8, p + 8 + vl);
        let value: string | number | boolean | undefined;
        if (kind === 1) value = raw[0] !== 0;
        else if (kind === 2) value = raw[0];
        else if (kind === 3 && vl >= 2) value = view(raw).getInt16(0, true);
        else if (kind === 4 && vl >= 4) value = view(raw).getInt32(0, true);
        else if (kind === 10 || kind === 12) value = new TextDecoder('utf-16le').decode(raw).replace(/\0+$/, '');
        if (name !== undefined && value !== undefined) props.set(name, value);
        p += rl;
      }
      if (type === 0x00) out.table = props;
      else out.fields.set(label, props);
    }
    pos += len;
  }
  return out;
}

const FORMATS: Record<string, string> = {
  'general number': 'general',
  currency: 'currency',
  fixed: 'fixed',
  standard: 'standard',
  percent: 'percent',
  scientific: 'scientific',
  'short date': 'short',
  'medium date': 'medium',
  'long date': 'long',
  'short time': 'time',
  'medium time': 'time',
  'long time': 'time',
  'yes/no': 'yesno',
  'true/false': 'truefalse',
  'on/off': 'onoff',
  '>': 'upper',
  '<': 'lower',
};

/** The SQL of a default value written in Access (`"Lima"`, `0`, `True`, `Date()`); null when it is an expression that has no equivalent. */
function defaultValue(text: string, type: string): string | null {
  const t = text.trim().replace(/^=/, '').trim();
  if (!t) return '';
  if (/^"(?:[^"]|"")*"$/.test(t)) return `'${t.slice(1, -1).replace(/""/g, '"').replace(/'/g, "''")}'`;
  if (/^'.*'$/.test(t)) return t;
  if (/^(true|yes|on)$/i.test(t)) return '1';
  if (/^(false|no|off)$/i.test(t)) return '0';
  if (/^-?\d+(\.\d+)?$/.test(t)) return type === 'BOOLEAN' && t === '-1' ? '1' : t;
  if (/^(date|fecha)\(\)$/i.test(t)) return 'Date()';
  if (/^(now|ahora)\(\)$/i.test(t)) return type === 'DATE' ? 'Date()' : 'Now()';
  return null;
}

// ------------------------------------------------------------------------------------------------ queries

interface QRow {
  Attribute: number;
  Order: unknown;
  Name1: string | null;
  Name2: string | null;
  Expression: string | null;
  Flag: number | null;
}

const order = (r: QRow): number => (r.Order && typeof r.Order === 'object' && (r.Order as Bytes).length >= 4 ? view(r.Order as Bytes).getUint32(0, false) : 0);
const PARAM_TYPES: Record<number, string> = { 1: 'Bit', 2: 'Byte', 3: 'Short', 4: 'Long', 5: 'Currency', 6: 'IEEESingle', 7: 'IEEEDouble', 8: 'DateTime', 10: 'Text', 11: 'LongBinary', 12: 'LongText', 15: 'Guid' };
const name = (s: string): string => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) ? s : `[${s}]`);

/**
 * The SQL of a saved query, rebuilt from its rows in MSysQueries (Access keeps the parts of the query, not its text). Returns the kind of
 * query too. Throws when the query is of a kind that cannot be rebuilt.
 */
export function queryToSql(rows: QRow[]): { sql: string; kind: string } {
  const by = (a: number): QRow[] => rows.filter((r) => r.Attribute === a).sort((x, y) => order(x) - order(y));
  const one = (a: number): QRow | undefined => by(a)[0];
  const type = one(1)?.Flag ?? 1;
  const flags = one(3)?.Flag ?? 0;
  const tables = by(5);
  const render = (alias: string | null, table: string | null, sub: string | null): string => (sub ? `(${sub.trim()}) AS ${name(alias ?? 'T')}` : alias ? `${name(table ?? '')} AS ${name(alias)}` : name(table ?? ''));
  const ref = (r: QRow): string => (r.Name2 ?? r.Name1 ?? '').toLowerCase();

  // FROM: the joins make a chain, the first one written is the innermost
  const joins: { l: string; r: string; on: string[]; kind: number }[] = [];
  for (const j of by(7)) {
    const l = str(j.Name1);
    const r = str(j.Name2);
    const hit = joins.find((x) => x.l.toLowerCase() === l.toLowerCase() && x.r.toLowerCase() === r.toLowerCase());
    if (hit) hit.on.push(str(j.Expression));
    else joins.push({ l, r, on: [str(j.Expression)], kind: j.Flag ?? 1 });
  }
  const item = (alias: string): string => {
    const t = tables.find((x) => ref(x) === alias.toLowerCase());
    if (!t) throw new Error(`La combinación nombra una tabla que la consulta no tiene («${alias}»).`);
    return render(t.Name2, t.Name1, t.Name1 ? null : t.Expression);
  };
  let from = '';
  const used = new Set<string>();
  if (joins.length) {
    const pending = [...joins];
    from = item(pending[0]!.l);
    used.add(pending[0]!.l.toLowerCase());
    let n = 0;
    while (pending.length) {
      const k = pending.findIndex((j) => used.has(j.l.toLowerCase()) !== used.has(j.r.toLowerCase()));
      if (k < 0) throw new Error('Las combinaciones de la consulta no forman una cadena que se pueda reescribir.');
      const j = pending.splice(k, 1)[0]!;
      const flip = used.has(j.r.toLowerCase());
      const other = flip ? j.l : j.r;
      const kind = flip && j.kind !== 1 ? 5 - j.kind : j.kind;
      from = `${n++ ? `(${from})` : from} ${kind === 2 ? 'LEFT' : kind === 3 ? 'RIGHT' : 'INNER'} JOIN ${item(other)} ON ${j.on.join(' AND ')}`;
      used.add(other.toLowerCase());
    }
    const extra = tables.filter((t) => !used.has(ref(t)));
    if (extra.length) from = [from, ...extra.map((t) => render(t.Name2, t.Name1, t.Name1 ? null : t.Expression))].join(', ');
  } else from = tables.map((t) => render(t.Name2, t.Name1, t.Name1 ? null : t.Expression)).join(', ');

  const col = (r: QRow): string => `${str(r.Expression)}${r.Name1 ? ` AS ${name(r.Name1)}` : ''}`;
  const where = one(8)?.Expression;
  const groupBy = by(9).filter((r) => type !== 6 || r.Flag === 2);
  const having = one(10)?.Expression;
  const orderBy = by(11).map((r) => `${str(r.Expression)}${r.Name1 === 'd' ? ' DESC' : ''}`);
  const tail = (): string =>
    [where ? `WHERE ${where}` : '', groupBy.length ? `GROUP BY ${groupBy.map((r) => str(r.Expression)).join(', ')}` : '', having ? `HAVING ${having}` : '', orderBy.length ? `ORDER BY ${orderBy.join(', ')}` : '']
      .filter(Boolean)
      .join('\n');
  const parameters = by(2).length ? `PARAMETERS ${by(2).map((r) => `${str(r.Name1)} ${PARAM_TYPES[r.Flag ?? 10] ?? 'Text'}`).join(', ')};\n` : '';
  const head = (): string => {
    const limit = flags & 16 ? `TOP ${str(one(3)?.Name1)}${flags & 32 ? ' PERCENT' : ''} ` : '';
    return `${flags & 8 ? 'DISTINCTROW ' : flags & 2 ? 'DISTINCT ' : ''}${limit}`;
  };
  const owner = flags & 4 ? '\nWITH OWNERACCESS OPTION' : '';
  const lines = (...p: string[]): string => p.filter(Boolean).join('\n');

  if (type === 1 || type === 2) {
    const cols = by(6);
    const into = type === 2 ? ` INTO ${name(str(one(1)?.Name1))}` : '';
    return { sql: `${parameters}${lines(`SELECT ${head()}${cols.length ? cols.map(col).join(', ') : '*'}${into}`, `FROM ${from}`, tail())}${owner};`, kind: type === 2 ? 'creación de tabla' : 'selección' };
  }
  if (type === 3) {
    const cols = by(6);
    const target = name(str(one(1)?.Name1));
    const named = cols.length > 0 && cols.every((c) => c.Name2);
    return { sql: `${parameters}${lines(`INSERT INTO ${target}${named ? ` (${cols.map((c) => name(str(c.Name2))).join(', ')})` : ''}`, `SELECT ${head()}${cols.length ? cols.map((c) => str(c.Expression)).join(', ') : '*'}`, `FROM ${from}`, tail())}${owner};`, kind: 'datos anexados' };
  }
  if (type === 4) {
    const sets = by(6).map((c) => `${str(c.Name2)} = ${str(c.Expression)}`);
    return { sql: `${parameters}${lines(`UPDATE ${from}`, `SET ${sets.join(', ')}`, tail())}${owner};`, kind: 'actualización' };
  }
  if (type === 5) {
    const star = by(6)[0]?.Expression;
    return { sql: `${parameters}${lines(`DELETE ${star ?? '*'}`, `FROM ${from}`, tail())}${owner};`, kind: 'eliminación' };
  }
  if (type === 6) {
    const cells = by(6);
    const value = cells.find((r) => r.Flag === 0);
    const heads = cells.filter((r) => r.Flag === 2);
    const pivot = cells.find((r) => r.Flag === 1);
    if (!value || !pivot) throw new Error('La consulta de referencias cruzadas no tiene el valor o el encabezado de columna.');
    return { sql: `${parameters}${lines(`TRANSFORM ${col(value)}`, `SELECT ${head()}${heads.map(col).join(', ')}`, `FROM ${from}`, tail().replace(/\nORDER BY[\s\S]*$/, ''), orderBy.length ? `ORDER BY ${orderBy.join(', ')}` : '', `PIVOT ${str(pivot.Expression)}`)};`, kind: 'referencias cruzadas' };
  }
  if (type === 9) {
    // each part of the union is kept as text; the flag says whether the last one is joined with ALL
    const parts = tables.map((t) => str(t.Expression).trim());
    const distinct = ((one(3)?.Flag ?? 0) & 2) !== 0;
    return { sql: `${parameters}${lines(parts.join(`\n${distinct ? 'UNION' : 'UNION ALL'}\n`), orderBy.length ? `ORDER BY ${orderBy.join(', ')}` : '')};`, kind: 'unión' };
  }
  throw new Error(type === 7 ? 'es una consulta de definición de datos' : type === 8 ? 'es una consulta de paso a través (se ejecuta en otro servidor)' : `es de un tipo que no se reconoce (${type})`);
}

// ------------------------------------------------------------------------------------------------ the import

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const dateOnly = (d: Date): string => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const dateTime = (d: Date): string => `${dateOnly(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
const isMidnight = (d: Date): boolean => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;

interface MdbColumn {
  name: string;
  type: string;
  size: number;
  autoLong?: boolean;
  precision?: number;
  scale?: number;
}
interface MdbTable {
  getColumns(): MdbColumn[];
  getData(o?: { columns?: string[] }): Row[];
}
interface Reader {
  getTableNames(o?: { normalTables?: boolean; systemTables?: boolean; linkedTables?: boolean }): string[];
  getTable(name: string): MdbTable;
}

async function openReader(bytes: Uint8Array, password: string | undefined): Promise<Reader> {
  const g = globalThis as unknown as { Buffer?: unknown };
  if (!g.Buffer) g.Buffer = (await import('buffer/')).Buffer;
  const MDBReader = (await import('mdb-reader')).default;
  const Buf = g.Buffer as { from(b: Uint8Array): Buffer };
  try {
    return new MDBReader(Buf.from(bytes), password === undefined ? undefined : { password }) as unknown as Reader;
  } catch (e) {
    if (/password/i.test((e as Error).message)) throw new AccessPasswordError(password !== undefined && password !== '');
    throw new Error(`No se pudo leer el archivo de Access: ${(e as Error).message}`);
  }
}

const VERSIONS: Record<number, string> = { 0: 'Access 97 (Jet 3)', 1: 'Access 2000-2003 (Jet 4)', 2: 'Access 2007', 3: 'Access 2010', 4: 'Access 2013', 5: 'Access 2016 o posterior' };

interface Plan {
  name: string;
  cols: ColumnDef[];
  meta: Record<string, FieldMeta>;
  tableMeta: TableMeta;
  rows: unknown[][];
  extra: string[];
  indexes: { name: string; unique: boolean; names: string[]; columns: string }[];
}

/** Opens an Access file as a new Nova Base database (not saved: the caller names the file). */
export async function importAccess(SQL: SqlJsStatic, bytes: Uint8Array, opts: { password?: string } = {}): Promise<{ db: BaseDb; report: AccessReport }> {
  if (!isAccessFile(bytes)) throw new Error('El archivo no es una base de datos de Access.');
  const reader = await openReader(bytes, opts.password);
  const notes: string[] = [];
  const report: AccessReport = { format: VERSIONS[bytes[0x14]!] ?? 'Access', tables: [], queries: [], relations: [], left: [], notes };
  const sys = reader.getTable('MSysObjects').getData();
  const live = sys.filter((o) => !str(o.Name).startsWith('MSys') && !str(o.Name).startsWith('~') && (Number(o.Flags) & 0x80000000) === 0);
  const pageOf = new Map(sys.filter((o) => Number(o.Type) === 1).map((o) => [str(o.Name), Number(o.Id) & 0xffffff]));
  const propsOf = new Map(sys.filter((o) => Number(o.Type) === 1).map((o) => [str(o.Name), readProperties(o.LvProp)]));

  const db = BaseDb.open(SQL);
  const plans: Plan[] = [];
  const keep = new Map<string, string>(); // Access table name → name here
  let indexesRead = bytes[0x14] !== 0;
  if (!indexesRead) notes.push('Los índices y las claves de este archivo (Access 97) no se leyeron: las tablas llegan sin ellos.');

  for (const tname of reader.getTableNames()) {
    const table = reader.getTable(tname);
    const cols = table.getColumns();
    const def = indexesRead ? tableDefinition(bytes, pageOf.get(tname) ?? 0) : null;
    if (indexesRead && !def) notes.push(`No se pudieron leer los índices de «${tname}» (¿el archivo está cifrado?): llega sin claves ni índices.`);
    const props = propsOf.get(tname) ?? { table: new Map() as Props, fields: new Map<string, Props>() };
    const data = table.getData();

    const pkNames = def?.indexes.find((i) => i.primary)?.columns.map((c) => c.name) ?? [];
    const out: ColumnDef[] = [];
    const meta: Record<string, FieldMeta> = {};
    const conv: ((v: unknown) => unknown)[] = [];
    for (const c of cols) {
      const fp = props.fields.get(c.name) ?? new Map();
      const m: FieldMeta = {};
      const col = newColumn(c.name, 'TEXT');
      let kind: FieldKind | undefined;
      let f: (v: unknown) => unknown = (v) => (v === null || v === undefined ? null : v);
      const values = data.map((r) => r[c.name]);
      switch (c.type) {
        case 'boolean':
          col.type = 'BOOLEAN';
          f = (v) => (v === null || v === undefined ? null : v ? 1 : 0);
          break;
        case 'byte':
        case 'integer':
        case 'long':
          col.type = 'INTEGER';
          break;
        case 'bigint':
          col.type = 'INTEGER';
          f = (v) => (v === null || v === undefined ? null : typeof v === 'bigint' ? (v >= -(2n ** 53n) && v <= 2n ** 53n ? Number(v) : String(v)) : v);
          break;
        case 'currency':
          col.type = 'REAL';
          kind = 'currency';
          f = (v) => (v === null || v === undefined ? null : Number(v));
          break;
        case 'numeric':
          col.type = 'REAL';
          f = (v) => (v === null || v === undefined ? null : Number(v));
          break;
        case 'float':
          col.type = 'REAL';
          f = (v) => (v === null || v === undefined ? null : Number(Number(v).toPrecision(7)));
          break;
        case 'double':
          col.type = 'REAL';
          break;
        case 'datetime': {
          const dates = values.filter((v): v is Date => v instanceof Date);
          col.type = dates.length && dates.every(isMidnight) ? 'DATE' : 'DATETIME';
          const only = col.type === 'DATE';
          f = (v) => (v instanceof Date ? (only ? dateOnly(v) : dateTime(v)) : null);
          break;
        }
        case 'datetimextended':
        case 'repid':
          break;
        case 'text':
          break;
        case 'memo':
          kind = def?.hyperlinks.has(c.name) ? 'hyperlink' : 'memo';
          break;
        case 'complex': {
          kind = 'attachment';
          f = (v) => {
            if (!Array.isArray(v) || !v.length) return null;
            const list: { name: string; mime: string; size: number; data: string }[] = [];
            for (const a of v as { name?: string; type?: string; data?: Uint8Array }[]) {
              if (!a || typeof a !== 'object' || !a.data) continue;
              if (list.length >= MAX_ATTACHMENTS_PER_FIELD || a.data.length > MAX_ATTACHMENT_BYTES) {
                notes.push(`«${tname}.${c.name}»: el archivo adjunto «${str(a.name)}» no se importó (los adjuntos admiten hasta ${MAX_ATTACHMENTS_PER_FIELD} archivos de ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).`);
                continue;
              }
              let bin = '';
              for (let i = 0; i < a.data.length; i += 0x8000) bin += String.fromCharCode(...a.data.subarray(i, i + 0x8000));
              list.push({ name: str(a.name) || 'archivo', mime: mimeOf(str(a.name)), size: a.data.length, data: btoa(bin) });
            }
            return list.length ? JSON.stringify(list) : null;
          };
          break;
        }
        case 'ole':
        case 'binary': {
          const n = values.filter((v) => v !== null && v !== undefined).length;
          if (n) notes.push(`«${tname}.${c.name}» es un campo ${c.type === 'ole' ? 'de objeto OLE' : 'binario'}: sus ${n} valores no se importaron (el campo llega vacío).`);
          f = () => null;
          break;
        }
        default:
          notes.push(`«${tname}.${c.name}» es de un tipo que no se reconoce (${c.type}): llega como texto.`);
      }
      if (kind) m.kind = kind;
      if (kind === 'currency') m.format = 'currency';
      // key and autonumber
      if (pkNames.includes(c.name)) col.primaryKey = true;
      if (c.autoLong && c.type === 'long') col.autoIncrement = true;
      if (fp.get('Required') === true || (col.primaryKey && pkNames.length === 1)) col.notNull = true;
      const dv = fp.get('DefaultValue');
      if (typeof dv === 'string' && dv.trim()) {
        const sql = defaultValue(dv, col.type);
        if (sql === null) notes.push(`«${tname}.${c.name}»: el valor predeterminado ${dv} es una expresión sin equivalente; se dejó sin valor predeterminado.`);
        else if (sql) col.defaultValue = sql;
      }
      const desc = fp.get('Description');
      if (typeof desc === 'string' && desc) m.description = desc;
      const cap = fp.get('Caption');
      if (typeof cap === 'string' && cap) m.caption = cap;
      const fmt = fp.get('Format');
      if (typeof fmt === 'string' && fmt) {
        const mapped = FORMATS[fmt.toLowerCase()];
        if (mapped) m.format = mapped;
        else notes.push(`«${tname}.${c.name}»: el formato «${fmt}» no tiene equivalente; el campo se muestra sin formato.`);
      }
      const dp = fp.get('DecimalPlaces');
      if (typeof dp === 'number' && dp >= 0 && dp < 15) m.decimals = dp;
      const mask = fp.get('InputMask');
      if (typeof mask === 'string' && mask) m.inputMask = mask;
      const rule = fp.get('ValidationRule');
      if (typeof rule === 'string' && rule.trim()) {
        m.rule = rule.trim();
        const rt = fp.get('ValidationText');
        if (typeof rt === 'string' && rt) m.ruleText = rt;
      }
      const lookup = lookupOf(fp, tname, c.name, notes);
      if (lookup) m.lookup = lookup;
      out.push(col);
      conv.push(f);
      if (Object.keys(m).length) meta[c.name] = m;
    }

    // a table with an autonumber and no key: the autonumber is the key (its values never repeat)
    if (!out.some((c) => c.primaryKey)) {
      const auto = out.filter((c) => c.autoIncrement);
      if (auto.length === 1) auto[0]!.primaryKey = true;
    }
    const pks = out.filter((c) => c.primaryKey);
    for (const c of out) {
      if (c.autoIncrement && !(pks.length === 1 && pks[0] === c)) {
        c.autoIncrement = false;
        notes.push(`«${tname}.${c.name}» es un autonumérico que no es la clave de la tabla: los registros nuevos no se numeran solos.`);
      }
    }
    const tableMeta: TableMeta = { fields: meta };
    const td = props.table.get('Description');
    if (typeof td === 'string' && td) tableMeta.description = td;
    const tr = props.table.get('ValidationRule');
    if (typeof tr === 'string' && tr.trim()) {
      tableMeta.rule = tr.trim();
      const tt = props.table.get('ValidationText');
      if (typeof tt === 'string' && tt) tableMeta.ruleText = tt;
    }
    const target = uniqueName(tname, plans.map((p) => p.name));
    keep.set(tname, target);
    const indexes: Plan['indexes'] = [];
    for (const ix of def?.indexes ?? []) {
      if (ix.primary || ix.foreign || /^\.rD$|_[0-9A-F]{32}$/i.test(ix.name)) continue;
      indexes.push({ name: ix.name, unique: ix.unique, names: ix.columns.map((c) => c.name), columns: ix.columns.map((c) => `"${c.name.replace(/"/g, '""')}"${c.desc ? ' DESC' : ''}`).join(', ') });
    }
    plans.push({ name: target, cols: out, meta, tableMeta, rows: data.map((r) => cols.map((c, i) => conv[i]!(r[c.name]))), extra: [], indexes });
  }

  // relationships: they come as foreign keys of the child table
  let relations: Row[] = [];
  try {
    relations = reader.getTable('MSysRelationships').getData();
  } catch {
    notes.push('No se pudieron leer las relaciones del archivo.');
  }
  const groups = new Map<string, Row[]>();
  for (const r of relations) groups.set(str(r.szRelationship), [...(groups.get(str(r.szRelationship)) ?? []), r].sort((a, b) => Number(a.icolumn) - Number(b.icolumn)));
  for (const [rel, parts] of groups) {
    const first = parts[0]!;
    const child = keep.get(str(first.szObject));
    const parent = keep.get(str(first.szReferencedObject));
    const plan = plans.find((p) => p.name === child);
    const grbit = Number(first.grbit);
    if (!child || !parent || !plan) {
      report.relations.push({ name: rel, ok: false, note: 'una de sus tablas no es una tabla local' });
      continue;
    }
    if (grbit & 2) {
      report.relations.push({ name: rel, ok: false, note: 'no exige integridad referencial; se dejó sin relación' });
      continue;
    }
    const cc = parts.map((p) => str(p.szColumn));
    const pc = parts.map((p) => str(p.szReferencedColumn));
    const onDelete: RefAction = grbit & 0x1000 ? 'CASCADE' : 'RESTRICT';
    const onUpdate: RefAction = grbit & 0x100 ? 'CASCADE' : 'RESTRICT';
    if (cc.length === 1) {
      const col = plan.cols.find((c) => c.name === cc[0]);
      if (col) col.references = { table: parent, column: pc[0]!, onDelete, onUpdate };
    } else {
      const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
      plan.extra.push(`FOREIGN KEY (${cc.map(q).join(', ')}) REFERENCES ${q(parent)} (${pc.map(q).join(', ')}) ON DELETE ${onDelete} ON UPDATE ${onUpdate}`);
    }
    report.relations.push({ name: rel, ok: true });
    // SQLite wants the key that is pointed at to be the primary key or a unique index (Access has one even when this file's indexes could not be read)
    const owner = plans.find((p) => p.name === parent)!;
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
    const keyed = same(owner.cols.filter((c) => c.primaryKey).map((c) => c.name), pc) || owner.indexes.some((i) => i.unique && same(i.names, pc));
    if (!keyed) owner.indexes.push({ name: `clave_${rel}`, unique: true, names: pc, columns: pc.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ') });
  }

  // create the tables and load the data
  db.runTrusted('PRAGMA foreign_keys = OFF');
  for (const p of plans) {
    try {
      db.runTrusted(createTableSql(p.name, p.cols, p.extra));
    } catch (e) {
      notes.push(`La tabla «${p.name}» no se pudo crear: ${(e as Error).message}`);
      continue;
    }
    let n = 0;
    try {
      n = db.insertBulk(p.name, p.cols.map((c) => c.name), p.rows);
    } catch (e) {
      notes.push(`Los datos de «${p.name}» no se pudieron cargar: ${(e as Error).message}`);
    }
    report.tables.push({ name: p.name, rows: n, fields: p.cols.length });
    for (const ix of p.indexes) {
      // the names of the indexes are shared by the whole file here (they belong to a table in Access)
      const used = new Set(db.tableNames().flatMap((t) => db.indexes(t).map((i) => i.name.toLowerCase())));
      let nm = ix.name;
      if (used.has(nm.toLowerCase())) nm = `${p.name}_${ix.name}`;
      for (let k = 2; used.has(nm.toLowerCase()); k++) nm = `${p.name}_${ix.name}_${k}`;
      try {
        db.runTrusted(`CREATE ${ix.unique ? 'UNIQUE ' : ''}INDEX "${nm.replace(/"/g, '""')}" ON "${p.name.replace(/"/g, '""')}" (${ix.columns})`);
      } catch (e) {
        notes.push(`El índice «${ix.name}» de «${p.name}» no se pudo crear: ${/UNIQUE/i.test((e as Error).message) ? 'hay valores repetidos' : (e as Error).message}`);
      }
    }
    // properties (and the triggers of the validation rules)
    try {
      db.setMeta(p.name, p.tableMeta, false);
    } catch (e) {
      // a rule SQLite cannot enforce: bring the table without the rules, and say so
      for (const m of Object.values(p.tableMeta.fields)) {
        delete m.rule;
        delete m.ruleText;
      }
      delete p.tableMeta.rule;
      delete p.tableMeta.ruleText;
      notes.push(`Las reglas de validación de «${p.name}» no se pudieron traer (${(e as Error).message}).`);
      try {
        db.setMeta(p.name, p.tableMeta, false);
      } catch {
        /* nothing else to keep */
      }
    }
    p.rows.length = 0;
  }
  db.runTrusted('PRAGMA foreign_keys = ON');
  if (plans.some((p) => p.cols.some((c) => p.meta[c.name]?.kind === 'currency'))) notes.push('Los campos de moneda se muestran con el código USD (Access usa la moneda de Windows); el código se cambia en las propiedades de cada campo.');
  for (const o of db.orphanRows()) notes.push(`«${o.table}» tiene ${o.rows} registros que apuntan a un registro que no existe en «${o.parent}».`);

  // queries
  const qrows = new Map<number, QRow[]>();
  let all: QRow[] = [];
  try {
    all = reader.getTable('MSysQueries').getData() as unknown as QRow[];
  } catch {
    notes.push('No se pudieron leer las consultas del archivo.');
  }
  for (const r of all) {
    const id = Number((r as unknown as Row).ObjectId);
    qrows.set(id, [...(qrows.get(id) ?? []), r]);
  }
  const queryNames: string[] = [];
  for (const o of live.filter((x) => Number(x.Type) === 5)) {
    const nm = str(o.Name);
    const rows = qrows.get(Number(o.Id));
    if (!rows) {
      report.queries.push({ name: nm, kind: '?', ok: false, note: 'el archivo no guarda sus partes' });
      continue;
    }
    try {
      const { sql, kind } = queryToSql(rows);
      queryNames.push(nm);
      db.saveObject('query', nm, { mode: 'sql', sql, design: newDesign() });
      report.queries.push({ name: nm, kind, ok: true });
    } catch (e) {
      report.queries.push({ name: nm, kind: '?', ok: false, note: (e as Error).message });
    }
  }
  // does each query run here? (the ones that use other queries are checked once they are all in)
  for (const q of report.queries) {
    if (!q.ok) continue;
    const sql = db.getObject<{ sql: string }>('query', q.name)?.sql ?? '';
    const why = db.checkSql(sql);
    if (/\bForms\s*!|\bReports\s*!|\[Forms\]|\[Reports\]/i.test(sql)) q.note = 'se guardó, pero lee un control de un formulario o informe de Access (Forms!…): hay que cambiarlo por un parámetro [nombre]';
    else if (why) q.note = `se guardó, pero no se puede ejecutar: ${why}`;
  }

  // what is not carried over
  const left = new Map<string, string[]>();
  for (const o of live) {
    const k = OBJECT_KIND[Number(o.Type)];
    if (!k || Number(o.Type) === 5) continue;
    left.set(k, [...(left.get(k) ?? []), str(o.Name)]);
  }
  for (const [kind, names] of left) report.left.push({ kind, names });
  db.clearUndo();
  db.dirty = true;
  return { db, report };
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', html: 'text/html', json: 'application/json', xml: 'application/xml', zip: 'application/zip', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', mp3: 'audio/mpeg', mp4: 'video/mp4' };
const mimeOf = (file: string): string => MIME[(/\.([^.]+)$/.exec(file)?.[1] ?? '').toLowerCase()] ?? 'application/octet-stream';

function lookupOf(fp: Props, table: string, column: string, notes: string[]): Lookup | null {
  const control = fp.get('DisplayControl');
  if (control !== 111 && control !== 110) return null;
  const type = str(fp.get('RowSourceType')).toLowerCase();
  const source = str(fp.get('RowSource')).trim();
  const limit = fp.get('LimitToList') === true;
  if (!source) return null;
  if (type === 'value list') {
    const items = source.split(';').map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
    if (Number(fp.get('ColumnCount') ?? 1) > 1) {
      notes.push(`«${table}.${column}»: la lista de valores tiene varias columnas; se trajo solo la primera de cada par.`);
      return { kind: 'list', items: items.filter((_, i) => i % Number(fp.get('ColumnCount')) === 0), limit };
    }
    return { kind: 'list', items, limit };
  }
  if (type === 'table/query') {
    const m = /^SELECT\s+(.+?)\s+FROM\s+(\[[^\]]+\]|\w+)\s*(?:ORDER\s+BY\s+[^;]*)?;?$/is.exec(source);
    const bare = (s: string) => s.trim().replace(/^\[(.*)\]$/, '$1').replace(/^\w+\./, '').replace(/^\[(.*)\]$/, '$1');
    if (m && !/\b(where|join|group)\b/i.test(source)) {
      const cols = m[1]!.split(',').map(bare);
      const bound = Math.max(1, Number(fp.get('BoundColumn') ?? 1));
      const valueCol = cols[bound - 1] ?? cols[0]!;
      const displayCol = cols.find((c) => c !== valueCol) ?? valueCol;
      return { kind: 'table', table: bare(m[2]!), valueCol, displayCol, limit };
    }
    notes.push(`«${table}.${column}»: la lista desplegable usa una consulta (${source.slice(0, 60)}) que no se pudo traducir; el campo llega sin lista.`);
  }
  return null;
}
