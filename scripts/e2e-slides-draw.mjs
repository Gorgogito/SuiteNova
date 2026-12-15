// End-to-end checks of the Draw tab of Nova Slides (ink, eraser, ink to shape) and of Insert > Object.
// Needs `pnpm dev` on :1420.   Usage: node scripts/e2e-slides-draw.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=slides';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
page.setDefaultTimeout(10000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void d.dismiss());
let step = 0;
const shot = async (n) => shotsDir && page.screenshot({ path: `${shotsDir}/draw-${String(++step).padStart(2, '0')}-${n}.png` });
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
const els = () => ev(() => window.__novaSlides.ctl.slide.shapes.map((e) => e.kind + (e.strokes ? ':' + e.strokes.length : e.kind === 'shape' && !e.ph ? ':' + e.geom?.prst : e.kind === 'cxn' ? ':line' : '')).filter((k) => k !== 'shape'));
let box;
const at = (x, y) => [box.x + (x * box.width) / 960, box.y + (y * box.width) / 960];
const draw = async (pts) => {
  await page.mouse.move(...at(...pts[0]));
  await page.mouse.down();
  for (const q of pts.slice(1)) await page.mouse.move(...at(...q), { steps: 8 });
  await page.mouse.up();
};
const reload = async () => {
  const bytes = await ev(async () => Array.from(await window.__novaSlides.write()));
  await ev((b) => window.__novaSlides.load(new Uint8Array(b), 'ida.pptx'), bytes);
  await settle();
};
const button = (name) => page.getByRole('button', { name, exact: true });

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('.sl-surface');
await page.getByRole('tab', { name: 'Dibujar', exact: true }).click();
box = await page.locator('.sl-surface').boundingBox();

await check('pen strokes close in time are one drawing; another is apart', async () => {
  await button('Lápiz').click();
  await draw([[100, 100], [130, 160], [160, 100], [190, 160]]);
  await draw([[100, 180], [190, 180]]);
  await settle(1800);
  await draw([[320, 90], [360, 170], [420, 90]]);
  assert.deepEqual(await els(), ['ink:2', 'ink:1']);
  await page.mouse.move(5, 5);
  await shot('pen');
});

await check('highlighter in its colour', async () => {
  await button('Marcador de resaltado').click();
  await settle(1800);
  await draw([[500, 130], [700, 130]]);
  const s = await ev(() => window.__novaSlides.ctl.slide.shapes.at(-1).strokes[0]);
  assert.equal(s.hl, true);
  assert.equal(s.color, '#fffc00');
});

await check('the eraser takes a whole stroke, with undo', async () => {
  await button('Borrador').click();
  await draw([[360, 60], [360, 220]]);
  assert.deepEqual(await els(), ['ink:2', 'ink:1']);
  await ev(() => window.__novaSlides.ctl.undo());
  assert.equal((await els()).length, 3);
});

await check('ink to shape', async () => {
  await button('Tinta a forma').click();
  await button('Lápiz').click();
  await draw([[500, 250], [650, 252], [648, 350], [502, 348], [501, 252]]);
  await draw([[100, 300], [300, 400]]);
  assert.deepEqual((await els()).slice(-2), ['shape:rect', 'cxn:line']);
  await button('Tinta a forma').click();
  await shot('shapes');
});

await check('ink is kept in the .pptx', async () => {
  const before = await els();
  await reload();
  assert.deepEqual(await els(), before);
});

await check('a selected drawing turns into shapes', async () => {
  await button('Seleccionar').click();
  await ev(() => {
    const c = window.__novaSlides.ctl;
    c.select([c.slide.shapes.find((e) => e.kind === 'ink').id]);
  });
  await button('Tinta a forma').click();
  // the zigzag is no shape, the straight line under it is
  assert.ok((await els()).includes('ink:1'));
  assert.equal(await ev(() => window.__novaSlides.ctl.inkToShape), false);
});

await check('insert an Office file as an object and keep it', async () => {
  await page.getByRole('tab', { name: 'Insertar', exact: true }).click();
  await button('Texto').count().then((n) => n && button('Texto').click());
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Objeto…').click()]);
  // any zip passes as a workbook here: the bytes are only carried
  await chooser.setFiles({ name: 'libro.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from([0x50, 0x4b, 5, 6, ...Array(18).fill(0)]) });
  await page.waitForFunction(() => window.__novaSlides.ctl.slide.shapes.some((e) => e.kind === 'ole'));
  await reload();
  const o = await ev(() => window.__novaSlides.ctl.slide.shapes.find((e) => e.kind === 'ole'));
  assert.equal(o.progId, 'Excel.Sheet.12');
  assert.equal(o.asIcon, true);
  assert.equal(Object.keys(o.file.data).length, 22);
  await shot('object');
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
