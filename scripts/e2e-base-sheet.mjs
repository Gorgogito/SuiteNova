// End-to-end checks of Nova Base's datasheet (round 2, phase 4): blocks of cells, conditional formats, subdatasheets and relationships over
// several fields. Needs `pnpm dev` running on :1420. Usage: node scripts/e2e-base-sheet.mjs [--shots dir]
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
const dialogs = [];
page.on('dialog', (d) => {
  dialogs.push(`${d.type()}: ${d.message()}`);
  if (d.type() === 'confirm') return void d.accept();
  d.dismiss();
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
const db = (fn, arg) => page.evaluate(fn, arg);
const settle = () => page.waitForTimeout(250);
const rows = (sql) => db((s) => window.__novaBase.ctl.db.execute(s).rows, sql);
const cell = (r, c) => page.locator(`.bs-gridwrap > .bs-grid [role="row"][aria-rowindex="${r + 2}"] [role="gridcell"][aria-colindex="${c + 1}"]`).first();
const cmd = async (name) => page.getByRole('button', { name, exact: true }).first().click();
const viaMenu = async (menu, item) => {
  await page.getByRole('button', { name: menu, exact: true }).first().click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
};

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__novaBase?.ctl.loading === false);

await db(() => {
  const c = window.__novaBase.ctl;
  c.db.execute(`CREATE TABLE Clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, zona TEXT, saldo REAL);
    CREATE TABLE Pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente INTEGER REFERENCES Clientes(id), detalle TEXT, total REAL);
    CREATE TABLE Orden (anio INTEGER, num INTEGER, nota TEXT, PRIMARY KEY (anio, num));
    CREATE TABLE Linea (id INTEGER PRIMARY KEY AUTOINCREMENT, anio INTEGER, num INTEGER, producto TEXT);
    INSERT INTO Clientes (nombre, zona, saldo) VALUES ('Ana','Norte',120.5), ('Luis','Sur',-30), ('Eva','Norte',15), ('Óscar','Sur',-5), ('Marta','Este',900);
    INSERT INTO Pedidos (cliente, detalle, total) VALUES (1,'Lápices',10), (1,'Cuadernos',25.5), (2,'Reglas',7), (4,'Gomas',3), (4,'Tijeras',9), (4,'Pegamento',4);
    INSERT INTO Orden VALUES (2025, 1, 'a'), (2026, 1, 'b');
    INSERT INTO Linea (anio, num, producto) VALUES (2025, 1, 'Lápiz'), (2026, 1, 'Goma'), (2026, 1, 'Cuaderno');`);
  c.db.clearUndo();
  c.touch();
});
await settle();
await db(() => window.__novaBase.ctl.openTable('Clientes'));
await page.waitForSelector('.bs-grid');
await settle();
await page.screenshot();

// the block is reported to the sheet after the screen is drawn: wait for it instead of reading at once
const rangeIs = (text) => page.waitForFunction((t) => document.querySelector('[data-testid="range-info"]')?.textContent === t, text, { timeout: 4000 }).catch(async () => { throw new Error(`expected "${text}", the sheet says "${(await page.locator('[data-testid="range-info"]').count()) ? await page.locator('[data-testid="range-info"]').innerText() : '(no block)'}"`); });
const noRange = () => page.waitForFunction(() => !document.querySelector('[data-testid="range-info"]'), null, { timeout: 4000 }).catch(() => { throw new Error('a block is still selected'); });

await check('a block of cells is drawn with the mouse and counted', async () => {
  const a = await cell(0, 1).boundingBox();
  const b = await cell(2, 2).boundingBox();
  await page.mouse.move(a.x + 20, a.y + 8);
  await page.mouse.down();
  await page.mouse.move(b.x + 20, b.y + 8, { steps: 6 });
  await page.mouse.up();
  await rangeIs('3 × 2 celdas seleccionadas');
  assert.equal(await page.locator('.bs-grid .bs-cell.is-inrange').count(), 6);
  await shot('block');
});

await check('Shift+click and Shift+arrows grow the block from the active cell', async () => {
  await cell(0, 1).click();
  await noRange();
  await cell(3, 3).click({ modifiers: ['Shift'] });
  await rangeIs('4 × 3 celdas seleccionadas');
  await cell(1, 1).click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await rangeIs('3 × 2 celdas seleccionadas');
  await page.keyboard.press('Shift+ArrowUp');
  await rangeIs('2 × 2 celdas seleccionadas');
  await page.keyboard.press('ArrowDown');
  await noRange();
});

await check('Ctrl+Space selects the column, Ctrl+A everything, Escape lets go', async () => {
  await cell(0, 3).click();
  await page.keyboard.press('Control+Space');
  await rangeIs('5 × 1 celdas seleccionadas');
  await page.keyboard.press('Control+a');
  await rangeIs('5 × 4 celdas seleccionadas');
  await page.keyboard.press('Escape');
  await noRange();
});

await check('the column menu selects the column', async () => {
  await page.getByRole('button', { name: /Menú de la columna zona/ }).click();
  await page.getByRole('menuitem', { name: 'Seleccionar columna' }).click();
  await rangeIs('5 × 1 celdas seleccionadas');
});

await check('copy takes the whole block as tab-separated text', async () => {
  await cell(0, 1).click();
  await cell(1, 3).click({ modifiers: ['Shift'] });
  await cmd('Copiar');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(text.replace(/\r\n/g, '\n'), 'Ana\tNorte\t120.5\nLuis\tSur\t-30');
});

await check('paste of one value fills the block, and Delete empties it (keys stay)', async () => {
  await page.evaluate(() => navigator.clipboard.writeText('Oeste'));
  await cell(2, 2).click();
  await cell(3, 2).click({ modifiers: ['Shift'] });
  await cmd('Pegar');
  await settle();
  assert.deepEqual((await rows('SELECT zona FROM Clientes ORDER BY id')).map((r) => r[0]), ['Norte', 'Sur', 'Oeste', 'Oeste', 'Este']);
  await cell(0, 0).click();
  await cell(1, 2).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await settle();
  const r = await rows('SELECT id, nombre, zona FROM Clientes ORDER BY id LIMIT 3');
  assert.deepEqual(r.map((x) => x[0]), [1, 2, 3]); // the key was not touched
  assert.deepEqual(r.slice(0, 2).map((x) => [x[1], x[2]]), [['', ''], ['', '']]);
  await page.keyboard.press('Control+z');
  await settle();
  await db(() => {
    const c = window.__novaBase.ctl;
    c.db.execute(`UPDATE Clientes SET nombre='Ana', zona='Norte' WHERE id=1; UPDATE Clientes SET nombre='Luis', zona='Sur' WHERE id=2; UPDATE Clientes SET zona='Norte' WHERE id=3; UPDATE Clientes SET zona='Sur' WHERE id=4;`);
    c.touch();
  });
  await settle();
});

await check('Ctrl+\' copies the value of the cell above', async () => {
  await cell(2, 1).click();
  await page.keyboard.press("Control+'");
  await settle();
  assert.equal((await rows('SELECT nombre FROM Clientes WHERE id = 3'))[0][0], 'Luis');
  await db(() => window.__novaBase.ctl.db.execute(`UPDATE Clientes SET nombre='Eva' WHERE id=3`));
  await db(() => window.__novaBase.ctl.touch());
  await settle();
});

await check('conditional formatting: a value rule, an expression rule over the record, and the first that holds wins', async () => {
  await cell(0, 3).click();
  await cmd('Formato condicional…');
  await page.getByLabel('Condición de la regla').selectOption('lt');
  await page.getByLabel('Valor de la regla').fill('0');
  await page.getByRole('button', { name: 'Agregar la regla' }).click();
  // an expression over the record, applied to all of it
  await page.getByRole('button', { name: 'Regla nueva' }).click();
  await page.getByLabel('Tipo de regla').selectOption('expr');
  await page.getByLabel('Expresión de la regla').fill('[zona] = "Sur"');
  await page.getByLabel('Aplicar a todo el registro').check();
  await page.getByLabel('Color de fondo', { exact: true }).fill('#cfe2ff');
  await page.getByRole('button', { name: 'Agregar la regla' }).click();
  await shot('conditional-dialog');
  assert.equal(await page.locator('.bs-condlist li').count(), 2);
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  const bg = (r, c) => cell(r, c).evaluate((el) => getComputedStyle(el).backgroundColor);
  // Luis (id 2): saldo -30 → rule 1 (red); zona Sur but the first rule decides for the saldo cell
  assert.equal(await bg(1, 3), 'rgb(248, 215, 218)');
  // Luis: the other cells take rule 2 (blue)
  assert.equal(await bg(1, 1), 'rgb(207, 226, 255)');
  // Ana (Norte, saldo > 0): no look
  assert.notEqual(await bg(0, 3), 'rgb(248, 215, 218)');
  assert.notEqual(await bg(0, 1), 'rgb(207, 226, 255)');
  // Óscar (Sur, -5): saldo red, rest blue
  assert.equal(await bg(3, 3), 'rgb(248, 215, 218)');
  assert.equal(await bg(3, 2), 'rgb(207, 226, 255)');
  assert.equal(await db(() => window.__novaBase.ctl.db.getObject('sheet', 'Clientes').cond.length), 2);
  await shot('conditional-applied');
});

await check('changing the order of the rules changes the result; a rule can be switched off', async () => {
  await cmd('Formato condicional…');
  await page.getByLabel('Subir la regla 2').click();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  // now the record-wide rule is first: Luis's saldo cell is blue
  assert.equal(await cell(1, 3).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(207, 226, 255)');
  await cmd('Formato condicional…');
  await page.getByLabel('Regla activa 1').uncheck();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  assert.equal(await cell(1, 1).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  assert.equal(await cell(1, 3).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(248, 215, 218)');
});

await check('a rule that cannot be read is refused with a message', async () => {
  await cmd('Formato condicional…');
  await page.getByLabel('Tipo de regla').selectOption('expr');
  await page.getByLabel('Expresión de la regla').fill('[saldo] <');
  await page.getByRole('button', { name: 'Agregar la regla' }).click();
  assert.match(await page.locator('.bs-dlgform [role="alert"]').innerText(), /no se entiende/);
  await page.getByRole('button', { name: 'Cancelar' }).click();
});

await check('subdatasheet: + opens the related records under the record, they can be edited and added', async () => {
  const before = await cell(1, 1).boundingBox();
  await page.getByRole('button', { name: 'Expandir la subhoja de datos del registro 1' }).click();
  await page.waitForSelector('.bs-sub');
  assert.match(await page.locator('.bs-sub .bs-subbar').innerText(), /Pedidos/);
  assert.match(await page.locator('.bs-sub .bs-subbar').innerText(), /2 registros/);
  const after = await cell(1, 1).boundingBox();
  assert.ok(after.y > before.y + 60, `the next record moved down (${before.y} → ${after.y})`);
  await shot('subdatasheet');
  // edit a cell of the subdatasheet
  const sub = page.locator('.bs-sub');
  await sub.locator('[role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="3"]').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Lápices HB');
  await page.keyboard.press('Enter');
  await settle();
  assert.equal((await rows('SELECT detalle FROM Pedidos WHERE id = 1'))[0][0], 'Lápices HB');
  // add a record that belongs to the customer
  await sub.getByRole('button', { name: 'Nuevo registro' }).click();
  await settle();
  assert.equal((await rows('SELECT count(*) FROM Pedidos WHERE cliente = 1'))[0][0], 3);
  assert.match(await page.locator('.bs-sub .bs-subbar').innerText(), /3 registros/);
  await page.getByRole('button', { name: 'Contraer la subhoja de datos del registro 1' }).click();
  assert.equal(await page.locator('.bs-sub').count(), 0);
});

await check('Expand all opens every record that has a subdatasheet, and a record with no key shows none', async () => {
  await viaMenu('Subhoja de datos', 'Expandir todo');
  await settle();
  assert.ok((await page.locator('.bs-sub').count()) >= 4);
  const counts = await page.locator('.bs-sub .bs-subbar span').allInnerTexts();
  assert.ok(counts.some((x) => /0 registros/.test(x)), 'Eva has no orders: ' + counts.join(' / '));
  await shot('subdatasheet-all');
  await viaMenu('Subhoja de datos', 'Contraer todo');
  assert.equal(await page.locator('.bs-sub').count(), 0);
});

await check('subdatasheet choice: None removes the + signs, Automatic brings them back', async () => {
  await viaMenu('Subhoja de datos', 'Subhoja de datos…');
  await page.getByRole('radio', { name: /Ninguna/ }).check();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  assert.equal(await page.locator('.bs-exp').count(), 0);
  await viaMenu('Subhoja de datos', 'Subhoja de datos…');
  await page.getByRole('radio', { name: /Automática/ }).check();
  await page.getByRole('button', { name: 'Aceptar' }).click();
  await settle();
  assert.ok((await page.locator('.bs-exp').count()) >= 5);
});

await check('the table that is not the parent of any relationship has no + signs', async () => {
  await db(() => window.__novaBase.ctl.openTable('Pedidos'));
  await page.waitForSelector('.bs-grid');
  await settle();
  assert.equal(await page.locator('.bs-exp').count(), 0);
});

await check('relationships window: a relationship over two fields is created, drawn with two lines and enforced', async () => {
  await db(() => window.__novaBase.ctl.openRelations());
  await page.waitForSelector('.bs-reldiagram svg');
  const lines0 = await page.locator('[data-testid="rel-hit"]').count();
  await page.getByLabel('Tabla secundaria', { exact: true }).selectOption('Linea');
  await page.getByLabel('Tabla principal', { exact: true }).selectOption('Orden');
  await page.getByLabel('Campo secundario').selectOption('anio');
  await page.getByLabel('Campo principal').selectOption('anio');
  await page.getByRole('button', { name: 'Agregar otro par de campos' }).click();
  await page.getByLabel('Par 2: hijo').selectOption('num');
  await page.getByLabel('Par 2: principal').selectOption('num');
  await page.getByLabel('Nueva: al eliminar').selectOption('CASCADE');
  await page.getByRole('button', { name: 'Crear relación' }).click();
  await settle();
  assert.match(await page.locator('.bs-relside .bs-ok').innerText(), /Se creó la relación/);
  assert.equal(await page.locator('[data-testid="rel-hit"]').count(), lines0 + 2);
  assert.match(await page.locator('.bs-rellist').innerText(), /Linea\.anio, num → Orden\.anio, num/);
  await shot('relations-two-fields');
  assert.equal(await db(() => { try { window.__novaBase.ctl.db.insertRow('Linea', { anio: 2030, num: 9, producto: 'X' }); return 'insertó'; } catch (e) { return e.message; } }) !== 'insertó', true);
  // its referential action can be changed afterwards (it used to be locked for several fields)
  await page.getByRole('button', { name: /Linea\.anio, num/ }).click();
  await page.getByLabel('Al eliminar el registro principal').selectOption('RESTRICT');
  await page.getByRole('button', { name: 'Aplicar cambios' }).click();
  await settle();
  assert.equal(await db(() => window.__novaBase.ctl.db.relations().find((r) => r.child === 'Linea').onDelete), 'RESTRICT');
});

await check('a pair of fields that is not a key is refused with a clear message', async () => {
  await page.getByLabel('Tabla secundaria', { exact: true }).selectOption('Linea');
  await page.getByLabel('Tabla principal', { exact: true }).selectOption('Clientes');
  await page.getByRole('button', { name: 'Quitar el par 2' }).click();
  await page.getByLabel('Campo secundario').selectOption('anio');
  await page.getByLabel('Campo principal').selectOption('nombre');
  await page.getByRole('button', { name: 'Crear relación' }).click();
  await settle();
  assert.match(await page.locator('.bs-relside [role="alert"]').innerText(), /clave principal o un campo único/);
});

console.log(results.map((r) => r.join(' — ')).join('\n'));
const bad = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} passed${errors.length ? `; console errors: ${errors.slice(0, 3).join(' || ')}` : ''}`);
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
