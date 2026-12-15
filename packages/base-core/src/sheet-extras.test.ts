import { beforeAll, describe, expect, it } from 'vitest';
import { BaseDb, cellLook, checkRule, describeRule, inRange, loadSql, normRange, pickSub, rangeSize, rangeToText, ruleHolds, subLinks, valueHolds, type SheetRule } from './index';

let SQL: Awaited<ReturnType<typeof loadSql>>;
beforeAll(async () => {
  SQL = await loadSql();
});

const rule = (p: Partial<SheetRule>): SheetRule => ({ field: 'saldo', kind: 'value', op: 'lt', value: '0', bg: '#f8d7da', ...p });

describe('conditional formats of the datasheet', () => {
  it('compares numbers as numbers and text without regard to case', () => {
    expect(valueHolds('gt', 10, 'INTEGER', '9', '')).toBe(true);
    expect(valueHolds('gt', '10', 'TEXT', '9', '')).toBe(false); // a text field compares as text: "10" < "9"
    expect(valueHolds('eq', 'Lima', 'TEXT', 'lima')).toBe(true);
    expect(valueHolds('between', 5, 'REAL', '1', '5')).toBe(true);
    expect(valueHolds('notbetween', 6, 'REAL', '1', '5')).toBe(true);
    expect(valueHolds('contains', 'Ana María', 'TEXT', 'maría')).toBe(true);
    expect(valueHolds('begins', 'Ana María', 'TEXT', 'ana')).toBe(true);
    expect(valueHolds('ends', 'Ana María', 'TEXT', 'ía')).toBe(true);
    expect(valueHolds('notbegins', 'Ana María', 'TEXT', 'lu')).toBe(true);
    expect(valueHolds('notbegins', 'Ana María', 'TEXT', 'an')).toBe(false);
    expect(valueHolds('notends', 'Ana María', 'TEXT', 'ana')).toBe(true);
    expect(valueHolds('notends', 'Ana María', 'TEXT', 'ía')).toBe(false);
    expect(valueHolds('blank', null, 'TEXT', '')).toBe(true);
    expect(valueHolds('blank', '', 'TEXT', '')).toBe(true);
    expect(valueHolds('notblank', 0, 'INTEGER', '')).toBe(true);
  });
  it('an empty value is not less than anything, but it is different from everything', () => {
    expect(valueHolds('lt', null, 'REAL', '5')).toBe(false);
    expect(valueHolds('ne', null, 'REAL', '5')).toBe(true);
    expect(valueHolds('eq', null, 'REAL', '5')).toBe(false);
  });
  it('a value rule reads its own field; an expression reads the whole record', () => {
    const row = { saldo: -5, estado: 'Abierto', limite: 3 };
    expect(ruleHolds(rule({}), row)).toBe(true);
    expect(ruleHolds(rule({ op: 'gt' }), row)).toBe(false);
    expect(ruleHolds(rule({ kind: 'expr', expr: '[saldo] < 0 And [estado] = "Abierto"' }), row)).toBe(true);
    expect(ruleHolds(rule({ kind: 'expr', expr: '[saldo] < [limite] * -1' }), row)).toBe(true);
    expect(ruleHolds(rule({ kind: 'expr', expr: '[nada] +' }), row)).toBe(false); // an expression that cannot be read never holds
    expect(ruleHolds(rule({ off: true }), row)).toBe(false);
    expect(ruleHolds(rule({ field: 'otro' }), row)).toBe(false);
  });
  it('the first rule that holds decides, and a record-wide rule reaches every cell', () => {
    const rules = [rule({ bg: '#111111' }), rule({ op: 'lt', value: '100', bg: '#222222', whole: true })];
    const row = { saldo: -1, nombre: 'Ana' };
    expect(cellLook(rules, 'saldo', row)?.bg).toBe('#111111');
    expect(cellLook(rules, 'nombre', row)?.bg).toBe('#222222');
    expect(cellLook(rules, 'nombre', { saldo: 500, nombre: 'Luis' })).toBeNull();
    expect(cellLook([rule({ bg: undefined, bold: true })], 'saldo', row)?.bold).toBe(true);
  });
  it('checks a rule before it is saved', () => {
    const f = ['saldo', 'estado'];
    expect(checkRule(rule({}), f)).toBeNull();
    expect(checkRule(rule({ field: 'x' }), f)).toMatch(/No existe el campo/);
    expect(checkRule(rule({ bg: undefined }), f)).toMatch(/color o un estilo/);
    expect(checkRule(rule({ value: ' ' }), f)).toMatch(/valor/);
    expect(checkRule(rule({ op: 'between', value: '1', value2: '' }), f)).toMatch(/dos valores/);
    expect(checkRule(rule({ op: 'blank', value: undefined }), f)).toBeNull();
    expect(checkRule(rule({ kind: 'expr', expr: '' }), f)).toMatch(/expresión/);
    expect(checkRule(rule({ kind: 'expr', expr: '[saldo] <' }), f)).toMatch(/no se entiende/);
  });
  it('describes a rule in words', () => {
    expect(describeRule(rule({}))).toBe('«saldo» es menor que 0 → «saldo»');
    expect(describeRule(rule({ op: 'between', value: '1', value2: '5', whole: true }))).toBe('«saldo» está entre 1 y 5 → el registro');
    expect(describeRule(rule({ kind: 'expr', expr: '[a] > 1' }))).toBe('[a] > 1 → «saldo»');
  });
});

describe('ranges of cells', () => {
  it('normalises, measures and tests a range drawn in any direction', () => {
    const r = normRange({ r1: 4, c1: 3, r2: 1, c2: 0 });
    expect(r).toEqual({ r1: 1, c1: 0, r2: 4, c2: 3 });
    expect(rangeSize({ r1: 4, c1: 3, r2: 1, c2: 0 })).toBe(16);
    expect(inRange({ r1: 4, c1: 3, r2: 1, c2: 0 }, 2, 2)).toBe(true);
    expect(inRange({ r1: 4, c1: 3, r2: 1, c2: 0 }, 5, 2)).toBe(false);
    expect(inRange(null, 0, 0)).toBe(false);
  });
  it('writes a block as tab-separated lines, flattening what would break them', () => {
    const data = [['a', 'b\tc', null], [1, 2, 'x\ny']];
    expect(rangeToText({ r1: 0, c1: 0, r2: 1, c2: 2 }, (r, c) => data[r]![c])).toBe('a\tb c\t\n1\t2\tx y');
    expect(rangeToText({ r1: 1, c1: 1, r2: 0, c2: 0 }, (r, c) => data[r]![c])).toBe('a\tb c\n1\t2');
  });
});

describe('subdatasheets', () => {
  const rels = [
    { child: 'Pedido', childCols: ['cliente'], parent: 'Cliente', parentCols: ['id'] },
    { child: 'Contacto', childCols: ['cliente'], parent: 'Cliente', parentCols: ['id'] },
    { child: 'Pedido', childCols: ['producto'], parent: 'Producto', parentCols: ['id'] },
  ];
  it('offers the tables that point at this one, and picks by the choice', () => {
    const links = subLinks(rels, 'cliente');
    expect(links.map((l) => l.child)).toEqual(['Pedido', 'Contacto']);
    expect(pickSub(links, undefined)?.child).toBe('Pedido');
    expect(pickSub(links, 'auto')?.child).toBe('Pedido');
    expect(pickSub(links, 'Contacto')?.child).toBe('Contacto');
    expect(pickSub(links, 'none')).toBeNull();
    expect(pickSub(links, 'Borrada')).toBeNull();
    expect(pickSub(subLinks(rels, 'Pedido'), undefined)).toBeNull();
  });
});

describe('relationships over several fields', () => {
  const make = (): BaseDb => {
    const db = BaseDb.open(SQL);
    db.execute(`CREATE TABLE Orden (anio INTEGER, num INTEGER, cliente TEXT, PRIMARY KEY (anio, num));
      CREATE TABLE Linea (id INTEGER PRIMARY KEY AUTOINCREMENT, anio INTEGER, num INTEGER, producto TEXT);
      INSERT INTO Orden VALUES (2025, 1, 'Ana'), (2026, 1, 'Luis');
      INSERT INTO Linea (anio, num, producto) VALUES (2025, 1, 'Lápiz'), (2026, 1, 'Goma'), (2026, 1, 'Cuaderno');`);
    return db;
  };
  const rel = { child: 'Linea', childCols: ['anio', 'num'], parent: 'Orden', parentCols: ['anio', 'num'], onDelete: 'CASCADE' as const, onUpdate: 'NO ACTION' as const };

  it('creates it, keeps the data and enforces it', () => {
    const db = make();
    db.setRelation(rel);
    const made = db.relations().find((r) => r.child === 'Linea');
    expect(made).toMatchObject({ childCols: ['anio', 'num'], parentCols: ['anio', 'num'], onDelete: 'CASCADE' });
    expect(db.rowCount('Linea')).toBe(3);
    expect(() => db.insertRow('Linea', { anio: 2030, num: 9, producto: 'Huérfano' })).toThrow();
    db.insertRow('Linea', { anio: 2025, num: 1, producto: 'Regla' });
    expect(db.rowCount('Linea')).toBe(4);
  });
  it('a record of the parent takes its children with it when the action is CASCADE', () => {
    const db = make();
    db.setRelation(rel);
    db.execute(`DELETE FROM Orden WHERE anio = 2026 AND num = 1`);
    expect(db.rowCount('Linea')).toBe(1);
  });
  it('the pair matters: one field alone does not make a match', () => {
    const db = make();
    db.setRelation(rel);
    expect(() => db.insertRow('Linea', { anio: 2025, num: 2, producto: 'X' })).toThrow(); // 2025 exists, but not 2025/2
  });
  it('can be changed and removed', () => {
    const db = make();
    db.setRelation(rel);
    db.setRelation({ ...rel, onDelete: 'RESTRICT' });
    expect(db.relations().filter((r) => r.child === 'Linea')).toHaveLength(1);
    expect(db.relations().find((r) => r.child === 'Linea')!.onDelete).toBe('RESTRICT');
    db.removeRelation('Linea', ['anio', 'num']);
    expect(db.relations().filter((r) => r.child === 'Linea')).toHaveLength(0);
    db.insertRow('Linea', { anio: 1, num: 1, producto: 'libre' });
  });
  it('the parent fields must be its key: its primary key or a unique index, in any order', () => {
    const db = BaseDb.open(SQL);
    db.execute(`CREATE TABLE P (id INTEGER PRIMARY KEY, a TEXT, b TEXT); CREATE TABLE H (x TEXT, y TEXT);`);
    expect(() => db.setRelation({ child: 'H', childCols: ['x', 'y'], parent: 'P', parentCols: ['a', 'b'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION' })).toThrow(/clave principal o tener un índice único/);
    db.execute(`CREATE UNIQUE INDEX ab ON P (a, b)`);
    db.setRelation({ child: 'H', childCols: ['y', 'x'], parent: 'P', parentCols: ['b', 'a'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION' });
    expect(db.relations().find((r) => r.child === 'H')).toMatchObject({ childCols: ['y', 'x'], parentCols: ['b', 'a'] });
  });
  it('refuses to create it over records that already break it, saying how many (as Access does)', () => {
    const db = make();
    db.execute(`INSERT INTO Linea (anio, num, producto) VALUES (2030, 9, 'Huérfano'), (2025, 7, 'Otro')`);
    expect(db.orphanCount(rel)).toBe(2);
    expect(() => db.setRelation(rel)).toThrow(/2 registros de "Linea" no tienen correspondencia en "Orden"/);
    expect(db.relations().filter((r) => r.child === 'Linea')).toHaveLength(0);
    db.execute(`DELETE FROM Linea WHERE producto IN ('Huérfano', 'Otro')`);
    expect(db.orphanCount(rel)).toBe(0);
    db.setRelation(rel);
  });
  it('a record with every link field empty points at nothing and is fine; one with only some of them is an orphan', () => {
    const db = make();
    db.execute(`INSERT INTO Linea (anio, num, producto) VALUES (NULL, NULL, 'Suelta')`);
    expect(db.orphanCount(rel)).toBe(0);
    db.execute(`INSERT INTO Linea (anio, num, producto) VALUES (2025, NULL, 'Parcial')`);
    expect(db.orphanCount(rel)).toBe(1);
  });
  it('refuses unequal or repeated fields', () => {
    const db = make();
    expect(() => db.setRelation({ ...rel, parentCols: ['anio'] })).toThrow(/pareja/);
    expect(() => db.setRelation({ ...rel, childCols: ['anio', 'anio'] })).toThrow(/dos veces/);
    expect(() => db.setRelation({ ...rel, childCols: ['anio', 'nada'] })).toThrow(/No existe el campo/);
  });
  it('a single-field relationship still works next to one over several fields', () => {
    const db = make();
    db.execute(`CREATE TABLE Prod (id INTEGER PRIMARY KEY, nombre TEXT); INSERT INTO Prod VALUES (1, 'Lápiz');`);
    db.execute(`ALTER TABLE Linea ADD COLUMN pid INTEGER`);
    db.setRelation(rel);
    db.setRelation({ child: 'Linea', childCols: ['pid'], parent: 'Prod', parentCols: ['id'], onDelete: 'SET NULL', onUpdate: 'NO ACTION' });
    const mine = db.relations().filter((r) => r.child === 'Linea');
    expect(mine).toHaveLength(2);
    expect(mine.map((r) => r.childCols.length).sort()).toEqual([1, 2]);
  });
});
