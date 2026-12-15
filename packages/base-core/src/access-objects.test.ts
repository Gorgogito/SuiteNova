import { existsSync, readFileSync } from 'node:fs';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { convertForm, convertReport, importAccessObjects, type ExtractedObjects } from './access-objects';
import { macroFromText, macroFromXml, parseAccessText, prop } from './access-text';
import { BaseDb } from './db';

const crlf = (s: string) => s.replace(/\n/g, '\r\n');

describe('el texto que exporta Access', () => {
  it('lee propiedades, anidación, bloques binarios, escapes y cadenas continuadas', () => {
    const t = parseAccessText(
      crlf(`Version =21
Begin Form
    Caption ="Ficha \\"uno\\""
    GUID = Begin
        0x5032786d5a455146bd2ac02640521026
    End
    RecordSource ="SELECT a, b "
        "FROM Clientes"
    Begin
        Begin TextBox
            Name ="Texto0"
            ControlSource ="Nombre"
        End
    End
End
CodeBehindForm
Attribute VB_Name = "Form_X"
Option Compare Database

Private Sub Form_Load()
End Sub
`),
    );
    expect(t.root.type).toBe('Form');
    expect(prop(t.root, 'Caption')).toBe('Ficha "uno"');
    expect(prop(t.root, 'RecordSource')).toBe('SELECT a, b FROM Clientes');
    expect(t.root.entries.some(([k]) => k === 'GUID')).toBe(false);
    expect(t.root.children[0]!.children[0]!.type).toBe('TextBox');
    expect(t.code).toContain('Private Sub Form_Load()');
  });

  it('un salto de línea octal (\\015\\012) se vuelve un salto', () => {
    const t = parseAccessText(crlf('Begin Form\n    Caption ="a\\015\\012b"\nEnd\n'));
    expect(prop(t.root, 'Caption')).toBe('a\r\nb');
  });
});

describe('macros de Access', () => {
  const XML =
    '<?xml version="1.0" encoding="UTF-16" standalone="no"?>\r\n<UserInterfaceMacro For="Pedidos" xmlns="http://schemas.microsoft.com/office/accessservices/2009/11/application"><Statements><Comment>Aviso</Comment><ConditionalBlock><If><Condition>[Importe]&gt;10</Condition><Statements><Action Name="MessageBox"><Argument Name="Message">Grande</Argument><Argument Name="Type">Information</Argument><Argument Name="Title">Hola</Argument></Action></Statements></If><Else><Statements><Action Name="SetTempVar"><Argument Name="Name">x</Argument><Argument Name="Expression">1</Argument></Action></Statements></Else></ConditionalBlock><Action Name="OpenForm"><Argument Name="FormName">FrmFicha</Argument><Argument Name="WhereCondition">[Id]=1</Argument></Action><Action Name="Maximize"/></Statements></UserInterfaceMacro>';

  it('la macro moderna (XML) con If, Else y acciones', () => {
    const r = macroFromXml(XML);
    expect(r.macro.steps.map((s) => s.action)).toEqual(['Comment', 'If', 'OpenForm', 'Comment']);
    const iff = r.macro.steps[1]!;
    expect(iff.condition).toBe('[Importe]>10');
    expect(iff.children![0]).toEqual({ action: 'MessageBox', args: { message: 'Grande', title: 'Hola', type: 'info' } });
    expect(iff.elseSteps![0]).toEqual({ action: 'SetTempVar', args: { name: 'x', expression: '1' } });
    expect(r.macro.steps[2]).toEqual({ action: 'OpenForm', args: { form: 'FrmFicha', where: '[Id]=1' } });
    expect(r.unsupported).toEqual(['Maximize']);
  });

  it('el texto exportado con la macro moderna dentro de «_AXL:»', () => {
    const esc = XML.replace(/"/g, '\\"').replace(/\r\n/g, '\\015\\012');
    const r = macroFromText(crlf(`Version =196611\nColumnsShown =8\nBegin\n    Comment ="_AXL:${esc}"\nEnd\n`));
    expect(r.macro.steps[1]!.action).toBe('If');
  });

  it('una macro clásica: una acción por bloque, con los argumentos en orden', () => {
    const r = macroFromText(crlf('Version =196611\nBegin\n    Action ="MsgBox"\n    Argument ="Hola"\n    Argument ="-1"\n    Argument ="4"\n    Argument ="Título"\nEnd\nBegin\n    Condition ="[x]>1"\n    Action ="OpenForm"\n    Argument ="Clientes"\n    Argument ="0"\n    Argument =""\n    Argument ="[Id]=2"\nEnd\n'));
    expect(r.macro.steps[0]).toEqual({ action: 'MessageBox', args: { message: 'Hola', title: 'Título', type: 'info' } });
    expect(r.macro.steps[1]).toEqual({ action: 'OpenForm', args: { form: 'Clientes', where: '[Id]=2' }, condition: '[x]>1' });
  });
});

async function newDb(): Promise<BaseDb> {
  const SQL = await initSqlJs();
  const db = BaseDb.open(SQL);
  db.execute('CREATE TABLE Clientes (Id INTEGER PRIMARY KEY AUTOINCREMENT, Nombre TEXT, Ciudad TEXT, Saldo REAL, Activo BOOLEAN, Tipo INTEGER)');
  db.execute('CREATE TABLE Pedidos (Num INTEGER PRIMARY KEY AUTOINCREMENT, Cliente INTEGER, Importe REAL, Estado TEXT)');
  return db;
}

const FORM = crlf(`Version =21
Begin Form
    DefaultView =0
    Width =6994
    RecordSource ="Clientes"
    Caption ="Ficha"
    OnLoad ="[Event Procedure]"
    Begin
        Begin TextBox
            Width =1701
            Height =283
        End
        Begin Section
            Height =5952
            Name ="Detalle"
            Begin
                Begin Label
                    Left =300
                    Top =300
                    Width =1000
                    Height =300
                    Name ="Etiqueta0"
                    Caption ="Nombre"
                End
                Begin TextBox
                    Left =1500
                    Top =300
                    Name ="Texto0"
                    ControlSource ="Nombre"
                End
                Begin TextBox
                    Left =1500
                    Top =800
                    Width =2000
                    Height =300
                    Name ="Total"
                    ControlSource ="=[Saldo]*2"
                End
                Begin ComboBox
                    Left =1500
                    Top =1300
                    Width =2000
                    Height =300
                    Name ="Tipo"
                    ControlSource ="Tipo"
                    RowSourceType ="Value List"
                    RowSource ="1;Normal;2;VIP"
                    ColumnCount =2
                    BoundColumn =2
                End
                Begin CommandButton
                    Left =1500
                    Top =1800
                    Width =1500
                    Height =400
                    Name ="btnSaludar"
                    Caption ="Saludar"
                    OnClick ="[Event Procedure]"
                End
                Begin Subform
                    Left =300
                    Top =2500
                    Width =5000
                    Height =1800
                    Name ="subPedidos"
                    SourceObject ="Table.Pedidos"
                    LinkChildFields ="Cliente"
                    LinkMasterFields ="Id"
                End
            End
        End
    End
End
CodeBehindForm
Attribute VB_Name = "Form_Ficha"
Option Compare Database

Private Sub Form_Load()
    Me.Caption = "Hola"
End Sub

Private Sub btnSaludar_Click()
    MsgBox "Hola"
End Sub
`);

describe('un formulario de Access', () => {
  it('se convierte con sus controles, medidas, vínculos y eventos', async () => {
    const db = await newDb();
    const notes: string[] = [];
    const r = convertForm('Ficha', FORM, { db, formTables: new Map() }, (m) => notes.push(m));
    const L = r.def.layout!;
    expect(r.def.table).toBe('Clientes');
    expect(L.caption).toBe('Ficha');
    expect(L.width).toBe(Math.round(6994 / 15));
    const by = (n: string) => L.controls.find((c) => c.name === n)!;
    expect(by('Etiqueta0')).toMatchObject({ type: 'label', text: 'Nombre', x: 20, y: 20, w: 67, h: 20 });
    // el ancho que no dice el control es el de la plantilla (1701 twips)
    expect(by('Texto0')).toMatchObject({ type: 'text', field: 'Nombre', x: 100, y: 20, w: Math.round(1701 / 15), h: Math.round(283 / 15) });
    expect(by('Total')).toMatchObject({ type: 'text', field: '', calc: '[Saldo]*2' });
    expect(by('Tipo')).toMatchObject({ type: 'combo', field: 'Tipo', source: { kind: 'values', values: ['Normal', 'VIP'] } });
    expect(by('btnSaludar')).toMatchObject({ type: 'button', caption: 'Saludar', handler: { kind: 'proc', name: 'Form_Ficha_btnSaludar_Click' } });
    expect(by('subPedidos')).toMatchObject({ type: 'subform', table: 'Pedidos', childField: 'Cliente', parentField: 'Id' });
    expect(L.events?.onOpen).toEqual({ kind: 'proc', name: 'Form_Ficha_Form_Load' });
    expect(r.code?.module).toBe('Form_Ficha');
    expect(r.code?.code).toContain('Private Sub Form_Ficha_Form_Load()');
    expect(r.code?.code).not.toContain('Attribute');
    expect(notes.join('|')).toMatch(/lista de valores tiene 2 columnas/);
  });

  it('un formulario basado en una consulta se enlaza a su tabla principal y se avisa', async () => {
    const db = await newDb();
    const notes: string[] = [];
    const t = FORM.replace('RecordSource ="Clientes"', 'RecordSource ="SELECT Nombre FROM Clientes WHERE Activo=True"');
    const r = convertForm('Ficha', t, { db, formTables: new Map() }, (m) => notes.push(m));
    expect(r.def.table).toBe('Clientes');
    expect(notes.join('|')).toMatch(/se basa en una consulta/);
  });
});

const REPORT = crlf(`Version =21
Begin Report
    RecordSource ="Pedidos"
    Width =9000
    Caption ="Pedidos"
    Begin
        Begin TextBox
            Width =1701
            Height =283
        End
        Begin BreakLevel
            GroupHeader = NotDefault
            GroupFooter = NotDefault
            ControlSource ="Estado"
        End
        Begin PageHeader
            Height =600
            Name ="CabP"
            Begin
                Begin Label
                    Left =0
                    Top =0
                    Width =1000
                    Height =300
                    Name ="EtNum"
                    Caption ="Número"
                    FontWeight =700
                End
            End
        End
        Begin BreakHeader
            Height =400
            Name ="CabG"
            Begin
                Begin TextBox
                    Name ="TxtEstado"
                    ControlSource ="Estado"
                End
            End
        End
        Begin Section
            Height =300
            Name ="Detalle"
            Begin
                Begin TextBox
                    Width =1000
                    Name ="Texto0"
                    ControlSource ="Num"
                End
                Begin TextBox
                    Left =1200
                    Width =1500
                    Name ="Texto1"
                    ControlSource ="Importe"
                    Format ="Currency"
                    TextAlign =3
                End
            End
        End
        Begin BreakFooter
            Height =400
            Name ="PieG"
            Begin
                Begin TextBox
                    Left =1200
                    Width =1500
                    Name ="Sub"
                    ControlSource ="=Sum([Importe])"
                End
            End
        End
        Begin PageFooter
            Height =500
            Name ="PieP"
            Begin
                Begin TextBox
                    Width =3000
                    Name ="Pag"
                    ControlSource ="=\\"Página \\" & [Page] & \\" de \\" & [Pages]"
                End
            End
        End
    End
End
`);

describe('un informe de Access', () => {
  it('se convierte en bandas, grupo y controles', async () => {
    const db = await newDb();
    const notes: string[] = [];
    const r = convertReport('Pedidos', REPORT, { db, formTables: new Map() }, (m) => notes.push(m));
    const L = r.def.layout!;
    expect(r.def.source).toEqual({ kind: 'table', name: 'Pedidos' });
    expect(L.groups).toEqual([{ field: 'Estado' }]);
    expect(L.bands.map((b) => b.kind)).toEqual(['pageHeader', 'groupHeader', 'detail', 'groupFooter', 'pageFooter']);
    const band = (k: string) => L.bands.find((b) => b.kind === k)!;
    expect(band('detail').height).toBe(20);
    const c = (n: string) => L.controls.find((x) => x.name === n)!;
    expect(c('EtNum')).toMatchObject({ type: 'label', text: 'Número', bold: true, band: band('pageHeader').id });
    expect(c('Texto1')).toMatchObject({ type: 'field', field: 'Importe', format: 'dec2', align: 'right', x: 80, w: 100 });
    expect(c('Sub')).toMatchObject({ type: 'calc', expr: '=Sum([Importe])', band: band('groupFooter').id });
    expect(c('Pag')).toMatchObject({ type: 'pageNumber', text: 'Página [Page] de [Pages]' });
    expect(L.landscape).toBe(false);
  });

  it('un grupo por año, por mes o por día de una fecha agrupa por el prefijo de la fecha', async () => {
    const db = await newDb();
    const by = (gon: number) => convertReport('P', REPORT.replace('ControlSource ="Estado"\r\n        End\r\n        Begin PageHeader', `ControlSource ="Estado"\r\n            GroupOn =${gon}\r\n        End\r\n        Begin PageHeader`), { db, formTables: new Map() }, () => undefined).def.layout!.groups[0];
    expect(by(2)).toEqual({ field: 'Estado', prefix: 4 });
    expect(by(4)).toEqual({ field: 'Estado', prefix: 7 });
    expect(by(6)).toEqual({ field: 'Estado', prefix: 10 });
    expect(by(3)).toEqual({ field: 'Estado' });
  });

  it('el origen en SQL se guarda como una consulta', async () => {
    const db = await newDb();
    const r = convertReport('Pedidos', REPORT.replace('RecordSource ="Pedidos"', 'RecordSource ="SELECT * FROM Pedidos WHERE Importe>5;"'), { db, formTables: new Map() }, () => undefined);
    expect(r.query).toEqual({ name: 'Origen de Pedidos', sql: 'SELECT * FROM Pedidos WHERE Importe>5' });
    expect(r.def.source).toEqual({ kind: 'query', name: 'Origen de Pedidos' });
  });
});

describe('importar todos los objetos', () => {
  it('guarda formularios, informes, macros y módulos, y dice lo que no se pudo', async () => {
    const db = await newDb();
    const ex: ExtractedObjects = {
      forms: { Ficha: FORM },
      reports: { Pedidos: REPORT },
      macros: { Saludo: crlf('Begin\n    Action ="MsgBox"\n    Argument ="Hola"\nEnd\nBegin\n    Action ="Beep"\nEnd\n') },
      modules: { Utiles: 'Option Compare Database\r\nPublic Function Doble(x As Long) As Long\r\n    Doble = x * 2\r\nEnd Function\r\n' },
      errors: [],
    };
    const rep = importAccessObjects(db, ex);
    expect(rep).toMatchObject({ forms: 1, reports: 1, macros: 1, failed: [] });
    expect(rep.modules).toBe(2); // el módulo y el código del formulario
    expect(db.objects('form')).toEqual(['Ficha']);
    expect(db.objects('report')).toEqual(['Pedidos']);
    expect(db.objects('macro')).toEqual(['Saludo']);
    expect(db.objects('module').sort()).toEqual(['Form_Ficha', 'Utiles']);
    expect(rep.notes.join('|')).toMatch(/la acción «Beep» no existe en Nova/);
  });

  it('un módulo que no se lee se guarda igual y se avisa', async () => {
    const db = await newDb();
    const rep = importAccessObjects(db, { forms: {}, reports: {}, macros: {}, modules: { Malo: 'Public Sub X(\r\n  esto no es código ((' }, errors: [] });
    expect(db.objects('module')).toEqual(['Malo']);
    expect(rep.notes.join('|')).toMatch(/Módulo «Malo»/);
  });
});

// Los objetos de una base hecha con Access (la extracción con Access instalado): ACCESS_SAMPLES=<carpeta con objetos.json>
const samples = process.env.ACCESS_SAMPLES;
describe.skipIf(!samples || !existsSync(`${samples}/objetos.json`))('objetos hechos por Access 16', () => {
  it('el formulario, el informe agrupado, el módulo y la macro moderna se convierten', async () => {
    const ex = JSON.parse(readFileSync(`${samples}/objetos.json`, 'utf8')) as ExtractedObjects;
    const SQL = await initSqlJs();
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE Clientes (Id INTEGER PRIMARY KEY AUTOINCREMENT, Nombre TEXT, Ciudad TEXT, Saldo REAL, Activo BOOLEAN, Alta DATE, Tipo INTEGER)');
    db.execute('CREATE TABLE Pedidos (Num INTEGER PRIMARY KEY AUTOINCREMENT, Cliente INTEGER, Fecha DATE, Importe REAL, Estado TEXT)');
    const rep = importAccessObjects(db, ex);
    expect(rep.failed).toEqual([]);
    expect(rep).toMatchObject({ forms: 1, reports: 1, macros: 1 });
    const form = db.getObject<{ table: string; layout: { controls: { name: string; type: string }[]; events?: { onOpen?: unknown } } }>('form', 'FrmFicha')!;
    expect(form.table).toBe('Clientes');
    expect(form.layout.controls.map((c) => c.type).sort()).toEqual(['button', 'button', 'check', 'combo', 'subform', 'text']);
    expect(form.layout.events?.onOpen).toEqual({ kind: 'proc', name: 'Form_FrmFicha_Form_Load' });
    const sub = form.layout.controls.find((c) => c.type === 'subform') as unknown as { table: string; childField: string; parentField: string };
    expect(sub).toMatchObject({ table: 'Pedidos', childField: 'Cliente', parentField: 'Id' });
    const rpt = db.getObject<{ layout: { groups: { field: string }[]; bands: { kind: string }[]; controls: { type: string; field?: string }[] } }>('report', 'RptPedidos')!;
    expect(rpt.layout.groups).toEqual([{ field: 'Estado' }]);
    expect(rpt.layout.bands.map((b) => b.kind)).toEqual(['pageHeader', 'groupHeader', 'detail', 'groupFooter', 'pageFooter']);
    expect(rpt.layout.controls.filter((c) => c.type === 'field').map((c) => c.field)).toEqual(['Num', 'Importe']);
    const macro = db.getObject<{ steps: { action: string }[] }>('macro', 'Moderna')!;
    expect(macro.steps.map((s) => s.action)).toEqual(['Comment', 'If', 'OpenForm']);
    expect(db.getObject<{ code: string }>('module', 'Utiles')!.code).toContain('Public Function Doble');
  });
});

describe.skipIf(!samples || !existsSync(`${samples}/objetos2.json`))('objetos más variados hechos por Access 16', () => {
  it('grupo de opciones, pestañas, listas, línea, rectángulo, botón de alternar, formulario sobre una consulta e informe con dos grupos', async () => {
    const ex = JSON.parse(readFileSync(`${samples}/objetos2.json`, 'utf8')) as ExtractedObjects;
    const SQL = await initSqlJs();
    const db = BaseDb.open(SQL);
    db.execute('CREATE TABLE Clientes (Id INTEGER PRIMARY KEY AUTOINCREMENT, Nombre TEXT, Ciudad TEXT, Saldo REAL, Activo BOOLEAN, Alta DATE, Tipo INTEGER)');
    db.execute('CREATE TABLE Pedidos (Num INTEGER PRIMARY KEY AUTOINCREMENT, Cliente INTEGER, Fecha DATE, Importe REAL, Estado TEXT)');
    db.saveObject('macro', 'Saludo', { steps: [] });
    const rep = importAccessObjects(db, ex);
    expect(rep.failed).toEqual([]);
    const form = db.getObject<{ table: string; layout: { view: string; navButtons?: boolean; allowDeletions?: boolean; caption: string; controls: Record<string, unknown>[] } }>('form', 'FrmRico')!;
    expect(form.table).toBe('Clientes');
    expect(rep.notes.join('|')).toMatch(/FrmRico.*se basa en una consulta/);
    expect(form.layout).toMatchObject({ view: 'continuous', navButtons: false, allowDeletions: false, caption: 'Rico' });
    const c = (n: string) => form.layout.controls.find((x) => x.name === n)!;
    expect(c('Etiqueta0')).toMatchObject({ type: 'label', text: 'Título', bold: true, size: 19 });
    expect(c('txtNombre')).toMatchObject({ type: 'text', field: 'Nombre', locked: true });
    expect(c('txtCalc')).toMatchObject({ type: 'text', calc: '[Nombre] & " de " & [Ciudad]' });
    expect(c('lstCiudad')).toMatchObject({ type: 'list', field: 'Ciudad', source: { kind: 'table', table: 'Clientes', valueField: 'Ciudad' } });
    expect(c('cboCiudad')).toMatchObject({ type: 'combo', limitToList: true, source: { kind: 'table', table: 'Clientes', valueField: 'Id', displayField: 'Nombre' } });
    expect(c('grpTipo')).toMatchObject({ type: 'option', field: 'Tipo', options: [{ value: '1' }, { value: '2' }] });
    const tabs = c('tabX') as { type: string; pages: string[] };
    expect(tabs.type).toBe('tabs');
    expect(tabs.pages).toHaveLength(2);
    expect(c('Alternar13')).toMatchObject({ type: 'check', field: 'Activo', caption: 'Activo?' });
    expect(c('Línea11')).toMatchObject({ type: 'line' });
    // el rectángulo es transparente en la plantilla de Access (BackStyle 0): su color de fondo no se ve, y aquí tampoco
    expect(c('Cuadro12')).toMatchObject({ type: 'rect', border: '#a6a6a6' });
    expect(c('Cuadro12')).not.toHaveProperty('fill');
    expect(c('btnAbrir')).toMatchObject({ type: 'button', handler: { kind: 'macro', name: 'Saludo' } });
    const r = db.getObject<{ source: { kind: string; name: string }; layout: { groups: { field: string }[]; bands: { kind: string; level?: number; id: string }[]; controls: { name: string; band: string }[] } }>('report', 'RptRico')!;
    expect(r.source).toEqual({ kind: 'query', name: 'Origen de RptRico' });
    expect(db.getObject<{ sql: string }>('query', 'Origen de RptRico')!.sql).toBe('SELECT Estado, Fecha, Importe FROM Pedidos');
    expect(r.layout.groups.map((g) => g.field)).toEqual(['Estado', 'Fecha']);
    expect(r.layout.bands.map((b) => `${b.kind}${b.level ?? ''}`)).toEqual(['pageHeader', 'groupHeader0', 'groupHeader1', 'detail', 'groupFooter1', 'groupFooter0', 'pageFooter']);
    // the total lives in the footer of the outer group (level 0)
    const footer0 = r.layout.bands.find((b) => b.kind === 'groupFooter' && b.level === 0)!;
    expect(r.layout.controls.find((x) => x.name === 'Texto2')!.band).toBe(footer0.id);
  });
});
