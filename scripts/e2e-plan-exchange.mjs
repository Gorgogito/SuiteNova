// Nova Plan frente a Project, fase 7: configurar página con vista previa y leyenda, imprimir, copiar como imagen, Excel
// de ida y de vuelta, CSV y los informes propios, en un navegador real (Edge).
// Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-plan-exchange.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-exchange-'));

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1900, height: 900 }, acceptDownloads: true });
// the templates a new window of Plan offers would cover the table
await ctx.addInitScript(() => localStorage.setItem('nova.plan.welcome', 'off'));
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new globalThis.URL(URL).origin });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void d.accept());

let step = 0;
const shot = async (name) => {
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
};
const keep = (name, bytes) => {
  if (shotsDir) fs.writeFileSync(path.join(shotsDir, name), bytes);
};
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 7).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-').slice(0, 40)}`);
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(300);
  }
};

const settle = () => page.waitForTimeout(300);
const ev = (fn, arg) => page.evaluate(fn, arg);
const tab = async (n) => {
  // the tooltip of the button just used may cover the tabs
  await page.mouse.move(5, 700);
  await page.getByRole('tab', { name: n, exact: true }).first().click();
};
/** A command of the ribbon, in its tab; a group that does not fit is opened first. */
const run = async (tabName, group, command) => {
  await tab(tabName);
  const button = page.locator(`[data-nv-item="${command}"]`).first();
  const folded = !(await button.isVisible());
  if (folded) await page.locator(`.nv-group--collapsed[aria-label="${group}"] button`).click();
  await button.click();
  await settle();
  // the popover of a folded group stays open (and hides the rest from assistive technology)
  if (folded && !(await page.locator('.fui-DialogSurface').count())) await page.keyboard.press('Escape');
};
const dialog = () => page.getByRole('dialog').last();
const press = async (name) => {
  await dialog().getByRole('button', { name, exact: true }).click();
  await settle();
};
/** An entry of one of the menus of the Project tab. */
const menu = async (button, entry) => {
  await tab('Proyecto');
  await page.getByRole('button', { name: button, exact: true }).click();
  await page.getByRole('menuitem', { name: entry }).click();
  await settle();
};
const saved = async (act, name) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), act()]);
  const file = path.join(tmp, name ?? dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
};
const project = () => ev(() => window.__novaPlan.ctl.project);
const preview = () => page.frameLocator('iframe.pl-preview');
const previewSheets = () => preview().locator('.sheet').count();
const png = (bytes) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();
// 40 tasks in four phases over several months, with resources, a baseline, a milestone and a critical path
await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.project = { ...ctl.project, name: 'Casa nueva', currency: 'S/', start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 };
  let n = 0;
  for (const phase of ['Diseño', 'Cimientos', 'Estructura', 'Acabados']) {
    ctl.add({ name: phase, duration: 480, outline: 1 });
    const head = n++;
    for (let k = 1; k <= 9; k++) {
      ctl.add({ name: `${phase}: paso ${k}`, duration: (k === 9 ? 0 : 1 + (k % 4)) * 480, outline: 2 });
      if (k > 1) ctl.commitCell(n, 'predecessors', String(n));
      else if (head) ctl.commitCell(n, 'predecessors', String(head));
      if (k % 3 === 1) ctl.commitCell(n, 'resources', k === 1 ? 'Ana' : 'Beto[50%]');
      n++;
    }
  }
  ctl.commit({ ...ctl.project, resources: ctl.project.resources.map((r) => ({ ...r, rate: 20 })) });
  ctl.saveBaseline(0);
  ctl.commitCell(1, 'percent', '100');
  ctl.commitCell(2, 'percent', '50');
  ctl.selectCell(0, 'name');
});
await settle();

await check('configurar página: la vista previa muestra las hojas con encabezado, pie y leyenda', async () => {
  await run('Formato', 'Imprimir', 'plan.pageSetup');
  await preview().locator('.sheet').first().waitFor();
  const sheets = await previewSheets();
  assert.ok(sheets >= 2, `hojas: ${sheets}`);
  assert.match(await dialog().getByRole('status').innerText(), new RegExp(`^${sheets} hojas`));
  const first = preview().locator('.sheet').first();
  assert.equal(await first.locator('header .left').innerText(), 'Casa nueva');
  assert.equal(await first.locator('footer .right').innerText(), `Página 1 de ${sheets}`);
  const legend = await first.locator('.legend').innerText();
  // the project is of 2025: the line of today is not on the chart, so the key does not announce it
  assert.ok(!legend.includes('Hoy'), legend);
  for (const word of ['Tarea', 'Tarea crítica', 'Resumen', 'Hito', 'Avance', 'Línea base']) assert.ok(legend.includes(word), `${word} en ${legend}`);
  // the bars are drawn in the sheet, inside the paper
  const box = await first.locator('.chart').boundingBox();
  const paper = await first.boundingBox();
  assert.ok(box && box.width > 40 && box.x + box.width <= paper.x + paper.width + 1);
  await shot('configurar-pagina');
});

await check('configurar página: papel, orientación, escala a un número de hojas y campos del pie', async () => {
  await dialog().getByRole('combobox', { name: 'Papel' }).selectOption('a3');
  await dialog().getByRole('combobox', { name: 'Orientación' }).selectOption('portrait');
  await dialog().getByRole('radio', { name: 'Ajustar a un número de hojas' }).check();
  await settle();
  assert.equal(await previewSheets(), 1);
  await dialog().getByRole('tab', { name: 'Pie de página' }).click();
  await dialog().getByRole('textbox', { name: 'Pie de página: Izquierda' }).fill('Obra del');
  await dialog().getByRole('textbox', { name: 'Pie de página: Izquierda' }).focus();
  await dialog().getByRole('combobox', { name: 'Insertar un campo' }).selectOption('start');
  await settle();
  assert.match(await preview().locator('footer .left').innerText(), /^Obra del 0?3\/0?3\/2025$/);
  await dialog().getByRole('tab', { name: 'Márgenes' }).click();
  await dialog().getByRole('spinbutton', { name: 'Superior' }).fill('25');
  await shot('una-hoja');
  await dialog().getByRole('tab', { name: 'Contenido' }).click();
  await dialog().getByRole('checkbox', { name: 'Imprimir la leyenda' }).uncheck();
  await settle();
  assert.equal(await preview().locator('.legend').count(), 0);
  await dialog().getByRole('checkbox', { name: 'Imprimir la leyenda' }).check();
});

await check('configurar página: solo unas fechas, y avisa de una fecha mal escrita', async () => {
  await dialog().getByRole('textbox', { name: 'Desde' }).fill('mañana no');
  await dialog().getByRole('textbox', { name: 'Hasta' }).click();
  assert.match(await dialog().getByRole('alert').innerText(), /Escribe las fechas/);
  const width = () => preview().locator('.chart svg').first().getAttribute('width').then(Number);
  const whole = await width();
  await dialog().getByRole('textbox', { name: 'Desde' }).fill('10/03/2025');
  await dialog().getByRole('textbox', { name: 'Hasta' }).fill('21/03/2025');
  await dialog().getByRole('checkbox', { name: 'Imprimir la leyenda' }).focus();
  await settle();
  assert.ok((await width()) < whole, 'el diagrama impreso es más corto');
});

await check('imprimir desde el cuadro: guarda la configuración y el PDF sale en el papel elegido', async () => {
  await press('Imprimir / PDF');
  const setup = (await project()).page;
  assert.deepEqual([setup.paper, setup.landscape, setup.margins.top, setup.fit.wide, setup.footer.left], ['a3', false, 25, 1, 'Obra del &[Comienzo]']);
  const html = await page.waitForFunction(() => [...document.querySelectorAll('iframe[aria-hidden="true"]')].pop()?.srcdoc).then((h) => h.jsonValue());
  assert.ok(html.includes('@page{size:297mm 420mm;margin:25mm'));
  const sheet = await ctx.newPage();
  await sheet.setContent(html);
  const pdf = await sheet.pdf({ preferCSSPageSize: true, printBackground: true });
  keep('impresion.pdf', pdf);
  const text = pdf.toString('latin1');
  assert.equal(text.match(/\/Type\s*\/Page[^s]/g).length, 1, 'una sola página');
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(text);
  assert.ok(Math.abs(Number(box[1]) - 842) < 3 && Math.abs(Number(box[2]) - 1191) < 3, `A3 vertical: ${box[1]} × ${box[2]}`);
  await sheet.setViewportSize({ width: 1123, height: 1500 });
  if (shotsDir) await sheet.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-hoja-impresa.png` });
  await sheet.close();
});

await check('Ctrl+P usa la configuración guardada, y se conserva al guardar el proyecto', async () => {
  await ev(() => window.__novaPlan.ctl.selectCell(0, 'name'));
  await page.keyboard.press('Control+p');
  await settle();
  const html = await ev(() => [...document.querySelectorAll('iframe[aria-hidden="true"]')].pop().srcdoc);
  assert.ok(html.includes('size:297mm 420mm') && html.includes('Obra del'));
  const file = await saved(() => page.keyboard.press('Control+s'), 'casa.novaplan');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).page.paper, 'a3');
});

await check('copiar como imagen: la tabla y el diagrama completos, en un PNG', async () => {
  await run('Formato', 'Imprimir', 'plan.copyPicture');
  const img = dialog().getByRole('img', { name: 'Vista previa' });
  await img.waitFor();
  assert.ok(await img.evaluate((el) => el.complete && el.naturalWidth > 800), 'la imagen se dibuja');
  const size = /Imagen de (\d+) × (\d+)/.exec(await dialog().getByRole('status').innerText());
  await shot('copiar-imagen');
  const file = await saved(() => press('Guardar como PNG…'));
  const bytes = fs.readFileSync(file);
  keep('imagen-completa.png', bytes);
  assert.deepEqual(png(bytes), { width: Number(size[1]), height: Number(size[2]) });
  // 40 rows and the head, at twice the size
  assert.equal(png(bytes).height, (44 + 40 * 28) * 2);
});

await check('copiar como imagen: las filas seleccionadas, unas fechas y la leyenda, al portapapeles', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.selectRow(1);
    ctl.selectRow(2, 'toggle');
    ctl.selectRow(12, 'toggle');
  });
  await run('Formato', 'Imprimir', 'plan.copyPicture');
  await dialog().getByRole('radio', { name: 'Solo las seleccionadas' }).check();
  await dialog().getByRole('radio', { name: 'Entre dos fechas' }).check();
  await dialog().getByRole('textbox', { name: 'Desde' }).fill('03/03/2025');
  await dialog().getByRole('textbox', { name: 'Hasta' }).fill('04/04/2025');
  await dialog().getByRole('checkbox', { name: 'Incluir la leyenda' }).check();
  await settle();
  const size = /Imagen de (\d+) × (\d+)/.exec(await dialog().getByRole('status').innerText());
  assert.ok(Number(size[2]) < (44 + 6 * 28) * 2, size[0]);
  await press('Copiar al portapapeles');
  await page.getByText('La imagen se copió al portapapeles.').waitFor();
  const copied = await ev(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item.getType('image/png');
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const bytes = Buffer.from(copied);
  keep('imagen-seleccion.png', bytes);
  assert.equal(png(bytes).width, Number(size[1]));
});

let xlsx;
await check('exportar a Excel y volver a importar sin cambios: no se cambia nada', async () => {
  const before = JSON.stringify(await project());
  xlsx = await saved(() => menu('Exportar', 'Exportar a Excel (.xlsx)…'));
  assert.equal(fs.readFileSync(xlsx).subarray(0, 2).toString(), 'PK');
  keep('casa.xlsx', fs.readFileSync(xlsx));
  await tab('Proyecto');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importar de Excel o CSV…' }).first().click()]);
  await chooser.setFiles(xlsx);
  await dialog().getByText(/Tareas: 0 nuevas/).waitFor();
  assert.equal(await dialog().getByRole('radio', { name: /Actualizar este proyecto/ }).isChecked(), true);
  assert.match(await dialog().getByRole('status').innerText(), /Tareas: 0 nuevas, 0 cambiadas\. Recursos: 0 nuevos, 0 cambiados\./);
  assert.equal(await dialog().getByRole('combobox', { name: 'Campo para Nombre de la tarea' }).inputValue(), 'name');
  assert.equal(await dialog().getByRole('button', { name: 'Importar', exact: true }).isDisabled(), true);
  await shot('importar-sin-cambios');
  await press('Cancelar');
  assert.equal(JSON.stringify(await project()), before);
});

await check('importar un CSV: elegir columnas, ver el resumen y deshacer de una vez', async () => {
  const csv = path.join(tmp, 'pendientes.csv');
  fs.writeFileSync(csv, '﻿Actividad;Días;Responsable;Presupuesto\nPintar fachada;3;Carla;1.250,50\nLimpiar;1;Ana;\nRevisar;mucho;;\n');
  await tab('Proyecto');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importar de Excel o CSV…' }).first().click()]);
  await chooser.setFiles(csv);
  await dialog().getByRole('combobox', { name: 'Campo para Actividad' }).waitFor();
  await dialog().getByRole('radio', { name: /Añadir las tareas al final/ }).check();
  await dialog().getByRole('combobox', { name: 'Campo para Presupuesto' }).selectOption('fixedCost');
  await settle();
  const summary = await dialog().getByRole('status').innerText();
  assert.match(summary, /Tareas: 3 nuevas/);
  assert.match(summary, /Fila 4, Duración/);
  await shot('importar-csv');
  await press('Importar');
  let p = await project();
  assert.deepEqual(p.tasks.slice(-3).map((t) => t.name), ['Pintar fachada', 'Limpiar', 'Revisar']);
  assert.equal(p.tasks.at(-3).fixedCost, 1250.5);
  assert.ok(p.resources.some((r) => r.name === 'Carla'));
  await ev(() => window.__novaPlan.ctl.undo());
  p = await project();
  assert.deepEqual([p.tasks.length, p.resources.length], [40, 2]);
});

await check('el libro exportado como proyecto nuevo se programa igual', async () => {
  const signature = () => ev(() => JSON.stringify(window.__novaPlan.ctl.sched.tasks.map((t) => [t.start, t.finish, Math.round(t.work), Math.round(t.cost), Math.round(t.percent)])));
  const before = await signature();
  await ev(() => window.__novaPlan.ctl.reset());
  await tab('Proyecto');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importar de Excel o CSV…' }).first().click()]);
  await chooser.setFiles(xlsx);
  await dialog().getByText(/Tareas: 40 nuevas/).waitFor();
  await press('Importar');
  assert.equal((await project()).tasks.length, 40);
  assert.equal(await signature(), before);
  await shot('proyecto-desde-excel');
});

await check('crear un informe propio con cifras, texto, tabla y gráfico', async () => {
  await ev(() => window.__novaPlan.ctl.setView('reports'));
  await settle();
  await page.getByRole('button', { name: 'Nuevo informe…', exact: true }).click();
  await dialog().getByRole('textbox', { name: 'Nombre del informe' }).fill('Para la reunión');
  const adds = dialog().getByRole('group', { name: 'Añadir un elemento' });
  await adds.getByRole('button', { name: 'Texto' }).click();
  await dialog().getByRole('textbox', { name: 'Texto' }).fill('Lo que cuesta cada recurso.\nRevisado el lunes.');
  await adds.getByRole('button', { name: 'Gráfico' }).click();
  const chart = dialog().locator('.pl-block').nth(3);
  await chart.getByRole('combobox', { name: 'De', exact: true }).selectOption('resource');
  await chart.getByRole('textbox', { name: 'Título' }).fill('Costo por recurso');
  // the table shows the five most expensive tasks
  const table = dialog().locator('.pl-block').nth(1);
  await table.getByRole('combobox', { name: 'Añadir campo' }).selectOption('cost');
  await table.getByRole('combobox', { name: 'Ordenar por' }).selectOption('cost');
  await table.getByRole('checkbox', { name: 'De mayor a menor' }).check();
  await table.getByRole('spinbutton', { name: 'Máximo de filas' }).fill('5');
  await shot('editor-de-informe');
  await press('Aceptar');
  assert.equal((await project()).reports[0].blocks.length, 4);
  assert.equal(await page.getByRole('tab', { name: 'Para la reunión' }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.pl-kpi').count(), 4);
  assert.equal(await page.locator('.pl-reporttable tbody tr').count(), 5);
  assert.match(await page.locator('.pl-reportp').innerText(), /Revisado el lunes/);
  assert.equal(await page.locator('.pl-chartcard canvas, .pl-chartcard svg').count() >= 1, true);
  await shot('informe-propio');
});

await check('el informe propio se exporta a Excel y a HTML en su orden, y se imprime en el papel configurado', async () => {
  const book = await saved(() => menu('Exportar', 'Exportar el informe a Excel…'));
  assert.equal(fs.readFileSync(book).subarray(0, 2).toString(), 'PK');
  const html = fs.readFileSync(await saved(() => menu('Exportar', 'Exportar el informe a HTML…')), 'utf8');
  const order = ['class="kpis"', '<table>', 'class="text"', '<figure>'].map((s) => html.indexOf(s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), String(order));
  assert.ok(order[0] > 0);
  await run('Formato', 'Imprimir', 'plan.pageSetup');
  assert.equal(await dialog().getByRole('tab', { name: 'Pie de página' }).count(), 0);
  await dialog().getByRole('combobox', { name: 'Papel' }).selectOption('letter');
  await preview().locator('h1').waitFor();
  // the report is shown as a sheet of paper
  assert.equal(await preview().locator('body').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
  await shot('pagina-del-informe');
  await press('Imprimir / PDF');
  const printed = await ev(() => [...document.querySelectorAll('iframe[aria-hidden="true"]')].pop().srcdoc);
  // this project came from the spreadsheet: its page starts lying down
  assert.ok(printed.includes('size:279.4mm 215.9mm'), 'papel carta');
});

await check('editar y eliminar el informe propio', async () => {
  await ev(() => window.__novaPlan.ctl.setView('reports'));
  await page.getByRole('button', { name: 'Editar informe…', exact: true }).click();
  await dialog().getByRole('button', { name: 'Quitar el elemento 3' }).click();
  await dialog().getByRole('button', { name: 'Subir el elemento 3' }).click();
  await press('Aceptar');
  assert.deepEqual((await project()).reports[0].blocks.map((b) => b.kind), ['kpis', 'chart', 'table']);
  await page.getByRole('button', { name: 'Editar informe…', exact: true }).click();
  await press('Eliminar el informe');
  assert.equal((await project()).reports, undefined);
  assert.equal(await page.getByRole('tab', { name: 'Resumen del proyecto' }).getAttribute('aria-selected'), 'true');
});

await check('el XML para Project lleva el código de la moneda', async () => {
  await ev(() => window.__novaPlan.ctl.commit({ ...window.__novaPlan.ctl.project, currency: 'S/' }));
  const file = await saved(() => menu('Exportar', 'Exportar a Microsoft Project (XML)…'));
  const xml = fs.readFileSync(file, 'utf8');
  assert.ok(xml.includes('<CurrencyCode>PEN</CurrencyCode>'));
  keep('casa.xml', fs.readFileSync(file));
});

await check('en inglés los cuadros nuevos no dejan texto en español', async () => {
  await ev(() => window.__novaSettings.set('locale', 'en'));
  await ev(() => window.__novaPlan.ctl.setView('gantt'));
  await settle();
  const spanish = /Página|Márgenes|Encabezado|Imprimir|Aceptar|Cancelar|Leyenda|Todas|Fechas|Guardar|Copiar|Hoja|Qué hacer|Columna|Informe|Añadir/;
  await run('Format', 'Print', 'plan.pageSetup');
  await preview().locator('.sheet').first().waitFor();
  await press('Reset');
  await dialog().getByRole('tab', { name: 'Header', exact: true }).click();
  assert.equal(await dialog().getByRole('textbox', { name: 'Header: Left' }).inputValue(), '&[Project]');
  for (const name of ['Page', 'Margins', 'Header', 'Page footer', 'Content']) {
    await dialog().getByRole('tab', { name, exact: true }).click();
    assert.doesNotMatch(await dialog().innerText(), spanish, name);
  }
  assert.doesNotMatch(await preview().locator('.legend').first().innerText(), /Tarea|Resumen|Hito|Avance|Línea/);
  await shot('ingles-pagina');
  await press('Cancel');
  await run('Format', 'Print', 'plan.copyPicture');
  assert.doesNotMatch(await dialog().innerText(), spanish);
  await press('Cancel');
  await tab('Project');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import from Excel or CSV…' }).first().click()]);
  await chooser.setFiles(xlsx);
  // the workbook left from a copy of this project: its rows are found again
  await dialog().getByText(/Tasks: 0 new, 0 changed/).waitFor();
  await page.waitForTimeout(500);
  assert.doesNotMatch(await dialog().locator('legend, label, th, button, p').allInnerTexts().then((x) => x.join('\n')), spanish);
  await shot('ingles-importar');
  await press('Cancel');
  await ev(() => window.__novaPlan.ctl.setView('reports'));
  await page.getByRole('button', { name: 'New report…', exact: true }).click();
  await dialog().getByRole('group', { name: 'Add an element' }).getByRole('button', { name: 'Chart' }).click();
  assert.doesNotMatch(await dialog().innerText(), spanish);
  await shot('ingles-informe');
  await press('Cancel');
  await ev(() => window.__novaSettings.set('locale', 'es'));
});

await check('la cinta muestra las órdenes nuevas', async () => {
  await ev(() => window.__novaPlan.ctl.setView('gantt'));
  await tab('Formato');
  await settle();
  await shot('cinta-formato');
  await tab('Proyecto');
  await settle();
  await shot('cinta-proyecto');
});
if (errors.length) results.push(['FAIL', 'sin errores en la consola', errors.slice(0, 5).join(' | ')]);
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones correctas`);
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
