// Nova Plan frente a Project, fase 6: tareas inactivas y periódicas, programar desde el fin, actualizar y reprogramar,
// tablas de costos, horas extra, contornos y disponibilidad, en un navegador real (Edge).
// Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-plan-programming.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-prog-'));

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
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(300);
  }
};

const settle = () => page.waitForTimeout(220);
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
const accept = async () => {
  await dialog().getByRole('button', { name: 'Aceptar' }).click();
  await settle();
};
const text = (i, col) => ev(([i, col]) => window.__novaPlan.text(i, col), [i, col]);
const task = (i) => ev((i) => window.__novaPlan.ctl.project.tasks[i], i);
const sched = (i) => ev((i) => window.__novaPlan.ctl.sched.tasks[i], i);
const select = (...rows) => ev((rows) => rows.forEach((r, k) => window.__novaPlan.ctl.selectRow(r, k ? 'toggle' : 'one')), rows);
const resource = (i) => ev((i) => window.__novaPlan.ctl.project.resources[i], i);

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();
// Diseño (5d, Ana) → Compras (3d) → Obra (10d, Ana); Visita suelta
await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.project = { ...ctl.project, name: 'Casa', start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 };
  for (const [name, days] of [['Diseño', 5], ['Compras', 3], ['Obra', 10], ['Visita', 1]]) ctl.add({ name, duration: days * 480 });
  ctl.commitCell(1, 'predecessors', '1');
  ctl.commitCell(2, 'predecessors', '2');
  ctl.commitCell(0, 'resources', 'Ana');
  ctl.commitCell(2, 'resources', 'Ana');
  ctl.selectCell(0, 'name');
});
await settle();

await check('inactiva: tachada y sin relleno, sus sucesoras pasan por encima y no suma', async () => {
  assert.equal((await text(2, 'start')).slice(0, 10), '13/03/2025');
  await select(1);
  await run('Tarea', 'Esquema', 'plan.task.active');
  assert.equal((await task(1)).inactive, true);
  assert.equal((await text(2, 'start')).slice(0, 10), '10/03/2025', 'Obra follows Diseño');
  assert.ok((await page.locator('.pl-tr[data-row="1"]').getAttribute('class')).includes('is-inactive'));
  const decoration = await page.locator('.pl-tr[data-row="1"] .pl-name .pl-text').evaluate((el) => getComputedStyle(el).textDecorationLine);
  assert.equal(decoration, 'line-through');
  assert.equal(await page.locator('.pl-bar.is-inactive[data-row="1"] .pl-body').evaluate((el) => el.style.fill), 'transparent');
  assert.equal(await page.locator('.pl-bar.is-inactive .pl-progress-handle').count(), 0);
  await shot('inactiva');
});

await check('inactiva: el mismo botón la activa; con avance no se deja', async () => {
  await select(1);
  await run('Tarea', 'Esquema', 'plan.task.active');
  assert.equal((await task(1)).inactive, undefined);
  await ev(() => window.__novaPlan.ctl.commitCell(3, 'percent', '50'));
  await select(3);
  await run('Tarea', 'Esquema', 'plan.task.active');
  assert.equal((await task(3)).inactive, undefined);
  assert.ok(await page.getByText('Las tareas con avance no se pueden desactivar.').isVisible());
  await ev(() => window.__novaPlan.ctl.undo());
});

await check('periódica: el cuadro crea el resumen con una tarea cada lunes y muestra cuántas serán', async () => {
  await select(3);
  await run('Tarea', 'Esquema', 'plan.task.recurring');
  await dialog().getByLabel('Nombre').fill('Reunión');
  await dialog().getByLabel('Duración').fill('1h');
  await dialog().getByLabel('Lunes').check();
  await dialog().getByLabel('Repeticiones').fill('3');
  assert.match(await dialog().getByRole('status').innerText(), /^3 veces, del 03\/03\/2025 al 17\/03\/2025\./);
  await shot('periodica');
  await accept();
  const names = await ev(() => window.__novaPlan.ctl.project.tasks.map((t) => t.name));
  assert.deepEqual(names.slice(3), ['Reunión', 'Reunión 1', 'Reunión 2', 'Reunión 3', 'Visita']);
  assert.equal((await text(5, 'start')).slice(0, 10), '10/03/2025');
  assert.equal(await page.locator('.pl-tr[data-row="3"] .pl-recur').count(), 1);
});

await check('periódica: sobre ella, el mismo comando la cambia y conserva lo hecho', async () => {
  await ev(() => window.__novaPlan.ctl.commitCell(4, 'percent', '100'));
  await select(3);
  await run('Tarea', 'Esquema', 'plan.task.recurring');
  assert.ok(await dialog().getByText('Cambiar la tarea periódica').isVisible());
  assert.equal(await dialog().getByLabel('Nombre').inputValue(), 'Reunión');
  await dialog().getByLabel('Repeticiones').fill('0');
  await accept();
  assert.ok(await dialog().getByRole('alert').isVisible(), 'zero times is refused');
  await dialog().getByLabel('Repeticiones').fill('2');
  await accept();
  assert.equal(await ev(() => window.__novaPlan.ctl.project.tasks.length), 7);
  assert.equal((await task(4)).percent, 100);
});

await check('actualizar el proyecto: avance previsto hasta una fecha y reprogramar lo no hecho', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    while (ctl.project.tasks.length > 4) ctl.undo();
    ctl.selectCell(0, 'name');
  });
  await run('Proyecto', 'Seguimiento', 'plan.project.update');
  await dialog().getByLabel('Fecha', { exact: true }).fill('05/03/2025 17:00');
  await shot('actualizar');
  await accept();
  assert.equal((await task(0)).percent, 60);
  assert.equal((await task(1)).percent, 0);
  await run('Proyecto', 'Seguimiento', 'plan.project.update');
  await dialog().getByLabel('Reprogramar el trabajo no hecho para que empiece después de la fecha').check();
  await dialog().getByLabel('Fecha', { exact: true }).fill('17/03/2025');
  await accept();
  // Diseño is split and its rest moves; the ones that follow go after it; Visita was already done
  assert.equal((await task(0)).splits.length, 1);
  assert.equal((await text(0, 'finish')).slice(0, 10), '18/03/2025');
  assert.equal((await text(1, 'start')).slice(0, 10), '19/03/2025');
  assert.equal((await task(3)).percent, 100);
  await tab('Tarea');
  assert.equal(await page.locator('.pl-bar[data-row="0"]').getAttribute('data-split'), '2');
  await shot('reprogramado');
});

await check('según lo programado: las seleccionadas toman el avance de la fecha de estado', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.undo();
    ctl.undo();
    ctl.setStatusDate(Math.floor(Date.UTC(2025, 2, 4) / 60000) + 1020);
  });
  await select(0);
  await tab('Tarea');
  await page.locator('[data-nv-item="percentMenu"]').click();
  await page.getByRole('menu').getByRole('menuitem', { name: /^Según lo programado/ }).click();
  await settle();
  assert.equal((await task(0)).percent, 40);
});

await check('recurso: tarifas por fechas, tabla B y disponibilidad desde su cuadro', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.undo();
    ctl.undo();
  });
  await tab('Recurso');
  await run('Recurso', 'Vistas de recursos', 'plan.view.resourceSheet');
  await page.getByLabel('Tasa estándar (por hora), Ana').fill('10');
  await page.getByLabel('Tasa estándar (por hora), Ana').press('Enter');
  await page.getByLabel('Tasa de horas extra, Ana').fill('20');
  await page.getByLabel('Tasa de horas extra, Ana').blur();
  await settle();
  await page.getByRole('button', { name: 'Información de Ana' }).click();
  await settle();
  assert.equal(await dialog().getByLabel('Tasa, 1').inputValue(), '10');
  await dialog().getByRole('button', { name: 'Añadir un cambio de tarifa' }).click();
  await dialog().getByLabel('Tasa, 2').fill('12');
  await accept();
  assert.ok(await dialog().getByRole('alert').isVisible(), 'a change without a date is refused');
  await dialog().getByLabel('Se aplica desde, 2').fill('10/03/2025');
  await dialog().getByRole('tab', { name: 'B', exact: true }).click();
  await dialog().getByLabel('Tasa, 1').fill('30');
  await shot('tarifas');
  await dialog().getByRole('tab', { name: 'Disponibilidad' }).click();
  await dialog().getByRole('button', { name: 'Añadir un periodo' }).click();
  await dialog().getByLabel('Hasta, 1').fill('07/03/2025');
  await dialog().getByRole('button', { name: 'Añadir un periodo' }).click();
  await dialog().getByLabel('Desde, 2').fill('10/03/2025');
  await dialog().getByLabel('Unidades (%), 2').fill('50');
  await shot('disponibilidad');
  await accept();
  const r = await resource(0);
  assert.deepEqual([r.rate, r.overtimeRate, r.rates.length, r.availability.length], [10, 20, 2, 2]);
  // Obra works all of Ana's time while only half of it is there
  assert.ok(await page.locator('tr.is-over[data-resource]').count(), 'the sheet marks the over-allocation');
});

await check('asignación: horas extra, contorno y tabla de costos desde la información de la tarea', async () => {
  await ev(() => window.__novaPlan.ctl.setView('gantt'));
  await select(0);
  await run('Tarea', 'Propiedades', 'plan.task.info');
  await dialog().getByRole('tab', { name: 'Recursos y trabajo' }).click();
  await dialog().getByLabel('Horas extra, Ana').fill('8');
  await shot('asignacion');
  await accept();
  let st = await sched(0);
  assert.equal(st.duration, 4 * 480, 'overtime shortens the task');
  assert.equal(st.work, 5 * 480);
  assert.equal(st.cost, 32 * 10 + 8 * 20);
  await select(2);
  await run('Tarea', 'Propiedades', 'plan.task.info');
  await dialog().getByRole('tab', { name: 'Recursos y trabajo' }).click();
  await dialog().getByLabel('Contorno, Ana').selectOption('bell');
  await dialog().getByLabel('Tabla de costos, Ana').selectOption('1');
  await accept();
  st = await sched(2);
  assert.equal(st.duration, 20 * 480, 'the bell contour doubles the length');
  assert.equal(st.work, 10 * 480);
  assert.equal(st.cost, 80 * 30);
  // accepting again without touching anything changes nothing
  const before = JSON.stringify(await task(2));
  await select(2);
  await run('Tarea', 'Propiedades', 'plan.task.info');
  await accept();
  assert.equal(JSON.stringify(await task(2)), before);
});

await check('programar desde el fin: el cuadro del proyecto, las tareas tarde y el comienzo calculado', async () => {
  await run('Proyecto', 'Propiedades', 'plan.project.info');
  await dialog().getByLabel('Programar desde').selectOption('finish');
  await dialog().getByLabel('Fecha de fin').fill('30/05/2025 17:00');
  assert.ok(await dialog().getByLabel('Fecha de comienzo').isDisabled());
  await shot('desde-el-fin');
  await accept();
  assert.equal(await ev(() => window.__novaPlan.ctl.project.fromFinish), true);
  assert.equal((await text(2, 'finish')).slice(0, 10), '30/05/2025');
  // «as soon as possible», as before: from the start that comes out, as in Project
  assert.equal((await text(3, 'start')).slice(0, 10), (await text(0, 'start')).slice(0, 10));
  assert.ok(await page.getByText('Programado desde el fin: 30/05/2025').isVisible());
  await tab('Tarea');
  await run('Tarea', 'Insertar', 'plan.task.add');
  assert.equal(await ev(() => window.__novaPlan.ctl.activeTask.constraint.type), 'alap');
  assert.equal(await ev(() => window.__novaPlan.ctl.sched.tasks[window.__novaPlan.ctl.active].finish === window.__novaPlan.ctl.project.finish), true);
  await shot('gantt-desde-el-fin');
});

await check('inspector: explica la tarea que va desde el fin y la que sigue a una inactiva', async () => {
  await select(3);
  await run('Vista', 'Ventana', 'plan.inspector');
  const panel = page.getByRole('complementary', { name: 'Inspector de tarea' });
  assert.equal(await panel.locator('li.is-driving').getAttribute('data-factor'), 'projectFinish');
  await run('Proyecto', 'Propiedades', 'plan.project.info');
  await dialog().getByLabel('Programar desde').selectOption('start');
  await accept();
  await select(1);
  await run('Tarea', 'Esquema', 'plan.task.active');
  assert.match(await panel.innerText(), /Tarea inactiva/);
  await select(2);
  await settle();
  assert.match(await panel.innerText(), /Predecesora 2 «Compras», inactiva/);
  await shot('inspector');
  await run('Vista', 'Ventana', 'plan.inspector');
});

await check('las demás vistas: la inactiva queda marcada en el calendario y fuera del organizador', async () => {
  await tab('Vista');
  await run('Vista', 'Vistas', 'plan.view.calendar');
  assert.ok((await page.locator('.pl-calweek > .pl-calbar.is-inactive').count()) >= 1);
  await run('Vista', 'Vistas', 'plan.view.teamPlanner');
  assert.equal(await page.locator('.pl-planblock[data-task="1"]').count(), 0);
  await run('Vista', 'Vistas', 'plan.view.network');
  assert.equal(await page.locator('.pl-netnode.is-inactive').count(), 1);
  await run('Vista', 'Vistas', 'plan.view.gantt');
});

await check('guardar y abrir conserva todo; el XML de Project va y vuelve con la misma programación', async () => {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const file = path.join(tmp, 'casa.novaplan');
  await saved.saveAs(file);
  const p = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(p.tasks[1].inactive, true);
  assert.equal(p.tasks[0].assignments[0].overtime, 480);
  assert.equal(p.tasks[2].assignments[0].contour, 'bell');
  assert.equal(p.resources[0].availability.length, 2);
  await tab('Proyecto');
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Exportar a Microsoft Project (XML)…' }).click()]);
  const xmlFile = path.join(tmp, dl.suggestedFilename());
  await dl.saveAs(xmlFile);
  const xml = fs.readFileSync(xmlFile, 'utf8');
  for (const piece of ['<Active>0</Active>', '<RemainingOvertimeWork>PT8H0M0S</RemainingOvertimeWork>', '<WorkContour>6</WorkContour>', '<CostRateTable>1</CostRateTable>', '<AvailabilityPeriod>', '<Rates>']) assert.ok(xml.includes(piece), piece);
  // and it comes back with the same schedule
  const signature = () => ev(() => JSON.stringify(window.__novaPlan.ctl.sched.tasks.map((t) => [t.start, t.finish, Math.round(t.work), Math.round(t.cost * 100), t.inactive])));
  const before = await signature();
  await ev(() => window.__novaPlan.ctl.reset());
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importar de Microsoft Project (XML)…' }).click()]);
  await chooser.setFiles(xmlFile);
  await page.waitForFunction(() => window.__novaPlan.ctl.project.tasks.length > 0);
  await settle();
  assert.equal(await signature(), before);
  await shot('importado');
  await tab('Tarea');
});

await check('en inglés los cuadros nuevos no dejan texto en español', async () => {
  await ev(() => window.__novaSettings.set('locale', 'en'));
  await ev(() => window.__novaPlan.ctl.selectCell(0, 'name'));
  await settle();
  await run('Project', 'Tracking', 'plan.project.update');
  assert.match(await dialog().innerText(), /Update project[\s\S]*Reschedule the work not done/);
  await dialog().getByRole('button', { name: 'Cancel' }).click();
  await settle();
  await run('Task', 'Outline', 'plan.task.recurring');
  assert.doesNotMatch(await dialog().innerText(), /Se repite|Terminar|Aceptar/);
  await shot('ingles');
  await dialog().getByRole('button', { name: 'Cancel' }).click();
});

await shot('final');
if (errors.length) results.push(['FAIL', 'sin errores en la consola', errors.slice(0, 5).join(' | ')]);
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones correctas`);
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
