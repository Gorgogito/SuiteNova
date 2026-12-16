// Accessibility of Nova Base (round 2, phase 8): every control has a name, dialogs and menus work with the keyboard, no repeated ids.
// Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-a11y.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=base';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
page.on('dialog', (d) => void d.dismiss());
await page.goto(URL, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);

let step = 0;
const shot = async (name) => shotsDir && page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 8).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-').slice(0, 40)}`);
  }
};
const settle = () => page.waitForTimeout(350);
const db = (fn, arg) => page.evaluate(fn, arg);

/** Visible controls with no accessible name inside `root`. */
const unnamed = (root) =>
  page.evaluate((root) => {
    const out = [];
    for (const scope of document.querySelectorAll(root)) {
      for (const el of scope.querySelectorAll('button, input:not([type=hidden]), select, textarea, [role="button"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="combobox"], [role="listbox"], [role="columnheader"], [role="gridcell"] input, img')) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height || el.closest('[aria-hidden="true"]')) continue;
        if (el.tagName === 'IMG') {
          if (!el.hasAttribute('alt')) out.push(`img sin alt ${el.getAttribute('src')?.slice(0, 40)}`);
          continue;
        }
        const labelled = el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join('');
        const forLabel = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : '';
        const text = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? (el.type === 'button' || el.type === 'submit' ? el.value : '') : el.textContent;
        const name = [el.getAttribute('aria-label'), labelled, forLabel, el.closest('label')?.textContent, text, el.getAttribute('title'), el.getAttribute('placeholder')].map((s) => (s ?? '').trim()).find(Boolean);
        if (!name) out.push(el.outerHTML.slice(0, 150));
      }
    }
    return [...new Set(out)];
  }, root);
const dupIds = () =>
  page.evaluate(() => {
    const seen = new Map();
    for (const el of document.querySelectorAll('[id]')) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
    return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  });

// a database with something of everything
await db(() => {
  const c = window.__novaBase.ctl;
  c.db.execute(`CREATE TABLE Clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, ciudad TEXT, alta DATE, activo BOOLEAN DEFAULT 1);
    INSERT INTO Clientes (nombre, ciudad, alta) VALUES ('Ana','Lima','2025-01-02'),('Luis','Quito','2025-02-03');
    CREATE TABLE Pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente INTEGER REFERENCES Clientes(id), importe REAL);
    INSERT INTO Pedidos (cliente, importe) VALUES (1, 10), (2, 20);`);
  c.db.saveObject('query', 'Consulta1', { mode: 'sql', sql: 'SELECT * FROM Clientes', design: { tables: [], fields: [] } });
  c.db.saveObject('macro', 'AutoExec', { steps: [] });
  c.touch();
});

await check('la aplicación vacía y cada pestaña de la cinta: todos los controles tienen nombre', async () => {
  const found = [];
  for (const name of await page.getByRole('tab').allInnerTexts()) {
    await page.getByRole('tab', { name, exact: true }).first().click();
    await page.waitForTimeout(150);
    for (const u of await unnamed('body')) found.push(`[${name}] ${u}`);
  }
  assert.deepEqual(found.slice(0, 6), []);
});

await check('cada tipo de objeto abierto: controles con nombre y sin ids repetidos', async () => {
  const found = [];
  const views = [
    ['hoja de datos', () => db(() => window.__novaBase.ctl.openTable('Clientes'))],
    ['diseño de tabla', () => db(() => window.__novaBase.ctl.openDesign?.('Clientes') ?? window.__novaBase.ctl.designTable?.('Clientes'))],
    ['consulta SQL', () => db(() => window.__novaBase.ctl.openQuery('Consulta1'))],
    ['formulario', () => db(() => window.__novaBase.ctl.newForm('Clientes'))],
    ['informe', () => db(() => window.__novaBase.ctl.newReport({ source: { kind: 'table', name: 'Clientes' }, title: 'R', columns: ['nombre', 'ciudad'], groupBy: null, sums: [], landscape: false }))],
    ['relaciones', () => db(() => window.__novaBase.ctl.openRelations?.())],
    ['macro', () => db(() => window.__novaBase.ctl.openMacro?.('AutoExec'))],
  ];
  for (const [name, open] of views) {
    await open();
    await settle();
    for (const u of await unnamed('.bs-main')) found.push(`[${name}] ${u}`);
    for (const d of await dupIds()) found.push(`[${name}] id repetido ${d}`);
    await shot(name.replace(/\W+/g, '-'));
  }
  assert.deepEqual(found.slice(0, 8), []);
});

await check('el diseño de formulario y de informe: controles con nombre', async () => {
  const found = [];
  await db(() => window.__novaBase.ctl.newForm('Pedidos'));
  await settle();
  await page.getByRole('button', { name: 'Vista Diseño', exact: true }).last().click().catch(() => undefined);
  await settle();
  for (const u of await unnamed('.bs-main')) found.push(`[form] ${u}`);
  await db(() => window.__novaBase.ctl.newReport({ source: { kind: 'table', name: 'Pedidos' }, title: 'R2', columns: ['cliente', 'importe'], groupBy: null, sums: [], landscape: false }));
  await settle();
  await page.getByRole('button', { name: 'Vista Diseño' }).first().click().catch(() => undefined);
  await settle();
  for (const u of await unnamed('.bs-main')) found.push(`[report] ${u}`);
  assert.deepEqual(found.slice(0, 8), []);
});

await check('los cuadros de diálogo: nombre, foco dentro, Escape cierra y devuelve el foco', async () => {
  const found = [];
  const cases = [
    ['plantilla', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'template' }; window.__novaBase.ctl.touch(); })],
    ['inicio', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'startup' }; window.__novaBase.ctl.touch(); })],
    ['importaciones guardadas', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'savedImports' }; window.__novaBase.ctl.touch(); })],
    ['exportar', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'export' }; window.__novaBase.ctl.touch(); })],
    ['importar', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'import' }; window.__novaBase.ctl.touch(); })],
    ['documentar', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'document' }; window.__novaBase.ctl.touch(); })],
    ['asistente de formularios', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'wizForm' }; window.__novaBase.ctl.touch(); })],
    ['asistente de informes', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'wizReport' }; window.__novaBase.ctl.touch(); })],
    ['contraseña', () => db(() => { window.__novaBase.ctl.xDialog = { kind: 'password' }; window.__novaBase.ctl.touch(); })],
  ];
  for (const [name, open] of cases) {
    await open();
    await page.waitForTimeout(400);
    const dlg = page.locator('[role="dialog"]').last();
    if (!(await dlg.count())) {
      found.push(`[${name}] no se abrió`);
      continue;
    }
    const label = (await dlg.getAttribute('aria-label')) || (await dlg.getAttribute('aria-labelledby'));
    if (!label) found.push(`[${name}] el diálogo no tiene nombre`);
    const inside = await dlg.evaluate((d) => d.contains(document.activeElement));
    if (!inside) found.push(`[${name}] el foco no está dentro`);
    for (const u of await unnamed('[role="dialog"]')) found.push(`[${name}] ${u}`);
    await shot(`dlg-${name.replace(/\W+/g, '-')}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    if (await page.locator('[role="dialog"]').count()) {
      found.push(`[${name}] Escape no lo cierra`);
      await db(() => { window.__novaBase.ctl.xDialog = null; window.__novaBase.ctl.touch(); });
      await page.waitForTimeout(250);
    }
  }
  assert.deepEqual(found.slice(0, 10), []);
});

await check('un diálogo abierto desde la cinta devuelve el foco al botón al cerrarse con Escape', async () => {
  await page.getByRole('tab', { name: 'Datos externos' }).click();
  for (const name of ['Otros orígenes…', 'Exportar…', 'Importaciones guardadas…']) {
    const btn = page.getByRole('button', { name });
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.locator('[role="dialog"]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    await page.waitForTimeout(150);
    const where = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim().slice(0, 30) || document.activeElement?.tagName);
    assert.notEqual(where, 'BODY', `${name}: el foco se pierde`);
  }
});

await check('la hoja de datos: menú del botón derecho con el teclado y la cuadrícula con roles', async () => {
  await db(() => window.__novaBase.ctl.openTable('Clientes'));
  await settle();
  const grid = page.locator('.bs-grid');
  assert.equal(await grid.getAttribute('role'), 'grid');
  assert.ok(Number(await grid.getAttribute('aria-rowcount')) >= 3);
  await page.locator('.bs-grid [role="gridcell"]').first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Menú de la hoja de datos' });
  await menu.waitFor();
  assert.ok(await menu.evaluate((m) => m.contains(document.activeElement)), 'el foco entra en el menú');
  await shot('menu-celda');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('menu').count(), 0);
});

await check('las pestañas se recorren con las flechas y tienen menú (Mayús+F10), Ctrl+F6 cambia de pestaña', async () => {
  const tabs = page.locator('.bs-tabs [role="tab"]');
  assert.ok((await tabs.count()) >= 3);
  const active = page.locator('.bs-tabs [role="tab"][aria-selected="true"]');
  await active.focus();
  const before = await active.getAttribute('id');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(200);
  const after = await page.locator('.bs-tabs [role="tab"][aria-selected="true"]').getAttribute('id');
  assert.notEqual(before, after);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'tab');
  await page.keyboard.press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'Menú de la pestaña' });
  await menu.waitFor();
  await shot('menu-pestana');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  const idx = () => db(() => window.__novaBase.ctl.tabs.findIndex((t) => t.id === window.__novaBase.ctl.active));
  const i0 = await idx();
  await db(() => document.body.focus());
  await page.keyboard.press('Control+F6');
  await page.waitForTimeout(150);
  assert.notEqual(await idx(), i0);
});

await check('el menú del botón derecho de un control del diseño de formulario', async () => {
  await db(() => window.__novaBase.ctl.newForm('Pedidos'));
  await settle();
  if (await page.locator('.bs-formcanvas').count()) await page.getByRole('button', { name: 'Vista Diseño', exact: true }).last().click();
  await page.waitForSelector('.bs-fdcanvas');
  await page.locator('.bs-cv-item').first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Menú del control' });
  await menu.waitFor();
  const n = await db(() => window.__novaBase.ctl.forms.get(window.__novaBase.ctl.active).layout.controls.length);
  await menu.getByRole('menuitem', { name: 'Eliminar' }).click();
  await page.waitForTimeout(250);
  assert.equal(await db(() => window.__novaBase.ctl.forms.get(window.__novaBase.ctl.active).layout.controls.length), n - 1);
});

await check('contraste: el texto principal alcanza 4,5:1 en el tema claro y el oscuro', async () => {
  const ratio = () =>
    page.evaluate(() => {
      const lum = (rgb) => {
        const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
      const out = [];
      for (const sel of ['.bs-tab.is-active', '.bs-btn', '.bs-count', '.bs-hint', '.nv-title', '.bs-colhead, .bs-ch']) {
        const el = document.querySelector(sel);
        if (!el || !el.textContent.trim()) continue;
        const a = lum(getComputedStyle(el).color), b = lum(bg(el));
        out.push([sel, ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2)]);
      }
      return out;
    });
  const bad = [];
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await db(() => window.__novaBase.ctl.openTable('Clientes'));
    await settle();
    for (const [sel, r] of await ratio()) if (Number(r) < 4.5) bad.push(`${scheme} ${sel} ${r}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  assert.deepEqual(bad, []);
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} passed${errors.length ? `; console errors: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
