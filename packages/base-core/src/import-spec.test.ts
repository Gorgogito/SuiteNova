import { beforeAll, describe, expect, it } from 'vitest';
import { BaseDb, deleteImportSpec, listImportSpecs, loadSql, saveImportSpec, validateImportSpec } from './index';

let SQL: Awaited<ReturnType<typeof loadSql>>;
beforeAll(async () => {
  SQL = await loadSql();
});

describe('importing into a table that exists', () => {
  it('matches the fields by name, ignores the extra columns and converts the values', () => {
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE Pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente TEXT, importe REAL, fecha TEXT)');
    db.execute("INSERT INTO Pedidos (cliente, importe) VALUES ('A', 1)");
    const r = db.importRows('pedidos', [['Importe', 'CLIENTE', 'Otro'], ['10,5', 'B', 'x'], ['7', 'C', 'y']], { header: true, append: true });
    expect(r).toEqual({ table: 'Pedidos', rows: 2, ignored: ['Otro'] });
    expect(db.execute('SELECT cliente, importe FROM Pedidos ORDER BY id').rows).toEqual([['A', 1], ['B', 10.5], ['C', 7]]);
  });
  it('without a header row uses the order of the fields, leaving out the key', () => {
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE P (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT, b INTEGER)');
    db.importRows('P', [['x', '1'], ['y', '2']], { header: false, append: true });
    expect(db.execute('SELECT a, b FROM P').rows).toEqual([['x', 1], ['y', 2]]);
  });
  it('refuses a missing table or no matching field, and a bad value undoes everything', () => {
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE P (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT NOT NULL)');
    expect(() => db.importRows('Nada', [['a'], ['1']], { append: true })).toThrow(/No existe la tabla/);
    expect(() => db.importRows('P', [['zzz'], ['1']], { append: true })).toThrow(/Ningún campo/);
    expect(() => db.importRows('P', [['a'], ['ok'], ['']], { append: true })).toThrow(/NOT NULL/); // an empty value in a required field refuses the whole import
    expect(db.count('P')).toBe(0);
    expect(() => db.importRows('P', [['a'], ['ok']], { append: true })).not.toThrow();
    db.execute('CREATE TABLE U (id INTEGER PRIMARY KEY, a TEXT UNIQUE)');
    expect(() => db.importRows('U', [['id', 'a'], ['1', 'x'], ['2', 'x']], { append: true })).toThrow();
    expect(db.count('U')).toBe(0);
  });
});

describe('saved imports', () => {
  it('are saved, listed and deleted by name', () => {
    const db = BaseDb.open(SQL);
    saveImportSpec(db, ' Ventas mensuales ', { source: { kind: 'text', file: 'v.csv' }, delim: ';', header: true, table: 'Ventas', mode: 'append' });
    expect(listImportSpecs(db).map((x) => x.name)).toEqual(['Ventas mensuales']);
    expect(listImportSpecs(db)[0]!.spec.delim).toBe(';');
    deleteImportSpec(db, 'Ventas mensuales');
    expect(listImportSpecs(db)).toEqual([]);
    expect(() => saveImportSpec(db, '', { source: { kind: 'paste' }, table: 'T', mode: 'new' })).toThrow(/nombre/);
    expect(() => saveImportSpec(db, 'x', { source: { kind: 'paste' }, table: '', mode: 'new' })).toThrow(/destino/);
  });
  it('say what keeps them from running', () => {
    const db = BaseDb.open(SQL);
    expect(validateImportSpec(db, { source: { kind: 'text' }, table: 'Nada', mode: 'append' })[0]).toContain('ya no existe');
    expect(validateImportSpec(db, { source: { kind: 'text' }, table: 'Nada', mode: 'new' })).toEqual([]);
    expect(validateImportSpec(db, { source: { kind: 'db' }, table: '', mode: 'new', tables: [] })[0]).toContain('tablas');
  });
});
