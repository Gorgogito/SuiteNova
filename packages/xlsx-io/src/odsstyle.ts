import type { Border, BorderStyle, HAlign, Style, VAlign } from '@suitenova/calc-engine';

type ONode = Record<string, unknown>;
const tagOf = (n: ONode): string => Object.keys(n).find((k) => k !== ':@' && k !== '#text') ?? '';
const kids = (n: ONode): ONode[] => (n[tagOf(n)] as ONode[]) ?? [];
const attrs = (n: ONode): Record<string, string> => {
  const raw = (n[':@'] as Record<string, string>) ?? {};
  const out: Record<string, string> = {};
  for (const k of Object.keys(raw)) out[k.replace(/^@_/, '')] = raw[k]!;
  return out;
};

/** A length of OpenDocument ("2.5cm", "0.5in", "14pt") in pixels at 96 per inch. */
export function lengthPx(v: string | undefined): number | undefined {
  const m = /^(-?[\d.]+)\s*(cm|mm|in|pt|px)?$/.exec(v ?? '');
  if (!m) return undefined;
  const n = Number(m[1]);
  const f = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, px: 1 }[m[2] ?? 'px']!;
  return n * f;
}

interface Raw {
  family: string;
  parent?: string;
  dataStyle?: string;
  cell: Record<string, string>;
  text: Record<string, string>;
  para: Record<string, string>;
  column: Record<string, string>;
  row: Record<string, string>;
}

const BORDER_STYLES: Record<string, BorderStyle> = { solid: 'thin', dashed: 'dashed', dotted: 'dotted', double: 'double', 'double-thin': 'double' };
function border(v: string | undefined): Border | undefined {
  if (!v || v === 'none') return undefined;
  const parts = v.split(/\s+/);
  // the width is a length, or one of the words thin, medium and thick
  const w = parts[0] === 'thick' ? 4 : parts[0] === 'medium' ? 2 : parts[0] === 'thin' ? 1 : (lengthPx(parts[0]) ?? 1);
  const kind = parts.find((p) => BORDER_STYLES[p]);
  const color = parts.find((p) => /^#[0-9a-f]{6}$/i.test(p));
  let style: BorderStyle = kind ? BORDER_STYLES[kind]! : 'thin';
  if (style === 'thin' && w >= 3) style = 'thick';
  else if (style === 'thin' && w >= 1.8) style = 'medium';
  return color ? { style, color: color.toLowerCase() } : { style };
}

/** The date, time and number formats of OpenDocument as formats of Excel. */
function dataFormat(node: ONode): string | undefined {
  const t = tagOf(node);
  const a = attrs(node);
  if (t === 'number:number-style' || t === 'number:percentage-style' || t === 'number:currency-style') {
    let out = '';
    for (const c of kids(node)) {
      const ct = tagOf(c);
      const ca = attrs(c);
      if (ct === 'number:number') {
        // a number without decimal places given is the General format (the way Excel saves it)
        if (ca['number:decimal-places'] === undefined && t === 'number:number-style' && kids(node).length === 1 && ca['number:grouping'] !== 'true') return undefined;
        const dec = Number(ca['number:decimal-places'] ?? 0);
        const grouping = ca['number:grouping'] === 'true';
        const minInt = Number(ca['number:min-integer-digits'] ?? 1);
        out += (grouping ? '#,##' : '') + '0'.repeat(Math.max(1, minInt)) + (dec > 0 ? '.' + '0'.repeat(dec) : '');
      } else if (ct === 'number:scientific-number') out += '0.00E+00';
      else if (ct === 'number:currency-symbol') out += `"${textOfNode(c)}"`;
      else if (ct === 'number:text') out += textOfNode(c) === '%' ? '%' : `"${textOfNode(c)}"`;
    }
    if (t === 'number:percentage-style' && !out.includes('%')) out += '%';
    return out || undefined;
  }
  if (t === 'number:date-style' || t === 'number:time-style') {
    let out = '';
    let sawHour = false;
    for (const c of kids(node)) {
      const ct = tagOf(c);
      const ca = attrs(c);
      const long = ca['number:style'] === 'long';
      if (ct === 'number:day') out += long ? 'dd' : 'd';
      else if (ct === 'number:month') out += ca['number:textual'] === 'true' ? (long ? 'mmmm' : 'mmm') : long ? 'mm' : 'm';
      else if (ct === 'number:year') out += long ? 'yyyy' : 'yy';
      else if (ct === 'number:day-of-week') out += long ? 'dddd' : 'ddd';
      else if (ct === 'number:hours') {
        sawHour = true;
        out += long ? 'hh' : 'h';
      } else if (ct === 'number:minutes') out += long ? 'mm' : 'm';
      else if (ct === 'number:seconds') out += long ? 'ss' : 's';
      else if (ct === 'number:am-pm') out += 'AM/PM';
      else if (ct === 'number:text') out += textOfNode(c).replace(/[a-zA-Z]/g, (x) => `\\${x}`);
    }
    void sawHour;
    void a;
    return out || undefined;
  }
  return undefined;
}

function textOfNode(n: ONode): string {
  let s = '';
  for (const c of kids(n)) if (c['#text'] !== undefined) s += String(c['#text']);
  return s;
}

/** The styles of an .ods: cell styles (font, colours, borders, alignment, number format), column widths and row heights, with inheritance. */
export class OdsStyles {
  private raw = new Map<string, Raw>();
  private formats = new Map<string, string>();
  private cache = new Map<string, Style>();

  add(root: ONode[] | undefined): void {
    for (const n of root ?? []) {
      const t = tagOf(n);
      if (t === 'office:document-content' || t === 'office:document-styles' || t === 'office:automatic-styles' || t === 'office:styles') this.add(kids(n));
      else if (t === 'style:style') {
        const a = attrs(n);
        const r: Raw = { family: a['style:family'] ?? '', parent: a['style:parent-style-name'], dataStyle: a['style:data-style-name'], cell: {}, text: {}, para: {}, column: {}, row: {} };
        for (const c of kids(n)) {
          const ct = tagOf(c);
          if (ct === 'style:table-cell-properties') r.cell = attrs(c);
          else if (ct === 'style:text-properties') r.text = attrs(c);
          else if (ct === 'style:paragraph-properties') r.para = attrs(c);
          else if (ct === 'style:table-column-properties') r.column = attrs(c);
          else if (ct === 'style:table-row-properties') r.row = attrs(c);
        }
        this.raw.set(`${r.family}:${a['style:name'] ?? ''}`, r);
      } else if (t.startsWith('number:') && t.endsWith('-style')) {
        const f = dataFormat(n);
        if (f) this.formats.set(attrs(n)['style:name'] ?? '', f);
      }
    }
  }

  private chain(family: string, name: string | undefined): Raw[] {
    const out: Raw[] = [];
    for (let n = name, i = 0; n && i < 20; i++) {
      const r = this.raw.get(`${family}:${n}`);
      if (!r) break;
      out.push(r);
      n = r.parent;
    }
    return out.reverse(); // from the oldest ancestor to the style itself
  }

  /** The number format a cell style carries, by the name of the style. */
  numFmt(styleName: string | undefined): string | undefined {
    const ds = [...this.chain('table-cell', styleName)].reverse().find((r) => r.dataStyle)?.dataStyle;
    return ds ? this.formats.get(ds) : undefined;
  }

  cell(styleName: string | undefined): Style {
    const key = styleName ?? '';
    const hit = this.cache.get(key);
    if (hit) return hit;
    const st: Style = {};
    const merged = { cell: {} as Record<string, string>, text: {} as Record<string, string>, para: {} as Record<string, string> };
    for (const r of this.chain('table-cell', styleName)) {
      Object.assign(merged.cell, r.cell);
      Object.assign(merged.text, r.text);
      Object.assign(merged.para, r.para);
    }
    const { cell, text, para } = merged;
    const fmt = this.numFmt(styleName);
    if (fmt) st.numFmt = fmt;
    if (text['fo:font-weight'] === 'bold' || Number(text['fo:font-weight']) >= 700) st.bold = true;
    if (text['fo:font-style'] === 'italic') st.italic = true;
    if (text['style:text-underline-style'] && text['style:text-underline-style'] !== 'none') st.underline = true;
    if (text['style:text-line-through-style'] && text['style:text-line-through-style'] !== 'none') st.strike = true;
    const color = text['fo:color'];
    if (color && /^#[0-9a-f]{6}$/i.test(color) && color.toLowerCase() !== '#000000') st.color = color.toLowerCase();
    const size = lengthPx(text['fo:font-size']);
    if (size) st.fontSize = Math.round((size * 72) / 96 * 2) / 2;
    const fam = text['style:font-name'] ?? text['fo:font-family'];
    if (fam) st.fontName = fam.replace(/^'|'$/g, '');
    const bg = cell['fo:background-color'];
    if (bg && /^#[0-9a-f]{6}$/i.test(bg)) st.bg = bg.toLowerCase();
    const all = border(cell['fo:border']);
    const top = border(cell['fo:border-top']) ?? all;
    const right = border(cell['fo:border-right']) ?? all;
    const bottom = border(cell['fo:border-bottom']) ?? all;
    const left = border(cell['fo:border-left']) ?? all;
    if (top) st.top = top;
    if (right) st.right = right;
    if (bottom) st.bottom = bottom;
    if (left) st.left = left;
    const ta = para['fo:text-align'];
    const h: HAlign | undefined = ta === 'center' ? 'center' : ta === 'end' || ta === 'right' ? 'right' : ta === 'start' || ta === 'left' ? 'left' : ta === 'justify' ? 'justify' : undefined;
    if (h) st.hAlign = h;
    const va = cell['style:vertical-align'];
    const v: VAlign | undefined = va === 'top' ? 'top' : va === 'middle' ? 'middle' : undefined;
    if (v) st.vAlign = v;
    if (cell['fo:wrap-option'] === 'wrap') st.wrap = true;
    const ml = lengthPx(para['fo:margin-left']);
    if (ml && ml > 0) st.indent = Math.max(1, Math.round(ml / 13.33));
    this.cache.set(key, st);
    return st;
  }

  columnWidth(styleName: string | undefined): number | undefined {
    const r = [...this.chain('table-column', styleName)].reverse().find((x) => x.column['style:column-width']);
    const px = lengthPx(r?.column['style:column-width']);
    return px ? Math.round(px) : undefined;
  }

  rowHeight(styleName: string | undefined): number | undefined {
    const r = [...this.chain('table-row', styleName)].reverse().find((x) => x.row['style:row-height']);
    const px = lengthPx(r?.row['style:row-height']);
    return px ? Math.round(px) : undefined;
  }
}
