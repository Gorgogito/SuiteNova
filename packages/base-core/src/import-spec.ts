import type { BaseDb } from './db';

/** The steps of an import that can be run again (Access's «Importaciones guardadas»). */
export interface ImportSpec {
  /** Where the data comes from: a text file (CSV, TSV, TXT), a JSON file, the clipboard, or another database. */
  source: { kind: 'text' | 'json' | 'paste' | 'db'; /** file name */ file?: string; /** where it was, in the desktop application */ path?: string };
  /** Text files: separator (empty = automatic) and whether the first row has the field names. */
  delim?: string;
  header?: boolean;
  /** The table the records go to. */
  table: string;
  /** `new` makes a table (with a free name when it exists), `append` adds to the one that exists. */
  mode: 'new' | 'append';
  /** Another database: the tables to bring and whether the data comes too. */
  tables?: string[];
  data?: boolean;
  /** When it was last run (ISO). */
  last?: string;
}

export function listImportSpecs(db: BaseDb): { name: string; spec: ImportSpec }[] {
  return db.objects('importspec').map((name) => ({ name, spec: db.getObject<ImportSpec>('importspec', name)! }));
}
export function saveImportSpec(db: BaseDb, name: string, spec: ImportSpec): void {
  const n = name.trim();
  if (!n) throw new Error('La importación guardada necesita un nombre.');
  if (!spec.table.trim() && spec.source.kind !== 'db') throw new Error('Indique la tabla de destino.');
  db.saveObject('importspec', n, spec);
}
export function deleteImportSpec(db: BaseDb, name: string): void {
  db.deleteObject('importspec', name);
}
/** Problems that keep a saved import from running as it is. */
export function validateImportSpec(db: BaseDb, spec: ImportSpec): string[] {
  const out: string[] = [];
  if (spec.mode === 'append' && spec.source.kind !== 'db' && !db.tableNames().some((n) => n.toLowerCase() === spec.table.toLowerCase())) out.push(`La tabla «${spec.table}» ya no existe: no hay donde anexar los registros.`);
  if (spec.source.kind === 'db' && !spec.tables?.length) out.push('No tiene tablas que importar.');
  return out;
}
