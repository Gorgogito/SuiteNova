import { beforeAll, describe, expect, it } from 'vitest';
import { BaseDb, accessName, applyTemplate, buildAccessExport, loadSql } from './index';

let SQL: Awaited<ReturnType<typeof loadSql>>;
beforeAll(async () => {
  SQL = await loadSql();
});

describe('export to Access', () => {
  it('maps the types, keys, relations and values of a template', () => {
    const db = BaseDb.open(SQL);
    applyTemplate(db, 'invoicing');
    const x = buildAccessExport(db);
    const f = x.tables.find((t) => t.name === 'Facturas')!;
    expect(f.columns.map((c) => [c.name, c.type])).toEqual([['id', 'counter'], ['numero', 'text'], ['cliente', 'long'], ['fecha', 'text'], ['estado', 'text']]);
    expect(f.primaryKey).toEqual(['id']);
    expect(f.indexes).toEqual([{ name: 'UQ_Facturas_numero', columns: ['numero'], unique: true }]);
    expect(f.columns.find((c) => c.name === 'estado')!.def).toBe('"Pendiente"');
    expect(f.rows).toHaveLength(3);
    expect(x.tables.find((t) => t.name === 'Articulos')!.columns.find((c) => c.name === 'precio')!.type).toBe('currency');
    expect(x.relations.map((r) => [r.parent, r.child, r.cascadeDelete])).toEqual(expect.arrayContaining([['Clientes', 'Facturas', false], ['Facturas', 'Lineas', true]]));
    expect(x.queries.map((q) => q.name)).toEqual(['Total de cada factura']);
    expect(x.notes.join(' ')).toContain('formularios');
  });

  it('converts dates, yes/no, long text, binary and big numbers, and says what it left out', () => {
    const db = BaseDb.open(SQL);
    db.execute("CREATE TABLE \"Raros.x\" (id INTEGER PRIMARY KEY AUTOINCREMENT, nota TEXT, activo BOOLEAN DEFAULT 1, fecha DATETIME, dia DATE, foto BLOB, n INTEGER, t TEXT DEFAULT 'hola', m TEXT DEFAULT CURRENT_TIMESTAMP)");
    db.execute("INSERT INTO \"Raros.x\" (nota, activo, fecha, dia, n) VALUES ('uno', 0, '2025-03-04T10:20:30', '2025-03-04', 1), (NULL, 1, 'no es fecha', NULL, 99999999999)");
    db.execute("INSERT INTO \"Raros.x\" (nota) VALUES ('" + 'z'.repeat(300) + "')");
    const x = buildAccessExport(db);
    const t = x.tables[0]!;
    expect(t.name).toBe('Raros_x');
    expect(t.columns.map((c) => c.type)).toEqual(['counter', 'memo', 'yesno', 'date', 'date', 'binary', 'long', 'text', 'text']);
    expect(t.columns[8]!.def).toBe('Now()');
    expect(t.rows[0]!.slice(2, 5)).toEqual([false, '2025-03-04 10:20:30', '2025-03-04 00:00:00']);
    expect(t.rows[1]!.slice(2, 4)).toEqual([true, null]); // «no es fecha» cannot be a date
    expect(t.rows[1]![6]).toBeNull(); // does not fit a Long
    const notes = x.notes.join('\n');
    expect(notes).toContain('«Raros.x» se llama «Raros_x»');
    expect(notes).toContain('no es una fecha');
    expect(notes).toContain('no cabe en un número entero largo');
  });

  it('keeps the unique constraint of a field but not the key twice', () => {
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE T (a INTEGER PRIMARY KEY, b TEXT UNIQUE, c TEXT)');
    db.execute('CREATE INDEX t_c ON T (c)');
    const t = buildAccessExport(db).tables[0]!;
    expect(t.primaryKey).toEqual(['a']);
    expect(t.indexes.map((i) => [i.columns, i.unique]).sort()).toEqual([[['b'], true], [['c'], false]]);
  });

  it('cleans the names Access does not accept', () => {
    expect(accessName('a.b!c[d]`e')).toBe('a_b_c_d__e');
    expect(accessName('x'.repeat(80))).toHaveLength(64);
  });
});
