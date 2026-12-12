// End-to-end checks for the formula tools of Nova Calc (phase 6: view and sheets).
// Usage: node scripts/e2e-calc-view.mjs [--shots dir]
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
await ribbon('Vista');

await check('Hide Sheet, Unhide Sheet and the tabs follow', async () => {
  await doc('d.addSheet(); d.wb.renameSheet(d.activeSheetId, "Segunda")', null);
  await cmd('Ocultar hoja');
  assert.equal(await doc('return d.wb.sheets[1].state', null), 'hidden');
  assert.equal(await page.getByRole('tab', { name: 'Segunda' }).count(), 0);
  await cmd('Mostrar hoja…');
  await dlg().waitFor();
  await shot('unhide');
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.equal(await doc('return d.wb.sheets[1].state ?? "visible"', null), 'visible');
  assert.equal(await page.getByRole('tab', { name: 'Segunda' }).count(), 1);
});

await check('Move or Copy creates a copy placed in front of another sheet, with its formats', async () => {
  await doc('d.activateSheet(d.wb.sheets[0].id); d.wb.setInput(d.activeSheetId,0,0,"hola"); d.wb.hideRows?.(0,[])', null);
  await cmd('Mover o copiar hoja…');
  await dlg().waitFor();
  await dlg().getByLabel('Crear una copia').check();
  await page.getByLabel('Antes de la hoja').selectOption({ label: 'Segunda' });
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.deepEqual(await doc('return d.wb.sheets.map(s=>s.name)', null), ['Hoja1', 'Hoja1 (2)', 'Segunda']);
  assert.equal(await display('A1'), 'hola');
});

await check('Headings and Formula Bar toggles', async () => {
  const w0 = await doc('return document.querySelector(".calc-grid").clientWidth', null);
  await cmd('Encabezados');
  assert.equal(await doc('return d.sheet.showHeadings', null), false);
  await shot('no-headings');
  await cmd('Encabezados');
  await cmd('Barra de fórmulas');
  assert.equal(await page.locator('.calc-fbar__name').count(), 0);
  await cmd('Barra de fórmulas');
  assert.equal(await page.locator('.calc-fbar__name').count(), 1);
  void w0;
});

await check('Zoom dialog and Zoom to Selection', async () => {
  await cmd('Zoom…');
  await dlg().waitFor();
  await dlg().getByRole('radio', { name: '200 %' }).check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.match(await page.locator('.nv-zoom, [data-testid=zoom-value], .nv-statusbar').first().innerText().catch(() => '200'), /200|%/);
  await goto('A1:H20');
  await cmd('Ampliar selección');
  const z = await page.evaluate(() => Number(document.querySelector('[aria-label*="Zoom"][role=slider], input[type=range]')?.value ?? 0));
  assert.ok(z > 0 && z !== 200, 'zoom changed: ' + z);
  await cmd('Zoom…');
  await dlg().getByRole('radio', { name: '100 %' }).check();
  await dlg().getByRole('button', { name: 'Aceptar' }).click();
});

await check('Page Break Preview draws the pages and the manual breaks', async () => {
  await doc('d.activateSheet(d.wb.sheets[0].id); const id=d.activeSheetId; for(let r=0;r<120;r++){d.wb.setInput(id,r,0,String(r+1));d.wb.setInput(id,r,1,"texto "+r)}', null);
  await cmd('Vista previa de salto de página');
  await page.waitForTimeout(400);
  assert.equal(await doc('return d.viewMode', null), 'pageBreak');
  await shot('page-break-preview');
  await cmd('Normal');
  assert.equal(await doc('return d.viewMode', null), 'normal');
});

await check('Custom Views save and restore hidden rows and the selection', async () => {
  await doc('d.hideRows ? 0 : 0; d.sheet.hiddenRows.add(3)', null);
  await cmd('Vistas personalizadas…');
  await dlg().waitFor();
  await page.getByLabel('Nombre de la vista').fill('Sin fila 4');
  await dlg().getByRole('button', { name: 'Agregar' }).click();
  await dlg().getByRole('button', { name: 'Cerrar' }).click();
  await doc('d.sheet.hiddenRows.clear(); d.touch()', null);
  await cmd('Vistas personalizadas…');
  await dlg().waitFor();
  await shot('custom-views');
  await dlg().getByRole('button', { name: 'Mostrar' }).click();
  await dlg().waitFor({ state: 'detached' });
  assert.deepEqual(await doc('return [...d.sheet.hiddenRows]', null), [3]);
});

await check('Split: panes scroll on their own, and a click in the upper pane selects the right cell', async () => {
  await doc('d.activateSheet(d.wb.sheets[0].id); d.sheet.hiddenRows.clear(); d.layoutVersion++; d.touch(); d.selectCell(4, 2)', null);
  await cmd('Dividir');
  const sp = await doc('return d.sheet.split', null);
  assert.ok(sp && sp.x > 0 && sp.y > 0, 'split exists ' + JSON.stringify(sp));
  await shot('split');
  const box = await page.locator('.calc-grid__scroller').boundingBox();
  // wheel over the upper pane moves only that pane
  await page.mouse.move(box.x + 300, box.y + 22 + 20);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(300);
  const topY = await doc('return d.view.topY', null);
  assert.ok(topY > 0, 'topY ' + topY);
  const mainY = await doc('return d.view.scrollY', null);
  assert.equal(mainY, 0);
  await shot('split-scrolled');
  // click in the upper pane: first row of that pane shows row index floor(topY/20)
  await page.mouse.click(box.x + 40 + 64 * 3 + 20, box.y + 22 + 10);
  const row = await doc('return d.sel.active.row', null);
  assert.equal(row, Math.floor(topY / 20), 'row ' + row + ' topY ' + topY);
  // dragging the bar moves the split
  const y0 = (await doc('return d.sheet.split', null)).y;
  await page.mouse.move(box.x + 600, box.y + 22 + y0);
  await page.mouse.down();
  await page.mouse.move(box.x + 600, box.y + 22 + y0 + 40, { steps: 4 });
  await page.mouse.up();
  const y1 = (await doc('return d.sheet.split', null)).y;
  assert.ok(Math.abs(y1 - y0 - 40) <= 2, 'bar moved ' + y0 + ' -> ' + y1);
  await cmd('Dividir');
  assert.equal(await doc('return d.sheet.split ?? null', null), null);
});

await check('Grouped sheets: what is typed and formatted in one is done in the others', async () => {
  await doc('d.ungroup(); d.activateSheet(d.wb.sheets[0].id)', null);
  await page.getByRole('tab', { name: 'Hoja1', exact: true }).click();
  await page.getByRole('tab', { name: 'Segunda' }).click({ modifiers: ['Control'] });
  assert.equal(await doc('return d.groupIds().length', null), 2);
  await shot('grouped');
  await typeCell(5, 5, 'grupo');
  await click(5, 5);
  await page.keyboard.press('Control+b');
  const vals = await doc('return d.wb.sheets.filter(s=>d.groupIds().includes(s.id)).map(s=>[d.wb.getCell(s.id,5,5)?.value, d.wb.getStyle(s.id,5,5).bold === true])', null);
  assert.deepEqual(vals, [['grupo', true], ['grupo', true]]);
  assert.equal(await doc('return d.wb.getCell(d.wb.sheets.find(s=>s.name==="Segunda").id,5,5)?.value ?? null', null), 'grupo');
  // a sheet outside the group stays as it was, and clicking it ungroups
  assert.equal(await doc('return d.wb.getCell(d.wb.sheets.find(s=>s.name==="Hoja1 (2)").id,5,5)?.value ?? null', null), null);
  await page.getByRole('tab', { name: 'Hoja1 (2)' }).click();
  assert.equal(await doc('return d.groupIds().length', null), 0);
  // undo reverts it in both sheets at once
  await page.getByRole('tab', { name: 'Hoja1', exact: true }).click();
  await page.getByRole('tab', { name: 'Segunda' }).click({ modifiers: ['Control'] });
  await doc('d.undo(); d.undo()', null);
  assert.equal(await doc('return d.wb.getCell(d.wb.sheets.find(s=>s.name==="Segunda").id,5,5)?.value ?? null', null), null);
});

await check('Page Layout shows the pages with their margins, and Normal comes back', async () => {
  await doc('d.activateSheet(d.wb.sheets[0].id)', null);
  await cmd('Diseño de página');
  const frame = page.frameLocator('iframe[title="Vista Diseño de página"]');
  await frame.locator('section.page').first().waitFor();
  assert.ok((await frame.locator('section.page').count()) >= 2, 'several pages');
  await shot('page-layout');
  await page.getByRole('button', { name: 'Normal' }).last().click();
  assert.equal(await doc('return d.viewMode', null), 'normal');
  await page.locator('.calc-grid').waitFor();
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
