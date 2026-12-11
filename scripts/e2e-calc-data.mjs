// End-to-end checks for the formula tools of Nova Calc (phase 5: data tools).
// Usage: node scripts/e2e-calc-data.mjs [--shots dir]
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
const fill = (rows) => doc('a.forEach((r,i)=>r.forEach((v,j)=>d.wb.setInput(d.activeSheetId,i,j,String(v))))', rows);

await check('Text to Columns splits a column by commas and types the pieces', async () => {
  await fill([['a,1,2.5'], ['b,2,x'], ['"c,d",3,4']]);
  await goto('A1:A3');
  await ribbon('Datos');
  await cmd('Texto en columnas…');
  await dlg().waitFor();
  await dlg().getByRole('checkbox', { name: 'Coma', exact: true }).check();
  
  await shot('text-to-columns');
  await page.getByRole('textbox', { name: 'Destino' }).fill('A1');
  await page.getByLabel('Reemplazar el contenido de las celdas de destino').check();
  await dlg().getByRole('button', { name: 'Finalizar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('A1'), 'a');
  assert.equal(await display('B2'), '2');
  assert.equal(await display('A3'), 'c,d');
  assert.equal(await display('C1'), '2,5');
  await page.keyboard.press('Control+z');
  assert.equal(await display('B1'), '');
});

await check('Subtotal inserts rows, outline levels and formulas, and Remove All undoes them', async () => {
  await doc('d.wb.setCell(d.activeSheetId,0,0,null)', null);
  await doc('d.selectRange({r1:0,c1:0,r2:20,c2:5}); d.clearAll?.()', null);
  await fill([['Zona', 'Venta'], ['Este', 7], ['Norte', 10], ['Norte', 20], ['Sur', 5], ['Sur', 15]]);
  await goto('A1:B6');
  await cmd('Subtotal…');
  await dlg().waitFor();
  await shot('subtotal-dialog');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('A3'), 'Total Este');
  assert.equal(await display('B3'), '7');
  assert.equal(await display('A6'), 'Total Norte');
  assert.equal(await display('B6'), '30');
  assert.equal(await display('A9'), 'Total Sur');
  assert.equal(await display('B10'), '57');
  assert.equal(await display('A10'), 'Total general');
  assert.equal(await doc('return d.sheet.outline.rows.get(1)', null), 2);
  assert.equal(await doc('return d.sheet.outline.rows.get(2)', null), 1);
  await shot('subtotal-result');
});

await check('level buttons and group buttons of the gutter collapse and expand the rows', async () => {
  const hidden = () => doc('return [...d.sheet.hiddenRows].sort((a,b)=>a-b)', null);
  const w = await page.evaluate(() => window.__novaCalc.doc.sheet.outline.rows.size);
  assert.ok(w > 0);
  // level button "1" is at the top of the strip, left of the row numbers
  await page.mouse.click(gridBox.x + 7, gridBox.y + 11);
  const h1 = await hidden();
  assert.equal(h1.length, 8, 'level 1 keeps only the header and the grand total: ' + h1);
  await shot('outline-level1');
  await page.mouse.click(gridBox.x + 7 + 14 * 2, gridBox.y + 11);
  assert.deepEqual(await hidden(), []);
  await page.mouse.click(gridBox.x + 7 + 14, gridBox.y + 11);
  assert.equal((await hidden()).length, 5, 'level 2 shows the subtotals only');
  await shot('outline-level2');
  await page.mouse.click(gridBox.x + 7 + 14 * 2, gridBox.y + 11);
});

await check('Remove All subtotals brings back the original rows', async () => {
  await goto('A1:B11');
  await cmd('Subtotal…');
  await dlg().waitFor();
  await dlg().getByRole('button', { name: 'Quitar todos' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('A3'), 'Norte');
  assert.equal(await display('B6'), '15');
  assert.equal(await doc('return d.sheet.outline ? d.sheet.outline.rows.size : 0', null), 0);
});

await check('Advanced Filter hides the rows that fail the criteria and Show All brings them back', async () => {
  await fill([['Zona', 'Venta'], ['Este', 7], ['Norte', 10], ['Norte', 20]]);
  await doc('const id=d.activeSheetId; d.wb.setInput(id,0,4,"Zona"); d.wb.setInput(id,1,4,"Norte"); d.wb.setInput(id,0,5,"Venta"); d.wb.setInput(id,1,5,">15")', null);
  await goto('A1:B4');
  await cmd('Filtro avanzado…');
  await dlg().waitFor();
  await page.getByLabel('Rango de la lista').fill('A1:B4');
  await page.getByLabel('Rango de criterios').fill('E1:F2');
  await shot('advanced-filter-dialog');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.deepEqual(await doc('return [...d.sheet.filterHidden].sort()', null), [1, 2]);
  await shot('advanced-filter-result');
  await cmd('Filtro avanzado…');
  await dlg().waitFor();
  await dlg().getByRole('button', { name: 'Mostrar todo' }).click();
  assert.deepEqual(await doc('return [...d.sheet.filterHidden]', null), []);
});

await check('Flash Fill (Ctrl+E) learns the pattern from an example', async () => {
  await doc('d.wb.sheets[0].cells.clear(); d.wb.setInput(d.activeSheetId,0,0,"x")', null);
  await fill([['Ana García'], ['Luis Pérez'], ['María Ruiz'], ['Pedro Soto']]);
  await doc('d.wb.setInput(d.activeSheetId,0,1,"Ana")', null);
  await goto('B2');
  await page.keyboard.press('Control+e');
  assert.equal(await display('B2'), 'Luis');
  assert.equal(await display('B4'), 'Pedro');
  await shot('flash-fill');
  await page.keyboard.press('Control+z');
  assert.equal(await display('B2'), '');
});

await check('Goal Seek changes the input cell until the formula reaches the goal', async () => {
  await fill([['3'], ['=A1*2+3']]);
  await goto('A2');
  await cmd('Análisis de hipótesis');
  await page.getByRole('menuitem', { name: 'Buscar objetivo…' }).click();
  await dlg().waitFor();
  await page.getByLabel('Con el valor').fill('10');
  await page.getByLabel('Para cambiar la celda').fill('A1');
  await shot('goal-seek');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await page.getByTestId('gs-result').waitFor();
  await shot('goal-seek-result');
  await dlg().getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await display('A1'), '3,5');
  assert.equal(await display('A2'), '10');
});

await check('Consolidate adds ranges by labels', async () => {
  await doc('d.wb.sheets[0].cells.clear()', null);
  await fill([['', 'Q1', 'Q2'], ['Norte', 1, 2], ['Sur', 3, 4], [], ['', 'Q1', 'Q2'], ['sur', 10, 20], ['Este', 5, 6]]);
  await goto('H1');
  await cmd('Consolidar…');
  await dlg().waitFor();
  await page.getByLabel('Referencia', { exact: true }).fill('A1:C3');
  await dlg().getByRole('button', { name: 'Agregar' }).click();
  await page.getByLabel('Referencia', { exact: true }).fill('A5:C7');
  await dlg().getByRole('button', { name: 'Agregar' }).click();
  await dlg().getByRole('checkbox', { name: 'Fila superior' }).check();
  await dlg().getByRole('checkbox', { name: 'Columna izquierda' }).check();
  await shot('consolidate');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('H3'), 'Sur');
  assert.equal(await display('I3'), '13');
  assert.equal(await display('J4'), '6');
});

await check('Forecast Sheet writes the history, the forecast and its limits as formulas', async () => {
  await doc('d.wb.sheets[0].cells.clear()', null);
  await fill([[1, 10], [2, 12], [3, 14.5], [4, 15.5], [5, 18]]);
  await page.waitForTimeout(500);
  await goto('A1:B5');
  assert.equal(await nameBox(), 'A1:B5');
  await cmd('Hoja de previsión…');
  await dlg().waitFor();
  await shot('forecast-dialog');
  await dlg().getByRole('button', { name: 'Crear' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('A7'), '6');
  assert.equal(await display('C7'), '19,85');
  assert.equal(await doc('return d.wb.sheets.length', null), 2);
  await shot('forecast-sheet');
});

await check('Data Table recalculates the block for the row and column inputs, and follows the inputs', async () => {
  await page.waitForTimeout(300);
  await doc('d.wb.sheets[0].cells.clear()', null);
  await fill([[2], [3], ['=A1*10+A2']]);
  await doc('const id=d.activeSheetId; d.wb.setInput(id,0,3,"=A3"); d.wb.setInput(id,0,4,"1"); d.wb.setInput(id,0,5,"2"); [5,6,7].forEach((v,i)=>d.wb.setInput(id,i+1,3,String(v)))', null);
  await goto('D1:F4');
  await cmd('Análisis de hipótesis');
  await page.getByRole('menuitem', { name: 'Tabla de datos…' }).click();
  await dlg().waitFor();
  await page.getByLabel('Celda de entrada (fila)').fill('A1');
  await page.getByLabel('Celda de entrada (columna)').fill('A2');
  await shot('data-table-dialog');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('E2'), '15');
  assert.equal(await display('F4'), '27');
  await shot('data-table');
  // changing the formula changes the table in the same step
  await typeCell(0, 2, '=A1*100+A2');
  assert.equal(await display('A3'), '203');
  assert.equal(await display('E2'), '105');
  await page.keyboard.press('Control+z');
  assert.equal(await display('E2'), '15');
});

await check('Scenario Manager adds, shows and summarises scenarios', async () => {
  await doc('d.wb.sheets[0].cells.clear()', null);
  await fill([[2], [3], ['=A1*10+A2']]);
  await cmd('Análisis de hipótesis');
  await page.getByRole('menuitem', { name: 'Administrador de escenarios…' }).click();
  await dlg().waitFor();
  await dlg().getByRole('button', { name: 'Agregar…' }).click();
  await page.getByLabel('Nombre del escenario').fill('Alto');
  await page.getByLabel('Celdas cambiantes', { exact: true }).fill('A1:A2');
  await dlg().getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#sc-v0').fill('9');
  await page.locator('#sc-v1').fill('1');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await shot('scenario-manager');
  await dlg().getByRole('button', { name: 'Mostrar' }).click();
  assert.equal(await display('A1'), '9');
  assert.equal(await display('A3'), '91');
  await page.getByLabel('Celdas de resultado del resumen').fill('A3');
  await dlg().getByRole('button', { name: 'Resumen' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await doc('return d.sheet.name', null), 'Resumen del escenario');
  assert.equal(await display('D7'), '91');
  assert.equal(await display('E7'), '91');
  assert.equal(await display('E4'), '9');
  await shot('scenario-summary');
});

await check('Import Text reads a file with the chosen delimiter and types the columns', async () => {
  await doc('d.activateSheet(d.wb.sheets[0].id)', null);
  await doc('d.wb.sheets[0].cells.clear()', null);
  await goto('A1');
  await cmd('Importar texto…');
  await dlg().waitFor();
  await page.getByLabel('Archivo de texto').setInputFiles({ name: 'datos.txt', mimeType: 'text/plain', buffer: Buffer.from('nombre;edad;alta\nAna;31;01/02/2020\nLuis;27;15/03/2021\n', 'utf8') });
  await dlg().getByRole('checkbox', { name: 'Tabulación' }).uncheck();
  await dlg().getByRole('checkbox', { name: 'Punto y coma' }).check();
  await page.getByRole('textbox', { name: 'Destino' }).fill('A1');
  await shot('import-text');
  await dlg().getByRole('button', { name: 'Importar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await display('A2'), 'Ana');
  assert.equal(await display('B3'), '27');
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
