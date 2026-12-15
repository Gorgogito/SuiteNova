// End-to-end checks of Nova Base's forms (round 2, phase 5): popup and modal windows, Layout view, navigation forms, data entry,
// toggle button and chart. Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-forms3.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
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
const settle = () => page.waitForTimeout(250);
const rows = (sql) => db((s) => window.__novaBase.ctl.db.execute(s).rows, sql);

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);

await db(() => {
  const c = window.__novaBase.ctl;
  c.db.execute(`CREATE TABLE Clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, activo INTEGER DEFAULT 0);
    CREATE TABLE Pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente INTEGER, zona TEXT, total REAL);
    INSERT INTO Clientes (nombre, activo) VALUES ('Ana', 1), ('Luis', 0), ('Eva', 0);
    INSERT INTO Pedidos (cliente, zona, total) VALUES (1,'Norte',10), (1,'Sur',20), (1,'Norte',5), (2,'Sur',7);`);
  const box = (id, type, x, y, w, h, p = {}) => ({ id, name: id, type, x, y, w, h, ...p });
  const save = (name, table, layout) => c.db.saveObject('form', name, { table, fields: null, layout });
  save('Ficha', 'Clientes', {
    width: 520, height: 260,
    controls: [
      box('l1', 'label', 16, 16, 80, 24, { text: 'Nombre' }),
      box('t1', 'text', 104, 16, 200, 24, { field: 'nombre' }),
      box('tg', 'toggle', 104, 56, 140, 32, { field: 'activo', caption: 'Activo' }),
      box('gr', 'chart', 16, 100, 360, 150, { table: 'Pedidos', kind: 'bar', category: 'zona', value: 'total', fn: 'sum', childField: 'cliente', parentField: 'id', title: 'Pedidos por zona' }),
    ],
  });
  save('Emergente', 'Clientes', { width: 360, height: 140, popup: true, caption: 'Datos rápidos', controls: [box('t1', 'text', 16, 16, 200, 24, { field: 'nombre' }), box('b1', 'button', 16, 60, 120, 28, { caption: 'Cerrar', action: 'close' })] });
  save('Dialogo', 'Clientes', { width: 360, height: 140, modal: true, caption: 'Confirmar', closeButton: false, controls: [box('t1', 'text', 16, 16, 200, 24, { field: 'nombre' }), box('b1', 'button', 16, 60, 120, 28, { caption: 'Aceptar', action: 'close' })] });
  save('Alta', 'Clientes', { width: 360, height: 140, dataEntry: true, controls: [box('t1', 'text', 16, 16, 200, 24, { field: 'nombre' })] });
  save('Menu', '', { width: 900, height: 520, navButtons: false, controls: [box('nv', 'navigation', 8, 8, 880, 500, { items: [{ caption: 'Ficha de clientes', form: 'Ficha' }, { caption: 'Alta de clientes', form: 'Alta' }], orient: 'top' })] });
  c.touch();
});

const open = (name, opts) => db(([n, o]) => window.__novaBase.ctl.openForm(n, o), [name, opts]);

await check('a popup form opens in a window with no tab, and the rest stays usable', async () => {
  await db(() => window.__novaBase.ctl.openTable('Clientes'));
  await settle();
  await open('Emergente');
  await settle();
  assert.equal(await page.getByTestId('float-popup').count(), 1);
  assert.equal(await page.locator('.bs-tabs [role="tab"]', { hasText: 'Emergente' }).count(), 0);
  assert.equal(await db(() => window.__novaBase.ctl.tab.name), 'Clientes');
  assert.equal(await page.getByRole('dialog', { name: 'Datos rápidos' }).getAttribute('aria-modal'), 'false');
  await page.locator('.bs-tabs [role="tab"]', { hasText: 'Clientes' }).click(); // the tabs below are still reachable
  await shot('popup');
});

await check('the popup closes with its own button and with the close button of its window', async () => {
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await settle();
  assert.equal(await page.getByTestId('float-popup').count(), 0);
  await open('Emergente');
  await settle();
  await page.getByRole('button', { name: 'Cerrar Emergente' }).click();
  await settle();
  assert.equal(await page.getByTestId('float-popup').count(), 0);
});

await check('a modal form covers the workspace, has no close button when it is turned off, and closes with its own button', async () => {
  await open('Dialogo');
  await settle();
  const w = page.getByRole('dialog', { name: 'Confirmar' });
  assert.equal(await w.getAttribute('aria-modal'), 'true');
  assert.equal(await page.getByRole('button', { name: 'Cerrar Dialogo' }).count(), 0);
  await page.keyboard.press('Escape');
  await settle();
  assert.equal(await page.getByTestId('float-modal').count(), 1); // without a close button Escape does not close it either
  await shot('modal');
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click();
  await settle();
  assert.equal(await page.getByTestId('float-modal').count(), 0);
});

await check('OpenForm from a macro in dialog mode opens the form as a modal window', async () => {
  const r = await db(() => {
    const c = window.__novaBase.ctl;
    c.db.saveObject('macro', 'AbrirDlg', { steps: [{ action: 'OpenForm', args: { form: 'Ficha', mode: 'dialog' } }] });
    return window.__novaBase.ctl.runtime.runMacro('AbrirDlg');
  });
  await settle();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(await page.getByTestId('float-modal').count(), 1);
  await page.getByRole('button', { name: 'Cerrar Ficha' }).click();
  await settle();
  assert.equal(await page.getByTestId('float-modal').count(), 0);
});

await check('a popup form can be opened in design view in a tab', async () => {
  await open('Emergente', { design: true });
  await settle();
  assert.equal(await page.getByTestId('float-popup').count(), 0);
  assert.equal(await page.getByRole('toolbar', { name: 'Diseño del formulario' }).count(), 1);
  await db(() => window.__novaBase.ctl.close('form:Emergente'));
  await settle();
});

await check('the toggle button shows the field and changes it', async () => {
  await open('Ficha');
  await settle();
  const tg = page.getByRole('button', { name: 'Activo', exact: true });
  assert.equal(await tg.getAttribute('aria-pressed'), 'true');
  await tg.click();
  await settle();
  assert.equal((await rows('SELECT activo FROM Clientes WHERE id = 1'))[0][0], 0);
  assert.equal(await page.getByRole('button', { name: 'Activo', exact: true }).getAttribute('aria-pressed'), 'false');
  await page.getByRole('button', { name: 'Activo', exact: true }).click();
  await settle();
  assert.equal((await rows('SELECT activo FROM Clientes WHERE id = 1'))[0][0], 1);
});

await check('the chart plots the orders of the current client and changes with the record', async () => {
  const chart = page.getByRole('img', { name: 'Pedidos por zona' });
  await shot('chart-ana');
  const a = await chart.innerHTML();
  assert.match(a, /Norte/);
  assert.match(a, /Sur/);
  await page.getByRole('button', { name: 'Registro siguiente' }).click();
  await settle();
  const b = await page.getByRole('img', { name: 'Pedidos por zona' }).innerHTML();
  assert.notEqual(a, b);
  assert.doesNotMatch(b, /Norte/); // Luis only has an order in Sur
  await page.getByRole('button', { name: 'Registro siguiente' }).click();
  await settle();
  assert.match(await page.getByRole('img', { name: 'Pedidos por zona' }).innerHTML(), /Sin datos/); // Eva has none
});

await check('Layout view shows the data of a real record in the design surface and the controls can still be edited', async () => {
  await page.getByRole('toolbar', { name: 'Formulario' }).getByRole('button', { name: 'Vista Diseño' }).click();
  await settle();
  await page.getByRole('button', { name: 'Vista Presentación' }).click();
  await settle();
  const surf = page.getByLabel('Superficie del formulario');
  assert.match(await page.getByTestId('live-info').innerText(), /Registro 1 de 3/);
  assert.match(await surf.innerText(), /Ana/);
  await page.getByRole('button', { name: 'Registro de muestra siguiente' }).click();
  await settle();
  assert.match(await surf.innerText(), /Luis/);
  assert.match(await surf.innerHTML(), /<svg/); // the chart is drawn with real data
  await shot('layout-view');
  await page.getByRole('button', { name: /Cuadro de texto t1/ }).click();
  await page.getByLabel('Izquierda', { exact: true }).fill('120');
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.db.getObject('form', 'Ficha').layout.controls.find((c) => c.id === 't1').x), 120);
  await page.getByRole('button', { name: 'Vista Presentación' }).click();
  await settle();
  assert.doesNotMatch(await surf.innerText(), /Luis/);
});

await check('the designer sets popup, modal, close button and data entry on the form, and the new controls can be added', async () => {
  await page.getByLabel('Superficie del formulario').click({ position: { x: 500, y: 250 } }); // nothing selected: the form's own properties
  await page.getByLabel('Tipo de ventana del formulario').selectOption('modal');
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.db.getObject('form', 'Ficha').layout.modal), true);
  await page.getByLabel('Botón de cerrar de la ventana').uncheck();
  await page.getByLabel('Entrada de datos', { exact: true }).check();
  await settle();
  const l = await db(() => window.__novaBase.ctl.db.getObject('form', 'Ficha').layout);
  assert.equal(l.closeButton, false);
  assert.equal(l.dataEntry, true);
  assert.match(await page.locator('.bs-fdesign').innerText(), /no se podría cerrar/); // modal without any way to close it
  await page.getByLabel('Tipo de ventana del formulario').selectOption('tab');
  await page.getByLabel('Entrada de datos', { exact: true }).uncheck();
  await settle();
  for (const b of ['Botón de alternar', 'Gráfico', 'Navegación']) await page.getByRole('button', { name: b, exact: true }).first().click();
  const types = await db(() => window.__novaBase.ctl.db.getObject('form', 'Ficha').layout.controls.map((c) => c.type));
  assert.deepEqual(types.slice(-3), ['toggle', 'chart', 'navigation']);
  await db(() => window.__novaBase.ctl.close('form:Ficha'));
  await settle();
});

await check('data entry shows only the records added while the form is open', async () => {
  await open('Alta');
  await settle();
  assert.match(await page.locator('.bs-formempty').innerText(), /Entrada de datos/);
  await page.getByRole('button', { name: 'Nuevo registro' }).click();
  await settle();
  await page.getByLabel('t1').fill('Zoe');
  await page.getByLabel('t1').blur();
  await settle();
  assert.equal((await rows("SELECT count(*) FROM Clientes WHERE nombre = 'Zoe'"))[0][0], 1);
  assert.match(await page.locator('.bs-nav').innerText(), /Registro 1 de 1/); // Ana, Luis and Eva are not shown
  await shot('data-entry');
  await db(() => window.__novaBase.ctl.close('form:Alta'));
  await settle();
});

await check('a navigation form shows one button for each form and the chosen form below', async () => {
  await open('Menu');
  await settle();
  const tabs = page.getByRole('tab', { name: 'Ficha de clientes' });
  assert.equal(await tabs.getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.bs-navtarget').getByRole('button', { name: 'Activo', exact: true }).count(), 1);
  await shot('navigation-1');
  await page.getByRole('tab', { name: 'Alta de clientes' }).click();
  await settle();
  assert.equal(await page.locator('.bs-navtarget').getByRole('button', { name: 'Activo', exact: true }).count(), 0);
  assert.equal(await page.locator('.bs-navtarget input').count() > 0, true);
  await shot('navigation-2');
});

await check('the ribbon creates a navigation form with one button for each existing form', async () => {
  await page.getByRole('tab', { name: 'Crear', exact: true }).click();
  await page.getByRole('button', { name: 'Formulario de navegación' }).click();
  await settle();
  const f = await db(() => {
    const c = window.__novaBase.ctl;
    const n = c.db.objects('form').find((x) => x.startsWith('Navegación'));
    return n ? c.db.getObject('form', n) : null;
  });
  assert.ok(f);
  assert.equal(f.table, '');
  assert.deepEqual(f.layout.controls[0].items.map((i) => i.form).sort(), ['Alta', 'Dialogo', 'Emergente', 'Ficha', 'Menu']);
  assert.equal(await page.getByRole('tab', { name: 'Ficha', exact: true }).count() > 0, true);
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} passed${errors.length ? `; console errors: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
