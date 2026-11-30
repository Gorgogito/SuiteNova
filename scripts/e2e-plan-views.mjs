// Nova Plan frente a Project, fase 5: calendario, línea de tiempo, organizador de equipo, vista dividida e inspector de
// tarea, en un navegador real (Edge). Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-plan-views.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-views-'));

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
    await page.waitForTimeout(300);
  }
};

const settle = () => page.waitForTimeout(180);
const ev = (fn, arg) => page.evaluate(fn, arg);
const tab = (n) => page.getByRole('tab', { name: n, exact: true }).click();
const run = async (command) => {
  const button = page.locator(`[data-nv-item="${command}"]`).first();
  // a group of the ribbon that does not fit is folded into a button
  const folded = /^plan\.(details|inspector)$/.test(command) ? 'Ventana' : command.startsWith('plan.timeline.') ? 'Línea de tiempo' : null;
  if (folded && !(await button.isVisible())) await page.locator(`.nv-group--collapsed[aria-label="${folded}"] button`).click();
  await button.click();
  await settle();
  await page.keyboard.press('Escape');
};
/** A command of the timeline (view tab). */
const timeline = async (command) => {
  await tab('Vista');
  await run(`plan.timeline.${command}`);
};
const view = async (id) => {
  await tab('Vista');
  await run(`plan.view.${id}`);
};
const key = async (...keys) => {
  for (const k of keys) await page.keyboard.press(k);
  await settle();
};
const text = (i, col) => ev(([i, col]) => window.__novaPlan.text(i, col), [i, col]);
const task = (i) => ev((i) => window.__novaPlan.ctl.project.tasks[i], i);
const people = (i) => ev((i) => window.__novaPlan.ctl.project.tasks[i].assignments.map((a) => window.__novaPlan.ctl.project.resources.find((r) => r.id === a.resource).name), i);
const box = (loc) => loc.boundingBox();
const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const drag = async (from, to, steps = 10) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
  await settle();
};
const D = (d) => Math.floor(Date.UTC(2025, 2, d) / 86400000);

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();
// Fase (Planos, Permisos), Obra (after Permisos), Entrega (milestone), Jardín (loose, with Ana)
await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.project = { ...ctl.project, name: 'Casa', start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 };
  for (const [name, days] of [['Fase', 1], ['Planos', 4], ['Permisos', 3], ['Obra', 8], ['Entrega', 0], ['Jardín', 2]]) ctl.add({ name, duration: days * 480 });
  for (const i of [1, 2]) {
    ctl.select(i);
    ctl.shift(1);
  }
  ctl.commitCell(2, 'predecessors', '2');
  ctl.commitCell(3, 'predecessors', '3');
  ctl.commitCell(4, 'predecessors', '4');
  ctl.commitCell(1, 'resources', 'Ana');
  ctl.commitCell(3, 'resources', 'Beto');
  ctl.commitCell(5, 'resources', 'Ana');
  ctl.selectCell(0, 'name');
});
await settle();

await check('calendario: el mes del proyecto, cada tarea sobre sus días y el fin de semana sombreado', async () => {
  await view('calendar');
  assert.equal(await page.locator('.pl-calhead h2').innerText(), 'Marzo 2025');
  assert.equal(await page.locator('.pl-calweek').count(), 6);
  const cell = (d) => page.locator(`.pl-calday[data-day="${D(d)}"]`);
  const planos = page.locator('.pl-calweek > .pl-calbar[data-task="1"]');
  const b = await box(planos);
  const monday = await box(cell(3));
  const thursday = await box(cell(6));
  assert.ok(Math.abs(b.x - monday.x) < 6 && Math.abs(b.x + b.width - (thursday.x + thursday.width)) < 6, 'Planos goes from Monday to Thursday');
  assert.ok((await cell(8).getAttribute('class')).includes('is-off'));
  assert.equal(await page.locator('.pl-calweek > .pl-calbar[data-task="0"]').count(), 0, 'summaries are hidden');
  // la obra pasa de una semana a otra
  assert.ok((await page.locator('.pl-calweek > .pl-calbar[data-task="3"]').count()) >= 2);
  await page.getByLabel('Mostrar resúmenes').check();
  await settle();
  assert.ok((await page.locator('.pl-calweek > .pl-calbar.is-summary').count()) >= 1);
  await page.getByLabel('Mostrar resúmenes').uncheck();
  await shot('calendario');
});

await check('calendario: arrastrar una barra mueve la tarea en un paso; las flechas, día a día', async () => {
  const bar = page.locator('.pl-calweek > .pl-calbar[data-task="5"]');
  const from = middle(await box(bar));
  const b = await box(bar);
  const target = await box(page.locator(`.pl-calday[data-day="${D(11)}"]`));
  await drag({ x: b.x + 10, y: from.y }, { x: target.x + 10, y: target.y + 40 });
  assert.equal((await text(5, 'start')).slice(0, 10), '11/03/2025');
  assert.equal((await task(5)).constraint.type, 'snet');
  await key('Control+z');
  assert.equal((await text(5, 'start')).slice(0, 10), '03/03/2025');
  await page.locator('.pl-calweek > .pl-calbar[data-task="5"]').focus();
  await key('ArrowRight');
  assert.equal((await text(5, 'start')).slice(0, 10), '04/03/2025');
  await key('Control+z');
  // un clic sin arrastrar solo elige
  await page.locator('.pl-calweek > .pl-calbar[data-task="1"]').click();
  assert.deepEqual(await ev(() => [window.__novaPlan.ctl.active, window.__novaPlan.ctl.canRedo]), [1, true]);
  await page.locator('.pl-calweek > .pl-calbar[data-task="1"]').dblclick();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
});

await check('calendario: cambiar de mes y ver las tareas que no caben', async () => {
  await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await settle();
  assert.equal(await page.locator('.pl-calhead h2').innerText(), 'Abril 2025');
  await page.getByRole('button', { name: 'Mes anterior' }).click();
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  await page.getByRole('button', { name: 'Comienzo del proyecto', exact: true }).click();
  await settle();
  assert.equal(await page.locator('.pl-calhead h2').innerText(), 'Marzo 2025');
  await ev(() => {
    const { ctl } = window.__novaPlan;
    for (let i = 0; i < 6; i++) ctl.add({ name: `Extra ${i}`, duration: 480 });
  });
  await settle();
  const more = page.locator(`.pl-calday[data-day="${D(3)}"] .pl-calmore`);
  assert.match(await more.innerText(), /^\+\d+ más$/);
  await more.click();
  assert.ok((await page.locator('.pl-calpop li').count()) >= 8);
  await shot('mas-tareas');
  await page.locator('.pl-calpop li').filter({ hasText: 'Extra 5' }).getByRole('button').click();
  assert.equal(await ev(() => window.__novaPlan.ctl.activeTask.name), 'Extra 5');
  for (let i = 0; i < 6; i++) await key('Control+z');
  assert.equal(await ev(() => window.__novaPlan.ctl.project.tasks.length), 6);
});

await check('línea de tiempo: vacía ofrece resúmenes e hitos; se agregan barras y llamadas', async () => {
  await view('timeline');
  assert.equal(await page.locator('.pl-tlitem').count(), 0);
  await page.getByRole('button', { name: 'Agregar los resúmenes y los hitos' }).click();
  await settle();
  assert.deepEqual(await page.locator('.pl-tlitem').evaluateAll((els) => els.map((e) => [Number(e.dataset.task), e.dataset.kind]).sort()), [[0, 'bar'], [4, 'milestone']]);
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.selectRow(3);
  });
  await timeline('add');
  await ev(() => window.__novaPlan.ctl.selectRow(5));
  await timeline('callout');
  assert.equal(await page.locator('.pl-tlitem[data-kind="callout"]').count(), 1);
  assert.equal(await page.locator('.pl-tlitem[data-kind="bar"]').count(), 2);
  // la barra de la obra empieza después del resumen y termina en el hito
  const x = await ev(() => {
    const rect = (i) => document.querySelector(`.pl-tlitem[data-task="${i}"] rect`);
    const a = rect(0);
    const b = rect(3);
    return [a.x.baseVal.value + a.width.baseVal.value, b.x.baseVal.value, b.x.baseVal.value + b.width.baseVal.value, document.querySelector('.pl-tlsvg').width.baseVal.value];
  });
  assert.ok(x[1] >= x[0] - 1 && x[2] > x[1] && x[2] <= x[3] - 80, `${x}`);
  assert.match(await page.locator('.pl-tlsvg').evaluate((s) => s.textContent), /03\/03\/2025/);
  await shot('linea-de-tiempo');
});

await check('línea de tiempo: copiar y guardar la imagen, y quitar con Supr', async () => {
  await timeline('copy');
  await page.waitForFunction(async () => (await navigator.clipboard.read()).some((i) => i.types.includes('image/png')));
  assert.match(await page.locator('.pl-msg').innerText(), /copió/);
  const [dl] = await Promise.all([page.waitForEvent('download'), timeline('save')]);
  assert.equal(dl.suggestedFilename(), 'Casa - Línea de tiempo.png');
  const file = path.join(tmp, 'linea.png');
  await dl.saveAs(file);
  const png = fs.readFileSync(file);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const shown = await box(page.locator('.pl-tlsvg'));
  assert.ok(Math.abs(w - (shown.width - 2) * 2) <= 4 && h > 150, `${w}x${h} for ${shown.width}`);
  if (shotsDir) fs.copyFileSync(file, path.join(shotsDir, 'linea-exportada.png'));
  await page.locator('.pl-tlitem[data-task="3"]').focus();
  await key('Delete');
  assert.equal((await task(3)).timeline, undefined);
  await key('Control+z');
  assert.equal((await task(3)).timeline, 'bar');
});

await check('organizador de equipo: una fila por persona y las sin asignar', async () => {
  await view('teamPlanner');
  assert.deepEqual(await page.locator('.pl-planrow').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))), ['Ana', 'Beto', 'Sin asignar']);
  const inRow = (name) => page.getByRole('group', { name, exact: true }).locator('.pl-planblock').evaluateAll((els) => els.map((e) => Number(e.dataset.task)).sort());
  assert.deepEqual([await inRow('Ana'), await inRow('Beto'), await inRow('Sin asignar')], [[1, 5], [3], [2, 4]]);
  // Ana tiene dos tareas a la vez: dos carriles y aviso
  assert.equal(await page.getByRole('group', { name: 'Ana', exact: true }).locator('.pl-planblock.is-over').count(), 2);
  assert.equal(await page.locator('.pl-planover').count(), 1);
  assert.ok((await box(page.getByRole('group', { name: 'Ana', exact: true }))).height > 50);
  await shot('organizador');
});

await check('organizador: arrastrar a otra persona reasigna; a un lado, mueve; Esc lo cancela', async () => {
  const block = (i, name) => page.getByRole('group', { name, exact: true }).locator(`.pl-planblock[data-task="${i}"]`);
  const beto = await box(page.getByRole('group', { name: 'Beto', exact: true }));
  let b = await box(block(5, 'Ana'));
  await drag({ x: b.x + 6, y: b.y + 10 }, { x: b.x + 6, y: beto.y + beto.height / 2 });
  assert.deepEqual(await people(5), ['Beto']);
  assert.equal(await page.locator('.pl-planover').count(), 0);
  await key('Control+z');
  assert.deepEqual(await people(5), ['Ana']);
  // a un lado: los días que se haya movido
  b = await box(block(3, 'Beto'));
  // (the planner draws days three times as wide as the Gantt chart)
  const day = await ev(() => window.__novaPlan.ctl.ppd * 3);
  const before = await ev(() => window.__novaPlan.ctl.sched.tasks[3].start);
  await drag({ x: b.x + 6, y: b.y + 10 }, { x: b.x + 6 + day * 7, y: b.y + 10 });
  assert.equal((await ev(() => window.__novaPlan.ctl.sched.tasks[3].start)) - before, 7 * 1440);
  await key('Control+z');
  b = await box(block(5, 'Ana'));
  await page.mouse.move(b.x + 6, b.y + 10);
  await page.mouse.down();
  await page.mouse.move(b.x + 6, beto.y + 12, { steps: 8 });
  assert.equal(await page.locator('.pl-planrow.is-drop').count(), 1);
  await shot('arrastrando');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settle();
  assert.deepEqual(await people(5), ['Ana']);
});

await check('organizador: las flechas mueven y reasignan; el zoom ensancha los días', async () => {
  await page.getByRole('group', { name: 'Sin asignar' }).locator('.pl-planblock[data-task="2"]').focus();
  await key('ArrowUp');
  assert.deepEqual(await people(2), ['Beto']);
  await key('Control+z');
  assert.deepEqual(await people(2), []);
  const wide = (await box(page.locator('.pl-planblock[data-task="3"]'))).width;
  await tab('Formato');
  await run('plan.zoom.in');
  assert.ok((await box(page.locator('.pl-planblock[data-task="3"]'))).width > wide * 1.2);
  await run('plan.zoom.out');
});

await check('vista dividida: el formulario escribe nombre, duración y avance, y rechaza lo que no vale', async () => {
  await view('gantt');
  await ev(() => window.__novaPlan.ctl.selectCell(3, 'name'));
  await tab('Vista');
  await run('plan.details');
  const form = page.getByRole('form', { name: 'Detalles de la tarea' });
  const box_ = (name) => form.getByRole('textbox', { name, exact: true });
  assert.equal(await box_('Nombre').inputValue(), 'Obra');
  await box_('Nombre').fill('Obra gruesa');
  await box_('Nombre').press('Enter');
  await box_('Duración').fill('6d');
  await box_('Duración').press('Enter');
  await box_('% completado').fill('25');
  await box_('Fin').focus(); // salir de la casilla también escribe
  await settle();
  assert.deepEqual([(await task(3)).name, await text(3, 'duration'), (await task(3)).percent], ['Obra gruesa', '6d', 25]);
  await box_('Duración').fill('mucho');
  await box_('Duración').press('Enter');
  await settle();
  assert.match(await page.locator('.pl-msg').innerText(), /duración/);
  assert.equal(await box_('Duración').inputValue(), '6d');
  await shot('vista-dividida');
});

await check('vista dividida: recursos con sus unidades y predecesoras con tipo y retraso', async () => {
  const form = page.getByRole('form', { name: 'Detalles de la tarea' });
  await form.getByLabel('Añadir recurso').selectOption({ label: 'Ana' });
  await settle();
  assert.deepEqual(await people(3), ['Beto', 'Ana']);
  const units = form.getByRole('textbox', { name: 'Unidades de Ana' });
  await units.fill('50');
  await units.press('Enter');
  await settle();
  assert.equal(await text(3, 'resources'), 'Beto;Ana[50%]');
  await form.getByRole('button', { name: 'Quitar Ana' }).click();
  await settle();
  assert.deepEqual(await people(3), ['Beto']);
  await form.getByLabel('Añadir predecesora').selectOption({ label: '6. Jardín' });
  await settle();
  assert.equal(await text(3, 'predecessors'), '3;6');
  await form.getByLabel('Tipo del vínculo con 6. Jardín').selectOption({ label: 'CC' });
  await settle();
  const lag = form.getByRole('textbox', { name: 'Retraso con 6. Jardín' });
  await lag.fill('2d');
  await lag.press('Enter');
  await settle();
  assert.equal(await text(3, 'predecessors'), '3;6CC+2d');
  await form.getByRole('button', { name: 'Quitar 6. Jardín' }).click();
  await settle();
  assert.equal(await text(3, 'predecessors'), '3');
  await form.getByRole('button', { name: 'Siguiente' }).click();
  await settle();
  assert.equal(await form.getByRole('textbox', { name: 'Nombre', exact: true }).inputValue(), 'Entrega');
});

await check('guardar mientras se escribe en el formulario incluye lo escrito', async () => {
  const form = page.getByRole('form', { name: 'Detalles de la tarea' });
  await form.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Entrega de llaves');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const file = path.join(tmp, 'casa.novaplan');
  await dl.saveAs(file);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.tasks[4].name, 'Entrega de llaves');
  assert.deepEqual(raw.tasks.map((t) => t.timeline ?? null), ['bar', null, null, 'bar', 'bar', 'callout']);
});

await check('inspector: dice qué decide el comienzo y lleva a la predecesora', async () => {
  await ev(() => window.__novaPlan.ctl.selectCell(3, 'name'));
  await tab('Vista');
  await run('plan.inspector');
  const insp = page.getByRole('complementary', { name: 'Inspector de tarea' });
  const driving = insp.locator('li.is-driving');
  assert.equal(await driving.getAttribute('data-factor'), 'link');
  assert.match(await driving.innerText(), /3 «Permisos» \(FC\): permite empezar el 12\/03\/2025/);
  await shot('inspector');
  await driving.getByRole('button', { name: 'Ir a ella' }).click();
  await settle();
  assert.equal(await ev(() => window.__novaPlan.ctl.active), 2);
});

await check('inspector: restricciones, problemas y las acciones que los resuelven', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.selectCell(5, 'name');
    ctl.commitCell(5, 'start', '10/03/2025');
    ctl.commitCell(5, 'deadline', '07/03/2025');
    ctl.commitCell(5, 'resources', 'Ana');
    ctl.commitCell(1, 'start', '10/03/2025');
  });
  await settle();
  const insp = page.getByRole('complementary', { name: 'Inspector de tarea' });
  assert.equal(await insp.locator('li.is-driving').getAttribute('data-factor'), 'constraint');
  assert.deepEqual((await insp.locator('li[data-problem]').evaluateAll((els) => els.map((e) => e.dataset.problem))).sort(), ['deadline', 'overallocated']);
  await shot('problemas');
  await insp.locator('li.is-driving').getByRole('button', { name: 'Quitar la restricción' }).click();
  await settle();
  assert.equal((await task(5)).constraint.type, 'asap');
  assert.equal(await insp.locator('li.is-driving').getAttribute('data-factor'), 'projectStart');
  await insp.getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await insp.count(), 0);
});

await check('la vista dividida y el inspector acompañan a las demás vistas', async () => {
  await view('calendar');
  assert.equal(await page.getByRole('form', { name: 'Detalles de la tarea' }).count(), 1);
  await tab('Vista');
  await run('plan.inspector');
  await page.locator('.pl-calweek > .pl-calbar[data-task="1"]').first().click();
  await settle();
  assert.match(await page.locator('.pl-insname').innerText(), /^2\. Planos/);
  assert.equal(await page.getByRole('form').getByRole('textbox', { name: 'Nombre', exact: true }).inputValue(), 'Planos');
  const col = await box(page.locator('.pl-calendar'));
  const form = await box(page.locator('.pl-details'));
  assert.ok(col.height > 250 && form.y >= col.y + col.height - 1, 'the calendar and the form share the height');
  await shot('calendario-con-detalles');
  await run('plan.details');
  await run('plan.inspector');
  await view('gantt');
});

await shot('final');
await browser.close();
const failed = results.filter((r) => r[0] === 'FAIL');
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
if (errors.length) console.log('\nconsole errors:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed.length || errors.length ? 1 : 0);
