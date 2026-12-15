import { beforeAll, describe, expect, it } from 'vitest';
import { BaseDb, evalExpr, loadSql, newColumn, translateAccessSql } from './index';

let db: BaseDb;
beforeAll(async () => {
  db = BaseDb.open(await loadSql());
  db.execute('CREATE TABLE Pedidos (Num COUNTER PRIMARY KEY, Cliente TEXT(40), Fecha DATETIME, Importe DOUBLE, Activo YESNO, Nota MEMO, Total CURRENCY)');
  db.execute("INSERT INTO Pedidos (Cliente, Fecha, Importe, Activo) VALUES ('Ana', #2/10/2026#, 99.9, True), ('Luis', #2026-05-20 15:30#, 250, False)");
});

const one = (sql: string, params?: Record<string, unknown>) => db.execute(sql, 100, params).rows[0]?.[0];
const col = (sql: string) => db.execute(sql).rows.map((r) => r[0]);

describe('Access SQL: what gave a wrong answer without a word', () => {
  it('joins text with &, with the precedence of Access', () => {
    expect(one("SELECT Cliente & ' S.A.' FROM Pedidos")).toBe('Ana S.A.');
    expect(one('SELECT "a" & Cliente FROM Pedidos')).toBe('aAna');
    expect(one("SELECT 'n' & Num + 1 & '!' FROM Pedidos")).toBe('n2!');
    expect(one("SELECT 'x' & Null")).toBe('x');
    expect(one("SELECT 'a&b'")).toBe('a&b');
  });
  it('matches the wildcards of Access', () => {
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente Like 'a*'")).toEqual(['Ana']);
    expect(col('SELECT Cliente FROM Pedidos WHERE Cliente Not Like "A*"')).toEqual(['Luis']);
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente Like '*' & 'ui' & '*' AND Num > 0")).toEqual(['Luis']);
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente Like 'An?'")).toEqual(['Ana']);
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente LIKE 'An%'")).toEqual(['Ana']);
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente Like '[A-C]*'")).toEqual(['Ana']);
  });
  it('formats dates and reads today in the time of the computer', () => {
    expect(one("SELECT Format(Fecha,'yyyy-mm') FROM Pedidos")).toBe('2026-02');
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    expect(one('SELECT Date()')).toBe(today);
    expect(String(one('SELECT Now()')).startsWith(today)).toBe(true);
    db.createTable('Hoy', [newColumn('a', 'INTEGER'), { ...newColumn('f', 'DATE'), defaultValue: 'Date()' }]);
    db.execute('INSERT INTO Hoy (a) VALUES (1)');
    expect(one('SELECT f FROM Hoy')).toBe(today);
  });
  it('divides with decimals and compares text without case', () => {
    expect(one('SELECT 7/2')).toBe(3.5);
    expect(one('SELECT Num/4 FROM Pedidos')).toBe(0.25);
    expect(db.execute('SELECT Num/4 FROM Pedidos').columns).toEqual(['Num/4']);
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente = 'ana'")).toEqual(['Ana']);
    expect(one("SELECT InStr(Cliente,'N') FROM Pedidos")).toBe(2);
  });
  it('keeps the Access types of CREATE TABLE', () => {
    expect(db.columns('Pedidos').map((c) => c.type)).toEqual(['INTEGER', 'TEXT', 'DATETIME', 'REAL', 'BOOLEAN', 'TEXT', 'REAL']);
    expect(db.columns('Pedidos')[0]!.autoIncrement).toBe(true);
    expect(db.getMeta('Pedidos').fields.Nota?.kind).toBe('memo');
    expect(db.getMeta('Pedidos').fields.Total?.kind).toBe('currency');
  });
});

describe('Access SQL: what gave an error', () => {
  it('has the functions', () => {
    const r = db.execute(
      "SELECT Nz(Nota,'-'), Year(Fecha), Month(Fecha), Day(Fecha), DateAdd('d',3,Fecha), DateDiff('d',Fecha,#3/1/2026#), DatePart('q',Fecha), Left(Cliente,2), Right(Cliente,2), Mid(Cliente,2,1), Len(Cliente), UCase(Cliente), Int(Importe), Val('12a'), CStr(Num), CLng(Importe), IsNull(Nota), Switch(Num=1,'u',True,'o'), IIf(Importe>100,1,0) FROM Pedidos",
    );
    expect(r.rows[0]).toEqual(['-', 2026, 2, 10, '2026-02-13', 19, 1, 'An', 'na', 'n', 3, 'ANA', 99, 12, '1', 100, 1, 'u', 0]);
  });
  it('has the operators, TOP, dates, DISTINCTROW and DELETE *', () => {
    expect(db.execute('SELECT 7 Mod 2, 7\\2, 2^3').rows[0]).toEqual([1, 3, 8]);
    expect(col('SELECT TOP 1 Cliente FROM Pedidos ORDER BY Importe DESC;')).toEqual(['Luis']);
    expect(col('SELECT TOP 50 PERCENT Cliente FROM Pedidos ORDER BY Importe')).toEqual(['Ana']);
    expect(col('SELECT Cliente FROM Pedidos WHERE Fecha > #3/1/2026#')).toEqual(['Luis']);
    expect(col('SELECT DISTINCTROW Cliente FROM Pedidos')).toHaveLength(2);
    expect(db.execute('DELETE * FROM Pedidos WHERE Num = 99').changes).toBe(0);
  });
  it('has the aggregates and the domain functions', () => {
    expect(db.execute('SELECT First(Cliente), Last(Cliente), StDev(Importe) > 100 FROM Pedidos').rows[0]).toEqual(['Ana', 'Luis', 1]);
    expect(db.execute("SELECT DLookup('Cliente','Pedidos','Num=2'), DCount('*','Pedidos'), DSum('Importe','Pedidos',\"Cliente Like 'A*'\"), DMax('Num','Pedidos','Num>9')").rows[0]).toEqual(['Luis', 2, 99.9, null]);
  });
  it('takes PARAMETERS by name', () => {
    expect(translateAccessSql('PARAMETERS [Desde] DateTime; SELECT * FROM t WHERE f >= [Desde]').sql).toContain('f >= :Desde');
    expect(col('PARAMETERS [Fecha desde] DateTime; SELECT Cliente FROM Pedidos WHERE Fecha>=[Fecha desde]')).toEqual([]);
    expect(one('PARAMETERS Minimo Currency; SELECT Cliente FROM Pedidos WHERE Importe > Minimo', { Minimo: 100 })).toBe('Luis');
  });
  it('runs a crosstab written with TRANSFORM', () => {
    const r = db.execute('TRANSFORM Sum(Importe) SELECT Cliente FROM Pedidos GROUP BY Cliente PIVOT Year(Fecha);');
    expect(r.columns).toEqual(['Cliente', '2026']);
    expect(r.rows).toEqual([['Ana', 99.9], ['Luis', 250]]);
  });
  it('updates through an inner join', () => {
    db.execute('CREATE TABLE Clientes (Nombre TEXT, Extra DOUBLE)');
    db.execute("INSERT INTO Clientes VALUES ('Ana', 5)");
    expect(db.execute('UPDATE Pedidos AS p INNER JOIN Clientes AS c ON p.Cliente = c.Nombre SET p.Total = p.Importe + c.Extra WHERE c.Extra > 0').changes).toBe(1);
    expect(one("SELECT Total FROM Pedidos WHERE Cliente = 'Ana'")).toBeCloseTo(104.9);
  });
  it('leaves alone what SQLite already understands', () => {
    for (const s of [
      'SELECT "a"."b", c FROM "t" AS "a" WHERE "a"."b" IN (1, 2) ORDER BY 1 LIMIT 3',
      "SELECT * FROM t WHERE x LIKE '%a\\_%' ESCAPE '\\' AND y BETWEEN 1 AND 2",
      'CREATE TRIGGER x AFTER INSERT ON t BEGIN UPDATE t SET a = 7/2; END',
      'INSERT INTO t (a, b) VALUES (1, -2.5); SELECT count(*) FROM t',
    ]) expect(translateAccessSql(s).sql).toBe(s);
  });
});

describe('expressions of forms and reports', () => {
  it('have the same functions, Like and Mod', () => {
    const row = { Fecha: '2026-02-10', Nombre: 'Ana', N: 7 };
    const ev = (e: string) => evalExpr(e, { row });
    expect(ev('Format([Fecha], "yyyy-mm")')).toBe('2026-02');
    expect(ev('DateAdd("d", 3, [Fecha])')).toBe('2026-02-13');
    expect(ev('[Nombre] Like "a*"')).toBe(true);
    expect(ev('[N] Mod 2')).toBe(1);
    expect(ev('Switch([N] > 5, "alto", True, "bajo")')).toBe('alto');
    expect(ev('CStr([N]) & InStr([Nombre], "n")')).toBe('72');
  });
});

describe('the same answer as Access 16', () => {
  it('joins with + when there is a text, and makes tables with SELECT INTO', () => {
    expect(one("SELECT Cliente + ' ' + 'x' FROM Pedidos")).toBe('Ana x');
    expect(one("SELECT Nota + '-' FROM Pedidos")).toBe(null);
    expect(one("SELECT Num + '1' FROM Pedidos")).toBe(2);
    db.execute("SELECT Left(Cliente,1) AS Inicial INTO Iniciales FROM Pedidos");
    expect(col('SELECT Inicial FROM Iniciales')).toEqual(['A', 'L']);
    db.execute("CREATE TABLE Copia AS SELECT UCase(Cliente) AS C FROM Pedidos");
    expect(col('SELECT C FROM Copia')).toEqual(['ANA', 'LUIS']);
  });
  it('rounds, replaces, counts weeks, and reads True as -1', () => {
    expect(one('SELECT Round(2.5)')).toBe(2);
    expect(one("SELECT Replace('Ana','a','_')")).toBe('_n_');
    expect(one("SELECT DatePart('ww',#2/10/2026#)")).toBe(7);
    expect(col("SELECT Cliente FROM Pedidos WHERE Activo = -1")).toEqual(['Ana']);
    expect(col("SELECT Cliente FROM Pedidos WHERE Cliente In ('ana','LUIS') ORDER BY Num")).toEqual(['Ana', 'Luis']);
    const point = new Intl.NumberFormat().format(1.5).charAt(1);
    expect(one("SELECT Format(2.5,'0.00')")).toBe(`2${point}50`);
  });
});

describe('queries saved in the database, as Access has them', () => {
  it('a saved query is a table of another statement (SQL or designer), with its own name', () => {
    db.saveObject('query', 'Activos', { mode: 'sql', sql: "SELECT Num, Cliente FROM Pedidos WHERE Activo = True ORDER BY Num;", design: { tables: [], fields: [] } });
    db.saveObject('query', 'ActivosYa', { mode: 'sql', sql: 'SELECT Cliente FROM Activos', design: { tables: [], fields: [] } });
    expect(col('SELECT Cliente FROM Activos')).toEqual(['Ana']);
    expect(col('SELECT a.Cliente FROM Activos AS a INNER JOIN Pedidos AS p ON a.Num = p.Num')).toEqual(['Ana']);
    expect(col('SELECT [Activos].Cliente FROM [Activos] WHERE Activos.Num > 0')).toEqual(['Ana']);
    expect(col('SELECT Cliente FROM ActivosYa')).toEqual(['Ana']);
    // a table with that name wins
    db.execute('CREATE TABLE Activos (Cliente TEXT)');
    expect(col('SELECT Cliente FROM Activos')).toEqual([]);
    db.dropTable('Activos');
    db.deleteObject('query', 'Activos');
    db.deleteObject('query', 'ActivosYa');
  });
  it('queries that use each other in a circle say so', () => {
    db.saveObject('query', 'Ida', { mode: 'sql', sql: 'SELECT * FROM Vuelta', design: { tables: [], fields: [] } });
    db.saveObject('query', 'Vuelta', { mode: 'sql', sql: 'SELECT * FROM Ida', design: { tables: [], fields: [] } });
    expect(() => db.execute('SELECT * FROM Ida')).toThrow(/en círculo/);
    db.deleteObject('query', 'Ida');
    db.deleteObject('query', 'Vuelta');
  });
  it('WITH OWNERACCESS OPTION means nothing here', () => {
    expect(col('SELECT Cliente FROM Pedidos WITH OWNERACCESS OPTION')).toEqual(['Ana', 'Luis']);
  });
  it('a crosstab cell without records is empty, also when it counts', () => {
    expect(db.execute('TRANSFORM Count(Num) SELECT Cliente FROM Pedidos GROUP BY Cliente PIVOT Importe In (99.9, 250)').rows).toEqual([['Ana', 1, null], ['Luis', null, 1]]);
  });
});
