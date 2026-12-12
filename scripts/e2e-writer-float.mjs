// End-to-end checks for floating objects in Nova Writer: the «Position» menu and the «Layout options» dialog put a shape
// where Word would, it can be dragged from there, and the position survives .docx save and reopen. Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-writer-float.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=writer';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 1100 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => {
  errors.push(`dialog: ${d.message()}`);
  d.dismiss().catch(() => {});
});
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
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 12).join(' | ')]);
    await shot('FAIL');
  }
};

await page.goto(URL, { waitUntil: 'load' });
await page.waitForSelector('.ProseMirror');
await page.waitForTimeout(500);
await page.locator('.ProseMirror').first().click();
for (let i = 1; i <= 12; i++) {
  await page.keyboard.insertText(`${i}. Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`);
  await page.keyboard.press('Enter');
}
await page.keyboard.press('Control+Home');

const CM = 96 / 2.54;
/** The shape, in unzoomed pixels from the corner of the first page, and the page margins of the document. */
const where = () =>
  page.evaluate(() => {
    const sheet = document.querySelector('.nw-page');
    const el = document.querySelector('.ProseMirror .nw-shape');
    const s = sheet.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const z = s.width / sheet.offsetWidth;
    let pageSetup = null;
    window.__novaWriter.ctl.mainView.state.doc.descendants((n) => {
      if (n.type.name === 'section') pageSetup ??= n.attrs.page;
    });
    return { x: (r.left - s.left) / z, y: (r.top - s.top) / z, w: el.offsetWidth, h: el.offsetHeight, page: pageSetup, css: getComputedStyle(el).position };
  });
const select = async () => {
  await page.locator('.ProseMirror .nw-shape').click({ position: { x: 4, y: 4 } });
  await page.waitForTimeout(200);
};
const near = (a, b, what, tol = 2) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(1)} en lugar de ${b.toFixed(1)}`);
const settle = () => page.waitForTimeout(600);
const layoutDialog = async () => {
  await page.getByRole('button', { name: 'Opciones de diseño…' }).click();
  return page.getByRole('dialog');
};

await check('la forma insertada se elige y ofrece «Posición» y «Opciones de diseño»', async () => {
  await page.getByRole('tab', { name: 'Insertar', exact: true }).click();
  await page.getByRole('button', { name: 'Formas', exact: true }).click();
  await page.locator('[data-shape="rect"]').click();
  await settle();
  if (!(await page.getByRole('tab', { name: 'Formato de forma' }).count())) await select();
  await page.getByRole('tab', { name: 'Formato de forma' }).click();
  await page.getByRole('button', { name: 'Posición', exact: true }).waitFor();
});

await check('«abajo, a la derecha» la lleva a la esquina de los márgenes', async () => {
  await page.getByRole('button', { name: 'Posición', exact: true }).click();
  await page.getByRole('menuitem', { name: 'En la página: abajo, a la derecha' }).or(page.getByRole('menuitemcheckbox', { name: 'En la página: abajo, a la derecha' })).click();
  await settle();
  const p = await where();
  near(p.x + p.w, (p.page.width - p.page.marginRight) * (96 / 72), 'borde derecho');
  near(p.y + p.h, (p.page.height - p.page.marginBottom) * (96 / 72), 'borde inferior', 3);
  await shot('abajo-derecha');
});

await check('el cuadro «Opciones de diseño» la pone delante del texto, a 2 y 3 cm de la página', async () => {
  const d = await layoutDialog();
  await d.getByLabel('Ajuste del texto', { exact: true }).selectOption('front');
  await d.getByLabel('Colocar en horizontal').selectOption('offset');
  await d.getByLabel('Distancia horizontal en centímetros').fill('2');
  await d.getByLabel('Posición horizontal respecto a').selectOption('page');
  await d.getByLabel('Colocar en vertical').selectOption('offset');
  await d.getByLabel('Distancia vertical en centímetros').fill('3');
  await d.getByLabel('Posición vertical respecto a').selectOption('page');
  await shot('cuadro');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  const p = await where();
  assert.equal(p.css, 'absolute');
  near(p.x, 2 * CM, 'izquierda');
  near(p.y, 3 * CM, 'arriba');
  await shot('delante');
});

await check('el cuadro vuelve a abrirse con lo elegido', async () => {
  const d = await layoutDialog();
  assert.equal(await d.getByLabel('Ajuste del texto', { exact: true }).inputValue(), 'front');
  assert.equal(await d.getByLabel('Distancia horizontal en centímetros').inputValue(), '2');
  assert.equal(await d.getByLabel('Posición vertical respecto a').inputValue(), 'page');
  await d.getByRole('button', { name: 'Cancelar' }).click();
});

const drag = async (dx, dy) => {
  const grip = page.locator('.ProseMirror .nw-shape .nw-grip');
  if (!(await grip.isVisible())) await select();
  const g = await grip.boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + dx / 2, g.y + g.height / 2 + dy / 2, { steps: 4 });
  await page.mouse.move(g.x + g.width / 2 + dx, g.y + g.height / 2 + dy, { steps: 4 });
  await page.mouse.up();
  await settle();
};

await check('arrastrarla la mueve lo mismo que el ratón', async () => {
  const before = await where();
  await drag(80, 60);
  const after = await where();
  near(after.x - before.x, 80, 'desplazamiento horizontal', 3);
  near(after.y - before.y, 60, 'desplazamiento vertical', 3);
});

await check('centrada respecto a la página y arrastrada, no salta', async () => {
  const d = await layoutDialog();
  await d.getByLabel('Colocar en horizontal').selectOption('align');
  await d.getByLabel('Alineación horizontal').selectOption('center');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  const before = await where();
  near(before.x + before.w / 2, (before.page.width * (96 / 72)) / 2, 'centro');
  await drag(-70, 30);
  const after = await where();
  near(after.x - before.x, -70, 'desplazamiento horizontal', 3);
  near(after.y - before.y, 30, 'desplazamiento vertical', 3);
});

await check('guardar en .docx y reabrir la deja en el mismo sitio', async () => {
  const before = await where();
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const { data } = await w.docx.writeDocx(w.ctl.toWriterDoc());
    let s = '';
    for (const b of data) s += String.fromCharCode(b);
    return btoa(s);
  });
  if (shotsDir) fs.writeFileSync(`${shotsDir}/flotante.docx`, Buffer.from(b64, 'base64'));
  await page.evaluate((b) => window.__novaWriter.load(b, 'flotante.docx'), b64);
  await page.waitForTimeout(1500);
  const after = await where();
  near(after.x, before.x, 'izquierda');
  near(after.y, before.y, 'arriba');
  await shot('reabierto');
});

await check('al imprimir, la forma conserva el sitio en la hoja', async () => {
  // measured from the text: the print view starts it a few pixels lower than the screen does, with or without objects
  const rel = () => {
    const t = document.querySelector('.ProseMirror').getBoundingClientRect();
    const r = document.querySelector('.ProseMirror .nw-shape').getBoundingClientRect();
    return { x: r.left - t.left, y: r.top - t.top };
  };
  const before = await page.evaluate(rel);
  const html = await page.evaluate(() => window.__novaWriter.printHtml());
  const p = await page.context().newPage();
  await p.emulateMedia({ media: 'print' });
  await p.setContent(html, { waitUntil: 'load' });
  const after = await p.evaluate(rel);
  near(after.x, before.x, 'izquierda', 3);
  near(after.y, before.y, 'arriba', 3);
  await p.close();
});

console.log(results.map((r) => r.join('  ')).join('\n'));
if (errors.length) console.log('ERRORES:', errors.slice(0, 8));
await browser.close();
process.exit(results.some((r) => r[0] === 'FAIL') || errors.length ? 1 : 0);
