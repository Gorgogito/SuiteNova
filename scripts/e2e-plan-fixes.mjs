// Nova Plan frente a Project, fase 1: fallos y cimientos, en un navegador real (Edge). Necesita `pnpm dev` en :1420.
// Uso: node scripts/e2e-plan-fixes.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-fixes-'));

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1900, height: 900 }, acceptDownloads: true });
// the templates a new window of Plan offers would cover the table
await ctx.addInitScript(() => localStorage.setItem('nova.plan.welcome', 'off'));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));

let step = 0;
const shot = async (name, target = page) => {
  if (shotsDir) await target.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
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
    await page.waitForTimeout(200);
  }
};

const settle = () => page.waitForTimeout(150);
const ev = (fn, arg) => page.evaluate(fn, arg);
const text = (i, col) => ev(([i, col]) => window.__novaPlan.text(i, col), [i, col]);
const COL = { name: 'Nombre de la tarea', duration: 'Duración', start: 'Comienzo', finish: 'Fin', percent: '% compl.', predecessors: 'Predecesoras', resources: 'Recursos' };
const cell = (row, col) => page.getByRole('gridcell', { name: `${COL[col]}, fila ${row + 1}`, exact: true });
const input = (row, col) => page.getByRole('textbox', { name: `${COL[col]}, fila ${row + 1}`, exact: true });
const editCell = async (row, col, value) => {
  await cell(row, col).dblclick();
  await input(row, col).fill(value);
  await input(row, col).press('Enter');
  await settle();
};
/** Open the editor of a cell and write in it, without finishing. */
const typeIn = async (row, col, value) => {
  await cell(row, col).dblclick();
  await input(row, col).fill(value);
};
const status = () => page.locator('.pl-msg').innerText().catch(() => '');
const saidSaved = () => page.getByText('Guardado', { exact: true }).count();
const task = (i) => ev((i) => window.__novaPlan.ctl.project.tasks[i], i);
const save = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const file = path.join(tmp, `guardado-${++step}.novaplan`);
  await dl.saveAs(file);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
/** Does leaving the page ask first? */
const asksBeforeLeaving = () =>
  ev(() => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();

await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.commit({ ...ctl.project, name: 'Obra', start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 });
  for (const name of ['Planos', 'Permisos', 'Obra gruesa']) ctl.add({ name, duration: 960 });
});
await settle();

await check('vínculos en español: FC es fin-comienzo y CF comienzo-fin; las letras inglesas también valen', async () => {
  await editCell(1, 'predecessors', '1FC+2d');
  assert.deepEqual((await task(1)).links.map((l) => [l.type, l.lag]), [['FS', 960]]);
  assert.equal(await text(1, 'predecessors'), '1FC+2d');
  assert.equal(await text(1, 'start'), '07/03/2025 08:00', 'two days after Planos ends');
  await editCell(2, 'predecessors', '1CF');
  assert.equal((await task(2)).links[0].type, 'SF');
  await editCell(2, 'predecessors', '2SS');
  assert.equal(await text(2, 'predecessors'), '2CC');
  await shot('vinculos');
});

await check('el retraso en porcentaje se conserva, en la tabla y en el formulario', async () => {
  await editCell(2, 'predecessors', '2FC+50%');
  assert.deepEqual((await task(2)).links.map((l) => [l.type, l.lag, l.percent]), [['FS', 50, true]]);
  assert.equal(await text(2, 'predecessors'), '2FC+50%');
  await cell(2, 'name').click();
  await page.keyboard.press('Shift+F2');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Predecesoras' }).click();
  assert.equal(await dialog.getByRole('textbox').inputValue(), '2FC+50%');
  await dialog.getByRole('textbox').fill('2CC+25%');
  await dialog.getByRole('button', { name: 'Aceptar' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual((await task(2)).links.map((l) => [l.type, l.lag, l.percent]), [['SS', 25, true]]);
});

await check('Ctrl+Z mientras se escribe deshace lo escrito, no el proyecto', async () => {
  const before = await ev(() => JSON.stringify(window.__novaPlan.ctl.project));
  await cell(0, 'name').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Otra cosa');
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal(await ev(() => JSON.stringify(window.__novaPlan.ctl.project)), before);
  assert.equal(await input(0, 'name').count(), 1, 'the editor stays open');
  assert.notEqual(await input(0, 'name').inputValue(), 'Otra cosa');
  // Ctrl+Supr tampoco borra la tarea
  await page.keyboard.press('Control+Delete');
  assert.equal(await ev(() => window.__novaPlan.ctl.project.tasks.length), 3);
  await page.keyboard.press('Escape');
  // fuera de un editor, Ctrl+Z sigue deshaciendo el proyecto
  await page.keyboard.press('Control+z');
  await settle();
  assert.notEqual(await ev(() => JSON.stringify(window.__novaPlan.ctl.project)), before);
  await page.keyboard.press('Control+y');
  await settle();
  assert.equal(await ev(() => JSON.stringify(window.__novaPlan.ctl.project)), before);
});

await check('Ctrl+S mientras se escribe guarda lo escrito; si no se acepta, no guarda', async () => {
  await typeIn(0, 'name', 'Planos definitivos');
  const file = await save();
  assert.equal(file.tasks[0].name, 'Planos definitivos');
  assert.equal(await page.locator('.pl-edit').count(), 0);
  assert.equal(await saidSaved(), 1);
  await typeIn(0, 'duration', 'mucho');
  let downloads = 0;
  const count = () => downloads++;
  page.on('download', count);
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(500);
  page.off('download', count);
  assert.equal(downloads, 0);
  assert.match(await status(), /duración/);
});

await check('la barra deja de decir «Guardado» al cambiar el proyecto', async () => {
  await save();
  assert.equal(await saidSaved(), 1);
  await editCell(0, 'name', 'Planos otra vez');
  assert.equal(await saidSaved(), 0);
  await save();
  assert.equal(await saidSaved(), 1);
  // salir de una casilla de la hoja de recursos sin cambiarla no marca cambios
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.commit({ ...ctl.project, resources: [{ id: 'r1', name: 'Ana', type: 'work', maxUnits: 1, rate: 10, costPerUse: 0, calendar: null, group: '', email: '', custom: {} }] });
    ctl.setView('resourceSheet');
  });
  await save();
  await page.getByLabel('Tasa estándar (por hora), Ana').focus();
  await page.keyboard.press('Tab');
  await settle();
  assert.equal(await ev(() => window.__novaPlan.ctl.dirty), false);
  await page.getByLabel('Costo por uso, Ana').fill('7');
  const file = await save();
  assert.equal(file.resources[0].costPerUse, 7, 'a box of the resource sheet is saved too');
  await ev(() => window.__novaPlan.ctl.setView('gantt'));
  await settle();
});

await check('cerrar mientras se escribe en un proyecto guardado pregunta', async () => {
  await save();
  assert.equal(await asksBeforeLeaving(), false);
  await cell(0, 'name').dblclick();
  assert.equal(await asksBeforeLeaving(), false, 'opening the editor changes nothing');
  await input(0, 'name').fill('Sin terminar');
  assert.equal(await asksBeforeLeaving(), true);
  await input(0, 'name').press('Escape');
  assert.equal(await asksBeforeLeaving(), false);
});

await check('Tab y Mayús+Tab terminan la celda y pasan a la siguiente, sin salir de la tabla', async () => {
  await typeIn(0, 'name', 'Planos');
  await page.keyboard.press('Tab');
  await settle();
  assert.equal((await task(0)).name, 'Planos');
  assert.ok(await ev(() => document.activeElement.classList.contains('pl-table')), 'the keyboard stays in the table');
  assert.equal(await page.locator('.pl-td.is-cursor').getAttribute('aria-label'), 'Duración, fila 1');
  await page.keyboard.press('3');
  await page.keyboard.press('Shift+Tab');
  await settle();
  assert.equal(await text(0, 'duration'), '3d');
  assert.equal(await page.locator('.pl-td.is-cursor').getAttribute('aria-label'), 'Nombre de la tarea, fila 1');
  // del último campo de una fila al primero de la siguiente
  await cell(0, 'resources').dblclick();
  await page.keyboard.press('Tab');
  await settle();
  assert.equal(await page.locator('.pl-td.is-cursor').getAttribute('aria-label'), 'Nombre de la tarea, fila 2');
  // dejar una fecha como estaba no le pone una restricción
  await cell(0, 'start').dblclick();
  await page.keyboard.press('Tab');
  await settle();
  assert.equal((await task(0)).constraint.type, 'asap');
});

await check('el Gantt se imprime entero, en hojas, con la tabla al lado', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    const tpl = ctl.project.tasks[0];
    const tasks = Array.from({ length: 60 }, (_, i) => ({ ...tpl, id: `p${i}`, name: `Tarea número ${i + 1}`, outline: i % 10 === 0 ? 1 : 2, duration: 5 * 480, constraint: { type: 'asap', date: null }, links: i % 10 > 1 ? [{ task: `p${i - 1}`, type: 'FS', lag: 0 }] : i % 10 === 1 && i > 10 ? [{ task: `p${i - 2}`, type: 'FS', lag: 0 }] : [] }));
    ctl.commit({ ...ctl.project, name: 'Obra larga', resources: [], tasks: tasks.map((t) => ({ ...t, assignments: [] })) });
  });
  await settle();
  await shot('pantalla');
  await page.keyboard.press('Control+p');
  await page.waitForSelector('iframe[srcdoc]', { state: 'attached' });
  const html = await page.locator('iframe[srcdoc]').getAttribute('srcdoc');
  const paper = await ctx.newPage();
  await paper.setViewportSize({ width: 1100, height: 750 });
  await paper.setContent(html);
  const sheets = paper.locator('section.sheet');
  const n = await sheets.count();
  assert.ok(n >= 4, `${n} sheets`);
  const pdf = await paper.pdf({ preferCSSPageSize: true, printBackground: true });
  if (shotsDir) fs.writeFileSync(path.join(shotsDir, 'gantt.pdf'), pdf);
  const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
  assert.equal(pdfPages, n, 'one page of paper per sheet');
  const found = await paper.evaluate(() => {
    const sheets = [...document.querySelectorAll('section.sheet')];
    const overflow = sheets.filter((s) => {
      const box = s.getBoundingClientRect();
      const z = s.querySelector('.z').getBoundingClientRect();
      const parts = [...s.querySelectorAll('.z > *')].map((e) => e.getBoundingClientRect());
      return parts.some((r) => r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5) || z.height === 0;
    }).length;
    const numbers = new Set([...document.querySelectorAll('.r:not(.h) .c:first-child')].map((c) => c.textContent));
    // the last day of the project is inside some slice of the chart
    const right = Math.max(...sheets.map((s) => s.querySelector('.chart svg:last-child')).filter(Boolean).map((s) => s.viewBox.baseVal.x + s.viewBox.baseVal.width));
    const bars = [...document.querySelectorAll('#pl-print-chart .pl-body')];
    const lastBar = Math.max(...bars.map((b) => b.x.baseVal.value + b.width.baseVal.value));
    // rows of the table and of the chart are at the same height
    const first = sheets.find((s) => s.querySelector('.t') && s.querySelector('.chart'));
    const rowTop = first.querySelectorAll('.r')[1].getBoundingClientRect().top;
    const chartTop = first.querySelector('.chart svg:last-child').getBoundingClientRect().top;
    return { overflow, rows: numbers.size, right, lastBar, bars: bars.length, shift: Math.abs(rowTop - chartTop) };
  });
  assert.equal(found.overflow, 0, 'nothing is cut by the edge of a sheet');
  assert.equal(found.rows, 60);
  assert.ok(found.bars >= 50, `${found.bars} bars`);
  assert.ok(found.right >= found.lastBar, `the chart reaches ${found.right} and the last bar ends at ${found.lastBar}`);
  assert.ok(found.shift < 1.5, `table and chart rows differ by ${found.shift} px`);
  for (let i = 0; i < n; i++) await shot(`hoja-${i + 1}`, sheets.nth(i));
  await paper.close();
});

await check('impresión en el diseño por días y agrupada', async () => {
  const old = await page.locator('iframe[srcdoc]').getAttribute('srcdoc');
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.setScale('day');
    ctl.commit({ ...ctl.project, view: { ...ctl.project.view, group: 'g1' }, groups: [{ id: 'g1', name: 'Por avance', levels: [{ field: 'percent' }] }] });
  });
  await settle();
  // el teclado sigue en la aplicación después de imprimir
  await page.keyboard.press('Control+p');
  await page.waitForFunction((old) => document.querySelector('iframe[srcdoc]')?.getAttribute('srcdoc') !== old, old);
  const html = await page.locator('iframe[srcdoc]').getAttribute('srcdoc');
  assert.match(html, /class="r g"/, 'group headings');
  assert.match(html, />L</, 'day letters in the time marks');
  const paper = await ctx.newPage();
  await paper.setViewportSize({ width: 1100, height: 750 });
  await paper.setContent(html);
  const n = await paper.locator('section.sheet').count();
  assert.ok(n >= 6, `${n} sheets`);
  await shot('dias-hoja-1', paper.locator('section.sheet').nth(0));
  await shot('dias-hoja-ultima', paper.locator('section.sheet').nth(n - 1));
  await paper.close();
  await ev(() => window.__novaPlan.ctl.setScale('week'));
});

await browser.close();
const failed = results.filter((r) => r[0] === 'FAIL');
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
if (errors.length) console.log('\nconsole errors:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed.length || errors.length ? 1 : 0);
