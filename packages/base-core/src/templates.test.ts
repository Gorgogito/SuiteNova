import { beforeAll, describe, expect, it } from 'vitest';
import { AUTOEXEC, BaseDb, TEMPLATES, applyTemplate, autoExecName, getStartup, loadSql, renderReportLayout, setStartup, templateConflicts, validateLayout, validateReportLayout, validateStartup, type FormLayout, type ReportLayout } from './index';

let SQL: Awaited<ReturnType<typeof loadSql>>;
beforeAll(async () => {
  SQL = await loadSql();
});

describe('database templates', () => {
  for (const tpl of TEMPLATES) {
    it(`${tpl.name}: builds tables, forms, reports and queries that are all valid`, () => {
      const db = BaseDb.open(SQL);
      const r = applyTemplate(db, tpl.id);
      expect(r.tables.length).toBeGreaterThan(0);
      for (const t of r.tables) expect(db.tableNames()).toContain(t);
      for (const f of r.forms) {
        const def = db.getObject<{ table: string; layout: FormLayout }>('form', f)!;
        if (def.table) expect(validateLayout(def.layout, db, def.table), f).toEqual([]);
        else expect(validateLayout(def.layout, db, ''), f).toEqual([]);
      }
      for (const n of r.reports) {
        const def = db.getObject<{ source: { name: string }; layout: ReportLayout }>('report', n)!;
        const fields = db.columns(def.source.name).map((c) => c.name);
        expect(validateReportLayout(def.layout, fields), n).toEqual([]);
        const res = db.execute(`SELECT * FROM "${def.source.name}"`);
        const html = renderReportLayout(def.layout, { columns: res.columns, rows: res.rows.map((row) => Object.fromEntries(res.columns.map((c, i) => [c, row[i]]))) as never });
        expect(html).toContain('<section class="pg"');
      }
      for (const q of r.queries) {
        const def = db.getObject<{ sql: string }>('query', q)!;
        expect(() => db.execute(def.sql), q).not.toThrow();
      }
      const st = getStartup(db);
      expect(st.form).toBe(`Inicio de ${tpl.name}`);
      expect(validateStartup(db, st)).toEqual([]);
    });
  }

  it('fills the tables with examples unless asked not to', () => {
    const a = BaseDb.open(SQL);
    applyTemplate(a, 'invoicing');
    expect(a.count('Facturas')).toBe(3);
    const b = BaseDb.open(SQL);
    applyTemplate(b, 'invoicing', { sample: false });
    expect(b.count('Facturas')).toBe(0);
  });

  it('keeps the relations: a line cannot name an invoice that does not exist and deleting an invoice deletes its lines', () => {
    const db = BaseDb.open(SQL);
    applyTemplate(db, 'invoicing');
    expect(db.relations().some((r) => r.child === 'Lineas' && r.parent === 'Facturas')).toBe(true);
    expect(() => db.execute('INSERT INTO Lineas (factura, cantidad, precio) VALUES (999, 1, 1)')).toThrow();
    db.execute('DELETE FROM Facturas WHERE id = 3');
    expect(db.count('Lineas')).toBe(2); // the two lines of invoice 3 went with it
  });

  it('refuses to build over names that are taken, and changes nothing', () => {
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE Contactos (a TEXT)');
    const tpl = TEMPLATES.find((t) => t.id === 'contacts')!;
    expect(templateConflicts(db, tpl)).toEqual(['la tabla «Contactos»']);
    expect(() => applyTemplate(db, 'contacts')).toThrow(/ya existen/);
    expect(db.tableNames()).toEqual(['Contactos']);
    expect(db.objects('form')).toEqual([]);
    // two templates that share no names can live together
    applyTemplate(db, 'tasks');
    expect(db.tableNames()).toContain('Tareas');
    expect(() => applyTemplate(db, 'inventory')).not.toThrow();
  });
});

describe('startup options', () => {
  it('are saved without the defaults and read back', () => {
    const db = BaseDb.open(SQL);
    expect(getStartup(db)).toEqual({});
    setStartup(db, { form: 'F', title: '  Mi app ', showNav: true, enabled: true });
    expect(getStartup(db)).toEqual({ form: 'F', title: 'Mi app' });
    setStartup(db, { showNav: false });
    expect(getStartup(db)).toEqual({ showNav: false });
    setStartup(db, {});
    expect(db.objects('startup')).toEqual([]);
  });
  it('checks the form and the hidden pane', () => {
    const db = BaseDb.open(SQL);
    expect(validateStartup(db, { form: 'Nada' })[0]).toContain('no existe');
    expect(validateStartup(db, { showNav: false })[0]).toContain('F11');
    db.saveObject('macro', 'autoexec', { steps: [] });
    expect(autoExecName(db)).toBe('autoexec');
    expect(AUTOEXEC).toBe('AutoExec');
    expect(validateStartup(db, { showNav: false })).toEqual([]);
  });
});
