// Nova Plan frente a Project, fase 2: escribir datos como en Project, en un navegador real (Edge), con el portapapeles
// del sistema. Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-plan-entry.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1900, height: 900 } });
// the templates a new window of Plan offers would cover the table
await ctx.addInitScript(() => localStorage.setItem('nova.plan.welcome', 'off'));
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new globalThis.URL(URL).origin });
const errors = [];
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
};
const page = await ctx.newPage();
watch(page);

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
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(200);
  }
};

const settle = () => page.waitForTimeout(150);
const ev = (fn, arg) => page.evaluate(fn, arg);
const COL = { name: 'Nombre de la tarea', duration: 'Duración', start: 'Comienzo', finish: 'Fin', percent: '% compl.', predecessors: 'Predecesoras', resources: 'Recursos' };
const cell = (row, col) => page.getByRole('gridcell', { name: `${COL[col]}, fila ${row + 1}`, exact: true });
const column = (col) => ev((col) => window.__novaPlan.ctl.project.tasks.map((_, i) => window.__novaPlan.text(i, col)), col);
const names = () => column('name');
const cursor = () => ev(() => [window.__novaPlan.ctl.cursorRow, window.__novaPlan.ctl.cursor]);
const selected = () => ev(() => window.__novaPlan.ctl.selectedInOrder());
const status = () => page.locator('.pl-msg').innerText().catch(() => '');
const key = async (...keys) => {
  for (const k of keys) await page.keyboard.press(k);
  await settle();
};
/** Write and finish with a key, as a person does: the first character opens the editor. */
const typeCell = async (text, end = 'Enter') => {
  await page.keyboard.type(text);
  await page.keyboard.press(end);
  await settle();
};
const clipboard = () => ev(() => navigator.clipboard.readText());
const setClipboard = (text) => ev((text) => navigator.clipboard.writeText(text), text);
const rowNumber = (row) => page.locator(`#pl-row-${row} .pl-id`);

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();
await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.project = { ...ctl.project, start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 };
  ctl.touch();
});

await check('fila en blanco: se escribe una tarea tras otra con Intro, y nacen como «1d?»', async () => {
  await cell(0, 'name').click();
  await typeCell('Planos');
  await typeCell('Permisos');
  await typeCell('Obra');
  await typeCell('Entrega');
  assert.deepEqual(await names(), ['Planos', 'Permisos', 'Obra', 'Entrega']);
  assert.deepEqual(await column('duration'), ['1d?', '1d?', '1d?', '1d?']);
  assert.deepEqual(await cursor(), [4, 'name']);
  assert.equal(await page.locator('.pl-placeholder').count(), 0);
  await shot('fila-en-blanco');
});

await check('Tab e Intro recorren la tabla; las flechas llegan a la fila en blanco', async () => {
  await cell(0, 'duration').click();
  await typeCell('4?', 'Tab');
  assert.deepEqual(await cursor(), [0, 'start']);
  await key('Shift+Tab', 'Enter');
  assert.deepEqual(await cursor(), [1, 'duration']);
  await typeCell('2s');
  await typeCell('3 días');
  await typeCell('0');
  assert.deepEqual(await column('duration'), ['4d?', '10d', '3d', '0d']);
  await key('Shift+Enter', 'Shift+Enter');
  assert.deepEqual(await cursor(), [2, 'duration']);
});

await check('fechas como en Project: «10 mar 2025», «lun 17/3/25» y una que no se entiende', async () => {
  await cell(0, 'start').click();
  await typeCell('10 mar 2025');
  assert.equal((await column('start'))[0], '10/03/2025 08:00');
  await cell(1, 'start').click();
  await typeCell('lun 17/3/25');
  assert.equal((await column('start'))[1], '17/03/2025 08:00');
  await cell(2, 'start').click();
  await typeCell('algún día');
  assert.match(await status(), /fecha como/);
  assert.deepEqual(await cursor(), [2, 'start'], 'a refused value leaves the cursor where it was');
});

await check('Insert añade una tarea vacía encima; Supr vacía celdas y quita tareas enteras', async () => {
  await cell(1, 'duration').click();
  await key('Insert');
  assert.deepEqual(await names(), ['Planos', '', 'Permisos', 'Obra', 'Entrega']);
  assert.deepEqual(await cursor(), [1, 'name']);
  await typeCell('Licencia');
  await cell(2, 'start').click();
  await key('Delete');
  assert.equal(await ev(() => window.__novaPlan.ctl.project.tasks[2].constraint.type), 'asap');
  await rowNumber(1).click();
  assert.equal(await page.locator('#pl-row-1 .pl-td[aria-selected="true"]').count(), 7);
  await key('Delete');
  assert.deepEqual(await names(), ['Planos', 'Permisos', 'Obra', 'Entrega']);
  await key('Control+z');
  assert.equal((await names()).length, 5);
  await key('Control+y');
  assert.equal((await names()).length, 4);
});

await check('seleccionar celdas con el ratón y el teclado, y rellenar hacia abajo', async () => {
  const a = await cell(0, 'duration').boundingBox();
  const b = await cell(2, 'start').boundingBox();
  await page.mouse.move(a.x + 10, a.y + 10);
  await page.mouse.down();
  await page.mouse.move(b.x + 10, b.y + 10, { steps: 6 });
  await page.mouse.up();
  await settle();
  assert.deepEqual(await selected(), [0, 1, 2]);
  assert.deepEqual(await ev(() => window.__novaPlan.ctl.selectedColumns), ['duration', 'start']);
  assert.equal(await page.locator('.pl-td.is-range').count(), 6);
  await shot('rango');
  await cell(1, 'duration').click();
  await key('Shift+ArrowDown', 'Shift+ArrowDown');
  assert.deepEqual(await selected(), [1, 2, 3]);
  await key('Control+d');
  assert.deepEqual(await column('duration'), ['4d?', '10d', '10d', '10d']);
  await key('Control+z');
});

await check('copiar celdas deja texto con tabuladores en el portapapeles del sistema', async () => {
  await cell(0, 'name').click();
  await key('Shift+ArrowDown', 'Shift+ArrowRight', 'Control+c');
  assert.equal((await clipboard()).replace(/\r/g, ''), 'Planos\t4d?\nPermisos\t10d');
});

await check('pegar un bloque de una hoja de cálculo: tareas nuevas, recursos creados y vínculos', async () => {
  await setClipboard('Pintura\t2\t\t\t\t4\tAna; Beto[50%]\r\n"Limpieza\tfinal"\t1\t\t\t\t5\tana\r\n');
  await cell(4, 'name').click();
  await key('Control+v');
  assert.deepEqual((await names()).slice(4), ['Pintura', 'Limpieza\tfinal']);
  assert.deepEqual((await column('predecessors')).slice(4), ['4', '5']);
  assert.deepEqual((await column('resources')).slice(4), ['Ana;Beto[50%]', 'Ana']);
  assert.deepEqual(await ev(() => window.__novaPlan.ctl.project.resources.map((r) => r.name)), ['Ana', 'Beto']);
  assert.deepEqual(await selected(), [4, 5]);
  await shot('pegado');
  await key('Control+z');
  assert.equal((await names()).length, 4);
  await key('Control+y');
});

await check('lo que no se puede pegar se dice; lo demás entra', async () => {
  await setClipboard('mucho\r\n3\r\n');
  await cell(0, 'duration').click();
  await key('Control+v');
  assert.match(await status(), /Fila 1, Duración/);
  assert.deepEqual((await column('duration')).slice(0, 2), ['4d?', '3d']);
  await key('Control+z');
});

await check('copiar y pegar tareas enteras, y moverlas al cortar', async () => {
  await rowNumber(4).click();
  await rowNumber(5).click({ modifiers: ['Shift'] });
  await key('Control+c');
  await cell(6, 'name').click();
  await key('Control+v');
  assert.equal((await names()).length, 8);
  assert.deepEqual((await column('predecessors')).slice(6), ['', '7'], 'the link among the copies stays; the other one does not');
  assert.deepEqual((await column('resources')).slice(6), ['Ana;Beto[50%]', 'Ana']);
  await key('Control+z');
  await rowNumber(5).click();
  await key('Control+x');
  assert.equal((await names()).length, 5);
  await rowNumber(0).click();
  await key('Control+v');
  assert.deepEqual((await names())[0], 'Limpieza\tfinal');
  assert.equal((await column('predecessors'))[0], '6', 'a moved task keeps its link');
  await key('Control+z', 'Control+z');
  assert.equal((await names()).length, 6);
});

await check('las tareas pasan a otra ventana de Nova Plan con sus recursos', async () => {
  await rowNumber(4).click();
  await key('Control+c');
  const other = await ctx.newPage();
  watch(other);
  await other.goto(URL, { waitUntil: 'networkidle' });
  await other.waitForSelector('.pl-app');
  await other.getByRole('gridcell', { name: 'Nombre de la tarea, fila 1', exact: true }).click();
  await other.keyboard.press('Control+v');
  await other.waitForTimeout(300);
  const got = await other.evaluate(() => {
    const { ctl, text } = window.__novaPlan;
    return [ctl.project.tasks.map((t) => t.name), ctl.project.resources.map((r) => r.name), text(0, 'resources')];
  });
  assert.deepEqual(got, [['Pintura'], ['Ana', 'Beto'], 'Ana;Beto[50%]']);
  await other.close();
  await page.bringToFront();
});

await check('botones de la cinta: copiar, pegar, rellenar e insertar', async () => {
  await rowNumber(0).click();
  await page.locator('[data-nv-item="plan.copy"]').click();
  await settle();
  assert.match(await clipboard(), /^Planos\t/);
  await cell(6, 'name').click();
  await page.locator('[data-nv-item="plan.paste"]').click();
  await page.waitForFunction(() => window.__novaPlan.ctl.project.tasks.length === 7);
  assert.equal((await names())[6], 'Planos');
  await key('Control+z');
  await setClipboard('Desde fuera\r\n');
  await cell(6, 'name').click();
  await page.locator('[data-nv-item="plan.paste"]').click();
  await page.waitForFunction(() => window.__novaPlan.ctl.project.tasks.length === 7);
  assert.equal((await names())[6], 'Desde fuera');
  await key('Control+z');
});

await check('menú contextual en la tabla y en las barras, también con el teclado', async () => {
  await cell(1, 'name').click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Tarea' });
  await menu.waitFor();
  assert.deepEqual(await cursor(), [1, 'name']);
  await shot('menu');
  await menu.getByRole('menuitem', { name: /^Insertar tarea/ }).click();
  await settle();
  assert.equal((await names())[1], '');
  await key('Control+z');
  // sobre una barra se elige la tarea entera
  await page.locator('.pl-bar[data-row="2"]').first().click({ button: 'right' });
  await menu.waitFor();
  assert.deepEqual(await ev(() => [window.__novaPlan.ctl.active, window.__novaPlan.ctl.wholeRows]), [2, true]);
  await menu.getByRole('menuitem', { name: '% completado' }).click();
  await page.getByRole('menuitem', { name: '50 % completado' }).click();
  await settle();
  assert.equal((await column('percent'))[2], '50');
  // con Mayús+F10 y Esc
  await cell(0, 'name').click();
  await key('Shift+F10');
  await menu.waitFor();
  await key('Escape');
  assert.equal(await menu.count(), 0);
  assert.ok(await ev(() => document.activeElement.classList.contains('pl-table')), 'the keyboard goes back to the table');
  // las teclas del menú no mueven la tabla
  await key('Shift+F10', 'ArrowDown', 'ArrowDown', 'Escape');
  assert.deepEqual(await cursor(), [0, 'name']);
});

await check('en un cuadro de texto, copiar y pegar son los del texto', async () => {
  await cell(0, 'name').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  assert.equal(await clipboard(), 'Planos');
  await setClipboard('Planos nuevos');
  await page.keyboard.press('Control+v');
  await key('Enter');
  assert.equal((await names())[0], 'Planos nuevos');
  assert.equal((await names()).length, 6);
});

await check('un resumen es estimado mientras alguna de sus tareas lo sea', async () => {
  await cell(1, 'name').click();
  await key('Alt+Shift+ArrowRight');
  assert.equal((await column('duration'))[0].endsWith('?'), false);
  await cell(1, 'duration').click();
  await typeCell('5?');
  assert.deepEqual((await column('duration')).slice(0, 2), ['5d?', '5d?']);
  await shot('resumen-estimado');
});

await check('en una tabla agrupada no hay fila en blanco', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.commit({ ...ctl.project, view: { ...ctl.project.view, group: 'g' }, groups: [{ id: 'g', name: 'G', levels: [{ field: 'percent' }] }] });
  });
  await settle();
  assert.equal(await page.locator('.pl-entry').count(), 0);
  await ev(() => window.__novaPlan.ctl.setGroup(null));
  await settle();
  assert.equal(await page.locator('.pl-entry').count(), 1);
});

await shot('final');
await browser.close();
const failed = results.filter((r) => r[0] === 'FAIL');
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
if (errors.length) console.log('\nconsole errors:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
process.exit(failed.length || errors.length ? 1 : 0);
