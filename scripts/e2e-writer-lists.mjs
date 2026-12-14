// End-to-end checks for lists in Nova Writer: multilevel numbering, demoting, restarting and continuing, defining a new
// list, picture bullets, numbered headings, and keeping all of it through .docx save and reopen. Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-writer-lists.mjs [--shots dir]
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
await page.evaluate(() => localStorage.removeItem('nova.writer.listStyles'));
await page.waitForSelector('.ProseMirror');
await page.waitForTimeout(500);
const editor = page.locator('.ProseMirror').first();

/** «label text» of every paragraph, as drawn. */
const lines = () => page.evaluate(() => [...document.querySelectorAll('.ProseMirror .nw-p')].map((p) => `${p.dataset.label !== undefined ? `${p.dataset.label.trim()} ` : ''}${p.textContent}`).filter(Boolean));
/** Puts the cursor at the end of the paragraph that reads `text`. */
const at = async (text) => {
  await page.evaluate((t) => {
    const v = window.__novaWriter.ctl.mainView;
    let end = -1;
    v.state.doc.descendants((n, pos) => {
      if (n.type.name === 'paragraph' && n.textContent === t && end < 0) end = pos + n.nodeSize - 1;
    });
    v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near(v.state.doc.resolve(end))));
    v.focus();
  }, text);
};
const menu = async (name, item) => {
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await page.locator(`button[aria-haspopup="menu"][aria-label="${name}"]`).or(page.locator('button[aria-haspopup="menu"]', { hasText: name })).first().click();
  await page.getByRole('menuitem', { name: item, exact: true }).or(page.getByRole('menuitemcheckbox', { name: item, exact: true })).click();
  await page.waitForTimeout(300);
};
let saved = 0;
const saveAndReopen = async () => {
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const { data } = await w.docx.writeDocx(w.ctl.toWriterDoc());
    let s = '';
    for (const b of data) s += String.fromCharCode(b);
    return btoa(s);
  });
  if (shotsDir) fs.writeFileSync(`${shotsDir}/nova-${++saved}.docx`, Buffer.from(b64, 'base64'));
  await page.evaluate((b) => window.__novaWriter.load(b, 'listas.docx'), b64);
  await page.waitForTimeout(1200);
};

await editor.click();
for (const t of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
  await page.keyboard.insertText(t);
  await page.keyboard.press('Enter');
}
await page.keyboard.insertText('Suelto');

await check('lista multinivel «1. 1.1. 1.1.1.» y Tab para bajar de nivel', async () => {
  await page.evaluate(() => {
    const v = window.__novaWriter.ctl.mainView;
    let end = 0;
    v.state.doc.descendants((n, pos) => {
      if (n.textContent === 'Cuatro' && n.type.name === 'paragraph') end = pos + n.nodeSize - 1;
    });
    v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, 2, end)));
  });
  await menu('Lista multinivel', '1. 1.1. 1.1.1.');
  assert.deepEqual(await lines(), ['1. Uno', '2. Dos', '3. Tres', '4. Cuatro', 'Suelto']);
  await at('Dos');
  await page.keyboard.press('Tab');
  await at('Tres');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  assert.deepEqual(await lines(), ['1. Uno', '1.1. Dos', '1.1.1. Tres', '2. Cuatro', 'Suelto']);
  await shot('multinivel');
});

await check('reiniciar, continuar y establecer el valor', async () => {
  await at('Cuatro');
  await menu('Numeración', 'Reiniciar en 1');
  assert.deepEqual((await lines()).slice(3), ['1. Cuatro', 'Suelto']);
  await at('Cuatro');
  await menu('Numeración', 'Continuar numeración');
  assert.deepEqual((await lines()).slice(3), ['2. Cuatro', 'Suelto']);
  await at('Cuatro');
  await menu('Numeración', 'Establecer valor de numeración…');
  const d = page.getByRole('dialog');
  await d.getByLabel('Empezar en').fill('7');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.deepEqual((await lines()).slice(3), ['7. Cuatro', 'Suelto']);
});

await check('definir un formato propio («Cap %1», desde 3)', async () => {
  await at('Uno');
  await menu('Numeración', 'Definir nuevo formato de número…');
  const d = page.getByRole('dialog');
  await d.getByLabel('Texto del número').fill('Cap %1');
  await d.getByLabel('Empezar en').fill('3');
  await shot('definir');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  assert.equal((await lines())[0], 'Cap 3 Uno');
  // the value set before is kept when the list takes another format
  assert.equal((await lines())[3], 'Cap 7 Cuatro');
});

await check('guardar y reabrir conserva los números', async () => {
  const before = await lines();
  await saveAndReopen();
  assert.deepEqual(await lines(), before);
});

await check('viñeta de la biblioteca y viñeta de imagen', async () => {
  await at('Suelto');
  await menu('Viñetas', 'Viñeta de marca');
  assert.equal((await lines()).at(-1), '✔ Suelto');
  await menu('Viñetas', 'Definir nueva viñeta…');
  const d = page.getByRole('dialog');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGNgYPj/Hx8eGQoAAP0nf4EBgiS9AAAAAElFTkSuQmCC', 'base64');
  await d.getByLabel('Imagen como viñeta').setInputFiles({ name: 'punto.png', mimeType: 'image/png', buffer: png });
  await page.waitForTimeout(200);
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  await saveAndReopen();
  assert.ok(await page.evaluate(() => document.querySelector('.ProseMirror .nw-p[data-picture]')?.style.getPropertyValue('--nw-num-picture').includes('data:image/png')), 'la viñeta de imagen no volvió');
});

await check('numerar los títulos con la lista vinculada', async () => {
  await page.evaluate(() => {
    const w = window.__novaWriter;
    const v = w.ctl.mainView;
    const schema = v.state.schema;
    const h = (style, text) => schema.nodes.paragraph.create({ style }, schema.text(text));
    const section = v.state.doc.firstChild;
    v.dispatch(v.state.tr.replaceWith(1, 1 + section.content.size, [h('Heading1', 'Intro'), h(null, 'texto'), h('Heading2', 'Detalle'), h('Heading1', 'Final')]));
  });
  await menu('Lista multinivel', 'Capítulo 1, 1.1');
  assert.deepEqual(await lines(), ['Capítulo 1 Intro', 'texto', '1.1 Detalle', 'Capítulo 2 Final']);
  await shot('titulos');
  await saveAndReopen();
  assert.deepEqual(await lines(), ['Capítulo 1 Intro', 'texto', '1.1 Detalle', 'Capítulo 2 Final']);
});

await check('un estilo de lista se guarda y se puede volver a elegir', async () => {
  await at('texto');
  await menu('Lista multinivel', 'Definir nueva lista multinivel…');
  let d = page.getByRole('dialog');
  await d.getByLabel('Texto del número').fill('§%1');
  await d.getByLabel('Nombre del estilo de lista').fill('Cláusulas');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  await menu('Lista multinivel', 'Definir nueva lista multinivel…');
  d = page.getByRole('dialog');
  await d.getByLabel('Estilos de lista guardados').selectOption('Cláusulas');
  assert.equal(await d.getByLabel('Texto del número').inputValue(), '§%1');
  await shot('estilo-lista');
  await d.getByRole('button', { name: 'Cancelar' }).click();
});

await check('cambiar el nivel de lista desde la cinta, también en el primer elemento', async () => {
  const b = await page.evaluate(() => {
    const w = window.__novaWriter;
    const v = w.ctl.mainView;
    const { nodes } = v.state.schema;
    const item = (t) => nodes.list_item.create(null, nodes.paragraph.create(null, v.state.schema.text(t)));
    const section = v.state.doc.firstChild;
    v.dispatch(v.state.tr.replaceWith(1, 1 + section.content.size, [nodes.ordered_list.create(null, [item('Alfa'), item('Beta'), item('Gamma')])]));
  });
  const level = async (n) => {
    await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
    await page.locator('button[aria-haspopup="menu"][aria-label="Numeración"]').first().click();
    await page.getByRole('menuitem', { name: 'Cambiar nivel de lista' }).click();
    await page.getByRole('menuitem', { name: `Nivel ${n}` }).or(page.getByRole('menuitemcheckbox', { name: `Nivel ${n}` })).click();
    await page.waitForTimeout(300);
  };
  const margins = () => page.evaluate(() => [...document.querySelectorAll('.ProseMirror .nw-p[data-label]')].map((p) => Math.round(parseFloat(p.style.marginLeft))));
  await at('Beta');
  await level(3);
  let m = await margins();
  assert.ok(m[1] > m[0] && m[2] === m[0], `sangrías ${m}`);
  assert.equal((await lines())[2], '2. Gamma');
  await at('Alfa');
  await level(2);
  m = await margins();
  assert.ok(m[0] > m[2], `sangrías ${m}`);
  await at('Beta');
  await level(1);
  m = await margins();
  assert.equal(m[1], m[2]);
  await shot('nivel');
});

await check('un número que no cabe lleva el texto a la siguiente tabulación', async () => {
  await at('Gamma');
  await menu('Numeración', 'Definir nuevo formato de número…');
  const d = page.getByRole('dialog');
  await d.getByLabel('Texto del número').fill('Disposición número %1.');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(600);
  const got = await page.evaluate(() => {
    const p = [...document.querySelectorAll('.ProseMirror .nw-p')].find((x) => x.textContent === 'Gamma');
    const r = document.createRange();
    r.selectNodeContents(p);
    const text = [...r.getClientRects()].at(-1).left;
    const margin = p.parentElement.closest('.nw-section, .ProseMirror').getBoundingClientRect().left;
    return { hang: p.style.getPropertyValue('--nw-hang'), width: parseFloat(getComputedStyle(p, '::before').width), x: text - p.getBoundingClientRect().left + parseFloat(getComputedStyle(p).marginLeft), margin };
  });
  assert.match(got.hang, /px$/);
  // the text starts on a multiple of 36 pt
  assert.ok(Math.abs(got.x / 48 - Math.round(got.x / 48)) < 0.05, JSON.stringify(got));
  await shot('tabulacion');
});

await check('el estilo de lista viaja con el documento y sale en la galería', async () => {
  await at('Gamma');
  await menu('Lista multinivel', 'Definir nueva lista multinivel…');
  let d = page.getByRole('dialog');
  await d.getByLabel('Texto del número').fill('Art. %1');
  await d.getByLabel('Nombre del estilo de lista').fill('Artículos');
  await d.getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => localStorage.removeItem('nova.writer.listStyles'));
  await saveAndReopen();
  await at('Gamma');
  await menu('Viñetas', 'Viñeta redonda');
  await menu('Lista multinivel', 'Artículos');
  assert.match((await lines()).join('|'), /Art\. \d Gamma/);
  await menu('Lista multinivel', 'Definir nueva lista multinivel…');
  d = page.getByRole('dialog');
  await d.getByLabel('Estilos de lista guardados').selectOption('Artículos');
  await d.getByRole('button', { name: 'Eliminar estilo' }).click();
  await d.getByRole('button', { name: 'Cancelar' }).click();
  assert.deepEqual(await page.evaluate(() => window.__novaWriter.ctl.listStyles.map((x) => x.name).filter((n) => n === 'Artículos')), []);
});

console.log(results.map((r) => r.join('  ')).join('\n'));
if (errors.length) console.log('ERRORES:', errors.slice(0, 8));
await browser.close();
process.exit(results.some((r) => r[0] === 'FAIL') || errors.length ? 1 : 0);
