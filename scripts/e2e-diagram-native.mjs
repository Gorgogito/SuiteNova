// Checks Nova Diagram in the COMPILED desktop app (Tauri + WebView2): a drawing with data opened from outside, its data
// graphics, the report, the check and saving into the same file; the pictures of the templates (the content security
// policy of the app), a template in its own window, and a gallery of shapes that stays. It does not use the file dialogs
// of Windows. The app runs with its own WebView2 profile. Windows appear on screen while it runs. Windows only.
// Build first: pnpm tauri build --no-bundle   Usage: node scripts/e2e-diagram-native.mjs [--exe path] [--shots dir]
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-diagram-'));

const shape = (id, x, text, sales) => ({ id, stencil: 'orgPosition', x, y: 120, w: 160, h: 56, text, row: text, data: [{ name: 'Nombre', value: text, type: 'text' }, { name: 'Ventas', value: sales, type: 'number' }] });
const file = path.join(dir, 'equipo ñandú.novadiagram');
const diagram = {
  format: 'novadiagram',
  version: 1,
  name: 'Equipo',
  pages: [
    {
      id: 'p1',
      name: 'Ventas',
      width: 1123,
      height: 794,
      shapes: [shape('a', 80, 'Ana', '90'), shape('b', 460, 'Luis', '20')],
      connectors: [{ id: 'c1', from: { shape: 'a', port: 1 }, to: { x: 400, y: 320 } }],
      dataLink: { file: 'Equipo.xlsx', kind: 'org', key: 'Nombre', text: 'Nombre', updated: '2026-11-29T10:00:00.000Z' },
      graphics: [{ id: 'g1', field: 'Ventas', kind: 'color' }, { id: 'g2', field: 'Ventas', kind: 'bar' }],
    },
  ],
};
fs.writeFileSync(file, JSON.stringify(diagram));
const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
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

const PORT = 9362;
const proc = spawn(exe, [file], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, WEBVIEW2_USER_DATA_FOLDER: path.join(dir, 'perfil') },
  stdio: 'ignore',
});
let app;
try {
  for (let i = 0; i < 60 && !app; i++) app = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => sleep(1000).then(() => null));
  assert.ok(app, 'no se pudo conectar con la aplicación');
  const pages = () => app.contexts().flatMap((c) => c.pages());
  const windowFor = async (match, ready = '.dg-app') => {
    let page;
    for (let i = 0; i < 60 && !page; i++) {
      page = pages().find((p) => match(new URL(p.url())));
      if (!page) await sleep(500);
    }
    assert.ok(page, 'no apareció la ventana');
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    // what the content security policy refuses is also an error here: the pictures of this phase must pass it
    page.on('console', (m) => m.type() === 'error' && !/Keyborg/.test(m.text()) && errors.push(m.text()));
    page.on('dialog', (d) => (errors.push(`pregunta: ${d.message()}`), d.dismiss()));
    await page.waitForSelector(ready);
    await sleep(1200);
    return page;
  };
  const dg = await windowFor((u) => u.searchParams.get('app') === 'diagram' && !!u.searchParams.get('open'));
  const tab = (n) => dg.getByRole('tab', { name: n, exact: true }).click();
  const ribbon = (id) => dg.locator(`.nv-ribbon [data-nv-item="${id}"], .nv-group-popover [data-nv-item="${id}"]`).first();
  const shot = async (page, name) => shotsDir && page.screenshot({ path: `${shotsDir}/nativa-diagrama-${name}.png` });

  await check('el diagrama abierto desde fuera se ve con sus gráficos de datos', async () => {
    await dg.locator('.dg-shapes [data-shape-id="a"]').waitFor();
    assert.equal(await dg.locator('.dg-shapes [data-shape-id]').count(), 2);
    assert.ok((await dg.locator('.dg-marks [data-shape-id]').count()) >= 6);
    const fills = await Promise.all(['a', 'b'].map((id) => dg.locator(`.dg-shapes [data-shape-id="${id}"] path`).first().getAttribute('fill')));
    assert.notEqual(fills[0], fills[1]);
    await shot(dg, 'datos');
  });

  await check('el informe se calcula y se inserta en la página', async () => {
    await tab('Datos');
    await ribbon('diagram.data.report').click();
    const box = dg.getByRole('dialog', { name: 'Informe de formas' });
    await box.locator('[data-testid="report-preview"]').waitFor();
    assert.match(await box.locator('[data-testid="report-preview"]').textContent(), /Ana.*Luis.*Total: 2/s);
    await box.getByRole('button', { name: 'Insertar en la página' }).click();
    await box.waitFor({ state: 'detached' });
    assert.ok((await dg.locator('.dg-shapes [data-shape-id]').count()) > 8);
  });

  await check('la comprobación señala el conector suelto y se puede omitir', async () => {
    await tab('Revisar');
    await ribbon('diagram.check').click();
    const pane = dg.locator('[data-testid="check-pane"]');
    await pane.locator('[data-rule="loose"]').waitFor();
    await shot(dg, 'comprobacion');
    await pane.locator('[data-rule="loose"]').getByRole('button', { name: 'Omitir', exact: true }).click();
    await pane.getByRole('button', { name: /Omitidos \(1\)/ }).waitFor();
  });

  await check('Ctrl+S guarda en el mismo archivo el enlace, las filas, los gráficos y lo omitido', async () => {
    await dg.keyboard.press('Control+s');
    for (let i = 0; i < 60 && !saved().pages[0].ignored; i++) await sleep(200);
    const p = saved().pages[0];
    assert.deepEqual(p.ignored, ['loose:c1']);
    assert.equal(p.dataLink.file, 'Equipo.xlsx');
    assert.deepEqual(p.graphics.map((g) => g.kind), ['color', 'bar']);
    assert.deepEqual(p.shapes.slice(0, 2).map((s) => s.row), ['Ana', 'Luis']);
    assert.ok(p.shapes.some((s) => s.deco === 'report'));
  });

  await check('las plantillas muestran su imagen y una se abre en su propia ventana', async () => {
    await dg.getByRole('button', { name: 'Archivo', exact: true }).or(dg.getByRole('tab', { name: 'Archivo', exact: true })).first().click();
    await dg.locator('.nv-backstage').getByRole('button', { name: 'Nuevo desde plantilla…' }).click();
    const box = dg.getByRole('dialog', { name: 'Nuevo desde plantilla' });
    await box.locator('[data-template="flow"] img').waitFor();
    await sleep(800);
    const widths = await box.locator('[data-template] img').evaluateAll((list) => list.map((i) => i.naturalWidth));
    assert.equal(widths.length, 8);
    assert.ok(widths.every((w) => w > 0), `imágenes sin cargar: ${widths}`);
    await shot(dg, 'plantillas');
    await box.locator('[data-template="org"]').click();
    const other = await windowFor((u) => u.searchParams.get('template') === 'org');
    await other.locator('.dg-shapes [data-shape-id]').first().waitFor();
    assert.ok((await other.locator('.dg-shapes [data-shape-id]').count()) >= 10);
    await shot(other, 'organigrama');
  });

  await check('una galería guardada en el equipo vuelve a salir, con sus imágenes', async () => {
    const other = pages().find((p) => new URL(p.url()).searchParams.get('template') === 'org');
    await other.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const font = { family: 'Segoe UI', size: 13, color: '#1b1b1b', bold: false, italic: false, underline: false, align: 'center', valign: 'middle' };
          const style = { fill: '#4472c4', stroke: '#2f4f6f', strokeWidth: 1, dash: 'solid', opacity: 1, shadow: false };
          const master = { id: '1', name: 'Pieza', shapes: [{ id: 'm1', stencil: 'rect', x: 0, y: 0, w: 120, h: 70, rot: 0, text: '', style, font, locked: false }], connectors: [], width: 120, height: 70 };
          const asked = indexedDB.open('nova-diagram-galleries', 1);
          asked.onupgradeneeded = () => asked.result.createObjectStore(asked.result.objectStoreNames[0] ?? 'galleries', { keyPath: 'id' });
          asked.onerror = () => reject(asked.error);
          asked.onsuccess = () => {
            const db = asked.result;
            const store = db.objectStoreNames[0];
            const tx = db.transaction(store, 'readwrite');
            tx.objectStore(store).put({ id: 'prueba', name: 'Mi galería', masters: [master], added: 1 });
            tx.oncomplete = () => (db.close(), resolve());
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await other.reload({ waitUntil: 'load' });
    const gallery = other.locator('[data-gallery="Mi galería"]');
    await gallery.waitFor();
    // folded, as every family of shapes that was not asked for
    await gallery.getByRole('button', { name: 'Mi galería', exact: false }).first().click();
    const image = gallery.locator('[data-master="Pieza"] img');
    for (let i = 0; i < 40 && !(await image.evaluate((e) => e.naturalWidth).catch(() => 0)); i++) await sleep(150);
    assert.ok((await image.evaluate((e) => e.naturalWidth)) > 0);
    await shot(other, 'galeria');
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
