// Nova Plan frente a Project, fase 4: el aspecto del Gantt (estilos, textos, cuadrícula, escala de tiempo y zoom, Gantt
// de seguimiento y línea de progreso), en un navegador real (Edge). Necesita `pnpm dev` en :1420.
// Uso: node scripts/e2e-plan-chart.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=plan';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-chart-'));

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
    await page.waitForTimeout(300);
  }
};

const settle = () => page.waitForTimeout(180);
const ev = (fn, arg) => page.evaluate(fn, arg);
const tab = (n) => page.getByRole('tab', { name: n, exact: true }).click();
const run = async (command) => {
  await page.locator(`[data-nv-item="${command}"]`).click();
  await settle();
};
const dialog = () => page.getByRole('dialog');
const accept = async () => {
  await dialog().getByRole('button', { name: 'Aceptar', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await settle();
};
const field = (label) => dialog().getByLabel(label, { exact: true });
const bar = (row) => page.locator(`.pl-bar[data-row="${row}"]`);
const style = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop);
const labels = (row) => bar(row).locator('.pl-label').allTextContents();
const cell = (row, name) => page.getByRole('gridcell', { name: `${name}, fila ${row + 1}`, exact: true });
const rowNumber = (row) => page.locator(`#pl-row-${row} .pl-id`);
const box = (loc) => loc.boundingBox();
const head = () => page.locator('.pl-head .pl-htext').allTextContents();
const ppd = () => ev(() => window.__novaPlan.ctl.ppd);
const save = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const file = path.join(tmp, `p-${++step}.novaplan`);
  await dl.saveAs(file);
  return file;
};

await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('.pl-app');
await page.screenshot();
// A summary with three linked tasks, a milestone and a loose task with slack
await ev(() => {
  const { ctl } = window.__novaPlan;
  ctl.project = { ...ctl.project, name: 'Obra', start: Math.floor(Date.UTC(2025, 2, 3) / 60000) + 480 };
  for (const [name, days] of [['Fase', 1], ['Planos', 4], ['Permisos', 5], ['Obra gruesa', 8], ['Entrega', 0], ['Jardín', 2]]) ctl.add({ name, duration: days * 480 });
  for (const i of [1, 2, 3]) {
    ctl.select(i);
    ctl.shift(1);
  }
  ctl.commitCell(2, 'predecessors', '2');
  ctl.commitCell(3, 'predecessors', '3');
  ctl.commitCell(4, 'predecessors', '4');
  ctl.commitCell(1, 'resources', 'Ana');
  ctl.selectCell(0, 'name');
});
await settle();

await check('estilos de barra: color, forma y relleno por clase; las críticas conservan el suyo', async () => {
  await tab('Formato');
  await run('plan.gantt.bars');
  await field('Tarea: color propio').check();
  await field('Tarea: color').fill('#2e9e44');
  await field('Tarea: Forma').selectOption('square');
  await field('Hito: color propio').check();
  await field('Hito: color').fill('#8000ff');
  await field('Resumen: Relleno').selectOption('stripes');
  await shot('estilos-de-barra');
  await accept();
  // la tarea sin camino crítico toma el color; las críticas siguen en rojo
  assert.equal(await style(bar(5).locator('.pl-body'), 'fill'), 'rgb(46, 158, 68)');
  assert.equal(await bar(5).locator('.pl-body').getAttribute('rx'), '0');
  assert.equal(await style(bar(1).locator('.pl-body'), 'fill'), 'rgb(224, 84, 95)');
  assert.equal(await style(bar(4).locator('.pl-milestone'), 'fill'), 'rgb(128, 0, 255)');
  assert.match(await style(bar(0).locator('.pl-summary').first(), 'fill'), /url\(.*pl-pat-/);
  assert.equal(await page.locator('svg.pl-svg pattern').count() > 0, true);
});

await check('texto en las barras: a la izquierda, dentro y a la derecha', async () => {
  await run('plan.gantt.bars');
  await field('Tarea: Izquierda').selectOption('start');
  await field('Tarea: Dentro').selectOption('duration');
  await field('Tarea: Derecha').selectOption('resources');
  await accept();
  assert.deepEqual(await labels(1), ['03/03/2025', '4d', 'Ana']);
  const left = await box(bar(1).locator('.pl-label-left'));
  const body = await box(bar(1).locator('.pl-body'));
  const chart = await box(page.locator('.pl-chart'));
  assert.ok(left.x + left.width <= body.x, 'the date is left of the bar');
  assert.ok(left.x >= chart.x - 0.5, 'and not cut by the edge of the chart');
  assert.deepEqual(await labels(0), ['Fase']);
  await shot('texto-en-barras');
});

await check('estilos de texto para clases de tarea', async () => {
  await run('plan.gantt.text');
  await field('Resúmenes: Cursiva').selectOption('yes');
  await field('Hitos, Texto: color propio').check();
  await field('Hitos, Texto: color').fill('#0050a0');
  await accept();
  assert.equal(await style(cell(0, 'Nombre de la tarea').locator('.pl-text'), 'fontStyle'), 'italic');
  assert.equal(await style(cell(4, 'Nombre de la tarea').locator('.pl-text'), 'color'), 'rgb(0, 80, 160)');
});

await check('formato de las tareas seleccionadas: Ctrl+B, Ctrl+I, color y fondo, en un paso que se deshace', async () => {
  await cell(5, 'Nombre de la tarea').click();
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+i');
  await settle();
  const text = cell(5, 'Nombre de la tarea').locator('.pl-text');
  assert.deepEqual([await style(text, 'fontWeight'), await style(text, 'fontStyle')], ['700', 'italic']);
  await run('plan.format.task');
  await field('Barra: color propio').check();
  await field('Barra: color').fill('#ff8800');
  await field('Tarea, Fondo: color propio').check();
  await field('Tarea, Fondo: color').fill('#fff2ab');
  await accept();
  assert.equal(await style(bar(5).locator('.pl-body'), 'fill'), 'rgb(255, 136, 0)');
  await cell(1, 'Nombre de la tarea').click();
  assert.equal(await style(cell(5, 'Duración'), 'backgroundColor'), 'rgb(255, 242, 171)');
  await shot('formato');
  await page.keyboard.press('Control+z');
  await settle();
  assert.equal(await style(bar(5).locator('.pl-body'), 'fill'), 'rgb(46, 158, 68)');
  await page.keyboard.press('Control+y');
  await settle();
  // el menú de la barra ofrece el formato
  await bar(5).locator('.pl-body').click({ button: 'right' });
  assert.equal(await page.getByRole('menuitem', { name: /^Formato de la tarea/ }).count(), 1);
  await page.keyboard.press('Escape');
});

await check('cuadrícula: quitar líneas y flechas, y marcar el comienzo y el fin del proyecto', async () => {
  const count = async () => [await page.locator('.pl-grid').count() > 0, await page.locator('.pl-arrow').count(), await page.locator('.pl-pstart').count(), await page.locator('.pl-pfinish').count()];
  assert.deepEqual(await count(), [true, 3, 0, 0]);
  await run('plan.gantt.grid');
  await field('Líneas de las fechas').uncheck();
  await field('Flechas de los vínculos').uncheck();
  await field('Comienzo del proyecto').check();
  await field('Fin del proyecto').check();
  await accept();
  assert.deepEqual(await count(), [false, 0, 1, 1]);
  await run('plan.gantt.grid');
  await dialog().getByRole('button', { name: 'Restablecer' }).click();
  await accept();
  assert.deepEqual(await count(), [true, 3, 0, 0]);
});

await check('escala de tiempo: tres niveles con sus unidades y formatos, o según el zoom', async () => {
  await run('plan.gantt.timescale');
  await field('Elegir las marcas según el zoom').uncheck();
  await dialog().getByLabel('Niveles', { exact: true }).first().selectOption('3');
  await field('Nivel superior: Unidades').selectOption('quarter');
  await field('Nivel superior: Formato').selectOption('q yyyy');
  await field('Nivel intermedio: Unidades').selectOption('month');
  await field('Nivel intermedio: Formato').selectOption('mmmm');
  await field('Nivel inferior: Unidades').selectOption('week');
  await field('Nivel inferior: Formato').selectOption('week');
  await shot('escala');
  await accept();
  const marks = await head();
  for (const m of ['T1 2025', 'marzo', 'S10', 'S11']) assert.ok(marks.includes(m), `${m} in ${marks.slice(0, 12)}`);
  assert.equal(await page.locator('.pl-head > g').count(), 3);
  await shot('tres-niveles');
  await run('plan.gantt.timescale');
  await field('Elegir las marcas según el zoom').check();
  await accept();
  assert.equal(await page.locator('.pl-head > g').count(), 2);
});

await check('zoom con Ctrl y la rueda: el punto bajo el ratón no se mueve y las marcas cambian', async () => {
  await ev(() => window.__novaPlan.ctl.setScale('week'));
  await settle();
  const before = await box(bar(3).locator('.pl-body'));
  await page.mouse.move(before.x, before.y + 5);
  const p0 = await ppd();
  await page.keyboard.down('Control');
  for (let i = 0; i < 5; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(80);
  }
  await page.keyboard.up('Control');
  await settle();
  assert.ok((await ppd()) > p0 * 2, `ppd ${await ppd()}`);
  const after = await box(bar(3).locator('.pl-body'));
  assert.ok(Math.abs(after.x - before.x) < 3, `moved ${after.x - before.x} px`);
  assert.ok(after.width > before.width * 2);
  assert.equal(await ev(() => window.__novaPlan.ctl.scale), 'day');
  assert.ok((await head()).some((m) => m === 'L'), 'day letters');
  await shot('zoom');
});

await check('ver el proyecto entero y las tareas seleccionadas', async () => {
  const visible = (loc) => loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const t = document.querySelector('.pl-table').getBoundingClientRect();
    return r.left >= t.right - 1 && r.right <= document.querySelector('.pl-scroller').getBoundingClientRect().right + 1;
  });
  await run('plan.zoom.in');
  await run('plan.zoom.in');
  await run('plan.zoom.in');
  await run('plan.zoom.project');
  for (const row of [1, 3]) assert.ok(await visible(bar(row).locator('.pl-body')), `bar ${row}`);
  assert.ok(await visible(bar(4).locator('.pl-milestone')), 'the milestone at the end');
  const span = (await box(bar(0).locator('.pl-summary').first())).width;
  assert.ok(span > 500, `the project fills the chart (${span})`);
  await rowNumber(1).click();
  await run('plan.zoom.selection');
  assert.ok(await visible(bar(1).locator('.pl-body')));
  assert.ok((await box(bar(1).locator('.pl-body'))).width > 700);
  await run('plan.zoom.out');
  await ev(() => window.__novaPlan.ctl.setScale('day'));
  await settle();
});

await check('Gantt de seguimiento: la línea base debajo de cada tarea, y el aviso si no hay', async () => {
  await run('plan.gantt.tracking');
  assert.match(await page.locator('.pl-msg').innerText(), /línea base/);
  await ev(() => {
    const { ctl } = window.__novaPlan;
    ctl.setGantt({ labels: {} });
    ctl.saveBaseline(0);
    ctl.commitCell(1, 'duration', '6d');
    ctl.patch(1, { percent: 50 });
    ctl.say('');
  });
  await settle();
  const now = await box(bar(1).locator('.pl-body'));
  const base = await box(bar(1).locator('.pl-baseline'));
  assert.ok(base.y >= now.y + now.height, 'the baseline is under the current bar');
  assert.ok(now.width > base.width + 20, 'and shorter than the task that slipped');
  assert.ok(base.height >= 7);
  assert.deepEqual(await labels(1), ['50 %']);
  assert.equal(await page.locator('.pl-baseline-milestone').count(), 1);
  assert.equal(await bar(0).locator('.pl-baseline').count(), 1, 'the summary has its own');
  await shot('seguimiento');
  await run('plan.gantt.tracking');
  assert.ok((await box(bar(1).locator('.pl-baseline'))).height < 4);
});

await check('línea de progreso a la fecha de estado: se aparta donde hay atraso o adelanto', async () => {
  await ev(() => {
    const { ctl } = window.__novaPlan;
    // a la tarde del viernes 7: Planos a medias, Permisos sin empezar y debería haberlo hecho
    ctl.setStatusDate(Math.floor(Date.UTC(2025, 2, 13) / 60000) + 1020);
  });
  await page.locator('[data-nv-item="progressMenu"]').click();
  await page.getByRole('menuitemcheckbox', { name: 'Línea de progreso a la fecha de estado' }).or(page.getByRole('menuitem', { name: 'Línea de progreso a la fecha de estado' })).first().click();
  await settle();
  const line = page.locator('[data-testid="progressline"]');
  assert.equal(await line.count(), 1);
  const found = await ev(() => {
    const status = document.querySelector('[data-testid="status"]').x1.baseVal.value;
    const points = document.querySelector('[data-testid="progressline"]').getAttribute('d').match(/-?[\d.]+,-?[\d.]+/g).map((p) => p.split(',').map(Number));
    const rowMid = (i) => i * 28 + 14;
    const at = (i) => points.find((p) => p[1] === rowMid(i))?.[0] ?? null;
    const bar = (i) => document.querySelector(`.pl-bar[data-row="${i}"] .pl-body`).x.baseVal.value;
    const done = document.querySelector('.pl-bar[data-row="1"] .pl-progress');
    return { status, one: at(1), two: at(2), five: at(5), summary: at(0), start2: bar(2), reached: done.x.baseVal.value + done.width.baseVal.value };
  });
  assert.equal(found.summary, null, 'summaries are not on the line');
  assert.ok(found.one !== null && Math.abs(found.one - found.reached) < 0.5 && found.one < found.status, 'Planos: where its progress reaches, behind');
  assert.ok(found.two !== null && Math.abs(found.two - found.start2) < 0.5, 'Permisos: late, at its start');
  assert.ok(found.five !== null && found.five < found.status, 'Jardín: should have started');
  await shot('progreso');
});

await check('holgura detrás de la barra de las tareas que pueden retrasarse', async () => {
  assert.equal(await page.locator('.pl-slack').count(), 0);
  await run('plan.gantt.slack');
  assert.equal(await bar(5).locator('.pl-slack').count(), 1);
  assert.equal(await bar(3).locator('.pl-slack').count(), 0);
  const s = await box(bar(5).locator('.pl-slack'));
  const b = await box(bar(5).locator('.pl-body'));
  assert.ok(Math.abs(s.x - (b.x + b.width)) < 1.5 && s.width > 50, 'it starts where the bar ends');
  await shot('holgura');
});

await check('el aspecto se guarda en el archivo y vuelve al abrirlo', async () => {
  const file = await save();
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.layout.gantt.bars.task.color, '#2e9e44');
  assert.equal(raw.layout.gantt.progressLine, 'status');
  assert.equal(raw.tasks[5].format.bar, '#ff8800');
  await ev(() => window.__novaPlan.ctl.reset());
  await settle();
  const asked = page.waitForEvent('filechooser');
  await settle();
  await page.keyboard.press('Control+O');
  await (await asked).setFiles(file);
  await page.waitForFunction(() => window.__novaPlan.ctl.project.tasks.length === 6);
  await ev(() => window.__novaPlan.ctl.setScale('week'));
  await settle();
  assert.equal(await style(bar(5).locator('.pl-body'), 'fill'), 'rgb(255, 136, 0)');
  assert.equal(await page.locator('[data-testid="progressline"]').count(), 1);
  assert.equal(await bar(5).locator('.pl-slack').count(), 1);
});

await check('al imprimir salen los colores, los textos, las líneas y los niveles', async () => {
  await ev(() => window.__novaPlan.ctl.setGantt({ timescale: [{ unit: 'year', count: 1, format: 'yyyy' }, { unit: 'month', count: 1, format: 'mmmm' }, { unit: 'week', count: 1, format: 'd' }], labels: { task: { left: 'start', right: 'resources' } } }));
  await settle();
  await tab('Tarea');
  await page.keyboard.press('Control+p');
  await page.waitForSelector('iframe[srcdoc]', { state: 'attached' });
  const html = await page.locator('iframe[srcdoc]').getAttribute('srcdoc');
  const paper = await ctx.newPage();
  await paper.setViewportSize({ width: 1100, height: 750 });
  await paper.setContent(html);
  const found = await paper.evaluate(() => {
    const body = document.querySelector('#pl-print-chart');
    const fill = (sel) => getComputedStyle(body.querySelector(sel)).fill;
    const cell = [...document.querySelectorAll('.c')].find((c) => c.textContent === 'Jardín');
    return {
      task: fill('.pl-bar[data-row="5"] .pl-body'),
      summary: fill('.pl-bar[data-row="0"] .pl-summary'),
      cell: [getComputedStyle(cell).backgroundColor, getComputedStyle(cell).fontStyle],
      line: !!body.querySelector('.pl-progressline'),
      slack: !!body.querySelector('.pl-slack'),
      head: [...document.querySelector('.chart svg').querySelectorAll('text')].map((t) => t.textContent),
      labels: [...body.querySelectorAll('.pl-bar[data-row="1"] .pl-label')].map((t) => t.textContent),
    };
  });
  assert.equal(found.task, 'rgb(255, 136, 0)');
  assert.match(found.summary, /url\(.*pl-pat-/);
  assert.deepEqual(found.cell, ['rgb(255, 242, 171)', 'italic']);
  assert.ok(found.line && found.slack);
  for (const m of ['2025', 'marzo']) assert.ok(found.head.includes(m), m);
  assert.deepEqual(found.labels, ['03/03/2025', 'Ana']);
  await shot('impreso', paper.locator('section.sheet').first());
  await paper.close();
});

await shot('final');
await browser.close();
const failed = results.filter((r) => r[0] === 'FAIL');
for (const r of results) console.log(r[0].padEnd(4), r[1], r[2] ? `\n     ${r[2]}` : '');
if (errors.length) console.log('\nconsole errors:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed.length || errors.length ? 1 : 0);
