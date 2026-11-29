import type { Rect } from './geometry';
import { PAGE_SIZES, type Page, type PrintSetup } from './model';

/*
 * What goes on each sheet of paper: a page at its own size, at another scale, or shared out over several sheets.
 */

export const PAPERS = ['page', 'A4', 'A3', 'A5', 'Letter', 'Legal'] as const;
export const MAX_SHEETS = 100;

export const defaultPrint = (): PrintSetup => ({ paper: 'page', landscape: false, mode: 'scale', scale: 100, across: 1, down: 1, margin: 0 });

export interface Sheet {
  /** What of the page this sheet shows, in page coordinates. */
  view: Rect;
}

export interface PrintLayout {
  /** Size of the paper and the space left around, in pixels. */
  width: number;
  height: number;
  margin: number;
  /** Pixels of paper for each pixel of the page. */
  scale: number;
  across: number;
  down: number;
  sheets: Sheet[];
}

/** The sheets that print `area` of a page, row by row. */
export function printLayout(page: Pick<Page, 'width' | 'height' | 'print'>, area: Rect): PrintLayout {
  const p = page.print;
  const whole = (): PrintLayout => ({ width: Math.ceil(area.w), height: Math.ceil(area.h), margin: 0, scale: 1, across: 1, down: 1, sheets: [{ view: area }] });
  // without a setup of its own a page goes on a sheet of its size
  if (!p) return whole();
  let width: number;
  let height: number;
  if (p.paper === 'page') {
    width = page.width;
    height = page.height;
  } else {
    const [a, b] = PAGE_SIZES[p.paper] ?? PAGE_SIZES.A4!;
    width = p.landscape ? Math.max(a, b) : Math.min(a, b);
    height = p.landscape ? Math.min(a, b) : Math.max(a, b);
  }
  const margin = Math.max(0, Math.min(p.margin, Math.min(width, height) / 3));
  const roomW = width - 2 * margin;
  const roomH = height - 2 * margin;
  let across: number;
  let down: number;
  let scale: number;
  if (p.mode === 'fit') {
    across = Math.max(1, Math.round(p.across));
    down = Math.max(1, Math.round(p.down));
    scale = Math.min((across * roomW) / area.w, (down * roomH) / area.h);
  } else {
    scale = Math.max(0.05, Math.min(10, p.scale / 100));
    across = Math.max(1, Math.ceil((area.w * scale) / roomW - 1e-6));
    down = Math.max(1, Math.ceil((area.h * scale) / roomH - 1e-6));
    // a huge drawing on small paper is cut off at the limit rather than printing for ever
    across = Math.min(across, MAX_SHEETS);
    down = Math.min(down, Math.max(1, Math.floor(MAX_SHEETS / across)));
  }
  // centred over the sheets used
  const left = Math.max(0, (across * roomW - area.w * scale) / 2);
  const top = Math.max(0, (down * roomH - area.h * scale) / 2);
  const sheets: Sheet[] = [];
  for (let r = 0; r < down; r++) {
    for (let c = 0; c < across; c++) sheets.push({ view: { x: area.x + (c * roomW - left) / scale, y: area.y + (r * roomH - top) / scale, w: roomW / scale, h: roomH / scale } });
  }
  return { width: Math.round(width), height: Math.round(height), margin, scale, across, down, sheets };
}
