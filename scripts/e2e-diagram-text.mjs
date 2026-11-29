// Nova Diagram, connectors and text (phase 5), in a real browser (Edge). Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-diagram-text.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=diagram';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new globalThis.URL(URL).origin });
const errors = [];
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));

let step = 0;
const shot = async (name) => {
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
};
const results = [];
const check = async (name, fn) => {
  try {
    await reset();
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 7).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-')}`);
  }
};
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = (ms = 150) => page.waitForTimeout(ms);
const reset = async () => {
  await page.keyboard.press('Escape');
  await ev(() => { const c = window.__novaDiagram.ctl; c.finishText(false); c.reset(); c.closeFind(); c.pane = 'none'; c.avoid = true; c.setZoom(100); });
  await ev(() => { const el = document.querySelector('.dg-scroller'); el.scrollLeft = 130; el.scrollTop = 130; });
  await settle();
};
const addAt = (stencil, x, y, text = '') =>
  ev(([s, x, y, text]) => { const c = window.__novaDiagram.ctl; const id = c.addStencil(s, { x, y }).id; if (text) c.setText(id, text); c.clearSelection(); return id; }, [stencil, x, y, text]);
const link = (a, b, pa = 'auto', pb = 'auto') =>
  ev(([a, b, pa, pb]) => { const c = window.__novaDiagram.ctl; c.addConnectorBetween({ shape: a, port: pa }, { shape: b, port: pb }); const id = c.selConnectors[0]; c.clearSelection(); return id; }, [a, b, pa, pb]);
const shapes = () => ev(() => window.__novaDiagram.ctl.basePage.shapes);
const conns = () => ev(() => window.__novaDiagram.ctl.basePage.connectors);
/** A point of the page on screen. */
const at = (x, y) => ev(([x, y]) => { const m = document.querySelector('svg.dg-svg').getScreenCTM(); const p = new DOMPoint(x, y).matrixTransform(m); return { x: p.x, y: p.y }; }, [x, y]);
const mid = async (id) => { const b = await page.locator(`[data-shape-id="${id}"] path`).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const pathOf = (id) => page.locator(`[data-connector-id="${id}"] path`).first().getAttribute('d');
const drag = async (a, b) => {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
  await settle();
};
const box = () => page.getByRole('textbox', { name: 'Texto de la forma' });
const tab = (n) => page.getByRole('tab', { name: n, exact: true }).click();
const ribbon = (id) => page.locator(`.nv-ribbon [data-nv-item="${id}"], .nv-group-popover [data-nv-item="${id}"]`).first();
/** Opens the font group when the ribbon has folded it. */
const fontGroup = async () => {
  const folded = page.locator('[data-nv-item="group:font"]');
  if (await folded.count()) await folded.click();
};
/** Selects some letters of the open editor, as dragging over them would. */
const selectText = async (from, to) => {
  await box().press('Control+a');
  await box().press('ArrowLeft');
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < from; i++) await page.keyboard.press('ArrowRight');
  for (let i = from; i < to; i++) await page.keyboard.press('Shift+ArrowRight');
  await settle(80);
};

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.dg-app', { timeout: 90000 });
await page.waitForFunction(() => window.__novaDiagram);

await check('a new connector goes around the shape in its way, and stops doing it when told', async () => {
  const a = await addAt('process', 150, 300, 'A');
  await addAt('process', 400, 300, 'En medio');
  const b = await addAt('process', 650, 300, 'B');
  const k = await link(a, b, 1, 3);
  const around = await pathOf(k);
  assert.ok(around.split('L').length > 3, around);
  await shot('esquiva');
  await ev((k) => window.__novaDiagram.ctl.setSelection([], [k]), k);
  await tab('Inicio');
  await ribbon('routeMenu').click();
  await page.getByRole('menuitem', { name: 'Esquivar formas' }).click();
  await settle();
  assert.equal((await pathOf(k)).split('L').length, 2);
});

await check('a stretch is dragged by its diamond, follows both shapes and can be reset', async () => {
  const a = await addAt('process', 200, 200);
  const b = await addAt('process', 550, 420);
  const k = await link(a, b, 1, 3);
  const line = await mid(a);
  await ev((k) => window.__novaDiagram.ctl.setSelection([], [k]), k);
  await settle();
  const handles = page.locator(`[data-segment-for="${k}"]`);
  assert.ok((await handles.count()) >= 3);
  // the upright stretch in the middle goes sideways
  const h = await handles.nth(1).boundingBox();
  const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  await drag(from, { x: from.x + 90, y: from.y });
  let c = (await conns())[0];
  assert.ok(c.bends.length >= 2, JSON.stringify(c.bends));
  const x = c.bends[0].x;
  await shot('tramo-movido');
  await ev(() => { const c = window.__novaDiagram.ctl; c.selectAll(); c.nudge(8, 8); });
  c = (await conns())[0];
  assert.equal(c.bends[0].x, x + 8);
  await ev((k) => window.__novaDiagram.ctl.setSelection([], [k]), k);
  await settle();
  await page.mouse.click(line.x, line.y + 250, { button: 'right' });
  await page.keyboard.press('Escape');
  await ev((k) => { const c = window.__novaDiagram.ctl; c.setSelection([], [k]); c.resetRoute(); }, k);
  assert.equal((await conns())[0].bends, undefined);
});

await check('the label of a connector is dragged elsewhere and written with a double click', async () => {
  const a = await addAt('process', 200, 300);
  const b = await addAt('process', 600, 300);
  const k = await link(a, b, 1, 3);
  await ev((k) => window.__novaDiagram.ctl.setText(k, 'envío'), k);
  await settle();
  const label = page.locator(`[data-connector-id="${k}"] rect`);
  const r = await label.boundingBox();
  const c = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  await drag(c, { x: c.x + 20, y: c.y - 60 });
  const moved = (await conns())[0];
  assert.deepEqual(moved.labelOffset, { x: 20, y: -60 });
  const r2 = await label.boundingBox();
  assert.ok(Math.abs(r2.y - r.y + 60) < 2);
  await shot('rotulo-movido');
  await page.mouse.dblclick(r2.x + r2.width / 2, r2.y + r2.height / 2);
  await box().fill('enviado');
  await box().press('Control+Enter');
  await settle();
  assert.equal((await conns())[0].text, 'enviado');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal((await conns())[0].labelOffset, undefined);
});

await check('a shape let go on a connector goes into it, dragged on the canvas or from the panel', async () => {
  const a = await addAt('process', 150, 250, 'A');
  const b = await addAt('process', 700, 250, 'B');
  await link(a, b, 1, 3);
  const c = await addAt('process', 430, 430, 'C');
  const from = await mid(c);
  const to = await at(430, 252);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await settle();
  assert.equal(await page.locator('.dg-insert').count(), 1, 'the connector is marked');
  await shot('insertar');
  await page.mouse.up();
  await settle();
  let k = await conns();
  assert.deepEqual(k.map((x) => [x.from.shape, x.to.shape]), [[a, c], [c, b]]);
  assert.equal(await page.locator('.dg-insert').count(), 0);
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal((await conns()).length, 1);
  // from the panel of shapes
  const target = await at(430, 250);
  const rect = await page.locator('.dg-scroller').boundingBox();
  await page.locator('.dg-panel [data-stencil="decision"]').first().dragTo(page.locator('.dg-scroller'), { targetPosition: { x: target.x - rect.x, y: target.y - rect.y } });
  await settle();
  k = await conns();
  assert.equal(k.length, 2);
  assert.equal((await shapes()).at(-1).stencil, 'decision');
});

await check('crossing connectors hop, and the page can turn the hops off', async () => {
  await ev(() => {
    const c = window.__novaDiagram.ctl;
    c.avoid = false;
    c.routing = 'straight';
    c.addConnectorBetween({ x: 100, y: 300 }, { x: 600, y: 300 });
    c.addConnectorBetween({ x: 350, y: 100 }, { x: 350, y: 500 });
    c.routing = 'elbow';
    c.clearSelection();
  });
  await settle();
  const [h] = await conns();
  assert.match(await pathOf(h.id), / A6,6 /);
  await shot('salto');
  await tab('Inicio');
  await ribbon('routeMenu').click();
  await page.getByRole('menuitem', { name: 'Saltos de línea' }).click();
  await settle();
  assert.doesNotMatch(await pathOf(h.id), / A6,6 /);
});

await check('letters get their own format while writing, with the keys and the ribbon', async () => {
  const a = await addAt('process', 350, 250, 'Pedido urgente hoy');
  await ev((a) => window.__novaDiagram.ctl.setBox([a], { w: 260, h: 90 }), a);
  const p = await mid(a);
  await page.mouse.dblclick(p.x, p.y);
  // an editor just focused takes a jump to the start for a fault of the browser and undoes it: nobody types that fast
  await settle(300);
  await selectText(7, 14);
  await page.keyboard.press('Control+b');
  await tab('Inicio');
  await fontGroup();
  await ribbon('diagram.italic').click();
  await settle();
  assert.equal(await box().count(), 1, 'the ribbon does not close the editor');
  assert.equal(await ribbon('diagram.bold').getAttribute('aria-pressed'), 'true');
  await page.locator('select[aria-label="Tamaño de fuente"]').selectOption('20');
  await settle();
  await shot('formato-parcial');
  await box().press('Control+Enter');
  await settle();
  const s = (await shapes())[0];
  assert.deepEqual(s.spans, [{ from: 7, to: 14, bold: true, italic: true, size: 20 }]);
  assert.equal(s.font.bold, false);
  const bold = page.locator(`[data-shape-id="${a}"] tspan`, { hasText: 'urgente' });
  assert.ok((await bold.count()) >= 1);
  // one step of undo for all that was written
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal((await shapes())[0].spans, undefined);
});

await check('formatting all of the text gives it to the shape; Esc leaves it as it was', async () => {
  const a = await addAt('process', 350, 250, 'Todo');
  const p = await mid(a);
  await page.mouse.dblclick(p.x, p.y);
  await page.keyboard.press('Control+b');
  await box().press('Control+Enter');
  await settle();
  let s = (await shapes())[0];
  assert.equal(s.font.bold, true);
  assert.equal(s.spans, undefined);
  await page.mouse.dblclick(p.x, p.y);
  await box().fill('otra cosa');
  await box().press('Escape');
  await settle();
  s = (await shapes())[0];
  assert.equal(s.text, 'Todo');
});

await check('bullets: the button, Enter for another item and an empty one to end', async () => {
  const a = await addAt('process', 350, 280);
  await ev((a) => window.__novaDiagram.ctl.setBox([a], { w: 220, h: 140 }), a);
  const p = await mid(a);
  await page.mouse.dblclick(p.x, p.y);
  await page.keyboard.type('Lista');
  await page.keyboard.press('Enter');
  await tab('Inicio');
  await fontGroup();
  await ribbon('diagram.bullets').click();
  await settle();
  await page.keyboard.type('uno');
  await page.keyboard.press('Enter');
  await page.keyboard.type('dos');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('fin');
  await shot('vinetas-escribiendo');
  // pressing elsewhere keeps it
  const away = await at(80, 80);
  await page.mouse.click(away.x, away.y);
  await settle();
  const s = (await shapes())[0];
  assert.equal(s.text, 'Lista\nuno\ndos\nfin');
  assert.deepEqual(s.bullets, [1, 2]);
  assert.match(await page.locator(`[data-shape-id="${a}"]`).textContent(), /•/);
  await shot('vinetas');
});

await check('wrong words are underlined while writing, and the menu corrects them', async () => {
  const a = await addAt('process', 350, 250);
  await ev((a) => window.__novaDiagram.ctl.setBox([a], { w: 260, h: 90 }), a);
  const p = await mid(a);
  await page.mouse.dblclick(p.x, p.y);
  // the first word of a sentence gets its capital as it is written
  await page.keyboard.type('pedido recivido hoy');
  const wrong = page.locator('.dg-pm .nw-misspelled');
  await wrong.first().waitFor({ timeout: 30000 });
  assert.equal(await wrong.first().textContent(), 'recivido');
  await wrong.first().click({ button: 'right' });
  const menu = page.locator('.nv-sp-menu');
  await menu.waitFor();
  await shot('corrector');
  // Esc closes the menu and the writing goes on
  await page.keyboard.press('Escape');
  await settle();
  assert.equal(await menu.count(), 0);
  assert.equal(await box().count(), 1);
  assert.equal(await box().textContent(), 'Pedido recivido hoy');
  await wrong.first().click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'recibido', exact: true }).click();
  await settle();
  assert.equal(await box().count(), 1);
  await box().press('Control+Enter');
  await settle();
  assert.equal((await shapes())[0].text, 'Pedido recibido hoy');
});

await check('F7 goes through the words of every page and changes them keeping the formats', async () => {
  await addAt('process', 250, 250, 'Almacen central');
  const b = await addAt('process', 550, 250, 'Envio');
  await ev((b) => { const c = window.__novaDiagram.ctl; c.setWritten(b, { text: 'Envio hoy', spans: [{ from: 6, to: 9, bold: true }], bullets: [], font: {} }); c.clearSelection(); }, b);
  await page.locator('.dg-scroller').focus();
  await page.keyboard.press('F7');
  const word = page.locator('[data-testid="spell-word"]');
  await word.waitFor({ timeout: 30000 });
  assert.equal(await word.textContent(), 'Almacen');
  await shot('ortografia');
  await page.locator('#dg-sp-sug').selectOption('Almacén');
  await page.getByRole('button', { name: 'Cambiar', exact: true }).click();
  await settle();
  assert.equal(await word.textContent(), 'Envio');
  await page.locator('#dg-sp-sug').selectOption('Envío');
  await page.getByRole('button', { name: 'Cambiar', exact: true }).click();
  await page.locator('[data-testid="spell-done"]').waitFor();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  const s = await shapes();
  assert.deepEqual(s.map((x) => x.text), ['Almacén central', 'Envío hoy']);
  assert.deepEqual(s[1].spans, [{ from: 6, to: 9, bold: true }]);
});

await check('writing in a turned shape, and undo from the title bar keeps what was written first', async () => {
  const a = await addAt('process', 350, 250, 'base');
  await ev((a) => window.__novaDiagram.ctl.setBox([a], { rot: 30 }), a);
  const p = await mid(a);
  await page.mouse.dblclick(p.x, p.y);
  await box().fill('escrito');
  await page.getByRole('button', { name: 'Deshacer' }).first().click();
  await settle();
  assert.equal(await box().count(), 0);
  assert.equal((await shapes())[0].text, 'base');
  await page.getByRole('button', { name: 'Rehacer' }).first().click();
  await settle();
  assert.equal((await shapes())[0].text, 'escrito');
});

await browser.close();
for (const r of results) console.log(r.join('  '));
if (errors.length) console.log('errors:', errors);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`${results.length - failed}/${results.length} checks`);
process.exit(failed + errors.length ? 1 : 0);
