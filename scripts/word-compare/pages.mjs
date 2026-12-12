// Counts the pages of each .docx of a folder in Word and on the screen of Nova Writer, and compares them.
// Usage: node scripts/word-compare/pages.mjs <folder>   (needs Word, and `pnpm dev` on :1420)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '../../apps/suite/node_modules/playwright-core/index.mjs';

const dir = path.resolve(process.argv[2] ?? '.');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.docx') && !f.endsWith('.rt.docx') && !f.startsWith('~')).sort();
const q = (s) => `'${s.replaceAll("'", "''")}'`;
const script = `$w = New-Object -ComObject Word.Application; $w.DisplayAlerts = 0; try { foreach ($f in @(${files.map((f) => q(path.join(dir, f))).join(',')})) { $d = $w.Documents.Open($f, $false, $true); $d.ComputeStatistics(2); $d.Close($false) } } finally { $w.Quit() }`;
const word = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split(/\r?\n/).map(Number);

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
await page.goto(process.env.NOVA_URL ?? 'http://localhost:1420/?app=writer', { waitUntil: 'load' });
await page.waitForSelector('.ProseMirror');
let worst = 0;
for (const [i, f] of files.entries()) {
  await page.evaluate(([b, n]) => window.__novaWriter.load(b, n), [fs.readFileSync(path.join(dir, f)).toString('base64'), f]);
  await page.waitForTimeout(3500);
  const nova = await page.evaluate(() => Number(/Página \d+ de (\d+)/.exec(document.body.innerText)?.[1] ?? 0));
  const off = word[i] ? Math.abs(nova - word[i]) / word[i] : 0;
  worst = Math.max(worst, off);
  console.log(`${f.padEnd(26)} Word ${word[i]}  Nova ${nova}  ${(off * 100).toFixed(0)} %`);
}
await browser.close();
console.log(`Mayor diferencia: ${(worst * 100).toFixed(0)} %`);
