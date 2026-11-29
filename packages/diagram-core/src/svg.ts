import { unionRects, type Rect } from './geometry';
import type { Diagram, Font, Page, Shape } from './model';
import { printablePage } from './layers';
import { connectorRender, contentBounds, shapeRender, type DrawnGradient, type TextRun } from './render';
import { fieldsOf, type FieldContext } from './fields';
import { drawnShapes } from './graphics';
import { backgroundChain } from './pages';
import { printLayout } from './print';
import { jumpPaths } from './route';

export const escXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number): string => String(Math.round(v * 100) / 100);

/** The attributes of a piece of a line whose format differs from the rest. */
function pieceSvg(p: { text: string; font: Font }, base: Font): string {
  const f = p.font;
  const attrs = [
    f.family !== base.family ? `font-family="${escXml(f.family)}, sans-serif"` : '',
    f.size !== base.size ? `font-size="${f.size}"` : '',
    f.color !== base.color ? `fill="${escXml(f.color)}"` : '',
    f.bold !== base.bold ? `font-weight="${f.bold ? 700 : 400}"` : '',
    f.italic !== base.italic ? `font-style="${f.italic ? 'italic' : 'normal'}"` : '',
    f.underline ? 'text-decoration="underline"' : '',
  ].filter(Boolean);
  return `<tspan${attrs.length ? ` ${attrs.join(' ')}` : ''}>${escXml(p.text)}</tspan>`;
}

function textSvg(run: TextRun): string {
  const f = run.font;
  const attrs = [
    `font-family="${escXml(f.family)}, sans-serif"`,
    `font-size="${f.size}"`,
    `fill="${escXml(f.color)}"`,
    `text-anchor="${run.anchor}"`,
    f.bold ? 'font-weight="700"' : '',
    f.italic ? 'font-style="italic"' : '',
    f.underline && !run.lines.some((l) => l.pieces) ? 'text-decoration="underline"' : '',
  ].filter(Boolean);
  if (run.rotate) attrs.push(`transform="rotate(${num(run.rotate.deg)} ${num(run.rotate.cx)} ${num(run.rotate.cy)})"`);
  // underlining of the whole text would cross the pieces that are not underlined
  const line = (l: TextRun['lines'][number]) => (l.pieces?.length ? l.pieces.map((p) => pieceSvg(p, f)).join('') : escXml(l.text) || '&#160;');
  return `<text ${attrs.join(' ')}>${run.lines.map((l) => `<tspan x="${num(l.x)}" y="${num(l.y)}"${l.anchor ? ` text-anchor="${l.anchor}"` : ''}>${line(l)}</tspan>`).join('')}</text>`;
}

export interface SvgOptions {
  /** "page" draws the whole page; "content" crops to the drawing plus a margin. */
  area?: 'page' | 'content';
  margin?: number;
  /** Transparent instead of the page colour. */
  transparent?: boolean;
  /** The background pages drawn behind, the farthest first (see `backgroundChain`). */
  backgrounds?: Page[];
  /** What the fields of the page show. */
  fields?: FieldContext;
  /** Draws exactly this region, whatever the page holds (a sheet of paper). */
  view?: Rect;
}

/** The `<defs>` of a shaded fill. */
export function gradientSvg(g: DrawnGradient): string {
  const stops = `<stop offset="0" stop-color="${escXml(g.from)}"/><stop offset="1" stop-color="${escXml(g.to)}"/>`;
  if (g.radial) return `<defs><radialGradient id="${g.id}" gradientUnits="userSpaceOnUse" cx="${g.radial.cx}" cy="${g.radial.cy}" r="${g.radial.r}">${stops}</radialGradient></defs>`;
  const l = g.linear!;
  return `<defs><linearGradient id="${g.id}" gradientUnits="userSpaceOnUse" x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}">${stops}</linearGradient></defs>`;
}

/** The region that an export covers, in page coordinates. */
export function exportArea(page: Page, opts: SvgOptions = {}): Rect {
  if (opts.view) return opts.view;
  const pageRect = { x: 0, y: 0, w: page.width, h: page.height };
  const behind = (opts.backgrounds ?? []).map((b) => contentBounds(printablePage(b))).filter((r): r is Rect => !!r);
  const own = contentBounds(page);
  // cropped to the drawing, what is behind does not count
  const content = opts.area === 'content' ? own : unionRects([...(own ? [own] : []), ...behind]);
  const m = opts.margin ?? 16;
  if (opts.area === 'content' && content) return { x: content.x - m, y: content.y - m, w: content.w + 2 * m, h: content.h + 2 * m };
  // content that sticks out of the page is not cut off
  return unionRects(content ? [pageRect, content] : [pageRect])!;
}

/**
 * The HTML that prints (or saves as PDF) a whole diagram. Each page goes on a sheet of its own size, or as its print
 * setup says: other paper, a scale, or shared out over several sheets. Background pages print behind the others. The
 * sizes are CSS named pages; what a real printer does with mixed sizes depends on its dialog.
 */
export function printDocument(d: Pick<Diagram, 'name' | 'pages'>, now: Date = new Date()): string {
  const sizes: string[] = [];
  const sections = d.pages
    .filter((p) => !p.isBackground)
    .flatMap((p) => {
      const opts: SvgOptions = { backgrounds: backgroundChain(d, p), fields: fieldsOf(d, p.id, now) };
      const layout = printLayout(p, exportArea(printablePage(p), opts));
      const size = `${layout.width}px ${layout.height}px`;
      let i = sizes.indexOf(size);
      if (i < 0) i = sizes.push(size) - 1;
      const inner = `position:absolute;left:${num(layout.margin)}px;top:${num(layout.margin)}px;width:${num(layout.width - 2 * layout.margin)}px;height:${num(layout.height - 2 * layout.margin)}px`;
      return layout.sheets.map((sheet) => {
        // the ids of shadings must be of one sheet only
        const svg = pageToSvg(p, { ...opts, view: sheet.view }).replace(/<svg /, `<svg style="display:block;${layout.margin ? inner : 'width:100%;height:100%'}" preserveAspectRatio="xMidYMid meet" `);
        return `<section style="page:s${i};width:${layout.width}px;height:${layout.height}px;position:relative">${svg}</section>`;
      });
    })
    .join('');
  const rules = [`@page{size:${sizes[0]};margin:0}`, ...sizes.map((s, i) => `@page s${i}{size:${s};margin:0}`)].join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escXml(d.name)}</title><style>${rules}html,body{margin:0}section{break-after:page;overflow:hidden}section:last-child{break-after:auto}</style></head><body>${sections}</body></html>`;
}

/** The shapes and connectors of one page (a background, or the page itself). */
function contentSvg(page: Page, fields: FieldContext | undefined, paper: string): string[] {
  const parts: string[] = [];
  const shape = (s: Shape) => {
    const r = shapeRender(s, fields);
    const g = [`transform="${r.transform}"`, r.opacity < 1 ? `opacity="${r.opacity}"` : '', r.shadow ? 'filter="url(#sh)"' : ''].filter(Boolean).join(' ');
    if (s.link?.url) parts.push(`<a href="${escXml(s.link.url)}"${s.link.tip ? ` xlink:title="${escXml(s.link.tip)}"` : ''}>`);
    parts.push(`<g ${g}>`);
    if (r.gradient) parts.push(gradientSvg(r.gradient));
    if (r.flip) parts.push(`<g transform="${r.flip}">`);
    if (r.image) parts.push(`<image href="${escXml(r.image.href)}" x="0" y="0" width="${num(r.image.w)}" height="${num(r.image.h)}" preserveAspectRatio="${r.image.par}">${r.image.alt ? `<title>${escXml(r.image.alt)}</title>` : ''}</image>`);
    for (const p of r.paths) parts.push(`<path d="${p.d}"${p.evenOdd ? ' fill-rule="evenodd"' : ''} fill="${escXml(p.fill)}" stroke="${escXml(p.stroke)}" stroke-width="${num(p.strokeWidth)}"${p.dasharray ? ` stroke-dasharray="${p.dasharray}"` : ''} stroke-linejoin="round"/>`);
    if (r.flip) parts.push('</g>');
    for (const t of r.texts) parts.push(textSvg(t));
    if (r.caption) parts.push(textSvg(r.caption));
    parts.push('</g>');
    if (s.link?.url) parts.push('</a>');
  };
  const drawn = drawnShapes(page);
  drawn.shapes.forEach(shape);
  const hops = jumpPaths(page);
  for (const c of page.connectors) {
    const r = connectorRender(c, page, fields);
    parts.push('<g>');
    parts.push(`<path d="${hops.get(c.id) ?? r.route.d}" fill="none" stroke="${escXml(r.stroke)}" stroke-width="${num(r.strokeWidth)}"${r.dasharray ? ` stroke-dasharray="${r.dasharray}"` : ''} stroke-linejoin="round"/>`);
    for (const a of r.arrows) parts.push(`<path d="${a.d}" fill="${a.fill ? escXml(r.stroke) : paper}" stroke="${escXml(r.stroke)}" stroke-width="${num(r.strokeWidth)}" stroke-linejoin="round"/>`);
    if (r.label) {
      parts.push(`<rect x="${num(r.label.box.x)}" y="${num(r.label.box.y)}" width="${num(r.label.box.w)}" height="${num(r.label.box.h)}" fill="${paper}"/>`);
      parts.push(textSvg(r.label.run));
    }
    parts.push('</g>');
  }
  drawn.marks.forEach(shape);
  return parts;
}

/** The colour of the paper of a page: its own, or else that of the nearest background that has one. */
export const paperOf = (page: Pick<Page, 'background'>, backgrounds: Pick<Page, 'background'>[] = []): string =>
  page.background !== '#ffffff' ? page.background : ([...backgrounds].reverse().find((b) => b.background !== '#ffffff')?.background ?? page.background);

/** A standalone SVG document of one page. */
export function pageToSvg(full: Page, opts: SvgOptions = {}): string {
  // hidden layers and layers that are not printable are left out
  const page = printablePage(full);
  const behind = (opts.backgrounds ?? []).map(printablePage);
  const area = exportArea(page, opts);
  const paper = escXml(paperOf(page, behind));
  const parts: string[] = [];
  const shadows = [page, ...behind].some((p) => p.shapes.some((s) => s.style.shadow));
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${num(area.w)}" height="${num(area.h)}" viewBox="${num(area.x)} ${num(area.y)} ${num(area.w)} ${num(area.h)}">`);
  parts.push(`<title>${escXml(page.name)}</title>`);
  if (shadows) parts.push('<defs><filter id="sh" x="-20%" y="-20%" width="150%" height="150%"><feDropShadow dx="3" dy="3" stdDeviation="2" flood-opacity="0.35"/></filter></defs>');
  if (!opts.transparent) parts.push(`<rect x="${num(area.x)}" y="${num(area.y)}" width="${num(area.w)}" height="${num(area.h)}" fill="${paper}"/>`);
  for (const b of behind) parts.push(...contentSvg(b, opts.fields, paper));
  parts.push(...contentSvg(page, opts.fields, paper));
  parts.push('</svg>');
  return parts.join('\n');
}
