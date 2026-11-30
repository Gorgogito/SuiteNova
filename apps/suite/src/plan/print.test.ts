import { describe, expect, it } from 'vitest';
import { defaultPage, type PageSetup } from '@suitenova/plan-core';
import { ganttPictureSvg, ganttPrintHtml, printStrips, sheetLayout, type PrintChart, type PrintColumn, type PrintInput, type PrintRow } from './print';

const col = (id: string, width: number): PrintColumn => ({ id, label: id, width, align: 'left' });
const columns = [col('name', 220), col('duration', 66), col('start', 124), col('finish', 124), col('resources', 120)];
const rows = (n: number): PrintRow[] => Array.from({ length: n }, (_, i) => ({ kind: 'task', number: i + 1, cells: [`Tarea ${i + 1} <&>`, '1d', '', '', ''], indent: 0, summary: false }));
const chart = (width: number): PrintChart => ({ defs: '<defs></defs>', body: '<rect/>', width, snap: 63, centred: [false, false], ticks: [[{ x: 0, w: width, label: 'mar 2025' }], []] });
const input = (n: number, width: number, page: Partial<PageSetup> = {}): PrintInput => ({ title: 'Obra <1>', columns, rows: rows(n), chart: chart(width), pageLabel: (p, total) => `${p}/${total}`, page: { ...defaultPage(), ...page } });
const html = (n: number, width: number) => ganttPrintHtml(input(n, width));
// what fits on the usual sheet: A4 lying down, at 75 %
const usual = sheetLayout(input(1, 100));
const SHEET_W = Math.floor(usual.width / usual.scale) - 4;
const ROWS_PER_SHEET = usual.rowsPerSheet;

describe('printed sheets of the Gantt chart', () => {
  it('cover the whole chart, without gaps or overlaps, each sheet within its width', () => {
    const strips = printStrips(columns, 3600, 63, SHEET_W);
    let at = 0;
    for (const s of strips) {
      const table = 36 + s.columns.reduce((a, i) => a + columns[i]!.width, 0);
      expect(table + (s.chart?.width ?? 0)).toBeLessThanOrEqual(SHEET_W);
      if (!s.chart) continue;
      expect(s.chart.from).toBe(at);
      at += s.chart.width;
      if (at < 3600) expect(s.chart.width % 63).toBe(0);
    }
    expect(at).toBe(3600);
    // every column is printed once; the name goes on every sheet
    expect(strips[0]!.columns).toEqual([0, 1, 2, 3, 4]);
    expect(strips.slice(1).every((s) => s.columns.join() === '0')).toBe(true);
  });

  it('spreads many columns over several sheets and still prints each one', () => {
    const many = [col('name', 220), ...Array.from({ length: 14 }, (_, i) => col(`c${i}`, 150))];
    const strips = printStrips(many, 500, 63, SHEET_W);
    const seen = strips.flatMap((s) => s.columns.filter((i) => i > 0));
    expect(seen).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(strips.reduce((a, s) => a + (s.chart?.width ?? 0), 0)).toBe(500);
  });

  it('puts every row on some sheet, numbered "page of pages"', () => {
    const page = html(ROWS_PER_SHEET * 2 + 5, 3600);
    const strips = printStrips(columns, 3600, 63, SHEET_W).length;
    expect(page.match(/<section class="sheet">/g)).toHaveLength(strips * 3);
    expect(page).toContain(`<span class="right">${strips * 3}/${strips * 3}</span></footer>`);
    expect(page).toContain(`Tarea ${ROWS_PER_SHEET * 2 + 5} &lt;&amp;&gt;`);
    expect(page).toContain('<header><span class="left">Obra &lt;1&gt;</span>');
    // the chart is written once and repeated by reference
    expect(page.match(/id="pl-print-chart"/g)).toHaveLength(1);
    expect(page.match(/href="#pl-print-chart"/g)!.length).toBe(strips * 3);
    // the month is named again on every sheet it crosses
    expect(page.match(/>mar 2025</g)!.length).toBe(strips * 3);
  });

  it('prints three tiers of time marks and the style of each row', () => {
    const three: PrintChart = { ...chart(200), centred: [false, false, true], ticks: [[{ x: 0, w: 200, label: '2025' }], [{ x: 0, w: 200, label: 'mar' }], [{ x: 0, w: 28, label: 'L\n3' }]] };
    const page = ganttPrintHtml({ title: 'x', columns, rows: [{ kind: 'task', number: 1, cells: ['a'], indent: 0, summary: false, style: 'color:#ff0000;font-style:italic' }], chart: three, pageLabel: () => '' });
    for (const label of ['>2025<', '>mar<', '>L<', '>3<']) expect(page).toContain(label);
    expect(page).toContain(';color:#ff0000;font-style:italic">a</div>');
  });

  it('prints a small project on a single sheet', () => {
    expect(html(3, 200).match(/<section class="sheet">/g)).toHaveLength(1);
  });
});

describe('page setup', () => {
  it('gives the printer the paper and the margins chosen', () => {
    expect(ganttPrintHtml(input(3, 200))).toContain('@page{size:297mm 210mm;margin:10mm 10mm 10mm 10mm}');
    expect(ganttPrintHtml(input(3, 200, { paper: 'letter', landscape: false, margins: { top: 20, right: 5, bottom: 15, left: 8 } }))).toContain('@page{size:215.9mm 279.4mm;margin:20mm 5mm 15mm 8mm}');
  });

  it('holds more rows on a taller sheet or at a smaller scale', () => {
    const tall = sheetLayout(input(200, 200, { landscape: false }));
    const small = sheetLayout(input(200, 200, { scale: 40 }));
    expect(tall.rowsPerSheet).toBeGreaterThan(ROWS_PER_SHEET);
    expect(small.rowsPerSheet).toBeGreaterThan(ROWS_PER_SHEET);
    expect(small.down * small.rowsPerSheet).toBeGreaterThanOrEqual(200);
  });

  it('finds the largest scale that fits the sheets asked for, never above the size on screen', () => {
    const one = sheetLayout(input(80, 3000, { fit: { wide: 1, tall: 1 } }));
    expect([one.strips.length, one.down]).toEqual([1, 1]);
    expect(one.scale).toBeGreaterThan(0.1);
    // one percent more would not fit
    const more = sheetLayout(input(80, 3000, { scale: Math.round(one.scale * 100) + 1 }));
    expect(more.strips.length * more.down).toBeGreaterThan(1);
    expect(sheetLayout(input(2, 100, { fit: { wide: 3, tall: 3 } })).scale).toBe(1);
  });

  it('writes the header and the footer with their fields on every sheet', () => {
    const page = ganttPrintHtml({ ...input(ROWS_PER_SHEET + 1, 100, { header: { left: '&[Project]', center: 'Del &[Comienzo] al &[Fin]', right: '&[Nada]' }, footer: { left: '&[Fecha]', center: 'Hoja &[Página] de &[Páginas]', right: '' } }), fields: { start: '1/3', finish: '9/3', date: 'hoy' } });
    expect(page).toContain('<span class="center">Del 1/3 al 9/3</span><span class="right">&amp;[Nada]</span>');
    expect(page).toContain('<span class="left">hoy</span><span class="center">Hoja 2 de 2</span>');
  });

  it('leaves out the bands that say nothing and gives their room to the rows', () => {
    const none = { left: '', center: '', right: '' };
    const bare = input(100, 100, { header: none, footer: none });
    expect(sheetLayout(bare).rowsPerSheet).toBeGreaterThan(ROWS_PER_SHEET);
    expect(ganttPrintHtml(bare)).not.toMatch(/<(header|footer)>/);
  });

  it('prints the legend on every sheet, in the room it needs', () => {
    const legend = Array.from({ length: 9 }, (_, i) => ({ label: `Marca <${i}>`, svg: '<rect/>' }));
    const withIt = { ...input(100, 100), legend };
    const l = sheetLayout(withIt);
    expect(l.legendHeight).toBe(2 * 16 + 6);
    expect(l.rowsPerSheet).toBeLessThan(ROWS_PER_SHEET);
    const page = ganttPrintHtml(withIt);
    expect(page.match(/<div class="legend">/g)).toHaveLength(l.strips.length * l.down);
    expect(page).toContain('Marca &lt;8&gt;');
    expect(ganttPrintHtml({ ...withIt, page: { ...defaultPage(), legend: false } })).not.toContain('class="legend"');
  });

  it('prints only the names beside the chart when the table is left out, and can drop their repetition', () => {
    const names = sheetLayout(input(3, 3000, { table: false }));
    expect(names.columns.map((c) => c.id)).toEqual(['name']);
    const once = sheetLayout(input(3, 3000, { repeatName: false }));
    expect(once.strips.slice(1).every((s) => s.columns.length === 0)).toBe(true);
    expect(once.strips.reduce((a, s) => a + (s.chart?.width ?? 0), 0)).toBe(3000);
  });

  it('prints only the dates asked for', () => {
    const part = { ...input(3, 0), chart: { ...chart(1260), left: 630 } };
    const strips = sheetLayout(part).strips;
    expect(strips[0]!.chart!.from).toBe(630);
    expect(strips.reduce((a, s) => a + (s.chart?.width ?? 0), 0)).toBe(630);
  });

  it('shows the sheets with their margins in the preview, and not on paper', () => {
    expect(ganttPrintHtml(input(3, 100), 520)).toContain('@media screen');
    expect(html(3, 100)).not.toContain('@media screen');
  });
});

describe('the picture of the chart', () => {
  it('is as large as the table and the chart, with a drawing for each run of rows', () => {
    const all = ganttPictureSvg(input(5, 400), { table: true, legend: false });
    expect(all.width).toBe(36 + 220 + 66 + 124 + 124 + 120 + 400);
    expect(all.height).toBe(44 + 5 * 28);
    expect(all.svg).toContain('Tarea 5 &lt;&amp;&gt;');
    expect(all.svg.match(/href="#pl-print-chart"/g)).toHaveLength(1);
    const some = ganttPictureSvg(input(5, 400), { table: false, legend: false, only: [0, 1, 3] });
    expect(some.width).toBe(36 + 220 + 400);
    expect(some.svg.match(/href="#pl-print-chart"/g)).toHaveLength(2);
    expect(some.svg).not.toContain('Tarea 3 ');
    expect(some.svg).toContain(`viewBox="0 ${3 * 28} 400 28"`);
  });

  it('draws the legend of only the rows chosen', () => {
    const base = { ...input(4, 200), legend: [{ label: 'Todo', svg: '' }], legendOf: (rows: number[]) => [{ label: `Filas ${rows.join('-')}`, svg: '' }] };
    expect(ganttPictureSvg(base, { table: true, legend: true }).svg).toContain('>Todo<');
    expect(ganttPictureSvg(base, { table: true, legend: true, only: [1, 3] }).svg).toContain('>Filas 1-3<');
  });

  it('adds the legend under the rows and keeps the look of each row', () => {
    const legend = [{ label: 'Tarea', svg: '<rect width="10" height="10"/>' }];
    const picture = ganttPictureSvg({ ...input(2, 200), legend, rows: [{ kind: 'group', label: 'Grupo & más', depth: 0 }, { kind: 'task', number: 1, cells: ['a'], indent: 0, summary: true, style: 'color:#ff0000;background:#00ff00' }] }, { table: true, legend: true });
    expect(picture.height).toBeGreaterThan(44 + 2 * 28);
    expect(picture.svg).toContain('fill:#ff0000');
    expect(picture.svg).toContain('style="fill:#00ff00"');
  });
});
