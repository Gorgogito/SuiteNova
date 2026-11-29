// Nova Diagram, templates and shapes (phase 7), in a real browser (Edge). Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-diagram-templates.mjs [--shots dir]
// The stencil of Visio is written here by hand, in the structure Visio uses.
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import JSZip from '../apps/suite/node_modules/jszip/lib/index.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=diagram';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-gal-'));

async function stencil() {
  const zip = new JSZip();
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const NS = 'http://schemas.microsoft.com/office/visio/2012/main';
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`;
  const rels = (inner) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`;
  const c = (n, v) => `<Cell N="${n}" V="${v}"/>`;
  const box = (id, x, y, w, h, fill, text) =>
    `<Shape ID="${id}">${c('PinX', x)}${c('PinY', y)}${c('Width', w)}${c('Height', h)}${c('FillForegnd', fill)}<Section N="Geometry" IX="0"><Row T="MoveTo" IX="1">${c('X', 0)}${c('Y', 0)}</Row><Row T="LineTo" IX="2">${c('X', w)}${c('Y', 0)}</Row><Row T="LineTo" IX="3">${c('X', w)}${c('Y', h)}</Row><Row T="LineTo" IX="4">${c('X', 0)}${c('Y', h)}</Row><Row T="LineTo" IX="5">${c('X', 0)}${c('Y', 0)}</Row></Section>${text ? `<Text>${text}</Text>` : ''}</Shape>`;
  const masters = [
    ['Bomba', box(1, 1, 1, 1, 1, '#4472c4', 'Bomba') + box(2, 2.2, 1, 0.8, 0.4, '#ed7d31', '')],
    ['Depósito', box(1, 1, 1, 1.5, 1, '#a5a5a5', 'Depósito')],
  ];
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('visio/document.xml', `<VisioDocument xmlns="${NS}"><StyleSheets/></VisioDocument>`);
  zip.file('visio/_rels/document.xml.rels', rels(rel('r1', 'masters', 'masters/masters.xml')));
  zip.file('visio/masters/masters.xml', `<Masters xmlns="${NS}" xmlns:r="${R}">${masters.map(([n], i) => `<Master ID="${i + 1}" Name="${n}"><PageSheet/><Rel r:id="m${i}"/></Master>`).join('')}</Masters>`);
  zip.file('visio/masters/_rels/masters.xml.rels', rels(masters.map((_, i) => rel(`m${i}`, 'master', `master${i}.xml`)).join('')));
  masters.forEach(([, shapes], i) => zip.file(`visio/masters/master${i}.xml`, `<MasterContents xmlns="${NS}"><Shapes>${shapes}</Shapes></MasterContents>`));
  const file = path.join(tmp, 'Planta de agua.vssx');
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
  return file;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 } });
const errors = [];
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
  p.on('dialog', (d) => d.accept());
};
const page = await ctx.newPage();
watch(page);
let step = 0;
const shot = async (name) => {
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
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
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = (ms = 200) => page.waitForTimeout(ms);
const open = async (p, query = '') => {
  await p.goto(URL + query, { waitUntil: 'networkidle', timeout: 90000 });
  await p.waitForSelector('.dg-app', { timeout: 90000 });
  await p.waitForFunction(() => window.__novaDiagram);
  await p.waitForTimeout(400);
};
const current = () => ev(() => { const { ctl } = window.__novaDiagram; const p = ctl.basePage; return { name: ctl.diagram.name, dirty: ctl.dirty, shapes: p.shapes, connectors: p.connectors, units: p.units, scale: p.scale, groups: p.groups ?? [] }; });
const tab = (n) => page.getByRole('tab', { name: n, exact: true }).click();
const ribbon = (id) => page.locator(`.nv-ribbon [data-nv-item="${id}"], .nv-group-popover [data-nv-item="${id}"]`).first();
const welcome = () => page.locator('[data-testid="welcome"]');
const expanded = () => page.locator('.dg-grouphead[aria-expanded="true"]').allTextContents().then((l) => l.map((x) => x.replace(/[▾▸]\s*/, '').trim()));

await open(page);

await check('a new window offers the templates, with a picture of each, and one takes it', async () => {
  await welcome().waitFor();
  assert.equal(await welcome().locator('[data-template]').count(), 8);
  assert.equal(await welcome().locator('img[src^="data:image/svg+xml"]').count(), 8);
  await shot('plantillas-al-empezar');
  await welcome().locator('[data-template="org"]').click();
  await settle();
  const p = await current();
  assert.equal(p.name, 'Organigrama');
  assert.equal(p.dirty, false);
  assert.ok(p.shapes.some((s) => s.stencil === 'orgExecutive'));
  assert.equal(await welcome().count(), 0);
  assert.deepEqual(await expanded(), ['Organigrama']);
  assert.equal(await page.locator('.dg-shapes [data-stencil="orgManager"]').count(), 3);
  await shot('organigrama');
});

await check('with something drawn, another template opens in its own window', async () => {
  await tab('Inicio');
  await page.getByRole('button', { name: 'Archivo', exact: true }).or(page.getByRole('tab', { name: 'Archivo', exact: true })).first().click();
  await page.locator('.nv-backstage').getByRole('button', { name: 'Nuevo desde plantilla…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo desde plantilla' });
  await dialog.waitFor();
  const [popup] = await Promise.all([ctx.waitForEvent('page'), dialog.locator('[data-template="plan"]').click()]);
  watch(popup);
  await popup.waitForSelector('.dg-app', { timeout: 90000 });
  await popup.waitForFunction(() => window.__novaDiagram?.ctl.basePage.units === 'm');
  const there = await popup.evaluate(() => ({ name: window.__novaDiagram.ctl.diagram.name, scale: window.__novaDiagram.ctl.basePage.scale, welcome: window.__novaDiagram.ctl.welcome }));
  assert.deepEqual(there, { name: 'Plano sencillo', scale: 50, welcome: false });
  if (shotsDir) await popup.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-plano.png` });
  await popup.close();
  // this window keeps its drawing
  assert.equal((await current()).name, 'Organigrama');
});

await check('every template opens from its address, drawn and with its shapes shown', async () => {
  for (const [id, family] of [['flow', 'Diagrama de flujo'], ['cross', 'Diagrama de flujo'], ['bpmn', 'BPMN'], ['network', 'Redes'], ['timeline', 'Línea del tiempo']]) {
    await open(page, `&template=${id}`);
    const p = await current();
    assert.ok(p.shapes.length > 5, `${id}: ${p.shapes.length}`);
    assert.ok((await expanded()).includes(family), `${id}: ${await expanded()}`);
    assert.equal(await welcome().count(), 0, id);
    await shot(`plantilla-${id}`);
  }
});

await check('the offer closes, is not made again if asked, and goes away when something is drawn', async () => {
  await open(page);
  await welcome().getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await welcome().count(), 0);
  await open(page);
  await page.locator('.dg-panel [data-stencil="rect"]').click();
  await settle();
  assert.equal(await welcome().count(), 0);
  await open(page);
  await welcome().getByRole('checkbox').check();
  await open(page);
  assert.equal(await welcome().count(), 0);
  await ev(() => localStorage.removeItem('nova.diagram.welcome'));
});

await check('the new families are in the ribbon, and a plan shape keeps its size at the scale of the page', async () => {
  await open(page);
  await welcome().getByRole('button', { name: 'Cerrar' }).click();
  await ev(() => { const c = window.__novaDiagram.ctl; c.edit((p) => ({ ...p, units: 'm', scale: 100 })); });
  await tab('Insertar');
  await ribbon('cat-more').click();
  await page.getByRole('menuitem', { name: 'Puerta', exact: true }).click();
  await settle();
  const door = (await current()).shapes.at(-1);
  assert.equal(door.stencil, 'planDoor');
  // 0.9 m at 1:100
  assert.ok(Math.abs(door.w - (0.009 * 96) / 0.0254) < 1, `width ${door.w}`);
  await shot('mas-formas');
});

await check('a stencil of Visio opens into the panel, its shapes are put on the page and it stays', async () => {
  await open(page);
  await welcome().getByRole('button', { name: 'Cerrar' }).click();
  const file = await stencil();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Abrir galería (.vssx)…' }).click()]);
  await chooser.setFiles(file);
  const gallery = page.locator('[data-gallery="Planta de agua"]');
  await gallery.waitFor();
  assert.equal(await gallery.locator('[data-master]').count(), 2);
  assert.ok((await gallery.locator('[data-master="Bomba"] img').getAttribute('src')).startsWith('data:image/svg+xml'));
  await gallery.locator('[data-master="Bomba"]').click();
  await settle();
  let p = await current();
  assert.equal(p.shapes.length, 2);
  assert.equal(p.groups.length, 1);
  assert.deepEqual(p.shapes.map((s) => s.style.fill), ['#4472c4', '#ed7d31']);
  // dragged to a place
  const rect = await page.locator('.dg-scroller').boundingBox();
  await gallery.locator('[data-master="Depósito"]').dragTo(page.locator('.dg-scroller'), { targetPosition: { x: 520, y: 330 } });
  await settle();
  p = await current();
  assert.equal(p.shapes.length, 3);
  const dropped = p.shapes.at(-1);
  const at = await ev((id) => { const b = document.querySelector(`.dg-shapes [data-shape-id="${id}"]`).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, dropped.id);
  assert.ok(Math.abs(at.x - rect.x - 520) < 12 && Math.abs(at.y - rect.y - 330) < 12, JSON.stringify(at));
  await shot('galeria-de-visio');
  // a search reaches the shapes of the galleries
  await page.getByRole('searchbox', { name: 'Buscar formas' }).fill('depo');
  assert.equal(await page.locator('.dg-panel [data-master]').count(), 1);
  await page.getByRole('searchbox', { name: 'Buscar formas' }).fill('');
  await open(page);
  await page.locator('[data-gallery="Planta de agua"]').waitFor();
  await page.getByRole('button', { name: 'Quitar la galería Planta de agua' }).click();
  await open(page);
  await settle(500);
  assert.equal(await page.locator('[data-gallery]').count(), 0);
});

await check('a file that is not a stencil says so', async () => {
  await open(page);
  const bad = path.join(tmp, 'nada.vssx');
  fs.writeFileSync(bad, 'no es un zip');
  let said = '';
  page.once('dialog', (d) => (said = d.message()));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Abrir galería (.vssx)…' }).click()]);
  await chooser.setFiles(bad);
  await settle(800);
  assert.match(said, /No se pudo abrir "nada\.vssx"/);
});

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
for (const r of results) console.log(r.join('  '));
if (errors.length) console.log('errors:', errors);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`${results.length - failed}/${results.length} checks`);
process.exit(failed + errors.length ? 1 : 0);
