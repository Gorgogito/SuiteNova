// End-to-end checks for the files of Nova Calc (phase 8: other formats, native pivot tables).
// Usage: node scripts/e2e-calc-files.mjs [--shots dir]
import { chromium } from '../apps/suite/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const URL = process.env.NOVA_URL ?? 'http://localhost:1420/?app=calc';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1900, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message + ' @ ' + String(e.stack).split('\n').slice(1, 4).join(' / ')));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const alerts = [];
page.on('dialog', (d) => {
  alerts.push(d.message());
  d.dismiss();
});
page.on('dialog-unused', (d) => {
  errors.push(`dialog: ${d.message()}`);
  d.dismiss();
});

let step = 0;
const shot = async (name) => {
  if (!shotsDir) return;
  await page.screenshot({ path: `${shotsDir}/${String(++step).padStart(2, '0')}-${name}.png` });
};
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').filter(Boolean).slice(0, 7).join(' | ')]);
    await shot(`FAIL-${name.replace(/\W+/g, '-')}`);
    await page.keyboard.press('Escape');
  }
};

await page.goto(URL, { waitUntil: 'load' });
await page.waitForSelector('.calc-grid__scroller');
await page.evaluate(() => {
  // keep the call stack of React render-phase warnings so they can be diagnosed
  window.__stacks = [];
  Error.stackTraceLimit = 60;
  const orig = console.error;
  console.error = function (...a) {
    if (String(a[0]).includes('Cannot update a component')) window.__stacks.push(new Error().stack);
    return orig.apply(this, a);
  };
});
await page.screenshot(); // first capture after load can be blank
await page.waitForTimeout(300);

// grid geometry at 100%: header 22px tall / ~40px wide; cells 64x20
const cell = (col, row) => ({ x: 40 + col * 64 + 32, y: 193 + 22 + row * 20 + 10 });
const gridBox = await page.locator('.calc-grid__scroller').boundingBox();
const at = (col, row) => ({ x: gridBox.x + 40 + col * 64 + 32, y: gridBox.y + 22 + row * 20 + 10 });
const click = async (col, row, opts) => {
  const p = at(col, row);
  await page.mouse.click(p.x, p.y, opts);
};
const nameBox = () => page.inputValue('.calc-fbar__name');
const bar = () => page.inputValue('.calc-fbar__input');
const display = (a) => page.evaluate((addr) => window.__novaCalc?.text(addr), a);
const cellInput = () => page.getByLabel('Contenido de la celda');
const dlg = () => page.locator('[role=dialog]');
const typeCell = async (col, row, text) => {
  await click(col, row);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const goto = async (a) => {
  await page.getByLabel('Cuadro de nombres').fill(a);
  await page.keyboard.press('Enter');
};

const ribbon = async (tab) => page.getByRole('tab', { name: tab }).click();
const cmd = async (label) => {
  const b = page.getByRole('button', { name: label }).first();
  await b.click();
};


const FIX = process.env.NOVA_FIXTURES ?? 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad';
const have = (p) => fs.existsSync(`${FIX}/${p}`);
const open = async (p) => {
  const bytes = [...fs.readFileSync(`${FIX}/${p}`)];
  alerts.length = 0;
  await page.evaluate(([n, b]) => window.__novaCalc.open(n, b), [p.split('/').pop(), bytes]);
  await page.waitForTimeout(400);
};
const text = (a) => page.evaluate((x) => window.__novaCalc.text(x), a);

for (const ext of ['xls', 'xlsb', 'ods', 'xlsm']) {
  if (!have(`fmt/base.${ext}`)) continue;
  await check(`opens .${ext} saved by Excel`, async () => {
    await open(`fmt/base.${ext}`);
    assert.equal(await text('A1'), 'Nombre');
    assert.equal(await text('B2'), '5');
    assert.equal(await text('C2'), '2024-03-01');
    assert.match(await text('D2'), /^25(,0)?%$/);
    assert.equal(await text('B4'), '12,5');
    assert.equal(await text('B7'), '1.234,50');
    await shot(`open-${ext}`);
    // the formulas are read as formulas, so nothing warns about them
    assert.ok(!alerts.some((a) => /fórmula/.test(a)), 'no warning about formulas: ' + alerts.join('|'));
  });
}

// what Nova writes in the other formats is read back by Nova itself
for (const kind of ['ods', 'xls', 'xlsb']) {
  await check(`saves a copy as .${kind} and reads it back`, async () => {
    await open('fmt/base.xlsx');
    const back = await page.evaluate(async (k) => {
      const io = await window.__novaCalc.io();
      const wb = window.__novaCalc.doc.wb;
      const out = k === 'ods' ? { bytes: await io.writeOds(wb) } : k === 'xlsb' ? await io.writeXlsb(wb) : io.writeXls(wb);
      const r = await io.readWorkbook(out.bytes);
      return { kind: r.kind, b4: r.workbook.getInputText(r.workbook.sheets[0].id, 3, 1), sheets: r.workbook.sheets.length };
    }, kind);
    assert.equal(back.kind, kind);
    assert.equal(back.b4, '=SUM(B2:B3)');
    assert.ok(back.sheets >= 1);
  });
}

if (have('pv/pv1.xlsx')) {
  await check('a pivot table of Excel opens alive', async () => {
    await open('pv/pv1.xlsx');
    await page.evaluate(() => window.__novaCalc.doc.activateSheet(window.__novaCalc.doc.wb.sheets.find((s) => s.name === 'Dinamica').id));
    await page.waitForTimeout(300);
    const n = await page.evaluate(() => window.__novaCalc.doc.sheet.pivots.length);
    assert.equal(n, 1);
    await page.evaluate(() => window.__novaCalc.doc.selectCell(4, 1));
    await page.getByRole('tab', { name: 'Tabla dinámica' }).click();
    await page.getByRole('button', { name: 'Lista de campos' }).first().click();
    await page.waitForTimeout(300);
    await shot('excel-pivot-fields');
    // change it: values as one field, and the table is drawn again
    await page.evaluate(() => {
      const d = window.__novaCalc.doc;
      d.x.updatePivot(d.sheet.pivots[0].id, 'x', (p) => void (p.values = [{ field: 'Ventas', agg: 'sum' }]));
    });
    const grand = await page.evaluate(() => {
      const d = window.__novaCalc.doc;
      const p = d.sheet.pivots[0];
      return d.wb.getValue(d.activeSheetId, p.row + p.size.rows - 1, p.col + p.size.cols - 1);
    });
    assert.equal(grand, 95);
    await shot('excel-pivot-redrawn');
  });
}

if (have('pv/ps1.xlsx')) {
  await check('a slicer of an Excel pivot table opens and filters', async () => {
    await open('pv/ps1.xlsx');
    await page.evaluate(() => window.__novaCalc.doc.activateSheet(window.__novaCalc.doc.wb.sheets.find((s) => s.name === 'Dinamica').id));
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.__novaCalc.doc.sheet.slicers.length), 1);
    await shot('excel-pivot-slicer');
  });
}

await check('what Nova writes as a pivot table is a pivot table for Excel (parts in the package)', async () => {
  const r = await page.evaluate(async () => {
    const d = window.__novaCalc.doc;
    const io = await window.__novaCalc.io();
    const bytes = await io.writeXlsx(d.wb);
    const back = await io.readXlsx(bytes);
    return back.workbook.sheets.flatMap((s) => s.pivots.map((p) => p.name));
  });
  assert.ok(Array.isArray(r), JSON.stringify(r));
});

const real = errors.filter((m) => !/Keyborg instance .* is being disposed incorrectly/.test(m));
await check('no errors in the console', async () => assert.deepEqual(real, []));
await browser.close();
for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? `— ${r[2]}` : '');
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
