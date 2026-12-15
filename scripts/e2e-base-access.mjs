// End-to-end checks of the SQL of Access in Nova Base (round 2, phase 1): in the SQL view, in saved queries and in a form filter.
// Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-access.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
const dialogs = [];
page.on('dialog', (d) => {
  dialogs.push(`${d.type()}: ${d.message()}`);
  d.accept();
});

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
const settle = () => page.waitForTimeout(300);
const exact = { exact: true };
const rowsShown = async () => (await page.locator('.bs-query [role=gridcell]').count());
const resultRows = () => db(() => { const c = window.__novaBase.ctl; return c.results.get(c.active)?.rows ?? []; });
const run = async () => { await page.getByRole('button', { name: /^Ejecutar/ }).first().click(); await settle(); };
const newDesign = async () => {
  await page.getByRole('tab', { name: 'Crear' }).click();
  await page.getByRole('button', { name: 'Diseño de consulta', exact: true }).click();
  await page.waitForSelector('.bs-designer');
};

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);
await db(() => {
  const c = window.__novaBase.ctl;
  c.db.execute(`CREATE TABLE Clientes (Id COUNTER PRIMARY KEY, Nombre TEXT(40), Alta DATETIME, Saldo CURRENCY, Activo YESNO);
    INSERT INTO Clientes (Nombre, Alta, Saldo, Activo) VALUES ('Ana', #2/10/2026#, 1234.5, True), ('Luis', #5/20/2026#, -20, False), ('Alba', #6/1/2026#, 50, True);`);
  c.db.saveObject('query', 'Primeros', { mode: 'sql', sql: 'SELECT TOP 2 * FROM Clientes ORDER BY Saldo DESC;', design: { tables: [], fields: [] } });
  c.db.clearUndo();
  c.touch();
});
await settle();

const write = async (sql) => {
  await page.getByRole('tab', { name: 'Crear' }).click();
  await page.getByRole('button', { name: 'Consulta SQL', exact: true }).click();
  await page.getByLabel('SQL', exact).fill(sql);
};

await check('the SQL view runs the SQL of Access', async () => {
  await write("SELECT Nombre & ' (' & Format(Alta,'yyyy') & ')' AS Ficha, Saldo/4, Left(Nombre,1) FROM Clientes WHERE Nombre Like 'a*' AND Activo = -1 ORDER BY Nombre");
  await run();
  assert.deepEqual(await resultRows(), [['Alba (2026)', 12.5, 'A'], ['Ana (2026)', 308.625, 'A']]);
  assert.ok((await page.locator('.bs-query').innerText()).includes('Saldo/4'), 'the column keeps what was written as its name');
  await shot('sql-access');
});

await check('PARAMETERS asks for the value and uses it', async () => {
  await write('PARAMETERS [Desde] DateTime; SELECT Nombre FROM Clientes WHERE Alta >= [Desde] ORDER BY Id');
  await page.getByRole('textbox', { name: /Desde/ }).fill('2026-03-01');
  await run();
  assert.deepEqual(await resultRows(), [['Luis'], ['Alba']]);
  await shot('parameters');
});

await check('a saved query with TOP can be the source of another', async () => {
  const rows = await db(() => {
    const c = window.__novaBase.ctl;
    return c.db.execute(`SELECT count(*) FROM (${c.sqlOfQuery('Primeros')})`).rows;
  });
  assert.deepEqual(rows, [[2]]);
});

await check('the message of a wrong sentence is readable', async () => {
  await write('TRANSFORM Sum(Saldo) SELECT Nombre FROM Clientes');
  await run();
  assert.match(await page.locator('.bs-query').innerText(), /TRANSFORM necesita/);
  await shot('error');
});

await check('no errors in the page', async () => assert.deepEqual(errors, []));

await browser.close();
let failed = 0;
for (const [s, n, msg] of results) {
  if (s !== 'ok') failed++;
  console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${msg ? '\n    ' + msg : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
