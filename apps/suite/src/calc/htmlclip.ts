/** What Excel, a web page or Word put on the clipboard as HTML: the first table, with the look of each cell. */
import type { Border, Style } from '@suitenova/calc-engine';

export interface HtmlCell {
  text: string;
  style: Partial<Style>;
  colspan: number;
  rowspan: number;
}

const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080', silver: '#c0c0c0', navy: '#000080', maroon: '#800000', teal: '#008080', lime: '#00ff00', aqua: '#00ffff', fuchsia: '#ff00ff' };

export function cssColor(v: string): string | undefined {
  const s = v.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) return `#${m[1]}`;
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
  if (m) return '#' + [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('');
  return NAMED[s];
}

function declarations(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
}

/** CSS rules of the <style> blocks that are simple class or tag selectors (what Excel writes: .xl65 {…}, td {…}). */
function classRules(doc: Document): { tags: Record<string, Record<string, string>>; classes: Record<string, Record<string, string>> } {
  const tags: Record<string, Record<string, string>> = {};
  const classes: Record<string, Record<string, string>> = {};
  for (const st of Array.from(doc.querySelectorAll('style'))) {
    const css = (st.textContent ?? '').replace(/<!--|-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}@]+)\{([^}]*)\}/g)) {
      const body = declarations(m[2]!);
      for (const sel of m[1]!.split(',')) {
        const s = sel.trim();
        const cm = /^(?:td|th)?\.([A-Za-z0-9_-]+)$/.exec(s);
        if (cm) classes[cm[1]!] = { ...classes[cm[1]!], ...body };
        else if (/^(td|th|table|tr)$/i.test(s)) tags[s.toLowerCase()] = { ...tags[s.toLowerCase()], ...body };
      }
    }
  }
  return { tags, classes };
}

/** A CSS border ("1pt solid #000", ".5pt solid windowtext"), or undefined when there is none. */
export function cssBorder(v: string | undefined): Border | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  if (!s || /\b(none|hidden)\b/.test(s)) return undefined;
  const w = /([\d.]+)\s*(pt|px)?/.exec(s);
  const pt = w ? (w[2] === 'px' ? Number(w[1]) * 0.75 : Number(w[1])) : 0.75;
  if (w && pt === 0) return undefined;
  const tokens = s.replace(/rgba?\([^)]*\)/g, (m) => m.replace(/\s+/g, '')).split(/\s+/);
  const colorText = tokens.find((x) => x.startsWith('#') || x.startsWith('rgb') || (x in NAMED));
  const color = colorText ? cssColor(colorText) : undefined;
  let style: Border['style'] = 'thin';
  if (/double/.test(s)) style = 'double';
  else if (/dashed/.test(s)) style = 'dashed';
  else if (/dotted/.test(s)) style = 'dotted';
  else if (pt >= 2.25) style = 'thick';
  else if (pt >= 1.5) style = 'medium';
  else if (pt < 0.5) style = 'hair';
  return color && color !== '#000000' ? { style, color } : { style };
}

function styleOf(d: Record<string, string>): Partial<Style> {
  const st: Partial<Style> = {};
  const fw = d['font-weight'];
  if (fw && (/bold/i.test(fw) || Number(fw) >= 600)) st.bold = true;
  if (/italic|oblique/i.test(d['font-style'] ?? '')) st.italic = true;
  const td = d['text-decoration'] ?? d['text-decoration-line'] ?? '';
  if (/underline/i.test(td)) st.underline = true;
  if (/line-through/i.test(td)) st.strike = true;
  const color = d['color'] ? cssColor(d['color']) : undefined;
  if (color && color !== '#000000') st.color = color;
  const bg = cssColor(d['background-color'] ?? d['background'] ?? d['mso-pattern'] ?? '');
  if (bg && bg !== '#ffffff') st.bg = bg;
  const ta = (d['text-align'] ?? '').toLowerCase();
  if (ta === 'left' || ta === 'center' || ta === 'right') st.hAlign = ta;
  const fs = /^([\d.]+)\s*(pt|px)?$/.exec(d['font-size'] ?? '');
  if (fs) st.fontSize = Math.round(fs[2] === 'px' ? Number(fs[1]) * 0.75 : Number(fs[1]));
  const ff = d['font-family']?.split(',')[0]?.replace(/["']/g, '').trim();
  if (ff && !/^(inherit|initial|sans-serif|serif|monospace)$/i.test(ff)) st.fontName = ff;
  if (/^normal$/i.test(d['white-space'] ?? '')) st.wrap = true;
  const vt = (d['vertical-align'] ?? '').toLowerCase();
  if (vt === 'top') st.vAlign = 'top';
  else if (vt === 'middle') st.vAlign = 'middle';
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const b = cssBorder(d[`border-${side}`] ?? d['border']);
    if (b) st[side] = b;
  }
  const nf = d['mso-number-format']?.replace(/\\/g, '').replace(/^"|"$/g, '');
  if (nf && !/^general$/i.test(nf)) st.numFmt = nf.replace(/&quot;/g, '"');
  return st;
}

/** The cells of the first table found in the HTML, row by row; null when there is none. Text is what the user sees (no markup). */
export function parseClipboardHtml(html: string): HtmlCell[][] | null {
  if (!/<table[\s>]/i.test(html) || typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  const { tags, classes } = classRules(doc);
  const rows: HtmlCell[][] = [];
  for (const tr of Array.from(table.querySelectorAll('tr'))) {
    if (tr.closest('table') !== table) continue;
    const row: HtmlCell[] = [];
    for (const td of Array.from(tr.children)) {
      if (td.tagName !== 'TD' && td.tagName !== 'TH') continue;
      const d: Record<string, string> = { ...(tags['td'] ?? {}) };
      if (td.tagName === 'TH') Object.assign(d, { 'font-weight': 'bold' });
      for (const c of Array.from(td.classList)) Object.assign(d, classes[c]);
      Object.assign(d, declarations(td.getAttribute('style') ?? ''));
      // bold, italic and colour set by inner tags (<b>, <i>, <u>, <font>) when the cell has no rule of its own
      const inner = td.querySelector('b, strong');
      if (inner && !d['font-weight']) d['font-weight'] = 'bold';
      if (td.querySelector('i, em') && !d['font-style']) d['font-style'] = 'italic';
      if (td.querySelector('u') && !d['text-decoration']) d['text-decoration'] = 'underline';
      const bgAttr = td.getAttribute('bgcolor');
      if (bgAttr && !d['background-color'] && !d['background']) d['background-color'] = bgAttr;
      const text = (td.textContent ?? '').replace(/ /g, ' ').replace(/\s*\r?\n\s*/g, ' ').trim();
      row.push({ text, style: styleOf(d), colspan: Math.max(1, Number(td.getAttribute('colspan') ?? 1) || 1), rowspan: Math.max(1, Number(td.getAttribute('rowspan') ?? 1) || 1) });
    }
    rows.push(row);
  }
  return rows.length ? rows : null;
}

/** The plain-text grid and, in a parallel grid, the style of each cell; merged areas are filled with empty cells. */
export function htmlGrid(cells: HtmlCell[][]): { text: string[][]; style: Partial<Style>[][]; merges: { r: number; c: number; rows: number; cols: number }[] } {
  const text: string[][] = [];
  const style: Partial<Style>[][] = [];
  const merges: { r: number; c: number; rows: number; cols: number }[] = [];
  const taken = new Set<string>();
  cells.forEach((row, r) => {
    let c = 0;
    for (const cell of row) {
      while (taken.has(`${r},${c}`)) c++;
      (text[r] ??= [])[c] = cell.text;
      (style[r] ??= [])[c] = cell.style;
      if (cell.colspan > 1 || cell.rowspan > 1) merges.push({ r, c, rows: cell.rowspan, cols: cell.colspan });
      for (let i = 0; i < cell.rowspan; i++) for (let j = 0; j < cell.colspan; j++) if (i || j) taken.add(`${r + i},${c + j}`);
      c += cell.colspan;
    }
  });
  return { text, style, merges };
}

export type HtmlGrid = ReturnType<typeof htmlGrid>;
