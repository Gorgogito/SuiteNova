import { BaseDb, parseCsv, parseJson, type ImportSpec } from '@suitenova/base-core';

/** Runs the steps of a saved import. Returns what to tell the person. */
export function runImportSpec(db: BaseDb, spec: ImportSpec, from: { data: Uint8Array | null; text?: string }): string {
  const s = spec.source;
  if (s.kind === 'db') {
    if (!from.data) throw new Error('Falta el archivo.');
    const r = db.importDatabase(from.data, spec.tables ?? [], { data: spec.data !== false });
    return `Se importaron ${r.tables.length} tablas y ${r.rows} registros.`;
  }
  let rows: string[][];
  if (s.kind === 'json') {
    if (!from.data) throw new Error('Falta el archivo.');
    const j = parseJson(new TextDecoder('utf-8').decode(from.data));
    rows = [j.columns, ...j.rows];
  } else {
    const text = s.kind === 'paste' ? from.text : from.data ? new TextDecoder('utf-8').decode(from.data) : undefined;
    if (!text?.trim()) throw new Error(s.kind === 'paste' ? 'El portapapeles no tiene texto.' : 'Falta el archivo.');
    rows = parseCsv(text, spec.delim || undefined);
  }
  const r = db.importRows(spec.table, rows, { header: spec.header !== false, append: spec.mode === 'append' });
  const ignored = 'ignored' in r && r.ignored?.length ? ` No se usaron las columnas: ${r.ignored.join(', ')}.` : '';
  return spec.mode === 'append' ? `Se anexaron ${r.rows} registros a «${r.table}».${ignored}` : `Se importaron ${r.rows} registros en «${r.table}».`;
}
