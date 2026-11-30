// Checks Nova Plan in the COMPILED desktop app (Tauri + WebView2): a project opened from outside, the previews and the
// picture under the content security policy of the app, saving into the same file, asking before closing while a cell is
// being typed, and the starting projects in their own window. It does not use the file dialogs of Windows, does not print
// and does not touch the clipboard. The app runs with its own WebView2 profile. Windows appear on screen while it runs.
// Windows only. Build first: pnpm tauri build --no-bundle   Usage: node scripts/e2e-plan-native.mjs [--exe path] [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const shotsDir = arg('--shots');
const exe = arg('--exe') ?? path.resolve('apps/suite/src-tauri/target/release/suitenova.exe');
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
assert.ok(fs.existsSync(exe), `no existe ${exe}: compila con pnpm tauri build --no-bundle`);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-plan-'));

// ---- a small project, written as the program writes it
const day = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 60000);
const task = (id, name, outline, duration, links = [], assignments = []) => ({
  id, name, outline, duration, elapsed: false, type: 'units', effortDriven: false, work: null, constraint: { type: 'asap', date: null }, deadline: null, manual: false, manualStart: null, manualFinish: null,
  percent: 0, links, assignments, fixedCost: 0, fixedCostAccrual: 'prorated', actualStart: null, actualFinish: null, actualWork: null, actualCost: null, calendar: null, splits: [], notes: '', custom: {},
});
const after = (id) => [{ task: id, type: 'FS', lag: 0 }];
const file = path.join(dir, 'obra ñandú.novaplan');
fs.writeFileSync(
  file,
  JSON.stringify({
    format: 'novaplan',
    version: 2,
    name: 'Obra de prueba',
    start: day(2027, 3, 1) + 480,
    tasks: [
      task('f', 'Fase', 1, 480),
      task('a', 'Excavar', 2, 960, [], [{ resource: 'r1', units: 1, actualWork: null, actualCost: null }]),
      task('b', 'Cimentar', 2, 1440, after('a')),
      task('h', 'Cimientos listos', 2, 0, after('b')),
    ],
    resources: [{ id: 'r1', name: 'Ana', type: 'work', maxUnits: 1, rate: 20, costPerUse: 0, calendar: null, group: '', email: '', custom: {} }],
  }),
);
const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const questions = [];
const results = [];
const check = async (name, fn) => {
  try {
    let timer;
    await Promise.race([fn(), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('sin respuesta en 60 s')), 60000)))]).finally(() => clearTimeout(timer));
    results.push(['ok', name]);
    console.log(`  ✔ ${name}`);
  } catch (e) {
    results.push(['FAIL', name]);
    console.log(`  ✘ ${name}\n      ${e.message.split('\n').filter(Boolean).slice(0, 10).join(' | ')}`);
  }
};

const PORT = 9363;
const proc = spawn(exe, [file], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, WEBVIEW2_USER_DATA_FOLDER: path.join(dir, 'perfil') },
  stdio: 'ignore',
});
let app;
try {
  for (let i = 0; i < 60 && !app; i++) app = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => sleep(1000).then(() => null));
  assert.ok(app, 'no se pudo conectar con la aplicación');
  const pages = () => app.contexts().flatMap((c) => c.pages());
  const seen = new Set();
  const windowFor = async (match) => {
    let page;
    for (let i = 0; i < 60 && !page; i++) {
      page = pages().find((p) => !seen.has(p) && match(new URL(p.url())));
      if (!page) await sleep(500);
    }
    assert.ok(page, 'no apareció la ventana');
    seen.add(page);
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    // what the content security policy refuses is also an error here
    page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
    // every question is answered "no": nothing is discarded or closed by this script
    page.on('dialog', (d) => (questions.push(d.message()), void d.dismiss()));
    await page.waitForSelector('.pl-app');
    await sleep(1200);
    return page;
  };
  const plan = await windowFor((u) => u.searchParams.get('app') === 'plan' && !!u.searchParams.get('open'));
  const tab = async (page, n) => {
    await page.mouse.move(5, 500);
    await page.getByRole('tab', { name: n, exact: true }).first().click();
  };
  const run = async (page, tabName, group, command) => {
    await tab(page, tabName);
    const button = page.locator(`[data-nv-item="${command}"]`).first();
    if (!(await button.isVisible())) await page.locator(`.nv-group--collapsed[aria-label="${group}"] button`).click();
    await button.click();
    await sleep(500);
  };
  const backstage = async (page, entry) => {
    await page.locator('.nv-tab--file').click();
    await page.locator('.nv-backstage').getByRole('button', { name: entry, exact: true }).click();
    await sleep(500);
  };
  const shot = async (page, name) => shotsDir && page.screenshot({ path: `${shotsDir}/nativa-plan-${name}.png` });
  const cell = (page, text) => page.locator('.pl-table').getByText(text, { exact: true }).first();

  await check('el proyecto abierto desde fuera (con ñ en la ruta) se ve, sin ofrecer plantillas', async () => {
    await cell(plan, 'Cimientos listos').waitFor();
    assert.equal(await plan.getByTestId('welcome').count(), 0);
    assert.match(await plan.title(), /obra ñandú|Plan|SuiteNova/i);
    await shot(plan, 'abierto');
  });

  await check('configurar página: la vista previa dibuja la hoja con su encabezado, la tabla y el diagrama', async () => {
    await run(plan, 'Formato', 'Imprimir', 'plan.pageSetup');
    const preview = plan.frameLocator('iframe.pl-preview');
    await preview.locator('.sheet').first().waitFor();
    assert.match(await preview.locator('.sheet header').first().innerText(), /Obra de prueba/);
    assert.match(await preview.locator('.sheet').first().innerText(), /Excavar/);
    // each sheet shows its piece of one drawing of the whole chart, with the links and the bars
    const drawn = await preview.locator('.sheet use').first().evaluate((e) => {
      const box = e.getBBox();
      return { w: box.width, h: box.height, parts: e.ownerDocument.querySelectorAll('#pl-print-chart *').length };
    });
    assert.ok(drawn.w > 40 && drawn.h > 40 && drawn.parts > 10, JSON.stringify(drawn));
    await shot(plan, 'pagina');
    assert.match(await plan.getByRole('dialog').last().getByRole('status').innerText(), /^Una hoja, al 75 %\.$/);
    const tabs = await plan.getByRole('dialog').last().getByRole('tab').evaluateAll((list) => list.map((e) => e.getBoundingClientRect().top));
    assert.equal(new Set(tabs).size, 1, `las pestañas ocupan más de una línea: ${tabs}`);
    await plan.getByRole('dialog').last().getByRole('button', { name: 'Cancelar', exact: true }).click();
    await sleep(500);
  });

  await check('copiar como imagen: la vista previa y el PNG que se entregaría al portapapeles', async () => {
    // the picture is taken from the page instead of reaching the clipboard of this computer
    await plan.evaluate(() => {
      navigator.clipboard.write = async (items) => {
        const blob = await items[0].getType('image/png');
        const bitmap = await createImageBitmap(blob);
        window.__picture = { type: blob.type, size: blob.size, width: bitmap.width, height: bitmap.height };
      };
    });
    await run(plan, 'Formato', 'Imprimir', 'plan.copyPicture');
    const box = plan.getByRole('dialog').last();
    const image = box.locator('.pl-picture img');
    await image.waitFor();
    for (let i = 0; i < 40 && !(await image.evaluate((e) => e.naturalWidth)); i++) await sleep(150);
    assert.ok((await image.evaluate((e) => e.naturalWidth)) > 100);
    await shot(plan, 'imagen');
    await box.getByRole('button', { name: 'Copiar al portapapeles', exact: true }).click();
    await plan.waitForFunction(() => window.__picture);
    const made = await plan.evaluate(() => window.__picture);
    assert.equal(made.type, 'image/png');
    assert.ok(made.width > 200 && made.height > 50 && made.size > 1000, JSON.stringify(made));
  });

  await check('Ctrl+S mientras se escribe guarda en el mismo archivo lo escrito', async () => {
    await cell(plan, 'Excavar').dblclick();
    await plan.keyboard.press('Control+a');
    await plan.keyboard.type('Excavar zanjas');
    await plan.keyboard.press('Control+s');
    for (let i = 0; i < 60 && saved().tasks[1].name !== 'Excavar zanjas'; i++) await sleep(200);
    assert.equal(saved().tasks[1].name, 'Excavar zanjas');
    await plan.getByText('Guardado', { exact: true }).waitFor();
  });

  await check('cerrar mientras se escribe pregunta antes, y al decir que no la ventana sigue', async () => {
    // saved, and then only typing in a cell: nothing has changed in the project yet
    await cell(plan, 'Cimentar').dblclick();
    await plan.keyboard.press('Control+a');
    await plan.keyboard.type('Otro nombre');
    questions.length = 0;
    await plan.locator('.nv-wincontrol--close').click();
    for (let i = 0; i < 40 && !questions.length; i++) await sleep(200);
    await sleep(800);
    assert.match(questions.join(), /cambios sin guardar/i);
    assert.equal(plan.isClosed(), false);
    assert.equal(saved().tasks[2].name, 'Cimentar');
    await plan.keyboard.press('Escape');
    await sleep(300);
  });

  await check('desde «Archivo», una plantilla se abre en su propia ventana, con su nombre y su fecha', async () => {
    await backstage(plan, 'Nuevo desde plantilla…');
    const box = plan.getByRole('dialog').last();
    await box.locator('[data-template="construction"]').click();
    await box.getByRole('textbox', { name: 'Comienza el' }).fill('05/04/2027');
    await box.getByRole('textbox', { name: 'Nombre del proyecto' }).fill('Casa & jardín ñ');
    assert.ok((await box.locator('[data-template="construction"] svg rect').count()) > 15);
    await shot(plan, 'plantillas');
    await box.getByRole('button', { name: 'Crear proyecto' }).click();
    const other = await windowFor((u) => u.searchParams.get('template') === 'construction');
    await cell(other, 'Planos y memoria').waitFor();
    await other.getByText('26 tareas').waitFor();
    await other.getByText(/05\/04\/2027 – /).waitFor();
    assert.equal(await other.getByTestId('welcome').count(), 0);
    assert.ok(await other.getByText(/Casa & jardín ñ/).count());
    await shot(other, 'construccion');
    assert.equal(await cell(plan, 'Excavar zanjas').count(), 1);
  });

  await check('una ventana nueva ofrece las plantillas y al crear una la usa', async () => {
    await plan.keyboard.press('Control+n');
    const fresh = await windowFor((u) => u.searchParams.get('app') === 'plan' && !u.searchParams.get('open') && !u.searchParams.get('template'));
    const welcome = fresh.getByTestId('welcome');
    await welcome.waitFor();
    assert.equal(await welcome.locator('[data-template]').count(), 7);
    await shot(fresh, 'al-empezar');
    await welcome.locator('[data-template="event"]').dblclick();
    await cell(fresh, 'Día del evento').waitFor();
    await fresh.getByText(/Programado desde el fin/).waitFor();
    await shot(fresh, 'evento');
  });
} finally {
  await app?.close().catch(() => {});
  proc.kill();
  await sleep(1500);
  fs.rmSync(dir, { recursive: true, force: true });
}
for (const r of results) if (r[0] !== 'ok') console.log(r.join('  '));
if (errors.length) console.log('errors:', errors);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`${results.length - failed}/${results.length} checks passed`);
process.exit(failed + errors.length ? 1 : 0);
