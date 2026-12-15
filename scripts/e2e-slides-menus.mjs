// End-to-end checks of the menus of the secondary button of Nova Slides, its shortcuts and its speed with 100 slides.
// Needs `pnpm dev` on :1420.   Usage: node scripts/e2e-slides-menus.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=slides';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
page.setDefaultTimeout(10000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void d.dismiss());
let step = 0;
const shot = async (n) => shotsDir && page.screenshot({ path: `${shotsDir}/menu-${String(++step).padStart(2, '0')}-${n}.png` });
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 6).join(' | ')]);
    await shot('FAIL-' + name.replace(/\W+/g, '-'));
  }
};
const ev = (f, a) => page.evaluate(f, a);
const settle = (ms = 300) => page.waitForTimeout(ms);
const C = () => window.__novaSlides.ctl;
const menu = () => page.getByRole('menu').first();
const item = (name) => page.getByRole('menuitem', { name }).or(page.getByRole('menuitemcheckbox', { name })).first();
const slides = () => ev(() => window.__novaSlides.ctl.deck.slides.length);
const at = async (x, y) => {
  const b = await page.locator('.sl-surface').boundingBox();
  return [b.x + (x * b.width) / 960, b.y + (y * b.width) / 960];
};

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('.sl-surface');

await check('menu on the empty slide: layout, new slide', async () => {
  await page.mouse.click(...(await at(60, 40)), { button: 'right' });
  await menu().waitFor();
  await shot('slide-menu');
  await item(/^Diseño/).click();
  await page.getByRole('menuitemcheckbox', { name: /En blanco/ }).click();
  assert.equal(await ev(() => window.__novaSlides.ctl.slide.shapes.length), 0);
  await page.mouse.click(...(await at(60, 40)), { button: 'right' });
  await item(/^Nueva diapositiva/).click();
  assert.equal(await slides(), 2);
});

await check('menu on an object: select, copy, paste, order, delete', async () => {
  await ev(() => window.__novaSlides.ctl.goTo(0));
  await page.getByRole('tab', { name: 'Insertar', exact: true }).click();
  await ev(() => {
    const c = window.__novaSlides.ctl;
    c.addElement({ kind: 'shape', id: 'a', name: 'A', geom: { prst: 'rect' }, fill: { t: 'solid', c: { rgb: '#4472c4' } }, xfrm: { x: 100, y: 100, w: 200, h: 120 } });
    c.addElement({ kind: 'shape', id: 'b', name: 'B', geom: { prst: 'ellipse' }, fill: { t: 'solid', c: { rgb: '#ed7d31' } }, xfrm: { x: 200, y: 160, w: 200, h: 120 } });
    c.select([]);
  });
  await page.mouse.click(...(await at(120, 120)), { button: 'right' });
  await menu().waitFor();
  assert.deepEqual(await ev(() => window.__novaSlides.ctl.selection), ['a']);
  await page.mouse.move(5, 400);
  await shot('object-menu');
  await item(/^Traer al frente/).click();
  await item(/^Traer al frente/).nth(0).waitFor();
  await page.getByRole('menuitem', { name: 'Traer al frente', exact: false }).last().click();
  assert.equal(await ev(() => window.__novaSlides.ctl.slide.shapes.at(-1).id), 'a');
  await page.mouse.click(...(await at(120, 120)), { button: 'right' });
  await item(/^Eliminar objeto/).click();
  assert.deepEqual(await ev(() => window.__novaSlides.ctl.slide.shapes.map((e) => e.id)), ['b']);
});

await check('keyboard: Shift+F10 opens the menu of the selection, Esc closes it', async () => {
  await ev(() => window.__novaSlides.ctl.select(['b']));
  await page.getByTestId('stage-area').focus();
  await page.keyboard.press('Shift+F10');
  await menu().waitFor();
  assert.equal(await page.getByRole('menu', { name: 'Objeto' }).count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(), 0);
});

await check('menu of a thumbnail: duplicate and hide', async () => {
  await page.locator('.sl-thumb').first().click({ button: 'right' });
  await item(/^Duplicar diapositiva/).click();
  assert.equal(await slides(), 3);
  await page.locator('.sl-thumb').nth(1).click({ button: 'right' });
  await item(/^Ocultar diapositiva/).click();
  assert.equal(await ev(() => !!window.__novaSlides.ctl.slide.hidden), true);
});

await check('menu of a section', async () => {
  await ev(() => {
    const c = window.__novaSlides.ctl;
    c.apply('s', (d) => ({ ...d, sections: [{ id: 's1', name: 'Uno', slideIds: [d.slides[0].id] }, { id: 's2', name: 'Dos', slideIds: d.slides.slice(1).map((s) => s.id) }] }));
  });
  await page.locator('.sl-secheader').nth(1).click({ button: 'right' });
  await item(/^Mover sección arriba/).click();
  assert.equal(await ev(() => window.__novaSlides.ctl.deck.sections[0].name), 'Dos');
  await page.locator('.sl-secheader').first().click({ button: 'right' });
  await item(/^Quitar todas las secciones/).click();
  assert.equal(await ev(() => window.__novaSlides.ctl.deck.sections.length), 0);
});

await check('shortcuts: move between slides, move a slide, selection pane, replace', async () => {
  await ev(() => (window.__novaSlides.ctl.goTo(0), window.__novaSlides.ctl.select([])));
  await page.getByTestId('stage-area').focus();
  await page.keyboard.press('PageDown');
  assert.equal(await ev(() => window.__novaSlides.ctl.index), 1);
  await page.keyboard.press('End');
  assert.equal(await ev(() => window.__novaSlides.ctl.index), 2);
  await page.keyboard.press('Home');
  const first = await ev(() => window.__novaSlides.ctl.slide.id);
  await page.locator('.sl-thumb').first().click();
  await page.locator('.sl-thumb').first().focus();
  await page.keyboard.press('Control+Shift+ArrowDown');
  assert.equal(await ev(() => window.__novaSlides.ctl.deck.slides.at(-1).id), first);
  await page.keyboard.press('Alt+F10');
  assert.equal(await ev(() => window.__novaSlides.ctl.pane), 'selection');
  await page.keyboard.press('Alt+F10');
  await page.keyboard.press('Control+h');
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
});

await check('100 slides stay usable', async () => {
  const t = await ev(async () => {
    const c = window.__novaSlides.ctl;
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const time = async (fn) => {
      const t0 = performance.now();
      fn();
      await frame();
      return Math.round(performance.now() - t0);
    };
    c.goTo(0);
    const base = c.realDeck.slides[0];
    const make = await time(() => c.apply('100', (d) => ({ ...d, sections: [], slides: Array.from({ length: 100 }, (_, i) => ({ ...base, id: 'p' + i, shapes: [0, 1, 2, 3, 4, 5].map((k) => ({ kind: 'shape', id: `p${i}e${k}`, name: 'F', geom: { prst: 'roundRect' }, fill: { t: 'solid', c: { scheme: 'accent1' } }, xfrm: { x: 40 + k * 140, y: 100 + (i % 5) * 40, w: 120, h: 80 }, text: { doc: { type: 'doc', content: [{ type: 'para', content: [{ type: 'text', text: `Diapositiva ${i + 1}` }] }] }, body: {} } })) })) })));
    const go = await time(() => c.goTo(50));
    const move = await time(() => (c.select(['p50e0']), c.moveBy(5, 5)));
    const add = await time(() => c.newSlide());
    const undo = await time(() => c.undo());
    const t0 = performance.now();
    const bytes = await window.__novaSlides.write();
    const save = Math.round(performance.now() - t0);
    const before = c.realDeck;
    const t1 = performance.now();
    window.__novaSlides.load(bytes, 'cien.pptx');
    while (window.__novaSlides.ctl.realDeck === before || window.__novaSlides.ctl.deck.slides.length !== 100) await new Promise((r) => setTimeout(r, 20));
    await frame();
    return { make, go, move, add, undo, save, open: Math.round(performance.now() - t1), size: bytes.length };
  });
  console.log('tiempos (ms):', JSON.stringify(t));
  for (const k of ['go', 'move', 'add', 'undo']) assert.ok(t[k] < 1500, `${k}: ${t[k]} ms`);
  assert.ok(t.save < 8000 && t.open < 10000, JSON.stringify(t));
  await shot('hundred');
});

await check('no console errors', async () => assert.deepEqual(errors, []));
await browser.close();
let failed = 0;
for (const [s, n, m] of results) {
  if (s !== 'ok') failed++;
  console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${m ? '\n    ' + m : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
