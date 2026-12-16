// End-to-end checks of Nova Base's reports (round 2, phase 6): wizard, Report view and print preview, groups by period, page breaks,
// events, Layout view and the PDF copy. Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-reports2.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void (d.type() === 'confirm' ? d.accept() : d.dismiss()));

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
const db = (fn, arg) => page.evaluate(fn, arg);
const settle = () => page.waitForTimeout(350);
const rows = (sql) => db((s) => window.__novaBase.ctl.db.execute(s).rows, sql);
const frame = () => page.frameLocator('.bs-reportframe');
const layoutOf = () => db(() => { const c = window.__novaBase.ctl; return c.reports.get(c.active).layout; });
const pages = async () => { await frame().locator('section.pg').first().waitFor(); await settle(); return frame().locator('section.pg').count(); };
const tabBtn = (n) => page.locator('.bs-toolbar button', { hasText: n }).first();

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);

await db(() => {
  const c = window.__novaBase.ctl;
  const vals = [];
  for (let i = 0; i < 120; i++) {
    const m = 1 + (i % 4); // months 1..4
    vals.push(`(${i + 1}, '2025-0${m}-${String(1 + (i % 27)).padStart(2, '0')}', '${i % 2 ? 'Norte' : 'Sur'}', ${(i + 1) * 5})`);
  }
  c.db.execute(`CREATE TABLE Ventas (id INTEGER PRIMARY KEY, fecha TEXT, zona TEXT, total REAL); INSERT INTO Ventas VALUES ${vals.join(',')};
    CREATE TABLE Bitacora (txt TEXT);`);
  c.db.clearUndo();
  c.touch();
});
await settle();

await check('the report wizard builds a report grouped by month with totals', async () => {
  await page.getByRole('tab', { name: 'Crear' }).click();
  await page.getByRole('button', { name: 'Asistente de informes…' }).click();
  await page.getByLabel('Origen del informe nuevo').selectOption('table:Ventas');
  await page.getByRole('button', { name: 'Agregar nivel' }).click();
  await page.getByLabel('Campo del nivel 1').selectOption('fecha');
  await page.getByLabel('Agrupar el nivel 1 por').selectOption('month');
  await page.getByLabel('Campos con totales').getByLabel('total').check();
  await page.getByLabel('Título del informe nuevo').fill('Ventas por mes');
  await shot('wizard');
  await page.getByRole('button', { name: 'Crear el informe' }).click();
  await page.waitForSelector('.bs-reportframe');
  await settle();
  const l = await layoutOf();
  assert.equal(l.groups[0].period, 'month');
  assert.equal(await pages(), 1); // Report view: one long page
  const html = await frame().locator('body').innerHTML();
  assert.match(html, /enero 2025/);
  assert.match(html, /abril 2025/);
  assert.match(html, /Suma/);
  await shot('report-view');
});

await check('the print preview paginates what the report view shows on one page', async () => {
  await tabBtn('Vista preliminar').click();
  const n = await pages();
  assert.ok(n > 1, `pages ${n}`);
  assert.equal(await tabBtn('Vista preliminar').getAttribute('aria-pressed'), 'true');
  await shot('print-preview');
  await tabBtn('Vista Informe').click();
  assert.equal(await pages(), 1);
});

await check('the Report view filter narrows the records, rejects a bad expression and does not change the report', async () => {
  const before = await page.getByTestId('report-count').innerText();
  assert.match(before, /^120 /);
  await page.getByLabel('Filtro de la vista Informe').fill("[zona] = 'Norte' AND [total] > 300");
  await page.getByRole('button', { name: 'Aplicar filtro' }).click();
  await settle();
  const n = await page.getByTestId('report-count').innerText();
  const expected = (await rows("SELECT count(*) FROM Ventas WHERE zona = 'Norte' AND total > 300"))[0][0];
  assert.equal(n, `${expected} registros`);
  await page.getByLabel('Filtro de la vista Informe').fill('[total] >');
  await page.getByRole('button', { name: 'Aplicar filtro' }).click();
  assert.match(await page.locator('.bs-reportprev [role="alert"]').innerText(), /no es válido/);
  assert.equal((await layoutOf()).filter, undefined);
  await page.getByRole('button', { name: 'Quitar filtro' }).click();
  await settle();
  assert.match(await page.getByTestId('report-count').innerText(), /^120 /);
});

await check('the designer sets the period and interval of a group of dates', async () => {
  await tabBtn('Vista Diseño').click();
  await page.waitForSelector('.bs-rdesign');
  await page.getByLabel('Periodo de la agrupación fecha').selectOption('quarter');
  assert.equal((await layoutOf()).groups[0].period, 'quarter');
  await page.getByLabel('Periodo de la agrupación fecha').selectOption('month');
  await page.getByLabel('Intervalo de la agrupación fecha').fill('2');
  assert.equal((await layoutOf()).groups[0].interval, 2);
  await page.getByRole('button', { name: 'Vista previa' }).click();
  await settle();
  const html = await frame().locator('body').innerHTML();
  assert.match(html, /enero 2025 – febrero/);
  assert.match(html, /marzo 2025 – abril/);
  await shot('interval-2');
});

await check('a forced page break before each group starts every group on its own page', async () => {
  await tabBtn('Vista Diseño').click();
  await page.waitForSelector('.bs-rdesign');
  await page.getByLabel('Intervalo de la agrupación fecha').fill('1');
  await page.getByLabel(/^Salto de página de Encabezado de grupo/).selectOption('before');
  assert.equal((await layoutOf()).bands.find((b) => b.kind === 'groupHeader').forceNewPage, 'before');
  await page.getByRole('button', { name: 'Vista previa' }).click();
  await tabBtn('Vista preliminar').click();
  await pages();
  const texts = await frame().locator('section.pg').evaluateAll((ss) => ss.map((s) => /(enero|febrero|marzo|abril) 2025/.exec(s.textContent)?.[0] ?? ''));
  // four months, each starts a page (a month with 30 records may need more than one page)
  for (const m of ['enero 2025', 'febrero 2025', 'marzo 2025', 'abril 2025']) assert.ok(texts.includes(m), `${m} in ${texts}`);
  await tabBtn('Vista Informe').click();
  assert.equal(await pages(), 1); // the report view ignores the breaks
});

await check('Layout view shows the values of the first record in the design', async () => {
  await tabBtn('Vista Diseño').click();
  await page.waitForSelector('.bs-rdesign');
  await page.getByRole('button', { name: 'Vista Presentación' }).click();
  await settle();
  const txt = await page.locator('.bs-rdpage').innerText();
  assert.match(txt, /2025-0\d-\d\d/); // a real date, not [fecha]
  assert.doesNotMatch(txt, /\[fecha\]/);
  await shot('layout-view');
  await page.getByRole('button', { name: 'Vista Presentación' }).click();
  assert.match(await page.locator('.bs-rdpage').innerText(), /\[fecha\]/);
  await page.getByRole('button', { name: 'Vista previa' }).click();
});

await check('the events of the report: close, open and no data, and a macro that cancels closes the report', async () => {
  const name = await db(() => {
    const c = window.__novaBase.ctl;
    const mk = (n, w) => c.db.saveObject('macro', n, { steps: [{ action: 'RunSQL', args: { sql: `INSERT INTO Bitacora VALUES ('${w}')` } }] });
    mk('LogAbre', 'abre');
    mk('LogVacio', 'vacio');
    mk('LogCierra', 'cierra');
    c.db.saveObject('macro', 'Cancela', { steps: [{ action: 'RunSQL', args: { sql: "INSERT INTO Bitacora VALUES ('cancela')" } }, { action: 'CancelEvent', args: {} }] });
    const tab = c.tab;
    const def = c.reports.get(tab.id);
    c.saveReport(tab.id, { ...def, layout: { ...def.layout, filter: '[total] < 0', events: { onOpen: { kind: 'macro', name: 'LogAbre' }, onNoData: { kind: 'macro', name: 'LogVacio' }, onClose: { kind: 'macro', name: 'LogCierra' } } } });
    return tab.name;
  });
  await settle();
  const log = async () => (await rows('SELECT txt FROM Bitacora')).map((r) => r[0]);
  await db((n) => window.__novaBase.ctl.close('report:' + n), name); // closing fires "on close"
  await settle();
  assert.deepEqual(await log(), ['vacio', 'cierra']); // (the open report was redrawn with no records when the filter was saved)
  await db((n) => window.__novaBase.ctl.openReport(n), name); // opening fires "on open", then "no data" (the filter leaves nothing)
  await page.waitForSelector('.bs-reportframe');
  await settle();
  assert.deepEqual(await log(), ['vacio', 'cierra', 'abre', 'vacio']);
  assert.match(await page.getByTestId('report-count').innerText(), /^0 /);
  await db((n) => {
    const c = window.__novaBase.ctl;
    const id = 'report:' + n;
    const def = c.reports.get(id);
    c.saveReport(id, { ...def, layout: { ...def.layout, events: { onOpen: { kind: 'macro', name: 'Cancela' } } } });
    c.close(id); // its "on close" is gone from the layout now, so only "cancela" is added below
  }, name);
  await settle();
  await db((n) => window.__novaBase.ctl.openReport(n), name);
  await settle();
  assert.equal(await db((n) => window.__novaBase.ctl.tabs.some((t) => t.id === 'report:' + n), name), false); // the macro cancelled the opening
  assert.equal((await log()).at(-1), 'cancela');
});

await check('the PDF copy puts only the pages of the report in the window and prints as many PDF pages', async () => {
  const name = await db(() => window.__novaBase.ctl.db.objects('report')[0]);
  await db((n) => {
    const c = window.__novaBase.ctl;
    const def = c.db.getObject('report', n);
    c.db.saveObject('report', n, { ...def, layout: { ...def.layout, filter: undefined, events: undefined } });
    c.reports.clear();
    c.openReport(n);
  }, name);
  await page.waitForSelector('.bs-reportframe');
  await tabBtn('Vista preliminar').click();
  const n = await pages();
  const html = await frame().locator('html').evaluate((h) => '<!doctype html>' + h.outerHTML);
  await page.evaluate(async (h) => {
    const m = await import('/src/base/report-pdf.ts');
    window.__unmount = m.mountReportPrintCopy(h);
  }, html);
  assert.equal(await page.locator('#nb-print-root section.pg').count(), n);
  await page.emulateMedia({ media: 'print' });
  const visible = await page.evaluate(() => [...document.body.children].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.id || e.tagName));
  assert.deepEqual(visible.filter((x) => x !== 'nb-print-root' && x !== 'STYLE'), []);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const count = (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  assert.equal(count, n);
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.__unmount());
  assert.equal(await page.locator('#nb-print-root').count(), 0);
});

await check('Exportar a PDF outside the Windows application says where it works instead of failing', async () => {
  await page.getByRole('button', { name: 'Exportar a PDF' }).click();
  assert.match(await page.locator('.bs-reportprev [role="alert"]').innerText(), /aplicación de Windows/);
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} passed${errors.length ? `; console errors: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
