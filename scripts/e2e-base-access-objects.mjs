// End-to-end checks of bringing the forms, reports, macros and modules of an Access file (round 2, phase 3).
// Needs `pnpm dev` running on :1420 and a folder with: mac.accdb (an Access file whose tables are Clientes and Pedidos) and
// objetos.json (what the extraction with Access gave for that file). The call to Access (a Tauri command) is simulated here:
// it is tested by `cargo test access::` in apps/suite/src-tauri with Access installed.
// Usage: node scripts/e2e-base-access-objects.mjs --sample dir [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const sample = arg('--sample');
if (!sample) {
  console.error('Usage: node scripts/e2e-base-access-objects.mjs --sample <folder with mac.accdb and objetos.json> [--shots dir]');
  process.exit(2);
}
const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = arg('--shots');
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const extraction = fs.readFileSync(`${sample}/objetos.json`, 'utf8');

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
const dialogs = [];
page.on('dialog', (d) => {
  dialogs.push(`${d.type()}: ${d.message()}`);
  d.accept();
});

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
  }
};
const db = (fn, a) => page.evaluate(fn, a);
const settle = () => page.waitForTimeout(500);

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);
// the Tauri bridge (set after the page started, so the app still runs as in a browser): Access is "installed" and the extraction answers with what Access gave
await page.evaluate((json) => {
  window.__calls = [];
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    invoke: async (cmd, args) => {
      window.__calls.push([cmd, args]);
      if (cmd === 'access_installed') return true;
      if (cmd === 'access_extract') return window.__json ?? json;
      throw new Error(`unexpected command ${cmd}`);
    },
  };
}, extraction);

await check('the report offers to bring the objects when Access is installed', async () => {
  const b64 = fs.readFileSync(`${sample}/mac.accdb`).toString('base64');
  await page.evaluate(([b, n]) => { window.__novaBase.load(b, n); }, [b64, 'mac.accdb']);
  await page.getByRole('dialog').waitFor();
  // a file opened from disk in the desktop app knows its path: here it is given by hand
  await db(() => { const c = window.__novaBase.ctl; c.accessSource = { path: 'C:\\muestras\\mac.accdb', password: '' }; c.touch(); });
  await page.getByRole('button', { name: 'Traer formularios, informes, macros y módulos' }).waitFor();
  await page.waitForTimeout(500);
  await shot('offer');
});

await check('bringing them converts the form, the report, the macro and the modules', async () => {
  await page.getByRole('button', { name: 'Traer formularios, informes, macros y módulos' }).click();
  await page.getByText('Traídos con Access').waitFor();
  const text = await page.getByRole('dialog').innerText();
  assert.match(text, /1 formularios, 1 informes, 1 macros y 2 módulos/);
  assert.match(text, /no se ejecutan hasta/);
  const calls = await db(() => window.__calls.map((c) => c[0] + ':' + JSON.stringify(c[1])));
  assert.ok(calls.some((c) => c.startsWith('access_extract:') && c.includes('mac.accdb')), calls.join(' '));
  await page.waitForTimeout(500);
  await shot('brought');
  await page.getByRole('button', { name: 'Aceptar' }).click();
});

await check('the content stays switched off until it is enabled', async () => {
  const c = await db(() => window.__novaBase.ctl.contentEnabled);
  assert.equal(c, false);
  await page.getByRole('button', { name: 'Habilitar contenido' }).waitFor();
  await shot('yellow-bar');
});

await check('the objects are in the navigation pane', async () => {
  const s = await db(() => { const d = window.__novaBase.ctl.db; return { f: d.objects('form'), r: d.objects('report'), m: d.objects('macro'), mod: d.objects('module').sort() }; });
  assert.deepEqual(s.f, ['FrmFicha']);
  assert.deepEqual(s.r, ['RptPedidos']);
  assert.deepEqual(s.m, ['Moderna']);
  assert.deepEqual(s.mod, ['Form_FrmFicha', 'Utiles']);
});

await check('the form opens in the designer with its controls where Access had them', async () => {
  await db(() => window.__novaBase.ctl.openForm('FrmFicha'));
  await settle();
  await shot('form-design');
  const l = await db(() => window.__novaBase.ctl.forms.get(window.__novaBase.ctl.active).layout.controls.map((c) => [c.name, c.type, c.x, c.y]));
  assert.ok(l.length >= 6, JSON.stringify(l));
});

await check('after enabling the content, the form runs: its code behind and its subform work', async () => {
  await page.getByRole('button', { name: 'Habilitar contenido' }).click();
  await page.waitForSelector('.bs-formcanvas');
  await settle();
  await shot('form-run');
  const caption = await db(() => { const c = document.querySelector('.bs-formcanvas'); return [...c.querySelectorAll('input')].map((i) => i.value).join('|') + '|' + c.innerText; });
  assert.match(caption, /Ana/);
  assert.match(caption, /Abierto|50/, 'the subform shows the orders of the client');
  // the button runs the procedure «btnSaludar_Click» of the code behind: MsgBox Doble(2)
  await page.getByRole('button', { name: 'Saludar' }).click();
  await settle();
  const shown = (await page.getByRole('dialog').allInnerTexts()).concat(await page.getByRole('alert').allInnerTexts(), dialogs).join(' / ');
  assert.match(shown, /\b4\b/, shown);
});

await check('the report shows the records grouped by state', async () => {
  await db(() => window.__novaBase.ctl.openReport('RptPedidos'));
  await settle();
  await shot('report-design');
  const l = await db(() => window.__novaBase.ctl.reports.get(window.__novaBase.ctl.active).layout.groups);
  assert.deepEqual(l, [{ field: 'Estado' }]);
});

await check('the macro with If opens in the macro editor', async () => {
  await db(() => window.__novaBase.ctl.openMacro('Moderna'));
  await settle();
  await shot('macro');
  const steps = await db(() => window.__novaBase.ctl.macros.get(window.__novaBase.ctl.active).steps.map((s) => s.action));
  assert.deepEqual(steps, ['Comment', 'If', 'OpenForm']);
});

const extraction2 = fs.existsSync(`${sample}/objetos2.json`) && fs.existsSync(`${sample}/rico.accdb`) ? fs.readFileSync(`${sample}/objetos2.json`, 'utf8') : null;
if (extraction2) {
  await check('a richer form (option group, tabs, lists, toggle) and a two-level report come across and show', async () => {
    const b64 = fs.readFileSync(`${sample}/rico.accdb`).toString('base64');
    await page.evaluate(([b, n, j]) => { window.__json = j; window.__novaBase.load(b, n); }, [b64, 'rico.accdb', extraction2]);
    await page.getByRole('dialog').waitFor();
    await db(() => { const c = window.__novaBase.ctl; c.accessSource = { path: 'C:\\muestras\\rico.accdb', password: '' }; c.touch(); });
    await page.getByRole('button', { name: 'Traer formularios, informes, macros y módulos' }).click();
    await page.getByText('Traídos con Access').waitFor();
    await page.waitForTimeout(500);
    await shot('rico-brought');
    await page.getByRole('button', { name: 'Aceptar' }).click();
    await page.getByRole('button', { name: 'Habilitar contenido' }).click();
    await db(() => window.__novaBase.ctl.openForm('FrmRico'));
    await page.waitForSelector('.bs-formcanvas');
    await settle();
    await shot('rico-form');
    assert.equal(await page.locator('.bs-formcanvas input[type=radio]').count(), 2);
    await db(() => window.__novaBase.ctl.openReport('RptRico'));
    await settle();
    await shot('rico-report');
  });
}

await check('no console errors', async () => {
  assert.deepEqual(errors, []);
});

for (const r of results) console.log(r[0] === 'ok' ? `✓ ${r[1]}` : `✗ ${r[1]}\n    ${r[2]}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
