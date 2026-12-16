// End-to-end checks of Nova Base's applications (round 2, phase 7): templates, startup options, the AutoExec macro and saved imports.
// Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-app.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void (d.type() === 'confirm' ? d.accept() : d.dismiss()));

let step = 0;
const shot = async (name) => {
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
};
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 7).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-')}`);
  }
};
const db = (fn, arg) => page.evaluate(fn, arg);
const settle = () => page.waitForTimeout(400);
const rows = (sql) => db((s) => window.__novaBase.ctl.db.execute(s).rows, sql);
const backstage = async (item) => {
  await page.getByRole('tab', { name: 'Archivo', exact: true }).click().catch(() => page.getByText('Archivo', { exact: true }).first().click());
  await page.getByRole('button', { name: item }).or(page.getByRole('menuitem', { name: item })).first().click();
};
const fresh = async () => {
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);
};

await fresh();

await check('a template builds tables, forms, reports and queries and opens its startup form without the navigation pane', async () => {
  await backstage('Nuevo desde plantilla…');
  await page.getByRole('radio', { name: /Facturación/ }).check();
  await shot('template-dialog');
  await page.getByRole('button', { name: 'Crear la base de datos' }).click();
  await settle();
  const st = await db(() => {
    const c = window.__novaBase.ctl;
    return { tables: c.db.tableNames(), forms: c.db.objects('form'), reports: c.db.objects('report'), queries: c.db.objects('query'), tab: c.tab?.name, nav: c.navVisible, title: c.docTitle };
  });
  assert.deepEqual(st.tables.sort(), ['Articulos', 'Clientes', 'Facturas', 'Lineas']);
  assert.ok(st.forms.includes('Inicio de Facturación') && st.forms.includes('Facturas'));
  assert.deepEqual(st.reports, ['Facturas por mes']);
  assert.deepEqual(st.queries, ['Total de cada factura']);
  assert.equal(st.tab, 'Inicio de Facturación');
  assert.equal(st.nav, false);
  assert.match(st.title, /^Facturación/);
  assert.equal(await page.locator('.bs-nav-pane').count(), 0);
  assert.equal((await rows('SELECT count(*) FROM Facturas'))[0][0], 3);
  await shot('startup-form');
});

await check('the navigation form of the template shows each form, F11 brings the pane back', async () => {
  const nav = page.getByRole('group', { name: /Navegaci/ }).first();
  await page.getByRole('tab', { name: 'Clientes', exact: true }).click();
  await settle();
  assert.ok((await page.locator('.bs-navtarget input').count()) > 0);
  await page.keyboard.press('F11');
  await settle();
  assert.equal(await page.locator('.bs-nav-pane').count(), 1);
  await page.keyboard.press('F11');
  await settle();
  assert.equal(await page.locator('.bs-nav-pane').count(), 0);
  void nav;
});

await check('the report and the query of the template work on its data', async () => {
  await db(() => { const c = window.__novaBase.ctl; c.toggleNav(); c.openReport('Facturas por mes'); });
  await page.waitForSelector('.bs-reportframe');
  await settle();
  const html = await page.frameLocator('.bs-reportframe').locator('body').innerHTML();
  assert.match(html, /enero 2025/);
  assert.match(html, /febrero 2025/);
  const q = await db(() => window.__novaBase.ctl.db.execute(window.__novaBase.ctl.db.getObject('query', 'Total de cada factura').sql).rows);
  assert.deepEqual(q.map((r) => [r[0], r[4]]), [['2025-001', 600], ['2025-002', 300], ['2025-003', 540]]);
  await shot('template-report');
});

await check('a second template cannot be built over names that exist, and says which', async () => {
  await backstage('Nuevo desde plantilla…');
  await page.getByRole('radio', { name: /Facturación/ }).check();
  assert.match(await page.locator('[role="dialog"] [role="alert"]').innerText(), /la tabla «Clientes»/);
  assert.equal(await page.getByRole('button', { name: 'Crear la base de datos' }).isDisabled(), true);
  await page.getByRole('radio', { name: /Tareas/ }).check();
  assert.equal(await page.getByRole('button', { name: 'Crear la base de datos' }).isDisabled(), false);
  await page.getByRole('button', { name: 'Cancelar' }).click();
});

await check('the startup options are saved with the file and a missing form is reported', async () => {
  await backstage('Opciones de inicio…');
  await page.getByLabel('Título de la aplicación').fill('Mi empresa');
  await page.getByLabel('Mostrar el panel de navegación').check();
  await page.getByLabel('Formulario de inicio').selectOption('Facturas');
  await shot('startup-options');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await settle();
  assert.deepEqual(await db(() => window.__novaBase.ctl.db.getObject('startup', 'options')), { form: 'Facturas', title: 'Mi empresa' });
  assert.match(await db(() => window.__novaBase.ctl.docTitle), /^Mi empresa/);
  // a form that no longer exists is reported when the file opens
  await db(() => { const c = window.__novaBase.ctl; c.db.deleteObject('form', 'Facturas'); });
  const b64 = await db(async () => { const b = await window.__novaBase.ctl.exportFile(); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); });
  await db(([d, n]) => window.__novaBase.load(d, n), [b64, 'app.sqlite']);
  await settle();
  assert.match(await page.locator('[role="alert"]').first().innerText(), /formulario de inicio «Facturas» no existe/);
});

await check('the AutoExec macro runs when the file opens (after enabling the content), the startup form opens first', async () => {
  await fresh();
  const b64 = await db(async () => {
    const c = window.__novaBase.ctl;
    c.db.execute('CREATE TABLE Bitacora (txt TEXT, n INTEGER PRIMARY KEY AUTOINCREMENT)');
    c.db.saveObject('macro', 'AutoExec', { steps: [{ action: 'RunSQL', args: { sql: "INSERT INTO Bitacora (txt) VALUES ('autoexec')" } }] });
    c.db.saveObject('form', 'Portada', { table: 'Bitacora', fields: null, layout: { width: 300, height: 100, controls: [] } });
    c.db.saveObject('startup', 'options', { form: 'Portada' });
    const b = await c.exportFile();
    let s = '';
    for (const x of b) s += String.fromCharCode(x);
    return btoa(s);
  });
  await fresh();
  await db(([d, n]) => window.__novaBase.load(d, n), [b64, 'inicio.sqlite']);
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.tab?.name), 'Portada');
  assert.equal(await db(() => window.__novaBase.ctl.contentEnabled), false);
  assert.equal((await rows('SELECT count(*) FROM Bitacora'))[0][0], 0); // the macro waits: content is switched off
  await page.getByRole('button', { name: 'Habilitar contenido' }).click();
  await settle();
  assert.deepEqual((await rows('SELECT txt FROM Bitacora')).map((r) => r[0]), ['autoexec']);
  await db(() => window.__novaBase.ctl.enableContent());
  assert.equal((await rows('SELECT count(*) FROM Bitacora'))[0][0], 1); // enabling again does not run it again
});

await check('the startup can be switched off, and an AutoExec that fails is reported without stopping the opening', async () => {
  const b64 = await db(async () => {
    const c = window.__novaBase.ctl;
    c.db.saveObject('macro', 'AutoExec', { steps: [{ action: 'RunSQL', args: { sql: 'INSERT INTO NoExiste VALUES (1)' } }] });
    const b = await c.exportFile();
    let s = '';
    for (const x of b) s += String.fromCharCode(x);
    return btoa(s);
  });
  await db(([d, n]) => window.__novaBase.load(d, n), [b64, 'falla.sqlite']);
  await settle();
  await page.getByRole('button', { name: 'Habilitar contenido' }).click();
  await settle();
  assert.match(await page.locator('[role="alert"]').first().innerText(), /AutoExec falló/);
  assert.equal(await db(() => window.__novaBase.ctl.tab?.name), 'Portada');
  const off = await db(async () => {
    const c = window.__novaBase.ctl;
    c.db.saveObject('startup', 'options', { form: 'Portada', enabled: false });
    const b = await c.exportFile();
    let s = '';
    for (const x of b) s += String.fromCharCode(x);
    return btoa(s);
  });
  await db(([d, n]) => window.__novaBase.load(d, n), [off, 'sin.sqlite']);
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.tab), null); // nothing opened by itself
});

await check('a saved import appends to a table, matching fields by name, and runs again from «Importaciones guardadas»', async () => {
  await fresh();
  await db(() => { const c = window.__novaBase.ctl; c.db.execute("CREATE TABLE Ventas (id INTEGER PRIMARY KEY AUTOINCREMENT, zona TEXT, importe REAL); INSERT INTO Ventas (zona, importe) VALUES ('Sur', 1)"); c.touch(); });
  await page.evaluate(() => navigator.clipboard.writeText('importe;zona;nota\n10,5;Norte;a\n7;Este;b\n'));
  await page.getByRole('tab', { name: 'Datos externos' }).click();
  await page.getByRole('button', { name: 'Pegar como tabla…' }).click();
  await page.getByLabel('Separador de campos').selectOption(';');
  await page.getByLabel('Anexar los registros a una tabla que ya existe').check();
  await page.getByLabel('Tabla donde anexar').selectOption('Ventas');
  await page.getByLabel('Nombre de la importación guardada').fill('Ventas del mes');
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await settle();
  assert.match(await page.locator('[role="dialog"] p[role="status"]').innerText(), /Se anexaron 2 registros a «Ventas».*nota/);
  assert.deepEqual(await rows('SELECT zona, importe FROM Ventas ORDER BY id'), [['Sur', 1], ['Norte', 10.5], ['Este', 7]]);
  const spec = await db(() => window.__novaBase.ctl.db.getObject('importspec', 'Ventas del mes'));
  assert.deepEqual([spec.mode, spec.table, spec.delim, spec.source.kind], ['append', 'Ventas', ';', 'paste']);
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.evaluate(() => navigator.clipboard.writeText('importe;zona\n3;Oeste\n'));
  await page.getByRole('button', { name: 'Importaciones guardadas…' }).click();
  await shot('saved-imports');
  await page.getByRole('button', { name: 'Ejecutar Ventas del mes' }).click();
  await settle();
  assert.match(await page.locator('[role="dialog"] p[role="status"]').innerText(), /Se anexaron 1 registros/);
  assert.equal((await rows("SELECT count(*) FROM Ventas WHERE zona = 'Oeste'"))[0][0], 1);
  assert.ok((await db(() => window.__novaBase.ctl.db.getObject('importspec', 'Ventas del mes').last)));
});

await check('a saved import says why it cannot run, and can be deleted', async () => {
  await db(() => { const c = window.__novaBase.ctl; c.db.execute('DROP TABLE Ventas'); });
  await page.getByRole('button', { name: 'Ejecutar Ventas del mes' }).click();
  assert.match(await page.locator('[role="dialog"] [role="alert"]').innerText(), /ya no existe/);
  await page.getByRole('button', { name: 'Eliminar Ventas del mes' }).click();
  assert.equal(await db(() => window.__novaBase.ctl.db.objects('importspec').length), 0);
  await page.getByRole('button', { name: 'Cerrar' }).click();
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} passed${errors.length ? `; console errors: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
