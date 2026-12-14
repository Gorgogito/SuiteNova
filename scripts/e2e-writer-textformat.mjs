// End-to-end checks for text and paragraph formatting in Nova Writer: font effects, text effects, borders and shading, tabs, drop cap,
// character and linked styles, style sets, the style inspector, find by formatting, and keeping all of it through .docx. Needs
// `pnpm dev` on :1420. Usage: node scripts/e2e-writer-textformat.mjs [--shots dir]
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
const editor = page.locator('.ProseMirror').first();

const LONG = 'Capitular: este párrafo es largo para que la letra baje tres líneas y el resto del texto la rodee por la derecha. '.repeat(3).trim();
const TEXTS = ['Sombra y contorno', 'Escala ancha', 'Brillo de Word', 'Cuadro uno', 'Cuadro dos', 'Uno\tDos', LONG, 'Una palabra destacada aquí', 'Título de prueba'];

await editor.click();
for (const [i, t] of TEXTS.entries()) {
  const parts = t.split('\t');
  await page.keyboard.insertText(parts[0]);
  if (parts[1]) {
    await page.keyboard.press('Tab');
    await page.keyboard.insertText(parts[1]);
  }
  if (i < TEXTS.length - 1) await page.keyboard.press('Enter');
}

/** Selects the text `what` inside the first paragraph that holds it. */
const select = async (what) => {
  await page.evaluate((t) => {
    const v = window.__novaWriter.ctl.mainView;
    let from = -1;
    v.state.doc.descendants((n, pos) => {
      if (from < 0 && n.isTextblock && n.textContent.includes(t)) from = pos + 1 + n.textContent.indexOf(t);
    });
    const Sel = v.state.selection.constructor;
    v.dispatch(v.state.tr.setSelection(Sel.create(v.state.doc, from, from + t.length)));
    v.focus();
  }, what);
  await page.waitForTimeout(150);
};
const menu = async (tab, name, item) => {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  const drop = page.locator(`button[aria-haspopup="menu"][aria-label="${name}"]`).or(page.locator('button[aria-haspopup="menu"]', { hasText: name })).first();
  // at this width the «Texto» group of Insert is folded into one button
  if (!(await drop.isVisible())) await page.getByRole('button', { name: 'Texto', exact: true }).first().click();
  await drop.click();
  await page.getByRole('menuitem', { name: item, exact: true }).or(page.getByRole('menuitemcheckbox', { name: item, exact: true })).click();
  await page.waitForTimeout(300);
};
const dialog = () => page.getByRole('dialog');
const ok = async () => {
  await dialog().getByRole('button', { name: 'Aceptar' }).click();
  await page.waitForTimeout(350);
};
/** The computed style of the element that holds `text` most closely. */
const styleOf = (text, props) => page.evaluate(([t, p]) => {
  const all = [...document.querySelectorAll('.ProseMirror .nw-p, .ProseMirror .nw-p *')].filter((e) => e.textContent.includes(t));
  const el = all[all.length - 1];
  const cs = getComputedStyle(el);
  return Object.fromEntries(p.map((k) => [k, cs.getPropertyValue(k)]));
}, [text, props]);
const attrsOf = (text) => page.evaluate((t) => {
  let out = null;
  window.__novaWriter.ctl.mainView.state.doc.descendants((n) => {
    if (!out && n.type.name === 'paragraph' && n.textContent.includes(t)) out = { ...n.attrs, marks: n.firstChild?.marks.map((m) => m.type.name) ?? [] };
  });
  return out;
}, text);

await check('cuadro Fuente: sombra y contorno', async () => {
  await select('Sombra y contorno');
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await page.keyboard.press('Control+d');
  await dialog().getByRole('checkbox', { name: 'Sombra' }).check();
  await dialog().getByRole('checkbox', { name: 'Contorno' }).check();
  await ok();
  const css = await styleOf('Sombra y contorno', ['-webkit-text-stroke-width', 'text-shadow']);
  assert.notEqual(css['text-shadow'], 'none', JSON.stringify(css));
  assert.notEqual(css['-webkit-text-stroke-width'], '0px', JSON.stringify(css));
});

await check('cuadro Fuente: escala 150 % ensancha las letras sin pisar lo que sigue', async () => {
  await select('Escala ancha');
  const before = await page.evaluate(() => [...document.querySelectorAll('.ProseMirror .nw-p')].find((p) => p.textContent === 'Escala ancha').firstChild.textContent);
  await page.keyboard.press('Control+d');
  await dialog().getByLabel('Escala (%)').fill('150');
  await ok();
  await page.waitForTimeout(300);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.ProseMirror .nw-scaled')].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: e.offsetWidth }; }));
  assert.equal(boxes.length, 2, `${before} ${JSON.stringify(boxes)}`);
  assert.ok(boxes[0].r - boxes[0].l > boxes[0].w * 1.4, JSON.stringify(boxes));
  assert.ok(boxes[1].l >= boxes[0].r - 1, JSON.stringify(boxes));
});

await check('efectos de texto de la cinta: resplandor', async () => {
  await select('Brillo de Word');
  await menu('Inicio', 'Efectos de texto', 'Resplandor azul');
  assert.match((await styleOf('Brillo de Word', ['text-shadow']))['text-shadow'], /rgb/);
});

await check('bordes y sombreado: un cuadro que comparten dos párrafos', async () => {
  await select('uno');
  await page.evaluate(() => {
    const v = window.__novaWriter.ctl.mainView;
    let a = -1, b = -1;
    v.state.doc.descendants((n, pos) => {
      if (n.textContent === 'Cuadro uno' && a < 0) a = pos + 1;
      if (n.textContent === 'Cuadro dos' && b < 0) b = pos + 3;
    });
    v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, a, b)));
    v.focus();
  });
  await menu('Inicio', 'Bordes', 'Bordes y sombreado…');
  await dialog().getByRole('button', { name: 'Cuadro' }).click();
  await dialog().getByLabel('Estilo de línea').selectOption('double');
  await dialog().getByRole('tab', { name: 'Sombreado' }).click();
  await dialog().getByLabel('Color de relleno').fill('#ffeeaa');
  await shot('cuadro-bordes');
  await ok();
  const one = await styleOf('Cuadro uno', ['border-top-style', 'border-bottom-style', 'background-color']);
  const two = await styleOf('Cuadro dos', ['border-top-style', 'border-bottom-style']);
  assert.deepEqual([one['border-top-style'], one['border-bottom-style'], two['border-top-style'], two['border-bottom-style']], ['double', 'none', 'none', 'double'], JSON.stringify([one, two]));
  assert.equal(one['background-color'], 'rgb(255, 238, 170)');
});

await check('tabulaciones: una a la derecha con puntos', async () => {
  await select('Dos');
  await page.evaluate(() => {
    const v = window.__novaWriter.ctl.mainView;
    let at = -1;
    v.state.doc.descendants((n, pos) => { if (at < 0 && n.textContent === 'Uno\tDos') at = pos + 1; });
    v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, at)));
    v.focus();
  });
  await menu('Inicio', 'Bordes', 'Tabulaciones…');
  await dialog().getByLabel('Posición (cm)').fill('10');
  await dialog().getByLabel('Alineación').selectOption('right');
  await dialog().getByLabel('Relleno').selectOption('dot');
  await dialog().getByRole('button', { name: 'Establecer' }).click();
  await ok();
  const attrs = await attrsOf('Dos');
  assert.deepEqual(attrs.tabs.map((t) => [Math.round(t.pos), t.kind, t.leader]), [[283, 'right', 'dot']]);
  const got = await page.evaluate(() => {
    const tab = document.querySelector('.ProseMirror .nw-tab');
    return { w: tab.getBoundingClientRect().width, bg: getComputedStyle(tab).backgroundImage };
  });
  assert.ok(got.w > 200 && got.bg !== 'none', JSON.stringify(got));
});

await check('letra capital en el texto', async () => {
  await select('Capitular');
  await menu('Insertar', 'Letra capital', 'En el texto');
  const got = await page.evaluate(() => {
    const cap = document.querySelector('.ProseMirror .nw-dropcap');
    const p = cap.closest('.nw-p').getBoundingClientRect();
    const r = cap.getBoundingClientRect();
    return { letter: cap.textContent, height: r.height, float: getComputedStyle(cap).float, left: r.left - p.left, paragraph: p.height };
  });
  assert.equal(got.letter, 'C');
  assert.equal(got.float, 'left');
  assert.ok(got.height > 50 && got.left < 2 && got.paragraph > got.height, JSON.stringify(got));
  await shot('capital');
});

await check('estilo de carácter de la galería y estilo vinculado nuevo', async () => {
  await select('destacada');
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await page.getByLabel('Estilo de párrafo').first().selectOption('IntenseEmphasis');
  await page.waitForTimeout(200);
  assert.equal((await styleOf('destacada', ['font-style']))['font-style'], 'italic');
  await select('aquí');
  await menu('Inicio', 'Gestionar', 'Crear un estilo…');
  await dialog().getByLabel('Nombre').fill('Mi vinculado');
  await dialog().getByLabel('Tipo de estilo').selectOption('linked');
  await dialog().getByRole('checkbox', { name: 'Negrita' }).check();
  await ok();
  const styles = await page.evaluate(() => window.__novaWriter.ctl.styles.filter((s) => s.name.startsWith('Mi vinculado')).map((s) => [s.name, s.type ?? 'paragraph', !!s.link]));
  assert.deepEqual(styles, [['Mi vinculado', 'paragraph', true], ['Mi vinculado Carácter', 'character', true]]);
  assert.equal((await styleOf('aquí', ['font-weight']))['font-weight'], '700');
  assert.equal((await styleOf('Una palabra', ['font-weight']))['font-weight'], '400');
});

await check('conjunto de estilos y el inspector', async () => {
  await select('Título de prueba');
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await page.getByLabel('Estilo de párrafo').first().selectOption('Heading1');
  await menu('Diseño', 'Conjuntos de estilos', 'Sombreado');
  assert.equal((await styleOf('Título de prueba', ['background-color']))['background-color'], 'rgb(68, 114, 196)');
  await shot('conjunto');
  await menu('Inicio', 'Gestionar', 'Inspector de estilos');
  await select('destacada');
  const panel = page.getByRole('complementary', { name: 'Inspector de estilos' });
  assert.equal(await panel.getByTestId('inspector-cstyle').innerText(), 'Énfasis intenso');
  await select('Brillo');
  await panel.getByText('Efectos de texto').waitFor({ timeout: 2000 });
  await shot('inspector');
  await panel.getByRole('button', { name: 'Cerrar' }).click();
});

await check('buscar por formato: estilo de carácter', async () => {
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await editor.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+f');
  await page.getByRole('textbox', { name: 'Buscar' }).first().fill('a');
  await page.getByRole('button', { name: 'Opciones de búsqueda' }).click();
  await page.getByLabel('Estilo de carácter', { exact: true }).selectOption('IntenseEmphasis');
  await page.waitForTimeout(400);
  await shot('buscar');
  // «destacada» is the only text with that character style, and it has three «a»
  await page.getByText(/de 3\b/).first().waitFor({ timeout: 2000 });
  await page.keyboard.press('Escape');
});

await check('el texto con escala no se descuadra al resaltarlo una búsqueda', async () => {
  await editor.click();
  await page.keyboard.press('Control+f');
  await page.getByRole('textbox', { name: 'Buscar' }).first().fill('a');
  await page.waitForTimeout(600);
  const gaps = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.ProseMirror .nw-scaled')].map((e) => e.getBoundingClientRect());
    // boxes of the same word touch; between the two words there is one space
    return boxes.slice(1).map((r, i) => Math.round(r.left - boxes[i].right));
  });
  await shot('escala-buscando');
  assert.ok(gaps.length > 2 && gaps.every((g) => g > -2 && g < 8), JSON.stringify(gaps));
  await page.keyboard.press('Escape');
});

await check('todo se conserva al guardar .docx y volver a abrir', async () => {
  const snapshot = () => page.evaluate(() => {
    const out = [];
    window.__novaWriter.ctl.body.descendants((n) => {
      if (n.type.name !== 'paragraph') return true;
      const marks = [];
      n.forEach((c) => c.marks.length && marks.push(`${c.textContent}:${c.marks.map((m) => m.type.name).sort().join('+')}`));
      const a = n.attrs;
      out.push(JSON.stringify([n.textContent.slice(0, 20), a.style, marks, a.border ? Object.keys(a.border).sort() : null, a.shade, a.tabs?.length ?? 0, a.dropCap?.type ?? null]));
      return false;
    });
    return out;
  });
  const before = await snapshot();
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const { data } = await w.docx.writeDocx(w.ctl.toWriterDoc());
    let s = '';
    for (const b of data) s += String.fromCharCode(b);
    return btoa(s);
  });
  if (shotsDir) fs.writeFileSync(`${shotsDir}/nova-textformat.docx`, Buffer.from(b64, 'base64'));
  await page.evaluate((b) => window.__novaWriter.load(b, 'formato.docx'), b64);
  await page.waitForTimeout(1200);
  assert.deepEqual(await snapshot(), before);
  await shot('reabierto');
});

console.log(results.map((r) => r.join('  ')).join('\n'));
if (errors.length) console.log('ERRORES:', errors.slice(0, 8));
await browser.close();
process.exit(results.some((r) => r[0] === 'FAIL') || errors.length ? 1 : 0);
