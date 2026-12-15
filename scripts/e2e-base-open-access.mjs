// End-to-end checks of opening Access files (.accdb) in Nova Base (round 2, phase 2).
// Needs `pnpm dev` running on :1420, and a folder with the Access samples (not in the repo): --sample dir (rica.accdb, pwd.accdb, adj.accdb).
// Usage: node scripts/e2e-base-open-access.mjs --sample dir [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const sample = arg('--sample');
if (!sample) {
  console.error('Usage: node scripts/e2e-base-open-access.mjs --sample <folder with rica.accdb and pwd.accdb> [--shots dir]');
  process.exit(2);
}
const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = arg('--shots');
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
const settle = () => page.waitForTimeout(400);
const load = async (file) => {
  const b64 = fs.readFileSync(`${sample}/${file}`).toString('base64');
  await page.evaluate(([b, n]) => { window.__novaBase.load(b, n); }, [b64, file]);
};

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);

await check('an .accdb opens as a new database and the report says what came across', async () => {
  await load('rica.accdb');
  await page.getByRole('dialog').waitFor();
  const text = await page.getByRole('dialog').innerText();
  assert.match(text, /Se abrió «rica\.accdb» de Access/);
  assert.match(text, /7 tablas con 8 registros/);
  assert.match(text, /3 relaciones/);
  assert.match(text, /Forms!|formulario de Access/, 'the query that reads a form is flagged');
  await page.waitForTimeout(700);
  await shot('report');
  await page.getByRole('button', { name: 'Aceptar' }).click();
  const s = await db(() => { const c = window.__novaBase.ctl; return { name: c.fileName, path: c.filePath, dirty: c.dirty, tables: c.db.tableNames().length, queries: c.db.objects('query').length }; });
  assert.equal(s.name, 'rica.sqlite');
  assert.equal(s.path, null);
  assert.equal(s.dirty, true);
  assert.equal(s.tables, 7);
  assert.equal(s.queries, 33);
});

await check('the tables have their data, keys and relationships', async () => {
  const s = await db(() => {
    const d = window.__novaBase.ctl.db;
    return { clientes: d.execute('SELECT Nombre, Saldo, Activo FROM Clientes ORDER BY Id').rows, pk: d.columns('Clientes').filter((c) => c.primaryKey).map((c) => c.name), rel: d.relations().length, idx: d.indexes('Clientes').filter((i) => !i.auto).map((i) => i.name).sort() };
  });
  assert.deepEqual(s.clientes, [['Ana Pérez', 1234.5, 1], ['Luis Gómez', -20, 0]]);
  assert.deepEqual(s.pk, ['Id']);
  assert.equal(s.rel, 3);
  assert.deepEqual(s.idx, ['ixCiudad', 'ixDni']);
});

await check('a table opens in the datasheet', async () => {
  await db(() => window.__novaBase.ctl.openTable('Clientes'));
  await settle();
  const text = await page.locator('.bs-sheet, .bs-grid, [role=grid]').first().innerText();
  assert.match(text, /Ana Pérez/);
  assert.match(text, /Luis Gómez/);
  await shot('datasheet');
});

await check('saved queries made in Access run here, also the ones that use another query', async () => {
  const r = await db(() => {
    const c = window.__novaBase.ctl;
    const run = (n) => c.db.execute(c.sqlOfQuery(n)).rows;
    return { total: run('TotalPorCliente'), sobre: run('SobreConsulta'), cruzada: run('Cruzada'), union: run('UnionD').length };
  });
  assert.deepEqual(r.total, [['Ana Pérez', 99.9], ['Luis Gómez', 250]]);
  assert.deepEqual(r.sobre, [['Ana Pérez', 'Lima']]);
  assert.equal(r.cruzada.length, 2);
  assert.equal(r.union, 6);
});

await check('a saved query opens in the SQL view and runs', async () => {
  await db(() => window.__novaBase.ctl.openQuery('TotalPorCliente'));
  await settle();
  await page.getByRole('button', { name: /^Ejecutar/ }).first().click();
  await settle();
  const rows = await db(() => { const c = window.__novaBase.ctl; return c.results.get(c.active)?.rows ?? []; });
  assert.deepEqual(rows, [['Ana Pérez', 99.9], ['Luis Gómez', 250]]);
  await shot('query');
});

await check('the new database saves to a valid SQLite file', async () => {
  const n = await db(async () => { const b = await window.__novaBase.ctl.exportFile(); return [b.length, String.fromCharCode(...b.slice(0, 15))]; });
  assert.ok(n[0] > 4096);
  assert.equal(n[1], 'SQLite format 3');
});

await check('a file with a password asks for it, refuses a wrong one and opens with the right one', async () => {
  await load('pwd.accdb');
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  assert.match(await dlg.innerText(), /Archivo cifrado: pwd\.accdb/);
  await dlg.getByLabel('Contraseña').fill('mala');
  await dlg.getByRole('button', { name: 'Abrir' }).click();
  await dlg.getByText('La contraseña no es correcta.').waitFor();
  await shot('password-wrong');
  await dlg.getByLabel('Contraseña').fill('abc123');
  await dlg.getByRole('button', { name: 'Abrir' }).click();
  await page.getByRole('dialog').getByText(/Se abrió «pwd\.accdb»/).waitFor();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  const rows = await db(() => window.__novaBase.ctl.db.execute('SELECT Nombre FROM Personas').rows);
  assert.deepEqual(rows, [['Ñandú Pérez']]);
});

await check('attachments come across as files of the field', async () => {
  await load('adj.accdb');
  await page.getByRole('dialog').waitFor();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  const r = await db(() => {
    const d = window.__novaBase.ctl.db;
    return { docs: JSON.parse(d.execute('SELECT Archivos FROM Docs').rows[0][0]), big: d.rowCount('Grande') };
  });
  assert.equal(r.docs[0].name, 'a.txt');
  assert.equal(atobSafe(r.docs[0].data), 'hola adjunto\r\n');
  assert.equal(r.big, 65536);
});
function atobSafe(b) { return Buffer.from(b, 'base64').toString('latin1'); }

await check('a file that is not Access or SQLite is refused with a message', async () => {
  const before = dialogs.length;
  await page.evaluate(() => { window.__novaBase.load(btoa('esto no es una base de datos, ni de lejos'), 'mala.accdb'); });
  await settle();
  assert.ok(dialogs.length > before && /No se pudo abrir/.test(dialogs.at(-1)), dialogs.at(-1));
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
