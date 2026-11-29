// Nova Diagram, appearance and page (phase 6), in a real browser (Edge). Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-diagram-look.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=diagram';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true });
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
    await page.keyboard.press('Escape');
  }
};
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = (ms = 150) => page.waitForTimeout(ms);
const reset = async () => {
  await page.keyboard.press('Escape');
  await ev(() => { const c = window.__novaDiagram.ctl; c.finishText(false); c.reset(); c.closeFind(); c.pane = 'none'; c.setZoom(100); });
  await ev(() => { const el = document.querySelector('.dg-scroller'); el.scrollLeft = 130; el.scrollTop = 130; });
  await settle();
};
const addAt = (stencil, x, y, text = '') =>
  ev(([s, x, y, text]) => { const c = window.__novaDiagram.ctl; const id = c.addStencil(s, { x, y }).id; if (text) c.setText(id, text); c.clearSelection(); return id; }, [stencil, x, y, text]);
const select = (...ids) => ev((ids) => window.__novaDiagram.ctl.setSelection(ids, []), ids);
const current = () => ev(() => window.__novaDiagram.ctl.basePage);
const pages = () => ev(() => window.__novaDiagram.ctl.diagram.pages);
const mid = async (id) => { const b = await page.locator(`.dg-shapes [data-shape-id="${id}"] path`).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const tab = (n) => page.getByRole('tab', { name: n, exact: true }).click();
const ribbon = (id) => page.locator(`.nv-ribbon [data-nv-item="${id}"], .nv-group-popover [data-nv-item="${id}"]`).first();
const menu = async (id, name) => {
  await ribbon(id).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
  await settle();
};
const fillOf = (id) => page.locator(`.dg-shapes [data-shape-id="${id}"] path`).first().getAttribute('fill');

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.dg-app', { timeout: 90000 });
await page.waitForFunction(() => window.__novaDiagram);

await check('a theme colours what had no format of its own, and another theme changes it', async () => {
  const a = await addAt('process', 250, 200, 'Tema');
  const b = await addAt('rect', 500, 200, 'Mío');
  await ev((b) => { const c = window.__novaDiagram.ctl; c.setSelection([b]); c.setStyle({ fill: '#ff00ff' }); c.clearSelection(); }, b);
  await tab('Diseño');
  await menu('themeMenu', 'Office');
  const first = await fillOf(a);
  assert.notEqual(first, '#ffffff');
  assert.equal(await fillOf(b), '#ff00ff');
  await menu('themeMenu', 'Naranja');
  assert.notEqual(await fillOf(a), first);
  await shot('tema');
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal(await fillOf(a), first);
  await menu('themeMenu', 'Sin tema');
  assert.equal(await fillOf(a), '#ffffff');
});

await check('the gallery of quick styles gives one to the selection', async () => {
  const a = await addAt('process', 250, 220, 'Uno');
  const b = await addAt('ellipse', 480, 220, 'Dos');
  await select(a, b);
  await tab('Diseño');
  await ribbon('quickStyles').locator('button').click();
  await page.locator('[data-quick-style="filled-accent2"]').click();
  await settle();
  let p = await current();
  assert.deepEqual(p.shapes.map((s) => s.quick), [{ color: 'accent2', kind: 'filled' }, { color: 'accent2', kind: 'filled' }]);
  assert.equal(await fillOf(a), p.shapes[0].style.fill);
  await ribbon('quickStyles').locator('button').click();
  assert.equal(await page.locator('[data-quick-style="filled-accent2"]').getAttribute('aria-selected'), 'true');
  await shot('estilos-rapidos');
  await page.locator('[data-quick-style="gradient-accent6"]').click();
  await settle();
  p = await current();
  assert.match(await fillOf(b), /^url\(#dg-grad-/);
  assert.ok(p.shapes[1].style.gradient);
});

await check('gradient and transparency are chosen under the colours of the fill', async () => {
  const a = await addAt('rect', 300, 220, 'Degradado');
  await select(a);
  await tab('Inicio');
  await page.getByRole('button', { name: 'Relleno (más)' }).click();
  await page.locator('[data-gradient="right"]').click();
  await settle();
  let s = (await current()).shapes[0];
  assert.equal(s.style.gradient.angle, 0);
  assert.equal(await page.locator('.dg-shapes linearGradient').count(), 1);
  await page.locator('input[aria-label="Segundo color del relleno"]').fill('#00aa00');
  await page.getByRole('button', { name: '50 %', exact: true }).click();
  await settle();
  s = (await current()).shapes[0];
  assert.equal(s.style.gradient.color, '#00aa00');
  assert.equal(s.style.opacity, 0.5);
  await shot('degradado');
  // a plain colour takes the gradient away
  await page.getByRole('button', { name: 'Relleno (más)' }).click();
  await page.getByRole('button', { name: '#c00000', exact: true }).click();
  await settle();
  s = (await current()).shapes[0];
  assert.equal(s.style.gradient, undefined);
});

await check('a background and a border go to a page behind, with the number and name of the page on screen', async () => {
  await addAt('process', 350, 300, 'Contenido');
  await tab('Diseño');
  await menu('backgroundMenu', 'Fondo con círculos');
  await menu('borderMenu', 'Borde con título arriba');
  let all = await pages();
  assert.equal(all.length, 2);
  assert.equal(all[1].isBackground, true);
  assert.equal(all[0].backPage, all[1].id);
  const behind = page.locator('.dg-back');
  assert.match(await behind.textContent(), /Página 1/);
  assert.match(await behind.textContent(), /1 de 1/);
  // what is behind is not chosen by clicking it
  await page.keyboard.press('Control+a');
  await settle();
  assert.equal(await ev(() => window.__novaDiagram.ctl.selShapes.length), 1);
  await shot('fondo-y-borde');
  // a new page takes the same background and says its own number
  await ev(() => window.__novaDiagram.ctl.newPage());
  await settle();
  assert.match(await page.locator('.dg-back').textContent(), /2 de 2/);
  // the tab of the background goes last, apart
  const tabs = await page.locator('.dg-pagebar [role="tab"]').allTextContents();
  assert.equal(tabs.at(-1), 'Fondo 1');
  await page.locator('.dg-pagebar [role="tab"]').last().click();
  await settle();
  assert.equal(await page.locator('.dg-back').count(), 0);
  await tab('Diseño');
  await ribbon('backgroundMenu').click();
  assert.equal(await page.getByRole('menuitem', { name: 'Fondo degradado', exact: true }).getAttribute('aria-disabled'), 'true');
  await page.keyboard.press('Escape');
});

await check('a field is inserted in the text being written, or in the selected shape', async () => {
  const a = await addAt('process', 300, 220);
  await ev((a) => window.__novaDiagram.ctl.setBox([a], { w: 260, h: 80 }), a);
  const p = await mid(a);
  await page.mouse.dblclick(p.x, p.y);
  await settle(300);
  await page.keyboard.type('Hoja ');
  await tab('Insertar');
  await ribbon('fieldMenu').locator('button').click();
  await page.getByRole('menuitem', { name: 'Número de página', exact: true }).click();
  await settle();
  const box = page.getByRole('textbox', { name: 'Texto de la forma' });
  assert.equal(await box.count(), 1, 'the editor stays open');
  await page.keyboard.press('Control+Enter');
  await settle();
  assert.equal((await current()).shapes[0].text, 'Hoja {{página}}');
  assert.equal((await page.locator(`.dg-shapes [data-shape-id="${a}"] text`).textContent()).trim(), 'Hoja 1');
  await select(a);
  await ribbon('fieldMenu').locator('button').click();
  await page.getByRole('menuitem', { name: 'Fecha', exact: true }).click();
  await settle();
  assert.match(await page.locator(`.dg-shapes [data-shape-id="${a}"] text`).textContent(), /Hoja 1 \d\d\/\d\d\/\d{4}/);
  await shot('campos');
});

await check('units and scale: the page setup, the rulers and the size pane speak in them', async () => {
  const a = await addAt('rect', 300, 220);
  await ev(() => window.__novaDiagram.ctl.setZoom(100));
  await tab('Diseño');
  await ribbon('diagram.page.setup').click();
  await page.locator('#dg-pg-units').selectOption('m');
  await page.locator('#dg-pg-scale').fill('100');
  assert.equal(await page.locator('#dg-pg-w').inputValue(), '29.713');
  await page.locator('#dg-pg-w').fill('40');
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  const p = await current();
  assert.equal(p.units, 'm');
  assert.equal(p.scale, 100);
  assert.ok(Math.abs(p.width - (40 / 100) * (96 / 0.0254)) < 1, `width ${p.width}`);
  const ruler = (await page.locator('[data-ruler="h"] text').allTextContents()).map(Number);
  // one metre is 38 px at this scale: a number every two metres
  assert.ok(ruler.includes(2) && ruler.includes(4) && !ruler.includes(1), ruler.join());
  assert.ok(await page.getByText('Escala 1 : 100').count());
  await select(a);
  await tab('Vista');
  await ribbon('diagram.size.pane').click();
  const wide = page.locator('#dg-w');
  await wide.fill('6');
  await wide.press('Enter');
  await settle();
  const w = (await current()).shapes[0].w;
  assert.ok(Math.abs(w - 0.06 * (96 / 0.0254)) < 0.5, `shape ${w}`);
  assert.match(await page.locator('[data-testid="size-pane"]').textContent(), /Medidas en m a escala 1 : 100/);
  await shot('unidades-y-escala');
});

await check('the page is fitted to its drawing', async () => {
  await addAt('process', 600, 500);
  await addAt('process', 850, 600);
  await tab('Diseño');
  await ribbon('diagram.page.fit').click();
  await settle();
  const p = await current();
  assert.equal(Math.min(...p.shapes.map((s) => s.x)), 38);
  assert.ok(p.width < 500 && p.height < 300, `${p.width}x${p.height}`);
});

await check('print setup: shares the page over sheets and shows how many', async () => {
  await addAt('process', 300, 220, 'Imprimir');
  await tab('Diseño');
  await ribbon('exportMenu').click();
  await page.getByRole('menuitem', { name: 'Configurar impresión…' }).click();
  const sheets = page.locator('[data-testid="print-sheets"]');
  assert.match(await sheets.textContent(), /1 hoja/);
  await page.locator('#dg-pr-paper').selectOption('A4');
  await page.locator('#dg-pr-margin').fill('10');
  await page.locator('#dg-pr-scale').fill('200');
  assert.match(await sheets.textContent(), /hojas \([23] × [23]\)/);
  await page.locator('#dg-pr-mode').selectOption('fit');
  await page.locator('#dg-pr-across').fill('2');
  assert.match(await sheets.textContent(), /2 hojas \(2 × 1\)/);
  await shot('configurar-impresion');
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  const p = await current();
  assert.deepEqual(p.print, { paper: 'A4', landscape: true, mode: 'fit', scale: 200, across: 2, down: 1, margin: 38 });
});

await check('the exported picture carries the background and the fields', async () => {
  await addAt('process', 300, 300, 'Pág. {{página}}');
  await tab('Diseño');
  await menu('backgroundMenu', 'Fondo degradado');
  await menu('borderMenu', 'Título al pie');
  const wait = page.waitForEvent('download', { timeout: 8000 });
  await ribbon('exportMenu').click();
  await page.getByRole('menuitem', { name: 'Exportar página como SVG…' }).click();
  const svg = fs.readFileSync(await (await wait).path(), 'utf8');
  assert.match(svg, /linearGradient/);
  assert.match(svg, /Pág\. 1</);
  assert.match(svg, />Página 1</);
});

await browser.close();
for (const r of results) console.log(r.join('  '));
if (errors.length) console.log('errors:', errors);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`${results.length - failed}/${results.length} checks`);
process.exit(failed + errors.length ? 1 : 0);
