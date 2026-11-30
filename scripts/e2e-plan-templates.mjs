// Nova Plan frente a Project, fase 8: los proyectos de partida (al abrir una ventana nueva y desde «Archivo»), usar un
// proyecto como partida y las palabras de Plan en inglés, en un navegador real (Edge).
// Necesita `pnpm dev` en :1420. Uso: node scripts/e2e-plan-templates.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-templates-'));

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const errors = [];
const asked = [];
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
  p.on('dialog', (d) => (asked.push(d.message()), void d.accept()));
};
ctx.on('page', watch);
let page = await ctx.newPage();

let step = 0;
const shot = async (name, of = page) => {
  if (shotsDir) await of.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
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

const settle = () => page.waitForTimeout(350);
const ev = (fn, arg) => page.evaluate(fn, arg);
const open = async (url = URL) => {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 90000 });
  await page.waitForSelector('.pl-app');
  await settle();
};
const welcome = () => page.getByTestId('welcome');
const dialog = () => page.getByRole('dialog').last();
const card = (scope, id) => scope.locator(`[data-template="${id}"]`);
const state = () =>
  ev(() => {
    const { ctl, text } = window.__novaPlan;
    const p = ctl.project;
    return {
      name: p.name,
      tasks: p.tasks.length,
      resources: p.resources.length,
      dirty: ctl.dirty,
      fileName: ctl.fileName,
      first: p.tasks.length ? [text(0, 'name'), text(0, 'start'), text(0, 'finish')] : null,
      start: ctl.sched?.start,
      finish: ctl.sched?.finish,
      fromFinish: !!p.fromFinish,
      percent: p.tasks.map((t) => t.percent),
      baselines: p.baselines.filter(Boolean).length,
    };
  });
const day = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 60000);
const dayOfTime = (t) => Math.floor(t / 1440) * 1440;
/** An entry of the File tab. */
const file = async (entry) => {
  await page.mouse.move(5, 700);
  await page.locator('.nv-tab--file').click();
  await page.locator('.nv-backstage').getByRole('button', { name: entry, exact: true }).click();
  await settle();
};

await open();

await check('una ventana nueva ofrece las plantillas, cada una con su dibujo', async () => {
  await welcome().waitFor();
  assert.equal(await welcome().locator('[data-template]').count(), 7);
  assert.equal(await card(welcome(), 'blank').getAttribute('aria-pressed'), 'true');
  assert.ok((await card(welcome(), 'construction').locator('svg rect').count()) > 15);
  assert.match(await welcome().getByTestId('template-summary').innerText(), /Sin tareas/);
  await shot('al-empezar');
});

await check('al elegir una se ve qué trae, y una fecha mal escrita no crea nada', async () => {
  await card(welcome(), 'construction').click();
  assert.match(await welcome().getByTestId('template-summary').innerText(), /26 tareas · 8 recursos · \d+ días laborables/);
  await welcome().getByRole('textbox', { name: 'Comienza el' }).fill('31/02/x');
  await welcome().getByRole('button', { name: 'Crear proyecto' }).click();
  assert.match(await welcome().getByRole('alert').innerText(), /Escribe la fecha/);
  assert.equal((await state()).tasks, 0);
  await shot('construccion-elegida');
});

await check('crear: el proyecto empieza el día escrito, con su nombre, y no pide guardar', async () => {
  await welcome().getByRole('textbox', { name: 'Comienza el' }).fill('05/04/2027');
  await welcome().getByRole('textbox', { name: 'Nombre del proyecto' }).fill('Casa de campo');
  await welcome().getByRole('button', { name: 'Crear proyecto' }).click();
  await settle();
  const s = await state();
  assert.deepEqual([s.name, s.tasks, s.resources, s.dirty, s.fileName], ['Casa de campo', 26, 8, false, null]);
  assert.equal(dayOfTime(s.start), day(2027, 4, 5));
  assert.equal(await welcome().count(), 0);
  assert.equal(await ev(() => window.__novaPlan.ctl.sched.warnings.length + window.__novaPlan.ctl.sched.overallocations.length), 0);
  await shot('construccion-creada');
});

await check('la × cierra el ofrecimiento y deja el proyecto vacío para escribir', async () => {
  await open();
  await welcome().getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await welcome().count(), 0);
  await ev(() => window.__novaPlan.ctl.selectCell(0, 'name'));
  await page.locator('.pl-table').focus();
  await page.keyboard.type('Primera');
  await page.keyboard.press('Enter');
  await settle();
  assert.equal((await state()).first[0], 'Primera');
});

await check('desde «Archivo», con algo escrito, la plantilla abre otra ventana y esta se queda como estaba', async () => {
  await file('Nuevo desde plantilla…');
  await card(dialog(), 'software').click();
  await dialog().getByRole('textbox', { name: 'Comienza el' }).fill('07/06/2027');
  await dialog().getByRole('textbox', { name: 'Nombre del proyecto' }).fill('Portal & Co');
  await shot('desde-archivo');
  const [other] = await Promise.all([ctx.waitForEvent('page'), dialog().getByRole('button', { name: 'Crear proyecto' }).click()]);
  // the new window has no opener to share its storage settings from: it reads the same ones
  await other.waitForSelector('.pl-app');
  await other.waitForFunction(() => window.__novaPlan?.ctl.project.tasks.length > 0);
  const made = await other.evaluate(() => ({ name: window.__novaPlan.ctl.project.name, tasks: window.__novaPlan.ctl.project.tasks.length, start: window.__novaPlan.ctl.sched.start, welcome: window.__novaPlan.ctl.welcome }));
  assert.deepEqual([made.name, made.tasks, dayOfTime(made.start), made.welcome], ['Portal & Co', 31, day(2027, 6, 7), false]);
  await other.waitForTimeout(500);
  await shot('otra-ventana', other);
  await other.close();
  assert.deepEqual([(await state()).tasks, (await state()).first[0]], [1, 'Primera']);
});

await check('el evento se programa hacia atrás: termina en su fecha y la barra de estado lo dice', async () => {
  await open();
  await card(welcome(), 'event').click();
  await welcome().getByRole('textbox', { name: 'Termina el' }).fill('17/09/2027');
  await welcome().getByRole('button', { name: 'Crear proyecto' }).click();
  await settle();
  const s = await state();
  assert.equal(s.fromFinish, true);
  assert.equal(dayOfTime(s.finish), day(2027, 9, 17));
  await page.getByText('Programado desde el fin: 17/09/2027').waitFor();
  await shot('evento');
});

await check('las demás plantillas se abren y se calculan sin avisos', async () => {
  for (const [id, tasks] of [['simple', 15], ['marketing', 20], ['move', 16], ['blank', 0]]) {
    await open();
    await card(welcome(), id).dblclick();
    await settle();
    const s = await state();
    assert.equal(s.tasks, tasks, id);
    if (tasks) assert.equal(await ev(() => window.__novaPlan.ctl.sched.warnings.length + window.__novaPlan.ctl.sched.overallocations.length), 0, id);
    await shot(`plantilla-${id}`);
  }
});

await check('usar un proyecto como partida: otra fecha, sin avance ni línea base', async () => {
  await open();
  // a project with progress and a baseline, saved to a file
  const text = await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.add({ name: 'Excavar', duration: 960 });
    ctl.add({ name: 'Cimentar', duration: 960 });
    ctl.commit({ ...ctl.project, name: 'Obra anterior', start: Math.floor(Date.UTC(2025, 2, 6) / 60000) + 480 });
    ctl.commitCell(1, 'predecessors', '1');
    ctl.commitCell(0, 'resources', 'Ana');
    ctl.saveBaseline(0);
    ctl.commitCell(0, 'percent', '100');
    return JSON.stringify({ ...ctl.project, format: 'novaplan', version: 2 });
  });
  const source = path.join(tmp, 'anterior.novaplan');
  fs.writeFileSync(source, text);
  await open();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), welcome().getByRole('button', { name: 'Usar un proyecto como partida…' }).click()]);
  await page.waitForTimeout(200);
  await chooser.setFiles(source);
  await dialog().getByText('«anterior.novaplan». Tareas: 2. Recursos: 1.').waitFor();
  // offered on a Thursday, as the one it comes from
  const offered = await dialog().getByRole('textbox', { name: 'Comienza el' }).inputValue();
  const [d, m, y] = offered.split('/').map(Number);
  assert.equal(new Date(Date.UTC(y, m - 1, d)).getUTCDay(), 4, offered);
  await dialog().getByRole('textbox', { name: 'Comienza el' }).fill('04/03/2027');
  await dialog().getByRole('textbox', { name: 'Nombre del proyecto' }).fill('Obra nueva');
  await shot('como-partida');
  await dialog().getByRole('button', { name: 'Crear proyecto' }).click();
  await settle();
  const s = await state();
  assert.deepEqual([s.name, s.tasks, s.resources, s.percent, s.baselines, s.fileName], ['Obra nueva', 2, 1, [0, 0], 0, null]);
  assert.equal(dayOfTime(s.start), day(2027, 3, 4));
  assert.equal(fs.readFileSync(source, 'utf8'), text);
  await shot('partida-creada');
});

await check('con cambios sin guardar pregunta antes de reemplazarlos', async () => {
  await ev(() => window.__novaPlan.ctl.add({ name: 'Sin guardar', duration: 480 }));
  asked.length = 0;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), file('Usar un proyecto como partida…')]);
  await page.waitForTimeout(200);
  await chooser.setFiles(path.join(tmp, 'anterior.novaplan'));
  await dialog().getByRole('checkbox', { name: 'Conservar los recursos y sus asignaciones' }).uncheck();
  await dialog().getByRole('button', { name: 'Crear proyecto' }).click();
  await settle();
  assert.match(asked.join(), /cambios sin guardar/);
  const s = await state();
  assert.deepEqual([s.tasks, s.resources, s.dirty], [2, 0, false]);
});

await check('en una ventana estrecha el ofrecimiento cabe y se desplaza', async () => {
  await page.setViewportSize({ width: 700, height: 560 });
  await open();
  const box = await welcome().boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 700 && box.y + box.height <= 560, JSON.stringify(box));
  assert.ok(await welcome().evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth + 1));
  await shot('estrecha');
  await page.setViewportSize({ width: 1600, height: 900 });
});

await check('«No mostrar al empezar» se recuerda', async () => {
  await open();
  await welcome().getByRole('checkbox', { name: 'No mostrar al empezar' }).check();
  await open();
  assert.equal(await welcome().count(), 0);
  await file('Nuevo desde plantilla…');
  assert.equal(await dialog().locator('[data-template]').count(), 7);
  await page.keyboard.press('Escape');
  await ev(() => localStorage.removeItem('nova.plan.welcome'));
});

await check('en inglés: plantillas, textos del proyecto y «Duration», «Start» y «Finish» en la tabla', async () => {
  await open();
  await ev(() => window.__novaSettings.set('locale', 'en'));
  await open();
  const spanish = /Plantilla|Proyecto|Comienza|Crear|Tareas|Sin tareas|Cerrar|Obra|Mudanza|Recursos|Duración/;
  await welcome().waitFor();
  assert.doesNotMatch(await welcome().innerText(), spanish);
  await card(welcome(), 'move').click();
  assert.doesNotMatch(await welcome().innerText(), spanish);
  await shot('ingles-al-empezar');
  await welcome().getByRole('button', { name: 'Create project' }).click();
  await settle();
  assert.deepEqual([(await state()).name, (await state()).first[0]], ['Office move', 'Preparation']);
  const heads = await page.locator('.pl-table [role="columnheader"]').allInnerTexts();
  for (const word of ['Duration', 'Start', 'Finish']) assert.ok(heads.some((h) => h.trim() === word), `${word} en ${heads.join(' | ')}`);
  assert.ok(!heads.some((h) => /^(Time|End)$/.test(h.trim())), heads.join(' | '));
  await shot('ingles-proyecto');
  await ev(() => window.__novaSettings.set('locale', 'es'));
});

await check('con el tema oscuro el ofrecimiento se lee', async () => {
  await ev(() => localStorage.setItem('suitenova.theme', JSON.stringify('black')));
  await open();
  await welcome().waitFor();
  await card(welcome(), 'software').click();
  await shot('tema-negro');
  await ev(() => localStorage.removeItem('suitenova.theme'));
});

await check('sin errores en la consola', async () => assert.deepEqual(errors, []));

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
for (const r of results) console.log(r[0] === 'ok' ? 'ok  ' : 'FAIL', r[1], r[2] ? `\n     ${r[2]}` : '');
const good = results.filter((r) => r[0] === 'ok').length;
console.log(`${good}/${results.length} comprobaciones correctas`);
process.exit(good === results.length ? 0 : 1);
