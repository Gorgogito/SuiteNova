import type { ColorRef } from '@suitenova/theme-core';
import { keptAnchor } from './docx/anchor';
import { fontStack, LINE_HEIGHT_CSS, singleLine } from './line-metrics';
import { borderCss, shadeCss, TEXT_EFFECT_CSS, TEXT_EFFECTS, type DropCap, type ParaBorders, type ShadePattern } from './para-format';
import { Schema, type DOMOutputSpec, type MarkSpec, type Node as PMNode, type NodeSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { drawingSvg, partsShapes, type SmartArtParts } from '@suitenova/smartart-core';
import { CHART_COLORS, CLIP_ATTR, chartData, chartSvg, decodeChartClip, encodeChartClip, gridSource, type ChartGrid, type ChartSpec } from '@suitenova/chart-core';
import { fieldInstr } from './docx/shared';
import { displayCode } from './fields';

const svgCache = new WeakMap<object, { w: number; h: number; uri: string }>();

/** El dibujo de un SmartArt de Writer como imagen SVG (data URI); se guarda por objeto de partes, que cambia al editar. */
export function smartArtImage(node: { attrs: Record<string, unknown> }): string {
  const parts = node.attrs.parts as SmartArtParts | null;
  const w = Number(node.attrs.width) || 400;
  const h = Number(node.attrs.height) || 260;
  if (!parts) return '';
  const key = parts as object;
  const hit = svgCache.get(key);
  if (hit && hit.w === w && hit.h === h) return hit.uri;
  const svg = drawingSvg(partsShapes(parts), w * 0.75, h * 0.75, { width: w, height: h });
  const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  svgCache.set(key, { w, h, uri });
  return uri;
}

const chartCache = new WeakMap<object, { w: number; h: number; uri: string }>();

/** Un gráfico de Writer como imagen SVG (data URI) dibujada con el motor compartido; se guarda por objeto de rejilla, que cambia al editar. */
export function chartImage(node: { attrs: Record<string, unknown> }): string {
  const spec = node.attrs.chart as ChartSpec | null;
  const grid = node.attrs.grid as ChartGrid | null;
  const w = Number(node.attrs.width) || 480;
  const h = Number(node.attrs.height) || 288;
  if (!spec || !grid) return '';
  const hit = chartCache.get(grid);
  if (hit && hit.w === w && hit.h === h && (hit as { spec?: unknown }).spec === spec) return hit.uri;
  let uri = '';
  try {
    const colored: ChartSpec = { ...spec, series: spec.series.map((s, i) => ({ ...s, color: s.color ?? CHART_COLORS[i % CHART_COLORS.length] })) };
    const svg = chartSvg(colored, chartData(colored, gridSource(grid), 'es'), 'es', { text: '#333333', grid: '#dddddd', bg: 'transparent' }, w, h);
    uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  } catch {
    uri = '';
  }
  chartCache.set(grid, Object.assign({ w, h, uri }, { spec }));
  return uri;
}

export type Align = 'left' | 'center' | 'right' | 'justify';
export type ListFormat = 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman';

export interface ParagraphStyleDef {
  id: string;
  name: string;
  /** 1-6 for headings (outline level). */
  heading?: number;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  spaceBefore?: number;
  spaceAfter?: number;
  lineHeight?: number;
  align?: Align;
  indentLeft?: number;
  /** Style applied to the paragraph that follows (Enter at the end). */
  next?: string;
  /** The name Word uses for the style ("toc 1", "footnote text"…), when it differs from the id. */
  wordName?: string;
  /** Not offered in the style gallery (used by generated content). */
  hidden?: boolean;
  /** Style it is based on. */
  basedOn?: string;
  /** Tab stops of the style. */
  tabs?: { pos: number; kind: 'left' | 'center' | 'right' | 'decimal' | 'bar'; leader?: string }[];
  underline?: boolean;
  /** The colour as a theme colour: it follows the theme when it changes (`color` is what it is for the theme of the moment). */
  colorRef?: ColorRef;
  /** The font is the theme's `major` (headings) or `minor` (body) one. */
  fontTheme?: 'major' | 'minor';
  /** A character style: it formats letters, not paragraphs. */
  type?: 'character';
  /** The other half of a linked style (the character style of a paragraph style, or the other way round). */
  link?: string;
  strike?: boolean;
  dstrike?: boolean;
  caps?: 'all' | 'small';
  /** Extra space between letters, width of the letters (percent), raise over the baseline and size from which pairs are kerned. */
  spacing?: number;
  scale?: number;
  position?: number;
  kern?: number;
  shadow?: boolean;
  outline?: boolean;
  emboss?: boolean;
  imprint?: boolean;
  vanish?: boolean;
  /** Borders and shading of a paragraph style. */
  border?: ParaBorders;
  shade?: string;
  shadeRef?: ColorRef;
  pattern?: ShadePattern;
}

export const BODY_FONT = 'Calibri';
export const HEADING_FONT = 'Calibri Light';

/** Built-in paragraph styles. Imported DOCX styles are flattened into direct formatting; only these ids are kept. */
export const PARAGRAPH_STYLES: ParagraphStyleDef[] = [
  { id: 'Normal', name: 'Normal' },
  { id: 'Title', name: 'Título', fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 28, spaceAfter: 6, lineHeight: 1 },
  { id: 'Subtitle', name: 'Subtítulo', fontSize: 14, color: '#595959', colorRef: { slot: 'tx1', tint: 0.35 }, spaceAfter: 8 },
  { id: 'Heading1', name: 'Título 1', heading: 1, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 16, color: '#2f5496', colorRef: { slot: 'accent1', tint: -0.25 }, spaceBefore: 12, spaceAfter: 0, next: 'Normal' },
  { id: 'Heading2', name: 'Título 2', heading: 2, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 13, color: '#2f5496', colorRef: { slot: 'accent1', tint: -0.25 }, spaceBefore: 2, spaceAfter: 0, next: 'Normal' },
  { id: 'Heading3', name: 'Título 3', heading: 3, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 12, color: '#1f3763', colorRef: { slot: 'accent1', tint: -0.5 }, spaceBefore: 2, spaceAfter: 0, next: 'Normal' },
  { id: 'Heading4', name: 'Título 4', heading: 4, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 11, italic: true, color: '#2f5496', colorRef: { slot: 'accent1', tint: -0.25 }, spaceBefore: 2, spaceAfter: 0, next: 'Normal' },
  { id: 'Heading5', name: 'Título 5', heading: 5, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 11, color: '#2f5496', colorRef: { slot: 'accent1', tint: -0.25 }, spaceBefore: 2, spaceAfter: 0, next: 'Normal' },
  { id: 'Heading6', name: 'Título 6', heading: 6, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 11, color: '#1f3763', colorRef: { slot: 'accent1', tint: -0.5 }, spaceBefore: 2, spaceAfter: 0, next: 'Normal' },
  { id: 'Quote', name: 'Cita', italic: true, color: '#404040', colorRef: { slot: 'tx1', tint: 0.25 }, align: 'center', indentLeft: 43, spaceBefore: 10, spaceAfter: 8 },
  { id: 'Caption', name: 'Leyenda', fontSize: 9, italic: true, color: '#44546a', colorRef: { slot: 'tx2' }, spaceAfter: 10 },
  { id: 'TOCHeading', name: 'Título de TDC', wordName: 'TOC Heading', hidden: true, fontFamily: HEADING_FONT, fontTheme: 'major', fontSize: 16, color: '#2f5496', colorRef: { slot: 'accent1', tint: -0.25 }, spaceBefore: 12, spaceAfter: 0 },
  { id: 'TOC1', name: 'TDC 1', wordName: 'toc 1', hidden: true, spaceAfter: 5, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'TOC2', name: 'TDC 2', wordName: 'toc 2', hidden: true, spaceAfter: 5, indentLeft: 11, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'TOC3', name: 'TDC 3', wordName: 'toc 3', hidden: true, spaceAfter: 5, indentLeft: 22, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'TOC4', name: 'TDC 4', wordName: 'toc 4', hidden: true, spaceAfter: 5, indentLeft: 33, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'TOC5', name: 'TDC 5', wordName: 'toc 5', hidden: true, spaceAfter: 5, indentLeft: 44, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'TOC6', name: 'TDC 6', wordName: 'toc 6', hidden: true, spaceAfter: 5, indentLeft: 55, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'TableofFigures', name: 'Tabla de ilustraciones', wordName: 'table of figures', hidden: true, spaceAfter: 0, tabs: [{ pos: 451, kind: 'right', leader: 'dot' }] },
  { id: 'Bibliography', name: 'Bibliografía', wordName: 'Bibliography', hidden: true, spaceAfter: 8 },
  { id: 'FootnoteText', name: 'Texto de nota al pie', wordName: 'footnote text', hidden: true, fontSize: 10, spaceAfter: 0, lineHeight: 1 },
  { id: 'EndnoteText', name: 'Texto de nota final', wordName: 'endnote text', hidden: true, fontSize: 10, spaceAfter: 0, lineHeight: 1 },
  { id: 'Header', name: 'Encabezado', wordName: 'header', hidden: true, spaceAfter: 0, lineHeight: 1 },
  { id: 'Footer', name: 'Pie de página', wordName: 'footer', hidden: true, spaceAfter: 0, lineHeight: 1 },
  { id: 'IndexHeading', name: 'Encabezado de índice', wordName: 'index heading', hidden: true, bold: true, spaceBefore: 8, spaceAfter: 4 },
  { id: 'Index1', name: 'Índice 1', wordName: 'index 1', hidden: true, spaceAfter: 0, lineHeight: 1 },
  { id: 'CommentText', name: 'Texto de comentario', wordName: 'annotation text', hidden: true, fontSize: 10, spaceAfter: 0 },
  { id: 'CoverTitle', name: 'Título de portada', wordName: 'Cover Title', hidden: true, fontSize: 36, bold: true, spaceAfter: 12 },
  { id: 'CoverSubtitle', name: 'Subtítulo de portada', wordName: 'Cover Subtitle', hidden: true, fontSize: 16, color: '#595959', spaceAfter: 12 },
  { id: 'CoverMeta', name: 'Datos de portada', wordName: 'Cover Meta', hidden: true, fontSize: 12, color: '#595959', spaceAfter: 2 },
];

/** Built-in character styles. */
export const CHARACTER_STYLES: ParagraphStyleDef[] = [
  { id: 'Strong', name: 'Texto en negrita', type: 'character', wordName: 'Strong', bold: true },
  { id: 'Emphasis', name: 'Énfasis', type: 'character', wordName: 'Emphasis', italic: true },
  { id: 'IntenseEmphasis', name: 'Énfasis intenso', type: 'character', wordName: 'Intense Emphasis', italic: true, color: '#2f5496', colorRef: { slot: 'accent1', tint: -0.25 } },
  { id: 'SubtleEmphasis', name: 'Énfasis sutil', type: 'character', wordName: 'Subtle Emphasis', italic: true, color: '#404040', colorRef: { slot: 'tx1', tint: 0.25 } },
  { id: 'SubtleReference', name: 'Referencia sutil', type: 'character', wordName: 'Subtle Reference', caps: 'small', color: '#5a5a5a', colorRef: { slot: 'tx1', tint: 0.35 } },
  { id: 'IntenseReference', name: 'Referencia intensa', type: 'character', wordName: 'Intense Reference', bold: true, caps: 'small', color: '#4472c4', colorRef: { slot: 'accent1' }, spacing: 0.25 },
  { id: 'BookTitle', name: 'Título del libro', type: 'character', wordName: 'Book Title', bold: true, italic: true, spacing: 0.25 },
];

export const STYLE_BY_ID = new Map([...PARAGRAPH_STYLES, ...CHARACTER_STYLES].map((s) => [s.id, s]));

/** CSS class of a character style. */
export const charStyleClass = (id: string): string => `nw-cs-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;

/** Effective space after for a paragraph without explicit spacing (Word 2013+ defaults). */
export const DEFAULT_SPACE_AFTER = 8;
export const DEFAULT_LINE_HEIGHT = 1.08;
export const DEFAULT_FONT_SIZE = 11;

const ptCss = (n: number) => `${n}pt`;

/** CSS class for a paragraph style id (ids from imported files may contain odd characters). */
export const styleClass = (id: string | null | undefined): string => `nw-style-${(id ?? 'Normal').replace(/[^A-Za-z0-9_-]/g, '_')}`;

function paragraphDOM(node: PMNode): DOMOutputSpec {
  const a = node.attrs;
  const css: string[] = [];
  if (a.align) css.push(`text-align:${a.align}`);
  if (a.indentLeft) css.push(`margin-left:${ptCss(a.indentLeft)}`);
  if (a.indentRight) css.push(`margin-right:${ptCss(a.indentRight)}`);
  if (a.indentFirst) css.push(`text-indent:${ptCss(a.indentFirst)}`);
  if (a.spaceBefore !== null) css.push(`margin-top:${ptCss(a.spaceBefore)}`);
  if (a.spaceAfter !== null) css.push(`margin-bottom:${ptCss(a.spaceAfter)}`);
  // a multiple goes through the font's own line (see line-metrics); exact and «at least» are points
  if (a.lineHeight) css.push(a.lineRule === 'exact' || a.lineRule === 'atLeast' ? `--nw-exact:${a.lineHeight}pt` : `--nw-mult:${a.lineHeight};--nw-exact:initial`);
  css.push(...shadeCss(a.shade, a.pattern), ...borderCss(a.border, a.indentLeft, a.indentRight));
  const attrs: Record<string, string> = { class: `nw-p ${styleClass(a.style)}${a.ins ? ' nw-pins' : ''}${a.del ? ' nw-pdel' : ''}` };
  if (css.length) attrs.style = css.join(';');
  if (a.tag) attrs['data-tag'] = a.tag;
  if (a.tabs?.length) attrs['data-tabs'] = JSON.stringify(a.tabs);
  // borders, shading and drop cap travel with copy and paste
  if (a.border || a.pattern || a.dropCap) attrs['data-pfmt'] = JSON.stringify({ border: a.border, shade: a.shade, pattern: a.pattern, dropCap: a.dropCap });
  if (a.keepLines) attrs['data-keep-lines'] = '1';
  if (a.columnBreakBefore) attrs['data-col-break'] = '1';
  if (a.noLineNumbers) attrs['data-no-ln'] = '1';
  if (a.prChange) {
    attrs.class += ' nw-prchg';
    attrs['data-pr-change'] = JSON.stringify(a.prChange);
    attrs['data-author'] = (a.prChange as PrChange).author;
  }
  return ['p', attrs, 0];
}

const FIELD_PLACEHOLDER: Record<string, string> = { page: '‹nº›', pages: '‹total›', date: '‹fecha›', time: '‹hora›', section: '‹sección›', sectionpages: '‹pág. sección›', numpages: '‹total›', title: '‹título›', author: '‹autor›', filename: '‹archivo›' };

function safeJson(s: string | undefined): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

const px = (pt: number): number => Math.round(((pt * 96) / 72) * 100) / 100;

/** The DOM of a section: width and margins from its page setup, columns from its column definition. */
function sectionDOM(node: PMNode): DOMOutputSpec {
  const a = node.attrs;
  const attrs: Record<string, string> = { class: 'nw-section', 'data-sid': a.id, 'data-start': a.start };
  const p = a.page as { width: number; marginLeft: number; marginRight: number; marginTop: number; marginBottom: number; height: number } | null;
  const c = a.cols as { count: number; space: number; sep: boolean } | null;
  if (p) {
    const w = px(p.width - p.marginLeft - p.marginRight);
    const css = [`width:${w}px`, `margin-left:calc((var(--nw-sheet-w, ${px(p.width)}px) - ${px(p.width)}px) / 2 + ${px(p.marginLeft)}px)`, `--nw-colh:${px(p.height - p.marginTop - p.marginBottom)}px`, `--nw-rowgap:calc(${px(p.marginTop + p.marginBottom)}px + var(--nw-gap, 20px))`];
    if (c && c.count > 1) {
      css.push(`column-count:${c.count}`, `column-gap:${px(c.space)}px`);
      if (c.sep) css.push('column-rule:1px solid #000');
      attrs['data-cols'] = String(c.count);
    }
    attrs.style = css.join(';');
  }
  return ['section', attrs, 0];
}


export interface ImageCrop { l: number; t: number; r: number; b: number }

const PX_PER_PT = 4 / 3;
/** The CSS `filter` that draws the shadow and the glow of a picture (empty when it has none). */
export function pictureFxCss(fx: Record<string, any> | null | undefined): string {
  if (!fx) return '';
  const rgba = (hex: string, alpha: number) => {
    const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, alpha))})`;
  };
  const out: string[] = [];
  const s = fx.shadow;
  if (s) {
    const a = ((s.angle ?? 45) * Math.PI) / 180;
    out.push(`drop-shadow(${(Math.cos(a) * s.dist * PX_PER_PT).toFixed(1)}px ${(Math.sin(a) * s.dist * PX_PER_PT).toFixed(1)}px ${(s.blur * PX_PER_PT).toFixed(1)}px ${rgba(s.color, s.alpha)})`);
  }
  if (fx.glow) out.push(`drop-shadow(0 0 ${(fx.glow.radius * PX_PER_PT).toFixed(1)}px ${rgba(fx.glow.color, fx.glow.alpha)})`);
  return out.join(' ');
}

/** DOM of an image: a plain `img`, or a clipping box around it when it is cropped. */
export function imageDOM(a: Record<string, any>): DOMOutputSpec {
  const crop = a.crop as ImageCrop | null;
  const w: number | null = a.width ? Math.round(a.width) : null;
  const h: number | null = a.height ? Math.round(a.height) : null;
  const outer: string[] = [];
  const tf = [a.rotate ? `rotate(${a.rotate}deg)` : '', a.flipH ? 'scaleX(-1)' : '', a.flipV ? 'scaleY(-1)' : ''].filter(Boolean).join(' ');
  if (tf) outer.push(`transform:${tf}`);
  const bd = a.border as { color: string; width: number } | null;
  if (bd) outer.push(`outline:${bd.width}pt solid ${bd.color}`);
  if (a.wrap === 'left') outer.push('float:left', 'margin:0 12px 6px 0');
  else if (a.wrap === 'right') outer.push('float:right', 'margin:0 0 6px 12px');
  else if (a.wrap === 'top') outer.push('display:block', 'margin:6px auto');
  else if (a.wrap === 'front' || a.wrap === 'behind') outer.push('position:absolute', `left:${a.x ?? 0}px`, `top:${a.y ?? 0}px`, `z-index:${a.wrap === 'behind' ? 0 : 3}`, 'max-width:none');
  const data: Record<string, string> = {};
  if (crop) data['data-crop'] = JSON.stringify(crop);
  if (a.rotate) data['data-rotate'] = String(a.rotate);
  if (a.flipH) data['data-fliph'] = '1';
  if (a.flipV) data['data-flipv'] = '1';
  if (bd) data['data-border'] = JSON.stringify(bd);
  if (a.wrap) data['data-wrap'] = a.wrap;
  const anchored = keptAnchor(a);
  if (anchored) data['data-anchor'] = anchored.key;
  if (a.orig) data['data-orig'] = a.orig;
  if (a.edits) data['data-edits'] = JSON.stringify(a.edits);
  if (a.ocr) data['data-ocr'] = JSON.stringify(a.ocr);
  if (a.png) data['data-png'] = a.png;
  const fxCss = pictureFxCss(a.fx);
  if (a.fx) data['data-fx'] = JSON.stringify(a.fx);
  if (fxCss) outer.push(`filter:${fxCss}`);
  if (a.wrap === 'front' || a.wrap === 'behind') {
    data['data-x'] = String(a.x ?? 0);
    data['data-y'] = String(a.y ?? 0);
  }
  const attrs: Record<string, string> = { src: a.src, alt: a.alt, class: 'nw-image', ...data };
  if (!crop) {
    if (w) attrs.width = String(w);
    if (h) attrs.height = String(h);
    if (outer.length) attrs.style = outer.join(';');
    return ['img', attrs];
  }
  const kx = Math.max(0.05, 1 - crop.l - crop.r);
  const ky = Math.max(0.05, 1 - crop.t - crop.b);
  const bw = w ?? 200;
  const bh = h ?? 150;
  const fw = bw / kx;
  const fh = bh / ky;
  attrs['data-w'] = String(bw);
  attrs['data-h'] = String(bh);
  attrs.style = `position:absolute;max-width:none;width:${fw.toFixed(1)}px;height:${fh.toFixed(1)}px;left:${(-crop.l * fw).toFixed(1)}px;top:${(-crop.t * fh).toFixed(1)}px`;
  const box = ['display:inline-block', 'position:relative', 'overflow:hidden', `width:${bw}px`, `height:${bh}px`, ...outer];
  return ['span', { class: 'nw-imgbox', style: box.join(';') }, ['img', attrs]];
}

const nodes: Record<string, NodeSpec> = {
  /** `theme`: the document theme (`DocTheme` of theme-core); it lives here so that changing it is one step of the undo. */
  doc: { content: 'block+', attrs: { theme: { default: null } } },
  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: {
      /** No space to the neighbouring paragraphs of the same style (Word: contextual spacing). */
      contextual: { default: false },
      align: { default: null },
      indentLeft: { default: 0 },
      indentRight: { default: 0 },
      indentFirst: { default: 0 },
      spaceBefore: { default: null },
      spaceAfter: { default: null },
      lineHeight: { default: null },
      /** How `lineHeight` is read: a multiple of the font size (null), or points: exactly / at least. */
      lineRule: { default: null },
      style: { default: null },
      keepNext: { default: false },
      /** Do not split the paragraph between two pages. */
      keepLines: { default: false },
      /** Outline level 0-8 (Word's outlineLvl); null = body text. */
      outlineLevel: { default: null },
      pageBreakBefore: { default: false },
      /** Start the paragraph in the next column of a column section. */
      columnBreakBefore: { default: false },
      /** Leave this paragraph out of the line numbers of its section. */
      noLineNumbers: { default: false },
      /** Note tag (Nova Notes): to-do box, done, important or question. */
      tag: { default: null },
      /** Custom tab stops: { pos (pt from the left margin), kind, leader }. */
      tabs: { default: null },
      /** Tracked change on the paragraph mark: inserted or deleted (merged with the next paragraph when accepted). */
      ins: { default: null },
      del: { default: null },
      /** Paragraph shading (#rrggbb), a pattern over it and its borders (`ParaBorders`: a line for each side and one between paragraphs). */
      shade: { default: null },
      /** The shading as a theme colour (`ColorRef`), when it is one; `shade` keeps the colour it has now. */
      shadeRef: { default: null },
      border: { default: null },
      pattern: { default: null },
      /** A dropped capital (`DropCap`) made of the first letters. */
      dropCap: { default: null },
      /** Tracked change of the formatting of the paragraph. */
      prChange: { default: null },
    },
    parseDOM: [
      { tag: 'p', getAttrs: (dom) => paraFromDom(dom as HTMLElement, null) },
      ...[1, 2, 3, 4, 5, 6].map((n) => ({ tag: `h${n}`, getAttrs: (dom: HTMLElement | string) => paraFromDom(dom as HTMLElement, `Heading${n}`) })),
    ],
    toDOM: paragraphDOM,
  },
  /** `def`: the list definition of Word (see lists); `restart`: the number it starts again at; `level`: when it is not its depth. */
  bullet_list: {
    group: 'block',
    content: 'list_item+',
    attrs: { def: { default: null }, restart: { default: null }, level: { default: null } },
    parseDOM: [{ tag: 'ul', getAttrs: (dom) => listDomAttrs(dom as HTMLElement) }],
    toDOM: (node) => ['ul', { class: 'nw-ul', ...listDomData(node.attrs) }, 0],
  },
  ordered_list: {
    group: 'block',
    content: 'list_item+',
    attrs: { format: { default: 'decimal' }, start: { default: 1 }, def: { default: null }, restart: { default: null }, level: { default: null } },
    parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ start: Number((dom as HTMLElement).getAttribute('start') ?? 1), ...listDomAttrs(dom as HTMLElement) }) }],
    toDOM: (node) => ['ol', { ...listDomData(node.attrs), class: `nw-ol nw-fmt-${node.attrs.format}`, start: String(node.attrs.start), style: `list-style-type:${LIST_CSS[node.attrs.format as ListFormat]}` }, 0],
  },
  list_item: { content: 'paragraph block*', defining: true, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', { class: 'nw-li' }, 0] },
  page_break: {
    group: 'block',
    atom: true,
    selectable: true,
    parseDOM: [{ tag: 'div.nw-pagebreak' }],
    toDOM: () => ['div', { class: 'nw-pagebreak', contenteditable: 'false' }, ['span', 'Salto de página']],
  },
  // `linebreakReplacement`: al pegar un `<pre>` (o texto con `white-space: pre`), cada salto de línea es uno de estos y no un espacio
  hard_break: { inline: true, group: 'inline', selectable: false, linebreakReplacement: true, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  image: {
    inline: true,
    group: 'inline',
    draggable: true,
    attrs: {
      src: {},
      alt: { default: '' },
      /** Displayed size in px (after cropping). */
      width: { default: null },
      height: { default: null },
      /** Cropped part on each side, as a fraction (0–0.95) of the full picture. */
      crop: { default: null },
      /** Rotation in degrees (0–359) and mirroring. */
      rotate: { default: 0 },
      flipH: { default: false },
      flipV: { default: false },
      /** Outline: colour `#rrggbb` and width in pt. */
      border: { default: null },
      /**
       * Text wrapping: in the line (null), floating left or right with text around it, alone on its lines (`top`), or free in front of
       * (`front`) or behind (`behind`) the text at `x`/`y` px from the paragraph's corner (from the group's corner inside a group).
       */
      wrap: { default: null },
      /** The anchor as Word wrote it (see docx/anchor): kept while the wrapping does not change. */
      anchor: { default: null },
      x: { default: 0 },
      y: { default: 0 },
      /**
       * The original picture (data URI) and the edits made to its pixels (`PixelEdits` of image-core, as plain data): `src` is the original
       * with those edits made. Without edits both are null and `src` is the picture itself.
       */
      orig: { default: null },
      edits: { default: null },
      /**
       * The text read from the picture (OCR) with where each word is, as the shared OCR keeps it (`StoredOcr` of ocr-core; opaque here). It is
       * derived data: it is read again when the picture changes, and it goes in a part of the .docx of its own that Word ignores.
       */
      ocr: { default: null },
      /** When `src` is an SVG (an icon from the gallery): the PNG of the same picture, which goes in the file as the fallback of the SVG. */
      png: { default: null },
      /**
       * Effects around the picture, in points and degrees: `shadow` {color, blur, dist, angle, alpha} and `glow` {color, radius, alpha}
       * (the `PictureFx` of image-core). In the .docx they are the picture's own `a:effectLst`, which Word applies itself.
       */
      fx: { default: null },
    },
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs: (dom) => {
          const el = dom as HTMLElement;
          const json = (k: string) => {
            try {
              return el.dataset[k] ? JSON.parse(el.dataset[k]!) : null;
            } catch {
              return null;
            }
          };
          return {
            src: el.getAttribute('src'),
            alt: el.getAttribute('alt') ?? '',
            width: Number(el.dataset.w ?? el.getAttribute('width')) || null,
            height: Number(el.dataset.h ?? el.getAttribute('height')) || null,
            crop: json('crop'),
            rotate: Number(el.dataset.rotate) || 0,
            flipH: el.dataset.fliph === '1',
            flipV: el.dataset.flipv === '1',
            border: json('border'),
            wrap: el.dataset.wrap || null,
            x: Number(el.dataset.x) || 0,
            y: Number(el.dataset.y) || 0,
            orig: el.dataset.orig || null,
            edits: json('edits'),
            ocr: json('ocr'),
            png: el.dataset.png || null,
            fx: json('fx'),
          };
        },
      },
    ],
    toDOM: (node) => imageDOM(node.attrs),
  },
  /**
   * A field. Page number, page count, date and so on are shown as their value in headers/footers and as a placeholder in
   * the body; fields with a `result` (cross references, captions, merge fields, citations) show the stored result.
   */
  field: {
    inline: true,
    group: 'inline',
    atom: true,
    attrs: { kind: { default: 'page' }, arg: { default: null }, switches: { default: null }, result: { default: null } },
    parseDOM: [
      {
        tag: 'span.nw-field',
        getAttrs: (dom) => {
          const d = (dom as HTMLElement).dataset;
          return { kind: d.kind ?? 'page', arg: d.arg ?? null, switches: d.switches ?? null, result: d.result ?? null };
        },
      },
    ],
    toDOM: (node) => {
      const a = node.attrs;
      const attrs: Record<string, string> = { class: `nw-field nw-field-${a.kind}`, 'data-kind': a.kind };
      if (a.arg) attrs['data-arg'] = a.arg;
      if (a.switches) attrs['data-switches'] = a.switches;
      if (a.result !== null) attrs['data-result'] = a.result;
      // the code of the field, for «show field codes»
      attrs['data-code'] = `{ ${displayCode(fieldInstr(a as never))} }`;
      const shown = a.result ?? FIELD_PLACEHOLDER[a.kind as string] ?? `‹${a.kind}›`;
      return ['span', attrs, shown];
    },
  },
  /** An invisible anchor (a Word bookmark): cross references and tables of contents point at it. */
  bookmark: {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: false,
    attrs: { name: {} },
    parseDOM: [{ tag: 'span.nw-bookmark', getAttrs: (dom) => ({ name: (dom as HTMLElement).dataset.name ?? '' }) }],
    toDOM: (node) => ['span', { class: 'nw-bookmark', 'data-name': node.attrs.name }],
  },
  /** A footnote or endnote reference. The note text travels with it as a document JSON (one or more paragraphs). */
  footnote: {
    inline: true,
    group: 'inline',
    atom: true,
    attrs: { kind: { default: 'footnote' }, id: { default: '' }, body: { default: null }, custom: { default: null } },
    parseDOM: [{ tag: 'span.nw-fnref', getAttrs: (dom) => ({ kind: (dom as HTMLElement).dataset.kind ?? 'footnote', id: (dom as HTMLElement).dataset.id ?? '', body: safeJson((dom as HTMLElement).dataset.body) }) }],
    toDOM: (node) => ['span', { class: 'nw-fnref', 'data-kind': node.attrs.kind, 'data-id': node.attrs.id, 'data-body': JSON.stringify(node.attrs.body ?? null), contenteditable: 'false' }],
  },
  /** An equation, kept as its source (a LaTeX-like linear form) and drawn as MathML. */
  math: {
    inline: true,
    group: 'inline',
    atom: true,
    // `omml` es el OMML original (con sus fuentes y propiedades) y `ommlTex` el código con el que se leyó: si el código no cambió, se guarda el original
    attrs: { tex: { default: '' }, display: { default: false }, omml: { default: null }, ommlTex: { default: null } },
    parseDOM: [
      {
        tag: 'span.nw-math',
        getAttrs: (dom) => {
          const d = (dom as HTMLElement).dataset;
          return { tex: d.tex ?? '', display: d.display === '1', omml: d.omml ? decodeURIComponent(d.omml) : null, ommlTex: d.ommlTex ?? null };
        },
      },
    ],
    toDOM: (node) => ['span', { class: 'nw-math', 'data-tex': node.attrs.tex, 'data-display': node.attrs.display ? '1' : '0', ...(node.attrs.omml ? { 'data-omml': encodeURIComponent(node.attrs.omml), 'data-omml-tex': node.attrs.ommlTex ?? '' } : {}) }, node.attrs.tex],
  },
  /** A shape or text box. Anchored in a paragraph; `wrap` decides how the text flows around it. */
  shape: {
    inline: true,
    group: 'inline',
    content: 'paragraph*',
    isolating: true,
    draggable: false,
    attrs: {
      // sin valor por omisión a propósito: con un atributo obligatorio, ProseMirror no puede crear una forma por su cuenta para
      // «envolver» párrafos (lo hacía al pegar varias líneas, que acababan dentro de un cuadro de texto)
      kind: {},
      width: { default: 120 },
      height: { default: 80 },
      fill: { default: '#ffffff' },
      stroke: { default: '#000000' },
      strokeWidth: { default: 1 },
      rotation: { default: 0 },
      /** Valores de ajuste (los tiradores amarillos) como en `a:avLst`; null = los de la forma por omisión. */
      adj: { default: null },
      /** WordArt: estilo del texto (`fx`, modelo de `wordart-core`) y transformación (`warp`: `prst` y ajustes); null = texto normal. */
      wordart: { default: null },
      /**
       * Freeform: the paths of a custom geometry (`a:custGeom`; `CustPath[]` of shapes-core, in the space of each path) instead of the preset
       * of `kind`. It is what «Convertir en forma» makes of an icon. `fillNone` leaves the inside empty (only the outline shows).
       */
      cust: { default: null },
      fillNone: { default: false },
      /** inline | left | right | front | behind | topBottom */
      wrap: { default: 'inline' },
      /** The anchor as Word wrote it (see docx/anchor): kept while the wrapping does not change. */
      /** Theme style of a Word shape (see docx/shape-style) and the text colour it gives. */
      wstyle: { default: null },
      textColor: { default: null },
      anchor: { default: null },
      /** Offset (px) from the paragraph's top-left for front/behind shapes. */
      x: { default: 0 },
      y: { default: 0 },
      alt: { default: '' },
      id: { default: '' },
    },
    parseDOM: [{ tag: 'span.nw-shape', getAttrs: (dom) => ((dom as HTMLElement).classList.contains('nw-shape-group') ? false : { kind: (dom as HTMLElement).dataset.kind ?? 'rect' }) }],
    toDOM: (node) => {
      const a = node.attrs;
      const css = [`width:${a.width}px`, `height:${a.height}px`];
      if (a.wrap === 'left') css.push('float:left', 'margin:0 10px 6px 0');
      else if (a.wrap === 'right') css.push('float:right', 'margin:0 0 6px 10px');
      else if (a.wrap === 'front' || a.wrap === 'behind') css.push('position:absolute', `left:${a.x}px`, `top:${a.y}px`, `z-index:${a.wrap === 'behind' ? 0 : 3}`);
      else if (a.wrap === 'topBottom') css.push('display:block', 'margin:6px auto');
      if (a.rotation) css.push(`transform:rotate(${a.rotation}deg)`);
      return ['span', { class: `nw-shape nw-shape-${a.kind}`, 'data-kind': a.kind, 'data-wrap': a.wrap, style: css.join(';') }, 0];
    },
  },
  /**
   * A group of shapes (Word's `wpg:wgp`): one object whose children are shapes, pictures (or groups) placed in its own coordinates. A child's
   * `x`/`y` are pixels from the top-left corner of the group; its `wrap` is ignored. The group's size always matches its children
   * (resizing it rewrites theirs); it turns with CSS and its children follow.
   */
  shape_group: {
    inline: true,
    group: 'inline',
    content: '(shape | shape_group | image)+',
    isolating: true,
    draggable: false,
    attrs: {
      width: { default: 120 },
      height: { default: 80 },
      rotation: { default: 0 },
      /** inline | left | right | front | behind | topBottom (like a shape) */
      wrap: { default: 'front' },
      /** The anchor as Word wrote it (see docx/anchor): kept while the wrapping does not change. */
      anchor: { default: null },
      x: { default: 0 },
      y: { default: 0 },
      alt: { default: '' },
      id: { default: '' },
    },
    parseDOM: [{ tag: 'span.nw-shape-group', priority: 60 }],
    toDOM: (node) => {
      const a = node.attrs;
      const css = [`width:${a.width}px`, `height:${a.height}px`];
      if (a.wrap === 'left') css.push('float:left', 'margin:0 10px 6px 0');
      else if (a.wrap === 'right') css.push('float:right', 'margin:0 0 6px 10px');
      else if (a.wrap === 'front' || a.wrap === 'behind') css.push('position:absolute', `left:${a.x}px`, `top:${a.y}px`, `z-index:${a.wrap === 'behind' ? 0 : 3}`);
      else if (a.wrap === 'topBottom') css.push('display:block', 'margin:6px auto');
      if (a.rotation) css.push(`transform:rotate(${a.rotation}deg)`);
      return ['span', { class: 'nw-shape nw-shape-group', 'data-wrap': a.wrap, style: css.join(';') }, 0];
    },
  },
  /**
   * A SmartArt (Word's `dgm:relIds` diagram): an atom that keeps the five parts of the package (`parts`: data, layout, style, colours and
   * the cached drawing, each as XML text) and shows the drawing as an SVG picture. It is edited as a whole (text, layout, style, colours).
   */
  smartart: {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    draggable: false,
    attrs: {
      width: { default: 400 },
      height: { default: 260 },
      /** inline | left | right | front | behind | topBottom */
      wrap: { default: 'inline' },
      /** The anchor as Word wrote it (see docx/anchor): kept while the wrapping does not change. */
      anchor: { default: null },
      x: { default: 0 },
      y: { default: 0 },
      alt: { default: '' },
      id: { default: '' },
      parts: { default: null },
    },
    parseDOM: [{ tag: 'span.nw-smartart', priority: 70 }],
    toDOM: (node) => {
      const a = node.attrs;
      const css = [`width:${a.width}px`, `height:${a.height}px`];
      if (a.wrap === 'left') css.push('float:left', 'margin:0 10px 6px 0');
      else if (a.wrap === 'right') css.push('float:right', 'margin:0 0 6px 10px');
      else if (a.wrap === 'front' || a.wrap === 'behind') css.push('position:absolute', `left:${a.x}px`, `top:${a.y}px`, `z-index:${a.wrap === 'behind' ? 0 : 3}`);
      else if (a.wrap === 'topBottom') css.push('display:block', 'margin:6px auto');
      return ['span', { class: 'nw-smartart', 'data-wrap': a.wrap, title: a.alt || 'SmartArt', style: css.join(';') }, ['img', { src: smartArtImage(node), alt: a.alt || 'SmartArt', draggable: 'false', style: 'width:100%;height:100%;display:block' }]];
    },
  },
  /**
   * A chart (Word's `c:chart` / `cx:chart`): an atom with the chart (`chart`, from the shared engine) and the data grid it points into
   * (`grid`). It is drawn as an SVG picture and edited as a whole in a dialog; the file keeps the values and an embedded workbook.
   */
  chart: {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    draggable: false,
    attrs: {
      width: { default: 480 },
      height: { default: 288 },
      /** inline | left | right | front | behind | topBottom */
      wrap: { default: 'inline' },
      /** The anchor as Word wrote it (see docx/anchor): kept while the wrapping does not change. */
      anchor: { default: null },
      x: { default: 0 },
      y: { default: 0 },
      alt: { default: '' },
      id: { default: '' },
      chart: { default: null },
      grid: { default: null },
      /** The parts of the chart as another program saved them (path → bytes), written back with the changes merged in. */
      raw: { default: null },
    },
    // el gráfico que llevan el portapapeles de Writer, Slides y Calc (`data-nova-chart`), también si viene dentro de una tabla
    parseDOM: [
      {
        tag: `[${CLIP_ATTR}]`,
        priority: 90,
        getAttrs: (dom) => {
          const el = dom as HTMLElement;
          const clip = decodeChartClip(el.getAttribute(CLIP_ATTR) ?? '');
          if (!clip) return false;
          const px = (v: string) => (/^(\d+(?:\.\d+)?)px$/.test(v) ? Number(v.replace('px', '')) : undefined);
          return { chart: clip.chart, grid: clip.grid, width: px(el.style?.width ?? '') ?? 480, height: px(el.style?.height ?? '') ?? 288, wrap: el.dataset?.wrap ?? 'inline' };
        },
      },
      { tag: 'span.nw-chart', priority: 70 },
    ],
    toDOM: (node) => {
      const a = node.attrs;
      const css = [`width:${a.width}px`, `height:${a.height}px`];
      if (a.wrap === 'left') css.push('float:left', 'margin:0 10px 6px 0');
      else if (a.wrap === 'right') css.push('float:right', 'margin:0 0 6px 10px');
      else if (a.wrap === 'front' || a.wrap === 'behind') css.push('position:absolute', `left:${a.x}px`, `top:${a.y}px`, `z-index:${a.wrap === 'behind' ? 0 : 3}`);
      else if (a.wrap === 'topBottom') css.push('display:block', 'margin:6px auto');
      const clip = a.chart && a.grid ? { [CLIP_ATTR]: encodeChartClip({ chart: a.chart as ChartSpec, grid: a.grid as ChartGrid }) } : {};
      return ['span', { class: 'nw-chart', ...clip, 'data-wrap': a.wrap, title: a.alt || 'Gráfico', style: css.join(';') }, ['img', { src: chartImage(node), alt: a.alt || 'Gráfico', draggable: 'false', style: 'width:100%;height:100%;display:block' }]];
    },
  },
  /** A content control (Word's structured document tag) inside a paragraph: text, drop-down, date, check box. */
  content_control: {
    inline: true,
    group: 'inline',
    content: 'inline*',
    isolating: true,
    attrs: { id: { default: '' }, type: { default: 'text' }, tag: { default: '' }, title: { default: '' }, placeholder: { default: '' }, showing: { default: false }, checked: { default: false }, items: { default: null }, dateFormat: { default: 'dd/MM/yyyy' }, lock: { default: null } },
    parseDOM: [{ tag: 'span.nw-cc', getAttrs: (dom) => ({ type: (dom as HTMLElement).dataset.type ?? 'text', tag: (dom as HTMLElement).dataset.tag ?? '', title: (dom as HTMLElement).title }) }],
    toDOM: (node) => ['span', { class: `nw-cc nw-cc-${node.attrs.type}${node.attrs.showing ? ' nw-cc-empty' : ''}`, 'data-type': node.attrs.type, 'data-tag': node.attrs.tag, title: node.attrs.title }, 0],
  },
  /** A content control around whole blocks (rich text). */
  content_control_block: {
    group: 'block',
    content: 'block+',
    isolating: true,
    /** `kind`: rich text, a repeating section, or one item of a repeating section. */
    attrs: { id: { default: '' }, tag: { default: '' }, title: { default: '' }, lock: { default: null }, kind: { default: 'richtext' } },
    parseDOM: [{ tag: 'div.nw-ccb', getAttrs: (dom) => ({ kind: (dom as HTMLElement).dataset.kind ?? 'richtext', tag: (dom as HTMLElement).dataset.tag ?? '', title: (dom as HTMLElement).title }) }],
    toDOM: (node) => ['div', { class: `nw-ccb nw-ccb-${node.attrs.kind}`, 'data-kind': node.attrs.kind, 'data-tag': node.attrs.tag, title: node.attrs.title }, 0],
  },
  /**
   * A generated block: table of contents, table of figures, bibliography or index. The generated paragraphs are its
   * content; "update" rebuilds them from the document.
   */
  generated: {
    group: 'block',
    content: 'block+',
    isolating: true,
    defining: true,
    attrs: { kind: { default: 'toc' }, opts: { default: null }, title: { default: null } },
    parseDOM: [{ tag: 'div.nw-gen' }],
    toDOM: (node) => ['div', { class: `nw-gen nw-gen-${node.attrs.kind}`, 'data-kind': node.attrs.kind }, 0],
  },
  /** A section: the unit that carries page size, margins, columns and the header/footer choice. */
  section: {
    group: 'block',
    content: 'block+',
    attrs: {
      id: { default: '' },
      start: { default: 'nextPage' },
      page: { default: null },
      cols: { default: null },
      titlePg: { default: false },
      header: { default: null },
      footer: { default: null },
      pgNumStart: { default: null },
      pgNumFmt: { default: 'decimal' },
      borders: { default: null },
      lineNumbers: { default: null },
    },
    parseDOM: [{ tag: 'section.nw-section' }],
    toDOM: sectionDOM,
  },
  text: { group: 'inline' },
};

function paraFromDom(dom: HTMLElement, style: string | null) {
  const s = dom.style;
  const pt = (v: string) => (v.endsWith('pt') ? parseFloat(v) : v.endsWith('px') ? (parseFloat(v) * 72) / 96 : 0);
  const fmt = safeJson(dom.dataset?.pfmt) as { border?: ParaBorders; shade?: string; pattern?: ShadePattern; dropCap?: DropCap } | null;
  return {
    ...(fmt ? { border: fmt.border ?? null, shade: fmt.shade ?? null, pattern: fmt.pattern ?? null, dropCap: fmt.dropCap ?? null } : {}),
    style,
    prChange: safeJson(dom.dataset?.prChange) as PrChange | null,
    tag: dom.getAttribute('data-tag'),
    align: (['left', 'center', 'right', 'justify'].includes(s.textAlign) ? s.textAlign : null) as Align | null,
    indentLeft: s.marginLeft ? pt(s.marginLeft) : 0,
    spaceBefore: null,
    spaceAfter: null,
  };
}

/** The definition of a list travels with copy and paste. */
function listDomData(a: Record<string, unknown>): Record<string, string> {
  return a.def || a.restart != null || a.level != null ? { 'data-list': JSON.stringify({ def: a.def, restart: a.restart, level: a.level }) } : {};
}
function listDomAttrs(el: HTMLElement): Record<string, unknown> {
  try {
    return JSON.parse(el.dataset.list ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

const LIST_CSS: Record<ListFormat, string> = { decimal: 'decimal', lowerLetter: 'lower-alpha', upperLetter: 'upper-alpha', lowerRoman: 'lower-roman', upperRoman: 'upper-roman' };

/** Links from imported files must never become `javascript:` or other active URLs in the page. */
export const isSafeHref = (h: string): boolean => /^(https?:|mailto:|tel:|#)/i.test(h.trim());
const safeHref = (h: string): string => (isSafeHref(h) ? h : '#');

/** A mark that is only on or off and draws itself with a class. */
const flag = (name: string, css?: string): MarkSpec => ({
  parseDOM: [{ tag: `span.nw-${name}` }],
  toDOM: () => ['span', { class: `nw-${name}`, ...(css ? { style: css } : {}) }, 0],
});
/** A mark with one number. */
const numeric = (name: string, css: (v: number) => string): MarkSpec => ({
  attrs: { value: {} },
  parseDOM: [{ tag: `span[data-nw-${name}]`, getAttrs: (dom) => ({ value: Number((dom as HTMLElement).getAttribute(`data-nw-${name}`)) || 0 }) }],
  toDOM: (m) => ['span', { class: `nw-${name}`, [`data-nw-${name}`]: String(m.attrs.value), style: css(m.attrs.value) }, 0],
});

const marks: Record<string, MarkSpec> = {
  /** A character style; it is the outermost, so that the direct formatting wins over it. */
  cstyle: {
    attrs: { id: {} },
    parseDOM: [{ tag: 'span[data-cstyle]', getAttrs: (dom) => ({ id: (dom as HTMLElement).dataset.cstyle }) }],
    toDOM: (m) => ['span', { class: charStyleClass(m.attrs.id), 'data-cstyle': m.attrs.id }, 0],
  },
  /** A comment anchor; several comments can cover the same text. */
  comment: {
    attrs: { id: {} },
    inclusive: false,
    excludes: '',
    parseDOM: [{ tag: 'span.nw-comment', getAttrs: (dom) => ({ id: (dom as HTMLElement).dataset.id ?? '' }) }],
    toDOM: (m) => ['span', { class: 'nw-comment', 'data-id': m.attrs.id }, 0],
  },
  /** A tracked insertion. */
  ins: {
    attrs: { id: { default: '' }, author: { default: '' }, date: { default: '' } },
    inclusive: true,
    parseDOM: [{ tag: 'ins.nw-ins', getAttrs: (dom) => ({ id: (dom as HTMLElement).dataset.id ?? '', author: (dom as HTMLElement).dataset.author ?? '', date: (dom as HTMLElement).dataset.date ?? '' }) }],
    toDOM: (m) => ['ins', { class: 'nw-ins', 'data-id': m.attrs.id, 'data-author': m.attrs.author, 'data-date': m.attrs.date }, 0],
  },
  /** A tracked deletion (the text is kept, struck out, until the change is accepted). */
  del: {
    attrs: { id: { default: '' }, author: { default: '' }, date: { default: '' } },
    inclusive: false,
    parseDOM: [{ tag: 'del.nw-del', getAttrs: (dom) => ({ id: (dom as HTMLElement).dataset.id ?? '', author: (dom as HTMLElement).dataset.author ?? '', date: (dom as HTMLElement).dataset.date ?? '' }) }],
    toDOM: (m) => ['del', { class: 'nw-del', 'data-id': m.attrs.id, 'data-author': m.attrs.author, 'data-date': m.attrs.date }, 0],
  },
  /**
   * A tracked change of formatting (Word's `w:rPrChange`): the text keeps the formatting it has now, and `before` is the formatting it had (a list of
   * `{ type, attrs }` marks as JSON) so the change can be rejected. Accepting it only removes this mark.
   */
  fmt: {
    attrs: { id: { default: '' }, author: { default: '' }, date: { default: '' }, before: { default: '[]' } },
    inclusive: false,
    parseDOM: [{ tag: 'span.nw-fmt', getAttrs: (dom) => ({ id: (dom as HTMLElement).dataset.id ?? '', author: (dom as HTMLElement).dataset.author ?? '', date: (dom as HTMLElement).dataset.date ?? '', before: (dom as HTMLElement).dataset.before ?? '[]' }) }],
    toDOM: (m) => ['span', { class: 'nw-fmt', 'data-id': m.attrs.id, 'data-author': m.attrs.author, 'data-date': m.attrs.date, 'data-before': m.attrs.before }, 0],
  },
  /** Proofing language of a run. */
  lang: {
    attrs: { value: {} },
    parseDOM: [{ tag: 'span[lang]', getAttrs: (dom) => ({ value: (dom as HTMLElement).getAttribute('lang') ?? '' }) }],
    toDOM: (m) => ['span', { lang: m.attrs.value }, 0],
  },
  /** «No revisar la ortografía ni la gramática» (`w:noProof`). */
  noproof: {
    parseDOM: [{ tag: 'span[data-noproof]' }],
    toDOM: () => ['span', { 'data-noproof': '1' }, 0],
  },
  /** Small capitals and all capitals. */
  caps: {
    attrs: { value: { default: 'all' } },
    parseDOM: [{ style: 'text-transform=uppercase', getAttrs: () => ({ value: 'all' }) }, { style: 'font-variant=small-caps', getAttrs: () => ({ value: 'small' }) }],
    toDOM: (m) => ['span', { style: m.attrs.value === 'small' ? 'font-variant:small-caps' : 'text-transform:uppercase' }, 0],
  },
  strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }, { style: 'font-weight=700' }, { style: 'font-weight=bold' }], toDOM: () => ['strong', 0] },
  em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
  underline: {
    attrs: { style: { default: 'single' }, color: { default: null } },
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }],
    toDOM: (m) => ['u', { ...(m.attrs.style !== 'single' ? { class: `nw-u-${m.attrs.style}` } : {}), ...(m.attrs.color ? { style: `text-decoration-color:${m.attrs.color}` } : {}) }, 0],
  },
  /** Double strikethrough. */
  ...Object.fromEntries(TEXT_EFFECTS.map((e) => [e, flag(e, TEXT_EFFECT_CSS[e])])),
  /** Hidden text: not shown unless the formatting marks are on. */
  vanish: flag('vanish', 'display:var(--nw-hidden,none)'),
  /** Width of the letters, percent. The width on screen is set by the editor, which measures the words. */
  scale: numeric('scale', () => ''),
  /** Raised (or lowered) over the baseline, points. */
  position: numeric('position', (v) => `vertical-align:${v}pt`),
  /** Size from which the pairs of letters are kerned. */
  kern: numeric('kern', () => 'font-kerning:normal'),
  /** A border around the letters. */
  charborder: {
    attrs: { style: { default: 'single' }, width: { default: 0.5 }, color: { default: null }, space: { default: 0 } },
    parseDOM: [{ tag: 'span[data-charborder]', getAttrs: (dom) => safeJson((dom as HTMLElement).dataset.charborder) as Record<string, unknown> }],
    toDOM: (m) => ['span', { 'data-charborder': JSON.stringify(m.attrs), style: `border:${m.attrs.width}pt ${m.attrs.style === 'double' ? 'double' : m.attrs.style === 'dotted' ? 'dotted' : String(m.attrs.style).startsWith('dash') ? 'dashed' : 'solid'} ${m.attrs.color ?? 'currentColor'};padding:0 ${m.attrs.space}pt` }, 0],
  },
  /** Text effects of Word 2010 (glow, shadow, reflection, outline, fill): their `w14` elements and the CSS that shows them. */
  textfx: {
    attrs: { xml: {}, css: { default: '' } },
    parseDOM: [{ tag: 'span[data-textfx]', getAttrs: (dom) => ({ xml: (dom as HTMLElement).dataset.textfx, css: (dom as HTMLElement).dataset.textfxcss ?? '' }) }],
    toDOM: (m) => ['span', { 'data-textfx': m.attrs.xml, 'data-textfxcss': m.attrs.css, style: m.attrs.css }, 0],
  },
  dstrike: { excludes: 'strike', parseDOM: [{ tag: 'span.nw-dstrike' }], toDOM: () => ['span', { class: 'nw-dstrike' }, 0] },
  /** Character spacing in points (positive expands, negative condenses). */
  spacing: {
    attrs: { value: {} },
    parseDOM: [{ style: 'letter-spacing', getAttrs: (v) => ({ value: parseFloat(v as string) || 0 }) }],
    toDOM: (m) => ['span', { style: `letter-spacing:${m.attrs.value}pt` }, 0],
  },
  strike: { excludes: 'dstrike', parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }, { style: 'text-decoration=line-through' }], toDOM: () => ['s', 0] },
  superscript: { excludes: 'subscript', parseDOM: [{ tag: 'sup' }], toDOM: () => ['sup', 0] },
  subscript: { excludes: 'superscript', parseDOM: [{ tag: 'sub' }], toDOM: () => ['sub', 0] },
  color: {
    /** `ref`: the colour as a point of the theme (`ColorRef`), when it is one; `value` keeps the colour it has now. */
    attrs: { value: {}, ref: { default: null } },
    parseDOM: [{ style: 'color', getAttrs: (v) => ({ value: v as string }) }],
    toDOM: (m) => ['span', { style: `color:${m.attrs.value}` }, 0],
  },
  highlight: {
    attrs: { value: {} },
    parseDOM: [{ style: 'background-color', getAttrs: (v) => ({ value: v as string }) }],
    toDOM: (m) => ['span', { style: `background-color:${m.attrs.value}` }, 0],
  },
  fontFamily: {
    /** `theme`: `major` or `minor` when the font is the one of the theme's headings or body; `value` keeps the name it has now. */
    attrs: { value: {}, theme: { default: null } },
    parseDOM: [{ style: 'font-family', getAttrs: (v) => ({ value: String(v).split(',')[0]!.replace(/["']/g, '').trim() }) }],
    toDOM: (m) => ['span', { style: `font-family:${fontStack(String(m.attrs.value))};--nw-sl:${singleLine(String(m.attrs.value))};${LINE_HEIGHT_CSS}` }, 0],
  },
  fontSize: {
    attrs: { value: {} },
    parseDOM: [{ style: 'font-size', getAttrs: (v) => (String(v).endsWith('pt') ? { value: parseFloat(String(v)) } : String(v).endsWith('px') ? { value: Math.round(((parseFloat(String(v)) * 72) / 96) * 2) / 2 } : false) }],
    toDOM: (m) => ['span', { style: `font-size:${m.attrs.value}pt` }, 0],
  },
  link: {
    attrs: { href: {}, title: { default: null } },
    inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: (dom) => ({ href: (dom as HTMLElement).getAttribute('href'), title: (dom as HTMLElement).getAttribute('title') }) }],
    toDOM: (m) => ['a', { href: safeHref(m.attrs.href), title: m.attrs.title, class: 'nw-link' }, 0],
  },
};

const tNodes = tableNodes({
  tableGroup: 'block',
  cellContent: 'block+',
  cellAttributes: {
    prChange: {
      default: null,
      getFromDOM: (dom) => safeJson((dom as HTMLElement).dataset.prChange),
      setDOMAttr: (value, attrs) => {
        if (value) {
          attrs['data-pr-change'] = JSON.stringify(value);
          attrs['data-author'] = (value as PrChange).author;
        }
      },
    },
    background: {
      default: null,
      getFromDOM: (dom) => (dom as HTMLElement).style.backgroundColor || null,
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `${attrs.style ?? ''};background-color:${value}`;
      },
    },
    vAlign: {
      default: null,
      getFromDOM: (dom) => (dom as HTMLElement).style.verticalAlign || null,
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `${attrs.style ?? ''};vertical-align:${value}`;
      },
    },
    /** Borders set on the cell itself: `{ t, r, b, l }`, each a `{ style, width, color }` or null (no border); they win over the style of the table. */
    borders: {
      default: null,
      getFromDOM: (dom) => {
        try {
          return JSON.parse((dom as HTMLElement).getAttribute('data-borders') ?? 'null');
        } catch {
          return null;
        }
      },
      setDOMAttr: (value, attrs) => {
        if (value) attrs['data-borders'] = JSON.stringify(value);
      },
    },
  },
});
/**
 * A tracked change of the properties of a paragraph, a table or a cell (Word's `w:pPrChange`, `w:tblPrChange`,
 * `w:tcPrChange`): the node keeps the properties it has now, and `before` the ones it had that were not the default.
 */
export interface PrChange {
  id: string;
  author: string;
  date: string;
  before: Record<string, unknown>;
}

/** The properties a tracked change records, of each kind of node. */
export const PR_KEYS: Record<string, readonly string[]> = {
  paragraph: ['style', 'align', 'indentLeft', 'indentRight', 'indentFirst', 'spaceBefore', 'spaceAfter', 'lineHeight', 'lineRule', 'contextual', 'keepNext', 'keepLines', 'outlineLevel', 'pageBreakBefore', 'noLineNumbers', 'tabs', 'shade', 'shadeRef', 'border', 'pattern'],
  table: ['borders', 'align', 'borderColor', 'borderWidth', 'padding', 'tstyle', 'plain', 'topts'],
  table_cell: ['background', 'borders', 'vAlign', 'colwidth'],
};

/** A row of a repeating section: the section it belongs to and which of its items it is. */
export interface RowRepeat {
  id: string;
  title: string;
  tag: string;
  item: number;
}
/** A tracked insertion or deletion of a whole table row (Word's `w:ins` and `w:del` in `w:trPr`). */
export interface RowChange {
  kind: 'ins' | 'del';
  id: string;
  author: string;
  date: string;
}
{
  const row = tNodes.table_row as NodeSpec;
  const dom = row.toDOM!;
  row.attrs = { ...row.attrs, repeat: { default: null }, change: { default: null } };
  row.toDOM = (node) => {
    const { repeat, change } = node.attrs as { repeat: RowRepeat | null; change: RowChange | null };
    if (!repeat && !change) return dom(node);
    const attrs: Record<string, string> = { class: [repeat ? 'nw-row-repeat' : '', change ? `nw-row-${change.kind}` : ''].filter(Boolean).join(' ') };
    if (repeat) attrs['data-repeat'] = JSON.stringify(repeat);
    if (change) {
      attrs['data-change'] = JSON.stringify(change);
      attrs['data-author'] = change.author;
    }
    return ['tr', attrs, 0];
  };
  const json = (s: string | undefined): unknown => {
    try {
      return JSON.parse(s ?? 'null');
    } catch {
      return null;
    }
  };
  row.parseDOM = [{ tag: 'tr', getAttrs: (el) => ({ repeat: json((el as HTMLElement).dataset.repeat), change: json((el as HTMLElement).dataset.change) }) }];
}
// tables carry a flag for visible borders ("Table Grid" in Word)
(tNodes.table as NodeSpec).attrs = {
  borders: { default: true },
  /** Alineación de la tabla en la página (null = a la izquierda). */
  align: { default: null },
  /** Color y grosor (pt) del borde de las celdas. */
  borderColor: { default: null },
  borderWidth: { default: null },
  /** Margen interior de las celdas en pt: { x, y }. */
  padding: { default: null },
  /** La primera fila es de encabezado (Word la repite en cada página). */
  headerRow: { default: false },
  /** The table style (`family-accent` of `@suitenova/table-core`, e.g. `medium-1`) and its options; null: no style (the borders flag decides). */
  tstyle: { default: null },
  /** A table of the file with no table style: it is written back without one, so its paragraphs keep their spacing. */
  plain: { default: false },
  topts: { default: null },
  /** Alternative text of the table: a title and a description (read by screen readers; Word's `w:tblCaption` and `w:tblDescription`). */
  caption: { default: null },
  descr: { default: null },
  prChange: { default: null },
};

/** Propiedades CSS de una tabla (alineación, borde y márgenes de celda) como pares [nombre, valor]. */
export function tableCssVars(attrs: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  if (attrs.align === 'center') out.push(['margin-left', 'auto'], ['margin-right', 'auto']);
  else if (attrs.align === 'right') out.push(['margin-left', 'auto'], ['margin-right', '0']);
  if (attrs.borderColor) out.push(['--nw-bc', String(attrs.borderColor)]);
  if (attrs.borderWidth) out.push(['--nw-bw', `${attrs.borderWidth}pt`]);
  const pad = attrs.padding as { x?: number; y?: number } | null;
  if (pad) {
    if (pad.x !== undefined) out.push(['--nw-px', `${pad.x}pt`]);
    if (pad.y !== undefined) out.push(['--nw-py', `${pad.y}pt`]);
  }
  return out;
}
(tNodes.table as NodeSpec).toDOM = (node) => {
  const css = tableCssVars(node.attrs).map(([k, v]) => `${k}:${v}`).join(';');
  const change = node.attrs.prChange as PrChange | null;
  return ['table', { ...(change ? { 'data-pr-change': JSON.stringify(change), 'data-author': change.author } : {}), class: `nw-table${node.attrs.borders && !node.attrs.tstyle ? ' nw-borders' : ''}`, ...(node.attrs.tstyle ? { 'data-tstyle': String(node.attrs.tstyle) } : {}), ...(css ? { style: css } : {}), ...(node.attrs.caption ? { 'aria-label': String(node.attrs.caption) } : {}), ...(node.attrs.descr ? { 'aria-description': String(node.attrs.descr), title: String(node.attrs.descr) } : {}) }, ['tbody', 0]];
};

export const writerSchema = new Schema({ nodes: { ...nodes, ...tNodes }, marks });

export const nodeTypes = writerSchema.nodes;
export const markTypes = writerSchema.marks;

export function emptyDoc(): PMNode {
  return writerSchema.node('doc', null, [writerSchema.node('paragraph')]);
}

export function docFromText(text: string): PMNode {
  const paras = text.replace(/\r\n?/g, '\n').split('\n').map((line) => writerSchema.node('paragraph', null, line ? [writerSchema.text(line)] : []));
  return writerSchema.node('doc', null, paras.length ? paras : [writerSchema.node('paragraph')]);
}

/** Plain text of a document, paragraphs separated by newlines. */
export function plainText(doc: PMNode): string {
  return doc.textBetween(0, doc.content.size, '\n', (n) => (n.type.name === 'field' ? '#' : n.type.name === 'image' ? '' : ''));
}

export function wordCount(doc: PMNode | string): number {
  const text = typeof doc === 'string' ? doc : plainText(doc);
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
}

/** The marks that are formatting of text (what a tracked change of formatting records), as opposed to links, comments and tracked changes. */
export const FORMAT_MARKS: readonly string[] = ['cstyle', 'strong', 'em', 'underline', 'strike', 'dstrike', 'spacing', 'superscript', 'subscript', 'color', 'highlight', 'fontFamily', 'fontSize', 'caps', ...TEXT_EFFECTS, 'vanish', 'scale', 'position', 'kern', 'charborder', 'textfx'];
