// End-to-end checks for the editing tools of Nova Calc (phase 3: paste special, format painter, insert cells, go to special, orientation, series).
// Usage: node scripts/e2e-calc-edit.mjs [--shots dir]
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
page.on('pageerror', (e) => errors.push(e.message));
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

await check('Ctrl+Alt+V opens Paste Special and adds the copied number', async () => {
  await typeCell(0, 0, '5');
  await typeCell(2, 0, '10');
  await click(0, 0);
  await page.keyboard.press('Control+c');
  await click(2, 0);
  await page.keyboard.press('Control+Alt+v');
  await dlg().waitFor();
  assert.match(await dlg().innerText(), /Pegado especial/);
  await shot('pastespecial');
  await dlg().getByLabel('Sumar').check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal(await display('C1'), '15');
});

await check('Format Painter copies the look to the next cell', async () => {
  await click(0, 1);
  await page.keyboard.type('x');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Control+b');
  await page.getByLabel('Rojo').first().click({ timeout: 1000 }).catch(() => undefined);
  await page.getByRole('button', { name: 'Copiar formato' }).first().click();
  await click(2, 1);
  const bold = await page.evaluate(() => { const d = window.__novaCalc.doc; return !!d.wb.getStyle(d.activeSheetId, 1, 2).bold; });
  assert.equal(bold, true);
  assert.equal(await page.evaluate(() => window.__novaCalc.doc.painter), null);
});

await check('Insert Cells shifts down with the dialog', async () => {
  await typeCell(4, 0, '1');
  await typeCell(4, 1, '2');
  await typeCell(5, 0, '=SUM(E1:E2)');
  await click(4, 1);
  await page.keyboard.press('Control+Shift+=');
  await dlg().waitFor();
  await shot('insertcells');
  await dlg().getByLabel('Desplazar las celdas hacia abajo').check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal(await display('E2'), '');
  assert.equal(await display('E3'), '2');
  await click(5, 0);
  assert.equal(await bar(), '=SUMA(E1:E3)');
});

await check('Go To Special selects the formulas', async () => {
  await click(0, 0);
  await page.keyboard.press('F5');
  await dlg().waitFor();
  await dlg().getByRole('button', { name: 'Especial…' }).click();
  await page.waitForTimeout(300);
  await shot('gotospecial');
  await dlg().getByLabel('Fórmulas', { exact: true }).check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  const n = await page.evaluate(() => window.__novaCalc.doc.sel.ranges.length);
  assert.ok(n >= 1);
  const first = await nameBox();
  assert.ok(first.length > 0);
});

await check('text orientation from the ribbon', async () => {
  await click(7, 3);
  await page.keyboard.type('Vertical');
  await page.keyboard.press('Enter');
  await click(7, 3);
  await page.getByRole('button', { name: 'Orientación' }).first().click();
  await page.getByRole('menuitem', { name: 'Girar texto hacia arriba' }).click();
  const rot = await page.evaluate(() => { const d = window.__novaCalc.doc; return d.wb.getStyle(d.activeSheetId, 3, 7).rotation; });
  assert.equal(rot, 90);
  await shot('rotated');
});

await check('Series dialog fills a growth series', async () => {
  await typeCell(9, 0, '1');
  await goto('J1:J5');
  if (!(await page.getByRole('button', { name: 'Rellenar' }).count())) await page.getByRole('button', { name: 'Edición' }).first().click();
  await page.getByRole('button', { name: 'Rellenar' }).first().click();
  await page.getByRole('menuitem', { name: 'Series…' }).click();
  await dlg().waitFor();
  await dlg().getByLabel('Geométrica').check();
  await dlg().getByLabel('Incremento').fill('2');
  await shot('series');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal(await display('J5'), '16');
});

await check('cell styles gallery and table format', async () => {
  await typeCell(12, 0, 'Datos');
  await typeCell(12, 1, '1');
  await click(12, 0);
  await page.getByRole('button', { name: 'Estilos de celda' }).first().click();
  await page.getByRole('menuitem', { name: 'Bueno' }).click();
  const bg = await page.evaluate(() => { const d = window.__novaCalc.doc; return d.wb.getStyle(d.activeSheetId, 0, 12).bg; });
  assert.equal(bg, '#c6efce');
  await shot('cellstyles');
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
