// Nova Plan frente a Project, fase 3: la tabla (divisor, anchos, columnas, arrastrar filas, buscar y ortografía), en un
// navegador real (Edge). Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-plan-table.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-table-'));

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1900, height: 900 }, acceptDownloads: true });
// the templates a new window of Plan offers would cover the table
await ctx.addInitScript(() => localStorage.setItem('nova.plan.welcome', 'off'));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void d.accept());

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
    await shot(`FAIL-${name.replace(/\W+/g, '-').slice(0, 40)}`);
    await page.mouse.up().catch(() => undefined);
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(200);
  }
};

const settle = () => page.waitForTimeout(150);
const ev = (fn, arg) => page.evaluate(fn, arg);
const names = () => ev(() => window.__novaPlan.ctl.project.tasks.map((t) => t.name));
const state = () => ev(() => ({ columns: window.__novaPlan.ctl.columns, widths: window.__novaPlan.ctl.widths, split: window.__novaPlan.ctl.split, dirty: window.__novaPlan.ctl.dirty }));
const key = async (...keys) => {
  for (const k of keys) await page.keyboard.press(k);
  await settle();
};
const box = async (sel) => await page.locator(sel).first().boundingBox();
const th = (column) => page.locator(`.pl-th[data-column="${column}"]`);
const width = async (sel) => Math.round((await box(sel)).width);
const COL = { name: 'Nombre de la tarea', duration: 'Duración', resources: 'Recursos' };
const cell = (row, col) => page.getByRole('gridcell', { name: `${COL[col]}, fila ${row + 1}`, exact: true });
const rowNumber = (row) => page.locator(`#pl-row-${row} .pl-id`);
const drag = async (from, to, steps = 8) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
  await settle();
};
const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const menuitem = (name) => page.getByRole('menuitem', { name, exact: true });
const save = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const file = path.join(tmp, `p-${++step}.novaplan`);
  await dl.saveAs(file);
  return file;
};
/** Is the cell with the keyboard inside the part of the table that shows? */
const cursorShows = () =>
  ev(() => {
    const c = document.querySelector('.pl-td.is-cursor').getBoundingClientRect();
    const t = document.querySelector('.pl-table').getBoundingClientRect();
    const id = document.querySelector('.pl-tr .pl-id').getBoundingClientRect();
    return c.left >= id.right - 1 && c.right <= t.right + 1;
  });

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();
await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.project = { ...ctl.project, start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 };
  for (const name of ['Planos', 'Permisos', 'Obra gruesa', 'Instalaciones', 'Entrega']) ctl.add({ name, duration: 960 });
});
await settle();

await check('el divisor reparte el sitio: se arrastra, se mueve con las flechas y vuelve con doble clic', async () => {
  const full = await width('.pl-table');
  assert.equal(await page.locator('.pl-hscroll').count(), 0);
  const split = middle(await box('.pl-split'));
  await drag(split, { x: 460, y: split.y });
  const narrow = await width('.pl-table');
  assert.ok(narrow < full && Math.abs(narrow - 460) < 10, `width ${narrow}`);
  assert.equal((await state()).split, narrow);
  assert.ok((await box('.pl-chart')).x < 480, 'the chart starts right after the table');
  assert.equal(await page.locator('.pl-hscroll').count(), 1);
  await shot('divisor');
  await page.locator('.pl-split').focus();
  await key('ArrowLeft', 'ArrowLeft');
  assert.equal(await width('.pl-table'), narrow - 80);
  await page.locator('.pl-split').dblclick();
  await settle();
  assert.equal(await width('.pl-table'), full);
  assert.equal((await state()).split, null);
});

await check('con la tabla estrecha, la celda del teclado se mantiene a la vista y los números no se mueven', async () => {
  await ev(() => window.__novaPlan.ctl.setSplit(420));
  await settle();
  await cell(0, 'name').click();
  const id = await box('.pl-tr .pl-id');
  for (let i = 0; i < 6; i++) await key('ArrowRight');
  assert.equal(await ev(() => window.__novaPlan.ctl.cursor), 'resources');
  assert.ok(await cursorShows(), 'the last column is in view');
  assert.equal(Math.round((await box('.pl-tr .pl-id')).x), Math.round(id.x));
  await shot('desplazada');
  for (let i = 0; i < 6; i++) await key('ArrowLeft');
  assert.ok(await cursorShows(), 'the first column is in view again');
  // la barra de desplazamiento y la rueda
  await page.locator('.pl-hscroll').evaluate((el) => (el.scrollLeft = 300));
  await settle();
  assert.ok((await box('.pl-th[data-column="name"]')).x < id.x, 'the name went to the left');
  const t = middle(await box('.pl-table'));
  await page.mouse.move(t.x, t.y);
  await page.mouse.wheel(-1000, 0);
  await settle();
  assert.ok((await box('.pl-th[data-column="name"]')).x >= id.x);
  await ev(() => window.__novaPlan.ctl.setSplit(null));
  await settle();
});

await check('ancho de columna: arrastrando el borde y ajustado al contenido con doble clic', async () => {
  const before = await width('.pl-th[data-column="name"]');
  const handle = middle(await box('.pl-th[data-column="name"] .pl-resizer'));
  await drag(handle, { x: handle.x + 120, y: handle.y });
  assert.equal(await width('.pl-th[data-column="name"]'), before + 120);
  assert.equal(await width('#pl-row-0 .pl-name'), before + 120);
  assert.deepEqual(Object.keys((await state()).widths), ['name']);
  await page.locator('.pl-th[data-column="name"] .pl-resizer').dblclick();
  await settle();
  const fitted = await width('.pl-th[data-column="name"]');
  assert.ok(fitted < before, `fitted ${fitted}`);
  assert.equal(await page.locator('.pl-name .pl-text').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length), 0, 'nothing is cut');
  assert.equal(await ev(() => window.__novaPlan.ctl.canUndo && window.__novaPlan.ctl.project.tasks.length), 5);
});

await check('menú de la cabecera: insertar, ocultar y mover columnas', async () => {
  await th('duration').click({ button: 'right' });
  await menuitem('Insertar columna').click();
  await menuitem('Costo').click();
  await settle();
  assert.deepEqual((await state()).columns.slice(0, 3), ['name', 'cost', 'duration']);
  await shot('columna-insertada');
  await th('cost').click({ button: 'right' });
  await menuitem('Mover a la derecha').click();
  await settle();
  assert.deepEqual((await state()).columns.slice(0, 3), ['name', 'duration', 'cost']);
  await th('cost').click({ button: 'right' });
  await menuitem('Ocultar columna').click();
  await settle();
  assert.ok(!(await state()).columns.includes('cost'));
  await th('name').click({ button: 'right' });
  await menuitem('Ancho predeterminado').click();
  await settle();
  assert.deepEqual((await state()).widths, {});
});

await check('arrastrar una cabecera cambia el orden de las columnas', async () => {
  const from = middle(await box('.pl-th[data-column="resources"]'));
  const target = await box('.pl-th[data-column="duration"]');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(target.x + 8, from.y, { steps: 8 });
  assert.equal(await page.locator('.pl-coldrop').count(), 1);
  await shot('mover-columna');
  await page.mouse.up();
  await settle();
  assert.deepEqual((await state()).columns.slice(0, 3), ['name', 'resources', 'duration']);
});

await check('la disposición de la tabla se guarda en el archivo y vuelve al abrirlo', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.setWidth('name', 260);
    ctl.setSplit(600);
  });
  const file = await save();
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([raw.layout.widths, raw.layout.split, raw.layout.columns[1]], [{ name: 260 }, 600, 'resources']);
  await ev(() => window.__novaPlan.ctl.reset());
  await settle();
  assert.equal((await state()).split, null);
  const asked = page.waitForEvent('filechooser');
  await settle();
  await page.keyboard.press('Control+O');
  await (await asked).setFiles(file);
  await page.waitForFunction(() => window.__novaPlan.ctl.project.tasks.length === 5);
  await settle();
  assert.equal(await width('.pl-th[data-column="name"]'), 260);
  assert.equal(await width('.pl-table'), 600);
  assert.equal((await state()).dirty, false);
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.setSplit(null);
    ctl.setColumns(['name', 'duration', 'start', 'finish', 'percent', 'predecessors', 'resources']);
  });
  await settle();
});

await check('arrastrar una tarea por su número la mueve, con Esc se cancela y se deshace de una vez', async () => {
  await rowNumber(2).click();
  const from = middle(await rowNumber(2).boundingBox());
  const top = await rowNumber(0).boundingBox();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, top.y + 4, { steps: 8 });
  assert.equal(await page.locator('.pl-rowdrop').count(), 1);
  await shot('mover-fila');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settle();
  assert.equal((await names())[0], 'Planos');
  await drag(from, { x: from.x, y: top.y + 4 });
  assert.deepEqual((await names()).slice(0, 3), ['Obra gruesa', 'Planos', 'Permisos']);
  assert.deepEqual(await ev(() => [window.__novaPlan.ctl.active, window.__novaPlan.ctl.wholeRows]), [0, true]);
  await key('Control+z');
  assert.equal((await names())[0], 'Planos');
  // dos tareas hasta el final
  await rowNumber(0).click();
  await rowNumber(1).click({ modifiers: ['Shift'] });
  const last = await rowNumber(4).boundingBox();
  await drag(middle(await rowNumber(1).boundingBox()), { x: from.x, y: last.y + last.height - 2 });
  assert.deepEqual(await names(), ['Obra gruesa', 'Instalaciones', 'Entrega', 'Planos', 'Permisos']);
  await key('Control+z');
  // un clic sin arrastrar elige solo esa tarea
  await rowNumber(0).click();
  await rowNumber(2).click({ modifiers: ['Shift'] });
  await rowNumber(1).click();
  assert.deepEqual(await ev(() => window.__novaPlan.ctl.selected), [1]);
});

await check('Ctrl+F busca en la tabla y en las notas, y lleva a cada coincidencia', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.patch(3, { notes: 'Pedir permiso al ayuntamiento' });
    ctl.selectCell(0, 'name');
  });
  await key('Control+f');
  const find = page.getByRole('search', { name: 'Buscar y reemplazar' });
  await find.getByRole('textbox', { name: 'Buscar', exact: true }).fill('perm');
  await settle();
  assert.equal(await find.getByRole('status').first().innerText(), '1 de 2');
  assert.equal(await ev(() => window.__novaPlan.ctl.active), 1);
  await key('Enter');
  assert.equal(await ev(() => window.__novaPlan.ctl.active), 3);
  assert.match(await page.locator('.pl-msg').innerText(), /Notas.*fila 4/);
  await shot('buscar');
  // en el cuadro de búsqueda, Ctrl+Z es del texto
  const before = await ev(() => JSON.stringify(window.__novaPlan.ctl.project));
  await key('Control+z');
  assert.equal(await ev(() => JSON.stringify(window.__novaPlan.ctl.project)), before);
  await key('Escape');
  assert.equal(await find.count(), 0);
  assert.ok(await ev(() => document.activeElement.classList.contains('pl-table')));
});

await check('Ctrl+H reemplaza de una en una y todo de una vez', async () => {
  await ev(() => window.__novaPlan.ctl.selectCell(0, 'name'));
  await key('Control+h');
  const find = page.getByRole('search', { name: 'Buscar y reemplazar' });
  await find.getByRole('textbox', { name: 'Buscar', exact: true }).fill('Obra');
  await find.getByRole('textbox', { name: 'Reemplazar con' }).fill('Reforma');
  await find.getByRole('button', { name: 'Reemplazar', exact: true }).click();
  await settle();
  assert.equal((await names())[2], 'Reforma gruesa');
  await key('Control+z');
  await find.getByRole('textbox', { name: 'Buscar', exact: true }).fill('es');
  await find.getByRole('textbox', { name: 'Reemplazar con' }).fill('ES');
  await find.getByRole('button', { name: 'Reemplazar todo' }).click();
  await settle();
  assert.deepEqual((await names()).slice(2, 4), ['Obra gruESa', 'Instalacion' + 'ES']);
  await find.getByRole('button', { name: 'Cerrar' }).click();
  await settle();
  await key('Control+z');
  assert.equal((await names())[3], 'Instalaciones');
});

await check('buscar lleva a una tarea lejana y abre el resumen que la esconde; también en la hoja de recursos', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    const tpl = ctl.project.tasks[0];
    const more = Array.from({ length: 80 }, (_, i) => ({ ...tpl, id: `x${i}`, name: i === 0 ? 'Fase final' : i === 75 ? 'Mudanza' : `Paso ${i}`, outline: i === 0 ? 1 : 2, links: [] }));
    ctl.commit({ ...ctl.project, tasks: [...ctl.project.tasks, ...more], resources: [{ id: 'r1', name: 'Ana', type: 'work', maxUnits: 1, rate: 1, costPerUse: 0, calendar: null, group: 'taller', email: '', custom: {} }] });
    ctl.setAllCollapsed(true);
    ctl.selectCell(0, 'name');
  });
  await key('Control+f');
  const find = page.getByRole('search', { name: 'Buscar y reemplazar' });
  await find.getByRole('textbox', { name: 'Buscar', exact: true }).fill('Mudanza');
  await page.waitForSelector('#pl-row-80');
  await settle();
  assert.ok(await ev(() => {
    const r = document.querySelector('#pl-row-80').getBoundingClientRect();
    const s = document.querySelector('.pl-scroller').getBoundingClientRect();
    return r.top >= s.top && r.bottom <= s.bottom + 1;
  }), 'the row is on screen');
  await find.getByRole('button', { name: 'Cerrar' }).click();
  await ev(() => window.__novaPlan.ctl.setView('resourceSheet'));
  await settle();
  await key('Control+f');
  await find.getByRole('textbox', { name: 'Buscar', exact: true }).fill('taller');
  await settle();
  assert.equal(await page.locator('tr.is-found').count(), 1);
  await find.getByRole('button', { name: 'Cerrar' }).click();
  await settle();
  assert.equal(await page.locator('tr.is-found').count(), 0);
  await ev(() => window.__novaPlan.ctl.setView('gantt'));
  await page.keyboard.press('Control+z');
  await settle();
});

await check('F7 revisa la ortografía de nombres y notas y corrige', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.commit({ ...ctl.project, tasks: ctl.project.tasks.slice(0, 5).map((t, i) => ({ ...t, outline: 1, notes: i === 3 ? 'Pedir lisencia' : '', name: i === 1 ? 'Permisoz' : t.name })) });
  });
  await settle();
  await cell(0, 'name').click();
  await key('F7');
  const word = page.locator('[data-testid="spell-word"]');
  await word.waitFor({ timeout: 30000 });
  assert.equal(await word.innerText(), 'Permisoz');
  assert.equal(await ev(() => window.__novaPlan.ctl.active), 1);
  await shot('ortografia');
  await page.locator('#pl-sp-sug').selectOption('Permiso');
  await page.getByRole('dialog').getByRole('button', { name: 'Cambiar', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="spell-word"]')?.textContent === 'lisencia');
  assert.equal((await names())[1], 'Permiso');
  await page.locator('#pl-sp-sug').selectOption('licencia');
  await page.getByRole('dialog').getByRole('button', { name: 'Cambiar', exact: true }).click();
  await page.locator('[data-testid="spell-done"]').waitFor();
  assert.equal(await ev(() => window.__novaPlan.ctl.project.tasks[3].notes), 'Pedir licencia');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
});

await check('los botones de la cinta: buscar, ortografía, ajustar y ocultar la columna', async () => {
  await page.getByRole('tab', { name: 'Tarea', exact: true }).click();
  await page.locator('[data-nv-item="plan.find"]').click();
  await settle();
  assert.equal(await page.getByRole('search', { name: 'Buscar y reemplazar' }).count(), 1);
  await page.getByRole('search').getByRole('button', { name: 'Cerrar' }).click();
  await cell(0, 'duration').click();
  await page.getByRole('tab', { name: 'Vista', exact: true }).click();
  await page.locator('[data-nv-item="plan.column.fit"]').click();
  await settle();
  assert.ok((await state()).widths.duration > 0);
  await page.locator('[data-nv-item="plan.column.hide"]').click();
  await settle();
  assert.ok(!(await state()).columns.includes('duration'));
  await page.getByRole('tab', { name: 'Tarea', exact: true }).click();
});

await shot('final');
await browser.close();
const failed = results.filter((r) => r[0] === 'FAIL');
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
if (errors.length) console.log('\nconsole errors:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed.length || errors.length ? 1 : 0);
