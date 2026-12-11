// End-to-end checks for the formula tools of Nova Calc (phase 4: auditing arrows, evaluate formula, error checking, watch window, calculation options).
// Usage: node scripts/e2e-calc-formulas.mjs [--shots dir]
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

await check('trace precedents draws arrows and Remove Arrows clears them', async () => {
  await typeCell(0, 0, '1');
  await typeCell(0, 1, '2');
  await typeCell(1, 0, '=SUM(A1:A2)');
  await typeCell(2, 0, '=B1*2');
  await click(2, 0);
  await ribbon('Fórmulas');
  await cmd('Rastrear precedentes');
  assert.equal(await page.evaluate(() => window.__novaCalc.doc.arrows.length), 1);
  await cmd('Rastrear precedentes');
  assert.equal(await page.evaluate(() => window.__novaCalc.doc.arrows.length), 2);
  await shot('arrows');
  await cmd('Quitar flechas');
  assert.equal(await page.evaluate(() => window.__novaCalc.doc.arrows.length), 0);
  await click(0, 0);
  await cmd('Rastrear dependientes');
  assert.equal(await page.evaluate(() => window.__novaCalc.doc.arrows.length), 1);
  await cmd('Quitar flechas');
});

await check('Evaluate Formula steps to the value of the cell', async () => {
  await typeCell(4, 0, '=SI(A1>0;SUMA(A1:A2);0)');
  await click(4, 0);
  await cmd('Evaluar fórmula');
  await dlg().waitFor();
  assert.match(await page.getByTestId('eval-text').innerText(), /^=SI\(A1>0;SUMA\(A1:A2\);0\)/);
  await shot('evaluate-1');
  for (let i = 0; i < 12; i++) {
    const done = await page.getByRole('button', { name: 'Evaluar', exact: true }).isDisabled();
    if (done) break;
    await dlg().getByRole('button', { name: 'Evaluar', exact: true }).click();
  }
  assert.equal((await page.getByTestId('eval-text').innerText()).trim(), '=3');
  await shot('evaluate-done');
  await dlg().getByRole('button', { name: 'Cerrar' }).click();
});

await check('error checking lists the cell with an error and marks it', async () => {
  await typeCell(0, 5, '=1/0');
  await typeCell(0, 6, "'123");
  await cmd('Comprobación de errores');
  await page.getByRole('menuitem', { name: 'Comprobación de errores…', exact: true }).click();
  await dlg().waitFor();
  assert.match(await dlg().innerText(), /Error en la celda A6/);
  await shot('errorcheck');
  await dlg().getByRole('button', { name: 'Siguiente' }).click();
  assert.match(await dlg().innerText(), /Número con formato de texto en la celda A7/);
  await dlg().getByRole('button', { name: 'Convertir en número' }).click();
  assert.match(await dlg().innerText(), /Error en la celda A6/);
  await dlg().getByRole('button', { name: 'Omitir error' }).click();
  assert.match(await dlg().innerText(), /Se completó/);
  await dlg().getByRole('button', { name: 'Cerrar' }).click();
});

await check('Watch Window follows a cell', async () => {
  await click(1, 0);
  await cmd('Ventana Inspección');
  await page.getByRole('button', { name: 'Agregar inspección' }).click();
  await shot('watch');
  assert.match(await page.locator('.calc-pane').innerText(), /B1/);
  await typeCell(0, 0, '10');
  assert.match(await page.locator('.calc-pane').innerText(), /12/);
});

await check('manual calculation waits for F9 and says so in the status bar', async () => {
  await cmd('Opciones de cálculo');
  await page.getByRole('menuitem', { name: 'Manual' }).click();
  await typeCell(0, 0, '1');
  assert.equal(await display('B1'), '12');
  assert.match(await page.locator('.nv-statusbar, footer').last().innerText(), /Calcular/);
  await shot('manual');
  await page.keyboard.press('F9');
  assert.equal(await display('B1'), '3');
  await cmd('Opciones de cálculo');
  await page.getByRole('menuitem', { name: 'Automático', exact: true }).click();
});

await check('iterative calculation resolves a circular reference', async () => {
  await typeCell(8, 0, '=I2+1');
  await typeCell(8, 1, '=I1*0.5');
  assert.match(await page.locator('.nv-statusbar, footer').last().innerText(), /Circular/);
  await cmd('Opciones de cálculo');
  await page.getByRole('menuitem', { name: 'Opciones de cálculo…' }).click();
  await dlg().getByLabel('Habilitar cálculo iterativo').check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal(Number((await display('I1')).replace(',', '.')).toFixed(1), '2.0');
  await shot('iterative');
});

await check('reference colours and argument help while typing a formula', async () => {
  await typeCell(0, 9, '1');
  await click(1, 9);
  await page.keyboard.type('=SUMA(A10;');
  const help = page.getByTestId('arg-help');
  await help.waitFor();
  assert.match(await help.innerText(), /SUMA\(.*número2/);
  await shot('arghelp');
  const colours = await page.evaluate(() => [...document.querySelectorAll('.calc-editor-mirror span')].map((s) => s.style.color));
  assert.equal(colours.length, 1);
  await page.keyboard.press('Escape');
});

await check('Function Library menu inserts a function', async () => {
  await click(3, 12);
  await page.getByRole('button', { name: 'Financieras' }).click();
  await page.getByRole('menuitem', { name: 'VA', exact: true }).click();
  assert.equal(await page.inputValue('.calc-fbar__input'), '=VA(');
  await shot('library');
  await page.keyboard.press('Escape');
});

await check('R1C1 reference style shows and takes references', async () => {
  await click(2, 0);
  await page.getByRole('button', { name: 'Opciones de cálculo' }).click();
  await page.getByRole('menuitem', { name: 'Opciones de cálculo…' }).click();
  await dlg().getByLabel('Estilo de referencia F1C1').check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal(await bar(), '=F[0]C[-1]*2'.replace('F[0]', 'F'));
  await shot('r1c1');
  await typeCell(3, 0, '=FC[-2]+1');
  await click(3, 0);
  assert.equal(await bar(), '=FC[-2]+1');
  await page.getByRole('button', { name: 'Opciones de cálculo' }).click();
  await page.getByRole('menuitem', { name: 'Opciones de cálculo…' }).click();
  await dlg().getByLabel('Estilo de referencia F1C1').uncheck();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal(await bar(), '=B1+1');
});

await check('smart tag on a cell with a problem offers to ignore it', async () => {
  await typeCell(10, 20, "'77");
  await click(10, 20);
  const tag = page.getByTestId('error-tag');
  await tag.waitFor();
  await shot('smarttag-1');
  await tag.click();
  await page.getByRole('menuitem', { name: 'Convertir en número' }).waitFor();
  await shot('smarttag-2');
  await page.getByRole('menuitem', { name: 'Omitir error' }).click();
  assert.equal(await page.getByTestId('error-tag').count(), 0);
  assert.equal(await page.evaluate(() => [...window.__novaCalc.doc.sheet.audit.ignored].join()), '5:0:error,20:10:textNumber');
});

await check('Step In goes inside the formula of the referenced cell', async () => {
  await typeCell(12, 0, '2');
  await typeCell(12, 1, '=M1*3');
  await typeCell(12, 2, '=M2+1');
  await click(12, 2);
  await page.getByRole('button', { name: 'Evaluar fórmula' }).click();
  await dlg().waitFor();
  await dlg().getByRole('button', { name: 'Entrar en' }).click();
  assert.match(await page.getByTestId('eval-text').innerText(), /=M1\*3/);
  await dlg().getByRole('button', { name: 'Salir de' }).click();
  assert.match(await page.getByTestId('eval-text').innerText(), /=M2\+1/);
  await dlg().getByRole('button', { name: 'Cerrar' }).click();
});

await check('Calculate Sheet (Shift+F9) in manual mode', async () => {
  await page.getByRole('button', { name: 'Opciones de cálculo' }).click();
  await page.getByRole('menuitem', { name: 'Manual' }).click();
  await typeCell(12, 0, '10');
  assert.equal(await display('M2'), '6');
  await page.keyboard.press('Shift+F9');
  assert.equal(await display('M2'), '30');
  await page.getByRole('button', { name: 'Opciones de cálculo' }).click();
  await page.getByRole('menuitem', { name: 'Automático', exact: true }).click();
});

await check('colours in the formula bar while editing', async () => {
  await click(14, 0);
  await page.keyboard.type('=A1+B2');
  const n = await page.evaluate(() => document.querySelectorAll('.calc-fbar__mirror span').length);
  assert.equal(n, 2);
  await shot('bar-colours');
  await page.keyboard.press('Escape');
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
