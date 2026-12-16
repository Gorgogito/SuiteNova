import type { BaseDb } from './db';
import { newDesign } from './design';
import { buildFormLayout, applyFieldKinds, type FormStyle } from './form-extra';
import { addControl, fitLayout, newControl, type FormLayout } from './form';
import { buildReportLayout, type ReportWizardOptions } from './report-wizard';
import type { FieldMeta } from './tableprops';
import { setStartup, type StartupOptions } from './startup';

/** A ready database design (Access's templates): tables with their relations, forms, reports, queries and a startup form. */
export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  /** SQL that creates the tables (with their keys and relations). */
  ddl: string;
  /** SQL that fills them with example records. */
  sample: string;
  /** Captions, lookups and kinds of fields. */
  fields?: Record<string, Record<string, FieldMeta>>;
  forms: { name: string; table: string; style: FormStyle; caption?: string; fields?: string[] }[];
  reports: { name: string; table: string; options: Omit<ReportWizardOptions, 'title'> & { title?: string } }[];
  queries: { name: string; sql: string }[];
  startup: StartupOptions;
}

const T = (id: string, name: string, description: string, ddl: string, sample: string, rest: Omit<TemplateDef, 'id' | 'name' | 'description' | 'ddl' | 'sample'>): TemplateDef => ({ id, name, description, ddl, sample, ...rest });

export const TEMPLATES: TemplateDef[] = [
  T(
    'contacts',
    'Contactos',
    'Agenda de personas y empresas, con el registro de llamadas de cada contacto.',
    `CREATE TABLE Contactos (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, apellidos TEXT, empresa TEXT, cargo TEXT, correo TEXT, telefono TEXT, ciudad TEXT, categoria TEXT, notas TEXT);
CREATE TABLE Llamadas (id INTEGER PRIMARY KEY AUTOINCREMENT, contacto INTEGER NOT NULL REFERENCES Contactos(id) ON DELETE CASCADE, fecha TEXT, resumen TEXT);`,
    `INSERT INTO Contactos (nombre, apellidos, empresa, cargo, correo, telefono, ciudad, categoria) VALUES ('Ana','Pérez','Textiles Sur','Compras','ana@textilessur.example','600 111 222','Sevilla','Cliente'),('Luis','Gómez','Ferretería Norte','Gerente','luis@ferrenorte.example','600 333 444','Bilbao','Proveedor'),('Eva','Ruiz','Textiles Sur','Ventas','eva@textilessur.example','600 555 666','Sevilla','Cliente');
INSERT INTO Llamadas (contacto, fecha, resumen) VALUES (1,'2025-03-02','Pidió presupuesto'),(1,'2025-03-20','Confirmó el pedido'),(2,'2025-04-01','Revisar precios');`,
    {
      fields: { Contactos: { categoria: { lookup: { kind: 'list', items: ['Cliente', 'Proveedor', 'Amigo', 'Otro'] } }, notas: { kind: 'memo' } } },
      forms: [
        { name: 'Ficha de contacto', table: 'Contactos', style: 'columnar', caption: 'Ficha de contacto' },
        { name: 'Lista de contactos', table: 'Contactos', style: 'datasheet', fields: ['nombre', 'apellidos', 'empresa', 'telefono', 'ciudad'] },
        { name: 'Llamadas', table: 'Llamadas', style: 'tabular', caption: 'Llamadas' },
      ],
      reports: [{ name: 'Agenda por empresa', table: 'Contactos', options: { title: 'Agenda por empresa', fields: ['empresa', 'nombre', 'apellidos', 'telefono', 'correo'], groups: [{ field: 'empresa' }], sort: [{ field: 'nombre' }] } }],
      queries: [{ name: 'Contactos con llamadas', sql: 'SELECT c.nombre, c.apellidos, count(l.id) AS llamadas FROM Contactos c LEFT JOIN Llamadas l ON l.contacto = c.id GROUP BY c.id ORDER BY llamadas DESC' }],
      startup: { form: 'Inicio', title: 'Contactos', showNav: false },
    },
  ),
  T(
    'inventory',
    'Inventario',
    'Productos por categoría, existencias y movimientos de entrada y salida.',
    `CREATE TABLE Categorias (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL UNIQUE);
CREATE TABLE Productos (id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, categoria INTEGER REFERENCES Categorias(id), precio REAL DEFAULT 0, existencias INTEGER DEFAULT 0, minimo INTEGER DEFAULT 0);
CREATE TABLE Movimientos (id INTEGER PRIMARY KEY AUTOINCREMENT, producto INTEGER NOT NULL REFERENCES Productos(id), fecha TEXT, tipo TEXT, cantidad INTEGER NOT NULL);`,
    `INSERT INTO Categorias (nombre) VALUES ('Papelería'),('Informática');
INSERT INTO Productos (codigo, nombre, categoria, precio, existencias, minimo) VALUES ('P-001','Cuaderno A4',1,2.5,40,10),('P-002','Bolígrafo azul',1,0.8,5,20),('I-001','Ratón USB',2,9.9,12,5);
INSERT INTO Movimientos (producto, fecha, tipo, cantidad) VALUES (1,'2025-02-03','Entrada',50),(1,'2025-02-10','Salida',10),(2,'2025-03-01','Salida',15);`,
    {
      fields: { Productos: { precio: { kind: 'currency' } }, Movimientos: { tipo: { lookup: { kind: 'list', items: ['Entrada', 'Salida'], limit: true } } } },
      forms: [
        { name: 'Productos', table: 'Productos', style: 'columnar', caption: 'Productos' },
        { name: 'Lista de productos', table: 'Productos', style: 'datasheet' },
        { name: 'Movimientos', table: 'Movimientos', style: 'tabular', caption: 'Movimientos' },
      ],
      reports: [{ name: 'Existencias por categoría', table: 'Productos', options: { title: 'Existencias por categoría', fields: ['categoria', 'codigo', 'nombre', 'existencias', 'precio'], groups: [{ field: 'categoria' }], totals: ['existencias'], summary: 'sum', numeric: ['existencias', 'precio'], decimal: ['precio'] } }],
      queries: [{ name: 'Productos bajo mínimo', sql: 'SELECT codigo, nombre, existencias, minimo FROM Productos WHERE existencias < minimo ORDER BY nombre' }],
      startup: { form: 'Inicio', title: 'Inventario', showNav: false },
    },
  ),
  T(
    'tasks',
    'Tareas',
    'Lista de tareas con estado, prioridad, responsable y fecha de vencimiento.',
    `CREATE TABLE Tareas (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL, descripcion TEXT, estado TEXT DEFAULT 'Pendiente', prioridad TEXT DEFAULT 'Media', responsable TEXT, vence TEXT, completada BOOLEAN DEFAULT 0);`,
    `INSERT INTO Tareas (titulo, descripcion, estado, prioridad, responsable, vence, completada) VALUES ('Preparar el presupuesto','Para el cliente nuevo','En curso','Alta','Ana','2025-03-10',0),('Revisar el inventario','','Pendiente','Media','Luis','2025-03-25',0),('Enviar facturas','Las de febrero','Hecha','Baja','Eva','2025-03-05',1);`,
    {
      fields: { Tareas: { estado: { lookup: { kind: 'list', items: ['Pendiente', 'En curso', 'Hecha'], limit: true } }, prioridad: { lookup: { kind: 'list', items: ['Alta', 'Media', 'Baja'], limit: true } }, descripcion: { kind: 'memo' } } },
      forms: [
        { name: 'Tarea', table: 'Tareas', style: 'columnar', caption: 'Tarea' },
        { name: 'Lista de tareas', table: 'Tareas', style: 'datasheet', fields: ['titulo', 'estado', 'prioridad', 'responsable', 'vence', 'completada'] },
      ],
      reports: [{ name: 'Tareas por estado', table: 'Tareas', options: { title: 'Tareas por estado', fields: ['estado', 'titulo', 'prioridad', 'responsable', 'vence'], groups: [{ field: 'estado' }], sort: [{ field: 'vence' }] } }],
      queries: [{ name: 'Tareas sin terminar', sql: "SELECT titulo, prioridad, responsable, vence FROM Tareas WHERE estado <> 'Hecha' ORDER BY vence" }],
      startup: { form: 'Inicio', title: 'Tareas', showNav: false },
    },
  ),
  T(
    'invoicing',
    'Facturación',
    'Clientes, productos y facturas con sus líneas; informe de facturas por mes.',
    `CREATE TABLE Clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, nif TEXT, direccion TEXT, correo TEXT);
CREATE TABLE Articulos (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, precio REAL NOT NULL DEFAULT 0);
CREATE TABLE Facturas (id INTEGER PRIMARY KEY AUTOINCREMENT, numero TEXT NOT NULL UNIQUE, cliente INTEGER NOT NULL REFERENCES Clientes(id), fecha TEXT, estado TEXT DEFAULT 'Pendiente');
CREATE TABLE Lineas (id INTEGER PRIMARY KEY AUTOINCREMENT, factura INTEGER NOT NULL REFERENCES Facturas(id) ON DELETE CASCADE, articulo INTEGER REFERENCES Articulos(id), cantidad REAL NOT NULL DEFAULT 1, precio REAL NOT NULL DEFAULT 0);`,
    `INSERT INTO Clientes (nombre, nif, correo) VALUES ('Textiles Sur','B-1111','pagos@textilessur.example'),('Ferretería Norte','B-2222','admin@ferrenorte.example');
INSERT INTO Articulos (nombre, precio) VALUES ('Consultoría (hora)',60),('Licencia anual',300);
INSERT INTO Facturas (numero, cliente, fecha, estado) VALUES ('2025-001',1,'2025-01-15','Pagada'),('2025-002',2,'2025-02-10','Pendiente'),('2025-003',1,'2025-02-28','Pendiente');
INSERT INTO Lineas (factura, articulo, cantidad, precio) VALUES (1,1,10,60),(2,2,1,300),(3,1,4,60),(3,2,1,300);`,
    {
      fields: { Facturas: { estado: { lookup: { kind: 'list', items: ['Pendiente', 'Pagada', 'Anulada'], limit: true } } }, Articulos: { precio: { kind: 'currency' } }, Lineas: { precio: { kind: 'currency' } } },
      forms: [
        { name: 'Clientes', table: 'Clientes', style: 'columnar', caption: 'Clientes' },
        { name: 'Artículos', table: 'Articulos', style: 'columnar', caption: 'Artículos' },
        { name: 'Facturas', table: 'Facturas', style: 'columnar', caption: 'Facturas' },
      ],
      reports: [{ name: 'Facturas por mes', table: 'Facturas', options: { title: 'Facturas por mes', fields: ['numero', 'fecha', 'cliente', 'estado'], groups: [{ field: 'fecha', period: 'month' }], sort: [{ field: 'numero' }] } }],
      queries: [{ name: 'Total de cada factura', sql: 'SELECT f.numero, c.nombre AS cliente, f.fecha, f.estado, sum(l.cantidad * l.precio) AS total FROM Facturas f JOIN Clientes c ON c.id = f.cliente LEFT JOIN Lineas l ON l.factura = f.id GROUP BY f.id ORDER BY f.numero' }],
      startup: { form: 'Inicio', title: 'Facturación', showNav: false },
    },
  ),
];

export interface TemplateResult {
  tables: string[];
  forms: string[];
  reports: string[];
  queries: string[];
}

/** The startup form of a template (a navigation form with a button for each of its forms). */
export const homeName = (tpl: TemplateDef): string => `Inicio de ${tpl.name}`;

/** The names the template would create that already exist in the database (nothing is created if there are any). */
export function templateConflicts(db: BaseDb, tpl: TemplateDef): string[] {
  const tables = [...(tpl.ddl.match(/CREATE TABLE (\w+)/g) ?? [])].map((s) => s.slice(13).trim());
  const have = (list: string[], n: string) => list.some((x) => x.toLowerCase() === n.toLowerCase());
  return [
    ...tables.filter((n) => have(db.tableNames(), n) || have(db.viewNames(), n)).map((n) => `la tabla «${n}»`),
    ...[...tpl.forms.map((f) => f.name), homeName(tpl)].filter((n) => have(db.objects('form'), n)).map((n) => `el formulario «${n}»`),
    ...tpl.reports.map((r) => r.name).filter((n) => have(db.objects('report'), n)).map((n) => `el informe «${n}»`),
    ...tpl.queries.map((r) => r.name).filter((n) => have(db.objects('query'), n)).map((n) => `la consulta «${n}»`),
  ];
}

/** Builds the template in the database. It refuses (and changes nothing) when a name is already taken. */
export function applyTemplate(db: BaseDb, id: string, opts: { sample?: boolean } = {}): TemplateResult {
  const tpl = TEMPLATES.find((t) => t.id === id);
  if (!tpl) throw new Error('No existe esa plantilla.');
  const clash = templateConflicts(db, tpl);
  if (clash.length) throw new Error(`La plantilla necesita nombres que ya existen: ${clash.join(', ')}. Use una base de datos vacía o cambie esos nombres.`);
  db.execute(tpl.ddl);
  const tables = [...(tpl.ddl.match(/CREATE TABLE (\w+)/g) ?? [])].map((s) => s.slice(13).trim());
  for (const [table, fields] of Object.entries(tpl.fields ?? {})) {
    const meta = db.getMeta(table);
    db.setMeta(table, { ...meta, fields: { ...meta.fields, ...fields } }, false);
  }
  if (opts.sample !== false) db.execute(tpl.sample);
  for (const f of tpl.forms) {
    const cols = db.columns(f.table);
    const layout = applyFieldKinds(buildFormLayout(cols, f.fields ?? cols.map((c) => c.name), f.style, db, f.caption), db.getMeta(f.table).fields);
    db.saveObject('form', f.name, { table: f.table, fields: null, layout });
  }
  // the startup form: a navigation form with one button for each form of the template
  const names = tpl.forms.map((f) => f.name);
  const base = fitLayout({ width: 900, height: 540, controls: [], caption: tpl.name });
  const nav = newControl(base, 'navigation', { items: names.map((n) => ({ caption: n, form: n })), orient: 'left', x: 8, y: 8, w: 884, h: 524 });
  const home: FormLayout = { ...addControl(base, nav), navButtons: false };
  db.saveObject('form', homeName(tpl), { table: '', fields: null, layout: home });
  for (const r of tpl.reports) {
    const cols = db.columns(r.table);
    const numeric = cols.filter((c) => /INT|REAL|NUM|FLOA|DOUB/i.test(c.type)).map((c) => c.name);
    const layout = buildReportLayout({ numeric, ...r.options, title: r.options.title ?? r.name });
    db.saveObject('report', r.name, { source: { kind: 'table', name: r.table }, title: r.name, columns: layout.controls.length ? r.options.fields : [], groupBy: null, sums: [], landscape: false, layout });
  }
  for (const q of tpl.queries) db.saveObject('query', q.name, { mode: 'sql', sql: q.sql, design: newDesign() });
  setStartup(db, { ...tpl.startup, form: homeName(tpl) });
  return { tables, forms: [...names, homeName(tpl)], reports: tpl.reports.map((r) => r.name), queries: tpl.queries.map((q) => q.name) };
}
