import { boundsOf, unionRects, type Rect } from './geometry';
import { graphicsOf } from './graphics';
import { blend, diagramThemes } from './look';
import { isGlued, newId, newPage, type Diagram, type Page, type PageTheme, type Shape } from './model';
import { createShape } from './ops';
import { routeOf } from './route';

/*
 * Background pages, the backgrounds, borders and titles put on them, and fitting a page to its drawing.
 */

export const BACKGROUNDS = ['gradient', 'band', 'corner', 'stripes'] as const;
export type BackgroundKind = (typeof BACKGROUNDS)[number];
export const BORDERS = ['frame', 'title', 'footer'] as const;
export type BorderKind = (typeof BORDERS)[number];

/** The background pages drawn behind a page, the farthest first. */
export function backgroundChain(d: Pick<Diagram, 'pages'>, page: Pick<Page, 'id' | 'backPage'>): Page[] {
  const out: Page[] = [];
  const seen = new Set([page.id]);
  for (let id = page.backPage; id && !seen.has(id) && out.length < 8; ) {
    const q = d.pages.find((p) => p.id === id);
    if (!q?.isBackground) break;
    seen.add(id);
    out.unshift(q);
    id = q.backPage;
  }
  return out;
}

const replace = (d: Diagram, page: Page): Diagram => ({ ...d, pages: d.pages.map((p) => (p.id === page.id ? page : p)) });

/** Puts a background page behind another, or takes it away. */
export function setBackPage(d: Diagram, pageId: string, backId: string | null): Diagram {
  const page = d.pages.find((p) => p.id === pageId);
  if (!page || backId === pageId) return d;
  const back = backId ? d.pages.find((p) => p.id === backId) : undefined;
  // never behind itself, directly or through others
  if (backId && (!back?.isBackground || backgroundChain(d, back).some((p) => p.id === pageId))) return d;
  const { backPage: _b, ...rest } = page;
  void _b;
  return replace(d, { ...rest, ...(backId ? { backPage: backId } : {}) });
}

/** Makes a page a background (it is then not printed nor numbered) or an ordinary one. */
export function setBackground(d: Diagram, pageId: string, on: boolean): Diagram {
  const page = d.pages.find((p) => p.id === pageId);
  if (!page || !!page.isBackground === on) return d;
  // a drawing keeps at least one page that shows
  if (on && d.pages.filter((p) => !p.isBackground).length <= 1) return d;
  const { isBackground: _i, ...rest } = page;
  void _i;
  const next = replace(d, { ...rest, ...(on ? { isBackground: true } : {}) });
  if (on) return next;
  return { ...next, pages: next.pages.map((p) => (p.backPage === pageId ? (({ backPage: _x, ...q }) => q)(p) : p)) };
}

const block = (deco: NonNullable<Shape['deco']>, x: number, y: number, w: number, h: number, over: Partial<Shape> = {}): Shape => {
  const base = createShape('rect', Math.round(x), Math.round(y), { w: Math.round(w), h: Math.round(h) });
  return { ...base, deco, ...over, style: { ...base.style, stroke: 'none', ...over.style }, font: { ...base.font, ...over.font } };
};

function backgroundShapes(kind: BackgroundKind, p: Page, t: PageTheme): Shape[] {
  const c = t.colors.accent1;
  const white = '#ffffff';
  const { width: w, height: h } = p;
  const fill = (color: string, to?: string, angle = 90): Partial<Shape> => ({ style: { fill: color, stroke: 'none', strokeWidth: 1, dash: 'solid', opacity: 1, shadow: false, ...(to ? { gradient: { color: to, angle } } : {}) } });
  switch (kind) {
    case 'gradient':
      return [block('background', 0, 0, w, h, fill(white, blend(c, white, 0.7)))];
    case 'band':
      return [block('background', 0, 0, w, h * 0.12, fill(blend(c, white, 0.35), blend(c, white, 0.8), 0)), block('background', 0, h * 0.96, w, h * 0.04, fill(blend(c, white, 0.35)))];
    case 'corner':
      return [
        block('background', w * 0.7, 0, w * 0.3, h * 0.35, { ...fill(blend(c, white, 0.6), white, 135), stencil: 'ellipse' }),
        block('background', 0, h * 0.7, w * 0.22, h * 0.3, { ...fill(blend(t.colors.accent2, white, 0.7), white, 315), stencil: 'ellipse' }),
      ];
    case 'stripes':
      return [0, 1, 2].map((i) => block('background', i * w * 0.028, 0, w * 0.018, h, fill(blend(c, white, 0.4 + i * 0.2))));
  }
}

function borderShapes(kind: BorderKind, p: Page, t: PageTheme): Shape[] {
  const c = blend(t.colors.accent1, '#000000', 0.25);
  const { width: w, height: h } = p;
  const m = Math.round(Math.min(w, h) * 0.025);
  const frame = block('border', m, m, w - 2 * m, h - 2 * m, { style: { fill: 'none', stroke: c, strokeWidth: 2, dash: 'solid', opacity: 1, shadow: false } });
  const font = (over: Partial<Shape['font']>): Partial<Shape['font']> => ({ family: t.font, color: t.colors.dk1, ...over });
  const label = (x: number, y: number, bw: number, bh: number, text: string, over: Partial<Shape['font']>, deco: NonNullable<Shape['deco']> = 'title') =>
    block(deco, x, y, bw, bh, { stencil: 'text', text, style: { fill: 'none', stroke: 'none', strokeWidth: 1, dash: 'solid', opacity: 1, shadow: false }, font: font(over) as Shape['font'] });
  const date = label(w - m - 230, h - m - 34, 220, 28, '{{fecha}} · Página {{página}} de {{páginas}}', { size: 11, align: 'right' });
  switch (kind) {
    case 'frame':
      return [frame, date];
    case 'title':
      return [frame, block('title', m, m, w - 2 * m, 48, { text: '{{nombre de página}}', style: { fill: blend(t.colors.accent1, '#ffffff', 0.8), stroke: c, strokeWidth: 2, dash: 'solid', opacity: 1, shadow: false }, font: font({ size: 22, bold: true }) as Shape['font'] }), date];
    case 'footer':
      return [label(m, h - m - 40, Math.min(420, w * 0.5), 34, '{{nombre de página}}', { size: 18, bold: true, align: 'left' }), date, block('border', m, h - m - 4, w - 2 * m, 3, { style: { fill: c, stroke: 'none', strokeWidth: 1, dash: 'solid', opacity: 1, shadow: false } })];
  }
}

/** The background page of a page, made (with the size of the page) when it has none. */
function backFor(d: Diagram, pageId: string): { diagram: Diagram; back: Page } {
  const page = d.pages.find((p) => p.id === pageId)!;
  const existing = page.backPage ? d.pages.find((p) => p.id === page.backPage && p.isBackground) : undefined;
  if (existing) return { diagram: d, back: existing };
  const names = new Set(d.pages.map((p) => p.name));
  let n = 1;
  while (names.has(`Fondo ${n}`)) n++;
  const back: Page = { ...newPage(`Fondo ${n}`), width: page.width, height: page.height, grid: page.grid, isBackground: true };
  return { diagram: setBackPage({ ...d, pages: [...d.pages, back] }, pageId, back.id), back };
}

/** Takes away a background page that nothing uses and holds nothing. */
function sweep(d: Diagram, backId: string): Diagram {
  const back = d.pages.find((p) => p.id === backId);
  if (!back?.isBackground || back.shapes.length || back.connectors.length) return d;
  const pages = d.pages.filter((p) => p.id !== backId).map((p) => (p.backPage === backId ? (({ backPage: _x, ...q }) => q)(p) : p));
  return { ...d, pages };
}

function decorate(d: Diagram, pageId: string, kinds: NonNullable<Shape['deco']>[], make: ((back: Page, theme: PageTheme) => Shape[]) | null, under: boolean): Diagram {
  const page = d.pages.find((p) => p.id === pageId);
  if (!page || page.isBackground) return d;
  if (!make && !page.backPage) return d;
  const { diagram, back } = backFor(d, pageId);
  const kept = back.shapes.filter((s) => !s.deco || !kinds.includes(s.deco));
  const added = make ? make(back, page.theme ?? diagramThemes()[0]!) : [];
  const next = replace(diagram, { ...back, shapes: under ? [...added, ...kept] : [...kept, ...added] });
  return make ? next : sweep(next, back.id);
}

/** One of the drawn backgrounds behind a page (`null` takes it away), in the colours of its theme. */
export const applyBackground = (d: Diagram, pageId: string, kind: BackgroundKind | null): Diagram =>
  decorate(d, pageId, ['background'], kind ? (back, theme) => backgroundShapes(kind, back, theme) : null, true);

/** A border with its title behind a page (`null` takes it away). */
export const applyBorder = (d: Diagram, pageId: string, kind: BorderKind | null): Diagram =>
  decorate(d, pageId, ['border', 'title'], kind ? (back, theme) => borderShapes(kind, back, theme).map((s) => ({ ...s, id: newId('s') })) : null, false);

/** Puts the background of a page behind every page. */
export function backgroundEverywhere(d: Diagram, pageId: string): Diagram {
  const back = d.pages.find((p) => p.id === pageId)?.backPage;
  if (!back) return d;
  return d.pages.filter((p) => !p.isBackground).reduce((x, p) => setBackPage(x, p.id, back), d);
}

/** The space around the drawing of a page fitted to it. */
export const FIT_MARGIN = 38;

/** The page cut or grown to its drawing, which moves to the margin; an empty page stays as it is. */
export function fitPage(page: Page, margin = FIT_MARGIN): Page {
  const boxes: Rect[] = [...page.shapes, ...[...graphicsOf(page).values()].flatMap((g) => g.marks)].map(boundsOf);
  for (const c of page.connectors) {
    const pts = routeOf(c, page).points;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
  }
  const all = unionRects(boxes);
  if (!all) return page;
  const dx = Math.round(margin - all.x);
  const dy = Math.round(margin - all.y);
  const move = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...page,
    width: Math.max(100, Math.ceil(all.w + 2 * margin)),
    height: Math.max(100, Math.ceil(all.h + 2 * margin)),
    shapes: page.shapes.map((s) => ({ ...s, ...move(s) })),
    connectors: page.connectors.map((c) => ({ ...c, from: isGlued(c.from) ? c.from : move(c.from), to: isGlued(c.to) ? c.to : move(c.to), ...(c.bends ? { bends: c.bends.map(move) } : {}) })),
    ...(page.guides ? { guides: page.guides.map((g) => ({ ...g, pos: g.pos + (g.axis === 'x' ? dx : dy) })) } : {}),
  };
}
