import { esc, OMML_NS, ommlXml, parseMath } from '@suitenova/writer-core';
import { NS_CX, REL_CHARTEX } from '@suitenova/chart-core';
import { inkmlOf, inkStrokes } from '../ink';
import type { ChartEl, ConnEl, GroupEl, MediaEl, OleEl, PicEl, ShapeEl, SlideElement, StyleRef, TableCell, TableEl, TableStyleDef, InkEl } from '../types';
import { clrXml, effectsXml, fillXml, geomXml, lnXml, txBodyXml, xfrmXml, EMU, type WriteCtx } from './dmlw';

export interface PartWriter extends WriteCtx {
  /** numeric shape id for an element (kept from the original file when there is one) */
  shapeId(el: SlideElement): number;
  /** adds a relationship of the current part; returns its id */
  rel(type: string, target: string, external?: boolean): string;
  /** registers a part of the package and returns its path */
  addPart(path: string, bytes: Uint8Array | string, contentType?: string): string;
  /** a fresh, unused path like `ppt/charts/chart3.xml` */
  freshPath(dir: string, base: string, ext: string): string;
  /** the media path of an asset (registers it) */
  media(assetId: string): { path: string; mime: string } | undefined;
  /** copies raw parts under fresh names (rewriting their relationships); returns the new path of each */
  copyRaw(raw: Record<string, Uint8Array>): Map<string, string>;
  /** rewrites the text of a part already added */
  patchPart(path: string, fn: (text: string) => string): void;
  slidePath(slideId: string): string | undefined;
  /** las partes que se escriben de un gráfico (se calculan antes de escribir, porque parchear el libro es asíncrono) */
  chartPlan(elId: string): Record<string, Uint8Array> | undefined;
  /** table style GUID to write for a style id of the model */
  tableStyleGuid(id: string | undefined): string | undefined;
}

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const attr = (k: string, v: string | number | boolean | undefined): string => (v === undefined || v === '' ? '' : ` ${k}="${typeof v === 'boolean' ? (v ? 1 : 0) : esc(String(v))}"`);

function cNvPr(el: SlideElement, w: PartWriter, extra = ''): string {
  const id = w.shapeId(el);
  const link = el.hlink ? hl(el.hlink, w) : '';
  // PowerPoint plays an embedded sound or video when its frame is clicked through this link
  const media = el.kind === 'media' && !link && !el.linkUrl ? '<a:hlinkClick r:id="" action="ppaction://media"/>' : '';
  const guid = el.guid ? `<a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="${esc(el.guid)}"/></a:ext></a:extLst>` : '';
  return `<p:cNvPr id="${id}" name="${esc(el.name ?? `Objeto ${id}`)}"${attr('descr', el.descr)}${attr('title', el.title)}${el.hidden ? ' hidden="1"' : ''}${extra}>${link}${media}${guid}</p:cNvPr>`;
}
function hl(h: NonNullable<SlideElement['hlink']>, w: PartWriter): string {
  const l = w.link(h);
  return l ? `<a:hlinkClick r:id="${l.rid}"${attr('action', l.action)}${attr('tooltip', h.tooltip)}/>` : '';
}

function phXml(ph: ShapeEl['ph']): string {
  if (!ph) return '';
  return `<p:ph${ph.type !== 'obj' ? attr('type', ph.type) : ''}${ph.orient && ph.orient !== 'horz' ? attr('orient', ph.orient) : ''}${attr('sz', ph.sz)}${ph.idx !== undefined ? attr('idx', ph.idx) : ''}${ph.hasCustomPrompt ? ' hasCustomPrompt="1"' : ''}/>`;
}

export function styleXml(s: StyleRef | undefined): string {
  if (!s) return '';
  const ref = (tag: string, r: { idx: number; c?: import('../types').Clr } | undefined) => (r ? `<a:${tag} idx="${r.idx}">${clrXml(r.c ?? { scheme: 'accent1' })}</a:${tag}>` : `<a:${tag} idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:${tag}>`);
  const font = s.font ? `<a:fontRef idx="${s.font.idx}">${s.font.c ? clrXml(s.font.c) : ''}</a:fontRef>` : '<a:fontRef idx="minor"/>';
  return `<p:style>${ref('lnRef', s.ln)}${ref('fillRef', s.fill)}${ref('effectRef', s.effect)}${font}</p:style>`;
}

function spPr(el: { xfrm?: ShapeEl['xfrm']; geom?: ShapeEl['geom']; fill?: ShapeEl['fill']; ln?: ShapeEl['ln']; effects?: ShapeEl['effects']; xml3d?: string }, w: PartWriter, noGeom = false): string {
  const inner = `${xfrmXml(el.xfrm)}${noGeom ? '' : geomXml(el.geom)}${fillXml(el.fill, w)}${lnXml(el.ln, w)}${effectsXml(el.effects)}${el.xml3d ?? ''}`;
  return inner ? `<p:spPr>${inner}</p:spPr>` : '<p:spPr/>';
}

// ------------------------------------------------------------------------------------------------ elements

/**
 * An equation box as PowerPoint writes it: the shape with the formula (`a14:m`) as the choice and, when there is one, the picture of
 * the formula as the fallback for versions that do not know equations.
 */
function mathShapeXml(el: ShapeEl, w: PartWriter): string {
  const m = el.math!;
  const size = Math.round((m.size ?? 18) * 100);
  const display = m.display ?? false;
  let omml: string;
  if (m.omml && m.ommlTex === m.tex) omml = m.omml.replace(/^<m:(oMathPara|oMath)\b/, `<m:$1 ${OMML_NS}`);
  else omml = ommlXml(parseMath(m.tex), display, { rPr: `<a:rPr lang="es-ES" sz="${size}" i="1"><a:latin typeface="Cambria Math" panose="02040503050406030204" pitchFamily="18" charset="0"/></a:rPr>` });
  const x = el.xfrm;
  const sp = `<p:sp><p:nvSpPr>${cNvPr(el, w)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>${spPr({ ...el, geom: el.geom ?? { prst: 'rect' }, fill: el.fill ?? { t: 'none' } }, w)}<p:txBody><a:bodyPr wrap="none" rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/><a:p><a14:m>${omml}</a14:m><a:endParaRPr lang="es-ES" sz="${size}"/></a:p></p:txBody></p:sp>`;
  const rid = m.fallback ? w.image(m.fallback) : undefined;
  if (!rid) return `<mc:AlternateContent><mc:Choice Requires="a14">${sp}</mc:Choice><mc:Fallback/></mc:AlternateContent>`;
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="${w.shapeId(el)}" name="${esc(el.name ?? 'Ecuación')}"${attr('descr', el.descr ?? m.tex)}/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrmXml(x)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  return `<mc:AlternateContent><mc:Choice Requires="a14">${sp}</mc:Choice><mc:Fallback>${pic}</mc:Fallback></mc:AlternateContent>`;
}

function shapeXml(el: ShapeEl, w: PartWriter): string {
  if (el.math) return mathShapeXml(el, w);
  const hasGeomNeeded = !el.ph || el.geom;
  return `<p:sp><p:nvSpPr>${cNvPr(el, w)}<p:cNvSpPr${el.isTextBox ? ' txBox="1"' : ''}>${el.ph ? '<a:spLocks noGrp="1"/>' : ''}</p:cNvSpPr><p:nvPr>${phXml(el.ph)}</p:nvPr></p:nvSpPr>${spPr({ ...el, geom: el.geom ?? (hasGeomNeeded ? { prst: 'rect' } : undefined) }, w)}${styleXml(el.style)}${txBodyXml(el.text ?? (el.ph || el.isTextBox ? undefined : undefined), w)}</p:sp>`;
}

function cxnXml(el: ConnEl, w: PartWriter): string {
  const st = el.start ? `<a:stCxn id="${el.start.id}" idx="${el.start.idx}"/>` : '';
  const en = el.end ? `<a:endCxn id="${el.end.id}" idx="${el.end.idx}"/>` : '';
  return `<p:cxnSp><p:nvCxnSpPr>${cNvPr(el, w)}<p:cNvCxnSpPr>${st}${en}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>${spPr(el, w)}${styleXml(el.style)}</p:cxnSp>`;
}

function picAdjust(el: PicEl): string {
  const a = el.adjust;
  if (!a) return '';
  let s = '';
  if (a.bright !== undefined || a.contrast !== undefined) s += `<a:lum bright="${Math.round((a.bright ?? 0) * 1000)}" contrast="${Math.round((a.contrast ?? 0) * 1000)}"/>`;
  if (a.alpha !== undefined && a.alpha < 100) s += `<a:alphaModFix amt="${Math.round(a.alpha * 1000)}"/>`;
  if (a.gray) s += '<a:grayscl/>';
  if (a.biLevel !== undefined) s += `<a:biLevel thresh="${Math.round(a.biLevel * 1000)}"/>`;
  if (a.duotone) s += `<a:duotone>${clrXml(a.duotone[0])}${clrXml(a.duotone[1])}</a:duotone>`;
  return s;
}

function picXml(el: PicEl, w: PartWriter): string {
  const rid = w.image(el.src);
  const svgRid = el.svg && !el.edits ? w.image(el.svg) : undefined;
  const svgExt = svgRid ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRid}"/></a:ext></a:extLst>` : '';
  const sr = el.srcRect ? `<a:srcRect l="${Math.round(el.srcRect.l)}" t="${Math.round(el.srcRect.t)}" r="${Math.round(el.srcRect.r)}" b="${Math.round(el.srcRect.b)}"/>` : '';
  return `<p:pic><p:nvPicPr>${cNvPr(el, w)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr>${phXml(el.ph)}</p:nvPr></p:nvPicPr><p:blipFill><a:blip${rid ? ` r:embed="${rid}"` : ''}>${picAdjust(el)}${svgExt}</a:blip>${sr}<a:stretch><a:fillRect/></a:stretch></p:blipFill>${spPr({ ...el, geom: el.geom ?? { prst: 'rect' } }, w)}</p:pic>`;
}

const PNG_1x1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

function mediaXml(el: MediaEl, w: PartWriter): string {
  let poster = el.poster ? w.image(el.poster) : undefined;
  if (!poster) {
    const p = w.addPart(w.freshPath('ppt/media', 'poster', 'png'), PNG_1x1, 'image/png');
    poster = w.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `../media/${p.split('/').pop()}`);
  }
  let nv = '';
  if (el.linkUrl) {
    const rid = w.rel(`http://schemas.openxmlformats.org/officeDocument/2006/relationships/${el.media}`, el.linkUrl, true);
    nv = `<a:${el.media}File r:link="${rid}"/>`;
  } else {
    const m = w.media(el.src);
    if (m) {
      const target = `../media/${m.path.split('/').pop()}`;
      const link = w.rel(`http://schemas.openxmlformats.org/officeDocument/2006/relationships/${el.media}`, target);
      const embed = w.rel('http://schemas.microsoft.com/office/2007/relationships/media', target);
      nv = `<a:${el.media}File r:link="${link}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${embed}">${el.trimStart || el.trimEnd ? `<p14:trim${el.trimStart ? ` st="${Math.round(el.trimStart)}"` : ''}${el.trimEnd ? ` end="${Math.round(el.trimEnd)}"` : ''}/>` : ''}</p14:media></p:ext></p:extLst>`;
    }
  }
  return `<p:pic><p:nvPicPr>${cNvPr(el, w)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr>${nv}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${poster}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrmXml(el.xfrm)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

function oleXml(el: OleEl, w: PartWriter): string {
  const pic: PicEl = { kind: 'pic', id: el.id, name: el.name, xfrm: el.xfrm, src: el.poster ?? '' };
  // without the embedded file (a linked object) only the picture can be kept
  if (!el.file || !el.poster) return picXml(pic, w);
  const image = w.image(el.poster);
  if (!image) return picXml(pic, w);
  const { data, ext, rel } = el.file;
  const path = w.freshPath('ppt/embeddings', rel === 'package' ? 'object' : 'oleObject', ext);
  w.addPart(path, data, OLE_TYPES[ext] ?? 'application/vnd.openxmlformats-officedocument.oleObject');
  const rid = w.rel(`http://schemas.openxmlformats.org/officeDocument/2006/relationships/${rel}`, `../embeddings/${path.split('/').pop()}`);
  const x = el.xfrm ?? { x: 0, y: 0, w: 100, h: 100 };
  const n = (v: number) => Math.round(v * 12700);
  return `<p:graphicFrame><p:nvGraphicFramePr>${cNvPr(el, w)}<p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrmXml(x, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj name="${esc(el.objName ?? el.name ?? 'Objeto')}"${el.asIcon ? ' showAsIcon="1"' : ''} r:id="${rid}" imgW="${n(x.w)}" imgH="${n(x.h)}"${el.progId ? ` progId="${esc(el.progId)}"` : ''}><p:embed/><p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${image}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrmXml(x, 'a:xfrm')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;
}

const OLE_TYPES: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  docm: 'application/vnd.ms-word.document.macroEnabled.12',
};

/**
 * A drawing as PowerPoint writes it: the InkML part as the choice; as the fallback, for programs without ink, the strokes as freeform
 * lines.
 */
function inkXml(el: InkEl, w: PartWriter): string {
  const path = w.freshPath('ppt/ink', 'ink', 'xml');
  w.addPart(path, inkmlOf(el), 'application/inkml+xml');
  const rid = w.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml', `../ink/${path.split('/').pop()}`);
  const x = el.xfrm ?? { x: 0, y: 0, w: el.box.w, h: el.box.h };
  const id = w.shapeId(el);
  const EMUS = 12700;
  const n = (v: number) => Math.round(v * EMUS);
  const lines = inkStrokes(el)
    .map((s, i) => {
      const xs = s.pts.filter((_v, k) => k % 2 === 0);
      const ys = s.pts.filter((_v, k) => k % 2 === 1);
      const left = Math.min(...xs);
      const top = Math.min(...ys);
      const cw = Math.max(1, n(Math.max(...xs) - left));
      const ch = Math.max(1, n(Math.max(...ys) - top));
      const path2 = xs.map((v, k) => `<a:${k ? 'lnTo' : 'moveTo'}><a:pt x="${n(v - left)}" y="${n(ys[k]! - top)}"/></a:${k ? 'lnTo' : 'moveTo'}>`).join('');
      const alpha = s.hl ? 0.5 : (s.a ?? 1);
      return `<p:sp><p:nvSpPr><p:cNvPr id="${id * 1000 + i + 1}" name="Trazo ${i + 1}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${n(left)}" y="${n(top)}"/><a:ext cx="${cw}" cy="${ch}"/></a:xfrm><a:custGeom><a:avLst/><a:pathLst><a:path w="${cw}" h="${ch}" fill="none">${path2}</a:path></a:pathLst></a:custGeom><a:noFill/><a:ln w="${n(s.w)}" cap="rnd"><a:solidFill><a:srgbClr val="${s.color.slice(1).toUpperCase()}">${alpha < 1 ? `<a:alpha val="${Math.round(alpha * 100000)}"/>` : ''}</a:srgbClr></a:solidFill><a:round/></a:ln></p:spPr></p:sp>`;
    })
    .join('');
  const off = `<a:off x="${n(x.x)}" y="${n(x.y)}"/><a:ext cx="${n(x.w)}" cy="${n(x.h)}"/>`;
  const rot = `${x.rot ? ` rot="${Math.round(x.rot * 60000)}"` : ''}${x.flipH ? ' flipH="1"' : ''}${x.flipV ? ' flipV="1"' : ''}`;
  const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
  return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="${P14}" Requires="p14"><p:contentPart p14:bwMode="auto" r:id="${rid}"><p14:nvContentPartPr>${cNvPr(el, w).replace(/<(\/?)p:cNvPr/g, '<$1p14:cNvPr')}<p14:cNvContentPartPr/><p14:nvPr/></p14:nvContentPartPr><p14:xfrm${rot}>${off}</p14:xfrm></p:contentPart></mc:Choice><mc:Fallback><p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${el.name ? el.name.replace(/[<>&"]/g, '') : 'Tinta'}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${rot}>${off}<a:chOff x="${n(x.x)}" y="${n(x.y)}"/><a:chExt cx="${n(x.w)}" cy="${n(x.h)}"/></a:xfrm></p:grpSpPr>${lines}</p:grpSp></mc:Fallback></mc:AlternateContent>`;
}

function groupXml(el: GroupEl, w: PartWriter): string {
  if (el.rawDiagram && Object.keys(el.rawDiagram).length) return smartArtXml(el, w);
  const x = el.xfrm ?? { x: 0, y: 0, w: el.chExt.w, h: el.chExt.h };
  const base = xfrmXml(x, 'a:xfrm').replace('</a:xfrm>', `<a:chOff x="${Math.round(el.chOff.x * EMU)}" y="${Math.round(el.chOff.y * EMU)}"/><a:chExt cx="${Math.round(el.chExt.w * EMU)}" cy="${Math.round(el.chExt.h * EMU)}"/></a:xfrm>`);
  const fx = `${fillXml(el.fill, w)}${effectsXml(el.effects)}`;
  return `<p:grpSp><p:nvGrpSpPr>${cNvPr(el, w)}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${base}${fx}</p:grpSpPr>${el.children.map((c) => elementXml(c, w)).join('')}</p:grpSp>`;
}

function smartArtXml(el: GroupEl, w: PartWriter): string {
  const raw = el.rawDiagram!;
  const types: Record<string, string> = JSON.parse(new TextDecoder().decode(raw['__types'] ?? new TextEncoder().encode('{}')));
  const parts: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(raw)) if (k !== '__types') parts[k] = v;
  const map = w.copyRaw(parts);
  const ids: Record<string, string> = {};
  const slots: [string, RegExp][] = [['dm', /diagramData$/], ['lo', /diagramLayout$/], ['qs', /diagramQuickStyle$/], ['cs', /diagramColors$/]];
  let drawing: { old: string; rid: string } | undefined;
  for (const [oldPath, newPath] of map) {
    const type = types[oldPath] ?? '';
    const target = newPath.replace(/^ppt\//, '../');
    const rid = w.rel(type || 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData', target);
    for (const [slot, re] of slots) if (re.test(type)) ids[slot] = rid;
    if (/diagramDrawing$/.test(type)) drawing = { old: oldPath, rid };
  }
  if (drawing) {
    const rid = drawing.rid;
    const newData = [...map.entries()].find(([o]) => /diagramData$/.test(types[o] ?? ''))?.[1];
    if (newData) w.patchPart(newData, (t) => t.replace(/(relId=")[^"]*(")/, `$1${rid}$2`));
  }
  const x = xfrmXml(el.xfrm, 'p:xfrm');
  return `<p:graphicFrame><p:nvGraphicFramePr>${cNvPr(el, w)}<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${x}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="${ids.dm ?? ''}" r:lo="${ids.lo ?? ''}" r:qs="${ids.qs ?? ''}" r:cs="${ids.cs ?? ''}"/></a:graphicData></a:graphic></p:graphicFrame>`;
}

// ---- tables

function cellXml(c: TableCell, w: PartWriter): string {
  const a = `${c.gridSpan ? attr('gridSpan', c.gridSpan) : ''}${c.rowSpan ? attr('rowSpan', c.rowSpan) : ''}${c.hMerge ? ' hMerge="1"' : ''}${c.vMerge ? ' vMerge="1"' : ''}`;
  const pr = `${c.lnL ? lnXml(c.lnL, w, 'a:lnL') : ''}${c.lnR ? lnXml(c.lnR, w, 'a:lnR') : ''}${c.lnT ? lnXml(c.lnT, w, 'a:lnT') : ''}${c.lnB ? lnXml(c.lnB, w, 'a:lnB') : ''}${fillXml(c.fill, w)}`;
  const pa = `${c.marL !== undefined ? attr('marL', Math.round(c.marL * EMU)) : ''}${c.marR !== undefined ? attr('marR', Math.round(c.marR * EMU)) : ''}${c.marT !== undefined ? attr('marT', Math.round(c.marT * EMU)) : ''}${c.marB !== undefined ? attr('marB', Math.round(c.marB * EMU)) : ''}${attr('anchor', c.anchor)}${attr('vert', c.vert)}`;
  const tx = c.text ? txBodyXml(c.text, w, 'a:txBody') : '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="es-ES"/></a:p></a:txBody>';
  return `<a:tc${a}>${tx}<a:tcPr${pa}>${pr}</a:tcPr></a:tc>`;
}

function tableXml(el: TableEl, w: PartWriter): string {
  const guid = w.tableStyleGuid(el.styleId);
  const flags = `${el.firstRow ? ' firstRow="1"' : ''}${el.firstCol ? ' firstCol="1"' : ''}${el.lastRow ? ' lastRow="1"' : ''}${el.lastCol ? ' lastCol="1"' : ''}${el.bandRow ? ' bandRow="1"' : ''}${el.bandCol ? ' bandCol="1"' : ''}`;
  const rows = el.rows.map((r) => `<a:tr h="${Math.round(r.h * EMU)}">${r.cells.map((c) => cellXml(c, w)).join('')}</a:tr>`).join('');
  return `<p:graphicFrame><p:nvGraphicFramePr>${cNvPr(el, w)}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrmXml(el.xfrm, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${flags}>${guid ? `<a:tableStyleId>${guid}</a:tableStyleId>` : ''}</a:tblPr><a:tblGrid>${el.cols.map((c) => `<a:gridCol w="${Math.round(c * EMU)}"/>`).join('')}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

// ---- charts

function chartFrameXml(el: ChartEl, w: PartWriter): string {
  // un gráfico leído se escribe fusionando los cambios con el original; uno nuevo, con las partes del motor compartido y su libro
  const raw = w.chartPlan(el.id);
  if (!raw) return '';
  const map = w.copyRaw(raw);
  const main = [...map.keys()].find((k) => /charts\/chart(Ex)?\d*\.xml$/.test(k)) ?? [...map.keys()][0]!;
  const path = map.get(main)!;
  const ex = /chartEx\d*\.xml$/.test(path);
  const rid = w.rel(ex ? REL_CHARTEX : 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart', `../charts/${path.split('/').pop()}`);
  const frame = (inner: string) => `<p:graphicFrame><p:nvGraphicFramePr>${cNvPr(el, w)}<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrmXml(el.xfrm, 'p:xfrm')}<a:graphic>${inner}</a:graphic></p:graphicFrame>`;
  if (!ex) return frame(`<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData>`);
  // PowerPoint 2013 y anteriores no conocen estos gráficos: ven un rectángulo con un aviso
  const x = el.xfrm;
  return (
    `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:cx1="http://schemas.microsoft.com/office/drawing/2015/9/8/chartex" Requires="cx1">` +
    frame(`<a:graphicData uri="${NS_CX}"><cx:chart xmlns:cx="${NS_CX}" r:id="${rid}"/></a:graphicData>`) +
    `</mc:Choice><mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="0" name=""/><p:cNvSpPr><a:spLocks noTextEdit="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${Math.round((x?.x ?? 0) * EMU)}" y="${Math.round((x?.y ?? 0) * EMU)}"/><a:ext cx="${Math.round((x?.w ?? 0) * EMU)}" cy="${Math.round((x?.h ?? 0) * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:prstClr val="white"/></a:solidFill></p:spPr>` +
    `<p:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip"/><a:lstStyle/><a:p><a:r><a:rPr lang="es-ES"/><a:t>Este gráfico no está disponible en esta versión de PowerPoint.</a:t></a:r></a:p></p:txBody></p:sp></mc:Fallback></mc:AlternateContent>`
  );
}

export function elementXml(el: SlideElement, w: PartWriter): string {
  switch (el.kind) {
    case 'shape':
      return shapeXml(el, w);
    case 'cxn':
      return cxnXml(el, w);
    case 'pic':
      return picXml(el, w);
    case 'group':
      return groupXml(el, w);
    case 'table':
      return tableXml(el, w);
    case 'chart':
      return chartFrameXml(el, w);
    case 'media':
      return mediaXml(el, w);
    case 'ole':
      return oleXml(el, w);
    case 'ink':
      return inkXml(el, w);
  }
}

export const spTreeHeader = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
export { NS_A };
export type { TableStyleDef };
