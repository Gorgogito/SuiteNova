// Speed of Nova Base with 100 000 records (round 2, phase 8). Prints the time of each step and fails when one is too slow.
// Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-perf.mjs
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void d.dismiss());
await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);

const N = 100000;
const results = [];
const step = async (name, limitMs, fn) => {
  const t0 = Date.now();
  let err = '';
  try {
    await fn();
  } catch (e) {
    err = e.message.split('\n')[0];
  }
  const ms = Date.now() - t0;
  const bad = err || ms > limitMs;
  results.push([bad ? 'FAIL' : 'ok', `${name}: ${ms} ms (límite ${limitMs})${err ? ' — ' + err : ''}`]);
};
const db = (fn, arg) => page.evaluate(fn, arg);

await step('crear 100 000 registros de 8 campos', 20000, async () => {
  await db((n) => {
    const c = window.__novaBase.ctl;
    c.db.execute(`CREATE TABLE Ventas (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente TEXT, zona TEXT, producto TEXT, cantidad INTEGER, precio REAL, fecha DATE, nota TEXT);
      WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < ${n})
      INSERT INTO Ventas (cliente, zona, producto, cantidad, precio, fecha, nota) SELECT 'Cliente ' || (x % 997), 'Zona ' || (x % 12), 'Producto ' || (x % 301), x % 50 + 1, (x % 1000) / 10.0, date('2020-01-01', '+' || (x % 2000) || ' days'), 'nota de la venta ' || x FROM c`, 10);
    c.touch();
  }, N);
});
await step('abrir la hoja de datos', 5000, async () => {
  await page.getByRole('button', { name: 'Ventas', exact: true }).dblclick();
  await page.waitForSelector('.bs-grid');
  assert.match(await page.locator('.bs-count').innerText(), /100000 registros/);
  assert.ok((await page.locator('.bs-grid [role="gridcell"]').count()) < 400);
});
await step('ir al final (desplazar)', 2000, async () => {
  await page.locator('.bs-grid').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.waitForFunction(() => /nota de la venta 100000/.test(document.querySelector('.bs-grid')?.innerText ?? ''), null, { timeout: 5000 });
});
await step('ordenar por precio (descendente)', 5000, async () => {
  await db(() => { const c = window.__novaBase.ctl; c.tab && (c.sheetApi.setSheet ? 0 : 0); });
  await page.locator('.bs-grid [role="columnheader"]', { hasText: 'precio' }).first().click();
  await page.locator('.bs-grid [role="columnheader"]', { hasText: 'precio' }).first().click();
  await page.waitForTimeout(100);
  await page.locator('.bs-grid').evaluate((el) => (el.scrollTop = 0));
  await page.waitForFunction(() => /99\.9/.test(document.querySelector('.bs-grid')?.innerText ?? ''), null, { timeout: 8000 });
});
await step('buscar en la tabla', 5000, async () => {
  await page.getByLabel('Buscar en la tabla').fill('Cliente 500');
  await page.waitForFunction(() => /\b\d+ de \d+|\d+ registros/.test(document.querySelector('.bs-count')?.innerText ?? ''));
  await page.waitForTimeout(300);
  const txt = await page.locator('.bs-count').innerText();
  assert.match(txt, /\d+ (de \d+ )?registros|\d+ de \d+/);
});
await step('quitar la búsqueda', 5000, async () => {
  await page.getByLabel('Buscar en la tabla').fill('');
  await page.waitForFunction(() => /100000/.test(document.querySelector('.bs-count')?.innerText ?? ''), null, { timeout: 8000 });
});
await step('filtrar por una columna (SQL)', 3000, async () => {
  const r = await db(() => { const t0 = performance.now(); const x = window.__novaBase.ctl.db.execute("SELECT zona, count(*), sum(cantidad * precio) FROM Ventas WHERE fecha >= '2022-01-01' GROUP BY zona ORDER BY 3 DESC"); return [x.rows.length, performance.now() - t0]; });
  assert.equal(r[0], 12);
  console.log(`  (consulta de agrupación: ${Math.round(r[1])} ms)`);
});
await step('editar una celda en el registro 99 000', 3000, async () => {
  const ok = await db(() => { const c = window.__novaBase.ctl; const t0 = performance.now(); c.db.execute("UPDATE Ventas SET cliente = 'Editado' WHERE id = 99000"); return performance.now() - t0; });
  console.log(`  (UPDATE: ${Math.round(ok)} ms)`);
});
await step('deshacer esa edición', 3000, async () => {
  const ms = await db(() => { const c = window.__novaBase.ctl; const t0 = performance.now(); c.db.undo(); return performance.now() - t0; });
  console.log(`  (undo: ${Math.round(ms)} ms)`);
  const v = await db(() => window.__novaBase.ctl.db.execute('SELECT cliente FROM Ventas WHERE id = 99000').rows[0][0]);
  assert.notEqual(v, 'Editado');
});
await step('agregar un registro', 3000, async () => {
  await page.getByRole('button', { name: 'Nuevo registro' }).click();
  await page.waitForTimeout(300);
  assert.equal(await db(() => window.__novaBase.ctl.db.execute('SELECT count(*) FROM Ventas').rows[0][0]), N + 1);
});
await step('guardar el archivo (exportar los bytes)', 8000, async () => {
  const size = await db(async () => (await window.__novaBase.ctl.exportFile()).length);
  console.log(`  (tamaño: ${(size / 1048576).toFixed(1)} MB)`);
});
await step('abrir como formulario', 5000, async () => {
  await db(() => { const c = window.__novaBase.ctl; c.newForm('Ventas'); });
  await page.waitForSelector('.bs-formcanvas, .bs-fdcanvas', { timeout: 8000 });
  if (await page.locator('.bs-fdcanvas').count()) await page.getByRole('button', { name: 'Vista Formulario' }).click();
  await page.waitForSelector('.bs-formcanvas', { timeout: 8000 });
  await page.getByText(/Registro 1 de 100001/).first().waitFor({ timeout: 5000 });
});
await step('abrir un informe de 100 000 registros (vista Informe)', 20000, async () => {
  await db(() => {
    const c = window.__novaBase.ctl;
    c.newReport({ source: { kind: 'table', name: 'Ventas' }, title: 'Ventas', columns: ['cliente', 'zona', 'cantidad', 'precio'], groupBy: null, sums: ['cantidad'], landscape: false });
  });
  await page.waitForSelector('.bs-reportframe, .bs-report', { timeout: 20000 });
});
await step('importar 100 000 filas de texto (CSV)', 20000, async () => {
  const ms = await db((n) => {
    const rows = [['a', 'b', 'c']];
    for (let i = 0; i < n; i++) rows.push([String(i), 'x' + i, String(i / 3)]);
    const t0 = performance.now();
    window.__novaBase.ctl.db.importRows('Importada', rows, { header: true });
    return performance.now() - t0;
  }, N);
  console.log(`  (importRows: ${Math.round(ms)} ms)`);
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} dentro del límite${errors.length ? `; errores de consola: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
