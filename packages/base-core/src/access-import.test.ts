import { existsSync, readFileSync } from 'node:fs';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { AccessPasswordError, importAccess, isAccessFile, queryToSql } from './access-import';
import { BaseDb } from './db';

/** A row of MSysQueries as Access writes it. */
const row = (Attribute: number, order: number, Name1: string | null, Name2: string | null, Expression: string | null, Flag: number | null) => ({
  Attribute,
  Order: new Uint8Array([0, 0, 0, order]),
  Name1,
  Name2,
  Expression,
  Flag,
});
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('the SQL of a query rebuilt from the parts Access keeps', () => {
  it('a selection with where and order', () => {
    const q = queryToSql([row(0, 1, null, null, null, 0), row(255, 1, null, null, null, null), row(6, 1, null, null, 'Nombre', 0), row(6, 2, null, null, 'Ciudad', 0), row(5, 1, 'Clientes', null, null, null), row(8, 1, null, null, 'Activo=True', null), row(11, 1, null, null, 'Nombre', null)]);
    expect(q.kind).toBe('selección');
    expect(norm(q.sql)).toBe('SELECT Nombre, Ciudad FROM Clientes WHERE Activo=True ORDER BY Nombre;');
  });

  it('joins make a chain with parentheses, the first one written is the innermost', () => {
    const q = queryToSql([
      row(6, 1, null, null, 'c.Nombre', 0),
      row(6, 2, null, null, 'p.Num', 0),
      row(6, 3, null, null, 'l.Producto', 0),
      row(7, 1, 'c', 'p', 'c.Id=p.Cliente', 1),
      row(7, 2, 'p', 'l', 'p.Num=l.Pedido', 2),
      row(5, 1, 'Clientes', 'c', null, null),
      row(5, 2, 'Pedidos', 'p', null, null),
      row(5, 3, 'Lineas', 'l', null, null),
    ]);
    expect(norm(q.sql)).toBe('SELECT c.Nombre, p.Num, l.Producto FROM (Clientes AS c INNER JOIN Pedidos AS p ON c.Id=p.Cliente) LEFT JOIN Lineas AS l ON p.Num=l.Pedido;');
  });

  it('two conditions between the same tables are one join with AND', () => {
    const q = queryToSql([row(6, 1, null, null, 'd.Nota', 0), row(7, 1, 'l', 'd', 'l.Pedido=d.Pedido', 2), row(7, 2, 'l', 'd', 'l.Linea=d.Linea', 2), row(5, 1, 'Lineas', 'l', null, null), row(5, 2, 'Detalle', 'd', null, null)]);
    expect(norm(q.sql)).toBe('SELECT d.Nota FROM Lineas AS l LEFT JOIN Detalle AS d ON l.Pedido=d.Pedido AND l.Linea=d.Linea;');
  });

  it('a join written the other way round keeps its meaning', () => {
    const q = queryToSql([row(6, 1, null, null, 'a.X', 0), row(7, 1, 'a', 'b', 'a.Id=b.Id', 2), row(7, 2, 'c', 'b', 'c.Id=b.Id', 2), row(5, 1, 'A', 'a', null, null), row(5, 2, 'B', 'b', null, null), row(5, 3, 'C', 'c', null, null)]);
    // c is on the left of the second join and not yet in the chain: it joins as the right one of a RIGHT join
    expect(norm(q.sql)).toBe('SELECT a.X FROM (A AS a LEFT JOIN B AS b ON a.Id=b.Id) RIGHT JOIN C AS c ON c.Id=b.Id;');
  });

  it('parameters, TOP, DISTINCT, group by and having', () => {
    const q = queryToSql([row(2, 1, '[Desde]', null, null, 8), row(2, 2, '[Ciu]', null, null, 10), row(6, 1, null, null, 'Ciudad', 0), row(6, 2, 'N', null, 'Count(*)', 0), row(5, 1, 'Clientes', null, null, null), row(9, 1, null, null, 'Ciudad', 0), row(10, 1, null, null, 'Count(*)>1', null), row(11, 1, 'd', null, 'Count(*)', null), row(3, 1, '5', null, null, 18)]);
    expect(norm(q.sql)).toBe('PARAMETERS [Desde] DateTime, [Ciu] Text; SELECT DISTINCT TOP 5 Ciudad, Count(*) AS N FROM Clientes GROUP BY Ciudad HAVING Count(*)>1 ORDER BY Count(*) DESC;');
  });

  it('TOP PERCENT, DISTINCTROW and the names that need brackets', () => {
    expect(norm(queryToSql([row(6, 1, null, null, 'Nombre', 0), row(5, 1, 'Clientes', null, null, null), row(3, 1, '50', null, null, 48)]).sql)).toBe('SELECT TOP 50 PERCENT Nombre FROM Clientes;');
    expect(norm(queryToSql([row(6, 1, null, null, 'Nombre', 0), row(5, 1, 'Clientes', null, null, null), row(3, 1, null, null, null, 8)]).sql)).toBe('SELECT DISTINCTROW Nombre FROM Clientes;');
    expect(norm(queryToSql([row(6, 1, 'Nombre del cliente', null, 'Nombre', 0), row(5, 1, 'Con espacios', null, null, null)]).sql)).toBe('SELECT Nombre AS [Nombre del cliente] FROM [Con espacios];');
  });

  it('no columns is SELECT *; tables without a join are a list', () => {
    expect(norm(queryToSql([row(5, 1, 'Clientes', 'c', null, null), row(5, 2, 'Pedidos', 'p', null, null), row(8, 1, null, null, 'c.Id=p.Cliente', null)]).sql)).toBe('SELECT * FROM Clientes AS c, Pedidos AS p WHERE c.Id=p.Cliente;');
  });

  it('a crosstab', () => {
    const q = queryToSql([row(1, 1, null, null, null, 6), row(6, 1, null, null, 'Sum(Importe)', 0), row(6, 2, null, null, 'Cliente', 2), row(5, 1, 'Pedidos', null, null, null), row(9, 1, null, null, 'Cliente', 2), row(9, 2, null, null, 'Year(Fecha)', 1), row(6, 3, null, null, 'Year(Fecha)', 1)]);
    expect(q.kind).toBe('referencias cruzadas');
    expect(norm(q.sql)).toBe('TRANSFORM Sum(Importe) SELECT Cliente FROM Pedidos GROUP BY Cliente PIVOT Year(Fecha);');
  });

  it('update with a join, delete, append and make table', () => {
    expect(norm(queryToSql([row(1, 1, null, null, null, 4), row(7, 1, 'Clientes', 'Pedidos', 'Clientes.Id=Pedidos.Cliente', 1), row(5, 1, 'Clientes', null, null, null), row(5, 2, 'Pedidos', null, null, null), row(6, 1, null, 'Clientes.Saldo', 'Clientes.Saldo - Pedidos.Importe', 0), row(8, 1, null, null, 'Pedidos.Num=1', null)]).sql)).toBe(
      'UPDATE Clientes INNER JOIN Pedidos ON Clientes.Id=Pedidos.Cliente SET Clientes.Saldo = Clientes.Saldo - Pedidos.Importe WHERE Pedidos.Num=1;',
    );
    expect(norm(queryToSql([row(1, 1, null, null, null, 5), row(5, 1, 'Pedidos', null, null, null), row(8, 1, null, null, 'Importe<1', null)]).sql)).toBe('DELETE * FROM Pedidos WHERE Importe<1;');
    expect(norm(queryToSql([row(1, 1, 'Vacia', null, null, 3), row(6, 1, null, 'A', 'Left(Nombre,5)', 0), row(5, 1, 'Clientes', null, null, null)]).sql)).toBe('INSERT INTO Vacia (A) SELECT Left(Nombre,5) FROM Clientes;');
    expect(norm(queryToSql([row(1, 1, 'Copia', null, null, 2), row(6, 1, null, null, 'Nombre', 0), row(5, 1, 'Clientes', null, null, null), row(8, 1, null, null, 'Saldo>0', null)]).sql)).toBe('SELECT Nombre INTO Copia FROM Clientes WHERE Saldo>0;');
  });

  it('a union: the parts are kept as text and the flag says ALL or not', () => {
    const all = queryToSql([row(5, 1, null, 'X7YZ_____1', 'SELECT Nombre FROM Clientes ', null), row(1, 1, null, null, null, 9), row(5, 2, null, 'X7YZ_____2', 'SELECT Producto FROM Lineas', null), row(3, 1, null, null, null, 1)]);
    expect(all.kind).toBe('unión');
    expect(norm(all.sql)).toBe('SELECT Nombre FROM Clientes UNION ALL SELECT Producto FROM Lineas;');
    expect(norm(queryToSql([row(5, 1, null, 'X7YZ_____1', 'SELECT A FROM T', null), row(1, 1, null, null, null, 9), row(5, 2, null, 'X7YZ_____2', 'SELECT B FROM U', null), row(11, 1, null, null, '1', null), row(3, 1, null, null, null, 3)]).sql)).toBe('SELECT A FROM T UNION SELECT B FROM U ORDER BY 1;');
  });

  it('a subquery in FROM, and WITH OWNERACCESS OPTION', () => {
    expect(norm(queryToSql([row(6, 1, null, null, 't.Ciudad', 0), row(5, 1, null, 't', 'SELECT Ciudad FROM Clientes', null)]).sql)).toBe('SELECT t.Ciudad FROM (SELECT Ciudad FROM Clientes) AS t;');
    expect(norm(queryToSql([row(6, 1, null, null, 'Nombre', 0), row(5, 1, 'Clientes', null, null, null), row(3, 1, null, null, null, 4)]).sql)).toBe('SELECT Nombre FROM Clientes WITH OWNERACCESS OPTION;');
  });

  it('says what it cannot rebuild', () => {
    expect(() => queryToSql([row(1, 1, null, null, null, 7), row(5, 1, 'X', null, null, null)])).toThrow(/definición de datos/);
    expect(() => queryToSql([row(1, 1, null, null, null, 8), row(5, 1, 'X', null, null, null)])).toThrow(/paso a través/);
    expect(() => queryToSql([row(6, 1, null, null, 'a', 0), row(7, 1, 'x', 'y', 'x.A=y.A', 1), row(5, 1, 'X', 'x', null, null)])).toThrow(/tabla que la consulta no tiene/);
  });
});

describe('what is an Access file', () => {
  it('is known by the start of the file', () => {
    const head = (s: string) => {
      const b = new Uint8Array(64);
      b.set([0, 1, 0, 0], 0);
      b.set(new TextEncoder().encode(s), 4);
      return b;
    };
    expect(isAccessFile(head('Standard ACE DB'))).toBe(true);
    expect(isAccessFile(head('Standard Jet DB'))).toBe(true);
    expect(isAccessFile(new TextEncoder().encode('SQLite format 3\0' + ' '.repeat(40)))).toBe(false);
    expect(isAccessFile(new Uint8Array(8))).toBe(false);
  });

  it('a file of another kind is refused', async () => {
    const SQL = await initSqlJs();
    await expect(importAccess(SQL, new TextEncoder().encode('no es de Access, ni de lejos, ni nada que se le parezca'))).rejects.toThrow(/no es una base de datos de Access/);
  });
});

// The samples are made with Access itself and are not kept in the repository: ACCESS_SAMPLES=<folder> runs these (rica.accdb, jet4.mdb, pwd.accdb, adj.accdb).
const samples = process.env.ACCESS_SAMPLES;
const have = (f: string) => !!samples && existsSync(`${samples}/${f}`);
const read = (f: string) => new Uint8Array(readFileSync(`${samples}/${f}`));

describe.skipIf(!have('rica.accdb'))('an Access file made by Access 16', () => {
  it('brings tables, types, keys, indexes, relationships, properties and queries', async () => {
    const SQL = await initSqlJs();
    const { db, report } = await importAccess(SQL, read('rica.accdb'));
    expect(report.format).toBe('Access 2007');
    expect(report.tables.map((t) => t.name).sort()).toEqual(['Clientes', 'Con espacios', 'Detalle', 'Lineas', 'Otros', 'Pedidos', 'Vacia']);
    const cols = (t: string) => Object.fromEntries(db.columns(t).map((c) => [c.name, c]));
    const c = cols('Clientes');
    expect([c.Id!.type, c.Id!.primaryKey, c.Id!.autoIncrement]).toEqual(['INTEGER', true, true]);
    expect(c.Nombre!.notNull).toBe(true);
    expect(c.Activo!.type).toBe('BOOLEAN');
    expect(c.Saldo!.type).toBe('REAL');
    expect(c.Ciudad!.defaultValue).toBe("'Lima'");
    expect(cols('Lineas').Pedido!.primaryKey && cols('Lineas').Linea!.primaryKey).toBe(true);
    const meta = db.getMeta('Clientes');
    expect(meta.description).toBe('Clientes de la tienda');
    expect(meta.rule).toBe('[Alta] Is Not Null');
    expect(meta.fields.Nombre).toEqual({ description: 'Nombre completo', caption: 'Nombre y apellido' });
    expect(meta.fields.Saldo).toMatchObject({ kind: 'currency', format: 'currency', decimals: 2, rule: '>=-1000', ruleText: 'Saldo muy bajo' });
    expect(meta.fields.Notas!.kind).toBe('memo');
    expect(meta.fields.Web!.kind).toBe('hyperlink');
    expect(meta.fields.Adj!.kind).toBe('attachment');
    expect(db.getMeta('Pedidos').fields.Cliente!.lookup).toEqual({ kind: 'table', table: 'Clientes', valueCol: 'Id', displayCol: 'Nombre', limit: false });
    expect(db.getMeta('Lineas').fields.Producto!.lookup).toEqual({ kind: 'list', items: ['Lápiz', 'Cuaderno', 'Regla'], limit: true });
    expect(db.indexes('Clientes').filter((i) => !i.auto).map((i) => [i.name, i.unique, i.columns])).toEqual(expect.arrayContaining([['ixDni', true, ['Dni']], ['ixCiudad', false, ['Ciudad', 'Nombre']]]));
    expect(db.relations().map((r) => [r.child, r.parent, r.childCols.length, r.onDelete, r.onUpdate]).sort()).toEqual([
      ['Detalle', 'Lineas', 2, 'RESTRICT', 'CASCADE'],
      ['Lineas', 'Pedidos', 1, 'RESTRICT', 'RESTRICT'],
      ['Pedidos', 'Clientes', 1, 'CASCADE', 'RESTRICT'],
    ]);
    expect(db.execute('SELECT Nombre, Alta, Activo, Saldo FROM Clientes ORDER BY Id').rows).toEqual([
      ['Ana Pérez', '2025-03-14 00:00:00', 1, 1234.5],
      ['Luis Gómez', '2026-01-02 10:20:30', 0, -20],
    ]);
    // the saved queries run, also the ones that use another query
    expect(db.execute(db.getObject<{ sql: string }>('query', 'TotalPorCliente')!.sql).rows).toEqual([['Ana Pérez', 99.9], ['Luis Gómez', 250]]);
    expect(db.execute(db.getObject<{ sql: string }>('query', 'SobreConsulta')!.sql).rows).toEqual([['Ana Pérez', 'Lima']]);
    expect(report.queries.filter((q) => q.note).map((q) => q.name)).toEqual(['Pasada']);
    // the rule of the field is enforced by the database
    expect(() => db.execute("INSERT INTO Clientes (Nombre, Saldo, Alta) VALUES ('X', -5000, '2026-01-01')")).toThrow(/Saldo muy bajo/);
    // a key that is pointed at: the relationship holds
    expect(() => db.execute('DELETE FROM Lineas WHERE Pedido = 1 AND Linea = 2')).toThrow();
    expect(db.orphanRows()).toEqual([]);
  });

  it('a .mdb of Access 2000 opens the same way', async () => {
    if (!have('jet4.mdb')) return;
    const SQL = await initSqlJs();
    const { db, report } = await importAccess(SQL, read('jet4.mdb'));
    expect(report.format).toMatch(/Jet 4/);
    expect(db.execute('SELECT Nombre, Saldo FROM Personas').rows).toEqual([['Ñandú Pérez', 12.5]]);
    expect(db.indexes('Personas').some((i) => i.name === 'ixNombre')).toBe(true);
    expect(db.relations()).toHaveLength(1);
  });

  it('a password: asked for, refused when wrong, and the data comes with the right one', async () => {
    if (!have('pwd.accdb')) return;
    const SQL = await initSqlJs();
    await expect(importAccess(SQL, read('pwd.accdb'))).rejects.toBeInstanceOf(AccessPasswordError);
    await expect(importAccess(SQL, read('pwd.accdb'), { password: 'mala' })).rejects.toMatchObject({ wrong: true });
    const { db, report } = await importAccess(SQL, read('pwd.accdb'), { password: 'abc123' });
    expect(db.execute('SELECT Nombre FROM Personas').rows).toEqual([['Ñandú Pérez']]);
    // the pages of the table definitions are encrypted: no indexes, said so
    expect(report.notes.some((n) => /índices/.test(n))).toBe(true);
    expect(db.columns('Personas').find((c) => c.primaryKey)?.name).toBe('Id');
  });

  it('attachments and a table of 65 536 records', async () => {
    if (!have('adj.accdb')) return;
    const SQL = await initSqlJs();
    const { db } = await importAccess(SQL, read('adj.accdb'));
    const files = JSON.parse(String(db.execute('SELECT Archivos FROM Docs').rows[0]![0])) as { name: string; mime: string }[];
    expect(files.map((f) => [f.name, f.mime])).toEqual([['a.txt', 'text/plain']]);
    expect(db.rowCount('Grande')).toBe(65536);
    // the file saves as SQLite and opens again
    const again = BaseDb.open(SQL, db.export());
    expect(again.rowCount('Grande')).toBe(65536);
  });
});
