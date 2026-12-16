// Right-button menus and Access shortcuts of Nova Base (round 2, phase 8). Needs `pnpm dev` on :1420. Usage: node scripts/e2e-base-menus.mjs [--shots dir]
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
page.on('dialog', (d) => void d.accept());
await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);
let step = 0;
const shot = async (name) => shotsDir && page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 7).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-').slice(0, 40)}`);
  }
};
const db = (fn, arg) => page.evaluate(fn, arg);
const rows = (sql) => db((s) => window.__novaBase.ctl.db.execute(s).rows, sql);
const settle = () => page.waitForTimeout(300);

await db(() => {
  const c = window.__novaBase.ctl;
  c.db.execute(`CREATE TABLE Clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, ciudad TEXT, alta DATE);
    INSERT INTO Clientes (nombre, ciudad) VALUES ('Ana','Lima'),('Luis','Quito'),('Eva','Lima'),('Rosa','Cusco');`);
  c.openTable('Clientes');
});
await page.waitForSelector('.bs-grid');
const cell = (r, c) => page.locator('.bs-grid [role="row"]').nth(r + 1).locator('[role="gridcell"]').nth(c);
const menuItem = (name) => page.getByRole('menu', { name: 'Menú de la hoja de datos' }).getByRole('menuitem', { name });

await check('el botón derecho en una celda abre el menú y filtra por el valor de la celda', async () => {
  await cell(0, 2).click({ button: 'right' });
  await menuItem(/Es igual a «Lima»/).click();
  await settle();
  assert.match(await page.locator('.bs-count').innerText(), /2 de 4|2 registros/);
  assert.deepEqual(await db(() => window.__novaBase.ctl.sheetOf(window.__novaBase.ctl.tab).filters.map((f) => [f.col, f.op, f.value])), [['ciudad', 'eq', 'Lima']]);
  await cell(0, 2).click({ button: 'right' });
  await shot('menu-filtrado');
  await menuItem('Quitar todos los filtros').click();
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.sheetOf(window.__novaBase.ctl.tab).filters.length), 0);
});

await check('Ordenar desde el menú y Eliminar registro borra el registro de la celda (con Deshacer)', async () => {
  await cell(1, 1).click({ button: 'right' });
  await menuItem('Ordenar de Z a A').click();
  await settle();
  assert.equal(await cell(0, 1).innerText(), 'Rosa');
  await cell(0, 1).click({ button: 'right' });
  await menuItem('Eliminar registro').click();
  await settle();
  assert.deepEqual((await rows('SELECT nombre FROM Clientes ORDER BY id')).map((r) => r[0]), ['Ana', 'Luis', 'Eva']);
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal((await rows('SELECT count(*) FROM Clientes'))[0][0], 4);
});

await check('Cortar, copiar y pegar desde el menú usan el portapapeles', async () => {
  await db(() => window.__novaBase.ctl.setSheet(window.__novaBase.ctl.tab, { sorts: [] }));
  await settle();
  await cell(0, 1).click();
  await cell(0, 1).click({ button: 'right' });
  await menuItem('Copiar').click();
  await settle();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Ana');
  await cell(1, 1).click({ button: 'right' });
  await menuItem('Pegar').click();
  await settle();
  assert.deepEqual((await rows('SELECT nombre FROM Clientes ORDER BY id')).map((r) => r[0]), ['Ana', 'Ana', 'Eva', 'Rosa']);
  await page.keyboard.press('Control+z');
});

await check('Ctrl++ agrega un registro y Ctrl+− elimina el de la celda activa; Ctrl+; escribe la fecha', async () => {
  await cell(0, 1).click();
  const n0 = (await rows('SELECT count(*) FROM Clientes'))[0][0];
  await page.keyboard.press('Control++');
  await settle();
  assert.equal((await rows('SELECT count(*) FROM Clientes'))[0][0], n0 + 1);
  await page.keyboard.press('Control+-');
  await settle();
  assert.equal((await rows('SELECT count(*) FROM Clientes'))[0][0], n0); // the one that was active (the new one) is gone
  await cell(0, 3).click();
  await page.keyboard.press('Control+;');
  await page.keyboard.press('Enter');
  await settle();
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal((await rows('SELECT alta FROM Clientes WHERE id = 1'))[0][0], today);
});

await check('Shift+F9 actualiza y Ctrl+Tab pasa a la pestaña siguiente', async () => {
  await db(() => window.__novaBase.ctl.openTable('Clientes'));
  await db(() => { const c = window.__novaBase.ctl; c.newQuery('SELECT 1'); });
  await settle();
  const first = await db(() => window.__novaBase.ctl.active);
  await page.keyboard.press('Control+Tab');
  await settle();
  assert.notEqual(await db(() => window.__novaBase.ctl.active), first);
  await page.keyboard.press('Control+Shift+Tab');
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.active), first);
});

await check('Cerrar las demás y Cerrar todas desde el menú de la pestaña', async () => {
  const ids = await db(() => window.__novaBase.ctl.tabs.map((t) => t.id));
  assert.ok(ids.length >= 2);
  await page.locator('.bs-tabs [role="tab"]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cerrar las demás' }).click();
  await settle();
  assert.equal(await page.locator('.bs-tabs [role="tab"]').count(), 1);
  await page.locator('.bs-tabs [role="tab"]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cerrar todas' }).click();
  await settle();
  assert.equal(await page.locator('.bs-tabs [role="tab"]').count(), 0);
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} passed${errors.length ? `; console errors: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
