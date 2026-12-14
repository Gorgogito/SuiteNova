import { DEFAULT_OPTIONS, styleById, type Border, type TableStyle } from '@suitenova/table-core';
import { borderXml, novaStyleId, tableStyleXml, tblLookXml } from './tablestyles';
import JSZip from 'jszip';
import { ruleLabel } from '../mailmerge';
import { Node as PMNode, type Mark } from 'prosemirror-model';
import { CHARACTER_STYLES, writerSchema, type ListFormat, type ParagraphStyleDef } from '../schema';
import { bordersOf, SIDES, TEXT_EFFECTS, type BorderSide, type DropCap, type ShadePattern } from '../para-format';
import { defaultStyles } from '../styles';
import { esc } from './xml';
import { EMU_PER_PX, ptToTwips, sectionPropsOf, type CommentData, type WriteResult, type WriterDoc } from './model';
import { columnWidths, noRefs, type SectionProps } from '../sections';
import { resolvePart } from '../layout';
import { parseMath, toOMML } from '@suitenova/math-core';
import { avLstXml, presetOf, resolveKind } from '@suitenova/shapes-core';
import { prstTxWarpXml, w14Fx, type WordArtFx } from '@suitenova/wordart-core';
import { CT_CHARTEX, CT_CHARTEX_COLORS, CT_CHARTEX_STYLE, NS_CX, REL_CHARTEX, chartParts, mainChartPath, renameBundle, rewriteRawChart, writeGridWorkbook, type ChartGrid, type ChartSpec } from '@suitenova/chart-core';
import { DIAGRAM_URI, PART_TYPES, parseDataModel, setDrawingRelId, writeDataModel, type SmartArtParts } from '@suitenova/smartart-core';
import { officeTheme, paletteOf, refToWord, resolveRef, writeThemeXml, type ColorRef, type DocTheme } from '@suitenova/theme-core';
import { inheritedDef, isList, type ListDef, type ListLevel } from '../lists';
import { anchorXml, keptAnchor } from './anchor';
import { shapeStyleXml, type ShapeStyle } from './shape-style';
import { splitInstr } from '../fields';
import { nodeTypes, type PrChange, type RowChange, type RowRepeat } from '../schema';
import { REL, W_NS, XML_HEAD, fieldInstr, hex, hex8, relsXml, toWordDate } from './shared';
import { commentsExtendedXml, commentsXml, customXmlParts, footnotesXml, settingsXml, watermarkParagraph, type NoteOut } from './writer-parts';

const NUM_FMT: Record<ListFormat, string> = { decimal: 'decimal', lowerLetter: 'lowerLetter', upperLetter: 'upperLetter', lowerRoman: 'lowerRoman', upperRoman: 'upperRoman' };
const MIME_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/jpg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/webp': 'webp' };

export interface PartCtx {
  rels: string[]; // relationship xml fragments for this part
  nextRel: number;
  hyperlinks: Map<string, string>;
}

export class Ctx {
  warnings = new Set<string>();
  media: { name: string; data: Uint8Array; ext: string }[] = [];
  mediaByKey = new Map<string, string>();
  /** The original and the edits of each edited picture, by the name of its media (they go in a part of our own that Word ignores). */
  pictures = new Map<string, { orig: string; edits: unknown }>();
  /** The text read from each picture (OCR), by the name of its media. */
  ocr = new Map<string, unknown>();
  /** Our table styles that the tables of the document use (they are written as table styles of the styles part). */
  tableStyles = new Map<string, TableStyle>();
  docPrId = 1;
  /** Partes de SmartArt (`word/diagrams/…`) que van al paquete. */
  diagrams: { path: string; xml: string; content: string }[] = [];
  diagramSeq = 0;
  /** Partes de gráfico (parte, relaciones, libro incrustado, estilo) que van al paquete. */
  chartFiles: { path: string; data: Uint8Array }[] = [];
  chartSeq = 0;
  /** El libro incrustado de cada gráfico, generado antes de escribir (es asíncrono). */
  chartBooks = new WeakMap<object, Uint8Array>();
  /** Las partes de los gráficos que vienen de otro programa, con los cambios fusionados (null: se escribe uno nuevo). */
  chartRaws = new WeakMap<object, Record<string, Uint8Array> | null>();
  /** Elementos `w14:*` (estilo de WordArt) que van al final del `w:rPr` de cada letra mientras se escribe el texto de una forma. */
  fxTail = '';
  nums: { numId: number; abstractId: number; override: [number, number] | null }[] = [];
  abstracts = new Map<string, number>(); // kind or definition id → abstractNumId
  /** The list definitions used, and the numbering that each one is following. */
  listDefs = new Map<string, ListDef>();
  defNum = new Map<string, number>();
  /** Paragraph styles linked to a level of a list (numbered headings). */
  linkedStyles = new Map<string, { def: string; level: number }>();
  listStyles: { name: string; def: string; numId: number }[] = [];
  revId = 1;
  bookmarkId = 1;
  sdtId = 100;
  comments: CommentData[] = [];
  /** w:id of each comment. */
  commentNum = new Map<string, number>();
  /** Order index of the first and last inline node covered by each comment. */
  commentSpan = new Map<string, { first: number; last: number }>();
  /** Replies of each root comment. */
  replies = new Map<string, string[]>();
  inlineCounter = 0;
  footnotes: NoteOut[] = [];
  endnotes: NoteOut[] = [];
  noteSeq = 0;
  warn(m: string) {
    this.warnings.add(m);
  }
  abstractFor(key: string): number {
    let id = this.abstracts.get(key);
    if (id === undefined) {
      id = this.abstracts.size;
      this.abstracts.set(key, id);
    }
    return id;
  }
  numFor(key: string, override: [number, number] | null): number {
    const numId = this.nums.length + 1;
    this.nums.push({ numId, abstractId: this.abstractFor(key), override });
    return numId;
  }
  /** The numbering of a list that follows a definition: the same one goes on until a list starts again. */
  numForDef(def: ListDef, restart: number | null, level: number): number {
    this.listDefs.set(def.id, def);
    let numId = this.defNum.get(def.id);
    if (numId === undefined || restart !== null) {
      numId = this.numFor(def.id, restart === null ? null : [level, restart]);
      this.defNum.set(def.id, numId);
    }
    return numId;
  }
  rev(author: string, date: string): string {
    return `w:id="${this.revId++}" w:author="${esc(author || 'Autor')}" w:date="${esc(normDate(date))}"`;
  }
}

const normDate = toWordDate;

export function newPart(): PartCtx {
  return { rels: [], nextRel: 1, hyperlinks: new Map() };
}

export class RelSink {
  media(name: string, part: PartCtx): string {
    const key = 'media/' + name;
    const existing = part.rels.findIndex((r) => r.includes(`Target="${key}"`));
    if (existing >= 0) return /Id="([^"]+)"/.exec(part.rels[existing]!)![1]!;
    const id = `rId${part.nextRel++}`;
    part.rels.push(`<Relationship Id="${id}" Type="${REL.image}" Target="${key}"/>`);
    return id;
  }
  link(href: string, part: PartCtx): string {
    const have = part.hyperlinks.get(href);
    if (have) return have;
    const id = `rId${part.nextRel++}`;
    part.hyperlinks.set(href, id);
    part.rels.push(`<Relationship Id="${id}" Type="${REL.hyperlink}" Target="${esc(href)}" TargetMode="External"/>`);
    return id;
  }
}

// ---------- the theme ----------

/** The theme of the document being written: a colour that points at it is written with the value it has for this theme. */
let writing: DocTheme = officeTheme();

/** `w:themeColor` and its tint or shade (or the `themeFill` ones for a shading). */
function themeAttrs(ref: ColorRef | null | undefined, fill = false): string {
  if (!ref) return '';
  const w = refToWord(ref);
  const p = fill ? 'themeFill' : 'themeColor';
  return ` w:${p}="${w.themeColor}"` + (w.themeTint ? ` w:${fill ? 'themeFillTint' : 'themeTint'}="${w.themeTint}"` : '') + (w.themeShade ? ` w:${fill ? 'themeFillShade' : 'themeShade'}="${w.themeShade}"` : '');
}

/** The value of a colour: for the theme of the document when it points at it, as it is otherwise. */
const colorVal = (value: string, ref?: ColorRef | null): string => hex(ref ? resolveRef(writing, ref) : value);

/** `w:rFonts` of a font: when it is the theme's, with the reference too (Word draws the theme's font then). */
function rFontsXml(name: string, which?: 'major' | 'minor' | null, eastAsia = false): string {
  const n = esc(which ? writing.fonts[which].latin : name);
  const th = which ? ` w:asciiTheme="${which}HAnsi" w:hAnsiTheme="${which}HAnsi" w:cstheme="${which}Bidi"${eastAsia ? ` w:eastAsiaTheme="${which}EastAsia"` : ''}` : '';
  return `<w:rFonts w:ascii="${n}" w:hAnsi="${n}"${eastAsia ? ` w:eastAsia="${n}"` : ''} w:cs="${n}"${th}/>`;
}

// ---------- runs ----------

const UNDERLINE_TO_FILE: Record<string, string> = { single: 'single', double: 'double', thick: 'thick', dotted: 'dotted', dash: 'dash', dotDash: 'dotDash', wavy: 'wave' };

/** A line of `w:pBdr` or `w:bdr`. */
const lineXml = (tag: string, l: BorderSide): string => `<w:${tag} w:val="${l.style}" w:sz="${Math.round(l.width * 8)}" w:space="${Math.round(l.space)}" w:color="${l.color ? hex(l.color) : 'auto'}"/>`;

/** `w:pBdr` and `w:shd` of a paragraph or of a paragraph style. */
function boxXml(border: unknown, shade: string | null | undefined, shadeRef: ColorRef | null | undefined, pattern: ShadePattern | null | undefined): string {
  const b = bordersOf(border);
  let out = b ? `<w:pBdr>${SIDES.map((s) => (b[s] ? lineXml(s, b[s]!) : '')).join('')}</w:pBdr>` : '';
  if (shade || pattern) out += `<w:shd w:val="${pattern ? esc(pattern.val) : 'clear'}" w:color="${pattern?.color ? hex(pattern.color) : 'auto'}" w:fill="${shade ? colorVal(shade, shadeRef) : 'auto'}"${shade ? themeAttrs(shadeRef, true) : ''}/>`;
  return out;
}

function rPr(marks: readonly Mark[], extra = '', tail = ''): string {
  let dstrike = '', spacing = '';
  let fonts = '', b = '', i = '', strike = '', color = '', sz = '', u = '', shd = '', va = '', style = '', caps = '', lang = '', noProof = '';
  let vanish = '', scale = '', kern = '', position = '', bdr = '', textfx = '', cstyle = '';
  const effects = TEXT_EFFECTS.filter((e) => marks.some((m) => m.type.name === e));
  // in the order of the schema
  const fx = (['outline', 'shadow', 'emboss', 'imprint'] as const).map((e) => (effects.includes(e) ? `<w:${e}/>` : '')).join('');
  for (const m of marks) {
    switch (m.type.name) {
      case 'cstyle': cstyle = `<w:rStyle w:val="${esc(m.attrs.id)}"/>`; break;
      case 'vanish': vanish = '<w:vanish/>'; break;
      case 'scale': scale = `<w:w w:val="${Math.round(m.attrs.value)}"/>`; break;
      case 'kern': kern = `<w:kern w:val="${Math.round(m.attrs.value * 2)}"/>`; break;
      case 'position': position = `<w:position w:val="${Math.round(m.attrs.value * 2)}"/>`; break;
      case 'charborder': bdr = lineXml('bdr', m.attrs as BorderSide); break;
      case 'textfx': textfx = String(m.attrs.xml); break;
      case 'strong': b = '<w:b/><w:bCs/>'; break;
      case 'em': i = '<w:i/><w:iCs/>'; break;
      case 'underline': u = `<w:u w:val="${UNDERLINE_TO_FILE[m.attrs.style] ?? 'single'}"${m.attrs.color ? ` w:color="${hex(m.attrs.color)}"` : ''}/>`; break;
      case 'strike': strike = '<w:strike/>'; break;
      case 'dstrike': dstrike = '<w:dstrike/>'; break;
      case 'spacing': spacing = `<w:spacing w:val="${Math.round(m.attrs.value * 20)}"/>`; break;
      case 'superscript': va = '<w:vertAlign w:val="superscript"/>'; break;
      case 'subscript': va = '<w:vertAlign w:val="subscript"/>'; break;
      case 'color': color = `<w:color w:val="${colorVal(m.attrs.value, m.attrs.ref)}"${themeAttrs(m.attrs.ref)}/>`; break;
      case 'highlight': shd = `<w:shd w:val="clear" w:color="auto" w:fill="${hex(m.attrs.value)}"/>`; break;
      case 'fontFamily': fonts = rFontsXml(m.attrs.value, m.attrs.theme); break;
      case 'fontSize': sz = `<w:sz w:val="${Math.round(m.attrs.value * 2)}"/><w:szCs w:val="${Math.round(m.attrs.value * 2)}"/>`; break;
      case 'link': style = '<w:rStyle w:val="Hyperlink"/>'; break;
      case 'caps': caps = m.attrs.value === 'small' ? '<w:smallCaps/>' : '<w:caps/>'; break;
      case 'noproof': noProof = '<w:noProof/>'; break;
      case 'lang': lang = `<w:lang w:val="${esc(m.attrs.value)}"/>`; break;
    }
  }
  // schema order of w:rPr: rStyle, rFonts, b, i, caps/smallCaps, strike, effects, noProof, vanish, color, spacing, w, kern, position, sz, u,
  // bdr, shd, vertAlign, lang and then the Word 2010 effects (the ones of a WordArt, when there are, instead of the letter's own)
  const inner = extra + (style || cstyle) + fonts + b + i + caps + strike + dstrike + fx + noProof + vanish + color + spacing + scale + kern + position + sz + u + bdr + shd + va + lang + (tail.startsWith('<w14:') ? tail : textfx + tail);
  return inner ? `<w:rPr>${inner}</w:rPr>` : '';
}

function textRuns(text: string, props: string, deleted = false): string {
  const parts = text.split(/(\t|\u00ad)/);
  let out = '';
  const t = deleted ? 'w:delText' : 'w:t';
  for (const p of parts) {
    if (p === '') continue;
    if (p === '\t') out += `<w:r>${props}<w:tab/></w:r>`;
    else if (p === '\u00ad') out += `<w:r>${props}<w:softHyphen/></w:r>`;
    else out += `<w:r>${props}<${t} xml:space="preserve">${esc(p)}</${t}></w:r>`;
  }
  return out;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Store an image data URI as a media file of the package; returns its name, or null when it cannot be embedded. */
export function addMedia(src: string, ctx: Ctx): string | null {
  const m = /^data:([^;,]+)(?:;charset=[^;,]*)?(;base64)?,(.*)$/s.exec(src);
  if (!m) return null;
  const ext = MIME_EXT[m[1]!.toLowerCase()];
  if (!ext) return null;
  const bytes = m[2] ? b64ToBytes(m[3]!) : new TextEncoder().encode(decodeURIComponent(m[3]!));
  let name = ctx.mediaByKey.get(src);
  if (!name) {
    name = `image${ctx.media.length + 1}.${ext}`;
    ctx.media.push({ name, data: bytes, ext });
    ctx.mediaByKey.set(src, name);
  }
  return name;
}

/**
 * The originals and the edits of the edited pictures: `customXml/novaPictures1.xml` (by media name) and the original files. Word ignores
 * them (and loses them when it saves); Nova gets the pictures back as they were edited. Returns the extensions of the files written.
 */
function writePictureOriginals(zip: JSZip, ctx: Ctx, mainRels: string[], overrides: [string, string][]): Set<string> {
  const exts = new Set<string>();
  if (!ctx.pictures.size) return exts;
  const index: Record<string, { file: string; edits: unknown }> = {};
  let n = 0;
  const byOrig = new Map<string, string>();
  for (const [name, p] of ctx.pictures) {
    let file = byOrig.get(p.orig);
    if (!file) {
      const m = /^data:([^;,]+)(?:;charset=[^;,]*)?(;base64)?,(.*)$/s.exec(p.orig);
      const ext = m && MIME_EXT[m[1]!.toLowerCase()];
      if (!m || !ext) continue;
      file = `novaorig${++n}.${ext}`;
      zip.file(`customXml/media/${file}`, m[2] ? b64ToBytes(m[3]!) : new TextEncoder().encode(decodeURIComponent(m[3]!)));
      exts.add(ext);
      byOrig.set(p.orig, file);
    }
    index[name] = { file, edits: p.edits };
  }
  const json = JSON.stringify(index).replace(/\]\]>/g, ']]]]><![CDATA[>');
  zip.file('customXml/novaPictures1.xml', `${XML_HEAD}<suitenova xmlns="urn:suitenova:pictures:1"><![CDATA[${json}]]></suitenova>`);
  zip.file('customXml/novaPicturesProps1.xml', `${XML_HEAD}<ds:datastoreItem ds:itemID="{3C5E7A91-2B4D-4F68-9A0C-6E1D8B2F4A58}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="urn:suitenova:pictures:1"/></ds:schemaRefs></ds:datastoreItem>`);
  zip.file('customXml/_rels/novaPictures1.xml.rels', relsXml([`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="novaPicturesProps1.xml"/>`]));
  mainRels.push(`<Relationship Id="rIdCustomPictures" Type="${REL.customXml}" Target="../customXml/novaPictures1.xml"/>`);
  overrides.push(['/customXml/novaPicturesProps1.xml', 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml']);
  return exts;
}

/**
 * The text read from the pictures (OCR): `customXml/novaOcr1.xml`, by media name. Word ignores it (and loses it when it saves) and it is not the
 * text of the document: Word and PowerPoint do not search inside pictures, and nothing here shows it where it should not be.
 */
function writePictureOcr(zip: JSZip, ctx: Ctx, mainRels: string[], overrides: [string, string][]): void {
  if (!ctx.ocr.size) return;
  const json = JSON.stringify(Object.fromEntries(ctx.ocr)).replace(/\]\]>/g, ']]]]><![CDATA[>');
  zip.file('customXml/novaOcr1.xml', `${XML_HEAD}<suitenova xmlns="urn:suitenova:ocr:1"><![CDATA[${json}]]></suitenova>`);
  zip.file('customXml/novaOcrProps1.xml', `${XML_HEAD}<ds:datastoreItem ds:itemID="{7D2A9F40-5C1E-4B83-8E6A-31B0C9D4F7A2}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="urn:suitenova:ocr:1"/></ds:schemaRefs></ds:datastoreItem>`);
  zip.file('customXml/_rels/novaOcr1.xml.rels', relsXml([`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="novaOcrProps1.xml"/>`]));
  mainRels.push(`<Relationship Id="rIdCustomOcr" Type="${REL.customXml}" Target="../customXml/novaOcr1.xml"/>`);
  overrides.push(['/customXml/novaOcrProps1.xml', 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml']);
}

/** The media of a picture, stored in the package: its name and relationship id, or null (with a warning) when it cannot go in. */
function embedPicture(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): { name: string; rid: string; svgRid?: string } | null {
  const src: string = node.attrs.src;
  // an SVG picture (an icon) goes as Word does it: the PNG is the picture and the SVG hangs from it (`asvg:svgBlip`), so readers without SVG still see it
  const png: string | null = node.attrs.png;
  if (/^data:image\/svg\+xml/i.test(src) && png && /^data:image\/png/i.test(png)) {
    const pngName = addMedia(png, ctx);
    const svgName = addMedia(src, ctx);
    if (pngName && svgName) {
      if (node.attrs.ocr) ctx.ocr.set(pngName, node.attrs.ocr);
      return { name: pngName, rid: rels.media(pngName, part), svgRid: rels.media(svgName, part) };
    }
  }
  if (!/^data:/.test(src)) {
    ctx.warn('Hay imágenes enlazadas desde internet; no se incrustan y se sustituyen por su texto alternativo.');
    return null;
  }
  const name = addMedia(src, ctx);
  if (!name) {
    ctx.warn(`Formato de imagen no admitido en DOCX: ${/^data:([^;,]+)/.exec(src)?.[1] ?? '?'}.`);
    return null;
  }
  const orig: string | null = node.attrs.orig;
  if (orig && node.attrs.edits && /^data:/.test(orig)) ctx.pictures.set(name, { orig, edits: node.attrs.edits });
  if (node.attrs.ocr) ctx.ocr.set(name, node.attrs.ocr);
  return { name, rid: rels.media(name, part) };
}

/** The `<pic:pic>` of a picture; inside a group (`off`) it sits at that offset (px) from the group's corner. */
/** The `a:effectLst` of a picture's shadow and glow (what Word draws itself); empty without effects. */
function effectsXml(fx: { shadow?: { color: string; blur: number; dist: number; angle: number; alpha: number }; glow?: { color: string; radius: number; alpha: number } } | null): string {
  if (!fx || (!fx.shadow && !fx.glow)) return '';
  const clr = (c: string, alpha: number) => `<a:srgbClr val="${String(c).replace('#', '').toUpperCase().padEnd(6, '0').slice(0, 6)}"><a:alpha val="${Math.round(Math.max(0, Math.min(1, alpha)) * 100000)}"/></a:srgbClr>`;
  const pt = (v: number) => Math.round(v * 12700);
  const glow = fx.glow ? `<a:glow rad="${pt(fx.glow.radius)}">${clr(fx.glow.color, fx.glow.alpha)}</a:glow>` : '';
  const sh = fx.shadow ? `<a:outerShdw blurRad="${pt(fx.shadow.blur)}" dist="${pt(fx.shadow.dist)}" dir="${Math.round((((fx.shadow.angle % 360) + 360) % 360) * 60000)}" algn="ctr" rotWithShape="0">${clr(fx.shadow.color, fx.shadow.alpha)}</a:outerShdw>` : '';
  return `<a:effectLst>${glow}${sh}</a:effectLst>`;
}

function picElement(node: PMNode, id: number, name: string, rid: string, off?: { x: number; y: number }, svgRid?: string): string {
  const w = Math.round((node.attrs.width ?? 200) * EMU_PER_PX);
  const h = Math.round((node.attrs.height ?? 150) * EMU_PER_PX);
  const alt = esc(node.attrs.alt ?? '');
  const at = node.attrs;
  const crop = at.crop as { l: number; t: number; r: number; b: number } | null;
  const pct = (v: number) => Math.round(Math.min(0.95, Math.max(0, v)) * 100000);
  const rot = Math.round((((at.rotate ?? 0) % 360) + 360) % 360 * 60000);
  const xfrm = `<a:xfrm${rot ? ` rot="${rot}"` : ''}${at.flipH ? ' flipH="1"' : ''}${at.flipV ? ' flipV="1"' : ''}>`;
  const bd = at.border as { color: string; width: number } | null;
  const line = bd ? `<a:ln w="${Math.round(bd.width * 12700)}"><a:solidFill><a:srgbClr val="${bd.color.replace('#', '').toUpperCase()}"/></a:solidFill></a:ln>` : '';
  const ox = off ? Math.round(off.x * EMU_PER_PX) : 0;
  const oy = off ? Math.round(off.y * EMU_PER_PX) : 0;
  return (
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${esc(name)}" descr="${alt}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill>${svgRid ? `<a:blip r:embed="${rid}"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRid}"/></a:ext></a:extLst></a:blip>` : `<a:blip r:embed="${rid}"/>`}${crop ? `<a:srcRect l="${pct(crop.l)}" t="${pct(crop.t)}" r="${pct(crop.r)}" b="${pct(crop.b)}"/>` : ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr>${xfrm}<a:off x="${ox}" y="${oy}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${line}${effectsXml(at.fx)}</pic:spPr></pic:pic>`
  );
}

function imageXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink, props: string): string {
  const media = embedPicture(node, ctx, part, rels);
  if (!media) return textRuns(node.attrs.alt ? `[${node.attrs.alt}]` : '[imagen]', props);
  const w = Math.round((node.attrs.width ?? 200) * EMU_PER_PX);
  const h = Math.round((node.attrs.height ?? 150) * EMU_PER_PX);
  const id = ctx.docPrId++;
  const alt = esc(node.attrs.alt ?? '');
  const at = node.attrs;
  const graphic =
    `<wp:docPr id="${id}" name="Imagen ${id}" descr="${alt}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${picElement(node, id, media.name, media.rid, undefined, media.svgRid)}</a:graphicData></a:graphic>`;
  const extent = `<wp:extent cx="${w}" cy="${h}"/>`;
  const kept = keptAnchor(at);
  if (kept) return `<w:r>${props}<w:drawing>${anchorXml(kept, extent, graphic)}</w:drawing></w:r>`;
  const wrap = at.wrap as 'left' | 'right' | 'top' | 'front' | 'behind' | null;
  if (wrap === 'front' || wrap === 'behind') {
    const x = Math.round((at.x ?? 0) * EMU_PER_PX);
    const y = Math.round((at.y ?? 0) * EMU_PER_PX);
    return (
      `<w:r>${props}<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="${wrap === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1">` +
      `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${x}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${y}</wp:posOffset></wp:positionV>` +
      `${extent}<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${graphic}</wp:anchor></w:drawing></w:r>`
    );
  }
  if (!wrap) return `<w:r>${props}<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">${extent}${graphic}</wp:inline></w:drawing></w:r>`;
  const align = wrap === 'top' ? 'center' : wrap;
  const wrapXml = wrap === 'top' ? '<wp:wrapTopAndBottom/>' : `<wp:wrapSquare wrapText="${wrap === 'left' ? 'right' : 'left'}"/>`;
  return (
    `<w:r>${props}<w:drawing><wp:anchor distT="0" distB="76200" distL="${wrap === 'right' ? 152400 : 0}" distR="${wrap === 'left' ? 152400 : 0}" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>${align}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `${extent}<wp:effectExtent l="0" t="0" r="0" b="0"/>${wrapXml}${graphic}</wp:anchor></w:drawing></w:r>`
  );
}

/** A complex field: begin, instruction, separate, result, end. */
/** The instruction as runs, with the fields inside it as fields of their own. */
function instrRuns(instr: string, props: string): string {
  return splitInstr(instr)
    .map((p) =>
      typeof p === 'string'
        ? `<w:r>${props}<w:instrText xml:space="preserve">${esc(p)}</w:instrText></w:r>`
        : `<w:r>${props}<w:fldChar w:fldCharType="begin"/></w:r>${instrRuns(p.instr, props)}<w:r>${props}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${props}<w:instrText xml:space="preserve">${esc(p.result)}</w:instrText></w:r><w:r>${props}<w:fldChar w:fldCharType="end"/></w:r>`,
    )
    .join('');
}

export function fieldRuns(instr: string, result: string, props: string): string {
  return (
    `<w:r>${props}<w:fldChar w:fldCharType="begin"/></w:r>${instrRuns(instr, props)}` +
    `<w:r>${props}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${props}<w:t xml:space="preserve">${esc(result)}</w:t></w:r><w:r>${props}<w:fldChar w:fldCharType="end"/></w:r>`
  );
}

const FIELD_RESULT: Record<string, string> = { page: '1', pages: '1', numpages: '1', section: '1', sectionpages: '1', title: '', author: '', filename: '' };

function fieldXml(node: PMNode, marks: readonly Mark[], deleted: boolean): string {
  const a = node.attrs;
  const props = rPr(marks);
  void deleted;
  let result = a.result as string | null;
  if (result === null) {
    if (a.kind === 'date') result = new Date().toLocaleDateString('es-ES');
    else if (a.kind === 'time') result = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    else if (a.kind === 'mergefield') result = `«${a.arg ?? ''}»`;
    else if (a.kind === 'merge-rule') result = ruleLabel(String(a.arg), a.switches as string | null);
    else result = FIELD_RESULT[a.kind] ?? '';
  }
  if (a.kind === 'xe') return `<w:r>${props}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${props}<w:instrText xml:space="preserve">${esc(fieldInstr(a as never))}</w:instrText></w:r><w:r>${props}<w:fldChar w:fldCharType="end"/></w:r>`;
  return fieldRuns(fieldInstr(a as never), result, props);
}

/** The `<wps:wsp>` of a shape. Inside a group (`child`) it also carries its own name and its offset from the group's corner. */
/** The `a:custGeom` of a freeform: its paths with their commands, as the shape draws them. */
function custGeomXml(cust: { w: number; h: number; cmds: (string | number)[][]; fill?: string; stroke?: boolean }[]): string {
  const pt = (x: unknown, y: unknown) => `<a:pt x="${Math.round(Number(x))}" y="${Math.round(Number(y))}"/>`;
  const paths = cust
    .map((p) => {
      const cmds = p.cmds
        .map((c) => {
          if (c[0] === 'M') return `<a:moveTo>${pt(c[1], c[2])}</a:moveTo>`;
          if (c[0] === 'L') return `<a:lnTo>${pt(c[1], c[2])}</a:lnTo>`;
          if (c[0] === 'C') return `<a:cubicBezTo>${pt(c[1], c[2])}${pt(c[3], c[4])}${pt(c[5], c[6])}</a:cubicBezTo>`;
          if (c[0] === 'Q') return `<a:quadBezTo>${pt(c[1], c[2])}${pt(c[3], c[4])}</a:quadBezTo>`;
          if (c[0] === 'A') return `<a:arcTo wR="${Math.round(Number(c[1]))}" hR="${Math.round(Number(c[2]))}" stAng="${Math.round(Number(c[3]) * 60000)}" swAng="${Math.round(Number(c[4]) * 60000)}"/>`;
          return '<a:close/>';
        })
        .join('');
      return `<a:path w="${Math.round(p.w)}" h="${Math.round(p.h)}"${p.fill && p.fill !== 'norm' ? ` fill="${p.fill}"` : ''}${p.stroke === false ? ' stroke="0"' : ''}>${cmds}</a:path>`;
    })
    .join('');
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst>${paths}</a:pathLst></a:custGeom>`;
}

function wspXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink, child?: { x: number; y: number }): string {
  const a = node.attrs;
  const w = Math.round(a.width * EMU_PER_PX);
  const h = Math.round(a.height * EMU_PER_PX);
  const prst = presetOf(a.kind);
  const isText = resolveKind(a.kind) === 'textbox';
  const ws = (a.wstyle ?? null) as ShapeStyle | null;
  const themed = { fill: !!ws?.base.fill && a.fill === ws.base.fill, stroke: !!ws?.base.stroke && a.stroke === ws.base.stroke, width: ws?.base.strokeWidth != null && a.strokeWidth === ws.base.strokeWidth };
  let fill = a.fillNone || (isText && a.fill === '#ffffff') ? '<a:noFill/>' : `<a:solidFill><a:srgbClr val="${hex(a.fill)}"/></a:solidFill>`;
  let line = isText && a.stroke === '#000000' && a.strokeWidth === 0 ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="${Math.round(a.strokeWidth * 9525)}"><a:solidFill><a:srgbClr val="${hex(a.stroke)}"/></a:solidFill></a:ln>`;
  // what still comes from the theme style is left to it
  if (themed.fill && !a.fillNone) fill = '';
  if (themed.stroke && themed.width) line = '';
  let content = '';
  const wa = a.wordart as { fx: WordArtFx; warp: { prst: string; adj?: Record<string, number> } | null } | null;
  const prevTail = ctx.fxTail;
  ctx.fxTail = wa ? w14Fx(wa.fx) : '';
  node.forEach((p) => {
    content += paragraphXml(p, ctx, part, rels);
  });
  ctx.fxTail = prevTail;
  const rot = a.rotation ? ` rot="${Math.round(a.rotation * 60000)}"` : '';
  const off = child ? `<a:off x="${Math.round(child.x * EMU_PER_PX)}" y="${Math.round(child.y * EMU_PER_PX)}"/>` : '<a:off x="0" y="0"/>';
  const nv = child ? `<wps:cNvPr id="${ctx.docPrId++}" name="${isText ? 'Cuadro de texto' : 'Forma'}" descr="${esc(a.alt ?? '')}"/>` : '';
  return (
    `<wps:wsp>${nv}<wps:cNvSpPr${isText ? ' txBox="1"' : ''}/><wps:spPr><a:xfrm${rot}>${off}<a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    `${Array.isArray(a.cust) && a.cust.length ? custGeomXml(a.cust) : `<a:prstGeom prst="${prst}">${avLstXml(a.adj)}</a:prstGeom>`}${fill}${line}</wps:spPr>${ws ? shapeStyleXml(ws) : ''}${content ? `<wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx>` : ''}<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t" anchorCtr="0">${wa?.warp ? prstTxWarpXml(wa.warp.prst, wa.warp.adj) : ''}<a:noAutofit/></wps:bodyPr></wps:wsp>`
  );
}

/**
 * A group of shapes: `<wpg:wgp>` at the top, `<wpg:grpSp>` when it is inside another group. The children use the group's own
 * coordinates, which match its size (`chOff`/`chExt` equal `off`/`ext`), so nothing needs scaling.
 */
function wgpXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink, nested?: { x: number; y: number }): string {
  const a = node.attrs;
  const w = Math.round(a.width * EMU_PER_PX);
  const h = Math.round(a.height * EMU_PER_PX);
  const rot = a.rotation ? ` rot="${Math.round(a.rotation * 60000)}"` : '';
  const off = nested ? `<a:off x="${Math.round(nested.x * EMU_PER_PX)}" y="${Math.round(nested.y * EMU_PER_PX)}"/>` : '<a:off x="0" y="0"/>';
  const nv = nested ? `<wpg:cNvPr id="${ctx.docPrId++}" name="Grupo" descr="${esc(a.alt ?? '')}"/>` : '';
  let kids = '';
  node.forEach((c) => {
    const at = { x: c.attrs.x ?? 0, y: c.attrs.y ?? 0 };
    if (c.type.name === 'image') {
      const media = embedPicture(c, ctx, part, rels);
      if (media) kids += picElement(c, ctx.docPrId++, media.name, media.rid, at, media.svgRid);
    } else kids += c.type.name === 'shape_group' ? wgpXml(c, ctx, part, rels, at) : wspXml(c, ctx, part, rels, at);
  });
  const tag = nested ? 'wpg:grpSp' : 'wpg:wgp';
  return `<${tag}>${nv}<wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm${rot}>${off}<a:ext cx="${w}" cy="${h}"/><a:chOff x="0" y="0"/><a:chExt cx="${w}" cy="${h}"/></a:xfrm></wpg:grpSpPr>${kids}</${tag}>`;
}

/** The run that holds a shape or a group: inline, or anchored with its wrapping. `requires` is the Office namespace the drawing needs. */
function floatingXml(node: PMNode, ctx: Ctx, graphicUri: string, inner: string, requires: string, label: string): string {
  const a = node.attrs;
  const w = Math.round(a.width * EMU_PER_PX);
  const h = Math.round(a.height * EMU_PER_PX);
  const id = ctx.docPrId++;
  const sp = `<a:graphic><a:graphicData uri="${graphicUri}">${inner}</a:graphicData></a:graphic>`;
  const docPr = `<wp:docPr id="${id}" name="${label} ${id}" descr="${esc(a.alt ?? '')}"/>`;
  let drawing: string;
  const kept = keptAnchor(a);
  if (kept) {
    drawing = anchorXml(kept, `<wp:extent cx="${w}" cy="${h}"/>`, `${docPr}<wp:cNvGraphicFramePr/>${sp}`);
  } else if (a.wrap === 'inline') {
    drawing = `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/>${docPr}<wp:cNvGraphicFramePr/>${sp}</wp:inline>`;
  } else {
    const behind = a.wrap === 'behind';
    const x = Math.round((a.x ?? 0) * EMU_PER_PX);
    const y = Math.round((a.y ?? 0) * EMU_PER_PX);
    let posH = `<wp:positionH relativeFrom="column"><wp:posOffset>${x}</wp:posOffset></wp:positionH>`;
    let posV = `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${y}</wp:posOffset></wp:positionV>`;
    let wrap = '<wp:wrapNone/>';
    if (a.wrap === 'left' || a.wrap === 'right') {
      posH = `<wp:positionH relativeFrom="column"><wp:align>${a.wrap}</wp:align></wp:positionH>`;
      posV = '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>';
      wrap = '<wp:wrapSquare wrapText="bothSides"/>';
    } else if (a.wrap === 'topBottom') {
      posH = '<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>';
      posV = '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>';
      wrap = '<wp:wrapTopAndBottom/>';
    }
    drawing =
      `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${posH}${posV}` +
      `<wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrap}${docPr}<wp:cNvGraphicFramePr/>${sp}</wp:anchor>`;
  }
  if (!requires) return `<w:r><w:drawing>${drawing}</w:drawing></w:r>`;
  return `<w:r><mc:AlternateContent><mc:Choice Requires="${requires}"><w:drawing>${drawing}</w:drawing></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r>`;
}

function shapeXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  const isText = resolveKind(node.attrs.kind) === 'textbox';
  return floatingXml(node, ctx, 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape', wspXml(node, ctx, part, rels), 'wps', isText ? 'Cuadro de texto' : 'Forma');
}

/** Un SmartArt: sus cinco partes van a `word/diagrams/` y el dibujo del documento las enlaza con `dgm:relIds`. */
function smartArtXml(node: PMNode, ctx: Ctx, part: PartCtx): string {
  const p = node.attrs.parts as SmartArtParts | null;
  if (!p) return '';
  const n = ++ctx.diagramSeq;
  const rid = (slot: keyof typeof PART_TYPES, xml: string): string => {
    const t = PART_TYPES[slot];
    const id = `rId${part.nextRel++}`;
    part.rels.push(`<Relationship Id="${id}" Type="${t.rel}" Target="${t.dir}${n}.xml"/>`);
    ctx.diagrams.push({ path: `word/${t.dir}${n}.xml`, xml, content: t.content });
    return id;
  };
  let dataXml = p.data;
  let drawingId: string | null = null;
  if (p.drawing) drawingId = rid('drawing', p.drawing);
  try {
    const dm = parseDataModel(p.data);
    setDrawingRelId(dm, drawingId);
    dataXml = writeDataModel(dm);
  } catch {
    ctx.warn('Un SmartArt tiene datos que no se pudieron revisar; se guardan tal cual.');
  }
  const dm = rid('data', dataXml);
  const lo = rid('layout', p.layout);
  const qs = rid('style', p.style);
  const cs = rid('colors', p.colors);
  const inner = `<dgm:relIds xmlns:dgm="${DIAGRAM_URI}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:dm="${dm}" r:lo="${lo}" r:qs="${qs}" r:cs="${cs}"/>`;
  return floatingXml(node, ctx, DIAGRAM_URI, inner, '', 'Diagrama');
}

/** Un gráfico: la parte, sus relaciones y el libro incrustado van a `word/charts/` y `word/embeddings/`; el dibujo las enlaza con `c:chart`. */
function chartXmlOf(node: PMNode, ctx: Ctx, part: PartCtx): string {
  const spec = node.attrs.chart as ChartSpec | null;
  const grid = node.attrs.grid as ChartGrid | null;
  const book = grid ? ctx.chartBooks.get(grid) : undefined;
  if (!spec || !grid) return '';
  const raw = ctx.chartRaws.get(grid);
  if (!raw && !book) return '';
  const n = ++ctx.chartSeq;
  const files = raw ? renameBundle(raw, n) : chartParts(spec, grid, book!, 'word', n);
  for (const [path, data] of Object.entries(files)) ctx.chartFiles.push({ path, data });
  const mainName = mainChartPath(files) ?? '';
  const ex = /chartEx\d*\.xml$/.test(mainName);
  const id = `rId${part.nextRel++}`;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  part.rels.push(`<Relationship Id="${id}" Type="${ex ? REL_CHARTEX : `${R}/chart`}" Target="${mainName.replace(/^word\//, '')}"/>`);
  if (!ex) return floatingXml(node, ctx, 'http://schemas.openxmlformats.org/drawingml/2006/chart', `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${R}" r:id="${id}"/>`, '', 'Gráfico');
  const xml = floatingXml(node, ctx, NS_CX, `<cx:chart xmlns:cx="${NS_CX}" xmlns:r="${R}" r:id="${id}"/>`, 'cx1', 'Gráfico');
  return xml.replace('Requires="cx1"', 'xmlns:cx1="http://schemas.microsoft.com/office/drawing/2015/9/8/chartex" Requires="cx1"');
}

function groupXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  return floatingXml(node, ctx, 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup', wgpXml(node, ctx, part, rels), 'wpg', 'Grupo');
}

// ---------- inline content ----------

interface Rev {
  ins?: Mark;
  del?: Mark;
}
const revOf = (marks: readonly Mark[]): Rev => ({ ins: marks.find((m) => m.type.name === 'ins'), del: marks.find((m) => m.type.name === 'del') });

/** `w:rPrChange` for a run whose formatting was changed with tracking: the formatting it had before, kept in the `fmt` mark. It goes last in `w:rPr`. */
function fmtChange(marks: readonly Mark[], ctx: Ctx): string {
  const f = marks.find((m) => m.type.name === 'fmt');
  if (!f) return '';
  let before: Mark[] = [];
  try {
    before = (JSON.parse(f.attrs.before) as { type: string; attrs: Record<string, unknown> }[]).flatMap((m) => {
      const t = writerSchema.marks[m.type];
      return t ? [t.create(m.attrs)] : [];
    });
  } catch {
    /* damaged: the formatting before is unknown, so it is written as none */
  }
  return `<w:rPrChange ${ctx.rev(f.attrs.author, f.attrs.date)}>${rPr(before) || '<w:rPr/>'}</w:rPrChange>`;
}

function wrapRev(xml: string, rev: Rev, ctx: Ctx): string {
  let out = xml;
  if (rev.del) out = `<w:del ${ctx.rev(rev.del.attrs.author, rev.del.attrs.date)}>${out}</w:del>`;
  if (rev.ins) out = `<w:ins ${ctx.rev(rev.ins.attrs.author, rev.ins.attrs.date)}>${out}</w:ins>`;
  return out;
}

const commentIdsOf = (marks: readonly Mark[], ctx: Ctx): string[] => marks.filter((m) => m.type.name === 'comment' && ctx.commentNum.has(m.attrs.id)).map((m) => m.attrs.id as string);

/** Every id that must open or close together with a root comment (the comment and its replies). */
const groupOf = (id: string, ctx: Ctx): string[] => [id, ...(ctx.replies.get(id) ?? [])];

function inlineXml(parent: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  let out = '';
  let openLink: { href: string; xml: string } | null = null;
  const flush = () => {
    if (!openLink) return;
    const h = openLink.href;
    out += h.startsWith('#') ? `<w:hyperlink w:anchor="${esc(h.slice(1))}" w:history="1">${openLink.xml}</w:hyperlink>` : `<w:hyperlink r:id="${rels.link(h, part)}" w:history="1">${openLink.xml}</w:hyperlink>`;
    openLink = null;
  };
  const emit = (xml: string, link: Mark | undefined) => {
    if (link) {
      if (openLink && openLink.href !== link.attrs.href) flush();
      if (!openLink) openLink = { href: link.attrs.href, xml: '' };
      openLink.xml += xml;
    } else {
      flush();
      out += xml;
    }
  };
  parent.forEach((child) => {
    const k = ctx.inlineCounter++;
    const link = child.marks.find((m) => m.type.name === 'link');
    const rev = revOf(child.marks);
    const deleted = !!rev.del;
    const props = rPr(child.marks.filter((m) => m.type.name !== 'link' || false), '', ctx.fxTail + fmtChange(child.marks, ctx));
    const ids = commentIdsOf(child.marks, ctx);
    let before = '';
    let after = '';
    for (const id of ids) {
      const span = ctx.commentSpan.get(id);
      if (!span) continue;
      if (span.first === k) for (const g of groupOf(id, ctx)) before += `<w:commentRangeStart w:id="${ctx.commentNum.get(g)}"/>`;
      if (span.last === k) {
        for (const g of groupOf(id, ctx)) after += `<w:commentRangeEnd w:id="${ctx.commentNum.get(g)}"/>`;
        for (const g of groupOf(id, ctx)) after += `<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${ctx.commentNum.get(g)}"/></w:r>`;
      }
    }
    let xml = '';
    const tn = child.type.name;
    if (child.isText) xml = wrapRev(textRuns(child.text!, rPr(child.marks, '', ctx.fxTail + fmtChange(child.marks, ctx)), deleted), rev, ctx);
    else if (tn === 'hard_break') xml = wrapRev(`<w:r>${props}<w:br/></w:r>`, rev, ctx);
    else if (tn === 'image') xml = wrapRev(imageXml(child, ctx, part, rels, props), rev, ctx);
    else if (tn === 'field') xml = wrapRev(fieldXml(child, child.marks, deleted), rev, ctx);
    else if (tn === 'bookmark') {
      const id = ctx.bookmarkId++;
      xml = `<w:bookmarkStart w:id="${id}" w:name="${esc(child.attrs.name)}"/><w:bookmarkEnd w:id="${id}"/>`;
    } else if (tn === 'footnote') {
      const num = ++ctx.noteSeq;
      const list = child.attrs.kind === 'endnote' ? ctx.endnotes : ctx.footnotes;
      const id = list.length + 1;
      list.push({ id, node: child, seq: num });
      const style = child.attrs.kind === 'endnote' ? 'EndnoteReference' : 'FootnoteReference';
      xml = wrapRev(`<w:r><w:rPr><w:rStyle w:val="${style}"/></w:rPr><w:${child.attrs.kind === 'endnote' ? 'endnoteReference' : 'footnoteReference'} w:id="${id}"/></w:r>`, rev, ctx);
    } else if (tn === 'math') {
      // si el código no cambió desde que se leyó, se guarda el OMML original (fuentes, tamaños y propiedades incluidos)
      const keep = child.attrs.omml && child.attrs.ommlTex === child.attrs.tex;
      const o = keep ? String(child.attrs.omml) : `<m:oMath>${toOMML(parseMath(child.attrs.tex))}</m:oMath>`;
      xml = child.attrs.display ? `<m:oMathPara>${o}</m:oMathPara>` : o;
    } else if (tn === 'shape') xml = shapeXml(child, ctx, part, rels);
    else if (tn === 'shape_group') xml = groupXml(child, ctx, part, rels);
    else if (tn === 'smartart') xml = smartArtXml(child, ctx, part);
    else if (tn === 'chart') xml = chartXmlOf(child, ctx, part);
    else if (tn === 'content_control') xml = contentControlXml(child, ctx, part, rels);
    else ctx.warn(`Elemento no exportable: ${tn}`);
    emit(before + xml + after, link);
  });
  flush();
  return out;
}

function contentControlXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  const a = node.attrs;
  let pr = '';
  if (a.title) pr += `<w:alias w:val="${esc(a.title)}"/>`;
  if (a.tag) pr += `<w:tag w:val="${esc(a.tag)}"/>`;
  pr += `<w:id w:val="${a.id && /^-?\d+$/.test(a.id) ? a.id : ctx.sdtId++}"/>`;
  if (a.lock) pr += `<w:lock w:val="${a.lock}"/>`;
  if (a.showing) pr += '<w:showingPlcHdr/>';
  switch (a.type) {
    case 'text': pr += '<w:text/>'; break;
    case 'richText': pr += '<w:richText/>'; break;
    case 'dropdown':
    case 'combo': {
      const tag = a.type === 'combo' ? 'comboBox' : 'dropDownList';
      const items = (a.items as { label: string; value: string }[] | null) ?? [];
      pr += `<w:${tag}>${items.map((i) => `<w:listItem w:displayText="${esc(i.label)}" w:value="${esc(i.value)}"/>`).join('')}</w:${tag}>`;
      break;
    }
    case 'date': pr += `<w:date><w:dateFormat w:val="${esc(a.dateFormat)}"/><w:lid w:val="es-ES"/><w:storeMappedDataAs w:val="dateTime"/><w:calendar w:val="gregorian"/></w:date>`; break;
    case 'checkbox': pr += `<w14:checkbox><w14:checked w14:val="${a.checked ? 1 : 0}"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/><w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox>`; break;
    default:
  }
  return `<w:sdt><w:sdtPr>${pr}</w:sdtPr><w:sdtContent>${inlineXml(node, ctx, part, rels)}</w:sdtContent></w:sdt>`;
}

// ---------- paragraphs / lists / tables ----------

interface ListRef {
  numId: number;
  level: number;
}

/** The paragraph of a dropped capital (its letters, framed) followed by the rest of the paragraph; null when it has no letters to drop. */
function dropCapXml(p: PMNode, cap: DropCap, ctx: Ctx, part: PartCtx, rels: RelSink): string | null {
  let start = -1;
  p.forEach((child, offset) => {
    if (start < 0 && child.isText) start = offset;
  });
  const end = start + cap.chars;
  if (start < 0 || end > p.content.size) return null;
  const marks = [writerSchema.marks.fontSize!.create({ value: cap.size }), ...(cap.position ? [writerSchema.marks.position!.create({ value: cap.position })] : []), ...(cap.font ? [writerSchema.marks.fontFamily!.create({ value: cap.font })] : [])];
  const letters: PMNode[] = [];
  p.cut(0, end).forEach((child) => letters.push(child.isText ? child.mark(marks.reduce((set, m) => m.addToSet(set), child.marks)) : child));
  const frame = p.type.create({ ...p.attrs, dropCap: null, indentFirst: 0, spaceBefore: null, spaceAfter: 0, lineHeight: cap.line, lineRule: 'exact', keepNext: false }, letters);
  const framePr = `<w:framePr w:dropCap="${cap.type}" w:lines="${cap.lines}"${cap.space ? ` w:hSpace="${ptToTwips(cap.space)}"` : ''} w:wrap="around" w:vAnchor="text" w:hAnchor="${cap.type === 'margin' ? 'page' : 'text'}"/>`;
  return paragraphXml(frame, ctx, part, rels, undefined, framePr) + paragraphXml(p.type.create({ ...p.attrs, dropCap: null, indentFirst: 0 }, p.content.cut(end)), ctx, part, rels);
}

/** The properties of a paragraph, without the marks of its end nor the tracked change. */
function paraPr(a: Record<string, any>, ctx: Ctx, list: ListRef | undefined, framePr: string): string {
  let ppr = '';
  if (a.style && a.style !== 'Normal') ppr += `<w:pStyle w:val="${esc(a.style)}"/>`;
  if (a.keepNext) ppr += '<w:keepNext/>';
  if (a.keepLines) ppr += '<w:keepLines/>';
  if (a.pageBreakBefore) ppr += '<w:pageBreakBefore/>';
  if (framePr) ppr += '<w:keepNext/>' + framePr;
  if (a.noLineNumbers) ppr += '<w:suppressLineNumbers/>';
  if (list) ppr += `<w:numPr><w:ilvl w:val="${list.level}"/><w:numId w:val="${list.numId}"/></w:numPr>`;
  // a heading outside the numbering of its style says so
  else if (ctx.linkedStyles.has(a.style)) ppr += '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>';
  ppr += boxXml(a.border, a.shade, a.shadeRef, a.pattern);
  if (Array.isArray(a.tabs) && a.tabs.length) {
    ppr += '<w:tabs>' + (a.tabs as { pos: number; kind: string; leader?: string }[]).map((t) => `<w:tab w:val="${t.kind}"${t.leader && t.leader !== 'none' ? ` w:leader="${t.leader}"` : ''} w:pos="${ptToTwips(t.pos)}"/>`).join('') + '</w:tabs>';
  }
  const sp: string[] = [];
  if (a.spaceBefore !== null) sp.push(`w:before="${ptToTwips(a.spaceBefore)}"`);
  if (a.spaceAfter !== null) sp.push(`w:after="${ptToTwips(a.spaceAfter)}"`);
  if (a.lineHeight) sp.push(a.lineRule === 'exact' || a.lineRule === 'atLeast' ? `w:line="${ptToTwips(a.lineHeight)}" w:lineRule="${a.lineRule}"` : `w:line="${Math.round(a.lineHeight * 240)}" w:lineRule="auto"`);
  if (sp.length) ppr += `<w:spacing ${sp.join(' ')}/>`;
  {
    // in a list only the indents of its own are written, over the ones of the level
    const ind: string[] = [];
    if (a.indentLeft) ind.push(`w:left="${ptToTwips(a.indentLeft)}"`);
    if (a.indentRight) ind.push(`w:right="${ptToTwips(a.indentRight)}"`);
    if (a.indentFirst > 0) ind.push(`w:firstLine="${ptToTwips(a.indentFirst)}"`);
    else if (a.indentFirst < 0) ind.push(`w:hanging="${ptToTwips(-a.indentFirst)}"`);
    if (ind.length) ppr += `<w:ind ${ind.join(' ')}/>`;
  }
  if (a.contextual) ppr += '<w:contextualSpacing/>';
  if (a.align) ppr += `<w:jc w:val="${a.align === 'justify' ? 'both' : a.align}"/>`;
  if (framePr) ppr += '<w:textAlignment w:val="baseline"/>';
  if (typeof a.outlineLevel === 'number') ppr += `<w:outlineLvl w:val="${a.outlineLevel}"/>`;
  return ppr;
}

export function paragraphXml(p: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink, list?: ListRef, framePr = ''): string {
  const a = p.attrs;
  if (a.dropCap && !list) {
    const split = dropCapXml(p, a.dropCap as DropCap, ctx, part, rels);
    if (split) return split;
  }
  let ppr = paraPr(a, ctx, list, framePr);
  if (a.ins || a.del) {
    ppr += '<w:rPr>';
    if (a.ins) ppr += `<w:ins ${ctx.rev(a.ins.author, a.ins.date)}/>`;
    if (a.del) ppr += `<w:del ${ctx.rev(a.del.author, a.del.date)}/>`;
    ppr += '</w:rPr>';
  }
  const change = a.prChange as PrChange | null;
  // the old properties go last
  if (change) ppr += `<w:pPrChange ${ctx.rev(change.author, change.date)}><w:pPr>${paraPr({ ...nodeTypes.paragraph!.create().attrs, ...change.before }, ctx, undefined, '')}</w:pPr></w:pPrChange>`;
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${a.columnBreakBefore ? '<w:r><w:br w:type="column"/></w:r>' : ''}${inlineXml(p, ctx, part, rels)}</w:p>`;
}

function listXml(list: PMNode, depth: number, ctx: Ctx, part: PartCtx, rels: RelSink, around: ListDef | null = null): string {
  const bullet = list.type.name === 'bullet_list';
  const level = Math.min((list.attrs.level as number | null) ?? depth, 8);
  const def = inheritedDef(list, around, level);
  // a plain list starts at its own number every time
  const numId = def
    ? ctx.numForDef(def, list.attrs.restart as number | null, level)
    : ctx.numFor(bullet ? 'bullet' : (list.attrs.format as ListFormat), bullet ? null : [level, (list.attrs.start as number | undefined) ?? 1]);
  let out = '';
  list.forEach((item) => {
    item.forEach((child, _o, idx) => {
      if (idx === 0 && child.type.name === 'paragraph') out += paragraphXml(child, ctx, part, rels, { numId, level });
      else if (isList(child)) out += listXml(child, depth + 1, ctx, part, rels, def);
      else out += blockXml(child, depth + 1, ctx, part, rels);
    });
  });
  return out;
}

function tblPr(a: Record<string, any>, ctx: Ctx): string {
  const bw = Math.max(2, Math.round((a.borderWidth ?? 0.5) * 8)); // en octavos de punto
  const bc = a.borderColor ? hex(a.borderColor) : 'auto';
  const borders = a.borders
    ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="${bw}" w:space="0" w:color="${bc}"/>`).join('') + '</w:tblBorders>'
    : '';
  const jc = a.align === 'center' || a.align === 'right' ? `<w:jc w:val="${a.align}"/>` : '';
  const pad = a.padding as { x?: number; y?: number } | null;
  const mar = pad ? `<w:tblCellMar><w:top w:w="${ptToTwips(pad.y ?? 0)}" w:type="dxa"/><w:left w:w="${ptToTwips(pad.x ?? 5.4)}" w:type="dxa"/><w:bottom w:w="${ptToTwips(pad.y ?? 0)}" w:type="dxa"/><w:right w:w="${ptToTwips(pad.x ?? 5.4)}" w:type="dxa"/></w:tblCellMar>` : '';
  const nova = a.tstyle ? styleById(String(a.tstyle), paletteOf(writing)) : undefined;
  if (nova) ctx.tableStyles.set(nova.id, nova);
  const look = nova ? tblLookXml({ ...DEFAULT_OPTIONS, ...(a.topts ?? {}) }) : '<w:tblLook w:val="04A0"/>';
  return `${nova ? `<w:tblStyle w:val="${novaStyleId(nova)}"/>` : a.borders && !a.plain ? '<w:tblStyle w:val="TableGrid"/>' : ''}<w:tblW w:w="0" w:type="auto"/>${jc}${nova ? '' : borders}<w:tblLayout w:type="fixed"/>${mar}${look}${a.caption ? `<w:tblCaption w:val="${esc(String(a.caption))}"/>` : ''}${a.descr ? `<w:tblDescription w:val="${esc(String(a.descr))}"/>` : ''}`;
}

/** The part of the properties of a cell that a tracked change can bring back. */
function cellLook(a: Record<string, any>): string {
  let pr = '';
  const cb = a.borders as Record<string, Border | null> | null;
  if (cb) pr += `<w:tcBorders>${(['t', 'l', 'b', 'r'] as const).map((k, i) => (k in cb ? borderXml(['top', 'left', 'bottom', 'right'][i]!, cb[k]) : '')).join('')}</w:tcBorders>`;
  if (a.background === 'transparent') pr += '<w:shd w:val="clear" w:color="auto" w:fill="auto"/>';
  else if (a.background) pr += `<w:shd w:val="clear" w:color="auto" w:fill="${hex(a.background)}"/>`;
  if (a.vAlign) pr += `<w:vAlign w:val="${a.vAlign === 'middle' ? 'center' : a.vAlign}"/>`;
  return pr;
}

function tableXml(t: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  // column widths (twips) from the first row's colwidth attributes
  const first = t.firstChild;
  const cols: number[] = [];
  if (first) {
    first.forEach((cell) => {
      const cw: number[] | null = cell.attrs.colwidth;
      for (let i = 0; i < cell.attrs.colspan; i++) cols.push(cw && cw[i] ? Math.round(cw[i]! * 15) : 0);
    });
  }
  const known = cols.filter(Boolean);
  const fallback = known.length ? Math.round(known.reduce((s, n) => s + n, 0) / known.length) : 2000;
  const grid = cols.map((w) => w || fallback);
  const change = t.attrs.prChange as PrChange | null;
  const tblChange = change ? `<w:tblPrChange ${ctx.rev(change.author, change.date)}><w:tblPr>${tblPr({ ...nodeTypes.table!.create().attrs, ...change.before }, ctx)}</w:tblPr></w:tblPrChange>` : '';
  let out = `<w:tbl><w:tblPr>${tblPr(t.attrs, ctx)}${tblChange}</w:tblPr>`;
  out += `<w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const occ: { left: number; span: number }[] = [];
  let rowIndex = 0;
  // the open repeating section and item: their rows are wrapped in structured tags
  let section: string | null = null;
  let item: number | null = null;
  const closeItem = () => {
    if (item !== null) out += '</w:sdtContent></w:sdt>';
    item = null;
  };
  const closeSection = () => {
    closeItem();
    if (section !== null) out += '</w:sdtContent></w:sdt>';
    section = null;
  };
  const repeats: (RowRepeat | null)[] = [];
  t.forEach((row) => repeats.push(row.attrs.repeat as RowRepeat | null));
  for (let i = 1; i < repeats.length; i++) {
    if (repeats[i]) continue;
    const before = repeats[i - 1];
    if (before && repeats.slice(i + 1).find(Boolean)?.id === before.id) repeats[i] = before;
  }
  t.forEach((row) => {
    const repeat = repeats[rowIndex] ?? null;
    if (!repeat || repeat.id !== section) closeSection();
    if (repeat) {
      if (section === null) {
        out += `<w:sdt><w:sdtPr>${repeat.title ? `<w:alias w:val="${esc(repeat.title)}"/>` : ''}${repeat.tag ? `<w:tag w:val="${esc(repeat.tag)}"/>` : ''}<w:id w:val="${ctx.sdtId++}"/><w15:repeatingSection/></w:sdtPr><w:sdtContent>`;
        section = repeat.id;
      }
      if (item !== repeat.item) {
        closeItem();
        out += `<w:sdt><w:sdtPr><w:id w:val="${ctx.sdtId++}"/><w15:repeatingSectionItem/></w:sdtPr><w:sdtContent>`;
        item = repeat.item;
      }
    }
    const change = row.attrs.change as RowChange | null;
    const trPr = (rowIndex++ === 0 && t.attrs.headerRow ? '<w:tblHeader/>' : '') + (change ? `<w:${change.kind} ${ctx.rev(change.author, change.date)}/>` : '');
    out += trPr ? `<w:tr><w:trPr>${trPr}</w:trPr>` : '<w:tr>';
    let col = 0;
    const flushOcc = () => {
      while (occ[col] && occ[col]!.left > 0) {
        const o = occ[col]!;
        out += `<w:tc><w:tcPr><w:tcW w:w="${sum(grid, col, o.span)}" w:type="dxa"/>${o.span > 1 ? `<w:gridSpan w:val="${o.span}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`;
        for (let k = 0; k < o.span; k++) occ[col + k] = { left: o.left - 1, span: o.span };
        col += o.span;
      }
    };
    row.forEach((cell) => {
      flushOcc();
      const span: number = cell.attrs.colspan;
      const rspan: number = cell.attrs.rowspan;
      let pr = `<w:tcW w:w="${sum(grid, col, span)}" w:type="dxa"/>`;
      if (span > 1) pr += `<w:gridSpan w:val="${span}"/>`;
      if (rspan > 1) pr += '<w:vMerge w:val="restart"/>';
      pr += cellLook(cell.attrs);
      const was = cell.attrs.prChange as PrChange | null;
      if (was) {
        const width = (was.before.colwidth as number[] | undefined)?.[0];
        const old = `<w:tcW w:w="${span === 1 && width ? Math.round(width * 15) : sum(grid, col, span)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${cellLook(was.before)}`;
        pr += `<w:tcPrChange ${ctx.rev(was.author, was.date)}><w:tcPr>${old}</w:tcPr></w:tcPrChange>`;
      }
      let content = '';
      cell.forEach((b) => (content += blockXml(b, 0, ctx, part, rels)));
      if (!content.endsWith('</w:p>')) content += '<w:p/>';
      out += `<w:tc><w:tcPr>${pr}</w:tcPr>${content}</w:tc>`;
      if (rspan > 1) for (let k = 0; k < span; k++) occ[col + k] = { left: rspan - 1, span };
      col += span;
    });
    flushOcc();
    out += '</w:tr>';
  });
  closeSection();
  return out + '</w:tbl>';
}

const sum = (g: number[], from: number, n: number): number => g.slice(from, from + n).reduce((s, v) => s + v, 0) || 2000;

/** A generated block (table of contents, figures, bibliography, index): its paragraphs inside the field that makes them. */
function generatedXml(node: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  const kind: string = node.attrs.kind;
  const opts = (node.attrs.opts ?? {}) as { instr?: string };
  const instr = opts.instr ?? (kind === 'bibliography' ? ' BIBLIOGRAPHY \\l 1033 ' : kind === 'index' ? ' INDEX \\c "2" ' : kind === 'tof' ? ' TOC \\h \\z \\c "Figura" ' : ' TOC \\o "1-3" \\h \\z \\u ');
  const paras: string[] = [];
  node.forEach((c) => paras.push(blockXml(c, 0, ctx, part, rels)));
  const begin = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${esc(instr)}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`;
  const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
  // the field starts in the first paragraph that is not the title and ends in the last one
  let firstIdx = node.childCount ? 0 : -1;
  node.forEach((c, _o, i) => {
    if (firstIdx === 0 && i === 0 && c.attrs.style === 'TOCHeading' && node.childCount > 1) firstIdx = 1;
  });
  if (firstIdx < 0) return `<w:p>${begin}${end}</w:p>`;
  paras[firstIdx] = paras[firstIdx]!.replace(/^<w:p>(<w:pPr>(?:<w:pPrChange .*?<\/w:pPrChange>|(?!<w:pPrChange ).)*?<\/w:pPr>)?/s, (m) => m + begin);
  const last = paras.length - 1;
  paras[last] = paras[last]!.replace(/<\/w:p>$/, `${end}</w:p>`);
  const body = paras.join('');
  const gallery = kind === 'toc' ? 'Table of Contents' : kind === 'bibliography' ? 'Bibliographies' : null;
  if (!gallery) return body;
  return `<w:sdt><w:sdtPr><w:id w:val="${ctx.sdtId++}"/><w:docPartObj><w:docPartGallery w:val="${gallery}"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent>${body}</w:sdtContent></w:sdt>`;
}

function blockXml(n: PMNode, depth: number, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  switch (n.type.name) {
    case 'paragraph': return paragraphXml(n, ctx, part, rels);
    case 'bullet_list':
    case 'ordered_list': return listXml(n, depth, ctx, part, rels);
    case 'table': return tableXml(n, ctx, part, rels) + TABLE_END;
    case 'page_break': return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    case 'generated': return generatedXml(n, ctx, part, rels);
    case 'content_control_block': {
      let inner = '';
      n.forEach((c) => (inner += blockXml(c, depth, ctx, part, rels)));
      const a = n.attrs;
      const type = a.kind === 'repeating' ? '<w15:repeatingSection/>' : a.kind === 'item' ? '<w15:repeatingSectionItem/>' : '<w:richText/>';
      return `<w:sdt><w:sdtPr>${a.title ? `<w:alias w:val="${esc(a.title)}"/>` : ''}${a.tag ? `<w:tag w:val="${esc(a.tag)}"/>` : ''}<w:id w:val="${ctx.sdtId++}"/>${a.lock ? `<w:lock w:val="${a.lock}"/>` : ''}${type}</w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
    }
    case 'section': {
      let inner = '';
      n.forEach((c) => (inner += blockXml(c, depth, ctx, part, rels)));
      return inner;
    }
    default:
      ctx.warn(`Elemento no exportable: ${n.type.name}`);
      return '';
  }
}

/**
 * Word needs a paragraph after a table that ends a cell or the body, or that another table follows. Where a paragraph
 * comes next anyway, adding one would put an empty line in the document.
 */
const TABLE_END = '<!--after-table-->';
const closeTables = (xml: string): string => xml.replace(/<!--after-table-->(?=<w:p[ >/])/g, '').replaceAll(TABLE_END, '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>');

function blocksXml(doc: PMNode, ctx: Ctx, part: PartCtx, rels: RelSink): string {
  let out = '';
  doc.forEach((b) => (out += blockXml(b, 0, ctx, part, rels)));
  return out || '<w:p/>';
}

// ---------- parts ----------

/** The levels of a list that says nothing but its kind. */
function plainLevels(kind: string): ListLevel[] {
  return Array.from({ length: 9 }, (_, i) => {
    const at = { start: 1, left: 36 * (i + 1), hanging: 18 };
    if (kind !== 'bullet') return { ...at, fmt: NUM_FMT[kind as ListFormat], text: `%${i + 1}.` };
    // the characters of Symbol and Wingdings that Word uses for its bullets
    return { ...at, fmt: 'bullet', text: ['\uF0B7', 'o', '\uF0A7'][i % 3]!, font: ['Symbol', 'Courier New', 'Wingdings'][i % 3]! };
  });
}

/** The numbering part, and the relationships of its picture bullets. */
const styleIdOf = (name: string): string => name.replace(/\s+/g, '');

/**
 * The list styles of the document, and those of the lists that name one. Each has one definition that carries it: the
 * list that still looks like the style, or one of its own.
 */
function registerListStyles(doc: WriterDoc, ctx: Ctx): void {
  const styles = new Map((doc.listStyles ?? []).map((s) => [s.name, s.levels]));
  for (const def of ctx.listDefs.values()) if (def.styleLink && !styles.has(def.styleLink)) styles.set(def.styleLink, def.levels);
  for (const [name, levels] of styles) {
    const same = JSON.stringify(levels);
    let def = [...ctx.listDefs.values()].find((d) => d.styleLink === name && JSON.stringify(d.levels) === same);
    def ??= { id: `style ${name}`, levels, styleLink: name, type: 'multilevel' };
    ctx.listStyles.push({ name, def: def.id, numId: ctx.numForDef(def, null, 0) });
  }
}

function numberingXml(ctx: Ctx): { xml: string; rels: string[] } {
  let pictures = '';
  const pictureIds = new Map<string, number>();
  const rels: string[] = [];
  const pictureOf = (src: string): number | undefined => {
    let id = pictureIds.get(src);
    if (id !== undefined) return id;
    const name = addMedia(src, ctx);
    if (!name) return undefined;
    id = pictureIds.size;
    pictureIds.set(src, id);
    rels.push(`<Relationship Id="rIdBullet${id}" Type="${REL.image}" Target="media/${name}"/>`);
    pictures += `<w:numPicBullet w:numPicBulletId="${id}"><w:pict><v:shape id="bullet${id}" type="#_x0000_t75" style="width:11.25pt;height:11.25pt" o:bullet="t"><v:imagedata r:id="rIdBullet${id}" o:title=""/></v:shape></w:pict></w:numPicBullet>`;
    return id;
  };
  const level = (l: ListLevel, i: number): string => {
    const picture = l.picture ? pictureOf(l.picture) : undefined;
    const ind = `w:left="${ptToTwips(l.left)}" ${l.hanging >= 0 ? `w:hanging="${ptToTwips(l.hanging)}"` : `w:firstLine="${ptToTwips(-l.hanging)}"`}`;
    let rp = '';
    if (l.font) rp += `<w:rFonts w:ascii="${esc(l.font)}" w:hAnsi="${esc(l.font)}" w:hint="default"/>`;
    if (l.bold) rp += '<w:b/>';
    if (l.italic) rp += '<w:i/>';
    if (l.color) rp += `<w:color w:val="${hex(l.color)}"/>`;
    if (l.size) rp += `<w:sz w:val="${Math.round(l.size * 2)}"/>`;
    return (
      `<w:lvl w:ilvl="${i}"><w:start w:val="${l.start}"/><w:numFmt w:val="${esc(l.fmt)}"/>` +
      (l.restart !== undefined ? `<w:lvlRestart w:val="${l.restart}"/>` : '') +
      (l.style ? `<w:pStyle w:val="${esc(l.style)}"/>` : '') +
      (l.legal ? '<w:isLgl/>' : '') +
      (l.suffix ? `<w:suff w:val="${l.suffix}"/>` : '') +
      `<w:lvlText w:val="${esc(l.text)}"/>` +
      (picture !== undefined ? `<w:lvlPicBulletId w:val="${picture}"/>` : '') +
      `<w:lvlJc w:val="${l.align ?? 'left'}"/><w:pPr>${l.tab !== undefined ? `<w:tabs><w:tab w:val="num" w:pos="${ptToTwips(l.tab)}"/></w:tabs>` : ''}<w:ind ${ind}/></w:pPr>${rp ? `<w:rPr>${rp}</w:rPr>` : ''}</w:lvl>`
    );
  };
  let abstracts = '';
  for (const [key, id] of ctx.abstracts) {
    const def = ctx.listDefs.get(key);
    const carried = ctx.listStyles.find((s) => s.def === key);
    const styleLink = carried ? `<w:styleLink w:val="${esc(styleIdOf(carried.name))}"/>` : '';
    abstracts += `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="${def ? (def.type ?? 'multilevel') : 'hybridMultilevel'}"/>${styleLink}${(def ? def.levels : plainLevels(key)).map(level).join('')}</w:abstractNum>`;
  }
  const nums = ctx.nums
    .map((n) => `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="${n.abstractId}"/>${n.override ? `<w:lvlOverride w:ilvl="${n.override[0]}"><w:startOverride w:val="${n.override[1]}"/></w:lvlOverride>` : ''}</w:num>`)
    .join('');
  return { xml: `${XML_HEAD}<w:numbering ${W_NS}>${pictures}${abstracts}${nums}</w:numbering>`, rels };
}

/** The letter formatting of a style, in the order of the schema. */
function styleRunXml(s: ParagraphStyleDef): string {
  let rp = '';
  if (s.fontFamily) rp += s.fontTheme ? rFontsXml(s.fontFamily, s.fontTheme).replace(/ w:cs="[^"]*"/, '') : `<w:rFonts w:ascii="${esc(s.fontFamily)}" w:hAnsi="${esc(s.fontFamily)}"/>`;
  if (s.bold) rp += '<w:b/>';
  if (s.italic) rp += '<w:i/>';
  if (s.caps) rp += s.caps === 'small' ? '<w:smallCaps/>' : '<w:caps/>';
  if (s.strike) rp += '<w:strike/>';
  if (s.dstrike) rp += '<w:dstrike/>';
  for (const e of ['outline', 'shadow', 'emboss', 'imprint'] as const) if (s[e]) rp += `<w:${e}/>`;
  if (s.vanish) rp += '<w:vanish/>';
  if (s.color) rp += `<w:color w:val="${colorVal(s.color, s.colorRef)}"${themeAttrs(s.colorRef)}/>`;
  if (s.spacing) rp += `<w:spacing w:val="${Math.round(s.spacing * 20)}"/>`;
  if (s.scale) rp += `<w:w w:val="${Math.round(s.scale)}"/>`;
  if (s.kern !== undefined) rp += `<w:kern w:val="${Math.round(s.kern * 2)}"/>`;
  if (s.position) rp += `<w:position w:val="${Math.round(s.position * 2)}"/>`;
  if (s.fontSize) rp += `<w:sz w:val="${Math.round(s.fontSize * 2)}"/><w:szCs w:val="${Math.round(s.fontSize * 2)}"/>`;
  if (s.underline) rp += '<w:u w:val="single"/>';
  return rp;
}

function charStyleXml(s: ParagraphStyleDef): string {
  const rp = styleRunXml(s) + (s.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(s.shade)}"/>` : '');
  return `<w:style w:type="character" w:styleId="${esc(s.id)}"><w:name w:val="${esc(s.wordName ?? s.name)}"/><w:basedOn w:val="DefaultParagraphFont"/>${s.link ? `<w:link w:val="${esc(s.link)}"/>` : ''}<w:qFormat/>${rp ? `<w:rPr>${rp}</w:rPr>` : ''}</w:style>`;
}

function stylesXml(doc: WriterDoc, ctx: Ctx): string {
  const d = doc.defaults;
  const fontEl = rFontsXml(d.fontFamily, d.fontTheme, true);
  const kern = d.kern ? `<w:kern w:val="${Math.round(d.kern * 2)}"/>` : '';
  let out = `${XML_HEAD}<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr>${fontEl}${kern}<w:sz w:val="${Math.round(d.fontSize * 2)}"/><w:szCs w:val="${Math.round(d.fontSize * 2)}"/><w:lang w:val="${esc(d.lang ?? 'es-ES')}" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>`;
  out += `<w:pPrDefault><w:pPr><w:spacing w:after="${ptToTwips(d.spaceAfter)}" w:line="${Math.round(d.lineHeight * 240)}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`;
  const styles = doc.styles ?? defaultStyles();
  // a text may use a character style the table lacks
  const have = new Set(styles.map((s) => s.id));
  for (const s of [...styles, ...CHARACTER_STYLES.filter((c) => !have.has(c.id))]) {
    if (s.type === 'character') {
      out += charStyleXml(s);
      continue;
    }
    const name = s.wordName ?? (s.heading ? `heading ${s.heading}` : s.id === 'Caption' ? 'caption' : s.id === 'Title' ? 'Title' : s.id === 'Normal' ? 'Normal' : s.name);
    let ppr = '';
    if (s.heading) ppr += '<w:keepNext/><w:keepLines/>';
    ppr += boxXml(s.border, s.shade, s.shadeRef, s.pattern);
    if (s.tabs?.length) ppr += '<w:tabs>' + s.tabs.map((t) => `<w:tab w:val="${t.kind}"${t.leader && t.leader !== 'none' ? ` w:leader="${t.leader}"` : ''} w:pos="${ptToTwips(t.pos)}"/>`).join('') + '</w:tabs>';
    const sp: string[] = [];
    if (s.spaceBefore !== undefined) sp.push(`w:before="${ptToTwips(s.spaceBefore)}"`);
    if (s.spaceAfter !== undefined) sp.push(`w:after="${ptToTwips(s.spaceAfter)}"`);
    if (s.lineHeight) sp.push(`w:line="${Math.round(s.lineHeight * 240)}" w:lineRule="auto"`);
    if (sp.length) ppr += `<w:spacing ${sp.join(' ')}/>`;
    if (s.indentLeft) ppr += `<w:ind w:left="${ptToTwips(s.indentLeft)}"${s.id === 'Quote' ? ` w:right="${ptToTwips(s.indentLeft)}"` : ''}/>`;
    const linked = ctx.linkedStyles.get(s.id);
    const linkedNum = linked && ctx.defNum.get(linked.def);
    if (linked && linkedNum !== undefined) ppr = ppr.replace(/^(<w:keepNext\/><w:keepLines\/>)?/, `$1<w:numPr><w:ilvl w:val="${linked.level}"/><w:numId w:val="${linkedNum}"/></w:numPr>`);
    if (s.align) ppr += `<w:jc w:val="${s.align}"/>`;
    if (s.heading) ppr += `<w:outlineLvl w:val="${s.heading - 1}"/>`;
    const rp = styleRunXml(s);
    out += `<w:style w:type="paragraph" w:styleId="${s.id}"${s.id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${esc(name)}"/>${s.id !== 'Normal' ? `<w:basedOn w:val="${s.basedOn ?? 'Normal'}"/>` : ''}${s.next ? `<w:next w:val="${s.next}"/>` : ''}${s.link ? `<w:link w:val="${esc(s.link)}"/>` : ''}${s.hidden ? '' : '<w:qFormat/>'}${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${rp ? `<w:rPr>${rp}</w:rPr>` : ''}</w:style>`;
  }
  out += '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>';
  out += '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>';
  out += '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>';
  out += '<w:style w:type="character" w:styleId="EndnoteReference"><w:name w:val="endnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>';
  out += '<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr></w:style>';
  out += '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>';
  out += '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('') + '</w:tblBorders></w:tblPr></w:style>';
  for (const s of ctx.tableStyles.values()) out += tableStyleXml(s);
  for (const s of ctx.listStyles) out += `<w:style w:type="numbering" w:styleId="${esc(styleIdOf(s.name))}"><w:name w:val="${esc(s.name)}"/><w:pPr><w:numPr><w:numId w:val="${s.numId}"/></w:numPr></w:pPr></w:style>`;
  return out + '</w:styles>';
}

/** The `w:sectPr` of a section. `hf` maps header/footer part ids to the relationship ids of the main part. */
function sectPrXml(sec: SectionProps, hf: Map<string, string>): string {
  const pg = sec.page;
  let refs = '';
  for (const [tag, group] of [['header', sec.header], ['footer', sec.footer]] as const) {
    for (const t of ['default', 'first', 'even'] as const) {
      const id = group[t];
      const rid = id ? hf.get(id) : undefined;
      if (rid) refs += `<w:${tag}Reference w:type="${t}" r:id="${rid}"/>`;
    }
  }
  const type = sec.start === 'nextPage' ? '' : `<w:type w:val="${sec.start === 'continuous' ? 'continuous' : sec.start === 'evenPage' ? 'evenPage' : 'oddPage'}"/>`;
  let cols = '';
  if (sec.cols.count > 1) {
    const widths = columnWidths(pg, sec.cols);
    const equal = !sec.cols.widths;
    cols = `<w:cols w:num="${sec.cols.count}" w:space="${ptToTwips(sec.cols.space)}"${sec.cols.sep ? ' w:sep="1"' : ''}${equal ? ' w:equalWidth="1"/>' : ` w:equalWidth="0">${widths.map((w, i) => `<w:col w:w="${ptToTwips(w)}"${i < widths.length - 1 ? ` w:space="${ptToTwips(sec.cols.space)}"` : ''}/>`).join('')}</w:cols>`}`;
  }
  const pgNum = sec.pgNumStart !== null || sec.pgNumFmt !== 'decimal' ? `<w:pgNumType${sec.pgNumStart !== null ? ` w:start="${sec.pgNumStart}"` : ''}${sec.pgNumFmt !== 'decimal' ? ` w:fmt="${sec.pgNumFmt}"` : ''}/>` : '';
  let pgBorders = '';
  if (sec.borders) {
    const b = sec.borders;
    const val = { single: 'single', double: 'double', dotted: 'dotted', dashed: 'dashed', triple: 'triple', thick: 'thick' }[b.style];
    const side = (s: string) => `<w:${s} w:val="${val}" w:sz="${Math.min(96, Math.max(2, Math.round(b.width * 8)))}" w:space="${Math.min(31, Math.max(0, Math.round(b.offset)))}" w:color="${hex(b.color)}"/>`;
    pgBorders = `<w:pgBorders w:offsetFrom="${b.from === 'text' ? 'text' : 'page'}">${side('top')}${side('left')}${side('bottom')}${side('right')}</w:pgBorders>`;
  }
  const ln = sec.lineNumbers;
  const lnNum = ln ? `<w:lnNumType w:countBy="${Math.max(1, Math.round(ln.countBy))}" w:start="${Math.max(0, Math.round(ln.start) - 1)}" w:distance="${ptToTwips(ln.distance)}" w:restart="${ln.restart}"/>` : '';
  return (
    `<w:sectPr>${refs}${type}<w:pgSz w:w="${ptToTwips(pg.width)}" w:h="${ptToTwips(pg.height)}"${pg.width > pg.height ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${ptToTwips(pg.marginTop)}" w:right="${ptToTwips(pg.marginRight)}" w:bottom="${ptToTwips(pg.marginBottom)}" w:left="${ptToTwips(pg.marginLeft)}" w:header="${ptToTwips(pg.headerDistance)}" w:footer="${ptToTwips(pg.footerDistance)}" w:gutter="0"/>${pgBorders}${lnNum}${pgNum}${cols}${sec.titlePg ? '<w:titlePg/>' : ''}</w:sectPr>`
  );
}

/** Blocks of every section; each section but the last ends with a paragraph that carries its `w:sectPr`. */
function bodyXml(doc: WriterDoc, secProps: SectionProps[], ctx: Ctx, part: PartCtx, rels: RelSink, hf: Map<string, string>): { xml: string; finalSect: string } {
  let out = '';
  const sections = doc.body.content.content;
  let finalSect = '';
  sections.forEach((sec, i) => {
    const sp = sectPrXml(secProps[i]!, hf);
    let xml = '';
    sec.forEach((b) => (xml += blockXml(b, 0, ctx, part, rels)));
    if (i === sections.length - 1) {
      finalSect = sp;
      out += xml || '<w:p/>';
      return;
    }
    const lastIsPara = xml.endsWith('</w:p>');
    const at = Math.max(xml.lastIndexOf('<w:p>'), xml.lastIndexOf('<w:p '));
    // the last paragraph must be a plain paragraph of the section (not the end of a field or a table cell)
    const tail = at >= 0 ? xml.slice(at) : '';
    if (lastIsPara && at >= 0 && !tail.includes('</w:tc>') && !tail.includes('<w:tbl>') && (tail.match(/<w:p[ >]/g) ?? []).length === 1) {
      const withPr = tail.startsWith('<w:p><w:pPr>') ? tail.replace(tail.includes('<w:pPrChange ') ? '<w:pPrChange ' : '</w:pPr>', (m) => sp + m) : tail.replace('<w:p>', `<w:p><w:pPr>${sp}</w:pPr>`);
      xml = xml.slice(0, at) + withPr;
    } else xml += `<w:p><w:pPr>${sp}</w:pPr></w:p>`;
    out += xml;
  });
  return { xml: out, finalSect };
}

/** Number every comment, find the nodes each one covers and gather replies under their parent. */
function prepareComments(doc: WriterDoc, ctx: Ctx): void {
  const known = new Set(doc.comments.map((c) => c.id));
  ctx.comments = doc.comments;
  doc.comments.forEach((c, i) => ctx.commentNum.set(c.id, i));
  for (const c of doc.comments) {
    if (c.parent && known.has(c.parent)) {
      const list = ctx.replies.get(c.parent) ?? [];
      list.push(c.id);
      ctx.replies.set(c.parent, list);
    }
  }
  let k = 0;
  const visit = (node: PMNode) => {
    node.forEach((child) => {
      if (child.type.name === 'footnote') {
        k++;
        return;
      }
      if (child.isInline) {
        for (const m of child.marks) {
          if (m.type.name !== 'comment' || !known.has(m.attrs.id)) continue;
          const s = ctx.commentSpan.get(m.attrs.id);
          if (s) s.last = k;
          else ctx.commentSpan.set(m.attrs.id, { first: k, last: k });
        }
        k++;
      }
      if (!child.isLeaf) visit(child);
    });
  };
  visit(doc.body);
  // a comment that covers no text is anchored at the very start
  for (const c of doc.comments) if (!c.parent && !ctx.commentSpan.has(c.id)) ctx.warn('Un comentario sin texto asociado se omite.');
}

export async function writeDocx(doc: WriterDoc): Promise<WriteResult> {
  writing = doc.theme ?? officeTheme();
  const ctx = new Ctx();
  const rels = new RelSink();
  const zip = new JSZip();
  prepareComments(doc, ctx);
  // styles linked to a level of a list, known before the headings are written
  for (const root of [doc.body, ...Object.values(doc.parts)]) {
    root.descendants((n) => {
      const def = isList(n) ? (n.attrs.def as ListDef | null) : null;
      def?.levels.forEach((l, level) => l.style && ctx.linkedStyles.set(l.style, { def: def.id, level }));
      return true;
    });
  }
  // el libro incrustado de cada gráfico (generarlo es asíncrono; escribir el documento no)
  const charts: PMNode[] = [];
  const collect = (n: PMNode) => n.descendants((c) => (c.type.name === 'chart' ? void charts.push(c) : undefined));
  collect(doc.body);
  for (const p of Object.values(doc.parts)) collect(p);
  for (const c of charts) {
    const grid = c.attrs.grid as ChartGrid | null;
    if (!grid) continue;
    const raw = c.attrs.raw as Record<string, Uint8Array> | null;
    const merged = raw ? await rewriteRawChart(raw, c.attrs.chart as ChartSpec, grid) : null;
    if (merged) ctx.chartRaws.set(grid, merged);
    else ctx.chartBooks.set(grid, await writeGridWorkbook(grid));
  }

  // sections (copies, so that the watermark can add header parts without touching the document)
  const secProps: SectionProps[] = [];
  doc.body.forEach((sec) => secProps.push(sectionPropsOf(sec)));
  const parts: Record<string, PMNode> = { ...doc.parts };
  const wm = doc.watermark;
  if (wm) {
    for (let i = 0; i < secProps.length; i++) {
      const variants: ('default' | 'first' | 'even')[] = ['default'];
      if (secProps[i]!.titlePg) variants.push('first');
      if (doc.evenAndOdd) variants.push('even');
      for (const v of variants) {
        const resolved = resolvePart(secProps, i, 'header', v);
        if (!resolved) {
          const id = `wm-${i}-${v}`;
          parts[id] = writerSchema.nodes.doc!.create(null, [writerSchema.nodes.paragraph!.create({ style: 'Header' })]);
          secProps[i] = { ...secProps[i]!, header: { ...(secProps[i]!.header ?? noRefs()), [v]: id } };
        }
      }
    }
  }

  const used = new Set<string>();
  const kindOf = new Map<string, 'header' | 'footer'>();
  for (const p of secProps) {
    for (const id of [p.header.default, p.header.first, p.header.even]) if (id && parts[id]) (used.add(id), kindOf.set(id, 'header'));
    for (const id of [p.footer.default, p.footer.first, p.footer.even]) if (id && parts[id]) (used.add(id), kindOf.set(id, 'footer'));
  }
  const hfRel = new Map<string, string>();
  const hfFiles: { id: string; file: string; kind: 'header' | 'footer'; xml: string; part: PartCtx }[] = [];
  let hn = 0, fn = 0;
  for (const id of used) {
    const kind = kindOf.get(id) ?? 'header';
    const part = newPart();
    const tag = kind === 'header' ? 'hdr' : 'ftr';
    const file = kind === 'header' ? `header${++hn}.xml` : `footer${++fn}.xml`;
    let inner = blocksXml(parts[id]!, ctx, part, rels);
    if (kind === 'header' && wm) inner = watermarkParagraph(wm, ctx, part, rels, hfFiles.length + 1, (s) => addMedia(s, ctx)) + inner;
    hfFiles.push({ id, file, kind, xml: `${XML_HEAD}<w:${tag} ${W_NS}>${inner}</w:${tag}>`, part });
    hfRel.set(id, `rId${kind === 'header' ? 'Header' : 'Footer'}${kind === 'header' ? hn : fn}`);
  }

  // the headers and footers were written first: the comment ranges count the inline nodes of the body only
  ctx.inlineCounter = 0;
  const main = newPart();
  const { xml: bodyContent, finalSect } = bodyXml(doc, secProps, ctx, main, rels, hfRel);

  // notes
  const notesPart = newPart();
  const fnXml = ctx.footnotes.length ? footnotesXml(ctx.footnotes, ctx, notesPart, rels, 'footnote', blocksXml, paragraphXml) : null;
  const enXml = ctx.endnotes.length ? footnotesXml(ctx.endnotes, ctx, notesPart, rels, 'endnote', blocksXml, paragraphXml) : null;

  const mainRels: string[] = [
    `<Relationship Id="rIdStyles" Type="${REL.styles}" Target="styles.xml"/>`,
    `<Relationship Id="rIdNumbering" Type="${REL.numbering}" Target="numbering.xml"/>`,
    `<Relationship Id="rIdSettings" Type="${REL.settings}" Target="settings.xml"/>`,
  ];
  for (const p of hfFiles) {
    mainRels.push(`<Relationship Id="${hfRel.get(p.id)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${p.kind}" Target="${p.file}"/>`);
    zip.file(`word/${p.file}`, p.xml);
    zip.file(`word/_rels/${p.file}.rels`, relsXml(p.part.rels));
  }
  mainRels.push(...main.rels);
  const overrides: [string, string][] = [];
  if (doc.comments.length) {
    zip.file('word/comments.xml', commentsXml(doc.comments, ctx));
    zip.file('word/commentsExtended.xml', commentsExtendedXml(doc.comments, ctx));
    mainRels.push(`<Relationship Id="rIdComments" Type="${REL.comments}" Target="comments.xml"/>`, `<Relationship Id="rIdCommentsEx" Type="${REL.commentsExtended}" Target="commentsExtended.xml"/>`);
    overrides.push(['/word/comments.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml'], ['/word/commentsExtended.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml']);
  }
  if (fnXml) {
    zip.file('word/footnotes.xml', fnXml);
    mainRels.push(`<Relationship Id="rIdFootnotes" Type="${REL.footnotes}" Target="footnotes.xml"/>`);
    overrides.push(['/word/footnotes.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml']);
  }
  if (enXml) {
    zip.file('word/endnotes.xml', enXml);
    mainRels.push(`<Relationship Id="rIdEndnotes" Type="${REL.endnotes}" Target="endnotes.xml"/>`);
    overrides.push(['/word/endnotes.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml']);
  }
  if (fnXml || enXml) zip.file('word/_rels/footnotes.xml.rels', relsXml(notesPart.rels)), (enXml && zip.file('word/_rels/endnotes.xml.rels', relsXml(notesPart.rels)));

  // AutoText and Quick Parts travel in the glossary, a small document of its own
  let glossary: { xml: string; rels: string[] } | null = null;
  if (doc.buildingBlocks?.length) {
    const part = newPart();
    const parts2 = doc.buildingBlocks
      .map((b, i) => {
        const body = b.content.map((c) => blockXml(writerSchema.nodeFromJSON(c), 0, ctx, part, rels)).join('');
        const guid = `{5A1D0000-0000-4000-8000-${String(i + 1).padStart(12, '0')}}`;
        return (
          `<w:docPart><w:docPartPr><w:name w:val="${esc(b.name)}"/><w:category><w:name w:val="${esc(b.category || 'General')}"/><w:gallery w:val="${b.gallery === 'autoText' ? 'autoTxt' : 'docParts'}"/></w:category>` +
          `<w:behaviors><w:behavior w:val="content"/></w:behaviors>${b.description ? `<w:description w:val="${esc(b.description)}"/>` : ''}<w:guid w:val="${guid}"/></w:docPartPr><w:docPartBody>${body}</w:docPartBody></w:docPart>`
        );
      })
      .join('');
    glossary = { xml: `${XML_HEAD}<w:glossaryDocument ${W_NS}><w:docParts>${parts2}</w:docParts></w:glossaryDocument>`, rels: part.rels.map((r) => r.replace('Target="media/', 'Target="../media/')) };
    mainRels.push('<Relationship Id="rIdGlossary" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/glossaryDocument" Target="glossary/document.xml"/>');
    overrides.push(['/word/glossary/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.glossary+xml']);
    overrides.push(['/word/glossary/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml']);
  }

  const custom = await customXmlParts(doc);
  custom.forEach((c, i) => {
    zip.file(`customXml/${c.file}`, c.xml);
    if (c.props) zip.file(`customXml/${c.propsFile}`, c.props);
    zip.file(`customXml/_rels/${c.file}.rels`, relsXml(c.props ? [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="${c.propsFile}"/>`] : []));
    mainRels.push(`<Relationship Id="rIdCustom${i + 1}" Type="${REL.customXml}" Target="../customXml/${c.file}"/>`);
    if (c.props) overrides.push([`/customXml/${c.propsFile}`, 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml']);
  });

  const origExts = writePictureOriginals(zip, ctx, mainRels, overrides);
  writePictureOcr(zip, ctx, mainRels, overrides);

  zip.file('word/document.xml', `${XML_HEAD}<w:document ${W_NS}>${doc.pageColor ? `<w:background w:color="${hex(doc.pageColor)}"/>` : ''}<w:body>${bodyContent}${finalSect}</w:body></w:document>`);
  zip.file('word/theme/theme1.xml', writeThemeXml(writing));
  mainRels.push('<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>');
  registerListStyles(doc, ctx);
  const styles = stylesXml(doc, ctx);
  zip.file('word/styles.xml', styles);
  if (glossary) {
    zip.file('word/glossary/document.xml', glossary.xml);
    zip.file('word/glossary/styles.xml', styles);
    zip.file('word/glossary/_rels/document.xml.rels', relsXml(['<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>', ...glossary.rels]));
  }
  const numbering = numberingXml(ctx);
  zip.file('word/numbering.xml', numbering.xml);
  if (numbering.rels.length) zip.file('word/_rels/numbering.xml.rels', relsXml(numbering.rels));
  zip.file('word/settings.xml', settingsXml(doc, ctx));
  zip.file('word/_rels/document.xml.rels', relsXml(mainRels));
  for (const m of ctx.media) zip.file(`word/media/${m.name}`, m.data);
  for (const d of ctx.diagrams) {
    zip.file(d.path, d.xml);
    overrides.push([`/${d.path}`, d.content]);
  }
  for (const f of ctx.chartFiles) {
    zip.file(f.path, f.data);
    const ct = /charts\/chartEx\d+\.xml$/.test(f.path) ? CT_CHARTEX : /charts\/chart\d+\.xml$/.test(f.path) ? 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml' : /charts\/style\d+\.xml$/.test(f.path) ? CT_CHARTEX_STYLE : /charts\/colors\d+\.xml$/.test(f.path) ? CT_CHARTEX_COLORS : /charts\/themeOverride\d+\.xml$/.test(f.path) ? 'application/vnd.openxmlformats-officedocument.themeOverride+xml' : /drawings\/drawing\d+\.xml$/.test(f.path) ? 'application/vnd.openxmlformats-officedocument.drawingml.chartshapes+xml' : undefined;
    if (ct) overrides.push([`/${f.path}`, ct]);
  }

  const exts = new Set([...ctx.media.map((m) => m.ext), ...origExts]);
  const defaults = ['<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>', '<Default Extension="xml" ContentType="application/xml"/>'];
  const mimeFor: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' };
  if (ctx.chartFiles.length) defaults.push('<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>');
  for (const e of exts) defaults.push(`<Default Extension="${e}" ContentType="${mimeFor[e]}"/>`);
  const allOverrides: [string, string][] = [
    ['/word/document.xml', doc.isTemplate ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
    ['/word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
    ['/word/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
    ['/word/numbering.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml'],
    ['/word/settings.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml'],
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
    ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
    ...(doc.customProps?.length ? [['/docProps/custom.xml', 'application/vnd.openxmlformats-officedocument.custom-properties+xml'] as [string, string]] : []),
    ...hfFiles.map((p) => [`/word/${p.file}`, `application/vnd.openxmlformats-officedocument.wordprocessingml.${p.kind}+xml`] as [string, string]),
    ...overrides,
  ];
  zip.file('[Content_Types].xml', `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defaults.join('')}${allOverrides.map(([p, c]) => `<Override PartName="${p}" ContentType="${c}"/>`).join('')}</Types>`);
  zip.file(
    '_rels/.rels',
    relsXml([
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
      ...(doc.customProps?.length ? ['<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>'] : []),
    ]),
  );
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const created = doc.created && /^\d{4}-\d\d-\d\dT/.test(doc.created) ? doc.created : now;
  zip.file(
    'docProps/core.xml',
    `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title ?? '')}</dc:title><dc:subject>${esc(doc.subject ?? '')}</dc:subject><dc:creator>${esc(doc.author ?? '')}</dc:creator><cp:keywords>${esc(doc.keywords ?? '')}</cp:keywords><dc:description>${esc(doc.description ?? '')}</dc:description><cp:category>${esc(doc.category ?? '')}</cp:category>${doc.lastModifiedBy ? `<cp:lastModifiedBy>${esc(doc.lastModifiedBy)}</cp:lastModifiedBy>` : ''}${doc.revision ? `<cp:revision>${doc.revision}</cp:revision>` : ''}<dcterms:created xsi:type="dcterms:W3CDTF">${esc(created)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
  );
  zip.file('docProps/app.xml', `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Nova Writer</Application>${doc.template ? `<Template>${esc(doc.template)}</Template>` : ''}${doc.editMinutes !== undefined ? `<TotalTime>${doc.editMinutes}</TotalTime>` : ''}${doc.company ? `<Company>${esc(doc.company)}</Company>` : ''}</Properties>`);
  if (doc.customProps?.length) {
    zip.file(
      'docProps/custom.xml',
      `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${doc.customProps
        .map((p, i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${esc(p.name)}"><vt:${p.type}>${esc(p.value)}</vt:${p.type}></property>`)
        .join('')}</Properties>`,
    );
  }

  for (const [path, file] of Object.entries(zip.files)) {
    if (!/^word\/(glossary\/)?[^/]+\.xml$/.test(path)) continue;
    const xml = await file.async('string');
    if (xml.includes(TABLE_END)) zip.file(path, closeTables(xml));
  }
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  void hex8;
  return { data, warnings: [...ctx.warnings] };
}
