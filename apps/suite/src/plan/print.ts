/**
 * The Gantt chart on paper: A4 landscape sheets with the table beside the bars, the time marks repeated at the top of
 * every sheet and the task names repeated on the left. A project that does not fit is spread over several sheets, down
 * first and then across, as Microsoft Project does.
 */
import { ROW_H } from './ctl';
import { HEAD_H, type Tick } from './timescale';

export interface PrintColumn {
  id: string;
  label: string;
  width: number;
  align: 'left' | 'right';
}

export type PrintRow =
  | {
      kind: 'task';
      number: number;
      cells: string[];
      indent: number;
      summary: boolean;
      /** Colour, bold, italic and fill of its text, as a CSS declaration. */
      style?: string;
    }
  | { kind: 'group'; label: string; depth: number };

export interface PrintChart {
  /** The `<defs>` of the chart and the inner SVG of its rows and bars, with every row and day drawn. */
  defs: string;
  body: string;
  width: number;
  /** The tiers of time marks, top first, and which of them centre their text. */
  ticks: Tick[][];
  /** A slice of the chart ends on a multiple of this width (whole weeks, or days on the hour scale). */
  snap: number;
  centred: boolean[];
}

export interface PrintInput {
  title: string;
  columns: PrintColumn[];
  rows: PrintRow[];
  chart: PrintChart | null;
  /** "Página 2 de 6", in the language of the program. */
  pageLabel: (page: number, pages: number) => string;
}

// A4 landscape inside 10 mm margins, in CSS pixels, and how much the drawing is reduced
const PAPER_W = 1046;
const PAPER_H = 716;
const SCALE = 0.75;
const TITLE_H = 28;
const FOOT_H = 18;
const ID_W = 36;
/** Less room than this beside the table and the chart starts on the next sheet. */
const MIN_CHART = 240;

/** Room across a sheet before reducing it (a few pixels are kept for the borders). */
export const SHEET_W = Math.floor(PAPER_W / SCALE) - 4;
export const ROWS_PER_SHEET = Math.floor((Math.floor((PAPER_H - TITLE_H - FOOT_H) / SCALE) - HEAD_H) / ROW_H);

/** What goes side by side on one column of sheets: some columns of the table and a slice of the chart. */
export interface Strip {
  /** Indexes into the columns. */
  columns: number[];
  chart: { from: number; width: number } | null;
}

export function printStrips(columns: PrintColumn[], chartWidth: number, snap: number, sheetWidth = SHEET_W): Strip[] {
  const strips: Strip[] = [];
  // the name goes with every sheet, so each one can be read on its own
  const name = columns.findIndex((c) => c.id === 'name');
  const repeat = name >= 0 ? [name] : [];
  const widthOf = (list: number[]) => ID_W + list.reduce((a, i) => a + columns[i]!.width, 0);
  const slice = (room: number, from: number) => Math.min(snap > 0 && snap <= room ? Math.floor(room / snap) * snap : room, chartWidth - from);

  let next = 0;
  do {
    const here = strips.length && !(name >= next) ? [...repeat] : [];
    let added = 0;
    while (next < columns.length && (added === 0 || widthOf(here) + columns[next]!.width <= sheetWidth)) {
      here.push(next++);
      added++;
    }
    strips.push({ columns: here, chart: null });
  } while (next < columns.length);

  let from = 0;
  const last = strips[strips.length - 1]!;
  const beside = sheetWidth - widthOf(last.columns);
  if (chartWidth > 0 && beside >= MIN_CHART) {
    last.chart = { from, width: slice(beside, from) };
    from += last.chart.width;
  }
  while (from < chartWidth) {
    const width = slice(Math.max(MIN_CHART, sheetWidth - widthOf(repeat)), from);
    strips.push({ columns: [...repeat], chart: { from, width } });
    from += width;
  }
  return strips;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function tableHtml(input: PrintInput, strip: Strip, rows: PrintRow[]): string {
  const cols = strip.columns.map((i) => ({ i, c: input.columns[i]! }));
  const width = ID_W + cols.reduce((a, x) => a + x.c.width, 0);
  const box = (w: number, text: string, cls = '', pad = 0, style = '') => `<div class="c${cls}" style="width:${w}px${pad ? `;padding-left:${pad}px` : ''}${style ? `;${esc(style)}` : ''}">${esc(text)}</div>`;
  const head = `<div class="r h">${box(ID_W, '#')}${cols.map((x) => box(x.c.width, x.c.label)).join('')}</div>`;
  const body = rows
    .map((r) =>
      r.kind === 'group'
        ? `<div class="r g">${box(ID_W, '')}${box(width - ID_W, r.label, '', 4 + r.depth * 14)}</div>`
        : `<div class="r${r.summary ? ' s' : ''}">${box(ID_W, String(r.number), ' n')}${cols.map((x) => box(x.c.width, r.cells[x.i] ?? '', x.c.align === 'right' ? ' n' : '', x.c.id === 'name' ? 4 + r.indent * 14 : 0, r.style)).join('')}</div>`,
    )
    .join('');
  return `<div class="t" style="width:${width}px">${head}${body}</div>`;
}

function headSvg(chart: PrintChart, from: number, width: number): string {
  const inside = (x: number, w: number) => x < from + width && x + w > from;
  const text = (x: number, y: number, label: string, anchor = 'start') => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="pl-htext">${esc(label)}</text>`;
  const line = (x: number, y1: number, y2: number) => `<line x1="${x}" x2="${x}" y1="${y1}" y2="${y2}" class="pl-line"/>`;
  const levels = chart.ticks.length;
  const h = HEAD_H / levels;
  const tiers = chart.ticks.map((tier, level) => {
    const y = level * h;
    const upper = level < levels - 1;
    const marks = tier
      .filter((k) => inside(k.x, k.w))
      .map((k) => {
        const lines = k.label.split('\n');
        const mid = chart.centred[level]!;
        // an upper mark that began on the sheet before is named again at the left edge, when there is room for it
        if (upper) return line(k.x, y, y + h) + (Math.min(k.x + k.w, from + width) - Math.max(k.x, from) > 44 ? text(Math.max(k.x, from) + 4, y + h / 2 + 4, lines.join(' ')) : '');
        const labels = lines.map((l, i) => text(k.x + (mid ? k.w / 2 : 3), lines.length === 1 ? y + h / 2 + 4 : y + h / 2 - 2 + i * 10, l, mid ? 'middle' : 'start')).join('');
        return (k.weekend ? `<rect x="${k.x}" y="${y}" width="${k.w}" height="${h}" class="pl-weekend"/>` : '') + line(k.x, y, y + h) + labels;
      });
    return (level ? `<line x1="${from}" x2="${from + width}" y1="${y}" y2="${y}" class="pl-line"/>` : '') + marks.join('');
  });
  return `<svg width="${width}" height="${HEAD_H}" viewBox="${from} 0 ${width} ${HEAD_H}"><rect x="${from}" y="0" width="${width}" height="${HEAD_H}" class="pl-head-bg"/>${tiers.join('')}</svg>`;
}

const CSS = `
@page{size:A4 landscape;margin:10mm}
html,body{margin:0;padding:0}body{font:12px 'Segoe UI',Calibri,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{width:${PAPER_W}px;height:${PAPER_H}px;overflow:hidden;display:flex;flex-direction:column;break-after:page}
.sheet:last-child{break-after:auto}
.sheet h1{font-size:15px;margin:0;height:${TITLE_H}px;overflow:hidden;white-space:nowrap}
.sheet footer{height:${FOOT_H}px;margin-top:auto;font-size:10px;text-align:right;color:#555}
.z{zoom:${SCALE};display:flex;align-items:flex-start}
.t{flex:none;border-left:1px solid #999}
.r{display:flex;height:${ROW_H}px;box-sizing:border-box;border-bottom:1px solid #ccc}
.r.h{height:${HEAD_H}px;background:#eee;font-weight:600;border-top:1px solid #999;border-bottom:1px solid #999}
.r.s{font-weight:700}.r.g{background:#f0f0f0;font-weight:600}
.c{flex:none;box-sizing:border-box;padding:0 5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;line-height:${ROW_H - 1}px;border-right:1px solid #ccc}
.h .c{line-height:${HEAD_H - 2}px}.c.n{text-align:right}
.chart{flex:none;display:flex;flex-direction:column;border-left:1px solid #999;border-right:1px solid #999}
svg{display:block;font-family:'Segoe UI',Calibri,sans-serif}
.pl-head-bg{fill:#eee}.pl-line{stroke:#aaa}.pl-grid{stroke:#ddd}.pl-htext{font-size:10px;fill:#333}
.pl-weekend{fill:#000;opacity:.06}.pl-rowbg{fill:none;stroke:#ccc;stroke-width:.5}.pl-grouprow{fill:#f0f0f0}
.pl-today{stroke:#d13438;stroke-width:1.5;stroke-dasharray:4 3}.pl-status{stroke:#0f6cbd;stroke-width:1.5}
.pl-arrow{stroke:#444;stroke-width:1.1;color:#444}.pl-arrow.is-critical{stroke:#c50f1f;color:#c50f1f}
.pl-body{fill:#4a7bd0;stroke:#2f5aa8}.pl-bar.is-critical .pl-body{fill:#e0545f;stroke:#b3202c}
.pl-bar.is-manual .pl-body{stroke:#222;stroke-dasharray:4 2;fill-opacity:.55}
.pl-bar.is-conflict .pl-body{stroke:#ff8c00;stroke-width:2;stroke-dasharray:3 2}.pl-bar.is-late .pl-body{stroke:#c0392b;stroke-width:2}
.pl-progress{fill:#1b3d82;opacity:.85}.pl-bar.is-critical .pl-progress{fill:#7a0f18}
.pl-summary,.pl-milestone{fill:#222}.pl-bar.is-critical .pl-milestone{fill:#b3202c}
.pl-baseline{fill:#999}.pl-baseline-milestone{fill:#fff;stroke:#999;stroke-width:1.5}.pl-slack{fill:#5f8f3e}
.pl-progressline{fill:none;stroke:#b4009e;stroke-width:1.8}.pl-pstart,.pl-pfinish{stroke:#666;stroke-width:1.2;stroke-dasharray:8 3 2 3}.pl-label-inside{font-size:10px}.pl-splitline{stroke:#555;stroke-width:1.5;stroke-dasharray:3 2}.pl-deadline{fill:#c0392b}
.pl-label{font-size:11px;fill:#111}
.pl-linkhandle,.pl-resize,.pl-progress-handle,.pl-linkline{display:none}
`;

/** A standalone page, one `.sheet` per sheet of paper, for printing or saving as PDF. */
export function ganttPrintHtml(input: PrintInput): string {
  const chart = input.chart;
  const strips = printStrips(input.columns, chart?.width ?? 0, chart?.snap ?? 0);
  const blocks: PrintRow[][] = [];
  for (let i = 0; i < Math.max(1, input.rows.length); i += ROWS_PER_SHEET) blocks.push(input.rows.slice(i, i + ROWS_PER_SHEET));
  const pages = strips.length * blocks.length;
  const sheets: string[] = [];
  for (const strip of strips) {
    blocks.forEach((rows, b) => {
      let drawing = '';
      if (chart && strip.chart) {
        const { from, width } = strip.chart;
        const height = rows.length * ROW_H;
        drawing = `<div class="chart">${headSvg(chart, from, width)}<svg width="${width}" height="${height}" viewBox="${from} ${b * ROWS_PER_SHEET * ROW_H} ${width} ${height}"><use href="#pl-print-chart"/></svg></div>`;
      }
      sheets.push(
        `<section class="sheet"><h1>${esc(input.title)}</h1><div class="z">${strip.columns.length ? tableHtml(input, strip, rows) : ''}${drawing}</div><footer>${esc(input.pageLabel(sheets.length + 1, pages))}</footer></section>`,
      );
    });
  }
  // the chart is written once and each sheet shows its own window of it
  const source = chart ? `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${chart.defs}<defs><g id="pl-print-chart">${chart.body}</g></defs></svg>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(input.title)}</title><style>${CSS}</style></head><body>${source}${sheets.join('')}</body></html>`;
}
