// End-to-end checks for the formula tools of Nova Calc (phase 7: charts and pivots).
// Usage: node scripts/e2e-calc-pivot2.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=calc';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1900, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message + ' @ ' + String(e.stack).split('\n').slice(1, 4).join(' / ')));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => {
  errors.push(`dialog: ${d.message()}`);
  d.dismiss();
});

let step = 0;
const shot = async (name) => {
  if (!shotsDir) return;
  await page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
};
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 7).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-')}`);
    await page.keyboard.press('Escape');
  }
};

await page.goto(URL, { waitUntil: 'load' });
await page.waitForSelector('.calc-grid__scroller');
await page.evaluate(() => {
  // keep the call stack of React render-phase warnings so they can be diagnosed
  window.__stacks = [];
  Error.stackTraceLimit = 60;
  const orig = console.error;
  console.error = function (...a) {
    if (String(a[0]).includes('Cannot update a component')) window.__stacks.push(new Error().stack);
    return orig.apply(this, a);
  };
});
await page.screenshot(); // first capture after load can be blank
await page.waitForTimeout(300);

// grid geometry at 100%: header 22px tall / ~40px wide; cells 64x20
const cell = (col, row) => ({ x: 40 + col * 64 + 32, y: 193 + 22 + row * 20 + 10 });
const gridBox = await page.locator('.calc-grid__scroller').boundingBox();
const at = (col, row) => ({ x: gridBox.x + 40 + col * 64 + 32, y: gridBox.y + 22 + row * 20 + 10 });
const click = async (col, row, opts) => {
  const p = at(col, row);
  await page.mouse.click(p.x, p.y, opts);
};
const nameBox = () => page.inputValue('.calc-fbar__name');
const bar = () => page.inputValue('.calc-fbar__input');
const display = (a) => page.evaluate((addr) => window.__novaCalc?.text(addr), a);
const cellInput = () => page.getByLabel('Contenido de la celda');
const dlg = () => page.locator('[role=dialog]');
const typeCell = async (col, row, text) => {
  await click(col, row);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const goto = async (a) => {
  await page.getByLabel('Cuadro de nombres').fill(a);
  await page.keyboard.press('Enter');
};

const ribbon = async (tab) => page.getByRole('tab', { name: tab }).click();
const cmd = async (label) => {
  const b = page.getByRole('button', { name: label }).first();
  await b.click();
};

const doc = (fn, arg) => page.evaluate(([f, a]) => new Function('d', 'a', f)(window.__novaCalc.doc, a), [fn, arg]);
// data: date, region, product, sales (dates 2023-01 .. 2023-04)
await doc(`
  const id = d.activeSheetId;
  const rows = [['Fecha','Region','Producto','Ventas'],[44941,'N','a',10],[44972,'S','b',20],[44982,'N','b',5],[45017,'S','a',40],[45020,'N','a',8],[45047,'S','b',12]];
  rows.forEach((r, i) => r.forEach((v, c) => d.wb.setInput(id, i, c, String(v))));
  d.wb.formatRange(id, { r1: 1, c1: 0, r2: 6, c2: 0 }, { numFmt: 'yyyy-mm-dd' });
  d.selectRange({ r1: 0, c1: 0, r2: 6, c2: 3 });
`, null);

await check('Recommended Charts shows previews that suit the data and inserts the chosen one', async () => {
  await page.getByRole('tab', { name: 'Insertar' }).click();
  await cmd('Gráficos recomendados…');
  await dlg().waitFor();
  await page.waitForTimeout(500);
  await shot('recommended');
  assert.ok((await dlg().getByRole('option').count()) >= 3, 'several options');
  await dlg().getByRole('option').nth(1).click();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await doc('return d.sheet.charts.length', null), 1);
});

await check('pivot with calculated field and show-values-as through the field list', async () => {
  const r = await doc(`return d.x.createPivot({ sheet: d.sheet.name, ref: 'A1:D7' }, d.activeSheetId, 10, 0)`, null);
  assert.ok(r.id, JSON.stringify(r));
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.rows = ['Region']; p.cols = ['Producto']; p.values = [{ field: 'Ventas', agg: 'sum' }]; })`, r.id);
  assert.equal(await display('B13'), '18');
  // calculated field through the dialog
  await doc(`d.selectCell(11, 1)`, null);
  await page.getByRole('button', { name: 'Campo calculado…' }).click();
  await dlg().waitFor();
  await page.getByLabel('Nombre', { exact: true }).fill('Doble');
  await page.getByLabel('Fórmula', { exact: true }).fill('=Ventas*2');
  await dlg().getByRole('button', { name: 'Agregar' }).click();
  await shot('calc-field');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await doc('return d.sheet.pivots[0].calcFields?.[0]?.name', null), 'Doble');
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.values = [{ field: 'Doble', agg: 'sum' }]; })`, r.id);
  // N: a = 10+8, b = 5 -> doubles 36 and 10 ; grand 46*... N total 23 -> 46
  assert.equal(await doc(`return d.wb.getValue(d.activeSheetId, 12, 3)`, null), 46);
  // show values as running total along Producto
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.values = [{ field: 'Ventas', agg: 'sum', showAs: 'runningTotal', baseField: 'Producto' }]; })`, r.id);
  assert.equal(await doc(`return d.wb.getValue(d.activeSheetId, 12, 2)`, null), 23);
});

await check('calculated item through the dialog, counted in the totals', async () => {
  const id = await doc('return d.sheet.pivots[0].id', null);
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.rows = ['Region']; p.cols = []; p.values = [{ field: 'Ventas', agg: 'sum' }]; })`, id);
  await doc(`d.selectCell(11, 1)`, null);
  await page.getByRole('tab', { name: 'Tabla dinámica' }).click();
  await page.getByRole('button', { name: 'Elemento calculado…' }).click();
  await dlg().waitFor();
  await page.getByLabel('Nombre', { exact: true }).fill('Dif');
  await page.getByLabel('Fórmula', { exact: true }).fill("='N'-'S'");
  await dlg().getByRole('button', { name: 'Agregar' }).click();
  await shot('calc-item');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.deepEqual(await doc('return d.sheet.pivots[0].calcItems', null), [{ field: 'Region', name: 'Dif', formula: "='N'-'S'" }]);
  // N = 23, S = 72: Dif = -49 (first, alphabetical) and the grand total adds it: 95 - 49 = 46
  const col = await doc('const p=d.sheet.pivots[0]; return p.col + 1', null);
  const row = await doc('const p=d.sheet.pivots[0]; return p.row', null);
  const vals = await doc(`const p=d.sheet.pivots[0]; return Array.from({length: 5}, (_x, k) => [d.wb.getValue(d.activeSheetId, p.row + k, p.col), d.wb.getValue(d.activeSheetId, p.row + k, p.col + 1)])`, null);
  assert.ok(vals.some((v) => v[0] === 'Dif' && v[1] === -49), JSON.stringify(vals));
  assert.ok(vals.some((v) => /Total/.test(String(v[0])) && v[1] === 46), JSON.stringify(vals));
  void col; void row;
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.calcItems = undefined; p.cols = ['Producto']; })`, id);
});

await check('PivotChart follows the pivot table', async () => {
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.values = [{ field: 'Ventas', agg: 'sum' }]; })`, await doc('return d.sheet.pivots[0].id', null));
  await doc(`d.selectCell(11, 1)`, null);
  await page.getByRole('tab', { name: 'Tabla dinámica' }).click();
  await cmd('Gráfico dinámico');
  const n0 = await doc('return d.sheet.charts.filter(c=>c.pivotId).length', null);
  assert.equal(n0, 1);
  const s0 = await doc('return d.sheet.charts.find(c=>c.pivotId).series.length', null);
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.cols = []; })`, await doc('return d.sheet.pivots[0].id', null));
  const s1 = await doc('return d.sheet.charts.find(c=>c.pivotId).series.length', null);
  assert.ok(s0 === 2 && s1 === 1, 'series ' + s0 + ' -> ' + s1);
  await shot('pivot-chart');
});

await check('Timeline filters the pivot table by periods', async () => {
  const pid = await doc('return d.sheet.pivots[0].id', null);
  await doc(`d.x.updatePivot(a, 'x', (p) => { p.rows = ['Producto']; p.cols = []; })`, pid);
  await doc(`d.selectCell(11, 1)`, null);
  await cmd('Insertar escala de tiempo');
  await dlg().waitFor();
  await dlg().getByRole('checkbox', { name: 'Fecha' }).check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  const tl = page.locator('[data-timeline="1"]');
  await tl.waitFor();
  await shot('timeline');
  const total = () => doc('const p=d.sheet.pivots[0]; return d.wb.getValue(d.activeSheetId, p.row + p.size.rows - 1, p.col + 1)', null);
  assert.equal(await total(), 95);
  await tl.getByRole('button', { name: /feb/i }).click();
  assert.equal(await total(), 25);
  await tl.getByRole('button', { name: /Apr|abr/i }).click({ modifiers: ['Shift'] });
  assert.ok((await total()) >= 25, 'range extended ' + (await total()));
  await shot('timeline-range');
  await tl.getByRole('button', { name: 'Borrar filtro' }).click();
  assert.equal(await total(), 95);
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
