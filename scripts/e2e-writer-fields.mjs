// End-to-end checks for fields and building blocks in Nova Writer: «Insert field», date and time, field codes, Quick Parts and
// AutoText, repeating sections, and keeping all of it through .docx. Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-writer-fields.mjs [--shots dir]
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

await page.locator('.ProseMirror').first().click();
await page.keyboard.insertText('Capítulo primero');
await page.evaluate(() => {
  const c = window.__novaWriter.ctl;
  c.title = 'Informe de prueba';
  localStorage.removeItem('suitenova.writer.blocks');
  const v = c.mainView;
  let at = -1;
  v.state.doc.descendants((n, pos) => {
    if (at < 0 && n.type.name === 'paragraph') at = pos;
  });
  v.dispatch(v.state.tr.setNodeMarkup(at, undefined, { ...v.state.doc.nodeAt(at).attrs, style: 'Heading1' }));
  c.focus();
});
await page.keyboard.press('End');
await page.keyboard.press('Enter');

const fields = () =>
  page.evaluate(() => {
    const out = [];
    window.__novaWriter.ctl.body.descendants((n) => {
      if (n.type.name === 'field') out.push({ kind: n.attrs.kind, result: n.attrs.result, arg: n.attrs.arg, switches: n.attrs.switches });
    });
    return out;
  });
const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
/** A button of the «Texto» group of Insert, which is folded into one button at this width. */
const textGroup = async (name) => {
  await tab('Insertar');
  const b = page.getByRole('button', { name, exact: true }).first();
  if (!(await b.isVisible())) await page.getByRole('button', { name: 'Texto', exact: true }).first().click();
  await b.click();
};
const dialog = () => page.getByRole('dialog').last();
const focus = async () => {
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__novaWriter.ctl.focus());
};
const insertField = async (field, fill) => {
  await textGroup('Elementos rápidos');
  await page.getByRole('menuitem', { name: 'Insertar campo…' }).click();
  await dialog().getByRole('option', { name: field, exact: true }).click();
  if (fill) await fill();
  await dialog().getByRole('button', { name: 'Aceptar' }).click();
  await focus();
};
const newLine = async () => {
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
};

await check('insertar campo: el título del documento en mayúsculas', async () => {
  await insertField('TITLE', async () => {
    await dialog().getByLabel('Formato', { exact: true }).selectOption({ label: 'Mayúsculas' });
    assert.equal(await dialog().getByTestId('field-preview').innerText(), 'INFORME DE PRUEBA');
    await shot('cuadro-campo');
  });
  assert.deepEqual((await fields()).at(-1), { kind: 'title', result: 'INFORME DE PRUEBA', arg: null, switches: '\\* Upper' });
});

await check('insertar campo: condición y texto de un estilo', async () => {
  await newLine();
  await insertField('IF', async () => {
    await dialog().getByLabel('Primer valor').fill('5');
    await dialog().getByLabel('Comparación').selectOption('>');
    await dialog().getByLabel('Segundo valor').fill('3');
    await dialog().getByLabel('Texto si se cumple').fill('mayor');
    await dialog().getByLabel('Texto si no se cumple').fill('menor');
  });
  await newLine();
  await insertField('STYLEREF');
  const f = await fields();
  assert.equal(f.at(-2).result, 'mayor');
  assert.equal(f.at(-1).result, 'Capítulo primero');
});

await check('F9 actualiza los campos y Alt+F9 enseña los códigos', async () => {
  await page.evaluate(() => {
    window.__novaWriter.ctl.title = 'Otro título';
  });
  await focus();
  await page.keyboard.press('F9');
  await page.waitForTimeout(300);
  assert.equal((await fields())[0].result, 'OTRO TÍTULO');
  await page.keyboard.press('Alt+F9');
  await page.waitForTimeout(200);
  const code = await page.locator('.ProseMirror .nw-field').first().evaluate((e) => getComputedStyle(e, '::after').content);
  assert.ok(code.includes('TITLE'), code);
  await shot('codigos');
  await page.keyboard.press('Alt+F9');
});

await check('fecha y hora: como campo que se actualiza', async () => {
  await newLine();
  await textGroup('Fecha y hora…');
  await dialog().getByRole('option').nth(2).click();
  await dialog().getByRole('checkbox', { name: 'Actualizar automáticamente' }).check();
  await shot('fecha');
  await dialog().getByRole('button', { name: 'Aceptar' }).click();
  await focus();
  const f = (await fields()).at(-1);
  assert.equal(f.kind, 'date');
  assert.match(f.result, / de \d{4}$/);
});

await check('autotexto: guardar la selección, escribir su nombre y F3', async () => {
  await newLine();
  await page.keyboard.insertText('Atentamente, el equipo');
  await page.keyboard.press('Shift+Home');
  await page.waitForTimeout(200);
  await page.keyboard.press('Alt+F3');
  await dialog().getByLabel('Nombre').fill('despedida');
  await shot('guardar-bloque');
  await dialog().getByRole('button', { name: 'Aceptar' }).click();
  await focus();
  await newLine();
  await page.keyboard.type('despedida');
  await page.waitForTimeout(200);
  await page.keyboard.press('F3');
  await page.waitForTimeout(300);
  const text = await page.evaluate(() => window.__novaWriter.ctl.text());
  assert.equal(text.split('Atentamente, el equipo').length - 1, 2, text);
});

await check('partes rápidas: el menú ofrece el bloque y la propiedad del documento', async () => {
  await newLine();
  await textGroup('Elementos rápidos');
  await shot('partes-rapidas');
  await page.getByRole('menuitem', { name: 'despedida' }).click();
  await focus();
  await textGroup('Elementos rápidos');
  await page.getByRole('menuitem', { name: 'Propiedad del documento' }).click();
  await page.getByRole('menuitem', { name: 'Título', exact: true }).click();
  await focus();
  assert.equal((await fields()).at(-1).result, 'Otro título');
});

await check('sección repetida: crear, agregar y quitar un elemento', async () => {
  await newLine();
  await page.keyboard.insertText('Elemento de la lista');
  await tab('Programador');
  const items = () => page.locator('.ProseMirror .nw-ccb-item').count();
  const pick = async (name) => {
    const drop = page.locator('button[aria-haspopup="menu"][aria-label="Sección repetida"]').or(page.locator('button[aria-haspopup="menu"]', { hasText: 'Sección repetida' })).first();
    await drop.click();
    await page.getByRole('menuitem', { name, exact: true }).click();
    await page.waitForTimeout(300);
  };
  await pick('Sección repetida');
  assert.equal(await items(), 1);
  await pick('Agregar elemento');
  await pick('Agregar elemento');
  assert.equal(await items(), 3);
  await pick('Quitar elemento');
  assert.equal(await items(), 2);
  await shot('seccion-repetida');
});

await check('fórmulas fuera de tabla, SET y números con letras', async () => {
  await newLine();
  const custom = async (code) => {
    await textGroup('Elementos rápidos');
    await page.getByRole('menuitem', { name: 'Insertar campo…' }).click();
    await dialog().getByLabel('Código del campo').fill(code);
    await dialog().getByRole('button', { name: 'Aceptar' }).click();
    await focus();
    await page.keyboard.insertText(' ');
  };
  await custom('SET Precio "25"');
  await custom('= Precio * 4');
  await custom('= 1234 \\* CardText');
  await custom('SYMBOL 169');
  await page.keyboard.press('F9');
  await page.waitForTimeout(300);
  assert.deepEqual((await fields()).slice(-3).map((f) => f.result), ['100', 'Mil doscientos treinta y cuatro', '©']);
});

await check('sección repetida de filas de una tabla', async () => {
  await page.evaluate(() => {
    const c = window.__novaWriter.ctl;
    const v = c.mainView;
    // a new paragraph at the end of the text, outside the repeating section made above
    const section = v.state.doc.child(v.state.doc.childCount - 1);
    const end = v.state.doc.content.size - 1;
    v.dispatch(v.state.tr.insert(end, section.type.schema.nodes.paragraph.create(null, section.type.schema.text('Tabla'))));
    const { nodes } = v.state.schema;
    const cell = (t) => nodes.table_cell.create(null, nodes.paragraph.create(null, v.state.schema.text(t)));
    const table = nodes.table.create(null, ['Producto', 'Lápiz', 'Total'].map((t) => nodes.table_row.create(null, [cell(t), cell('x')])));
    const last = v.state.doc.content.size - 1;
    v.dispatch(v.state.tr.insert(last, table));
    c.focus();
  });
  await page.locator('.ProseMirror td', { hasText: 'Lápiz' }).click();
  await tab('Programador');
  const pick = async (name) => {
    await page.locator('button[aria-haspopup="menu"]', { hasText: 'Sección repetida' }).first().click();
    await page.getByRole('menuitem', { name, exact: true }).click();
    await page.waitForTimeout(300);
  };
  const rows = () => page.locator('.ProseMirror tr.nw-row-repeat').count();
  await pick('Sección repetida');
  assert.equal(await rows(), 1);
  await pick('Agregar elemento');
  await pick('Agregar elemento');
  assert.equal(await rows(), 3);
  await pick('Quitar elemento');
  assert.equal(await rows(), 2);
  await shot('filas-repetidas');
});

await check('organizador: importar los bloques de una plantilla', async () => {
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const doc = w.ctl.toWriterDoc();
    const block = { name: 'membrete', gallery: 'autoText', category: 'General', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Oficina central' }] }] };
    const { data } = await w.docx.writeDocx({ ...doc, buildingBlocks: [block] });
    let s = '';
    for (const b of data) s += String.fromCharCode(b);
    return btoa(s);
  });
  await tab('Insertar');
  await textGroup('Elementos rápidos');
  await page.getByRole('menuitem', { name: 'Organizador de bloques de creación…' }).click();
  await dialog().getByTestId('blocks-file').setInputFiles({ name: 'plantilla.dotx', mimeType: 'application/octet-stream', buffer: Buffer.from(b64, 'base64') });
  await dialog().getByRole('status').waitFor();
  assert.match(await dialog().getByRole('status').innerText(), /1$/);
  assert.equal(await dialog().getByRole('option', { name: /membrete/ }).count(), 1);
  await shot('importar');
  await dialog().getByRole('button', { name: 'Cerrar' }).click();
});

await check('todo se conserva al guardar .docx y volver a abrir', async () => {
  await page.evaluate(() => {
    const c = window.__novaWriter.ctl;
    c.setBuildingBlock({ name: 'aviso', gallery: 'quickPart', category: 'Legal', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Documento confidencial' }] }] });
    c.customProps = [{ name: 'Proyecto', type: 'lpwstr', value: 'Nova' }];
    c.company = 'Empresa de Prueba';
  });
  const snapshot = () =>
    page.evaluate(() => {
      const c = window.__novaWriter.ctl;
      const out = [];
      c.body.descendants((n) => {
        if (n.type.name === 'field') out.push(`${n.attrs.kind}:${n.attrs.switches}:${n.attrs.result}`);
        if (n.type.name === 'content_control_block') out.push(`bloque:${n.attrs.kind}`);
        if (n.type.name === 'table_row' && n.attrs.repeat) out.push(`fila:${n.attrs.repeat.item}`);
      });
      return { out, blocks: c.buildingBlocks.map((b) => `${b.gallery}/${b.name}`), props: c.customProps, company: c.company };
    });
  const before = await snapshot();
  const b64 = await page.evaluate(async () => {
    const w = window.__novaWriter;
    const { data } = await w.docx.writeDocx(w.ctl.toWriterDoc());
    let s = '';
    for (const b of data) s += String.fromCharCode(b);
    return btoa(s);
  });
  if (shotsDir) fs.writeFileSync(`${shotsDir}/nova-fields.docx`, Buffer.from(b64, 'base64'));
  await page.evaluate((b) => window.__novaWriter.load(b, 'campos.docx'), b64);
  await page.waitForTimeout(1200);
  assert.deepEqual(await snapshot(), before);
  await shot('reabierto');
});

console.log(results.map((r) => r.join('  ')).join('\n'));
if (errors.length) console.log('ERRORES:', errors.slice(0, 8));
await browser.close();
process.exit(results.some((r) => r[0] === 'FAIL') || errors.length ? 1 : 0);
