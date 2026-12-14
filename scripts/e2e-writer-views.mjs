// End-to-end checks for the views and review tools of Nova Writer (phase 7): tracked table rows, reviewers, combine, reading
// mode, split view, several pages, windows and PDF export. Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-writer-views.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=writer';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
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
    await page.keyboard.press('Escape');
  }
};

await page.goto(URL, { waitUntil: 'load' });
await page.waitForSelector('.ProseMirror');
await page.waitForTimeout(500);
const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
const dialog = () => page.getByRole('dialog').last();
const focus = async () => {
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__novaWriter.ctl.focus());
};

await page.evaluate(() => {
  const c = window.__novaWriter.ctl;
  const v = c.mainView;
  const s = v.state.schema;
  const cell = (t) => s.nodes.table_cell.create(null, s.nodes.paragraph.create(null, s.text(t)));
  const table = s.nodes.table.create(null, ['Producto', 'Lápiz', 'Goma'].map((t) => s.nodes.table_row.create(null, [cell(t), cell('x')])));
  const intro = s.nodes.paragraph.create(null, s.text('El plazo es de diez días hábiles'));
  v.dispatch(v.state.tr.replaceWith(1, v.state.doc.content.size - 1, [intro, table]).setMeta('nw-no-track', true).setMeta('nw-allow', true));
  c.trackChanges = true;
  c.touch();
  c.focus();
});

const rowState = () =>
  page.evaluate(() => {
    const out = [];
    window.__novaWriter.ctl.body.descendants((n) => {
      if (n.type.name === 'table_row') out.push(`${n.textContent}:${n.attrs.change?.kind ?? '-'}`);
    });
    return out;
  });
const run = (id) =>
  page.evaluate((id) => {
    window.__novaWriter.registry.run(id);
  }, id);

await check('filas con control de cambios: insertar y eliminar quedan marcadas', async () => {
  await page.locator('.ProseMirror td', { hasText: 'Lápiz' }).click();
  await page.waitForTimeout(300);
  await run('writer.table.rowAfter');
  await page.waitForTimeout(400);
  await page.locator('.ProseMirror td', { hasText: 'Goma' }).click();
  await page.waitForTimeout(400);
  await run('writer.table.deleteRow');
  await page.waitForTimeout(300);
  assert.deepEqual(await rowState(), ['Productox:-', 'Lápizx:-', ':ins', 'Gomax:del']);
  await tab('Revisar');
  await run('writer.track.pane');
  await page.waitForTimeout(300);
  const pane = await page.locator('.nw-review, .nw-threads').first().innerText();
  assert.ok(pane.includes('Fila insertada') && pane.includes('Fila eliminada'), pane);
  await shot('filas');
});

await check('revisores: ocultar uno quita sus marcas', async () => {
  const deco = () => page.locator('.ProseMirror tr.nw-row-del').first().evaluate((e) => getComputedStyle(e).display);
  assert.equal(await deco(), 'table-row');
  await tab('Revisar');
  await page.getByRole('button', { name: 'Qué revisores se muestran' }).first().click();
  await page.getByRole('menuitemcheckbox').first().click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(await deco(), 'none');
  await shot('sin-revisor');
  await page.getByRole('button', { name: 'Qué revisores se muestran' }).first().click();
  await page.getByRole('menuitemcheckbox').first().click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(await deco(), 'table-row');
});

await check('rechazar todos los cambios devuelve la tabla', async () => {
  await run('writer.change.rejectAll');
  await page.waitForTimeout(400);
  assert.deepEqual(await rowState(), ['Productox:-', 'Lápizx:-', 'Gomax:-']);
});

await check('combinar: los cambios de otra copia entran con su autor', async () => {
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const doc = w.ctl.toWriterDoc();
    const s = w.ctl.mainView.state.schema;
    const tr = w.ctl.mainView.state.tr;
    let at = -1;
    tr.doc.descendants((n, p) => {
      if (at < 0 && n.isText && n.text.includes('diez')) at = p + n.text.indexOf('diez');
    });
    const body = tr.replaceWith(at, at + 4, s.text('quince')).doc;
    const { data } = await w.docx.writeDocx({ ...doc, body, author: 'Berta', trackChanges: false });
    let out = '';
    for (const b of data) out += String.fromCharCode(b);
    return btoa(out);
  });
  await tab('Revisar');
  const combine = page.getByRole('button', { name: 'Combinar…' }).first();
  if (await combine.isVisible()) await combine.click();
  else await run('writer.review.combine');
  const chooser = page.waitForEvent('filechooser');
  await dialog().getByRole('button', { name: 'Elegir archivo…' }).click();
  await (await chooser).setFiles({ name: 'copia.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(b64, 'base64') });

  await dialog().getByRole('button', { name: 'Combinar', exact: true }).click();
  await page.waitForTimeout(800);
  errors.splice(0, errors.length, ...errors.filter((e) => !/^dialog: Se combinaron/.test(e)));
  const marks = await page.evaluate(() => [...document.querySelectorAll('.ProseMirror ins.nw-ins, .ProseMirror del.nw-del')].map((e) => `${e.tagName}:${e.textContent}:${e.dataset.author}`));
  assert.deepEqual(marks.sort(), ['DEL:diez:Berta', 'INS:quince:Berta']);
  await shot('combinado');
});

await check('exportar a PDF: páginas, propiedades y marcadores de los títulos', async () => {
  await page.evaluate(() => {
    const c = window.__novaWriter.ctl;
    c.trackChanges = false;
    const v = c.mainView;
    const s = v.state.schema;
    const h = (t, id) => s.nodes.paragraph.create({ style: id }, s.text(t));
    const body = [h('Capítulo uno', 'Heading1'), h('Apartado', 'Heading2')];
    for (let i = 0; i < 60; i++) body.push(s.nodes.paragraph.create(null, s.text('Texto de relleno número ' + i)));
    body.push(h('Capítulo dos', 'Heading1'));
    v.dispatch(v.state.tr.replaceWith(1, v.state.doc.content.size - 1, body).setMeta('nw-no-track', true).setMeta('nw-allow', true));
    c.title = 'Informe en PDF';
    c.author = 'Equipo';
  });
  await page.waitForTimeout(1000);
  const info = await page.evaluate(() => {
    const w = window.__novaWriter;
    const outline = w.pdf.outline();
    window.__unmount = w.pdf.mount();
    return { outline, pages: w.ctl.pages };
  });
  const raw = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const b64 = await page.evaluate(async ({ data, outline }) => {
    window.__unmount();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const out = await window.__novaWriter.pdf.finish(bytes, { title: 'Informe en PDF', author: 'Equipo', subject: '', keywords: '', outline });
    let s = '';
    for (const b of out) s += String.fromCharCode(b);
    return btoa(s);
  }, { data: raw.toString('base64'), outline: info.outline });
  if (shotsDir) fs.writeFileSync(`${shotsDir}/informe.pdf`, Buffer.from(b64, 'base64'));
  const pdfjs = await import('../apps/suite/node_modules/pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(Buffer.from(b64, 'base64')) }).promise;
  assert.equal(doc.numPages, info.pages);
  const meta = (await doc.getMetadata()).info;
  assert.equal(meta.Title, 'Informe en PDF');
  assert.equal(meta.Author, 'Equipo');
  const outline = await doc.getOutline();
  assert.deepEqual(outline.map((o) => [o.title, o.items.map((i) => i.title)]), [['Capítulo uno', ['Apartado']], ['Capítulo dos', []]]);
  // each bookmark leads to the page that has its heading
  for (const o of outline) {
    const index = await doc.getPageIndex(o.dest[0]);
    const text = (await (await doc.getPage(index + 1)).getTextContent()).items.map((i) => i.str).join(' ');
    assert.ok(text.replace(/\s+/g, ' ').includes(o.title), `${o.title} no está en la página ${index + 1}`);
  }
  const first = (await (await doc.getPage(1)).getTextContent()).items.map((i) => i.str).join('');
  assert.ok(!first.includes('Archivo'), 'la cinta no debe salir en el PDF');
});

const view = async (id) => {
  await run(id);
  await page.waitForTimeout(600);
};

await check('modo de lectura: pantallas, tamaño del texto y salida con Esc', async () => {
  await view('writer.view.read');
  const reading = page.getByRole('dialog', { name: 'Modo de lectura' });
  await reading.waitFor();
  assert.ok((await reading.innerText()).includes('Capítulo uno'));
  assert.equal(await reading.locator('[contenteditable="true"]').count(), 0);
  const status = () => reading.getByRole('status').innerText();
  assert.match(await status(), /^Pantalla 1 de \d+$/);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  assert.match(await status(), /^Pantalla 2 de/);
  // nothing is cut: every line shown starts inside the screen
  const cut = await reading.evaluate((root) => {
    const box = root.querySelector('.nw-reading-flow').getBoundingClientRect();
    return [...root.querySelectorAll('.nw-reading-columns p')].map((p) => p.getBoundingClientRect()).filter((r) => r.right > box.left + 5 && r.left < box.left - 5).length;
  });
  assert.equal(cut, 0);
  await shot('lectura');
  await reading.getByRole('button', { name: 'Texto más grande' }).click();
  await page.keyboard.press('Escape');
  await reading.waitFor({ state: 'detached' });
});

await check('varias páginas: se ven todas y al pulsar una se va a ella', async () => {
  await view('writer.view.pages');
  const grid = page.getByRole('dialog', { name: 'Varias páginas' });
  const pages = await page.evaluate(() => window.__novaWriter.ctl.pages);
  assert.equal(await grid.locator('.nw-grid-page').count(), pages);
  assert.ok((await grid.locator('.nw-grid-page').first().innerText()).includes('Capítulo uno'));
  await shot('paginas');
  await grid.locator('.nw-grid-page').nth(1).click();
  await grid.waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.ok((await page.locator('.nw-scroll').evaluate((e) => e.scrollTop)) > 500);
});

await check('vista dividida: lo escrito en un panel llega al otro y cada uno se desplaza solo', async () => {
  await page.locator('.nw-scroll').evaluate((e) => (e.scrollTop = 0));
  await view('writer.view.split');
  const split = page.locator('.nw-split');
  await split.locator('p', { hasText: 'Apartado' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' segundo');
  await page.waitForTimeout(400);
  assert.ok((await page.locator('.nw-scroll .ProseMirror').innerText()).includes('Apartado segundo'));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  assert.ok(!(await split.innerText()).includes('Apartado segundo'));
  await split.evaluate((e) => (e.scrollTop = 400));
  assert.equal(await page.locator('.nw-scroll').evaluate((e) => e.scrollTop), 0);
  await shot('dividida');
  await view('writer.view.split');
  assert.equal(await page.locator('.nw-split').count(), 0);
});

await check('ver en paralelo: otro documento al lado, con desplazamiento sincrónico', async () => {
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const { data } = await w.docx.writeDocx(w.ctl.toWriterDoc());
    let out = '';
    for (const b of data) out += String.fromCharCode(b);
    return btoa(out);
  });
  const chooser = page.waitForEvent('filechooser');
  await run('writer.view.sideBySide');
  await (await chooser).setFiles({ name: 'otro.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(b64, 'base64') });
  const side = page.locator('.nw-side');
  await side.waitFor();
  const frame = page.frameLocator('.nw-side iframe');
  await frame.locator('text=Capítulo dos').waitFor({ state: 'attached' });
  await page.waitForTimeout(500);
  await page.locator('.nw-scroll').evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.waitForTimeout(400);
  assert.ok(await page.locator('.nw-scroll').evaluate((e) => e.scrollWidth <= e.clientWidth + 2), 'la página debe caber a lo ancho');
  assert.ok((await frame.locator('body').evaluate((b) => b.ownerDocument.scrollingElement.scrollTop)) > 200);
  await shot('paralelo');
  await side.getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await page.locator('.nw-side').count(), 0);
});

await check('nueva ventana: muestra el documento y sigue sus cambios', async () => {
  const popup = page.context().waitForEvent('page');
  await run('writer.view.newWindow');
  const other = await popup;
  const frame = other.frameLocator('iframe');
  await frame.locator('text=Capítulo uno').waitFor({ state: 'attached', timeout: 60000 });
  await page.evaluate(() => {
    const v = window.__novaWriter.ctl.mainView;
    v.dispatch(v.state.tr.insertText('Añadido en la primera ventana. ', 2));
  });
  await frame.locator('text=Añadido en la primera ventana').waitFor({ state: 'attached', timeout: 15000 });
  if (shotsDir) await other.screenshot({ path: `${shotsDir}/ventana.png` });
  await other.close();
});

console.log(results.map((r) => r.join('  ')).join('\n'));
if (errors.length) console.log('ERRORES:', errors.slice(0, 8));
await browser.close();
process.exit(results.some((r) => r[0] === 'FAIL') || errors.length ? 1 : 0);
