import { describe, expect, it } from 'vitest';
import { ROWS_PER_SHEET, SHEET_W, ganttPrintHtml, printStrips, type PrintChart, type PrintColumn, type PrintRow } from './print';

const col = (id: string, width: number): PrintColumn => ({ id, label: id, width, align: 'left' });
const columns = [col('name', 220), col('duration', 66), col('start', 124), col('finish', 124), col('resources', 120)];
const rows = (n: number): PrintRow[] => Array.from({ length: n }, (_, i) => ({ kind: 'task', number: i + 1, cells: [`Tarea ${i + 1} <&>`, '1d', '', '', ''], indent: 0, summary: false }));
const chart = (width: number): PrintChart => ({ defs: '<defs></defs>', body: '<rect/>', width, snap: 63, centred: [false, false], ticks: [[{ x: 0, w: width, label: 'mar 2025' }], []] });
const html = (n: number, width: number) => ganttPrintHtml({ title: 'Obra <1>', columns, rows: rows(n), chart: chart(width), pageLabel: (p, total) => `${p}/${total}` });

describe('printed sheets of the Gantt chart', () => {
  it('cover the whole chart, without gaps or overlaps, each sheet within its width', () => {
    const strips = printStrips(columns, 3600, 63);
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
    const strips = printStrips(many, 500, 63);
    const seen = strips.flatMap((s) => s.columns.filter((i) => i > 0));
    expect(seen).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(strips.reduce((a, s) => a + (s.chart?.width ?? 0), 0)).toBe(500);
  });

  it('puts every row on some sheet, numbered "page of pages"', () => {
    const page = html(ROWS_PER_SHEET * 2 + 5, 3600);
    const strips = printStrips(columns, 3600, 63).length;
    expect(page.match(/<section class="sheet">/g)).toHaveLength(strips * 3);
    expect(page).toContain(`<footer>${strips * 3}/${strips * 3}</footer>`);
    expect(page).toContain(`Tarea ${ROWS_PER_SHEET * 2 + 5} &lt;&amp;&gt;`);
    expect(page).toContain('<h1>Obra &lt;1&gt;</h1>');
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
