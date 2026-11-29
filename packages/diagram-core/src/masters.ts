import { boundsOf, unionRects, type Rect } from './geometry';
import { groupShapes } from './groups';
import { isGlued, type Connector, type Group, type Page, type Shape } from './model';
import { addItems, cloneItems } from './ops';
import { routeOf } from './route';

/*
 * Masters of a stencil: a drawing kept to be put on pages again and again, as one thing.
 */

export const MAX_MASTERS = 500;

export interface StencilMaster {
  id: string;
  name: string;
  /** What the stencil says it is for. */
  prompt?: string;
  shapes: Shape[];
  connectors: Connector[];
  groups?: Group[];
  /** The room it takes, in pixels of the paper it was drawn on. */
  width: number;
  height: number;
  /** Real units for each unit of that paper, when it was drawn to scale. */
  scale?: number;
}

export interface VssxResult {
  masters: StencilMaster[];
  warnings: string[];
}

/** What is drawn on a page as a master, moved to the corner; nothing when the page is empty. */
export function masterOf(page: Page, id: string, name: string, prompt = ''): StencilMaster | null {
  const boxes: Rect[] = page.shapes.map(boundsOf);
  for (const c of page.connectors) {
    const pts = routeOf(c, page).points;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
  }
  const all = unionRects(boxes);
  if (!all) return null;
  const r = (v: number) => Math.round(v * 100) / 100 + 0;
  const move = (p: { x: number; y: number }) => ({ x: r(p.x - all.x), y: r(p.y - all.y) });
  // the layers and containers of the stencil stay behind: what is dropped goes to those of the drawing
  const bare = <T extends { layer?: string }>({ layer: _l, ...x }: T) => x as unknown as T;
  return {
    id,
    name: name.slice(0, 200),
    ...(prompt.trim() ? { prompt: prompt.trim().slice(0, 500) } : {}),
    shapes: page.shapes.map((s) => ({ ...bare(s), ...move(s) })),
    connectors: page.connectors.map((c) => ({ ...bare(c), from: isGlued(c.from) ? c.from : move(c.from), to: isGlued(c.to) ? c.to : move(c.to), ...(c.bends ? { bends: c.bends.map(move) } : {}) })),
    ...(page.groups?.length ? { groups: page.groups } : {}),
    width: r(all.w),
    height: r(all.h),
    ...(page.scale ? { scale: page.scale } : {}),
  };
}

/**
 * Puts a copy of a master centred on a point. On a page drawn to another scale it keeps its real size. Several shapes
 * go together as a group. Returns the new page and what was added.
 */
export function insertMaster(page: Page, master: StencilMaster, cx: number, cy: number): { page: Page; shapes: string[]; connectors: string[] } {
  const k = (master.scale ?? 1) / (page.scale ?? 1);
  const grow = (p: { x: number; y: number }) => ({ x: p.x * k, y: p.y * k });
  const source: Page = {
    ...page,
    shapes: k === 1 ? master.shapes : master.shapes.map((s) => ({ ...s, ...grow(s), w: Math.max(1, s.w * k), h: Math.max(1, s.h * k) })),
    connectors: k === 1 ? master.connectors : master.connectors.map((c) => ({ ...c, from: isGlued(c.from) ? c.from : grow(c.from), to: isGlued(c.to) ? c.to : grow(c.to), ...(c.bends ? { bends: c.bends.map(grow) } : {}) })),
    groups: master.groups,
    layers: undefined,
  };
  const copy = cloneItems(source, source.shapes.map((s) => s.id), source.connectors.map((c) => c.id), cx - (master.width * k) / 2, cy - (master.height * k) / 2);
  const layer = page.activeLayer;
  const placed = <T extends { layer?: string }>(i: T): T => (layer ? { ...i, layer } : i);
  const shapes = copy.shapes.map(placed);
  const connectors = copy.connectors.map(placed);
  let next = addItems(page, shapes, connectors, copy.groups);
  const ids = shapes.map((s) => s.id);
  // shapes that are not already one group become one
  const grouped = ids.length > 1 ? groupShapes(next, ids) : null;
  if (grouped) next = grouped.page;
  return { page: next, shapes: ids, connectors: connectors.map((c) => c.id) };
}
