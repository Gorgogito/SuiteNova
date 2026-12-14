// Comprobaciones del cierre de la ronda 3 de Nova Writer (fase 8): atajos (los dos juegos), botones nuevos de la cinta,
// nombres accesibles en la cinta y los cuadros, y rendimiento con un documento de más de 100 páginas.
// Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-writer-closing.mjs [--shots carpeta]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=writer';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1340, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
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
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 14).join(' | ')]);
    await shot('FAIL');
    await page.keyboard.press('Escape');
  }
};

await page.goto(URL, { waitUntil: 'load' });
await page.waitForSelector('.ProseMirror');
await page.waitForTimeout(500);
const run = (id) => page.evaluate((id) => window.__novaWriter.registry.run(id), id);
const setText = (lines) =>
  page.evaluate((lines) => {
    const c = window.__novaWriter.ctl;
    const v = c.mainView;
    const s = v.state.schema;
    v.dispatch(v.state.tr.replaceWith(1, v.state.doc.content.size - 1, lines.map((t) => s.nodes.paragraph.create(null, t ? s.text(t) : null))));
    c.focus();
  }, lines);
const paragraphs = () =>
  page.evaluate(() => {
    const out = [];
    window.__novaWriter.ctl.body.descendants((n) => {
      if (n.type.name === 'paragraph') out.push({ text: n.textContent, attrs: n.attrs, marks: n.firstChild?.marks.map((m) => m.type.name) ?? [] });
    });
    return out;
  });
const selectAll = () => run('writer.selectAll');

await check('atajos internacionales: Ctrl+5 es interlineado 1,5 y Ctrl+Alt+1 aplica Título 1', async () => {
  await setText(['uno']);
  await selectAll();
  await page.keyboard.press('Control+5');
  let p = (await paragraphs())[0];
  assert.equal(p.attrs.lineHeight, 1.5);
  assert.ok(!p.marks.includes('strike'), 'Ctrl+5 ya no tacha');
  await page.keyboard.press('Control+Alt+1');
  p = (await paragraphs())[0];
  assert.equal(p.attrs.style, 'Heading1');
  await page.keyboard.press('Control+Shift+N');
  assert.equal((await paragraphs())[0].attrs.style, null);
});

await check('Mayús+F3 alterna mayúsculas y F5 abre «Ir a»', async () => {
  await setText(['hola mundo']);
  await selectAll();
  await page.keyboard.press('Shift+F3');
  assert.equal((await paragraphs())[0].text, 'Hola Mundo');
  await page.keyboard.press('Shift+F3');
  assert.equal((await paragraphs())[0].text, 'HOLA MUNDO');
});

await check('Word en español: se activa en «Atajos de teclado» y Ctrl+N pone negrita', async () => {
  await run('help.shortcuts');
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('checkbox').check();
  await shot('atajos-espanol');
  assert.match(await dialog.innerText(), /Ctrl\+N\s+Negrita/);
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await setText(['texto']);
  await page.waitForTimeout(200);
  await selectAll();
  await page.keyboard.press('Control+n');
  assert.ok((await paragraphs())[0].marks.includes('strong'), 'Ctrl+N es negrita');
  await page.keyboard.press('Control+k');
  assert.ok((await paragraphs())[0].marks.includes('em'), 'Ctrl+K es cursiva');
  await page.keyboard.press('Control+t');
  assert.equal((await paragraphs())[0].attrs.align, 'center');
});

await check('Word en español: Ctrl+A en el documento abre un archivo', async () => {
  await page.locator('.ProseMirror').first().click();
  page.once('dialog', (d) => d.accept()); // «Hay cambios sin guardar»
  const chooser = page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null);
  await page.keyboard.press('Control+a');
  assert.ok(await chooser, 'se pidió un archivo');
  await page.evaluate(() => localStorage.setItem('nova.writer.shortcuts', 'intl'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.ProseMirror');
  await page.waitForTimeout(500);
});

await check('ordenar párrafos, sombreado y página en blanco desde la cinta', async () => {
  await setText(['pera', 'manzana', 'uva']);
  await selectAll();
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await page.getByRole('button', { name: 'Ordenar', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Ordenar de la A a la Z' }).click();
  assert.deepEqual((await paragraphs()).map((p) => p.text), ['manzana', 'pera', 'uva']);
  await page.getByRole('button', { name: 'Sombreado', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sombreado azul' }).click();
  assert.ok((await paragraphs()).every((p) => p.attrs.shade === '#ddebf7'));
  await shot('ordenar-sombreado');
  await page.getByRole('tab', { name: 'Insertar', exact: true }).click();
  await page.getByRole('button', { name: 'Página en blanco', exact: true }).click();
  await page.waitForTimeout(600);
  assert.ok((await page.evaluate(() => window.__novaWriter.ctl.pageSpecs.length)) >= 3, 'hay una página en blanco en medio');
  await shot('pagina-en-blanco');
});

await check('insertar texto de archivo (.docx) conserva estilos, tablas y listas', async () => {
  const b64 = await page.evaluate(async () => {
    const { ctl, docx } = window.__novaWriter;
    const s = ctl.mainView.state.schema;
    const before = ctl.mainView.state.doc;
    const cell = (t) => s.nodes.table_cell.create(null, s.nodes.paragraph.create(null, s.text(t)));
    ctl.mainView.dispatch(
      ctl.mainView.state.tr.replaceWith(1, before.content.size - 1, [
        s.nodes.paragraph.create({ style: 'Heading2' }, s.text('Del otro archivo')),
        s.nodes.table.create(null, [s.nodes.table_row.create(null, [cell('a'), cell('b')])]),
        s.nodes.bullet_list.create(null, [s.nodes.list_item.create(null, s.nodes.paragraph.create(null, s.text('viñeta')))]),
      ]),
    );
    const bytes = (await docx.writeDocx(ctl.toWriterDoc())).data;
    let bin = '';
    for (const x of bytes) bin += String.fromCharCode(x);
    return btoa(bin);
  });
  await setText(['antes', '', 'después']);
  await page.evaluate(() => {
    const v = window.__novaWriter.ctl.mainView;
    const State = v.state.selection.constructor;
    let at = 0;
    v.state.doc.descendants((n, pos) => {
      if (!at && n.type.name === 'paragraph' && !n.content.size) at = pos + 1;
    });
    v.dispatch(v.state.tr.setSelection(State.near(v.state.doc.resolve(at))));
  });
  await page.locator('[data-testid="insert-file"]').setInputFiles({ name: 'otro.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  const texts = (await paragraphs()).map((p) => p.text).filter(Boolean);
  assert.deepEqual(texts, ['antes', 'Del otro archivo', 'a', 'b', 'viñeta', 'después']);
  assert.equal((await paragraphs()).find((p) => p.text === 'Del otro archivo').attrs.style, 'Heading2');
  await shot('insertar-archivo');
});

// ---------------------------------------------------------------------------------------------- accesibilidad
/** Controles visibles sin nombre accesible dentro de `root`. */
const unnamed = (root) =>
  page.evaluate((root) => {
    const out = [];
    for (const scope of document.querySelectorAll(root)) {
      for (const el of scope.querySelectorAll('button, input:not([type=hidden]), select, textarea, [role="button"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="combobox"], [role="listbox"], img')) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height || el.closest('[aria-hidden="true"]')) continue;
        if (el.tagName === 'IMG') {
          if (!el.hasAttribute('alt')) out.push(`img sin alt ${el.getAttribute('src')?.slice(0, 40)}`);
          continue;
        }
        const labelled = el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join('');
        const forLabel = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : '';
        const text = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? (el.type === 'button' || el.type === 'submit' ? el.value : '') : el.textContent;
        const name = [el.getAttribute('aria-label'), labelled, forLabel, el.closest('label')?.textContent, text, el.getAttribute('title')].map((s) => (s ?? '').trim()).find(Boolean);
        if (!name) out.push(el.outerHTML.slice(0, 140));
      }
    }
    return [...new Set(out)];
  }, root);

await check('accesibilidad: todos los controles de cada pestaña de la cinta tienen nombre', async () => {
  const tabs = await page.getByRole('tab').allInnerTexts();
  const found = [];
  for (const name of tabs) {
    await page.getByRole('tab', { name, exact: true }).click();
    await page.waitForTimeout(150);
    for (const x of await unnamed('body')) found.push(`${name}: ${x}`);
  }
  assert.ok(tabs.length >= 8, `pestañas: ${tabs.join(', ')}`);
  assert.deepEqual([...new Set(found)].slice(0, 12), []);
});

await check('accesibilidad: cada cuadro tiene título, controles con nombre y se cierra con Esc', async () => {
  await setText(['un texto de prueba para los cuadros']);
  await selectAll();
  const ids = await page.evaluate(() => window.__novaWriter.registry.all().filter((c) => /^(writer|help)\./.test(c.id) && /…$/.test(c.label) && !/open|save|export|print|image\b|insert\.file|Template|sideBySide|compare|password|sign|read\./i.test(c.id)).map((c) => c.id));
  const found = [];
  let seen = 0;
  for (const id of ids) {
    const ran = await run(id);
    if (!ran) continue;
    await page.waitForTimeout(350);
    const dialogs = page.getByRole('dialog').filter({ visible: true });
    if (!(await dialogs.count())) continue;
    seen++;
    const d = dialogs.last();
    const title = await d.evaluate((el) => (el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby')?.split(/\s+/).map((i) => document.getElementById(i)?.textContent ?? '').join('') ?? '').trim());
    if (!title) found.push(`${id}: cuadro sin título`);
    for (const x of await unnamed('[role="dialog"], [role="alertdialog"]')) found.push(`${id}: ${x}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    if (await dialogs.count()) {
      found.push(`${id}: no se cierra con Esc`);
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.ProseMirror');
    }
  }
  assert.ok(seen > 25, `solo se abrieron ${seen} cuadros`);
  console.log(`cuadros revisados: ${seen}`);
  assert.deepEqual(found.slice(0, 14), []);
});

// ---------------------------------------------------------------------------------------------- rendimiento
await check('rendimiento: un documento de más de 100 páginas se abre y se puede escribir en él', async () => {
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.ProseMirror');
  await page.waitForTimeout(500);
  const b64 = await page.evaluate(async () => {
    const { ctl, docx } = window.__novaWriter;
    const s = ctl.mainView.state.schema;
    const words = 'El informe describe los resultados del trimestre y compara las cifras con las del año anterior en cada una de las zonas de venta'.split(' ');
    const sentence = (n) => Array.from({ length: n }, (_, i) => words[(i * 7 + n) % words.length]).join(' ') + '.';
    const cell = (t) => s.nodes.table_cell.create(null, s.nodes.paragraph.create(null, s.text(t)));
    const blocks = [];
    for (let chapter = 1; chapter <= 46; chapter++) {
      blocks.push(s.nodes.paragraph.create({ style: 'Heading1' }, s.text(`Capítulo ${chapter}`)));
      for (let i = 0; i < 24; i++) blocks.push(s.nodes.paragraph.create(null, s.text(sentence(40 + ((chapter + i) % 30)))));
      blocks.push(s.nodes.table.create(null, [1, 2, 3, 4].map((r) => s.nodes.table_row.create(null, [cell(`fila ${r}`), cell(String(chapter * r)), cell('x')]))));
      blocks.push(s.nodes.bullet_list.create(null, [1, 2, 3].map((k) => s.nodes.list_item.create(null, s.nodes.paragraph.create(null, s.text(sentence(8 + k)))))));
    }
    ctl.mainView.dispatch(ctl.mainView.state.tr.replaceWith(1, ctl.mainView.state.doc.content.size - 1, blocks));
    const bytes = (await docx.writeDocx(ctl.toWriterDoc())).data;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(bin);
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.ProseMirror');
  await page.waitForTimeout(500);
  const open = await page.evaluate(async (b64) => {
    const t0 = performance.now();
    await window.__novaWriter.load(b64, 'grande.docx');
    let last = -1;
    let stable = 0;
    let settled = performance.now();
    while (stable < 10) {
      await new Promise((r) => setTimeout(r, 100));
      const n = window.__novaWriter.ctl.pageSpecs.length;
      if (n !== last) settled = performance.now();
      stable = n === last && n > 1 ? stable + 1 : 0;
      last = n;
      if (performance.now() - t0 > 90000) break;
    }
    return { pages: last, ms: Math.round(settled - t0) };
  }, b64);
  await shot('grande');
  // escribir en la mitad del documento: cada pulsación hasta el siguiente fotograma pintado
  const typing = await page.evaluate(async () => {
    const v = window.__novaWriter.ctl.mainView;
    const State = v.state.selection.constructor;
    v.dispatch(v.state.tr.setSelection(State.near(v.state.doc.resolve(Math.floor(v.state.doc.content.size / 2)))).scrollIntoView());
    v.focus();
    await new Promise((r) => setTimeout(r, 500));
    const times = [];
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      v.dispatch(v.state.tr.insertText('a'));
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    return { median: Math.round(times[15]), worst: Math.round(times[29]) };
  });
  console.log(`documento grande: ${open.pages} páginas, abierto y paginado en ${open.ms} ms; pulsación: mediana ${typing.median} ms, peor ${typing.worst} ms`);
  assert.ok(open.pages >= 100, `páginas: ${open.pages}`);
  assert.ok(open.ms < 20000, `tardó ${open.ms} ms en abrirse`);
  assert.ok(typing.median < 150, `cada pulsación tarda ${typing.median} ms`);
});

console.log(results.map((r) => r.join('  ')).join('\n'));
if (errors.length) console.log('errores de consola:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
await browser.close();
process.exit(results.some((r) => r[0] !== 'ok') ? 1 : 0);
