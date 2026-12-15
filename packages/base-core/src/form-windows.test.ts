import { beforeAll, describe, expect, it } from 'vitest';
import { BaseDb, addControl, chartData, chartRows, fitLayout, loadSql, newControl, recordObject, validateFormSettings, validateLayout, type FormLayout } from './index';

let SQL: Awaited<ReturnType<typeof loadSql>>;
beforeAll(async () => {
  SQL = await loadSql();
});

const mk = () => {
  const db = BaseDb.open(SQL);
  db.execute(`CREATE TABLE Clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, activo INTEGER);
    CREATE TABLE Pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente INTEGER, zona TEXT, total REAL);
    INSERT INTO Clientes (nombre, activo) VALUES ('Ana', 1), ('Luis', 0);
    INSERT INTO Pedidos (cliente, zona, total) VALUES (1,'N',10), (1,'S',20), (1,'N',5), (2,'S',7);`);
  return db;
};
const blank = (): FormLayout => fitLayout({ width: 400, height: 300, controls: [] });

describe('form controls added in phase 5', () => {
  it('creates a toggle button, a chart and a navigation control with their defaults', () => {
    let l = blank();
    for (const t of ['toggle', 'chart', 'navigation'] as const) l = addControl(l, newControl(l, t));
    expect(l.controls.map((c) => c.type)).toEqual(['toggle', 'chart', 'navigation']);
    expect(new Set(l.controls.map((c) => c.name)).size).toBe(3);
  });

  it('plots only the records of the current one when the chart has link fields', () => {
    const db = mk();
    let l = blank();
    const c = newControl(l, 'chart', { table: 'Pedidos', category: 'zona', value: 'total', fn: 'sum', childField: 'cliente', parentField: 'id' });
    if (c.type !== 'chart') throw new Error('type');
    const ana = recordObject(['id', 'nombre'], [1, 'Ana']);
    const luis = recordObject(['id', 'nombre'], [2, 'Luis']);
    expect(chartRows(db, c, 'Clientes', ana)).toHaveLength(3);
    expect(chartRows(db, c, 'Clientes', luis)).toHaveLength(1);
    expect(chartRows(db, c, 'Clientes', null)).toHaveLength(0);
    const data = chartData(c as never, chartRows(db, c, 'Clientes', ana));
    expect(Object.fromEntries(data.map((d) => [d.label, d.value]))).toEqual({ N: 15, S: 20 });
    // without link fields it plots the whole table
    expect(chartRows(db, { ...c, childField: undefined, parentField: undefined }, 'Clientes', null)).toHaveLength(4);
  });

  it('checks the new controls against the database', () => {
    const db = mk();
    let l = blank();
    l = addControl(l, newControl(l, 'toggle', { field: 'nada' }));
    l = addControl(l, newControl(l, 'chart', { table: 'Pedidos', category: 'zonaX', value: 'total' }));
    l = addControl(l, newControl(l, 'navigation', { items: [{ caption: 'X', form: 'NoExiste' }] }));
    const out = validateLayout(l, db, 'Clientes').join('\n');
    expect(out).toContain('el campo "nada" no existe en "Clientes"');
    expect(out).toContain('el campo "zonaX" no existe en "Pedidos"');
    expect(out).toContain('el formulario "NoExiste" no existe');
    const ok = addControl(blank(), newControl(blank(), 'toggle', { field: 'activo' }));
    expect(validateLayout(ok, db, 'Clientes')).toEqual([]);
  });
});

describe('popup, modal and data-entry settings', () => {
  it('warns about settings that leave the form useless', () => {
    const db = mk();
    expect(validateFormSettings({ ...blank(), dataEntry: true, allowAdditions: false }, db, 'Clientes').join(' ')).toContain('no permite agregar');
    expect(validateFormSettings({ ...blank(), modal: true, closeButton: false }, db, 'Clientes').join(' ')).toContain('no se podría cerrar');
    const withClose = addControl(blank(), newControl(blank(), 'button', { caption: 'Cerrar', action: 'close' }));
    expect(validateFormSettings({ ...withClose, modal: true, closeButton: false }, db, 'Clientes')).toEqual([]);
    expect(validateFormSettings({ ...blank(), closeButton: false }, db, 'Clientes').join(' ')).toContain('solo cuenta');
    expect(validateFormSettings({ ...blank(), popup: true }, db, 'Clientes')).toEqual([]);
  });
});
