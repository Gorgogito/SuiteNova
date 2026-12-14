import { borderOfXml, optionsOfTblLook, styleOfNovaId } from './tablestyles';
import JSZip from 'jszip';
import { readThemeXml, refFromWord, resolveRef, type ColorRef, type DocTheme } from '@suitenova/theme-core';
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import { BORDER_STYLES, SIDES, TEXT_EFFECTS, type BorderSide, type BorderStyle, type DropCap, type ParaBorders, type ShadePattern } from '../para-format';
import { textFxOfNodes, isW14, type TextFx } from './text-fx';
import { CHARACTER_STYLES, FORMAT_MARKS, PARAGRAPH_STYLES, STYLE_BY_ID, markTypes, nodeTypes, writerSchema, type Align, type ListFormat, type ParagraphStyleDef } from '../schema';
import { DEFAULT_DOC_DEFAULTS, type DocDefaults } from '../styles';
import { EMU_PER_PX, emptyWriterDoc, makeSection, twipsToPt, type CommentData, type NotesOptions, type Protection, type ReadResult, type Source, type Watermark, type WriterDoc } from './model';
import { defaultSection, newSectionId, noRefs, oneColumn, type Columns, type HFRefs, type SectionProps } from '../sections';
import { fromOMML, ommlString, toTex } from '@suitenova/math-core';
import { noteBodyOf } from '../notes';
import { cleanAdjust, hasPreset, parseGuide } from '@suitenova/shapes-core';
import { emuToPx, type FxColor, type FxFill, type WordArtFx } from '@suitenova/wordart-core';
import { drawingRelId, parseDataModel, type SmartArtParts } from '@suitenova/smartart-core';
import { readChartPart } from '@suitenova/chart-core';
import { parseAnchor, type Anchor } from './anchor';
import { newListId, plainLevel, type ListDef, type ListLevel, type ListStyle } from '../lists';
import { dmlColor, readShapeStyle, resolveColor, type ShapeStyle } from './shape-style';
import { fromWordDate, parseFieldInstr } from './shared';
import { FIELD_CLOSE, FIELD_OPEN, FIELD_SEP } from '../fields';
import type { BuildingBlock } from './model';
import { PR_KEYS, type PrChange, type RowChange, type RowRepeat } from '../schema';
import { attrOf, findKid, findKids, kidsOf, parseXml, rootOf, tagOf, textOfNode, toggle, type XNode } from './xml';

// ---------- property bags ----------

interface RP {
  ustyle?: string;
  ucolor?: string;
  dstrike?: boolean;
  spc?: number;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  strike?: boolean;
  color?: string;
  /** The colour as a theme colour (null: a fixed colour that replaces the one of the style it is based on). */
  colorRef?: ColorRef | null;
  hl?: string;
  font?: string;
  /** The font is the theme's (null: a fixed font). */
  fontTheme?: 'major' | 'minor' | null;
  sz?: number;
  vert?: 'superscript' | 'subscript';
  caps?: 'all' | 'small';
  lang?: string;
  noProof?: boolean;
  shadow?: boolean;
  outline?: boolean;
  emboss?: boolean;
  imprint?: boolean;
  vanish?: boolean;
  scale?: number;
  pos?: number;
  kern?: number;
  bdr?: BorderSide | null;
  textfx?: TextFx;
}
interface TabDef {
  pos: number;
  kind: 'left' | 'center' | 'right' | 'decimal' | 'bar';
  leader?: string;
}
interface Rev {
  author: string;
  date: string;
  id: string;
}
interface PP {
  jc?: Align;
  left?: number;
  right?: number;
  first?: number;
  before?: number;
  after?: number;
  line?: number;
  keepNext?: boolean;
  keepLines?: boolean;
  outline?: number;
  lineRule?: 'exact' | 'atLeast';
  pageBreakBefore?: boolean;
  noLn?: boolean;
  contextual?: boolean;
  numId?: number;
  ilvl?: number;
  tabs?: TabDef[];
  shade?: string;
  shadeRef?: ColorRef;
  border?: ParaBorders;
  pattern?: ShadePattern;
  /** The frame of a dropped capital: the paragraph that holds only the letter. */
  frame?: { type: 'drop' | 'margin'; lines: number; space: number };
  insMark?: Rev;
  delMark?: Rev;
}
interface StyleDef {
  id: string;
  type: string;
  name: string;
  basedOn?: string;
  pp: PP;
  rp: RP;
  borders?: boolean;
  /** The other half of a linked style. */
  link?: string;
}
/** The theme of the file being read, for the parts read without the fonts (paragraph shading). */
let readingTheme: DocTheme | undefined;

interface Fonts {
  major?: string;
  minor?: string;
  /** The theme of the file, to give the colour that a reference to the theme stands for. */
  theme?: DocTheme;
}

const HIGHLIGHT: Record<string, string> = {
  yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000',
  darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF',
};
const UNDERLINE_FROM_FILE: Record<string, string> = { single: 'single', words: 'single', double: 'double', thick: 'thick', dotted: 'dotted', dottedHeavy: 'dotted', dash: 'dash', dashedHeavy: 'dash', dashLong: 'dash', dashLongHeavy: 'dash', dotDash: 'dotDash', dashDotHeavy: 'dotDash', dotDotDash: 'dotDash', dashDotDotHeavy: 'dotDash', wave: 'wavy', wavyHeavy: 'wavy', wavyDouble: 'wavy' };
const CHAR_BUILTIN_BY_NAME: Record<string, string> = Object.fromEntries(CHARACTER_STYLES.map((s) => [s.wordName!.toLowerCase(), s.id]));
/** Character styles that are not formatting chosen by who writes: the fields and notes put them again. */
const CHAR_SILENT = new Set(['hyperlink', 'footnote reference', 'endnote reference', 'annotation reference', 'default paragraph font', 'followedhyperlink', 'placeholder text']);

const BUILTIN_BY_NAME: Record<string, string> = {
  title: 'Title', subtitle: 'Subtitle', quote: 'Quote', caption: 'Caption', 'heading 1': 'Heading1', 'heading 2': 'Heading2', 'heading 3': 'Heading3', 'heading 4': 'Heading4', 'heading 5': 'Heading5', 'heading 6': 'Heading6',
  'toc heading': 'TOCHeading', 'toc 1': 'TOC1', 'toc 2': 'TOC2', 'toc 3': 'TOC3', 'toc 4': 'TOC4', 'toc 5': 'TOC5', 'toc 6': 'TOC6', 'table of figures': 'TableofFigures', bibliography: 'Bibliography', 'footnote text': 'FootnoteText', 'endnote text': 'EndnoteText', header: 'Header', footer: 'Footer', 'index heading': 'IndexHeading', 'index 1': 'Index1', 'annotation text': 'CommentText',
};
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' };

const num = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const setDef = <T extends object>(o: T, k: keyof T, v: unknown) => {
  if (v !== undefined) (o as any)[k] = v;
};
const revOf = (n: XNode | undefined): Rev | undefined => (n ? { id: attrOf(n, 'id') ?? '', author: attrOf(n, 'author') ?? '', date: fromWordDate(attrOf(n, 'date') ?? '') } : undefined);

function parseRPr(n: XNode | undefined, fonts: Fonts): RP {
  const rp: RP = {};
  if (!n) return rp;
  const fx = textFxOfNodes(kidsOf(n), fonts.theme);
  if (fx) rp.textfx = fx;
  for (const k of kidsOf(n)) {
    if (isW14(k)) continue;
    switch (tagOf(k)) {
      case 'shadow': setDef(rp, 'shadow', toggle(k)); break;
      case 'outline': setDef(rp, 'outline', toggle(k)); break;
      case 'emboss': setDef(rp, 'emboss', toggle(k)); break;
      case 'imprint': setDef(rp, 'imprint', toggle(k)); break;
      case 'vanish': setDef(rp, 'vanish', toggle(k)); break;
      case 'w': {
        const v = num(attrOf(k, 'val')?.replace('%', ''));
        if (v) rp.scale = v;
        break;
      }
      case 'position': {
        const v = num(attrOf(k, 'val'));
        if (v !== undefined) rp.pos = v / 2;
        break;
      }
      case 'kern': {
        const v = num(attrOf(k, 'val'));
        if (v !== undefined) rp.kern = v / 2;
        break;
      }
      case 'bdr': rp.bdr = borderSide(k); break;
      case 'b': setDef(rp, 'b', toggle(k)); break;
      case 'i': setDef(rp, 'i', toggle(k)); break;
      case 'strike': setDef(rp, 'strike', toggle(k)); break;
      case 'dstrike': setDef(rp, 'dstrike', toggle(k)); break;
      case 'spacing': {
        const v = num(attrOf(k, 'val'));
        if (v !== undefined && v !== 0) rp.spc = twipsToPt(v);
        break;
      }
      case 'caps': if (toggle(k)) rp.caps = 'all'; break;
      case 'smallCaps': if (toggle(k)) rp.caps = 'small'; break;
      case 'u': {
        const v = attrOf(k, 'val') ?? 'single';
        rp.u = v !== 'none';
        if (rp.u) rp.ustyle = UNDERLINE_FROM_FILE[v] ?? 'single';
        const c = attrOf(k, 'color');
        if (c && c !== 'auto' && /^[0-9a-f]{6}$/i.test(c)) rp.ucolor = '#' + c.toLowerCase();
        break;
      }
      case 'noProof':
        if (toggle(k)) rp.noProof = true;
        break;
      case 'lang': {
        const v = attrOf(k, 'val');
        if (v) rp.lang = v;
        break;
      }
      case 'color': {
        const v = attrOf(k, 'val');
        const ref = fonts.theme ? refFromWord(attrOf(k, 'themeColor'), attrOf(k, 'themeTint'), attrOf(k, 'themeShade')) : undefined;
        if (ref && fonts.theme) {
          rp.color = resolveRef(fonts.theme, ref);
          rp.colorRef = ref;
        } else if (v && v !== 'auto' && /^[0-9a-f]{6}$/i.test(v)) {
          rp.color = '#' + v.toLowerCase();
          rp.colorRef = null;
        }
        break;
      }
      case 'highlight': {
        const v = attrOf(k, 'val');
        if (v && v !== 'none' && HIGHLIGHT[v]) rp.hl = '#' + HIGHLIGHT[v]!.toLowerCase();
        break;
      }
      case 'shd': {
        const f = attrOf(k, 'fill');
        if (f && f !== 'auto' && /^[0-9a-f]{6}$/i.test(f)) rp.hl = '#' + f.toLowerCase();
        break;
      }
      case 'sz': {
        const v = num(attrOf(k, 'val'));
        if (v) rp.sz = v / 2;
        break;
      }
      case 'vertAlign': {
        const v = attrOf(k, 'val');
        if (v === 'superscript' || v === 'subscript') rp.vert = v;
        break;
      }
      case 'rFonts': {
        const theme = attrOf(k, 'asciiTheme') ?? attrOf(k, 'hAnsiTheme');
        const f = attrOf(k, 'ascii') ?? attrOf(k, 'hAnsi');
        if (theme) {
          rp.font = (theme.startsWith('major') ? fonts.major : fonts.minor) ?? f;
          rp.fontTheme = theme.startsWith('major') ? 'major' : 'minor';
        } else if (f) {
          rp.font = f;
          rp.fontTheme = null;
        }
        break;
      }
    }
  }
  return rp;
}

const BORDER_ALIAS: Record<string, BorderStyle> = { dashSmallGap: 'dashed', doubleWave: 'wave', dashDotStroked: 'dotDash' };

/** One line of `w:pBdr` or `w:bdr`; null when it says there is none. */
function borderSide(n: XNode): BorderSide | null {
  const v = attrOf(n, 'val') ?? 'single';
  if (v === 'nil' || v === 'none') return null;
  const style = (BORDER_STYLES as string[]).includes(v) ? (v as BorderStyle) : (BORDER_ALIAS[v] ?? (v.startsWith('thin') ? 'double' : 'single'));
  const c = attrOf(n, 'color');
  return { style, width: (num(attrOf(n, 'sz')) ?? 4) / 8, color: c && /^[0-9a-f]{6}$/i.test(c) ? '#' + c.toLowerCase() : null, space: num(attrOf(n, 'space')) ?? 0 };
}

function parsePPr(n: XNode | undefined): PP {
  const pp: PP = {};
  if (!n) return pp;
  for (const k of kidsOf(n)) {
    switch (tagOf(k)) {
      case 'jc': {
        const v = attrOf(k, 'val');
        pp.jc = v === 'both' || v === 'distribute' ? 'justify' : v === 'center' ? 'center' : v === 'right' || v === 'end' ? 'right' : v === 'left' || v === 'start' ? 'left' : undefined;
        if (!pp.jc) delete pp.jc;
        break;
      }
      case 'ind': {
        const t = (name: string, alt?: string) => num(attrOf(k, name) ?? (alt ? attrOf(k, alt) : undefined));
        const l = t('left', 'start'), r = t('right', 'end'), f = t('firstLine'), h = t('hanging');
        if (l !== undefined) pp.left = twipsToPt(l);
        if (r !== undefined) pp.right = twipsToPt(r);
        if (f !== undefined) pp.first = twipsToPt(f);
        if (h !== undefined) pp.first = -twipsToPt(h);
        break;
      }
      case 'spacing': {
        const b = num(attrOf(k, 'before')), a = num(attrOf(k, 'after')), l = num(attrOf(k, 'line'));
        if (b !== undefined) pp.before = twipsToPt(b);
        if (a !== undefined) pp.after = twipsToPt(a);
        const rule = attrOf(k, 'lineRule') ?? 'auto';
        if (l !== undefined && rule === 'auto') pp.line = Math.round((l / 240) * 100) / 100;
        else if (l !== undefined && (rule === 'exact' || rule === 'atLeast')) {
          pp.line = twipsToPt(l);
          pp.lineRule = rule;
        }
        break;
      }
      case 'keepNext': setDef(pp, 'keepNext', toggle(k)); break;
      case 'keepLines': setDef(pp, 'keepLines', toggle(k)); break;
      case 'outlineLvl': {
        const v = num(attrOf(k, 'val'));
        if (v !== undefined && v >= 0 && v <= 8) pp.outline = v;
        break;
      }
      case 'pageBreakBefore': setDef(pp, 'pageBreakBefore', toggle(k)); break;
      case 'suppressLineNumbers': setDef(pp, 'noLn', toggle(k)); break;
      case 'contextualSpacing': setDef(pp, 'contextual', toggle(k)); break;
      case 'numPr': {
        const id = num(attrOf(findKid(k, 'numId') ?? {}, 'val'));
        const lvl = num(attrOf(findKid(k, 'ilvl') ?? {}, 'val'));
        if (id !== undefined) pp.numId = id;
        if (lvl !== undefined) pp.ilvl = lvl;
        break;
      }
      case 'tabs': {
        const tabs: TabDef[] = [];
        for (const t of findKids(k, 'tab')) {
          const v = attrOf(t, 'val') ?? 'left';
          const pos = num(attrOf(t, 'pos'));
          if (pos === undefined || v === 'clear') continue;
          const kind = v === 'center' ? 'center' : v === 'right' || v === 'end' ? 'right' : v === 'decimal' ? 'decimal' : v === 'bar' ? 'bar' : 'left';
          const leader = attrOf(t, 'leader');
          tabs.push({ pos: twipsToPt(pos), kind, ...(leader && leader !== 'none' ? { leader: leader === 'underscore' || leader === 'hyphen' || leader === 'dot' || leader === 'middleDot' ? leader : 'dot' } : {}) });
        }
        if (tabs.length) pp.tabs = tabs;
        break;
      }
      case 'shd': {
        const f = attrOf(k, 'fill');
        const ref = readingTheme ? refFromWord(attrOf(k, 'themeFill'), attrOf(k, 'themeFillTint'), attrOf(k, 'themeFillShade')) : undefined;
        if (ref && readingTheme) {
          pp.shade = resolveRef(readingTheme, ref);
          pp.shadeRef = ref;
        } else if (f && f !== 'auto' && /^[0-9a-f]{6}$/i.test(f)) pp.shade = '#' + f.toLowerCase();
        const v = attrOf(k, 'val');
        if (v && v !== 'clear' && v !== 'nil') {
          const c = attrOf(k, 'color');
          pp.pattern = { val: v, color: c && /^[0-9a-f]{6}$/i.test(c) ? '#' + c.toLowerCase() : null };
        }
        break;
      }
      case 'pBdr': {
        const border: ParaBorders = {};
        for (const side of SIDES) {
          const e = findKid(k, side) ?? (side === 'left' ? findKid(k, 'start') : side === 'right' ? findKid(k, 'end') : undefined);
          const line = e && borderSide(e);
          if (line) border[side] = line;
        }
        if (Object.keys(border).length) pp.border = border;
        break;
      }
      case 'framePr': {
        const cap = attrOf(k, 'dropCap');
        if (cap === 'drop' || cap === 'margin') pp.frame = { type: cap, lines: num(attrOf(k, 'lines')) ?? 3, space: twipsToPt(num(attrOf(k, 'hSpace')) ?? 0) };
        break;
      }
      case 'rPr': {
        const ins = findKid(k, 'ins');
        const del = findKid(k, 'del');
        if (ins) pp.insMark = revOf(ins);
        if (del) pp.delMark = revOf(del);
        break;
      }
    }
  }
  return pp;
}

const merge = <T extends object>(...parts: T[]): T => Object.assign({}, ...parts.map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)))) as T;

// ---------- package-level info ----------

interface Rel {
  type: string;
  target: string;
  external: boolean;
}

function parseRels(xml: string | null): Map<string, Rel> {
  const map = new Map<string, Rel>();
  if (!xml) return map;
  const root = rootOf(parseXml(xml), 'Relationships');
  for (const r of findKids(root, 'Relationship')) {
    const id = attrOf(r, 'Id');
    if (id) map.set(id, { type: attrOf(r, 'Type') ?? '', target: attrOf(r, 'Target') ?? '', external: attrOf(r, 'TargetMode') === 'External' });
  }
  return map;
}

interface CommentInfo {
  id: string;
  parent: string | null;
}

interface Shared {
  zip: JSZip;
  styles: Map<string, StyleDef>;
  baseRP: RP;
  basePP: PP;
  fonts: Fonts;
  numbering: Map<number, NumDef>;
  abstracts: Map<number, AbstractDef>;
  /** The list definition of each numbering, and the levels already restarted. */
  listDefs: Map<string, ListDef>;
  restarted: Set<string>;
  media: Map<string, string>; // zip path → data URI
  /** The originals and edits of the pictures Nova edited, by the zip path of the media that shows them. */
  pictures: Map<string, { orig: string; edits: unknown }>;
  /** The text read from the pictures (OCR) that Nova kept, by the zip path of the media. */
  ocr: Map<string, unknown>;
  /** Partes XML de SmartArt (`word/diagrams/…`) por ruta del archivo. */
  diagrams: Map<string, string>;
  /** Partes de gráfico (`word/charts/…`) por ruta del archivo. */
  charts: Map<string, string>;
  /** Las partes de cada gráfico (la suya, sus relaciones, el libro incrustado, el estilo…) por ruta de la parte principal. */
  chartRaw: Map<string, Record<string, Uint8Array>>;
  warnings: Set<string>;
  counters: Map<string, number>;
  sections: number;
  comments: Map<string, CommentInfo>;
  footnotes: Map<string, PMNode>;
  endnotes: Map<string, PMNode>;
  noteSeq: number;
  /** Estilos de párrafo propios del archivo que se usan en el texto (Nova Writer los conserva como estilos). */
  custom: Map<string, ParagraphStyleDef>;
}

function resolveChain(sh: Shared, id: string | undefined, depth = 0): { pp: PP; rp: RP; borders: boolean } {
  const s = id ? sh.styles.get(id) : undefined;
  if (!s || depth > 20) return { pp: {}, rp: {}, borders: false };
  const parent = s.basedOn ? resolveChain(sh, s.basedOn, depth + 1) : { pp: {}, rp: {}, borders: false };
  return { pp: merge(parent.pp, s.pp), rp: merge(parent.rp, s.rp), borders: s.borders ?? parent.borders };
}

/** Id de estilo válido como nombre XML y como clase CSS. */
const safeStyleId = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '_') || 'Estilo';

/** El estilo de párrafo propio `id` (con la cadena «basado en» ya resuelta), o null si no es un estilo de párrafo. */
/** What the properties of a structured document tag say about the control. */
function controlAttrs(pr: XNode | undefined) {
  const val = (tag: string) => attrOf(findKid(pr, tag) ?? {}, 'val');
  let type = 'richText';
  let items: { label: string; value: string }[] | null = null;
  let dateFormat = 'dd/MM/yyyy';
  let checked = false;
  if (findKid(pr, 'text')) type = 'text';
  else if (findKid(pr, 'dropDownList') || findKid(pr, 'comboBox')) {
    const node = findKid(pr, 'dropDownList') ?? findKid(pr, 'comboBox')!;
    type = findKid(pr, 'comboBox') ? 'combo' : 'dropdown';
    items = findKids(node, 'listItem').map((i) => ({ label: attrOf(i, 'displayText') ?? attrOf(i, 'value') ?? '', value: attrOf(i, 'value') ?? '' }));
  } else if (findKid(pr, 'date')) {
    type = 'date';
    dateFormat = attrOf(findKid(findKid(pr, 'date')!, 'dateFormat') ?? {}, 'val') ?? dateFormat;
  } else if (findDeep(pr ?? {}, 'checkbox')) {
    type = 'checkbox';
    const ch = attrOf(findDeep(pr ?? {}, 'checked') ?? {}, 'val');
    checked = ch === '1' || ch === 'true';
  }
  return { id: val('id') ?? '', type, tag: val('tag') ?? '', title: val('alias') ?? '', showing: !!findKid(pr, 'showingPlcHdr'), checked, items, dateFormat, lock: val('lock') ?? null };
}

function customStyle(sh: Shared, id: string | undefined, builtin?: ParagraphStyleDef): ParagraphStyleDef | null {
  const s = id ? sh.styles.get(id) : undefined;
  if (!id || !s || s.type !== 'paragraph') return null;
  const sid = builtin?.id ?? safeStyleId(id);
  const have = sh.custom.get(sid);
  if (have) return have;
  const { pp, rp } = resolveChain(sh, id);
  const base = sh.basePP;
  const baseRP = sh.baseRP;
  // a built-in style keeps what it is in Nova; how it looks is what the file says
  const def: ParagraphStyleDef = builtin
    ? { id: sid, name: builtin.name, ...(builtin.heading ? { heading: builtin.heading } : {}), ...(builtin.hidden ? { hidden: true } : {}), ...(builtin.wordName ? { wordName: builtin.wordName } : {}), ...(builtin.next ? { next: builtin.next } : {}) }
    : { id: sid, name: s.name };
  if (rp.font && (rp.font !== baseRP.font || (rp.fontTheme ?? null) !== (baseRP.fontTheme ?? null))) {
    def.fontFamily = rp.font;
    if (rp.fontTheme) def.fontTheme = rp.fontTheme;
  }
  if (rp.sz && rp.sz !== baseRP.sz) def.fontSize = rp.sz;
  if (rp.b && !baseRP.b) def.bold = true;
  if (rp.i && !baseRP.i) def.italic = true;
  if (rp.u && !baseRP.u) def.underline = true;
  if (rp.color && rp.color !== baseRP.color) {
    def.color = rp.color;
    if (rp.colorRef) def.colorRef = rp.colorRef;
  }
  if (pp.before !== undefined && pp.before !== base.before) def.spaceBefore = pp.before;
  if (pp.after !== undefined && pp.after !== base.after) def.spaceAfter = pp.after;
  if (pp.line !== undefined && !pp.lineRule && pp.line !== base.line) def.lineHeight = pp.line;
  if (pp.jc && pp.jc !== base.jc) def.align = pp.jc;
  if (pp.left) def.indentLeft = pp.left;
  if (pp.tabs?.length) def.tabs = pp.tabs.map((x) => ({ pos: x.pos, kind: x.kind, ...(x.leader ? { leader: x.leader } : {}) }));
  if (pp.border) def.border = pp.border;
  if (pp.shade) def.shade = pp.shade;
  if (pp.shadeRef) def.shadeRef = pp.shadeRef;
  if (pp.pattern) def.pattern = pp.pattern;
  if (s.link && sh.styles.get(s.link)?.type === 'character') def.link = safeStyleId(s.link);
  letterProps(def, rp, baseRP);
  sh.custom.set(sid, def);
  return def;
}

/** What a style says of its letters beyond font, size, weight and colour. */
function letterProps(def: ParagraphStyleDef, rp: RP, base: RP): void {
  for (const e of TEXT_EFFECTS) if (rp[e] && !base[e]) def[e] = true;
  if (rp.strike && !base.strike) def.strike = true;
  if (rp.dstrike && !base.dstrike) def.dstrike = true;
  if (rp.vanish && !base.vanish) def.vanish = true;
  if (rp.caps) def.caps = rp.caps;
  if (rp.spc && rp.spc !== base.spc) def.spacing = rp.spc;
  if (rp.scale && rp.scale !== (base.scale ?? 100)) def.scale = rp.scale;
  if (rp.pos && rp.pos !== base.pos) def.position = rp.pos;
  if (rp.kern !== undefined && rp.kern !== base.kern) def.kern = rp.kern;
}

/** The id the character style `id` of the file has in Nova, which keeps it as a style; null when it is not one. */
function charStyle(sh: Shared, id: string | undefined): string | null {
  const s = id ? sh.styles.get(id) : undefined;
  if (!id || !s || s.type !== 'character' || CHAR_SILENT.has(s.name.toLowerCase())) return null;
  const builtin = CHAR_BUILTIN_BY_NAME[s.name.toLowerCase()];
  const sid = builtin ?? safeStyleId(id);
  if (sh.custom.has(sid)) return sid;
  const { rp } = resolveChain(sh, id);
  const def: ParagraphStyleDef = { id: sid, name: builtin ? CHARACTER_STYLES.find((c) => c.id === sid)!.name : s.name, type: 'character', ...(builtin ? { wordName: s.name } : {}) };
  if (rp.font) {
    def.fontFamily = rp.font;
    if (rp.fontTheme) def.fontTheme = rp.fontTheme;
  }
  if (rp.sz) def.fontSize = rp.sz;
  if (rp.b) def.bold = true;
  if (rp.i) def.italic = true;
  if (rp.u) def.underline = true;
  if (rp.color) {
    def.color = rp.color;
    if (rp.colorRef) def.colorRef = rp.colorRef;
  }
  if (rp.hl) def.shade = rp.hl;
  if (s.link && sh.styles.get(s.link)?.type === 'paragraph') def.link = safeStyleId(s.link);
  letterProps(def, rp, {});
  sh.custom.set(sid, def);
  return sid;
}

/** The built-in paragraph styles the file defines, as it defines them (so that a changed one, or a style set, is kept). */
function builtinStyles(sh: Shared): void {
  for (const s of sh.styles.values()) {
    const id = s.type === 'paragraph' ? BUILTIN_BY_NAME[s.name.toLowerCase()] : undefined;
    const def = id ? PARAGRAPH_STYLES.find((p) => p.id === id) : undefined;
    if (def) customStyle(sh, s.id, def);
  }
}

const builtinOf = (sh: Shared, id: string | undefined): string | null => {
  for (let cur = id, d = 0; cur && d < 20; d++) {
    const s = sh.styles.get(cur);
    if (!s) return null;
    const b = BUILTIN_BY_NAME[s.name.toLowerCase()];
    if (b) return b;
    cur = s.basedOn;
  }
  return null;
};

// ---------- converter ----------

interface ListItem {
  level: number;
  kind: ListFormat | 'bullet';
  ordinal: number;
  para: PMNode;
  def: ListDef;
  restart: number | null;
}
interface NumDef {
  abstract: number;
  start: Map<number, number>;
  levels: Map<number, ListLevel>;
}
interface AbstractDef {
  levels: Map<number, ListLevel>;
  styleLink?: string;
  numStyleLink?: string;
  type?: ListDef['type'];
}
interface FieldState {
  instr: string;
  phase: 'instr' | 'result';
  mode: 'normal' | 'link' | 'capture';
  href?: string;
  spec?: { kind: string; arg: string | null; switches: string | null };
  result: string;
  marks: Mark[];
}

/** The paths of an `a:custGeom` as a shape keeps them (`CustPath[]` of shapes-core), or null when there is none that can be drawn. */
function readCustPaths(cg: XNode): Record<string, unknown>[] | null {
  const list = findKid(cg, 'pathLst');
  if (!list) return null;
  const paths: Record<string, unknown>[] = [];
  for (const p of kidsOf(list)) {
    if (tagOf(p) !== 'path') continue;
    const cmds: (string | number)[][] = [];
    for (const c of kidsOf(p)) {
      const t = tagOf(c);
      const pts = kidsOf(c).filter((k) => tagOf(k) === 'pt').map((k) => [num(attrOf(k, 'x')) ?? 0, num(attrOf(k, 'y')) ?? 0] as const);
      if (t === 'moveTo' && pts[0]) cmds.push(['M', ...pts[0]]);
      else if (t === 'lnTo' && pts[0]) cmds.push(['L', ...pts[0]]);
      else if (t === 'cubicBezTo' && pts.length >= 3) cmds.push(['C', ...pts[0]!, ...pts[1]!, ...pts[2]!]);
      else if (t === 'quadBezTo' && pts.length >= 2) cmds.push(['Q', ...pts[0]!, ...pts[1]!]);
      else if (t === 'arcTo') cmds.push(['A', num(attrOf(c, 'wR')) ?? 0, num(attrOf(c, 'hR')) ?? 0, (num(attrOf(c, 'stAng')) ?? 0) / 60000, (num(attrOf(c, 'swAng')) ?? 0) / 60000]);
      else if (t === 'close') cmds.push(['Z']);
    }
    if (cmds.length) paths.push({ w: num(attrOf(p, 'w')) ?? 0, h: num(attrOf(p, 'h')) ?? 0, cmds, ...(attrOf(p, 'fill') ? { fill: attrOf(p, 'fill') } : {}), ...(attrOf(p, 'stroke') === '0' || attrOf(p, 'stroke') === 'false' ? { stroke: false } : {}) });
  }
  return paths.length ? paths : null;
}

/** The shadow and the glow of an `a:effectLst` as the picture keeps them (points and degrees), or undefined when there are none. */
function readEffects(list: XNode | undefined): Record<string, unknown> | undefined {
  if (!list) return undefined;
  const clr = (n: XNode): { color: string; alpha: number } => {
    const c = findDeep(n, 'srgbClr');
    const a = c && findDeep(c, 'alpha');
    return { color: `#${(c && attrOf(c, 'val') ? attrOf(c, 'val')! : '000000').toLowerCase()}`, alpha: a ? (num(attrOf(a, 'val')) ?? 100000) / 100000 : 1 };
  };
  const pt = (v: string | undefined) => Math.round(((num(v) ?? 0) / 12700) * 100) / 100;
  const out: Record<string, unknown> = {};
  const sh = findDeep(list, 'outerShdw');
  if (sh) out.shadow = { ...clr(sh), blur: pt(attrOf(sh, 'blurRad')), dist: pt(attrOf(sh, 'dist')), angle: Math.round((num(attrOf(sh, 'dir')) ?? 0) / 60000) };
  const gl = findDeep(list, 'glow');
  if (gl) out.glow = { ...clr(gl), radius: pt(attrOf(gl, 'rad')) };
  return Object.keys(out).length ? out : undefined;
}

const findDeep = (n: XNode, tag: string): XNode | undefined => {
  if (tagOf(n) === tag) return n;
  for (const k of kidsOf(n)) {
    const f = findDeep(k, tag);
    if (f) return f;
  }
  return undefined;
};
const allDeep = (n: XNode, tag: string, out: XNode[] = []): XNode[] => {
  if (tagOf(n) === tag) out.push(n);
  for (const k of kidsOf(n)) allDeep(k, tag, out);
  return out;
};

class Converter {
  constructor(private sh: Shared, private rels: Map<string, Rel>, private baseDir = 'word/') {}
  private fields: FieldState[] = [];
  /** Comments whose range is open (they stay open across paragraphs). */
  private activeComments: string[] = [];
  private ins: Rev | null = null;
  private del: Rev | null = null;

  private warn(m: string) {
    this.sh.warnings.add(m);
  }

  private dropCaps = new Map<XNode, DropCap>();

  /** The dropped capital a paragraph is, with its runs without the size that made them tall; null when it is not one. */
  private dropCapOf(p: XNode): { cap: DropCap; runs: XNode[] } | null {
    const pPr = findKid(p, 'pPr');
    const frame = parsePPr(pPr).frame;
    const runs = findKids(p, 'r');
    if (!frame || !runs.length) return null;
    const rp = parseRPr(findKid(runs[0]!, 'rPr'), this.sh.fonts);
    const spacing = findKid(pPr, 'spacing');
    const text = runs.map((r) => findKids(r, 't').map(textOfNode).join('')).join('');
    if (!text) return null;
    const cap: DropCap = { type: frame.type, lines: frame.lines, space: frame.space, chars: text.length, size: rp.sz ?? 0, line: twipsToPt(num(spacing && attrOf(spacing, 'line')) ?? 0), position: rp.pos ?? 0, ...(rp.font && rp.font !== this.sh.baseRP.font ? { font: rp.font } : {}) };
    const own = (r: XNode): XNode => {
      const rPr = findKid(r, 'rPr');
      if (!rPr) return r;
      const kept = kidsOf(rPr).filter((e) => !['sz', 'szCs', 'position', 'kern'].includes(tagOf(e)));
      return { r: kidsOf(r).map((c) => (c === rPr ? { rPr: kept } : c)) };
    };
    return { cap, runs: runs.map(own) };
  }

  blocks(kids: XNode[]): PMNode[] {
    const out: PMNode[] = [];
    let pending: ListItem[] = [];
    const flush = () => {
      if (pending.length) out.push(...buildLists(pending));
      pending = [];
    };
    // bookmarks that start between paragraphs (they wrap whole ones) move to the start of the next paragraph
    let marks: XNode[] = [];
    const visit = (list: XNode[]) => {
      for (let n = 0; n < list.length; n++) {
        const k = list[n]!;
        switch (tagOf(k)) {
          case 'bookmarkStart': marks.push(k); break;
          case 'p': {
            // a dropped capital is a paragraph of its own in the file: its letters go back to the paragraph they start
            const next = list[n + 1];
            if (next && tagOf(next) === 'p') {
              const cap = this.dropCapOf(k);
              if (cap) {
                const inside = kidsOf(next);
                inside.splice(inside[0] && tagOf(inside[0]) === 'pPr' ? 1 : 0, 0, ...cap.runs);
                this.dropCaps.set(next, cap.cap);
                break;
              }
            }
            if (marks.length) {
              const inside = kidsOf(k);
              inside.splice(inside[0] && tagOf(inside[0]) === 'pPr' ? 1 : 0, 0, ...marks);
              marks = [];
            }
            const toc = this.tocGroup(list, n);
            if (toc) {
              flush();
              this.inToc = true;
              const inner = this.blocks(toc.nodes);
              this.inToc = false;
              if (inner.length) out.push(nodeTypes.generated!.create({ kind: toc.kind, opts: { instr: toc.instr } }, inner));
              n += toc.nodes.length - 1;
              break;
            }
            const r = this.paragraph(k);
            const cap = this.dropCaps.get(k);
            if (cap && r.pieces[0]?.type.name === 'paragraph') r.pieces[0] = r.pieces[0].type.create({ ...r.pieces[0].attrs, dropCap: cap }, r.pieces[0].content, r.pieces[0].marks);
            for (const piece of r.pieces) {
              if (r.list && piece.type.name === 'paragraph') {
                pending.push(this.listItem(r.list.numId, r.list.ilvl, piece));
              } else if (!(r.list && piece.type.name === 'page_break')) {
                flush();
                out.push(piece);
              }
            }
            break;
          }
          case 'tbl': flush(); out.push(this.table(k)); break;
          case 'sdt': {
            const block = this.blockSdt(k);
            if (block) {
              flush();
              out.push(...block);
            }
            break;
          }
          case 'ins':
          case 'moveTo':
          case 'del':
          case 'moveFrom': visit(kidsOf(k)); break;
          case 'AlternateContent': {
            const ch = findKid(k, 'Choice');
            if (ch) visit(kidsOf(ch));
            break;
          }
        }
      }
    };
    visit(kids);
    flush();
    return out;
  }

  private inToc = false;

  /**
   * A table of contents (or of figures) written as a bare field over several paragraphs, without the tag Word's gallery
   * puts around it: the paragraphs from the one that starts the field to the last one of its result.
   */
  private tocGroup(list: XNode[], from: number): { nodes: XNode[]; instr: string; kind: 'toc' | 'tof' } | null {
    if (this.inToc) return null;
    const first = list[from]!;
    const chars = (p: XNode) => allDeep(p, 'fldChar').map((c) => attrOf(c, 'fldCharType'));
    if (!chars(first).includes('begin')) return null;
    const instr = textOfNode(allDeep(first, 'instrText')[0] ?? {});
    if (!/^\s*TOC\b/i.test(instr)) return null;
    let depth = 0;
    for (let n = from; n < list.length && tagOf(list[n]!) === 'p'; n++) {
      for (const type of chars(list[n]!)) {
        if (type === 'begin') depth++;
        else if (type === 'end') depth--;
      }
      if (depth <= 0) {
        // Word closes the field at the start of the paragraph that follows: that one is not part of the table
        const last = n > from && textOfNode(list[n]!).trim() ? n - 1 : n;
        return { nodes: list.slice(from, last + 1), instr, kind: /\\c\s/.test(instr) ? 'tof' : 'toc' };
      }
    }
    return null;
  }

  /** A structured document tag around blocks: a table of contents, a bibliography, or a rich-text content control. */
  private blockSdt(sdt: XNode): PMNode[] | null {
    const pr = findKid(sdt, 'sdtPr');
    const content = findKid(sdt, 'sdtContent');
    if (!content) return null;
    const gallery = attrOf(findDeep(pr ?? {}, 'docPartGallery') ?? {}, 'val') ?? '';
    // the tag already says what a table of contents is: its field is not grouped a second time
    const outer = this.inToc;
    this.inToc = /table of contents|tabla de contenido|contents|bibliograph/i.test(gallery) || outer;
    const inner = this.blocks(kidsOf(content));
    this.inToc = outer;
    if (!inner.length) return null;
    const instrNode = allDeep(content, 'instrText').find((n) => /^\s*(TOC|BIBLIOGRAPHY|INDEX)\b/i.test(textOfNode(n)));
    const instr = instrNode ? textOfNode(instrNode) : null;
    const kindFromInstr = instr ? (/^\s*BIBLIOGRAPHY/i.test(instr) ? 'bibliography' : /^\s*INDEX/i.test(instr) ? 'index' : /\\c\s/.test(instr) ? 'tof' : 'toc') : null;
    if (/table of contents|tabla de contenido|contents/i.test(gallery) || (kindFromInstr && /^(toc|tof)$/.test(kindFromInstr) && !gallery)) {
      return [nodeTypes.generated!.create({ kind: kindFromInstr ?? 'toc', opts: { instr: instr ?? ' TOC \\o "1-3" \\h \\z \\u ' } }, inner)];
    }
    if (/bibliograph/i.test(gallery) || kindFromInstr === 'bibliography') return [nodeTypes.generated!.create({ kind: 'bibliography', opts: { instr: instr ?? ' BIBLIOGRAPHY ' } }, inner)];
    const { id, tag, title, lock, type } = controlAttrs(pr);
    const kind = findKid(pr, 'repeatingSection') ? 'repeating' : findKid(pr, 'repeatingSectionItem') ? 'item' : 'richtext';
    // a date, a list or a box around one paragraph is the control of its text
    if (kind === 'richtext' && type !== 'richText' && inner.length === 1 && inner[0]!.type.name === 'paragraph') {
      const p = inner[0]!;
      const control = nodeTypes.content_control!.create(controlAttrs(pr), p.content);
      return [p.type.create(p.attrs, control, p.marks)];
    }
    if (inner.some((b) => b.type.name === 'paragraph' || b.type.name === 'table' || b.type.name === 'bullet_list' || b.type.name === 'ordered_list' || b.type.name === 'content_control_block')) {
      return [nodeTypes.content_control_block!.create({ id, tag, title, lock, kind }, inner)];
    }
    return inner;
  }

  /** The definition a numbering follows: the one of its abstract list (through its list style), with its own levels on top. */
  private listDef(numId: number): ListDef {
    const num = this.sh.numbering.get(numId);
    let abstract = num ? this.sh.abstracts.get(num.abstract) : undefined;
    let id = num?.abstract ?? -1;
    if (abstract?.numStyleLink) {
      const linked = [...this.sh.abstracts].find(([, a]) => a.styleLink === abstract!.numStyleLink);
      if (linked) [id, abstract] = linked;
    }
    const key = num?.levels.size ? `${id}-${numId}` : String(id);
    let def = this.sh.listDefs.get(key);
    if (!def) {
      const levels = Array.from({ length: 9 }, (_, i) => {
        const level = num?.levels.get(i) ?? abstract?.levels.get(i) ?? plainLevel(true, 'decimal', i);
        if (!level.style) return level;
        const style = builtinOf(this.sh, level.style) ?? customStyle(this.sh, level.style)?.id;
        return { ...level, style };
      });
      def = { id: newListId(), levels, ...(abstract?.type ? { type: abstract.type } : {}), ...(abstract?.styleLink ? { styleLink: this.sh.styles.get(abstract.styleLink)?.name ?? abstract.styleLink } : {}) };
      this.sh.listDefs.set(key, def);
    }
    return def;
  }

  /** The numbering styles of the file, with the levels they number with. */
  listStyles(): ListStyle[] {
    const out: ListStyle[] = [];
    for (const s of this.sh.styles.values()) {
      if (s.type !== 'numbering' || !s.pp.numId || !this.sh.numbering.has(s.pp.numId)) continue;
      out.push({ name: s.name, levels: this.listDef(s.pp.numId).levels });
    }
    // «No List» and its like have no levels of their own
    return out;
  }

  private listItem(numId: number, ilvl: number, para: PMNode): ListItem {
    const def = this.listDef(numId);
    const level = def.levels[ilvl]!;
    // a numbering with its own start begins again the first time it is used
    const own = this.sh.numbering.get(numId)?.start.get(ilvl);
    const seen = `${numId}:${ilvl}`;
    const restart = own !== undefined && !this.sh.restarted.has(seen) ? own : null;
    this.sh.restarted.add(seen);
    const c = this.sh.counters;
    for (const k of [...c.keys()]) {
      const [id, lv] = k.split(' ');
      if (id === def.id && Number(lv) > ilvl) c.delete(k);
    }
    const key = `${def.id} ${ilvl}`;
    const ordinal = restart ?? (c.has(key) ? c.get(key)! + 1 : level.start);
    c.set(key, ordinal);
    const kind: ListFormat | 'bullet' = level.fmt === 'bullet' ? 'bullet' : listFormat(level.fmt);
    return { level: ilvl, kind, ordinal, para, def, restart };
  }

  // -- paragraphs --

  private paraProps(pPrNode: XNode | undefined) {
    const sh = this.sh;
    const direct = parsePPr(pPrNode);
    const styleId = attrOf(findKid(pPrNode, 'pStyle') ?? {}, 'val');
    let builtin = builtinOf(sh, styleId);
    // un estilo propio se conserva como estilo: el párrafo solo lleva lo que tiene aparte de él
    const own = builtin ? null : customStyle(sh, styleId);
    if (own) builtin = own.id;
    const chain = resolveChain(sh, styleId);
    const pp = builtin ? direct : merge(chain.pp, direct);
    // a heading gets its number from its style; a direct numbering of 0 takes it away
    const numId = direct.numId ?? chain.pp.numId;
    let ilvl = direct.ilvl ?? chain.pp.ilvl;
    if (numId && ilvl === undefined) {
      const abstract = this.sh.abstracts.get(this.sh.numbering.get(numId)?.abstract ?? -1);
      ilvl = [...(abstract?.levels ?? [])].find(([, l]) => l.style === styleId)?.[0];
    }
    const list = numId && numId > 0 ? { numId, ilvl: Math.min(ilvl ?? 0, 8) } : undefined;
    // properties of the style only apply for flattening; compare with document defaults
    const base = sh.basePP;
    const attrs: Record<string, unknown> = { style: builtin && builtin !== 'Normal' ? builtin : null };
    if (pp.jc && pp.jc !== base.jc) attrs.align = pp.jc;
    if (!list) {
      attrs.indentLeft = pp.left ?? 0;
      attrs.indentRight = pp.right ?? 0;
      attrs.indentFirst = pp.first ?? 0;
    } else if (direct.left !== undefined || direct.first !== undefined || direct.right !== undefined) {
      // indents of its own, over the ones of the list level
      const level = this.listDef(list.numId).levels[list.ilvl]!;
      attrs.indentLeft = direct.left ?? level.left;
      attrs.indentRight = direct.right ?? 0;
      attrs.indentFirst = direct.first ?? -level.hanging;
    }
    if (pp.before !== undefined && pp.before !== base.before) attrs.spaceBefore = pp.before;
    if (pp.after !== undefined && pp.after !== base.after) attrs.spaceAfter = pp.after;
    // no space between paragraphs of the same style (the «list paragraph» of Word says it in its style)
    if (direct.contextual ?? chain.pp.contextual) attrs.contextual = true;
    if (pp.line !== undefined && (pp.lineRule || pp.line !== base.line)) attrs.lineHeight = pp.line;
    if (pp.lineRule) attrs.lineRule = pp.lineRule;
    if (pp.keepNext) attrs.keepNext = true;
    if (pp.keepLines) attrs.keepLines = true;
    if (pp.outline !== undefined && !(builtin && /^Heading\d$/.test(builtin))) attrs.outlineLevel = pp.outline;
    if (pp.pageBreakBefore) attrs.pageBreakBefore = true;
    if (pp.noLn) attrs.noLineNumbers = true;
    const tabs = direct.tabs ?? (builtin ? undefined : chain.pp.tabs);
    if (tabs) attrs.tabs = tabs;
    if (pp.shade) attrs.shade = pp.shade;
    if (pp.shadeRef) attrs.shadeRef = pp.shadeRef;
    if (pp.border) attrs.border = pp.border;
    if (pp.pattern) attrs.pattern = pp.pattern;
    return { attrs, direct, chain, builtin, list };
  }

  private tableProps(tblPr: XNode | undefined) {
    const sh = this.sh;
    const styleId = attrOf(findKid(tblPr, 'tblStyle') ?? {}, 'val');
    const bordersNode = findKid(tblPr, 'tblBorders');
    let borders = resolveChain(sh, styleId).borders;
    if (bordersNode) borders = kidsOf(bordersNode).some((e) => !['nil', 'none'].includes(attrOf(e, 'val') ?? 'nil'));
    // one of our own table styles: the table keeps the style and its options, and the style draws the lines
    const nova = styleOfNovaId(styleId);
    // propiedades de la tabla: alineación, color y grosor del borde, márgenes de celda y fila de encabezado
    const tblProps: Record<string, unknown> = {};
    const jcv = attrOf(findKid(tblPr, 'jc') ?? {}, 'val');
    if (jcv === 'center') tblProps.align = 'center';
    else if (jcv === 'right' || jcv === 'end') tblProps.align = 'right';
    if (bordersNode) {
      const edge = kidsOf(bordersNode).find((e) => !['nil', 'none'].includes(attrOf(e, 'val') ?? 'nil'));
      const col = edge && attrOf(edge, 'color');
      if (col && col !== 'auto' && /^[0-9a-f]{6}$/i.test(col)) tblProps.borderColor = '#' + col.toLowerCase();
      const sz = edge && num(attrOf(edge, 'sz'));
      if (sz && sz !== 4) tblProps.borderWidth = sz / 8;
    }
    const mar = findKid(tblPr, 'tblCellMar');
    if (mar) {
      const side = (n: string) => num(attrOf(findKid(mar, n) ?? {}, 'w'));
      const x = side('left') ?? side('right');
      const y = side('top') ?? side('bottom');
      if ((x !== undefined && x !== 108) || (y !== undefined && y !== 0)) tblProps.padding = { x: twipsToPt(x ?? 108), y: twipsToPt(y ?? 0) };
    }
    if (!styleId || styleId === 'TableNormal') tblProps.plain = true;
    if (nova) {
      tblProps.tstyle = nova.id;
      tblProps.topts = optionsOfTblLook(findKid(tblPr, 'tblLook'));
      borders = false;
    }
    return { tblProps, borders, nova };
  }

  private paragraph(p: XNode): { pieces: PMNode[]; list?: { numId: number; ilvl: number } } {
    const pPrNode = findKid(p, 'pPr');
    const { attrs, direct, chain, builtin, list } = this.paraProps(pPrNode);
    const change = findKid(pPrNode, 'pPrChange');
    if (change) attrs.prChange = prChangeOf(change, 'paragraph', this.paraProps(findKid(change, 'pPr')).attrs);
    const firstRun = kidsOf(p).find((k) => tagOf(k) === 'r');
    const firstInner = firstRun && kidsOf(firstRun).find((k) => tagOf(k) !== 'rPr');
    if (firstInner && tagOf(firstInner) === 'br' && attrOf(firstInner, 'type') === 'column') {
      attrs.columnBreakBefore = true;
      this.dropColBreak = true;
    }
    if (direct.insMark) attrs.ins = { id: direct.insMark.id, author: direct.insMark.author, date: direct.insMark.date };
    if (direct.delMark) attrs.del = { id: direct.delMark.id, author: direct.delMark.author, date: direct.delMark.date };

    const runBase = merge(builtin ? {} : chain.rp);
    const pieces: (PMNode[] | 'break')[] = [[]];
    const cur = () => pieces[pieces.length - 1] as PMNode[];
    const runCtx = { base: runBase, builtin: !!builtin };
    this.inline(kidsOf(p), null, runCtx, cur, () => pieces.push('break', []));

    const hadBreak = pieces.includes('break');
    const out: PMNode[] = [];
    for (const piece of pieces) {
      if (piece === 'break') out.push(nodeTypes.page_break!.create());
      else if (piece.length || !hadBreak) out.push(nodeTypes.paragraph!.create(attrs, piece));
    }
    return { pieces: out, list };
  }

  private dropColBreak = false;

  // -- inline content --

  private inline(kids: XNode[], link: string | null, rc: { base: RP; builtin: boolean }, cur: () => PMNode[], onPageBreak: () => void) {
    for (const k of kids) {
      switch (tagOf(k)) {
        case 'r': this.run(k, link, rc, cur, onPageBreak); break;
        case 'hyperlink': {
          const rid = attrOf(k, 'id');
          const anchor = attrOf(k, 'anchor');
          const href = rid ? this.rels.get(rid)?.target : anchor ? '#' + anchor : undefined;
          this.inline(kidsOf(k), href ?? link, rc, cur, onPageBreak);
          break;
        }
        case 'ins':
        case 'moveTo': {
          const prev = this.ins;
          this.ins = revOf(k) ?? null;
          this.inline(kidsOf(k), link, rc, cur, onPageBreak);
          this.ins = prev;
          break;
        }
        case 'del':
        case 'moveFrom': {
          const prev = this.del;
          this.del = revOf(k) ?? null;
          this.inline(kidsOf(k), link, rc, cur, onPageBreak);
          this.del = prev;
          break;
        }
        case 'smartTag':
        case 'customXml':
        case 'dir':
        case 'bdo': this.inline(kidsOf(k), link, rc, cur, onPageBreak); break;
        case 'sdt': this.inlineSdt(k, link, rc, cur, onPageBreak); break;
        case 'fldSimple': {
          const instr = attrOf(k, 'instr') ?? '';
          // one inside the instruction of another field is part of that instruction
          if (this.suppressed()) {
            const outer = this.fields[this.fields.length - 1];
            if (outer && outer.phase === 'instr') outer.instr += FIELD_OPEN + instr + FIELD_SEP + allDeep(k, 'instrText').concat(allDeep(k, 't')).map(textOfNode).join('') + FIELD_CLOSE;
            break;
          }
          const spec = parseFieldInstr(instr);
          if (spec) {
            const result = textOfNode(k);
            cur().push(nodeTypes.field!.create({ kind: spec.kind, arg: spec.arg, switches: spec.switches, result: result || null }, null, this.marks({}, {}, null)));
          } else this.inline(kidsOf(k), link, rc, cur, onPageBreak);
          break;
        }
        case 'bookmarkStart': {
          const name = attrOf(k, 'name') ?? '';
          if (name && name !== '_GoBack' && !this.suppressed()) cur().push(nodeTypes.bookmark!.create({ name }));
          break;
        }
        case 'commentRangeStart': {
          const id = 'c' + (attrOf(k, 'id') ?? '');
          if (this.sh.comments.has(id) && !this.activeComments.includes(id)) this.activeComments.push(id);
          break;
        }
        case 'commentRangeEnd': {
          const id = 'c' + (attrOf(k, 'id') ?? '');
          this.activeComments = this.activeComments.filter((x) => x !== id);
          break;
        }
        case 'oMathPara':
          for (const m of kidsOf(k)) if (tagOf(m) === 'oMath') this.math(m, true, cur);
          break;
        case 'oMath': this.math(k, false, cur); break;
        default:
      }
    }
  }

  private math(m: XNode, display: boolean, cur: () => PMNode[]) {
    if (this.suppressed()) return;
    const tree = fromOMML(kidsOf(m), tagOf, kidsOf, (n, a) => attrOf(n, a), textOfNode);
    const tex = toTex(tree).trim();
    if (tex) cur().push(nodeTypes.math!.create({ tex, display, omml: ommlString(m), ommlTex: tex }));
  }

  private inlineSdt(sdt: XNode, link: string | null, rc: { base: RP; builtin: boolean }, cur: () => PMNode[], onPageBreak: () => void) {
    const pr = findKid(sdt, 'sdtPr');
    const content = findKid(sdt, 'sdtContent');
    if (!content) return;
    if (findKid(pr, 'picture') || findKid(pr, 'docPartObj')) {
      // not modelled: keep the content
      this.inline(kidsOf(content), link, rc, cur, onPageBreak);
      return;
    }
    const inner: PMNode[] = [];
    this.inline(kidsOf(content), link, rc, () => inner, onPageBreak);
    cur().push(nodeTypes.content_control!.create(controlAttrs(pr), inner));
  }

  private suppressed(): boolean {
    return this.fields.some((f) => f.phase === 'instr');
  }

  private captureField(): FieldState | undefined {
    for (let i = this.fields.length - 1; i >= 0; i--) if (this.fields[i]!.mode === 'capture' && this.fields[i]!.phase === 'result') return this.fields[i];
    return undefined;
  }

  private run(r: XNode, link: string | null, rc: { base: RP; builtin: boolean }, cur: () => PMNode[], onPageBreak: () => void) {
    const sh = this.sh;
    const direct = parseRPr(findKid(r, 'rPr'), sh.fonts);
    const rStyle = attrOf(findKid(findKid(r, 'rPr') ?? {}, 'rStyle') ?? {}, 'val');
    const charRP = rStyle && sh.styles.get(rStyle)?.name.toLowerCase() !== 'hyperlink' ? resolveChain(sh, rStyle).rp : {};
    // a character style of its own is kept as a style, so only what the run says over it is direct formatting
    const cstyle = charStyle(sh, rStyle);
    const over = (rp: RP): RP => (cstyle ? merge(rp, charRP) : rp);
    const eff = merge(rc.builtin ? {} : sh.baseRP, rc.base, charRP, direct);
    // a field with mode "link" turns its result runs into a link
    const lf = [...this.fields].reverse().find((f) => f.mode === 'link' && f.phase === 'result');
    let marks = this.marks(eff, over(rc.builtin ? {} : sh.baseRP), lf?.href ?? link);
    if (cstyle) marks.push(markTypes.cstyle!.create({ id: cstyle }));
    // a tracked change of formatting: the formatting the run had before is kept in a mark, so the change can be rejected
    const chg = findKid(findKid(r, 'rPr') ?? {}, 'rPrChange');
    if (chg) {
      const rev = revOf(chg)!;
      const beforeMarks = this.marks(merge(rc.builtin ? {} : sh.baseRP, rc.base, charRP, parseRPr(findKid(chg, 'rPr'), sh.fonts)), over(rc.builtin ? {} : sh.baseRP), lf?.href ?? link);
      const before = beforeMarks.filter((m) => FORMAT_MARKS.includes(m.type.name)).map((m) => ({ type: m.type.name, attrs: m.attrs }));
      marks = [...marks, markTypes.fmt!.create({ id: rev.id, author: rev.author, date: rev.date, before: JSON.stringify(before) })];
    }
    let buf = '';
    const flush = () => {
      if (buf) cur().push(writerSchema.text(buf, marks));
      buf = '';
    };
    const children = (list: XNode[]) => {
      for (const c of list) {
        const t = tagOf(c);
        if (t === 'fldChar') {
          const ty = attrOf(c, 'fldCharType');
          if (ty === 'begin') this.fields.push({ instr: '', phase: 'instr', mode: 'normal', result: '', marks });
          else if (ty === 'separate') {
            const f = this.fields[this.fields.length - 1];
            if (f) {
              f.phase = 'result';
              // a field inside the instruction of another one only gives it its text
              if (this.suppressed()) continue;
              const spec = parseFieldInstr(f.instr);
              const href = hyperlinkOf(f.instr);
              if (spec && !this.captureField()) {
                f.mode = 'capture';
                f.spec = spec;
              } else if (href) {
                f.mode = 'link';
                f.href = href;
              }
            }
          } else if (ty === 'end') {
            flush();
            const f = this.fields.pop();
            const outerInstr = this.fields[this.fields.length - 1];
            if (f && outerInstr && this.suppressed()) {
              if (outerInstr.phase === 'instr') outerInstr.instr += FIELD_OPEN + f.instr + FIELD_SEP + f.result + FIELD_CLOSE;
              continue;
            }
            if (f && f.mode === 'capture' && f.spec) {
              const result = f.result;
              const outer = this.captureField();
              if (outer) outer.result += result;
              else cur().push(nodeTypes.field!.create({ kind: f.spec.kind, arg: f.spec.arg, switches: f.spec.switches, result: result || null }, null, f.marks));
            } else if (f && !f.spec && f.phase === 'instr') {
              // a field without result (XE entries): keep what we understand
              const spec = parseFieldInstr(f.instr);
              if (spec && !this.suppressed()) cur().push(nodeTypes.field!.create({ kind: spec.kind, arg: spec.arg, switches: spec.switches, result: '' }, null, f.marks));
            }
          }
          continue;
        }
        if (t === 'instrText') {
          const f = this.fields[this.fields.length - 1];
          if (f && f.phase === 'instr') f.instr += textOfNode(c);
          else if (f && this.suppressed()) f.result += textOfNode(c);
          continue;
        }
        if (this.suppressed()) {
          const f = this.fields[this.fields.length - 1];
          if (f && f.phase === 'result' && t === 't') f.result += textOfNode(c);
          continue;
        }
        const cap = this.captureField();
        if (cap) {
          if (t === 't' || t === 'delText') {
            if (!cap.result) cap.marks = marks;
            cap.result += textOfNode(c);
          } else if (t === 'tab') cap.result += '\t';
          continue;
        }
        switch (t) {
          case 't':
          case 'delText': buf += textOfNode(c); break;
          case 'tab': buf += '\t'; break;
          case 'noBreakHyphen': buf += '‑'; break;
          case 'softHyphen': buf += '\u00ad'; break;
          case 'br': {
            const ty = attrOf(c, 'type');
            flush();
            if (ty === 'page') onPageBreak();
            else if (ty === 'column' && this.dropColBreak) this.dropColBreak = false;
            else cur().push(nodeTypes.hard_break!.create());
            break;
          }
          case 'cr': flush(); cur().push(nodeTypes.hard_break!.create()); break;
          case 'drawing': flush(); this.drawing(c, cur, marks); break;
          case 'pict': flush(); this.pict(c, cur); break;
          case 'AlternateContent': {
            flush();
            const choice = findKid(c, 'Choice');
            if (choice) children(kidsOf(choice));
            break;
          }
          case 'footnoteReference':
          case 'endnoteReference': {
            flush();
            const kind = t === 'footnoteReference' ? 'footnote' : 'endnote';
            const id = attrOf(c, 'id') ?? '';
            const body = (kind === 'footnote' ? this.sh.footnotes : this.sh.endnotes).get(id);
            cur().push(nodeTypes.footnote!.create({ kind, id: `${kind[0]}${id}-${++this.sh.noteSeq}`, body: body ? noteBodyOf(blocksOf(body)) : null }, null, marks.filter((m) => m.type.name !== 'comment')));
            break;
          }
          default:
        }
      }
    };
    children(kidsOf(r));
    flush();
  }

  private marks(eff: RP, base: RP, href: string | null): Mark[] {
    const m: Mark[] = [];
    if (eff.b && !base.b) m.push(markTypes.strong!.create());
    if (eff.i && !base.i) m.push(markTypes.em!.create());
    if (eff.u && !base.u) m.push(markTypes.underline!.create({ style: eff.ustyle ?? 'single', color: eff.ucolor ?? null }));
    if (eff.strike && !base.strike) m.push(markTypes.strike!.create());
    if (eff.dstrike && !base.dstrike) m.push(markTypes.dstrike!.create());
    if (eff.spc && eff.spc !== base.spc) m.push(markTypes.spacing!.create({ value: eff.spc }));
    if (eff.color && eff.color !== base.color) m.push(markTypes.color!.create({ value: eff.color, ref: eff.colorRef ?? null }));
    if (eff.hl && eff.hl !== base.hl) m.push(markTypes.highlight!.create({ value: eff.hl }));
    if (eff.font && (eff.font !== base.font || (eff.fontTheme ?? null) !== (base.fontTheme ?? null))) m.push(markTypes.fontFamily!.create({ value: eff.font, theme: eff.fontTheme ?? null }));
    if (eff.sz && eff.sz !== base.sz) m.push(markTypes.fontSize!.create({ value: eff.sz }));
    if (eff.vert) m.push((eff.vert === 'superscript' ? markTypes.superscript : markTypes.subscript)!.create());
    if (eff.caps && eff.caps !== base.caps) m.push(markTypes.caps!.create({ value: eff.caps }));
    for (const e of TEXT_EFFECTS) if (eff[e] && !base[e]) m.push(markTypes[e]!.create());
    if (eff.vanish && !base.vanish) m.push(markTypes.vanish!.create());
    if (eff.scale && eff.scale !== (base.scale ?? 100)) m.push(markTypes.scale!.create({ value: eff.scale }));
    if (eff.pos && eff.pos !== base.pos) m.push(markTypes.position!.create({ value: eff.pos }));
    if (eff.kern !== undefined && eff.kern !== (base.kern ?? 0)) m.push(markTypes.kern!.create({ value: eff.kern }));
    if (eff.bdr && eff.bdr !== base.bdr) m.push(markTypes.charborder!.create({ ...eff.bdr }));
    if (eff.textfx && eff.textfx.xml !== base.textfx?.xml) m.push(markTypes.textfx!.create({ ...eff.textfx }));
    if (eff.noProof && !base.noProof) m.push(markTypes.noproof!.create());
    if (eff.lang && eff.lang !== base.lang) m.push(markTypes.lang!.create({ value: eff.lang }));
    if (href) m.push(markTypes.link!.create({ href }));
    for (const id of this.activeComments) {
      const info = this.sh.comments.get(id);
      if (info && !info.parent) m.push(markTypes.comment!.create({ id }));
    }
    if (this.ins) m.push(markTypes.ins!.create({ id: this.ins.id, author: this.ins.author, date: this.ins.date }));
    if (this.del) m.push(markTypes.del!.create({ id: this.del.id, author: this.del.author, date: this.del.date }));
    return m;
  }

  private image(rid: string | undefined, w: number | null, h: number | null, alt: string, cur: () => PMNode[], marks: Mark[] = [], extra: Record<string, unknown> = {}) {
    const n = this.imageNode(rid, w, h, alt, marks, extra);
    if (n) cur().push(n);
  }

  /** The image node for a relationship id (with a warning and `null` when the picture cannot be read). */
  private imageNode(rid: string | undefined, w: number | null, h: number | null, alt: string, marks: Mark[] = [], extra: Record<string, unknown> = {}): PMNode | null {
    const { svgRid, ...rest } = extra as { svgRid?: string } & Record<string, unknown>;
    extra = rest;
    const rel = rid ? this.rels.get(rid) : undefined;
    if (!rel) return null;
    if (rel.external) {
      this.warn('Hay imágenes vinculadas a un archivo externo; se omiten.');
      return null;
    }
    const path = this.baseDir + rel.target.replace(/^\//, '').replace(/^word\//, '');
    const uri = this.sh.media.get(path.replace(/^word\/word\//, 'word/'));
    if (!uri) {
      this.warn(`Formato de imagen no admitido (${rel.target.split('.').pop()}); se omite.`);
      return null;
    }
    const made = this.sh.pictures.get(path.replace(/^word\/word\//, 'word/'));
    const read = this.sh.ocr.get(path.replace(/^word\/word\//, 'word/'));
    // an SVG hung from the picture (`asvg:svgBlip`, an icon): the SVG is the picture and the PNG is kept as its fallback
    const svgRel = svgRid ? this.rels.get(svgRid) : undefined;
    const svgUri = svgRel && !svgRel.external ? this.sh.media.get((this.baseDir + svgRel.target.replace(/^\//, '').replace(/^word\//, '')).replace(/^word\/word\//, 'word/')) : undefined;
    return nodeTypes.image!.create({ src: svgUri ?? uri, ...(svgUri ? { png: uri } : {}), alt, width: w, height: h, ...(made ? { orig: made.orig, edits: made.edits } : {}), ...(read ? { ocr: read } : {}), ...extra }, null, marks.filter((m) => m.type.name === 'ins' || m.type.name === 'del' || m.type.name === 'comment'));
  }

  private drawing(d: XNode, cur: () => PMNode[], marks: Mark[]) {
    // un grupo se mira antes que una forma: sus hijas también son `wsp`
    const chartRef = findDeep(d, 'chart');
    if (chartRef && attrOf(chartRef, 'id') !== undefined) {
      this.chart(d, chartRef, cur);
      return;
    }
    const dgm = findDeep(d, 'relIds');
    if (dgm) {
      this.smartArt(d, dgm, cur);
      return;
    }
    const wgp = findDeep(d, 'wgp');
    if (wgp) {
      this.group(d, wgp, cur);
      return;
    }
    const wsp = findDeep(d, 'wsp');
    if (wsp) {
      this.shape(d, wsp, cur);
      return;
    }
    const blip = findDeep(d, 'blip');
    if (!blip) {
      if (findDeep(d, 'chart') || findDeep(d, 'dgm')) this.warn('Los gráficos y diagramas incrustados no se admiten y se omiten.');
      return;
    }
    const ext = findDeep(d, 'extent');
    const cx = num(ext && attrOf(ext, 'cx')), cy = num(ext && attrOf(ext, 'cy'));
    const pr = findDeep(d, 'docPr');
    const extra: Record<string, unknown> = {};
    const src = findDeep(d, 'srcRect');
    if (src) {
      const f = (k: string) => Math.min(0.95, Math.max(0, (num(attrOf(src, k)) ?? 0) / 100000));
      const crop = { l: f('l'), t: f('t'), r: f('r'), b: f('b') };
      if (crop.l || crop.t || crop.r || crop.b) extra.crop = crop;
    }
    const xf = findDeep(d, 'xfrm');
    if (xf) {
      const rot = num(attrOf(xf, 'rot'));
      if (rot) extra.rotate = Math.round((((rot / 60000) % 360) + 360) % 360);
      if (/^(1|true)$/.test(attrOf(xf, 'flipH') ?? '')) extra.flipH = true;
      if (/^(1|true)$/.test(attrOf(xf, 'flipV') ?? '')) extra.flipV = true;
    }
    const ln = findDeep(d, 'ln');
    const lc = ln && findDeep(ln, 'srgbClr');
    if (ln && lc && !findDeep(ln, 'noFill')) extra.border = { color: `#${(attrOf(lc, 'val') ?? '000000').toLowerCase()}`, width: Math.max(0.25, Math.round(((num(attrOf(ln, 'w')) ?? 12700) / 12700) * 4) / 4) };
    const fx = readEffects(findDeep(d, 'effectLst'));
    if (fx) extra.fx = fx;
    const anchor = findDeep(d, 'anchor');
    if (anchor) {
      if (findDeep(anchor, 'wrapTopAndBottom')) extra.wrap = 'top';
      else if (findDeep(anchor, 'wrapSquare') || findDeep(anchor, 'wrapTight') || findDeep(anchor, 'wrapThrough')) {
        const ph = findDeep(anchor, 'positionH');
        const al = ph && textOfNode(findDeep(ph, 'align') ?? {});
        const side = findDeep(anchor, 'wrapSquare') ?? findDeep(anchor, 'wrapTight') ?? findDeep(anchor, 'wrapThrough');
        extra.wrap = al === 'right' || (al !== 'left' && attrOf(side!, 'wrapText') === 'left') ? 'right' : 'left';
        if (!al) this.warn('La posición exacta de una imagen flotante se convierte en «a la izquierda» o «a la derecha» con el texto alrededor.');
      } else {
        // sin ajuste de texto: libre delante o detrás, en el punto donde Word la colocó
        const at = this.anchorOf(d);
        extra.wrap = at.wrap;
        extra.x = at.x;
        extra.y = at.y;
      }
      extra.anchor = parseAnchor(anchor, { wrap: (extra.wrap as string) ?? null, x: (extra.x as number) ?? 0, y: (extra.y as number) ?? 0 });
    }
    const svgBlip = findDeep(blip, 'svgBlip');
    if (svgBlip && attrOf(svgBlip, 'embed')) extra.svgRid = attrOf(svgBlip, 'embed');
    this.image(attrOf(blip, 'embed'), cx ? Math.round(cx / EMU_PER_PX) : null, cy ? Math.round(cy / EMU_PER_PX) : null, (pr && (attrOf(pr, 'descr') ?? attrOf(pr, 'title'))) || '', cur, marks, extra);
  }

  /** Wrapping and position of an anchored drawing (`inline` when it is not anchored); x and y are pixels from the paragraph. */
  private anchorOf(d: XNode): { wrap: string; x: number; y: number; anchor: Anchor | null } {
    const anchor = findDeep(d, 'anchor');
    let wrap = 'inline';
    let x = 0, y = 0;
    if (anchor) {
      const behind = attrOf(anchor, 'behindDoc') === '1' || attrOf(anchor, 'behindDoc') === 'true';
      const ph = findKid(anchor, 'positionH');
      const pv = findKid(anchor, 'positionV');
      if (findKid(anchor, 'wrapTopAndBottom')) wrap = 'topBottom';
      else if (findKid(anchor, 'wrapSquare') || findKid(anchor, 'wrapTight') || findKid(anchor, 'wrapThrough')) {
        const align = textOfNode(findKid(ph ?? {}, 'align') ?? {});
        wrap = align === 'right' ? 'right' : 'left';
      } else wrap = behind ? 'behind' : 'front';
      x = Math.round((num(textOfNode(findKid(ph ?? {}, 'posOffset') ?? {})) ?? 0) / EMU_PER_PX);
      y = Math.round((num(textOfNode(findKid(pv ?? {}, 'posOffset') ?? {})) ?? 0) / EMU_PER_PX);
    }
    return { wrap, x, y, anchor: anchor ? parseAnchor(anchor, { wrap, x, y }) : null };
  }

  /** A DrawingML shape (`wps:wsp`) or text box. */
  private shape(d: XNode, wsp: XNode, cur: () => PMNode[]) {
    const ext = findDeep(d, 'extent');
    const w = Math.max(10, Math.round((num(ext && attrOf(ext, 'cx')) ?? 1143000) / EMU_PER_PX));
    const h = Math.max(10, Math.round((num(ext && attrOf(ext, 'cy')) ?? 762000) / EMU_PER_PX));
    const pr = findDeep(d, 'docPr');
    cur().push(this.shapeNode(wsp, w, h, this.anchorOf(d), (pr && attrOf(pr, 'descr')) || ''));
  }

  /**
   * WordArt de un `wps:wsp`: la transformación (`a:prstTxWarp` de su `bodyPr`) y el estilo del texto, que Word guarda en extensiones
   * `w14:*` del `w:rPr` de las letras (se toma la primera que las tenga). `null` si no hay ni una ni otro.
   */
  private wordArtOf(wsp: XNode): { fx: WordArtFx; warp: { prst: string; adj?: Record<string, number> } | null } | null {
    const body = findKid(wsp, 'bodyPr');
    const tw = body && findKid(body, 'prstTxWarp');
    const prst = tw && attrOf(tw, 'prst');
    let warp: { prst: string; adj?: Record<string, number> } | null = null;
    if (prst && prst !== 'textNoShape') {
      const adj: Record<string, number> = {};
      const av = findKid(tw!, 'avLst');
      if (av) for (const g of kidsOf(av)) {
        if (tagOf(g) !== 'gd') continue;
        const p = parseGuide(attrOf(g, 'name'), attrOf(g, 'fmla'));
        if (p) adj[p[0]] = p[1];
      }
      warp = { prst, ...(Object.keys(adj).length ? { adj } : {}) };
    }
    const color = (n: XNode | undefined | null): FxColor | null => {
      const c = n && findKid(n, 'srgbClr');
      const v = c && attrOf(c, 'val');
      if (!c || !v || !/^[0-9a-f]{6}$/i.test(v)) return null;
      const al = findKid(c, 'alpha');
      return { color: '#' + v.toLowerCase(), alpha: al ? (num(attrOf(al, 'val')) ?? 100000) / 100000 : 1 };
    };
    const tf = findDeep(wsp, 'textFill');
    const to = findDeep(wsp, 'textOutline');
    const gl = findDeep(wsp, 'glow');
    const sh = findDeep(wsp, 'shadow');
    const rf = findDeep(wsp, 'reflection');
    if (!warp && !tf && !to && !gl && !sh && !rf) return null;
    let fill: FxFill = { type: 'solid', color: '#000000' };
    if (tf) {
      const sf = findKid(tf, 'solidFill');
      const gf = findKid(tf, 'gradFill');
      if (findKid(tf, 'noFill')) fill = { type: 'none' };
      else if (sf) fill = { type: 'solid', ...(color(sf) ?? { color: '#000000' }) };
      else if (gf) {
        const stops: ({ pos: number } & FxColor)[] = [];
        const lst = findKid(gf, 'gsLst');
        if (lst) for (const g of kidsOf(lst)) {
          const c = color(g);
          if (tagOf(g) === 'gs' && c) stops.push({ pos: (num(attrOf(g, 'pos')) ?? 0) / 100000, ...c });
        }
        const lin = findKid(gf, 'lin');
        if (stops.length >= 2) fill = { type: 'gradient', angle: (num(lin && attrOf(lin, 'ang')) ?? 5400000) / 60000, stops };
      }
    }
    const fx: WordArtFx = { fill };
    const oc = to && color(findKid(to, 'solidFill'));
    if (to && oc) fx.outline = { ...oc, width: emuToPx(num(attrOf(to, 'w')) ?? 9525) };
    const gc = gl && color(gl);
    if (gl && gc) fx.glow = { ...gc, radius: emuToPx(num(attrOf(gl, 'rad')) ?? 0) };
    const sc = sh && color(sh);
    if (sh && sc) {
      const dist = emuToPx(num(attrOf(sh, 'dist')) ?? 0);
      const dir = ((num(attrOf(sh, 'dir')) ?? 0) / 60000) * (Math.PI / 180);
      fx.shadow = { ...sc, blur: emuToPx(num(attrOf(sh, 'blurRad')) ?? 0), dx: Math.round(dist * Math.cos(dir) * 100) / 100, dy: Math.round(dist * Math.sin(dir) * 100) / 100 };
    }
    if (rf) fx.reflection = { alpha: (num(attrOf(rf, 'stA')) ?? 50000) / 100000, size: (num(attrOf(rf, 'endPos')) ?? 35000) / 100000, gap: emuToPx(num(attrOf(rf, 'dist')) ?? 0) };
    return { fx, warp };
  }

  /** The shape node of a `wps:wsp`, `w` x `h` pixels, placed as `at` says (inside a group: x and y from the group's corner). */
  private shapeNode(wsp: XNode, w: number, h: number, at: { wrap: string; x: number; y: number; anchor?: Anchor | null }, alt: string): PMNode {
    const spPr = findKid(wsp, 'spPr');
    const geom = findKid(spPr, 'prstGeom');
    const prst = attrOf(geom ?? {}, 'prst') ?? 'rect';
    const cg = geom ? undefined : spPr && findKid(spPr, 'custGeom');
    const cust = cg ? readCustPaths(cg) : null;
    const isTxBox = !!attrOf(findKid(wsp, 'cNvSpPr') ?? {}, 'txBox');
    let kind = hasPreset(prst) ? prst : 'rect';
    if (!hasPreset(prst) && !cust) this.warn(`La forma "${prst}" se muestra como un rectángulo.`);
    if (isTxBox && kind === 'rect') kind = 'textbox';
    const colorOf = (n: XNode | undefined): string | null => dmlColor(n && findKid(n, 'solidFill'), readingTheme);
    const adj: Record<string, number> = {};
    const av = geom && findKid(geom, 'avLst');
    if (av) for (const g of kidsOf(av)) {
      if (tagOf(g) !== 'gd') continue;
      const p = parseGuide(attrOf(g, 'name'), attrOf(g, 'fmla'));
      if (p) adj[p[0]] = p[1];
    }
    const adjust = hasPreset(prst) ? (cleanAdjust(kind, adj) ?? null) : null;
    const noFill = !!(spPr && findKid(spPr, 'noFill'));
    // what the shape does not say comes from its theme style
    const style = readShapeStyle(findKid(wsp, 'style'));
    const styleFill = style?.fill && style.fill.idx !== '0' ? resolveColor(style.fill.color, readingTheme) : null;
    const styleLine = style?.ln && style.ln.idx !== '0' ? resolveColor(style.ln.color, readingTheme) : null;
    const ownFill = colorOf(spPr);
    const fill = noFill ? '#ffffff' : (ownFill ?? styleFill ?? '#ffffff');
    const ln = spPr && findKid(spPr, 'ln');
    const noLine = !!(ln && findKid(ln, 'noFill'));
    const ownStroke = colorOf(ln);
    const stroke = ownStroke ?? styleLine ?? '#000000';
    const ownWidth = num(ln && attrOf(ln, 'w'));
    // line widths of the Office theme for lnRef 1, 2 and 3
    const styleWidth = styleLine ? ([6350, 12700, 19050][Number(style!.ln!.idx) - 1] ?? 12700) : null;
    const strokeWidth = noLine ? 0 : Math.max(0, (ownWidth ?? styleWidth ?? 12700) / 9525);
    const wstyle: ShapeStyle | null = style && {
      ...style,
      base: { fill: !noFill && !ownFill ? styleFill : null, stroke: !ownStroke ? styleLine : null, strokeWidth: ownWidth === undefined && styleWidth !== null ? strokeWidth : null },
    };
    const textColor = style?.font ? resolveColor(style.font.color, readingTheme) : null;
    const xfrm = spPr && findKid(spPr, 'xfrm');
    const rot = num(xfrm && attrOf(xfrm, 'rot'));
    // text of the shape
    const tx = findKid(findKid(wsp, 'txbx') ?? {}, 'txbxContent');
    const paras: PMNode[] = [];
    if (tx) for (const b of this.blocks(kidsOf(tx))) if (b.type.name === 'paragraph') paras.push(b);
    return nodeTypes.shape!.create(
      { kind, width: w, height: h, fill, wstyle, textColor, fillNone: !!cust && noFill, ...(cust ? { cust } : {}), stroke, strokeWidth, rotation: rot ? Math.round((rot / 60000) * 10) / 10 : 0, adj: adjust, wordart: this.wordArtOf(wsp), wrap: at.wrap, x: at.x, y: at.y, anchor: at.anchor ?? null, alt },
      paras,
    );
  }

  /** A chart (`c:chart` / `cx:chart`): the chart part is interpreted and its data grid comes from the cached values. */
  private chart(d: XNode, ref: XNode, cur: () => PMNode[]) {
    const rel = this.rels.get(attrOf(ref, 'id') ?? '');
    const xml = rel && !rel.external ? this.sh.charts.get(this.baseDir + rel.target.replace(/^\//, '').replace(/^word\//, '')) : undefined;
    if (!xml) {
      this.warn('Hay un gráfico cuya parte no está en el archivo y se omite.');
      return;
    }
    const read = readChartPart(xml);
    if ('skip' in read) {
      this.warn(`Un gráfico no se pudo interpretar (${read.skip}) y se omite.`);
      return;
    }
    const ext = findDeep(d, 'extent');
    const w = Math.max(20, Math.round((num(ext && attrOf(ext, 'cx')) ?? 4572000) / EMU_PER_PX));
    const h = Math.max(20, Math.round((num(ext && attrOf(ext, 'cy')) ?? 2743200) / EMU_PER_PX));
    const pr = findDeep(d, 'docPr');
    cur().push(nodeTypes.chart!.create({ width: w, height: h, ...this.anchorOf(d), alt: (pr && (attrOf(pr, 'descr') ?? attrOf(pr, 'title'))) || '', chart: read.spec, grid: read.grid, raw: this.sh.chartRaw.get(this.baseDir + rel!.target.replace(/^\//, '').replace(/^word\//, '')) ?? null }));
  }

  /** A SmartArt (`dgm:relIds`): its parts are read from `word/diagrams/` and kept whole; the drawing is shown from the cached part. */
  private smartArt(d: XNode, ids: XNode, cur: () => PMNode[]) {
    const part = (rid: string | undefined): string | undefined => {
      const rel = rid ? this.rels.get(rid) : undefined;
      if (!rel || rel.external) return undefined;
      const path = this.baseDir + rel.target.replace(/^\//, '').replace(/^word\//, '');
      return this.sh.diagrams.get(path);
    };
    const data = part(attrOf(ids, 'dm'));
    const layout = part(attrOf(ids, 'lo'));
    const style = part(attrOf(ids, 'qs'));
    const colors = part(attrOf(ids, 'cs'));
    if (!data || !layout || !style || !colors) {
      this.warn('Hay un SmartArt incompleto y se omite.');
      return;
    }
    const parts: SmartArtParts = { data, layout, style, colors };
    try {
      const rid = drawingRelId(parseDataModel(data));
      const drawing = part(rid);
      if (drawing) parts.drawing = drawing;
    } catch {
      this.warn('Un SmartArt tiene datos que Nova Writer no entiende y se omite.');
      return;
    }
    const ext = findDeep(d, 'extent');
    const w = Math.max(20, Math.round((num(ext && attrOf(ext, 'cx')) ?? 3810000) / EMU_PER_PX));
    const h = Math.max(20, Math.round((num(ext && attrOf(ext, 'cy')) ?? 2540000) / EMU_PER_PX));
    const pr = findDeep(d, 'docPr');
    cur().push(nodeTypes.smartart!.create({ width: w, height: h, ...this.anchorOf(d), alt: (pr && (attrOf(pr, 'descr') ?? attrOf(pr, 'title'))) || '', parts }));
    if (!parts.drawing) this.warn('Un SmartArt no trae su dibujo guardado y aparece vacío hasta que se edite.');
  }

  /** A group of shapes (`wpg:wgp`) anchored or inline in a paragraph. */
  private group(d: XNode, wgp: XNode, cur: () => PMNode[]) {
    const ext = findDeep(d, 'extent');
    const w = Math.max(10, Math.round((num(ext && attrOf(ext, 'cx')) ?? 1143000) / EMU_PER_PX));
    const h = Math.max(10, Math.round((num(ext && attrOf(ext, 'cy')) ?? 762000) / EMU_PER_PX));
    const pr = findDeep(d, 'docPr');
    const node = this.groupNode(wgp, w, h, this.anchorOf(d), (pr && attrOf(pr, 'descr')) || '');
    if (node) cur().push(node);
  }

  /**
   * The group node of a `wpg:wgp` (or a `wpg:grpSp` inside one), `w` x `h` pixels. The children are mapped from the group's child
   * space (`chOff`/`chExt`) to pixels from its corner. Pictures (`pic:pic`) become images; other objects are left out with a warning.
   */
  private groupNode(g: XNode, w: number, h: number, at: { wrap: string; x: number; y: number; anchor?: Anchor | null }, alt: string): PMNode | null {
    const xf = findKid(findKid(g, 'grpSpPr') ?? {}, 'xfrm');
    const chExt = xf && findKid(xf, 'chExt');
    const chOff = xf && findKid(xf, 'chOff');
    const cw = num(chExt && attrOf(chExt, 'cx')) ?? 0;
    const ch = num(chExt && attrOf(chExt, 'cy')) ?? 0;
    const sx = cw > 0 ? w / (cw / EMU_PER_PX) : 1;
    const sy = ch > 0 ? h / (ch / EMU_PER_PX) : 1;
    const ox = (num(chOff && attrOf(chOff, 'x')) ?? 0) / EMU_PER_PX;
    const oy = (num(chOff && attrOf(chOff, 'y')) ?? 0) / EMU_PER_PX;
    const rot = num(xf && attrOf(xf, 'rot'));
    const kids: PMNode[] = [];
    for (const k of kidsOf(g)) {
      const tag = tagOf(k);
      if (tag === 'wsp' || tag === 'grpSp') {
        const kx = findKid((tag === 'wsp' ? findKid(k, 'spPr') : findKid(k, 'grpSpPr')) ?? {}, 'xfrm');
        const off = kx && findKid(kx, 'off');
        const ex = kx && findKid(kx, 'ext');
        if (!ex) continue;
        const px = Math.round(((num(off && attrOf(off, 'x')) ?? 0) / EMU_PER_PX - ox) * sx);
        const py = Math.round(((num(off && attrOf(off, 'y')) ?? 0) / EMU_PER_PX - oy) * sy);
        const kw = Math.max(1, Math.round(((num(attrOf(ex, 'cx')) ?? 0) / EMU_PER_PX) * sx));
        const kh = Math.max(1, Math.round(((num(attrOf(ex, 'cy')) ?? 0) / EMU_PER_PX) * sy));
        const nv = findKid(k, 'cNvPr');
        const kalt = (nv && attrOf(nv, 'descr')) || '';
        const place = { wrap: 'front', x: px, y: py };
        const n = tag === 'wsp' ? this.shapeNode(k, kw, kh, place, kalt) : this.groupNode(k, kw, kh, place, kalt);
        if (n) kids.push(n);
      } else if (tag === 'pic') {
        const sp = findKid(k, 'spPr');
        const kx = sp && findKid(sp, 'xfrm');
        const off = kx && findKid(kx, 'off');
        const ex = kx && findKid(kx, 'ext');
        const blip = findDeep(k, 'blip');
        if (!ex || !blip) continue;
        const nv = findDeep(k, 'cNvPr');
        const extra: Record<string, unknown> = {
          wrap: 'front',
          x: Math.round(((num(off && attrOf(off, 'x')) ?? 0) / EMU_PER_PX - ox) * sx),
          y: Math.round(((num(off && attrOf(off, 'y')) ?? 0) / EMU_PER_PX - oy) * sy),
        };
        const src = findDeep(k, 'srcRect');
        if (src) {
          const fr = (n: string) => Math.min(0.95, Math.max(0, (num(attrOf(src, n)) ?? 0) / 100000));
          const crop = { l: fr('l'), t: fr('t'), r: fr('r'), b: fr('b') };
          if (crop.l || crop.t || crop.r || crop.b) extra.crop = crop;
        }
        const prot = num(kx && attrOf(kx, 'rot'));
        if (prot) extra.rotate = Math.round((((prot / 60000) % 360) + 360) % 360);
        if (/^(1|true)$/.test((kx && attrOf(kx, 'flipH')) ?? '')) extra.flipH = true;
        if (/^(1|true)$/.test((kx && attrOf(kx, 'flipV')) ?? '')) extra.flipV = true;
        const ln = sp && findKid(sp, 'ln');
        const lc = ln && findDeep(ln, 'srgbClr');
        if (ln && lc && !findDeep(ln, 'noFill')) extra.border = { color: `#${(attrOf(lc, 'val') ?? '000000').toLowerCase()}`, width: Math.max(0.25, Math.round(((num(attrOf(ln, 'w')) ?? 12700) / 12700) * 4) / 4) };
        const gFx = readEffects(sp && findKid(sp, 'effectLst'));
        if (gFx) extra.fx = gFx;
        const gSvg = findDeep(blip, 'svgBlip');
        if (gSvg && attrOf(gSvg, 'embed')) extra.svgRid = attrOf(gSvg, 'embed');
        const img = this.imageNode(attrOf(blip, 'embed'), Math.max(1, Math.round(((num(attrOf(ex, 'cx')) ?? 0) / EMU_PER_PX) * sx)), Math.max(1, Math.round(((num(attrOf(ex, 'cy')) ?? 0) / EMU_PER_PX) * sy)), (nv && attrOf(nv, 'descr')) || '', [], extra);
        if (img) kids.push(img);
      } else if (tag === 'graphicFrame' || tag === 'contentPart') {
        this.warn('Los objetos que no son formas ni imágenes dentro de un grupo se omiten.');
      }
    }
    if (!kids.length) {
      this.warn('Un grupo de formas sin ninguna forma que se pueda leer se omite.');
      return null;
    }
    return nodeTypes.shape_group!.create({ width: w, height: h, rotation: rot ? Math.round((rot / 60000) * 10) / 10 : 0, wrap: at.wrap, x: at.x, y: at.y, anchor: at.anchor ?? null, alt }, kids);
  }

  private pict(p: XNode, cur: () => PMNode[]) {
    const img = findDeep(p, 'imagedata');
    const shape = findDeep(p, 'shape');
    const style = (shape && attrOf(shape, 'style')) || '';
    const px = (name: string) => {
      const m = new RegExp(`${name}:([\\d.]+)(pt|px)?`).exec(style);
      return m ? Math.round(parseFloat(m[1]!) * (m[2] === 'px' ? 1 : 96 / 72)) : null;
    };
    if (shape && /PowerPlusWaterMarkObject|WordPictureWatermark/i.test(attrOf(shape, 'id') ?? '')) return; // read as the document watermark
    if (img) {
      this.image(attrOf(img, 'id'), px('width'), px('height'), attrOf(img, 'title') ?? '', cur);
      return;
    }
    const tbx = findDeep(p, 'txbxContent');
    if (tbx) {
      const paras = this.blocks(kidsOf(tbx)).filter((b) => b.type.name === 'paragraph');
      cur().push(nodeTypes.shape!.create({ kind: 'textbox', width: px('width') ?? 200, height: px('height') ?? 80, fill: '#ffffff', stroke: '#000000', strokeWidth: 1 }, paras));
      return;
    }
    if (kidsOf(p).length) this.warn('Algunas formas (VML) no se admiten y se omiten.');
  }

  // -- tables --

  private table(t: XNode): PMNode {
    const tblPr = findKid(t, 'tblPr');
    const grid = findKids(findKid(t, 'tblGrid'), 'gridCol').map((g) => Math.round((num(attrOf(g, 'w')) ?? 0) / 15));
    const { tblProps, borders: drawn, nova } = this.tableProps(tblPr);
    let borders = drawn;
    const tblChange = findKid(tblPr, 'tblPrChange');
    if (tblChange) {
      const old = this.tableProps(findKid(tblChange, 'tblPr'));
      tblProps.prChange = prChangeOf(tblChange, 'table', { ...old.tblProps, borders: old.borders });
    }
    const trs = tableRows(t);
    const firstTr = trs[0]?.tr;
    if (firstTr && findKid(findKid(firstTr, 'trPr'), 'tblHeader')) tblProps.headerRow = true;
    const cap = attrOf(findKid(tblPr, 'tblCaption') ?? {}, 'val');
    const dsc = attrOf(findKid(tblPr, 'tblDescription') ?? {}, 'val');
    if (cap) tblProps.caption = cap;
    if (dsc) tblProps.descr = dsc;

    interface Cell { col: number; span: number; rowspan: number; node: XNode }
    const rows: Cell[][] = [];
    const origin: (Cell | undefined)[] = [];
    for (const { tr } of trs) {
      const row: Cell[] = [];
      let col = 0;
      const trPr = findKid(tr, 'trPr');
      if (findKid(trPr, 'gridBefore')) col += num(attrOf(findKid(trPr, 'gridBefore')!, 'val')) ?? 0;
      for (const tc of unwrapped(tr, 'tc')) {
        const tcPr = findKid(tc, 'tcPr');
        const span = num(attrOf(findKid(tcPr, 'gridSpan') ?? {}, 'val')) ?? 1;
        const vm = findKid(tcPr, 'vMerge');
        const vmVal = vm ? (attrOf(vm, 'val') ?? 'continue') : null;
        if (vmVal === 'continue' && origin[col]) {
          origin[col]!.rowspan++;
        } else {
          const cell: Cell = { col, span, rowspan: 1, node: tc };
          row.push(cell);
          origin[col] = cell;
        }
        col += span;
      }
      rows.push(row);
    }
    const trNodes = rows.map((row, at) => {
      const cells = row.map((c) => {
        const tcPr = findKid(c.node, 'tcPr');
        const own = cellProps(tcPr, !!nova);
        const tcChange = findKid(tcPr, 'tcPrChange');
        const oldPr = tcChange && findKid(tcChange, 'tcPr');
        const oldWidth = num(attrOf(findKid(oldPr, 'tcW') ?? {}, 'w'));
        const prChange = tcChange ? prChangeOf(tcChange, 'table_cell', { ...cellProps(oldPr, !!nova), colwidth: c.span === 1 && oldWidth ? [Math.round(oldWidth / 15)] : null }) : null;
        const widths = Array.from({ length: c.span }, (_, i) => grid[c.col + i] || 0);
        const content = this.blocks(kidsOf(c.node).filter((k) => tagOf(k) !== 'tcPr'));
        return nodeTypes.table_cell!.create(
          { colspan: c.span, rowspan: c.rowspan, colwidth: widths.every((w) => w > 0) ? widths : null, ...own, prChange },
          content.length ? content : [nodeTypes.paragraph!.create()],
        );
      });
      return nodeTypes.table_row!.create({ repeat: trs[at]!.repeat, change: rowChange(trs[at]!.tr) }, cells.length ? cells : [nodeTypes.table_cell!.create(null, [nodeTypes.paragraph!.create()])]);
    });
    return nodeTypes.table!.create({ borders, ...tblProps }, trNodes.length ? trNodes : [nodeTypes.table_row!.create(null, [nodeTypes.table_cell!.create(null, [nodeTypes.paragraph!.create()])])]);
  }
}

function cellProps(tcPr: XNode | undefined, styled: boolean) {
  const shd = attrOf(findKid(tcPr, 'shd') ?? {}, 'fill');
  const tcb = findKid(tcPr, 'tcBorders');
  const va = attrOf(findKid(tcPr, 'vAlign') ?? {}, 'val');
  return {
    background: shd && shd !== 'auto' ? '#' + shd.toLowerCase() : shd === 'auto' && styled ? 'transparent' : null,
    borders: tcb ? cellBordersOf(tcb) : null,
    vAlign: va === 'center' ? 'middle' : va === 'bottom' ? 'bottom' : va === 'top' ? 'top' : null,
  };
}

/** A tracked change of properties, with the old ones that differ from the default of the node. */
function prChangeOf(node: XNode, type: 'paragraph' | 'table' | 'table_cell', old: Record<string, unknown>): PrChange {
  const spec = nodeTypes[type]!.spec.attrs ?? {};
  const before = Object.fromEntries(PR_KEYS[type]!.filter((k) => old[k] !== undefined && old[k] !== null && JSON.stringify(old[k]) !== JSON.stringify(spec[k]?.default)).map((k) => [k, old[k]]));
  return { id: attrOf(node, 'id') ?? '0', author: attrOf(node, 'author') ?? '', date: attrOf(node, 'date') ?? '', before };
}

/** A row that was inserted or deleted with tracking on. */
function rowChange(tr: XNode): RowChange | null {
  const pr = findKid(tr, 'trPr');
  const ins = findKid(pr, 'ins');
  const node = ins ?? findKid(pr, 'del');
  if (!node) return null;
  return { kind: ins ? 'ins' : 'del', id: attrOf(node, 'id') ?? '0', author: attrOf(node, 'author') ?? '', date: attrOf(node, 'date') ?? '' };
}

/** The children of one kind, also the ones inside content controls or custom XML wrapped around them. */
function unwrapped(node: XNode, tag: string): XNode[] {
  return kidsOf(node).flatMap((k) => {
    const t = tagOf(k);
    if (t === tag) return [k];
    if (t === 'sdt') return unwrapped(findKid(k, 'sdtContent') ?? {}, tag);
    return t === 'customXml' || t === 'smartTag' ? unwrapped(k, tag) : [];
  });
}

/** The rows of a table, each with the repeating section and item it belongs to. */
function tableRows(table: XNode): { tr: XNode; repeat: RowRepeat | null }[] {
  const out: { tr: XNode; repeat: RowRepeat | null }[] = [];
  for (const k of kidsOf(table)) {
    const tag = tagOf(k);
    if (tag === 'tr') out.push({ tr: k, repeat: null });
    if (tag === 'customXml') out.push(...tableRows(k));
    if (tag !== 'sdt') continue;
    const pr = findKid(k, 'sdtPr');
    const content = findKid(k, 'sdtContent') ?? {};
    if (!findKid(pr, 'repeatingSection')) {
      out.push(...tableRows(content));
      continue;
    }
    const { id, tag: name, title } = controlAttrs(pr);
    let item = 0;
    for (const entry of kidsOf(content)) {
      const trs = tagOf(entry) === 'sdt' ? unwrapped(findKid(entry, 'sdtContent') ?? {}, 'tr') : tagOf(entry) === 'tr' ? [entry] : [];
      if (!trs.length) continue;
      for (const tr of trs) out.push({ tr, repeat: { id: id || 'rs', title, tag: name, item } });
      item++;
    }
  }
  return out;
}

/** The borders of a cell (`w:tcBorders`) as the cell attribute: `{ t, r, b, l }`, null for a side that is there to say "no line". */
function cellBordersOf(tcb: XNode): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  const sides: [string, string[]][] = [['t', ['top']], ['l', ['left', 'start']], ['b', ['bottom']], ['r', ['right', 'end']]];
  for (const [k, names] of sides) {
    const n = names.map((nm) => findKid(tcb, nm)).find(Boolean);
    if (n) out[k] = borderOfXml(n);
  }
  return Object.keys(out).length ? out : null;
}

const blocksOf = (doc: PMNode): PMNode[] => {
  const out: PMNode[] = [];
  doc.forEach((b) => {
    if (b.type.name === 'paragraph') out.push(b);
  });
  return out;
};

function hyperlinkOf(instr: string): string | null {
  const m = /^\s*HYPERLINK\s+(?:\\l\s+)?"([^"]*)"/i.exec(instr);
  if (!m) return null;
  return /\\l\s/i.test(instr) ? '#' + m[1] : m[1]!;
}

function buildLists(items: ListItem[]): PMNode[] {
  // the nesting cannot skip levels; the level of Word is kept apart when it is not the depth
  const depth: number[] = [];
  let prev = -1;
  items.forEach((it, i) => {
    depth[i] = Math.min(it.level, prev + 1);
    prev = depth[i]!;
  });
  const li = (content: PMNode[]) => nodeTypes.list_item!.create(null, content);
  const build = (i: number, at: number): { nodes: PMNode[]; next: number } => {
    const nodes: PMNode[] = [];
    while (i < items.length && depth[i]! >= at) {
      const first = items[i]!;
      const lis: PMNode[] = [];
      while (i < items.length && depth[i] === at && items[i]!.kind === first.kind && items[i]!.def === first.def && items[i]!.level === first.level && (items[i] === first || items[i]!.restart === null)) {
        const content = [items[i]!.para];
        i++;
        if (i < items.length && depth[i]! > at) {
          const r = build(i, at + 1);
          content.push(...r.nodes);
          i = r.next;
        }
        lis.push(li(content));
      }
      const attrs = { def: first.def, restart: first.restart, level: first.level !== at ? first.level : null };
      nodes.push(first.kind === 'bullet' ? nodeTypes.bullet_list!.create(attrs, lis) : nodeTypes.ordered_list!.create({ ...attrs, format: first.kind, start: first.ordinal }, lis));
    }
    return { nodes, next: i };
  };
  return build(0, 0).nodes;
}

// ---------- entry point ----------

/**
 * One of our own parts under `customXml/`: by its name, or, when a program saved the file again and renamed it (Word keeps the content and calls
 * it `item1.xml`), by the namespace written inside it.
 */
async function customPart(zip: JSZip, name: string, marker: string): Promise<string | null> {
  const own = await text(zip, `customXml/${name}`);
  if (own) return own;
  for (const f of Object.keys(zip.files)) {
    if (!/^customXml\/[^/]+\.xml$/.test(f)) continue;
    const xml = await text(zip, f);
    // the part itself, not the properties part that names the same schema
    if (xml && xml.includes(marker) && /<suitenova[\s>]/.test(xml)) return xml;
  }
  return null;
}

/** The AutoText and Quick Parts of the glossary of the file (the placeholders of its controls are not building blocks). */
async function readGlossary(zip: JSZip, sh: Shared): Promise<BuildingBlock[]> {
  const xml = await text(zip, 'word/glossary/document.xml');
  if (!xml) return [];
  const rels = parseRels(await text(zip, 'word/glossary/_rels/document.xml.rels'));
  const out: BuildingBlock[] = [];
  for (const part of findKids(findKid(rootOf(parseXml(xml), 'glossaryDocument'), 'docParts'), 'docPart')) {
    const pr = findKid(part, 'docPartPr');
    const category = findKid(pr, 'category');
    const gallery = attrOf(findKid(category, 'gallery') ?? {}, 'val');
    if (gallery !== 'autoTxt' && gallery !== 'docParts') continue;
    const content = new Converter(sh, rels).blocks(kidsOf(findKid(part, 'docPartBody') ?? {}));
    const description = attrOf(findKid(pr, 'description') ?? {}, 'val');
    out.push({
      name: attrOf(findKid(pr, 'name') ?? {}, 'val') ?? '',
      gallery: gallery === 'autoTxt' ? 'autoText' : 'quickPart',
      category: attrOf(findKid(category, 'name') ?? {}, 'val') ?? 'General',
      ...(description ? { description } : {}),
      content: content.map((n) => n.toJSON()),
    });
  }
  return out;
}

async function text(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path);
  return f ? f.async('string') : null;
}

function listFormat(f: string): ListFormat {
  return f === 'lowerLetter' || f === 'upperLetter' || f === 'lowerRoman' || f === 'upperRoman' ? f : 'decimal';
}

function parseLevel(l: XNode, fonts: Fonts, pictures: Map<number, string>): ListLevel {
  const val = (tag: string): string | undefined => attrOf(findKid(l, tag) ?? {}, 'val');
  const ilvl = num(attrOf(l, 'ilvl')) ?? 0;
  const pp = parsePPr(findKid(l, 'pPr'));
  const rp = parseRPr(findKid(l, 'rPr'), fonts);
  // a custom format may come inside an AlternateContent, with the plain one as fallback
  const alt = findKid(findKid(l, 'AlternateContent'), 'Fallback');
  const fmt = val('numFmt') ?? attrOf(findKid(alt, 'numFmt') ?? {}, 'val') ?? 'decimal';
  const level: ListLevel = {
    fmt,
    text: val('lvlText') ?? '',
    start: num(val('start')) ?? 1,
    left: pp.left ?? 36 * (ilvl + 1),
    hanging: pp.first !== undefined ? -pp.first : 18,
  };
  const numTab = findKids(findKid(findKid(l, 'pPr'), 'tabs'), 'tab').find((x) => attrOf(x, 'val') === 'num');
  const tabAt = num(numTab && attrOf(numTab, 'pos'));
  if (tabAt !== undefined) level.tab = twipsToPt(tabAt);
  const suffix = val('suff');
  if (suffix === 'space' || suffix === 'nothing') level.suffix = suffix;
  const align = val('lvlJc');
  if (align === 'right' || align === 'end' || align === 'center') level.align = align === 'center' ? 'center' : 'right';
  if (rp.font) level.font = rp.font;
  if (rp.color) level.color = rp.color.startsWith('#') ? rp.color : `#${rp.color}`;
  if (rp.b) level.bold = true;
  if (rp.i) level.italic = true;
  if (rp.sz) level.size = rp.sz;
  const picture = pictures.get(num(val('lvlPicBulletId')) ?? -1);
  if (picture) level.picture = picture;
  const restart = num(val('lvlRestart'));
  if (restart !== undefined) level.restart = restart;
  if (findKid(l, 'isLgl')) level.legal = true;
  const style = val('pStyle');
  if (style) level.style = style;
  return level;
}

function parseNumbering(xml: string | null, fonts: Fonts, images: Map<string, string>): Pick<Shared, 'numbering' | 'abstracts'> {
  const numbering: Shared['numbering'] = new Map();
  const abstracts: Shared['abstracts'] = new Map();
  if (!xml) return { numbering, abstracts };
  const root = rootOf(parseXml(xml), 'numbering');
  const pictures = new Map<number, string>();
  for (const b of findKids(root, 'numPicBullet')) {
    const data = findDeep(b, 'imagedata') ?? findDeep(b, 'blip');
    const src = images.get((data && (attrOf(data, 'id') ?? attrOf(data, 'embed'))) || '');
    if (src) pictures.set(num(attrOf(b, 'numPicBulletId')) ?? 0, src);
  }
  const levelsOf = (n: XNode): Map<number, ListLevel> => new Map(findKids(n, 'lvl').map((l) => [num(attrOf(l, 'ilvl')) ?? 0, parseLevel(l, fonts, pictures)]));
  for (const a of findKids(root, 'abstractNum')) {
    const id = num(attrOf(a, 'abstractNumId'));
    if (id === undefined) continue;
    abstracts.set(id, {
      levels: levelsOf(a),
      type: attrOf(findKid(a, 'multiLevelType') ?? {}, 'val') as ListDef['type'],
      styleLink: attrOf(findKid(a, 'styleLink') ?? {}, 'val'),
      numStyleLink: attrOf(findKid(a, 'numStyleLink') ?? {}, 'val'),
    });
  }
  for (const n of findKids(root, 'num')) {
    const id = num(attrOf(n, 'numId'));
    const abs = num(attrOf(findKid(n, 'abstractNumId') ?? {}, 'val'));
    if (id === undefined || abs === undefined) continue;
    const start = new Map<number, number>();
    const levels = new Map<number, ListLevel>();
    for (const o of findKids(n, 'lvlOverride')) {
      const ilvl = num(attrOf(o, 'ilvl')) ?? 0;
      const s = findKid(o, 'startOverride');
      if (s) start.set(ilvl, num(attrOf(s, 'val')) ?? 1);
      const own = findKid(o, 'lvl');
      if (own) levels.set(ilvl, parseLevel(own, fonts, pictures));
    }
    numbering.set(id, { abstract: abs, start, levels });
  }
  return { numbering, abstracts };
}

function parseStyles(xml: string | null, fonts: Fonts): { styles: Map<string, StyleDef>; docRP: RP; docPP: PP } {
  const styles = new Map<string, StyleDef>();
  let docRP: RP = {}, docPP: PP = {};
  if (!xml) return { styles, docRP, docPP };
  const root = rootOf(parseXml(xml), 'styles');
  const dd = findKid(root, 'docDefaults');
  docRP = parseRPr(findKid(findKid(dd, 'rPrDefault'), 'rPr'), fonts);
  docPP = parsePPr(findKid(findKid(dd, 'pPrDefault'), 'pPr'));
  for (const s of findKids(root, 'style')) {
    const id = attrOf(s, 'styleId');
    if (!id) continue;
    const tb = findKid(findKid(s, 'tblPr'), 'tblBorders');
    const link = attrOf(findKid(s, 'link') ?? {}, 'val');
    styles.set(id, {
      id,
      ...(link ? { link } : {}),
      type: attrOf(s, 'type') ?? 'paragraph',
      name: attrOf(findKid(s, 'name') ?? {}, 'val') ?? id,
      basedOn: attrOf(findKid(s, 'basedOn') ?? {}, 'val'),
      pp: parsePPr(findKid(s, 'pPr')),
      rp: parseRPr(findKid(s, 'rPr'), fonts),
      borders: tb ? kidsOf(tb).some((e) => !['nil', 'none'].includes(attrOf(e, 'val') ?? 'nil')) : undefined,
    });
  }
  return { styles, docRP, docPP };
}

/** Scale images that do not fit the text area of a page, keeping their proportions (inline images cannot overflow a page). */
function clampImages(node: PMNode, maxW: number, maxH: number): PMNode {
  if (node.type.name === 'image') {
    const w: number | null = node.attrs.width, h: number | null = node.attrs.height;
    if (!w || !h) return node;
    const k = Math.min(1, maxW / w, maxH / h);
    return k < 1 ? node.type.create({ ...node.attrs, width: Math.round(w * k), height: Math.round(h * k) }, null, node.marks) : node;
  }
  if (node.isLeaf) return node;
  const kids: PMNode[] = [];
  let changed = false;
  node.forEach((c) => {
    const n = clampImages(c, maxW, maxH);
    if (n !== c) changed = true;
    kids.push(n);
  });
  return changed ? node.copy(Fragment.fromArray(kids)) : node;
}

// ---------- comments, notes, settings ----------

function readComments(xml: string | null, extXml: string | null): { data: CommentData[]; info: Map<string, CommentInfo> } {
  const data: CommentData[] = [];
  const info = new Map<string, CommentInfo>();
  if (!xml) return { data, info };
  const root = rootOf(parseXml(xml), 'comments');
  const paraOfId = new Map<string, string>(); // last paragraph id of each comment → comment id
  const list = findKids(root, 'comment');
  for (const c of list) {
    const wid = attrOf(c, 'id') ?? '';
    const id = 'c' + wid;
    const paras = findKids(c, 'p');
    const textParts = paras.map((p) => textOfNode(p).replace(/\s+$/, ''));
    const pid = paras.length ? attrOf(paras[paras.length - 1]!, 'paraId') : undefined;
    if (pid) paraOfId.set(pid.toUpperCase(), id);
    data.push({ id, author: attrOf(c, 'author') ?? '', initials: attrOf(c, 'initials') ?? '', date: fromWordDate(attrOf(c, 'date') ?? ''), text: textParts.join('\n').trim(), parent: null, done: false });
  }
  if (extXml) {
    const eroot = rootOf(parseXml(extXml), 'commentsEx');
    for (const e of findKids(eroot, 'commentEx')) {
      const pid = (attrOf(e, 'paraId') ?? '').toUpperCase();
      const parentPid = (attrOf(e, 'paraIdParent') ?? '').toUpperCase();
      const cid = paraOfId.get(pid);
      const d = data.find((x) => x.id === cid);
      if (!d) continue;
      if (parentPid && paraOfId.has(parentPid)) d.parent = paraOfId.get(parentPid)!;
      d.done = attrOf(e, 'done') === '1' || attrOf(e, 'done') === 'true';
    }
  }
  for (const d of data) info.set(d.id, { id: d.id, parent: d.parent });
  return { data, info };
}

async function readNotes(zip: JSZip, file: string, root: 'footnotes' | 'endnotes', sh: Shared, store: Map<string, PMNode>): Promise<void> {
  const xml = await text(zip, file);
  if (!xml) return;
  const rels = parseRels(await text(zip, file.replace('word/', 'word/_rels/') + '.rels'));
  const r = rootOf(parseXml(xml), root);
  const tag = root === 'footnotes' ? 'footnote' : 'endnote';
  for (const n of findKids(r, tag)) {
    const type = attrOf(n, 'type');
    if (type === 'separator' || type === 'continuationSeparator' || type === 'continuationNotice') continue;
    const id = attrOf(n, 'id') ?? '';
    const conv = new Converter(sh, rels);
    const blocks = conv.blocks(kidsOf(n));
    // the reference mark and the space that follows it are drawn by the editor
    const fixed = blocks.map((b, i) => {
      if (i !== 0 || b.type.name !== 'paragraph') return b;
      const first = b.firstChild;
      if (first && first.isText && first.text!.startsWith(' ')) {
        const rest = first.text!.slice(1);
        const kids: PMNode[] = [];
        if (rest) kids.push(writerSchema.text(rest, first.marks));
        b.forEach((c, _o, idx) => {
          if (idx > 0) kids.push(c);
        });
        return b.type.create(b.attrs, kids, b.marks);
      }
      return b;
    });
    store.set(id, nodeTypes.doc!.create(null, fixed.length ? fixed : [nodeTypes.paragraph!.create()]));
  }
}

function readProtection(settings: XNode | undefined): Protection | null {
  const dp = findKid(settings, 'documentProtection');
  if (!dp) return null;
  const enforced = attrOf(dp, 'enforcement');
  if (enforced !== '1' && enforced !== 'true') return null;
  const edit = attrOf(dp, 'edit');
  if (edit !== 'readOnly' && edit !== 'forms' && edit !== 'comments' && edit !== 'trackedChanges') return null;
  const hash = attrOf(dp, 'hash');
  const salt = attrOf(dp, 'salt');
  const out: Protection = { mode: edit };
  if (hash && salt) out.hash = { algorithm: 'SHA-512', hash, salt, spin: num(attrOf(dp, 'spinCount')) ?? num(attrOf(dp, 'cryptSpinCount')) ?? 100000 };
  return out;
}

function readNotesOptions(settings: XNode | undefined): Partial<NotesOptions> {
  const out: Partial<NotesOptions> = {};
  const fmt = (n: XNode | undefined): NotesOptions['footnoteFormat'] | undefined => {
    const v = attrOf(findKid(n, 'numFmt') ?? {}, 'val');
    if (!v) return undefined;
    return v === 'lowerLetter' || v === 'upperLetter' || v === 'lowerRoman' || v === 'upperRoman' ? v : v === 'chicago' ? 'symbols' : 'decimal';
  };
  const fp = findKid(settings, 'footnotePr');
  const ep = findKid(settings, 'endnotePr');
  const f = fmt(fp);
  if (f) out.footnoteFormat = f;
  if (attrOf(findKid(fp, 'numRestart') ?? {}, 'val') === 'eachSect') out.footnoteRestart = 'section';
  const e = fmt(ep);
  if (e) out.endnoteFormat = e;
  return out;
}

const SRC_TYPE: Record<string, Source['type']> = { Book: 'book', BookSection: 'bookSection', JournalArticle: 'article', ConferenceProceedings: 'conference', Report: 'report', InternetSite: 'web', DocumentFromInternetSite: 'website', Film: 'film', Interview: 'interview' };

function readSources(xml: string): Source[] {
  const root = rootOf(parseXml(xml), 'Sources');
  const out: Source[] = [];
  const val = (n: XNode, tag: string) => textOfNode(findKid(n, tag) ?? {});
  for (const s of findKids(root, 'Source')) {
    const names = allDeep(s, 'Person').map((p) => {
      const last = textOfNode(findKid(p, 'Last') ?? {});
      const first = textOfNode(findKid(p, 'First') ?? {});
      return first ? `${last}, ${first}` : last;
    });
    out.push({
      tag: val(s, 'Tag'), type: SRC_TYPE[val(s, 'SourceType')] ?? 'other', authors: names, title: val(s, 'Title'), year: val(s, 'Year'), publisher: val(s, 'Publisher'), city: val(s, 'City'),
      journal: val(s, 'JournalName'), volume: val(s, 'Volume'), issue: val(s, 'Issue'), pages: val(s, 'Pages'), url: val(s, 'URL'), accessed: '', doi: val(s, 'DOI'), edition: val(s, 'Edition'),
    });
  }
  return out;
}

/** Look for a watermark in a header: the VML WordArt (or picture) shape Word writes. */
function findWatermark(root: XNode, rels: Map<string, Rel>, media: Map<string, string>): Watermark | null {
  for (const shape of allDeep(root, 'shape')) {
    const id = attrOf(shape, 'id') ?? '';
    if (!/PowerPlusWaterMarkObject|WordPictureWatermark/i.test(id)) continue;
    const style = attrOf(shape, 'style') ?? '';
    const tp = findDeep(shape, 'textpath');
    const fill = findDeep(shape, 'fill');
    const semi = !!fill && attrOf(fill, 'opacity') !== undefined;
    const rotated = /rotation:\s*(315|-45)/.test(style);
    if (tp) {
      const font = /font-family:"?'?([^";']+)/.exec(attrOf(tp, 'style') ?? '')?.[1] ?? 'Calibri';
      const color = (attrOf(shape, 'fillcolor') ?? '#c0c0c0').toString();
      const named: Record<string, string> = { silver: '#c0c0c0', gray: '#808080', red: '#ff0000', black: '#000000' };
      const c = /^#[0-9a-f]{6}$/i.test(color) ? color : (named[color.toLowerCase()] ?? '#c0c0c0');
      return { text: attrOf(tp, 'string') ?? '', image: null, font, color: c, size: 0, semitransparent: semi, layout: rotated ? 'diagonal' : 'horizontal', scale: 100 };
    }
    const img = findDeep(shape, 'imagedata');
    if (img) {
      const rel = rels.get(attrOf(img, 'id') ?? '');
      const uri = rel && media.get('word/' + rel.target.replace(/^\/?(word\/)?/, ''));
      if (uri) return { text: null, image: uri, font: 'Calibri', color: '#c0c0c0', size: 0, semitransparent: semi, layout: rotated ? 'diagonal' : 'horizontal', scale: 100 };
    }
  }
  return null;
}

export async function readDocx(data: Uint8Array | ArrayBuffer): Promise<ReadResult> {
  const zip = await JSZip.loadAsync(data);
  const warnings = new Set<string>();
  const docXml = await text(zip, 'word/document.xml');
  if (!docXml) throw new Error('El archivo no es un documento de Word válido (falta word/document.xml).');

  const theme = await text(zip, 'word/theme/theme1.xml');
  let docTheme: DocTheme | undefined;
  if (theme) {
    try {
      docTheme = readThemeXml(theme);
    } catch {
      warnings.add('No se pudo leer el tema del documento; se usa el tema de Office.');
    }
  }
  readingTheme = docTheme;
  const fonts: Fonts = {
    theme: docTheme,
    minor: theme ? /<(?:a:)?minorFont>\s*<(?:a:)?latin\s+typeface="([^"]*)"/.exec(theme)?.[1] : undefined,
    major: theme ? /<(?:a:)?majorFont>\s*<(?:a:)?latin\s+typeface="([^"]*)"/.exec(theme)?.[1] : undefined,
  };
  const { styles, docRP, docPP } = parseStyles(await text(zip, 'word/styles.xml'), fonts);
  const normal = [...styles.values()].find((s) => s.type === 'paragraph' && s.name.toLowerCase() === 'normal');
  const baseRP = merge(docRP, normal?.rp ?? {});
  const basePP = merge(docPP, normal?.pp ?? {});

  const media = new Map<string, string>();
  await Promise.all(
    Object.keys(zip.files)
      .filter((p) => p.startsWith('word/media/'))
      .map(async (p) => {
        const mime = MIME[p.split('.').pop()!.toLowerCase()];
        if (mime) media.set(p, `data:${mime};base64,${await zip.file(p)!.async('base64')}`);
      }),
  );

  const numberingImages = new Map<string, string>();
  for (const [rid, rel] of parseRels(await text(zip, 'word/_rels/numbering.xml.rels'))) {
    const src = media.get(rel.target.startsWith('word/') ? rel.target : `word/${rel.target.replace(/^\//, '')}`);
    if (src) numberingImages.set(rid, src);
  }
  const { numbering, abstracts } = parseNumbering(await text(zip, 'word/numbering.xml'), fonts, numberingImages);
  const pictures = new Map<string, { orig: string; edits: unknown }>();
  {
    const xml = await customPart(zip, 'novaPictures1.xml', 'urn:suitenova:pictures:1');
    const m = xml && xml.includes('urn:suitenova:pictures:1') ? /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(xml.replace(/\]\]\]\]><!\[CDATA\[>/g, ']]>')) : null;
    if (m) {
      try {
        const index = JSON.parse(m[1]!) as Record<string, { file: string; edits: unknown }>;
        for (const [name, v] of Object.entries(index)) {
          const f = zip.file(`customXml/media/${v.file}`);
          const mime = MIME[v.file.split('.').pop()!.toLowerCase()];
          if (f && mime) pictures.set(`word/media/${name}`, { orig: `data:${mime};base64,${await f.async('base64')}`, edits: v.edits });
        }
      } catch {
        /* the picture stays as it is */
      }
    }
  }

  const ocr = new Map<string, unknown>();
  {
    const xml = await customPart(zip, 'novaOcr1.xml', 'urn:suitenova:ocr:1');
    const m = xml && xml.includes('urn:suitenova:ocr:1') ? /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(xml.replace(/\]\]\]\]><!\[CDATA\[>/g, ']]>')) : null;
    if (m) {
      try {
        for (const [name, v] of Object.entries(JSON.parse(m[1]!) as Record<string, unknown>)) if (v && typeof v === 'object' && typeof (v as { text?: unknown }).text === 'string') ocr.set(`word/media/${name}`, v);
      } catch {
        /* the pictures are read again when someone asks */
      }
    }
  }

  const diagrams = new Map<string, string>();
  await Promise.all(
    Object.keys(zip.files)
      .filter((p) => /^word\/diagrams\/[^/]+\.xml$/.test(p))
      .map(async (p) => void diagrams.set(p, await zip.file(p)!.async('string'))),
  );

  const charts = new Map<string, string>();
  await Promise.all(
    Object.keys(zip.files)
      .filter((p) => /^word\/charts\/(chart|chartEx)[^/]*\.xml$/.test(p))
      .map(async (p) => void charts.set(p, await zip.file(p)!.async('string'))),
  );
  // las partes de cada gráfico tal cual, para escribirlas de vuelta con los cambios fusionados
  const chartRaw = new Map<string, Record<string, Uint8Array>>();
  for (const main of charts.keys()) {
    const files: Record<string, Uint8Array> = { [main]: await zip.file(main)!.async('uint8array') };
    const relsPath = `${main.slice(0, main.lastIndexOf('/') + 1)}_rels/${main.slice(main.lastIndexOf('/') + 1)}.rels`;
    const relsFile = zip.file(relsPath);
    if (relsFile) {
      const text = await relsFile.async('string');
      files[relsPath] = new TextEncoder().encode(text);
      for (const m of text.matchAll(/<Relationship\b[^>]*>/g)) {
        const tag = m[0];
        const target = /Target="([^"]+)"/.exec(tag)?.[1];
        if (!target || /TargetMode="External"/.test(tag)) continue;
        const parts = (target.startsWith('/') ? target.slice(1) : main.slice(0, main.lastIndexOf('/') + 1) + target).split('/');
        const out: string[] = [];
        for (const x of parts) {
          if (x === '..') out.pop();
          else if (x && x !== '.') out.push(x);
        }
        const path = out.join('/');
        const f = zip.file(path);
        if (f) files[path] = await f.async('uint8array');
      }
    }
    chartRaw.set(main, files);
  }

  const commentsRead = readComments(await text(zip, 'word/comments.xml'), await text(zip, 'word/commentsExtended.xml'));
  const sh: Shared = {
    zip, styles, baseRP, basePP, fonts, numbering, abstracts, listDefs: new Map(), restarted: new Set(), media, pictures, ocr, diagrams, charts, chartRaw, warnings, counters: new Map(), sections: 0,
    comments: commentsRead.info, footnotes: new Map(), endnotes: new Map(), noteSeq: 0, custom: new Map(),
  };
  await readNotes(zip, 'word/footnotes.xml', 'footnotes', sh, sh.footnotes);
  await readNotes(zip, 'word/endnotes.xml', 'endnotes', sh, sh.endnotes);

  const mainRels = parseRels(await text(zip, 'word/_rels/document.xml.rels'));
  builtinStyles(sh);
  const main = new Converter(sh, mainRels);
  const root = rootOf(parseXml(docXml), 'document');
  const bodyNode = findKid(root, 'body');
  const bodyKids = kidsOf(bodyNode ?? {});

  const settingsXml = await text(zip, 'word/settings.xml');
  const settings = settingsXml ? rootOf(parseXml(settingsXml), 'settings') : undefined;
  const tabTwips = num(attrOf(findKid(settings, 'defaultTabStop') ?? {}, 'val'));
  const tabStop = tabTwips ? twipsToPt(tabTwips) : undefined;
  const evenAndOdd = !!findKid(settings, 'evenAndOddHeaders');
  const hyph = findKid(settings, 'autoHyphenation');
  const autoHyphenate = !!hyph && !['0', 'false', 'off'].includes(attrOf(hyph, 'val') ?? '1');
  const bg = findKid(root, 'background');
  const bgColor = bg && attrOf(bg, 'color');
  const pageColor = bgColor && /^[0-9a-f]{6}$/i.test(bgColor) && !!findKid(settings, 'displayBackgroundShape') ? '#' + bgColor.toLowerCase() : null;
  const trackChanges = !!findKid(settings, 'trackRevisions');
  const protection = readProtection(settings);
  const noteOpts = readNotesOptions(settings);

  // header and footer parts (read once, shared by the sections that point at them)
  const parts: Record<string, PMNode> = {};
  let watermark: Watermark | null = null;
  const readPart = async (relId: string | undefined, kind: 'header' | 'footer'): Promise<string | null> => {
    const rel = relId ? mainRels.get(relId) : undefined;
    if (!rel) return null;
    const file = 'word/' + rel.target.replace(/^\/?(word\/)?/, '');
    if (parts[file]) return file;
    const xml = await text(zip, file);
    if (!xml) return null;
    const rels = parseRels(await text(zip, file.replace('word/', 'word/_rels/') + '.rels'));
    const r = rootOf(parseXml(xml), kind === 'header' ? 'hdr' : 'ftr');
    let kids = kidsOf(r ?? {});
    let onlyWatermark = false;
    if (kind === 'header' && r) {
      const wm = findWatermark(r, rels, media);
      if (wm) {
        watermark ??= wm;
        // the paragraph that only holds the watermark is not part of the header text
        const before = kids.length;
        kids = kids.filter((k) => !(tagOf(k) === 'p' && allDeep(k, 'shape').some((s) => /PowerPlusWaterMarkObject|WordPictureWatermark/i.test(attrOf(s, 'id') ?? '')) && textOfNode(k).trim() === ''));
        onlyWatermark = before > 0 && kids.every((k) => tagOf(k) === 'p' && textOfNode(k).trim() === '' && !findDeep(k, 'drawing') && !findDeep(k, 'pict'));
      }
    }
    if (onlyWatermark) return null;
    const content = new Converter(sh, rels).blocks(kids);
    parts[file] = nodeTypes.doc!.create(null, content.length ? content : [nodeTypes.paragraph!.create()]);
    return file;
  };

  const sectionOf = async (sect: XNode | undefined): Promise<SectionProps> => {
    const props = defaultSection();
    props.id = newSectionId();
    if (!sect) return props;
    const page = props.page;
    const sz = findKid(sect, 'pgSz');
    const mar = findKid(sect, 'pgMar');
    const pt = (n: XNode | undefined, at: string, fb: number) => {
      const v = n && num(attrOf(n, at));
      return v ? twipsToPt(v) : fb;
    };
    page.width = pt(sz, 'w', page.width);
    page.height = pt(sz, 'h', page.height);
    page.marginTop = pt(mar, 'top', page.marginTop);
    page.marginBottom = pt(mar, 'bottom', page.marginBottom);
    page.marginLeft = pt(mar, 'left', page.marginLeft);
    page.marginRight = pt(mar, 'right', page.marginRight);
    page.headerDistance = pt(mar, 'header', page.headerDistance);
    page.footerDistance = pt(mar, 'footer', page.footerDistance);
    const type = attrOf(findKid(sect, 'type') ?? {}, 'val');
    props.start = type === 'continuous' ? 'continuous' : type === 'evenPage' ? 'evenPage' : type === 'oddPage' ? 'oddPage' : 'nextPage';
    props.titlePg = !!findKid(sect, 'titlePg');
    const cols = findKid(sect, 'cols');
    if (cols) {
      const n = num(attrOf(cols, 'num')) ?? 1;
      const c: Columns = { ...oneColumn(), count: Math.max(1, Math.min(12, n)) };
      const space = num(attrOf(cols, 'space'));
      if (space !== undefined) c.space = twipsToPt(space);
      c.sep = attrOf(cols, 'sep') === '1' || attrOf(cols, 'sep') === 'true';
      const kids = findKids(cols, 'col');
      if (attrOf(cols, 'equalWidth') === '0' && kids.length === c.count) {
        c.widths = kids.map((k) => twipsToPt(num(attrOf(k, 'w')) ?? 0));
        const sp = num(attrOf(kids[0]!, 'space'));
        if (sp !== undefined) c.space = twipsToPt(sp);
      }
      props.cols = c;
    }
    const pb = findKid(sect, 'pgBorders');
    const edge = pb && ['top', 'left', 'bottom', 'right'].map((s) => findKid(pb, s)).find((e) => e && !['nil', 'none'].includes(attrOf(e, 'val') ?? 'nil'));
    if (pb && edge) {
      const v = attrOf(edge, 'val');
      const style = v === 'double' || v === 'dotted' || v === 'dashed' || v === 'triple' || v === 'thick' ? v : 'single';
      const col = attrOf(edge, 'color');
      props.borders = {
        style,
        color: col && /^[0-9a-f]{6}$/i.test(col) ? '#' + col.toLowerCase() : '#000000',
        width: Math.max(0.25, (num(attrOf(edge, 'sz')) ?? 4) / 8),
        offset: num(attrOf(edge, 'space')) ?? 24,
        from: attrOf(pb, 'offsetFrom') === 'text' ? 'text' : 'page',
      };
    }
    const lnt = findKid(sect, 'lnNumType');
    if (lnt) {
      const rs = attrOf(lnt, 'restart');
      props.lineNumbers = {
        countBy: Math.max(1, num(attrOf(lnt, 'countBy')) ?? 1),
        start: (num(attrOf(lnt, 'start')) ?? 0) + 1,
        restart: rs === 'continuous' || rs === 'newSection' ? rs : 'newPage',
        distance: attrOf(lnt, 'distance') ? twipsToPt(num(attrOf(lnt, 'distance')) ?? 0) : 18,
      };
    }
    const pn = findKid(sect, 'pgNumType');
    if (pn) {
      const st = num(attrOf(pn, 'start'));
      if (st !== undefined) props.pgNumStart = st;
      const f = attrOf(pn, 'fmt');
      if (f === 'lowerLetter' || f === 'upperLetter' || f === 'lowerRoman' || f === 'upperRoman') props.pgNumFmt = f;
    }
    for (const kind of ['header', 'footer'] as const) {
      const refs: HFRefs = noRefs();
      for (const ref of findKids(sect, kind + 'Reference')) {
        const t = attrOf(ref, 'type');
        const key = t === 'first' ? 'first' : t === 'even' ? 'even' : 'default';
        refs[key] = await readPart(attrOf(ref, 'id'), kind);
      }
      props[kind] = refs;
    }
    return props;
  };

  // split the body at the paragraphs that end a section
  const groups: { kids: XNode[]; sect: XNode | undefined }[] = [];
  let cur: XNode[] = [];
  for (const k of bodyKids) {
    const t = tagOf(k);
    if (t === 'sectPr') continue;
    cur.push(k);
    if (t === 'p') {
      const sp = findKid(findKid(k, 'pPr'), 'sectPr');
      if (sp) {
        groups.push({ kids: cur, sect: sp });
        cur = [];
      }
    }
  }
  groups.push({ kids: cur, sect: findKids(bodyNode, 'sectPr').pop() });

  const sections: PMNode[] = [];
  for (const g of groups) {
    const props = await sectionOf(g.sect);
    let blocks = main.blocks(g.kids);
    if (!blocks.length) blocks = [nodeTypes.paragraph!.create()];
    const px = (v: number) => (v * 96) / 72;
    blocks = blocks.map((b) => clampImages(b, px(props.page.width - props.page.marginLeft - props.page.marginRight), px(props.page.height - props.page.marginTop - props.page.marginBottom)));
    sections.push(makeSection(blocks, props));
  }
  const listStyles = main.listStyles();
  const body = nodeTypes.doc!.create(null, sections);

  const defaults: DocDefaults = {
    fontFamily: baseRP.font ?? DEFAULT_DOC_DEFAULTS.fontFamily,
    ...(baseRP.fontTheme ? { fontTheme: baseRP.fontTheme } : {}),
    fontSize: baseRP.sz ?? 10,
    lineHeight: basePP.line ?? 1,
    spaceAfter: basePP.after ?? 0,
    ...(baseRP.kern ? { kern: baseRP.kern } : {}),
    ...(baseRP.lang && baseRP.lang !== 'es-ES' ? { lang: baseRP.lang } : {}),
    ...(tabStop && tabStop !== 36 ? { tabStop } : {}),
  };
  const core = await text(zip, 'docProps/core.xml');
  const coreProp = (tag: string): string | undefined => {
    const v = core && new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(core)?.[1];
    return v ? v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&') : undefined;
  };
  const title = coreProp('dc:title');
  const author = coreProp('dc:creator');
  const types = await text(zip, '[Content_Types].xml');

  // our own part and the bibliography sources
  let nova: Record<string, any> = {};
  let sources: Source[] = [];
  for (const f of Object.keys(zip.files).filter((p) => /^customXml\/[^/]+\.xml$/.test(p))) {
    const xml = await text(zip, f);
    if (!xml) continue;
    if (xml.includes('urn:suitenova:writer:1')) {
      const m = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(xml.replace(/\]\]\]\]><!\[CDATA\[>/g, ']]>'));
      try {
        if (m) nova = JSON.parse(m[1]!);
      } catch {
        warnings.add('No se pudo leer la parte de datos propios del documento (macros, combinación de correspondencia).');
      }
    } else if (/<(?:b:)?Sources[\s>]/.test(xml)) sources = readSources(xml);
  }

  const doc: WriterDoc = {
    ...emptyWriterDoc(defaults),
    body,
    ...(listStyles.length ? { listStyles } : {}),
    ...(sh.custom.size ? { styles: [...[...PARAGRAPH_STYLES, ...CHARACTER_STYLES].map((s) => sh.custom.get(s.id) ?? { ...s }), ...[...sh.custom.values()].filter((s) => !STYLE_BY_ID.has(s.id))] } : {}),
    parts,
    evenAndOdd,
    pageColor,
    autoHyphenate,
    trackChanges,
    protection,
    watermark: watermark ?? nova.watermark ?? null,
    comments: commentsRead.data,
    sources: (nova.sources as Source[] | undefined) ?? sources,
    citeStyle: nova.citeStyle ?? 'apa',
    notes: { footnoteFormat: 'decimal', footnoteRestart: 'continuous', endnoteFormat: 'lowerRoman', ...(nova.notes ?? {}), ...noteOpts },
    macros: nova.macros ?? [],
    mailMerge: nova.mailMerge ?? null,
    signature: nova.signature ?? null,
    isTemplate: !!types && /wordprocessingml\.template\.main\+xml/.test(types),
    ...(docTheme ? { theme: docTheme } : {}),
    title: title || undefined,
    author: author || undefined,
    subject: coreProp('dc:subject'),
    keywords: coreProp('cp:keywords'),
    description: coreProp('dc:description'),
    category: coreProp('cp:category'),
  };
  const created = coreProp('dcterms:created') ?? (core && /<dcterms:created[^>]*>([^<]*)</.exec(core)?.[1]);
  if (created) doc.created = created;
  const app = await text(zip, 'docProps/app.xml');
  const company = app && /<Company>([^<]*)<\/Company>/.exec(app)?.[1];
  if (company) doc.company = company.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const customXml = await text(zip, 'docProps/custom.xml');
  if (customXml) {
    const props = findKids(rootOf(parseXml(customXml), 'Properties'), 'property').map((p) => {
      const value = kidsOf(p)[0];
      return { name: attrOf(p, 'name') ?? '', type: value ? tagOf(value) : 'lpwstr', value: value ? textOfNode(value) : '' };
    });
    if (props.length) doc.customProps = props.filter((p) => p.name);
  }
  const revision = Number(coreProp('cp:revision'));
  if (Number.isInteger(revision) && revision > 0) doc.revision = revision;
  const lastBy = coreProp('cp:lastModifiedBy');
  if (lastBy) doc.lastModifiedBy = lastBy;
  const minutes = app && /<TotalTime>(\d+)<\/TotalTime>/.exec(app)?.[1];
  if (minutes) doc.editMinutes = Number(minutes);
  const template = app && /<Template>([^<]*)<\/Template>/.exec(app)?.[1];
  if (template) doc.template = template;
  if (settings) {
    const vars = findKids(findKid(settings, 'docVars'), 'docVar');
    if (vars.length) doc.variables = Object.fromEntries(vars.map((v) => [attrOf(v, 'name') ?? '', attrOf(v, 'val') ?? '']));
  }
  const blocks = await readGlossary(zip, sh);
  if (blocks.length) doc.buildingBlocks = blocks;
  return { doc, warnings: [...warnings] };
}
