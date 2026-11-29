// Nova Diagram, data, data graphics, reports and the check (phase 8), in a real browser (Edge). Needs `pnpm dev` on :1420.
// Usage: node scripts/e2e-diagram-data.mjs [--shots dir]
// The files of data (CSV and a small Excel workbook) are written here by hand.
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import JSZip from '../apps/suite/node_modules/jszip/lib/index.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=diagram';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-datos-'));
const write = (name, content) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, content);
  return file;
};

// as Excel saves a CSV in Spanish: semicolons and the encoding of Windows
const latin = (text) => Buffer.from(text, 'latin1');
const team = (rows) => latin(['Nombre;Cargo;Depende de;Ventas', ...rows].join('\r\n') + '\r\n');
const FIRST = ['Ana;Dirección;;90', 'Luis;Jefe de ventas;Ana;60', 'Marta;Compras;Ana;45', 'Pedro;Vendedor;Luis;20'];
const SECOND = ['Ana;Dirección;;90', 'Luis;Director comercial;Ana;75', 'Marta;Compras;Ana;45', 'Iván;Vendedor;Luis;33'];

async function workbook() {
  const zip = new JSZip();
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheet = (rows) =>
    `<worksheet xmlns="${NS}"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, k) => `<c r="${'ABCDEF'[k]}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const sheets = [
    ['Notas', [['Nota'], ['nada']]],
    ['Pasos', [['ID', 'Descripción', 'Siguiente', 'Rótulo', 'Función'], ['1', 'Pedir', '2', '', 'Cliente'], ['2', '¿Hay?', '3,4', 'Sí,No', 'Ventas'], ['3', 'Enviar', '', '', 'Almacén'], ['4', 'Avisar', '', '', 'Ventas']]],
  ];
  const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  zip.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']]));
  zip.file('xl/workbook.xml', `<workbook xmlns="${NS}" xmlns:r="${R}"><sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', rels(sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`])));
  sheets.forEach(([, rows], i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheet(rows)));
  return write('Pedido.xlsx', await zip.generateAsync({ type: 'nodebuffer' }));
}

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true });
const errors = [];
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => d.accept());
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
    await page.keyboard.press('Escape');
  }
};
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = (ms = 250) => page.waitForTimeout(ms);
const current = () =>
  ev(() => {
    const { ctl } = window.__novaDiagram;
    const p = ctl.basePage;
    return { name: ctl.diagram.name, pages: ctl.diagram.pages.map((x) => x.name), shapes: p.shapes, connectors: p.connectors, link: p.dataLink ?? null, graphics: p.graphics ?? [], ignored: p.ignored ?? [], selected: ctl.selShapes, lines: ctl.selConnectors };
  });
const tab = (n) => page.getByRole('tab', { name: n, exact: true }).click();
const ribbon = (id) => page.locator(`.nv-ribbon [data-nv-item="${id}"], .nv-group-popover [data-nv-item="${id}"]`).first();
const dialog = (name) => page.getByRole('dialog', { name });
const choose = async (box, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), box.getByRole('button', { name: 'Elegir archivo…' }).click()]);
  await chooser.setFiles(file);
};

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.dg-app', { timeout: 90000 });
await page.waitForFunction(() => window.__novaDiagram);
await settle(500);
await page.locator('[data-testid="welcome"]').getByRole('button', { name: 'Cerrar' }).click();

await check('an organization chart is made from a CSV of Excel', async () => {
  await tab('Datos');
  await ribbon('diagram.data.new').click();
  const box = dialog('Diagrama desde datos');
  await box.waitFor();
  assert.equal(await box.getByRole('button', { name: 'Crear' }).isDisabled(), true);
  await choose(box, write('Equipo.csv', team(FIRST)));
  await box.locator('[data-testid="data-preview"]').waitFor();
  assert.equal(await box.getByLabel('Qué dibujar').inputValue(), 'org');
  assert.equal(await box.getByLabel('Depende de').inputValue(), 'Depende de');
  assert.equal(await box.getByLabel('Segunda línea').inputValue(), 'Cargo');
  assert.match(await box.locator('[data-testid="data-preview"]').textContent(), /Dirección/);
  await shot('asistente');
  await box.getByRole('button', { name: 'Crear' }).click();
  await box.waitFor({ state: 'detached' });
  const p = await current();
  assert.deepEqual([p.pages, p.name, p.shapes.length, p.connectors.length], [['Equipo'], 'Equipo', 4, 3]);
  assert.equal(p.shapes.find((s) => s.row === 'Ana').text, 'Ana\nDirección');
  assert.equal(await page.locator('.dg-shapes [data-shape-id]').count(), 4);
  await shot('organigrama-desde-datos');
});

await check('the page is brought up to date from the changed file, saying what will change', async () => {
  const before = (await current()).shapes.find((s) => s.row === 'Marta');
  await ribbon('diagram.data.update').click();
  const box = dialog('Actualizar desde el archivo');
  // a file that lost a column is refused, and says why
  await choose(box, write('Equipo.csv', latin('Nombre;Cargo\r\nAna;Dirección\r\n')));
  await box.locator('[data-testid="data-notes"]').waitFor();
  assert.match(await box.locator('[data-testid="data-notes"]').textContent(), /ya no tiene la columna «Depende de»/);
  assert.equal(await box.getByRole('button', { name: 'Actualizar', exact: true }).isDisabled(), true);
  assert.equal(await box.locator('[data-testid="data-summary"]').count(), 0);
  await choose(box, write('Equipo.csv', team(SECOND)));
  await box.locator('[data-testid="data-summary"]').waitFor();
  assert.match(await box.locator('[data-testid="data-summary"]').textContent(), /cambian: 1 · nuevas: 1 · que se quitan: 1/);
  await shot('actualizar');
  await box.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await box.waitFor({ state: 'detached' });
  const p = await current();
  assert.deepEqual(p.shapes.map((s) => s.row).sort(), ['Ana', 'Iván', 'Luis', 'Marta']);
  assert.equal(p.shapes.find((s) => s.row === 'Luis').text, 'Luis\nDirector comercial');
  assert.deepEqual([p.shapes.find((s) => s.row === 'Marta').x, p.shapes.find((s) => s.row === 'Marta').y], [before.x, before.y]);
  await page.keyboard.press('Control+z');
  assert.ok((await current()).shapes.some((s) => s.row === 'Pedro'));
  await page.keyboard.press('Control+y');
});

await check('data graphics show the figures beside the shapes and paint them, with a legend', async () => {
  await ribbon('diagram.data.graphics').click();
  const box = dialog('Gráficos de datos');
  await box.waitFor();
  await box.getByLabel('Dato del gráfico 1').selectOption('Ventas');
  await box.getByLabel('Clase del gráfico 1').selectOption('bar');
  await box.getByRole('button', { name: 'Agregar gráfico' }).click();
  await box.getByLabel('Dato del gráfico 2').selectOption('Ventas');
  await box.getByLabel('Clase del gráfico 2').selectOption('icons');
  await box.getByRole('button', { name: 'Agregar gráfico' }).click();
  await box.getByLabel('Dato del gráfico 3').selectOption('Ventas');
  await box.getByLabel('Clase del gráfico 3').selectOption('color');
  await box.getByLabel('Volver a colocar las formas para que los gráficos no las tapen').check();
  await shot('graficos-dialogo');
  await box.getByRole('button', { name: 'Aceptar e insertar leyenda' }).click();
  await box.waitFor({ state: 'detached' });
  const p = await current();
  assert.deepEqual(p.graphics.map((g) => g.kind), ['bar', 'icons', 'color']);
  assert.ok(p.shapes.some((s) => s.text === 'Ventas' && s.group), 'legend');
  // arranged again, no mark lies over another shape
  const covered = await ev(() => {
    const box = (e) => e.getBoundingClientRect();
    const shapes = [...document.querySelectorAll('.dg-shapes [data-shape-id]')].filter((e) => window.__novaDiagram.ctl.basePage.shapes.find((s) => s.id === e.dataset.shapeId)?.row);
    return [...document.querySelectorAll('.dg-marks [data-shape-id]')].filter((m) => shapes.some((s) => s.dataset.shapeId !== m.dataset.shapeId.split('~')[0] && box(s).left < box(m).right - 1 && box(m).left < box(s).right - 1 && box(s).top < box(m).bottom - 1 && box(m).top < box(s).bottom - 1)).length;
  });
  assert.equal(covered, 0);
  const marks = page.locator('.dg-marks [data-shape-id]');
  assert.ok((await marks.count()) >= 16, `marks ${await marks.count()}`);
  // drawn in a colour of its own, without changing the shape
  const ana = p.shapes.find((s) => s.row === 'Ana');
  const drawn = await page.locator(`.dg-shapes [data-shape-id="${ana.id}"] path`).first().getAttribute('fill');
  assert.notEqual(drawn, ana.style.fill);
  // the marks cannot be grabbed: a click on one selects nothing
  const at = await marks.first().boundingBox();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await settle();
  assert.deepEqual((await current()).selected, []);
  await shot('graficos');
});

await check('a report lists and counts the shapes, saves for Excel and CSV and goes on the page', async () => {
  await ribbon('diagram.data.report').click();
  const box = dialog('Informe de formas');
  const preview = box.locator('[data-testid="report-preview"]');
  await preview.waitFor();
  assert.match(await preview.textContent(), /Nombre.*Ventas.*Iván.*Total: 4/s);
  await box.getByLabel('Informe', { exact: true }).selectOption('custom');
  await box.getByLabel('Agrupar por').selectOption('@shape');
  await box.getByRole('group', { name: 'Sumar' }).getByLabel('Ventas').check();
  assert.match(await preview.textContent(), /Total: 4/);
  assert.match(await preview.textContent(), /Σ 243/);
  await shot('informe');
  const [csv] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Guardar CSV…' }).click()]);
  assert.match(csv.suggestedFilename(), /\.csv$/);
  assert.match(fs.readFileSync(await csv.path(), 'utf8'), /Subtotal/);
  const [xlsx] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Guardar para Excel…' }).click()]);
  const zip = await JSZip.loadAsync(fs.readFileSync(await xlsx.path()));
  assert.ok(zip.file('xl/workbook.xml'));
  const count = (await current()).shapes.length;
  await box.getByRole('button', { name: 'Insertar en la página' }).click();
  await box.waitFor({ state: 'detached' });
  const p = await current();
  assert.ok(p.shapes.length > count + 5);
  assert.equal(p.selected.length, p.shapes.length - count);
  await shot('informe-en-la-pagina');
});

await check('a flowchart with lanes comes from the second sheet of a workbook, on a page of its own', async () => {
  await ribbon('diagram.data.new').click();
  const box = dialog('Diagrama desde datos');
  await choose(box, await workbook());
  await box.getByLabel('Hoja').selectOption({ label: 'Pasos' });
  assert.equal(await box.getByLabel('Qué dibujar').inputValue(), 'flow');
  assert.equal(await box.getByLabel('Función (un carril cada una)').inputValue(), 'Función');
  await box.getByRole('button', { name: 'Crear' }).click();
  await box.waitFor({ state: 'detached' });
  const p = await current();
  assert.deepEqual(p.pages, ['Equipo', 'Pedido']);
  const pool = p.shapes.find((s) => s.container?.kind === 'pool');
  assert.deepEqual(pool.container.lanes.map((l) => l.title), ['Cliente', 'Ventas', 'Almacén']);
  assert.deepEqual(p.connectors.map((c) => c.text).sort(), ['', 'No', 'Sí']);
  await shot('flujo-con-carriles');
});

await check('the check says what is wrong, shows it, leaves it aside and brings it back', async () => {
  await tab('Revisar');
  await ribbon('diagram.check').click();
  const pane = page.locator('[data-testid="check-pane"]');
  await pane.waitFor();
  // the start of the flowchart has nothing coming in and is not a start shape; two steps lead nowhere
  assert.match(await pane.locator('[data-testid="check-summary"]').textContent(), /0 error\(es\) y 3 aviso\(s\)/);
  // a loose connector appears at once
  await ev(() => {
    const { ctl } = window.__novaDiagram;
    ctl.edit((p) => ({ ...p, connectors: [...p.connectors, { ...p.connectors[0], id: 'suelto', linked: undefined, to: { x: 40, y: 40 } }] }));
  });
  await pane.locator('[data-rule="loose"]').waitFor();
  await pane.locator('[data-rule="loose"] .dg-issue__what').click();
  assert.deepEqual((await current()).lines, ['suelto']);
  await shot('comprobacion');
  await pane.locator('[data-rule="flow-in"]').getByRole('button', { name: 'Omitir', exact: true }).click();
  await pane.locator('[data-rule="flow-out"]').first().getByRole('button', { name: 'Omitir la regla' }).click();
  assert.equal(await pane.locator('.dg-issues:not(.dg-issues--aside) li').count(), 1);
  await pane.getByRole('button', { name: 'Omitidos (3)' }).click();
  await shot('omitidos');
  await pane.locator('.dg-issues--aside [data-rule="flow-in"]').getByRole('button', { name: 'Volver a avisar' }).click();
  assert.equal(await pane.locator('.dg-issues:not(.dg-issues--aside) li').count(), 2);
  assert.deepEqual((await current()).ignored, ['flow-out:*']);
  await pane.getByRole('button', { name: 'Cerrar el panel' }).click();
});

await check('data is put on shapes that are already there', async () => {
  await ev(() => {
    const { ctl } = window.__novaDiagram;
    ctl.newPage();
  });
  for (const [i, text] of ['Web', 'Correo'].entries()) await ev(([n, label]) => {
    const { ctl } = window.__novaDiagram;
    ctl.addStencil('netServer', { x: 200 + n * 220, y: 200 });
    ctl.edit((p) => ({ ...p, shapes: p.shapes.map((s, k) => (k === p.shapes.length - 1 ? { ...s, text: label } : s)) }));
  }, [i, text]);
  await tab('Datos');
  await ribbon('diagram.data.attach').click();
  const box = dialog('Vincular datos a las formas');
  await choose(box, write('Servidores.csv', 'Servidor,Estado\nweb,Sí\ncorreo,No\nbackup,Sí\n'));
  await box.getByRole('button', { name: 'Vincular' }).click();
  await box.locator('[data-testid="data-notes"]').waitFor();
  assert.match(await box.locator('[data-testid="data-notes"]').textContent(), /1 fila\(s\) no corresponden/);
  await box.getByRole('button', { name: 'Cerrar' }).click();
  const p = await current();
  assert.deepEqual(p.shapes.map((s) => s.data.find((d) => d.name === 'Estado').value), ['Sí', 'No']);
  assert.equal(p.link.kind, 'attach');
});

await check('a file that cannot be read says why', async () => {
  await ribbon('diagram.data.new').click();
  const box = dialog('Diagrama desde datos');
  await choose(box, write('malo.xlsx', 'esto no es un libro'));
  await box.getByRole('alert').waitFor();
  assert.match(await box.getByRole('alert').textContent(), /no es un libro de Excel/);
  await box.getByRole('button', { name: 'Cancelar' }).click();
});

await check('the new tab fits in a narrow window', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await settle(600);
  for (const [name, ids] of [['Datos', ['diagram.data.new', 'diagram.data.graphics', 'diagram.data.report']], ['Revisar', ['diagram.check']]]) {
    await tab(name);
    await settle(400);
    for (const id of ids) assert.ok(await page.locator(`.nv-ribbon [data-nv-item="${id}"]`).first().isVisible(), `${name}: ${id}`);
    await shot(`cinta-${name}-1280`);
  }
});

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
for (const r of results) console.log(r.join('  '));
if (errors.length) console.log('errors:', errors);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`${results.length - failed}/${results.length} checks`);
process.exit(failed + errors.length ? 1 : 0);
