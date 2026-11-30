/**
 * The Gantt chart on paper and as a picture. On paper: sheets with the table beside the bars, the time marks repeated at
 * the top of every sheet and the task names repeated on the left; a project that does not fit is spread over several
 * sheets, down first and then across, as Microsoft Project does. The paper, the margins, the scale, the header, the footer
 * and the legend come from the page setup of the project.
 */
import { defaultPage, fillPageText, paperSize, MIN_PAGE_SCALE, PAGE_PLACES, type PageField, type PageSetup, type PageText } from '@suitenova/plan-core';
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
  /** Where what is printed ends, and where it starts (0 = the beginning of the chart). */
  width: number;
  left?: number;
  /** The tiers of time marks, top first, and which of them centre their text. */
  ticks: Tick[][];
  /** A slice of the chart ends on a multiple of this width (whole weeks, or days on the hour scale). */
  snap: number;
  centred: boolean[];
}

/** One entry of the key to the bars: a drawing 30 wide and 12 high. */
export interface LegendItem {
  label: string;
  svg: string;
}

export interface PrintInput {
  title: string;
  columns: PrintColumn[];
  rows: PrintRow[];
  chart: PrintChart | null;
  /** "Página 2 de 6", in the language of the program. */
  pageLabel: (page: number, pages: number) => string;
  /** Page setup (absent = the usual one). */
  page?: PageSetup;
  /** What the fields of the header and footer say, apart from the page numbers. */
  fields?: Partial<Record<PageField, string>>;
  legend?: LegendItem[];
  /** The key for only some of the rows (their positions), for a picture of them. */
  legendOf?: (rows: number[]) => LegendItem[];
}

const PX_PER_MM = 96 / 25.4;
const HEAD_LINE = 28;
const FOOT_LINE = 18;
const LEGEND_LINE = 16;
const LEGEND_ITEM = 150;
const ID_W = 36;
/** Less room than this beside the table and the chart starts on the next sheet. */
const MIN_CHART = 240;

/** What goes side by side on one column of sheets: some columns of the table and a slice of the chart. */
export interface Strip {
  /** Indexes into the columns. */
  columns: number[];
  chart: { from: number; width: number } | null;
}

export function printStrips(columns: PrintColumn[], chartWidth: number, snap: number, sheetWidth: number, opts: { left?: number; repeatName?: boolean } = {}): Strip[] {
  const strips: Strip[] = [];
  // the name goes with every sheet, so each one can be read on its own
  const name = columns.findIndex((c) => c.id === 'name');
  const repeat = name >= 0 && opts.repeatName !== false ? [name] : [];
  const widthOf = (list: number[]) => (list.length ? ID_W : 0) + list.reduce((a, i) => a + columns[i]!.width, 0);
  const left = opts.left ?? 0;
  const slice = (room: number, from: number) => Math.min(snap > 0 && snap <= room ? Math.floor(room / snap) * snap : room, chartWidth - from);

  let next = 0;
  do {
    const here = strips.length && !(name >= next) ? [...repeat] : [];
    let added = 0;
    while (next < columns.length && (added === 0 || widthOf(here.length ? here : [0]) + (here.length ? columns[next]!.width : 0) <= sheetWidth)) {
      here.push(next++);
      added++;
    }
    strips.push({ columns: here, chart: null });
  } while (next < columns.length);

  let from = left;
  const last = strips[strips.length - 1]!;
  const beside = sheetWidth - widthOf(last.columns);
  if (chartWidth > from && beside >= MIN_CHART) {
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

export interface SheetLayout {
  setup: PageSetup;
  /** The sheet inside its margins, in CSS pixels. */
  width: number;
  height: number;
  headerHeight: number;
  footerHeight: number;
  legendHeight: number;
  /** How much the table and the chart are reduced (1 = as on screen). */
  scale: number;
  rowsPerSheet: number;
  strips: Strip[];
  /** The columns that are printed. */
  columns: PrintColumn[];
  rows: PrintRow[];
  /** Number of sheets down. */
  down: number;
}

const written = (t: PageText) => PAGE_PLACES.some((p) => t[p].trim());

/** The columns and cells that are printed: all of them, or only the names when the table is left out. */
function printed(input: PrintInput, setup: PageSetup): { columns: PrintColumn[]; rows: PrintRow[] } {
  if (setup.table) return { columns: input.columns, rows: input.rows };
  const name = input.columns.findIndex((c) => c.id === 'name');
  if (name < 0) return { columns: [], rows: input.rows };
  return { columns: [input.columns[name]!], rows: input.rows.map((r) => (r.kind === 'task' ? { ...r, cells: [r.cells[name] ?? ''] } : r)) };
}

/** How the chart is cut into sheets. */
export function sheetLayout(input: PrintInput): SheetLayout {
  const setup = input.page ?? defaultPage();
  const size = paperSize(setup);
  const width = Math.floor(size.innerWidth * PX_PER_MM);
  const height = Math.floor(size.innerHeight * PX_PER_MM) - 2;
  const headerHeight = written(setup.header) ? HEAD_LINE : 0;
  const footerHeight = written(setup.footer) ? FOOT_LINE : 0;
  const items = setup.legend && input.chart ? (input.legend?.length ?? 0) : 0;
  const legendHeight = items ? Math.ceil(items / Math.max(1, Math.floor(width / LEGEND_ITEM))) * LEGEND_LINE + 6 : 0;
  const { columns, rows } = printed(input, setup);
  const chart = input.chart;

  const at = (percent: number): SheetLayout => {
    const scale = percent / 100;
    // a few pixels are kept for the borders
    const sheetWidth = Math.floor(width / scale) - 4;
    const room = Math.floor((height - headerHeight - footerHeight - legendHeight) / scale) - HEAD_H;
    const rowsPerSheet = Math.max(1, Math.floor(room / ROW_H));
    const strips = printStrips(columns, chart?.width ?? 0, chart?.snap ?? 0, sheetWidth, { left: chart?.left, repeatName: setup.repeatName });
    return { setup, width, height, headerHeight, footerHeight, legendHeight, scale, rowsPerSheet, strips, columns, rows, down: Math.max(1, Math.ceil(rows.length / rowsPerSheet)) };
  };
  if (!setup.fit) return at(setup.scale);
  // the largest drawing that fits in the sheets asked for (never larger than on screen)
  for (let percent = 100; percent > MIN_PAGE_SCALE; percent--) {
    const l = at(percent);
    if (l.strips.length <= setup.fit.wide && l.down <= setup.fit.tall) return l;
  }
  return at(MIN_PAGE_SCALE);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function tableHtml(columns: PrintColumn[], strip: Strip, rows: PrintRow[]): string {
  const cols = strip.columns.map((i) => ({ i, c: columns[i]! }));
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

function headSvg(chart: PrintChart, from: number, width: number, place = ''): string {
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
  return `<svg${place} width="${width}" height="${HEAD_H}" viewBox="${from} 0 ${width} ${HEAD_H}"><rect x="${from}" y="0" width="${width}" height="${HEAD_H}" class="pl-head-bg"/>${tiers.join('')}</svg>`;
}

/** The look of the chart, the same on paper and in a picture. */
const CHART_CSS = `
svg{font-family:'Segoe UI',Calibri,sans-serif}
.pl-head-bg{fill:#eee}.pl-line{stroke:#aaa}.pl-grid{stroke:#ddd}.pl-htext{font-size:10px;fill:#333}
.pl-weekend{fill:#000;opacity:.06}.pl-rowbg{fill:none;stroke:#ccc;stroke-width:.5}.pl-grouprow{fill:#f0f0f0}
.pl-today{stroke:#d13438;stroke-width:1.5;stroke-dasharray:4 3}.pl-status{stroke:#0f6cbd;stroke-width:1.5}
.pl-arrow{fill:none;stroke:#444;stroke-width:1.1;color:#444}.pl-arrow.is-critical{stroke:#c50f1f;color:#c50f1f}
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

const pageCss = (l: SheetLayout): string => {
  const size = paperSize(l.setup);
  const m = l.setup.margins;
  return `
@page{size:${size.width}mm ${size.height}mm;margin:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm}
html,body{margin:0;padding:0}body{font:12px 'Segoe UI',Calibri,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{width:${l.width}px;height:${l.height}px;overflow:hidden;display:flex;flex-direction:column;break-after:page}
.sheet:last-child{break-after:auto}
.sheet header{height:${l.headerHeight}px;font-size:14px;font-weight:600}.sheet footer{height:${l.footerHeight}px;margin-top:auto;font-size:10px;color:#555;align-items:flex-end}
.sheet header,.sheet footer{display:flex;flex:none;gap:12px;overflow:hidden;white-space:nowrap}
.sheet header span,.sheet footer span{flex:1;overflow:hidden;text-overflow:ellipsis}.sheet .center{text-align:center}.sheet .right{text-align:right}
.z{zoom:${l.scale};display:flex;align-items:flex-start;flex:none}
.legend{display:flex;flex-wrap:wrap;flex:none;height:${l.legendHeight}px;margin-top:auto;padding-top:6px;box-sizing:border-box;font-size:10px;overflow:hidden}
.legend+footer{margin-top:0}
.legend div{width:${LEGEND_ITEM}px;height:${LEGEND_LINE}px;display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden}
.t{flex:none;border-left:1px solid #999}
.r{display:flex;height:${ROW_H}px;box-sizing:border-box;border-bottom:1px solid #ccc}
.r.h{height:${HEAD_H}px;background:#eee;font-weight:600;border-top:1px solid #999;border-bottom:1px solid #999}
.r.s{font-weight:700}.r.g{background:#f0f0f0;font-weight:600}
.c{flex:none;box-sizing:border-box;padding:0 5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;line-height:${ROW_H - 1}px;border-right:1px solid #ccc}
.h .c{line-height:${HEAD_H - 2}px}.c.n{text-align:right}
.chart{flex:none;display:flex;flex-direction:column;border-left:1px solid #999;border-right:1px solid #999}
svg{display:block}
${CHART_CSS}`;
};

/** On screen the sheets are shown one under the other with their margins, reduced to the width there is. */
function previewCss(l: SheetLayout, room: number): string {
  const size = paperSize(l.setup);
  const m = l.setup.margins;
  const paper = size.width * PX_PER_MM;
  const zoom = Math.min(1, Math.max(0.1, (room - 36) / paper));
  return `@media screen{html{background:#8a8a8a}body{padding:12px;zoom:${zoom.toFixed(4)}}.sheet{background:#fff;margin:0 auto 12px;box-shadow:0 1px 6px #0006;padding:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;overflow:hidden}}`;
}

const chartSource = (chart: PrintChart) => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${chart.defs}<defs><g id="pl-print-chart">${chart.body}</g></defs></svg>`;

/**
 * A standalone page, one `.sheet` per sheet of paper, for printing or saving as PDF. With `preview` (the width there is,
 * in pixels) the page also looks like sheets on screen.
 */
export function ganttPrintHtml(input: PrintInput, preview?: number): string {
  const l = sheetLayout(input);
  const chart = input.chart;
  const blocks: PrintRow[][] = [];
  for (let i = 0; i < Math.max(1, l.rows.length); i += l.rowsPerSheet) blocks.push(l.rows.slice(i, i + l.rowsPerSheet));
  const pages = l.strips.length * blocks.length;
  const legend = l.legendHeight ? `<div class="legend">${input.legend!.map((i) => `<div><svg width="30" height="12" viewBox="0 0 30 12">${i.svg}</svg>${esc(i.label)}</div>`).join('')}</div>` : '';
  const band = (tag: 'header' | 'footer', text: PageText, page: number) => {
    const values = { project: input.title, ...input.fields, page: String(page), pages: String(pages), pageOf: input.pageLabel(page, pages) };
    return `<${tag}>${PAGE_PLACES.map((p) => `<span class="${p}">${esc(fillPageText(text[p], values))}</span>`).join('')}</${tag}>`;
  };
  const sheets: string[] = [];
  for (const strip of l.strips) {
    blocks.forEach((rows, b) => {
      let drawing = '';
      if (chart && strip.chart) {
        const { from, width } = strip.chart;
        const height = rows.length * ROW_H;
        drawing = `<div class="chart">${headSvg(chart, from, width)}<svg width="${width}" height="${height}" viewBox="${from} ${b * l.rowsPerSheet * ROW_H} ${width} ${height}"><use href="#pl-print-chart"/></svg></div>`;
      }
      const n = sheets.length + 1;
      sheets.push(
        `<section class="sheet">${l.headerHeight ? band('header', l.setup.header, n) : ''}<div class="z">${strip.columns.length ? tableHtml(l.columns, strip, rows) : ''}${drawing}</div>${legend}${l.footerHeight ? band('footer', l.setup.footer, n) : ''}</section>`,
      );
    });
  }
  // the chart is written once and each sheet shows its own window of it
  const source = chart ? chartSource(chart) : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(input.title)}</title><style>${pageCss(l)}${preview ? previewCss(l, preview) : ''}</style></head><body>${source}${sheets.join('')}</body></html>`;
}

// ---------- the picture ----------

export interface PictureOptions {
  table: boolean;
  legend: boolean;
  /** Positions (among the rows shown on screen) of the ones to draw; absent = all of them. */
  only?: number[];
}

/** The CSS of a row, as the attributes SVG text understands. */
function svgLook(style: string): { text: string; fill: string | null } {
  const css = new Map(style.split(';').flatMap((d) => (d.includes(':') ? [[d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()] as [string, string]] : [])));
  const attr = [
    css.has('color') ? `fill:${css.get('color')}` : '',
    css.has('font-style') ? `font-style:${css.get('font-style')}` : '',
    css.has('font-weight') ? `font-weight:${css.get('font-weight')}` : '',
    css.has('text-decoration') ? `text-decoration:${css.get('text-decoration')}` : '',
  ];
  return { text: attr.filter(Boolean).join(';'), fill: css.get('background') ?? null };
}

/** The table and the chart in a single drawing, as large as they are. */
export function ganttPictureSvg(input: PrintInput, opts: PictureOptions): { svg: string; width: number; height: number } {
  const shown = (opts.only ?? input.rows.map((_, i) => i)).filter((i) => i >= 0 && i < input.rows.length);
  const name = input.columns.findIndex((c) => c.id === 'name');
  // without the table the names stay, or the bars could not be told apart
  const cols = input.columns.map((c, i) => ({ c, i })).filter((x) => opts.table || x.i === name);
  const tableW = cols.length ? ID_W + cols.reduce((a, x) => a + x.c.width, 0) : 0;
  const chart = input.chart;
  const left = chart?.left ?? 0;
  const chartW = chart ? Math.max(0, chart.width - left) : 0;
  const width = Math.max(1, Math.ceil(tableW + chartW));
  const rowsH = shown.length * ROW_H;
  const out: string[] = [];

  if (tableW) {
    const cell = (x: number, y: number, w: number, h: number, text: string, right: boolean, pad: number, style = '') =>
      `<svg x="${x}" y="${y}" width="${w}" height="${h}"><text x="${right ? w - 5 : pad}" y="${h / 2 + 4}"${right ? ' text-anchor="end"' : ''}${style ? ` style="${esc(style)}"` : ''}>${esc(text)}</text></svg><line x1="${x + w - 0.5}" x2="${x + w - 0.5}" y1="${y}" y2="${y + h}" class="cl"/>`;
    out.push(`<rect width="${tableW}" height="${HEAD_H}" class="pl-head-bg"/>`, cell(0, 0, ID_W, HEAD_H, '#', false, 5, 'font-weight:600'));
    let x = ID_W;
    for (const { c } of cols) {
      out.push(cell(x, 0, c.width, HEAD_H, c.label, false, 5, 'font-weight:600'));
      x += c.width;
    }
    shown.forEach((at, k) => {
      const r = input.rows[at]!;
      const y = HEAD_H + k * ROW_H;
      if (r.kind === 'group') {
        out.push(`<rect y="${y}" width="${tableW}" height="${ROW_H}" class="pl-grouprow"/>`, cell(ID_W, y, tableW - ID_W, ROW_H, r.label, false, 4 + r.depth * 14, 'font-weight:600'));
      } else {
        const look = svgLook(r.style ?? '');
        const style = [r.summary ? 'font-weight:700' : '', look.text].filter(Boolean).join(';');
        if (look.fill) out.push(`<rect x="${ID_W}" y="${y}" width="${tableW - ID_W}" height="${ROW_H}" style="fill:${esc(look.fill)}"/>`);
        out.push(cell(0, y, ID_W, ROW_H, String(r.number), true, 5, r.summary ? 'font-weight:700' : ''));
        let cx = ID_W;
        for (const { c, i } of cols) {
          out.push(cell(cx, y, c.width, ROW_H, r.cells[i] ?? '', c.align === 'right', c.id === 'name' ? 4 + r.indent * 14 : 5, style));
          cx += c.width;
        }
      }
      out.push(`<line x1="0" x2="${tableW}" y1="${y + ROW_H - 0.5}" y2="${y + ROW_H - 0.5}" class="cl"/>`);
    });
  }

  if (chart && chartW > 0) {
    out.push(headSvg(chart, left, chartW, ` x="${tableW}" y="0"`));
    // rows that follow one another on screen are one window onto the chart
    let k = 0;
    while (k < shown.length) {
      let n = 1;
      while (k + n < shown.length && shown[k + n] === shown[k]! + n) n++;
      out.push(`<svg x="${tableW}" y="${HEAD_H + k * ROW_H}" width="${chartW}" height="${n * ROW_H}" viewBox="${left} ${shown[k]! * ROW_H} ${chartW} ${n * ROW_H}"><use href="#pl-print-chart"/></svg>`);
      k += n;
    }
    out.push(`<line x1="${tableW + 0.5}" x2="${tableW + 0.5}" y1="0" y2="${HEAD_H + rowsH}" class="cl"/>`);
  }

  let height = HEAD_H + rowsH;
  out.push(`<line x1="0" x2="${width}" y1="${HEAD_H - 0.5}" y2="${HEAD_H - 0.5}" class="cl"/>`);
  const items = !opts.legend ? [] : opts.only && input.legendOf ? input.legendOf(shown) : (input.legend ?? []);
  if (items.length) {
    const perLine = Math.max(1, Math.floor(width / LEGEND_ITEM));
    out.push(`<line x1="0" x2="${width}" y1="${height + 0.5}" y2="${height + 0.5}" class="cl"/>`);
    items.forEach((item, i) => {
      const x = (i % perLine) * LEGEND_ITEM + 6;
      const y = height + 4 + Math.floor(i / perLine) * LEGEND_LINE;
      out.push(`<svg x="${x}" y="${y + 2}" width="30" height="12" viewBox="0 0 30 12">${item.svg}</svg><text x="${x + 36}" y="${y + 12}" class="lt">${esc(item.label)}</text>`);
    });
    height += Math.ceil(items.length / perLine) * LEGEND_LINE + 8;
  }
  const css = `${CHART_CSS}text{font-size:12px;fill:#111;white-space:pre}.pl-htext{font-size:10px;fill:#333}.pl-label{font-size:11px}.pl-label-inside{font-size:10px}.lt{font-size:10px}.cl{stroke:#bbb}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${css}</style>${chart ? `${chart.defs}<defs><g id="pl-print-chart">${chart.body}</g></defs>` : ''}<rect width="${width}" height="${height}" fill="#fff"/>${out.join('')}</svg>`;
  return { svg, width, height };
}
