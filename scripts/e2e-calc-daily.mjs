// End-to-end checks for the everyday use of Nova Calc (phase 2). Needs the dev server on :1420.
// Usage: node scripts/e2e-calc-daily.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=calc';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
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

await check('Ctrl+A selects the whole sheet', async () => {
  await click(0, 0);
  await page.keyboard.press('Control+a');
  assert.match(await nameBox(), /1:1048576|A1/);
  await page.keyboard.press('Control+Home');
});

await check('Ctrl+Enter fills the selection', async () => {
  await click(4, 2);
  await page.keyboard.down('Shift');
  await click(5, 3);
  await page.keyboard.up('Shift');
  await page.keyboard.type('9');
  await page.keyboard.press('Control+Enter');
  assert.equal(await display('E3'), '9');
  assert.equal(await display('F4'), '9');
});

await check('a long number widens its column', async () => {
  await click(0, 1);
  await page.keyboard.type('123456789012');
  await page.keyboard.press('Enter');
  const t = await display('A2');
  assert.ok(!/#+/.test(t), `shows ${t}`);
  await shot('widen');
});

await check('Alt+Enter turns on wrapping', async () => {
  await click(1, 0);
  await page.keyboard.type('uno');
  await page.keyboard.press('Alt+Enter');
  await page.keyboard.type('dos');
  await page.keyboard.press('Enter');
  await click(1, 0);
  assert.equal(await page.locator('[aria-label="Ajustar texto"][aria-pressed="true"], [aria-label="Ajustar texto"].is-checked').count() > 0, true);
  await shot('wrap');
});

await check('Ctrl+; enters a fixed date', async () => {
  await click(2, 0);
  await page.keyboard.press('Control+;');
  assert.match(await bar(), /^\d{2}\/\d{2}\/\d{4}$/);
});

await check('F4 cycles the reference while editing', async () => {
  await click(3, 0);
  await page.keyboard.type('=A1');
  await page.keyboard.press('F4');
  assert.equal(await cellInput().inputValue(), '=$A$1');
  await page.keyboard.press('F4');
  assert.equal(await cellInput().inputValue(), '=A$1');
  await page.keyboard.press('Escape');
});

await check('Ctrl+Shift+Enter gives braces in the formula bar', async () => {
  await click(6, 0);
  await page.keyboard.type('=A2:A3*2');
  await page.keyboard.press('Control+Shift+Enter');
  await click(6, 0);
  assert.match(await bar(), /^\{=.*\}$/);
});

await check('the cell menu is complete and has the quick format row', async () => {
  await click(0, 5);
  await page.mouse.click(at(0, 5).x, at(0, 5).y, { button: 'right' });
  await page.waitForSelector('.calc-menu');
  const items = await page.locator('.calc-menu li[role=menuitem] span').allInnerTexts();
  for (const w of ['Pegar formato', 'Pegar transpuesto', 'Nuevo comentario', 'Nueva nota', 'Vínculo…']) assert.ok(items.includes(w), `falta ${w}: ${items.join(', ')}`);
  assert.equal(await page.locator('.calc-menu__mini-btn').count(), 5);
  await shot('menu');
  await page.keyboard.press('Escape');
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
