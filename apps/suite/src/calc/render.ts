import type { ThemeMode } from '@suitenova/core-ui';
import { CFEvaluator, cellKey, MAX_COLS, MAX_ROWS, colToName, hasActiveFilter, maxLevel, outlineGroups, normRect, rectContains, type CFResult, type Rect, type Style } from '@suitenova/calc-engine';
import { t } from '@suitenova/core-ui';
import { Axis } from './axis';
import type { OutlineGroup } from '@suitenova/calc-engine';
import type { CalcDoc } from './doc';
import { layoutPrint, type PrintPage } from './print';
import {
  activeListValidation,
  drawCommentMarker,
  drawDropdownButton,
  drawInvalidCircle,
  drawPivotPlaceholder,
  drawSparkline,
  drawTableBackgrounds,
  dropdownButtonRect,
  sparklineJobs,
  tableTextLook,
  withTableLook,
} from './render-objects';

export interface Palette {
  bg: string;
  grid: string;
  text: string;
  headerBg: string;
  headerText: string;
  headerBorder: string;
  accent: string;
  accentFill: string;
  selectedHeaderBg: string;
  selectedHeaderText: string;
  /** Windows high contrast: cells without a fill are written in the system's text colour. */
  forced?: boolean;
}

export const LIGHT: Palette = {
  bg: '#ffffff',
  grid: '#e0e0e0',
  text: '#000000',
  headerBg: '#f0f0f0',
  headerText: '#444444',
  headerBorder: '#d2d2d2',
  accent: '#2f855a',
  accentFill: 'rgba(47,133,90,0.13)',
  selectedHeaderBg: '#d3ebdc',
  selectedHeaderText: '#1d5c3a',
};

export const DARK: Palette = {
  bg: '#1e1e1e',
  grid: '#3d3d3d',
  text: '#e8e8e8',
  headerBg: '#2b2b2b',
  headerText: '#b8b8b8',
  headerBorder: '#454545',
  accent: '#4cc38a',
  accentFill: 'rgba(76,195,138,0.16)',
  selectedHeaderBg: '#2d4a3b',
  selectedHeaderText: '#bff0d6',
};

/** Colours of the contrast theme chosen in Windows, as `rgb()` strings. */
export interface SystemColors {
  canvas: string;
  text: string;
  highlight: string;
  highlightText: string;
}

/** Reads them from the page: the canvas of the grid is painted by us, so Windows does not recolour it. */
export function readSystemColors(): SystemColors | null {
  if (typeof document === 'undefined') return null;
  const probe = document.createElement('span');
  probe.style.cssText = 'forced-color-adjust:none;position:absolute;visibility:hidden';
  document.body.appendChild(probe);
  const read = (name: string) => {
    probe.style.color = name;
    return getComputedStyle(probe).color;
  };
  const colors = { canvas: read('Canvas'), text: read('CanvasText'), highlight: read('Highlight'), highlightText: read('HighlightText') };
  probe.remove();
  return colors;
}

const faded = (rgb: string, alpha: number) => `rgba(${(rgb.match(/\d+(\.\d+)?/g) ?? ['128', '128', '128']).slice(0, 3).join(',')},${alpha})`;

/**
 * As in Excel (measured, docs/office-temas/MEDIDAS.md) the sheet stays white in every theme and only the headers follow
 * it. With Windows high contrast the whole grid takes the colours of the contrast theme, dark or light.
 */
export function calcPalette(mode: ThemeMode, system: SystemColors | null = null): Palette {
  if (mode === 'contrast') {
    if (!system) return { ...DARK, forced: true };
    const { canvas, text, highlight, highlightText } = system;
    return { forced: true, bg: canvas, text, grid: faded(text, 0.45), headerBg: canvas, headerText: text, headerBorder: text, accent: highlight, accentFill: faded(highlight, 0.25), selectedHeaderBg: highlight, selectedHeaderText: highlightText };
  }
  if (mode === 'darkgray') return { ...LIGHT, headerBg: '#525252', headerText: '#ffffff', headerBorder: '#adadad', selectedHeaderBg: '#646464', selectedHeaderText: '#ffffff' };
  if (mode === 'black') return { ...LIGHT, headerBg: '#0a0a0a', headerText: '#dadada', headerBorder: '#333333', selectedHeaderBg: '#333333', selectedHeaderText: '#ffffff' };
  return LIGHT;
}

export const HEADER_H = 22;
export const OUTLINE_STEP = 14;
export const FONT_STACK = "Calibri, Carlito, 'Segoe UI', Arial, sans-serif";

export interface Layout {
  colAxis: Axis;
  rowAxis: Axis;
  zoom: number;
  headerW: number;
  headerH: number;
  /** Width of the outline strip at the left of the row numbers and height of the one above the column letters (0 without an outline). */
  gutterW: number;
  gutterH: number;
  frozenRows: number;
  frozenCols: number;
  /** Size (zoomed px) of the left and upper panes: the frozen part, or the panes of a split. */
  paneW: number;
  paneH: number;
  /** Where the scrolling pane starts when scrolled to 0: the frozen size, or 0 in a split (whose panes overlap). */
  baseX: number;
  baseY: number;
  split: boolean;
}

export function buildLayout(doc: CalcDoc, zoom: number, sheetId = doc.activeSheetId): Layout {
  const s = doc.wb.sheet(sheetId);
  // maps, not lists: a hidden item with a custom size must count once
  const colSizes = new Map(s.colWidths);
  for (const c of s.hiddenCols) colSizes.set(c, 0);
  const rowSizes = new Map(s.rowHeights);
  for (const r of s.hiddenRows) rowSizes.set(r, 0);
  for (const r of s.filterHidden) rowSizes.set(r, 0);
  const digits = String(Math.max(99, s.maxRow + 1, 100)).length;
  const lw = Math.round(OUTLINE_STEP * zoom);
  const gutterW = maxLevel(s, 'row') ? (maxLevel(s, 'row') + 1) * lw : 0;
  const gutterH = maxLevel(s, 'col') ? (maxLevel(s, 'col') + 1) * lw : 0;
  const colAxis = new Axis(64, colSizes, MAX_COLS);
  const rowAxis = new Axis(20, rowSizes, MAX_ROWS);
  const sp = s.split && !s.freeze.rows && !s.freeze.cols ? s.split : null;
  const fw = sp ? Math.round(sp.x * zoom) : colAxis.offset(s.freeze.cols) * zoom;
  const fh = sp ? Math.round(sp.y * zoom) : rowAxis.offset(s.freeze.rows) * zoom;
  return {
    colAxis,
    rowAxis,
    paneW: fw,
    paneH: fh,
    baseX: sp ? 0 : fw,
    baseY: sp ? 0 : fh,
    split: !!sp,
    zoom,
    headerW: (s.showHeadings === false ? 0 : Math.round((digits * 8 + 16) * zoom)) + gutterW,
    headerH: (s.showHeadings === false ? 0 : Math.round(HEADER_H * zoom)) + gutterH,
    gutterW,
    gutterH,
    frozenRows: sp ? 0 : s.freeze.rows,
    frozenCols: sp ? 0 : s.freeze.cols,
  };
}

export interface Viewport {
  width: number;
  height: number;
  /** Scroll offsets in zoomed px, relative to the first unfrozen row/column. */
  scrollX: number;
  scrollY: number;
  /** Split only: where the left and upper panes are scrolled to (absolute zoomed px). */
  leftX?: number;
  topY?: number;
}

/** Zoomed absolute position of the start of a column/row (no scroll applied). */
export const colX = (l: Layout, c: number) => l.colAxis.offset(c) * l.zoom;
export const rowY = (l: Layout, r: number) => l.rowAxis.offset(r) * l.zoom;

export interface PaneGeometry {
  /** index ranges, inclusive */
  r1: number;
  r2: number;
  c1: number;
  c2: number;
  /** screen origin of the pane's clip rect */
  x: number;
  y: number;
  w: number;
  h: number;
  /** subtract from absolute zoomed position to get a position relative to the pane's clip origin */
  ox: number;
  oy: number;
}

export function panes(l: Layout, v: Viewport): PaneGeometry[] {
  const fw = l.paneW;
  const fh = l.paneH;
  const lx = v.leftX ?? 0;
  const ty = v.topY ?? 0;
  const contentX = l.headerW;
  const contentY = l.headerH;
  const viewW = v.width - contentX;
  const viewH = v.height - contentY;
  const firstCol = l.colAxis.indexAt((l.baseX + v.scrollX) / l.zoom);
  const firstRow = l.rowAxis.indexAt((l.baseY + v.scrollY) / l.zoom);
  const lastCol = l.colAxis.indexAt((l.baseX + v.scrollX + viewW - fw) / l.zoom);
  const lastRow = l.rowAxis.indexAt((l.baseY + v.scrollY + viewH - fh) / l.zoom);
  const out: PaneGeometry[] = [];
  const fr = l.split ? (fh > 0 ? 1 : 0) : l.frozenRows;
  const fc = l.split ? (fw > 0 ? 1 : 0) : l.frozenCols;
  // the pane before the split: rows/columns that start at its own scroll position
  const leftC1 = l.split ? l.colAxis.indexAt(lx / l.zoom) : 0;
  const leftC2 = l.split ? l.colAxis.indexAt((lx + fw) / l.zoom) : fc - 1;
  const topR1 = l.split ? l.rowAxis.indexAt(ty / l.zoom) : 0;
  const topR2 = l.split ? l.rowAxis.indexAt((ty + fh) / l.zoom) : fr - 1;
  const scrollCols = l.split ? firstCol : Math.max(firstCol, fc);
  const scrollRows = l.split ? firstRow : Math.max(firstRow, fr);
  // bottom-right (scrolling) pane
  out.push({ r1: scrollRows, r2: lastRow, c1: scrollCols, c2: lastCol, x: contentX + fw, y: contentY + fh, w: viewW - fw, h: viewH - fh, ox: l.baseX + v.scrollX, oy: l.baseY + v.scrollY });
  if (fc > 0) out.push({ r1: scrollRows, r2: lastRow, c1: leftC1, c2: leftC2, x: contentX, y: contentY + fh, w: fw, h: viewH - fh, ox: l.split ? lx : 0, oy: l.baseY + v.scrollY });
  if (fr > 0) out.push({ r1: topR1, r2: topR2, c1: scrollCols, c2: lastCol, x: contentX + fw, y: contentY, w: viewW - fw, h: fh, ox: l.baseX + v.scrollX, oy: l.split ? ty : 0 });
  if (fr > 0 && fc > 0) out.push({ r1: topR1, r2: topR2, c1: leftC1, c2: leftC2, x: contentX, y: contentY, w: fw, h: fh, ox: l.split ? lx : 0, oy: l.split ? ty : 0 });
  return out;
}

/** Pixel rect (zoomed, absolute from top-left of the sheet) of a cell range. */
export function rectPx(l: Layout, r: Rect): { x: number; y: number; w: number; h: number } {
  const x = colX(l, r.c1);
  const y = rowY(l, r.r1);
  return { x, y, w: colX(l, r.c2 + 1) - x, h: rowY(l, r.r2 + 1) - y };
}

export interface HitResult {
  kind: 'cell' | 'colHeader' | 'rowHeader' | 'corner' | 'none';
  row: number;
  col: number;
  /** pointer is on the border that resizes this column/row */
  resize?: 'col' | 'row';
  /** pointer is on the fill handle of the active range */
  fill?: boolean;
}

/** Screen x of the left edge of column c (viewport coordinates, zoomed). */
export const screenX = (l: Layout, v: Viewport, c: number): number => {
  if (l.split) {
    const a = colX(l, c);
    return l.headerW + (a >= v.scrollX || !l.paneW ? l.paneW + a - v.scrollX : a - (v.leftX ?? 0));
  }
  return l.headerW + colX(l, c) - (c >= l.frozenCols ? v.scrollX : 0);
};
export const screenY = (l: Layout, v: Viewport, r: number): number => {
  if (l.split) {
    const a = rowY(l, r);
    return l.headerH + (a >= v.scrollY || !l.paneH ? l.paneH + a - v.scrollY : a - (v.topY ?? 0));
  }
  return l.headerH + rowY(l, r) - (r >= l.frozenRows ? v.scrollY : 0);
};

/** Map a screen point to the grid. */
export function hitTest(l: Layout, v: Viewport, x: number, y: number, fillHandle?: { x: number; y: number } | null): HitResult {
  const fw = l.paneW;
  const fh = l.paneH;
  const toCol = (px: number) => {
    const rel = px - l.headerW;
    return l.colAxis.indexAt((rel < fw ? rel + (v.leftX ?? 0) : rel - fw + l.baseX + v.scrollX) / l.zoom);
  };
  const toRow = (py: number) => {
    const rel = py - l.headerH;
    return l.rowAxis.indexAt((rel < fh ? rel + (v.topY ?? 0) : rel - fh + l.baseY + v.scrollY) / l.zoom);
  };
  if (fillHandle && Math.abs(x - fillHandle.x) <= 5 && Math.abs(y - fillHandle.y) <= 5) return { kind: 'cell', row: toRow(y), col: toCol(x), fill: true };
  if (x < l.gutterW || y < l.gutterH) return { kind: 'none', row: 0, col: 0 };
  if (x < l.headerW && y < l.headerH) return { kind: 'corner', row: 0, col: 0 };
  if (y < l.headerH) {
    const col = toCol(x);
    // the resize zone straddles the right border of a column
    for (const c of [col - 1, col]) {
      if (c >= 0 && Math.abs(x - screenX(l, v, c + 1)) <= 4 && x > l.headerW) return { kind: 'colHeader', row: 0, col: c, resize: 'col' };
    }
    return { kind: 'colHeader', row: 0, col };
  }
  if (x < l.headerW) {
    const row = toRow(y);
    for (const r of [row - 1, row]) {
      if (r >= 0 && Math.abs(y - screenY(l, v, r + 1)) <= 3 && y > l.headerH) return { kind: 'rowHeader', row: r, col: 0, resize: 'row' };
    }
    return { kind: 'rowHeader', row, col: 0 };
  }
  return { kind: 'cell', row: toRow(y), col: toCol(x) };
}


// ------------------------------------------------------------------------------------------------ conditional formats & filters
/** Merge the visible effects of a conditional format into a cell style. */
function withCF(base: Style, res: CFResult | null): Style {
  if (!res) return base;
  const f = res.format;
  if (!f && !res.scaleBg) return base;
  return {
    ...base,
    ...(f?.top ? { top: f.top } : {}),
    ...(f?.right ? { right: f.right } : {}),
    ...(f?.bottom ? { bottom: f.bottom } : {}),
    ...(f?.left ? { left: f.left } : {}),
    ...(f?.color ? { color: f.color } : {}),
    ...(f?.bold ? { bold: true } : {}),
    ...(f?.italic ? { italic: true } : {}),
    ...(f?.underline ? { underline: true } : {}),
    ...(f?.strike ? { strike: true } : {}),
    ...(f?.bg || res.scaleBg ? { bg: f?.bg ?? res.scaleBg } : {}),
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function mix(c1: [number, number, number], c2: [number, number, number], t: number): string {
  return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
}
const RED: [number, number, number] = [214, 69, 65];
const YELLOW: [number, number, number] = [235, 180, 40];
const GREEN: [number, number, number] = [64, 160, 90];
/** Colour of icon `index` of `count`: red (worst) through yellow to green (best). */
function iconColor(index: number, count: number): string {
  const t = count <= 1 ? 1 : index / (count - 1);
  return t < 0.5 ? mix(RED, YELLOW, t * 2) : mix(YELLOW, GREEN, (t - 0.5) * 2);
}

const GRAY_SHADES = ['#9a9a9a', '#8a8a8a', '#6f6f6f', '#4f4f4f', '#2f2f2f'];

/** Draw an icon-set glyph centred at (cx, cy). */
export function drawCFIcon(ctx: CanvasRenderingContext2D, icon: NonNullable<CFResult['icon']>, cx: number, cy: number, size: number): void {
  const r = size / 2;
  const { set, index, count } = icon;
  const color = iconColor(index, count);
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size / 8);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const circle = (fill: string, rad = r * 0.9) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  const mark = (kind: 'check' | 'bang' | 'cross', stroke: string, scale = 1) => {
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    if (kind === 'check') {
      ctx.moveTo(cx - r * 0.45 * scale, cy);
      ctx.lineTo(cx - r * 0.1 * scale, cy + r * 0.4 * scale);
      ctx.lineTo(cx + r * 0.5 * scale, cy - r * 0.4 * scale);
    } else if (kind === 'bang') {
      ctx.moveTo(cx, cy - r * 0.5 * scale);
      ctx.lineTo(cx, cy + r * 0.1 * scale);
      ctx.moveTo(cx, cy + r * 0.45 * scale);
      ctx.lineTo(cx, cy + r * 0.46 * scale);
    } else {
      ctx.moveTo(cx - r * 0.4 * scale, cy - r * 0.4 * scale);
      ctx.lineTo(cx + r * 0.4 * scale, cy + r * 0.4 * scale);
      ctx.moveTo(cx + r * 0.4 * scale, cy - r * 0.4 * scale);
      ctx.lineTo(cx - r * 0.4 * scale, cy + r * 0.4 * scale);
    }
    ctx.stroke();
  };
  const star = (fill: 'full' | 'half' | 'empty') => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
    }
    const path = () => {
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
    };
    ctx.strokeStyle = '#c9a227';
    ctx.lineWidth = Math.max(1, size / 12);
    path();
    ctx.stroke();
    if (fill !== 'empty') {
      ctx.save();
      path();
      ctx.clip();
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(cx - r, cy - r, fill === 'half' ? r : r * 2, r * 2);
      ctx.restore();
    }
  };
  const arrows = /^(\d)Arrows(Gray)?$/.exec(set);
  if (arrows) {
    // clockwise degrees from "up": the best value points up, the worst down
    const table: Record<number, number[]> = { 3: [180, 90, 0], 4: [180, 135, 45, 0], 5: [180, 135, 90, 45, 0] };
    const deg = table[count]?.[index] ?? 0;
    if (arrows[2]) ctx.fillStyle = GRAY_SHADES[Math.min(index, GRAY_SHADES.length - 1)]!;
    ctx.translate(cx, cy);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.85, -r * 0.05);
    ctx.lineTo(r * 0.32, -r * 0.05);
    ctx.lineTo(r * 0.32, r);
    ctx.lineTo(-r * 0.32, r);
    ctx.lineTo(-r * 0.32, -r * 0.05);
    ctx.lineTo(-r * 0.85, -r * 0.05);
    ctx.closePath();
    ctx.fill();
  } else if (set === '3TrafficLights') {
    circle(color);
  } else if (set === '3TrafficLights2') {
    circle(color);
    ctx.strokeStyle = '#222222';
    ctx.lineWidth = Math.max(1, size / 10);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    ctx.stroke();
  } else if (set === '4TrafficLights') {
    // de peor a mejor: negro, rojo, amarillo, verde
    circle(['#262626', '#d64545', '#ebb428', '#40a05a'][index] ?? color);
  } else if (set === '4RedToBlack') {
    circle(['#262626', '#8c8c8c', '#e9a5a1', '#d94b45'][index] ?? color);
  } else if (set === '3Symbols') {
    circle(color);
    mark(index === 2 ? 'check' : index === 1 ? 'bang' : 'cross', '#ffffff');
  } else if (set === '3Symbols2') {
    mark(index === 2 ? 'check' : index === 1 ? 'bang' : 'cross', color, 1.5);
  } else if (set === '3Signs') {
    ctx.fillStyle = color;
    ctx.beginPath();
    if (index === 2) ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    else if (index === 1) {
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy + r * 0.85);
      ctx.lineTo(cx - r, cy + r * 0.85);
      ctx.closePath();
    } else {
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
    }
    ctx.fill();
  } else if (set === '3Stars') {
    star(index === 2 ? 'full' : index === 1 ? 'half' : 'empty');
  } else if (set === '3Triangles') {
    ctx.fillStyle = color;
    ctx.beginPath();
    if (index === 2) {
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy + r * 0.8);
      ctx.lineTo(cx - r, cy + r * 0.8);
    } else if (index === 0) {
      ctx.moveTo(cx, cy + r);
      ctx.lineTo(cx + r, cy - r * 0.8);
      ctx.lineTo(cx - r, cy - r * 0.8);
    } else {
      ctx.roundRect(cx - r, cy - r * 0.2, r * 2, r * 0.4, r * 0.2);
    }
    ctx.closePath();
    ctx.fill();
  } else if (set === '4Rating' || set === '5Rating') {
    // cuatro barras de altura creciente: se rellenan tantas como indique el icono
    const filled = count === 4 ? index + 1 : index;
    const bw = (r * 2) / 4.6;
    for (let i = 0; i < 4; i++) {
      const bh = r * 2 * (0.35 + 0.65 * ((i + 1) / 4));
      ctx.fillStyle = i < filled ? '#3b6ea5' : '#c9d3df';
      ctx.fillRect(cx - r + i * (bw * 1.2), cy + r - bh, bw, bh);
    }
  } else if (set === '5Quarters') {
    ctx.strokeStyle = '#444444';
    ctx.lineWidth = Math.max(1, size / 12);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#444444';
    for (let q = 0; q < index; q++) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r * 0.9, -Math.PI / 2 + (q * Math.PI) / 2, -Math.PI / 2 + ((q + 1) * Math.PI) / 2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (set === '5Boxes') {
    const s = r * 0.9;
    ctx.strokeStyle = '#444444';
    ctx.lineWidth = Math.max(1, size / 12);
    ctx.strokeRect(cx - s, cy - s, s * 2, s * 2);
    ctx.fillStyle = '#444444';
    const cells: [number, number][] = [[0, 1], [1, 1], [1, 0], [0, 0]];
    for (let q = 0; q < index; q++) ctx.fillRect(cx - s + cells[q]![0] * s, cy - s + cells[q]![1] * s, s, s);
  } else {
    // flags: a pole with a triangular pennant
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.6, cy + r);
    ctx.lineTo(cx - r * 0.6, cy - r);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.6, cy - r);
    ctx.lineTo(cx + r, cy - r * 0.3);
    ctx.lineTo(cx - r * 0.6, cy + r * 0.3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Square of the autofilter drop-down button inside a header cell (all values in screen px), or null if the cell is too small. */
export function filterButtonRect(left: number, top: number, right: number, bottom: number, zoom: number): { x: number; y: number; w: number } | null {
  const w = Math.round(16 * zoom);
  if (right - left < w + 6 || bottom - top < w - 2) return null;
  return { x: right - w - 2, y: bottom - w - 1, w };
}

function drawFilterButton(ctx: CanvasRenderingContext2D, rc: { x: number; y: number; w: number }, active: boolean, p: Palette): void {
  ctx.save();
  ctx.fillStyle = active ? p.accentFill.replace(/[\d.]+\)$/, '0.35)') : p.bg;
  ctx.strokeStyle = active ? p.accent : p.headerBorder;
  ctx.lineWidth = 1;
  ctx.fillRect(rc.x, rc.y, rc.w, rc.w);
  ctx.strokeRect(rc.x + 0.5, rc.y + 0.5, rc.w - 1, rc.w - 1);
  ctx.fillStyle = active ? p.accent : p.headerText;
  const cx = rc.x + rc.w / 2;
  const cy = rc.y + rc.w / 2;
  const s = rc.w * 0.26;
  ctx.beginPath();
  if (active) {
    // funnel
    ctx.moveTo(cx - s * 1.3, cy - s * 0.9);
    ctx.lineTo(cx + s * 1.3, cy - s * 0.9);
    ctx.lineTo(cx + s * 0.25, cy + s * 0.15);
    ctx.lineTo(cx + s * 0.25, cy + s * 1.2);
    ctx.lineTo(cx - s * 0.25, cy + s * 0.8);
    ctx.lineTo(cx - s * 0.25, cy + s * 0.15);
  } else {
    ctx.moveTo(cx - s, cy - s * 0.5);
    ctx.lineTo(cx + s, cy - s * 0.5);
    ctx.lineTo(cx, cy + s * 0.7);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export const colLabel = colToName;

function fontOf(style: Style, zoom: number): string {
  const size = (style.fontSize ?? 11) * (96 / 72) * zoom;
  return `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${size}px ${style.fontName ? `'${style.fontName}', ` : ''}${FONT_STACK}`;
}

const BORDER_WIDTH: Record<string, number> = { hair: 1, thin: 1, dotted: 1, dashed: 1, medium: 2, double: 3, thick: 3 };

export interface DrawOptions {
  doc: CalcDoc;
  ctx: CanvasRenderingContext2D;
  layout: Layout;
  viewport: Viewport;
  palette: Palette;
  dpr: number;
  /** Animated dash offset for the clipboard marquee. */
  marquee: number;
  /** Rect currently being dragged by the fill handle. */
  fillPreview?: Rect | null;
  /** Reference ranges highlighted while editing a formula. */
  refHighlights?: { rect: Rect; color: string }[];
  /** Rows currently hidden by a filter etc. are already in the layout. */
}

/** Paint the whole grid. */
export function drawGrid(o: DrawOptions): void {
  const { ctx, layout: l, viewport: v, palette: p, doc, dpr } = o;
  const sheet = doc.sheet;
  ctx.save();
  doc.arrowSegs = [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, v.width, v.height);
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, v.width, v.height);
  ctx.textBaseline = 'middle';

  const merges = sheet.merges;
  const mergeOf = new Map<number, (typeof merges)[number]>();
  const mergeSkip = new Set<number>();
  for (const m of merges) {
    mergeOf.set(m.r1 * MAX_COLS + m.c1, m);
    for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) if (r !== m.r1 || c !== m.c1) mergeSkip.add(r * MAX_COLS + c);
  }

  const cf = sheet.condFormats.length ? new CFEvaluator(doc.wb, doc.activeSheetId) : null;
  const geoms = panes(l, v);
  for (const g of geoms) {
    if (g.w <= 0 || g.h <= 0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    drawPane(o, g, mergeOf, mergeSkip, cf);
    ctx.restore();
  }

  drawHeaders(o, geoms);
  // separators for frozen panes
  const fw = l.paneW;
  const fh = l.paneH;
  ctx.strokeStyle = p.headerBorder;
  ctx.lineWidth = l.split ? 4 : 2;
  if (fw > 0) {
    ctx.beginPath();
    ctx.moveTo(l.headerW + fw, l.headerH);
    ctx.lineTo(l.headerW + fw, v.height);
    ctx.stroke();
  }
  if (fh > 0) {
    ctx.beginPath();
    ctx.moveTo(l.headerW, l.headerH + fh);
    ctx.lineTo(v.width, l.headerH + fh);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPane(o: DrawOptions, g: PaneGeometry, mergeOf: Map<number, Rect>, mergeSkip: Set<number>, cf: CFEvaluator | null): void {
  const { ctx, layout: l, palette: p, doc } = o;
  const sheet = doc.sheet;
  const z = l.zoom;
  const px = (c: number) => g.x + colX(l, c) - g.ox;
  const py = (r: number) => g.y + rowY(l, r) - g.oy;
  const showGrid = sheet.showGrid;

  // gridlines
  if (showGrid) {
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = g.c1; c <= g.c2 + 1; c++) {
      const x = Math.round(px(c)) - 0.5;
      ctx.moveTo(x, g.y);
      ctx.lineTo(x, g.y + g.h);
    }
    for (let r = g.r1; r <= g.r2 + 1; r++) {
      const y = Math.round(py(r)) - 0.5;
      ctx.moveTo(g.x, y);
      ctx.lineTo(g.x + g.w, y);
    }
    ctx.stroke();
  }

  if (sheet.tables.length) drawTableBackgrounds(ctx, doc, g, px, py, p.bg !== '#ffffff');

  const colRight = (c: number) => px(c + 1);
  const rowBottom = (r: number) => py(r + 1);

  // collect cells to draw: only non-empty ones, plus empty styled ones
  const cells = sheet.cells;
  const rows = g.r2 - g.r1 + 1;
  const cols = g.c2 - g.c1 + 1;
  const visit = (row: number, col: number, c: NonNullable<ReturnType<typeof cells.get>>) => drawCell(row, col, c);
  const area = rows * cols;
  if (area <= cells.size) {
    for (let row = g.r1; row <= g.r2; row++) {
      for (let col = g.c1; col <= g.c2; col++) {
        const c = cells.get(row * MAX_COLS + col);
        if (c) visit(row, col, c);
      }
    }
  } else {
    for (const [k, c] of cells) {
      const row = Math.floor(k / MAX_COLS);
      const col = k % MAX_COLS;
      if (row >= g.r1 && row <= g.r2 && col >= g.c1 && col <= g.c2) visit(row, col, c);
    }
  }
  // merged blocks anchored outside the pane but overlapping it
  for (const m of mergeOf.values()) {
    if (m.r1 < g.r1 || m.c1 < g.c1) {
      if (m.r2 >= g.r1 && m.c2 >= g.c1 && m.r1 <= g.r2 && m.c1 <= g.c2) {
        const c = cells.get(m.r1 * MAX_COLS + m.c1);
        if (c) drawCell(m.r1, m.c1, c);
      }
    }
  }

  function drawCell(row: number, col: number, c: { value: unknown; style: number }): void {
    if (mergeSkip.has(row * MAX_COLS + col)) return;
    const m = mergeOf.get(row * MAX_COLS + col);
    const r1 = row;
    const c1 = col;
    const r2 = m ? m.r2 : row;
    const c2 = m ? m.c2 : col;
    const x = px(c1);
    const y = py(r1);
    const w = colRight(c2) - x;
    const h = rowBottom(r2) - y;
    if (w <= 0 || h <= 0) return;
    const res = cf ? cf.forCell(row, col) : null;
    const style = withTableLook(withCF(doc.wb.styles.get(c.style), res), sheet.tables.length ? tableTextLook(doc, row, col) : undefined);
    if (style.bg) {
      ctx.fillStyle = style.bg;
      ctx.fillRect(x, y, w, h);
      if (showGrid) {
        // keep the grid visible on top of fills like Excel does not; Excel hides it, so do nothing
      }
    }
    if (res?.bar) {
      const bar = res.bar;
      const inner = w - 4;
      const bw = bar.fraction > 0 ? Math.max(2, inner * bar.fraction) : 0;
      const axisX = x + 2 + inner * (bar.from ?? 0);
      const left = bar.negative ? axisX - bw : axisX;
      if (bw > 0) {
        if (bar.solid) ctx.fillStyle = bar.color;
        else {
          const grad = ctx.createLinearGradient(bar.negative ? axisX : left, 0, bar.negative ? left : left + bw, 0);
          grad.addColorStop(0, bar.color);
          grad.addColorStop(1, bar.color + '99');
          ctx.fillStyle = grad;
        }
        ctx.fillRect(left, y + 2, bw, h - 4);
      }
      if (bar.axisLine) {
        ctx.strokeStyle = p.text;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(Math.round(axisX) + 0.5, y + 2);
        ctx.lineTo(Math.round(axisX) + 0.5, y + h - 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    drawBorders(style, x, y, w, h);
    const iconW = res?.icon ? 17 * z : 0;
    if (res?.icon) drawCFIcon(ctx, res.icon, x + 3 * z + 7 * z, y + h / 2, 12 * z);
    const d = doc.display(doc.activeSheetId, row, col, res?.format?.numFmt);
    if (d.text === '' || res?.hideValue || (doc.edit && doc.edit.row === row && doc.edit.col === col && doc.edit.sheetId === doc.activeSheetId)) return;
    drawText(d.text, d.value, style, x + iconW, y, w - iconW, h, d.color, r1, c1, c2);
  }

  function drawBorders(style: Style, x: number, y: number, w: number, h: number): void {
    const line = (b: Style['top'], x1: number, y1: number, x2: number, y2: number) => {
      if (!b) return;
      ctx.strokeStyle = (p.forced ? undefined : b.color) ?? p.text;
      ctx.lineWidth = Math.max(1, (BORDER_WIDTH[b.style] ?? 1) * Math.min(z, 1.5));
      ctx.setLineDash(b.style === 'dashed' ? [4, 2] : b.style === 'dotted' ? [1, 2] : []);
      ctx.beginPath();
      ctx.moveTo(Math.round(x1) - 0.5, Math.round(y1) - 0.5);
      ctx.lineTo(Math.round(x2) - 0.5, Math.round(y2) - 0.5);
      ctx.stroke();
      if (b.style === 'double') {
        ctx.lineWidth = 1;
        ctx.beginPath();
        const dx = y1 === y2 ? 0 : 2;
        const dy = y1 === y2 ? 2 : 0;
        ctx.moveTo(Math.round(x1) - 0.5 + dx, Math.round(y1) - 0.5 + dy);
        ctx.lineTo(Math.round(x2) - 0.5 + dx, Math.round(y2) - 0.5 + dy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    };
    line(style.top, x, y, x + w, y);
    line(style.bottom, x, y + h, x + w, y + h);
    line(style.left, x, y, x, y + h);
    line(style.right, x + w, y, x + w, y + h);
  }

  function drawText(text: string, value: unknown, style: Style, x: number, y: number, w: number, h: number, color: string | undefined, row: number, c1: number, c2: number): void {
    ctx.font = fontOf(style, z);
    // in high contrast a filled cell reads as on the white sheet; the rest takes the system's text colour
    ctx.fillStyle = !p.forced ? (color ?? style.color ?? p.text) : style.bg ? (color ?? style.color ?? '#000000') : p.text;
    const isNum = typeof value === 'number';
    const align = style.hAlign && style.hAlign !== 'general' ? style.hAlign : isNum ? 'right' : typeof value === 'boolean' || (typeof value === 'object' && value !== null) ? 'center' : 'left';
    const pad = 3 * z + (style.indent ?? 0) * 9 * z;
    const lineH = (style.fontSize ?? 11) * (96 / 72) * z * 1.2;

    if (style.rotation) {
      drawRotated(text, style, align, x, y, w, h, lineH, pad);
      return;
    }

    if (style.wrap && !isNum) {
      const lines = wrapLines(ctx, text, Math.max(10, w - pad * 2));
      const total = lines.length * lineH;
      const vAlign = style.vAlign ?? 'bottom';
      let ty = vAlign === 'top' ? y + 2 : vAlign === 'middle' ? y + (h - total) / 2 : y + h - total - 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      for (const ln of lines) {
        const tw = ctx.measureText(ln).width;
        const tx = align === 'center' ? x + (w - tw) / 2 : align === 'right' ? x + w - pad - tw : x + pad;
        ctx.fillText(ln, tx, ty + lineH / 2);
        decorate(style, tx, ty + lineH / 2, tw);
        ty += lineH;
      }
      ctx.restore();
      return;
    }

    let shown = text.split('\n')[0] ?? '';
    let tw = ctx.measureText(shown).width;
    // numbers that do not fit show ####
    if (isNum && tw > w - pad * 2) {
      const hash = '#'.repeat(Math.max(1, Math.floor((w - pad * 2) / Math.max(1, ctx.measureText('#').width))));
      shown = hash;
      tw = ctx.measureText(shown).width;
    }
    const vAlign = style.vAlign ?? 'bottom';
    const ty = vAlign === 'top' ? y + lineH / 2 + 1 : vAlign === 'middle' ? y + h / 2 : y + h - lineH / 2 - 1;

    // text may spill into empty neighbours (not for numbers, wrap or merged cells)
    let left = x;
    let right = x + w;
    if (!isNum && !style.wrap && tw > w - pad * 2 && c1 === c2) {
      const free = (cc: number) => {
        const nb = sheet.cells.get(row * MAX_COLS + cc);
        return !nb || (nb.value === null && !nb.formula);
      };
      if (align !== 'right') {
        let cc = c2 + 1;
        while (right < g.x + g.w && cc < MAX_COLS && free(cc) && right - x < tw + pad * 2) {
          right = colRight(cc);
          cc++;
        }
      }
      if (align !== 'left') {
        let cc = c1 - 1;
        while (left > g.x && cc >= 0 && free(cc) && x + w - left < tw + pad * 2) {
          left = px(cc);
          cc--;
        }
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, y, right - left, h);
    ctx.clip();
    const tx = align === 'center' ? left + (right - left - tw) / 2 : align === 'right' ? right - pad - tw : left + pad;
    ctx.fillText(shown, tx, ty);
    decorate(style, tx, ty, tw);
    ctx.restore();
  }

  /** Text at an angle (or stacked): the rotated box of the text goes where the alignment puts it, and the text is drawn around its centre. */
  function drawRotated(text: string, style: Style, align: string, x: number, y: number, w: number, h: number, lineH: number, pad: number): void {
    const stacked = style.rotation === 255;
    const first = text.split('\n')[0] ?? '';
    const lines = stacked ? [...first] : [first];
    const tw = stacked ? Math.max(0, ...lines.map((ch) => ctx.measureText(ch).width)) : ctx.measureText(first).width;
    const th = stacked ? lines.length * lineH : lineH;
    const rad = stacked ? 0 : (-(style.rotation ?? 0) * Math.PI) / 180;
    const bw = Math.abs(Math.cos(rad)) * tw + Math.abs(Math.sin(rad)) * th;
    const bh = Math.abs(Math.sin(rad)) * tw + Math.abs(Math.cos(rad)) * th;
    const vAlign = style.vAlign ?? 'bottom';
    const cx = align === 'center' ? x + w / 2 : align === 'right' ? x + w - pad - bw / 2 : x + pad + bw / 2;
    const cy = vAlign === 'top' ? y + 2 + bh / 2 : vAlign === 'middle' ? y + h / 2 : y + h - 2 - bh / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (stacked) {
      lines.forEach((ch, i) => ctx.fillText(ch, cx, cy - th / 2 + lineH * (i + 0.5)));
    } else {
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.fillText(first, 0, 0);
      decorate(style, -tw / 2, 0, tw);
    }
    ctx.restore();
  }

  function decorate(style: Style, tx: number, ty: number, tw: number): void {
    if (!style.underline && !style.strike) return;
    ctx.strokeStyle = ctx.fillStyle as string;
    ctx.lineWidth = Math.max(1, z);
    const size = (style.fontSize ?? 11) * (96 / 72) * z;
    ctx.beginPath();
    if (style.underline) {
      ctx.moveTo(tx, ty + size * 0.45);
      ctx.lineTo(tx + tw, ty + size * 0.45);
    }
    if (style.strike) {
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + tw, ty);
    }
    ctx.stroke();
  }

  const af = sheet.autoFilter;
  if (af) {
    const hr = normRect(af.range);
    if (hr.r1 >= g.r1 && hr.r1 <= g.r2) {
      for (let col = Math.max(g.c1, hr.c1); col <= Math.min(g.c2, hr.c2); col++) {
        const rc = filterButtonRect(px(col), py(hr.r1), px(col + 1), py(hr.r1 + 1), z);
        if (rc) drawFilterButton(ctx, rc, !!af.columns[col], p);
      }
    }
  }

  // filter buttons of the tables
  for (const t of sheet.tables) {
    if (!t.header || !t.filterButtons) continue;
    const hr = normRect(t.ref);
    if (hr.r1 < g.r1 || hr.r1 > g.r2) continue;
    for (let col = Math.max(g.c1, hr.c1); col <= Math.min(g.c2, hr.c2); col++) {
      const rc = filterButtonRect(px(col), py(hr.r1), px(col + 1), py(hr.r1 + 1), z);
      if (rc) drawFilterButton(ctx, rc, !!t.filter?.columns[col], p);
    }
  }

  // sparklines live in cells that may be empty
  if (sheet.sparklines.length) {
    for (const job of sparklineJobs(doc, g)) {
      const x = px(job.col);
      const y = py(job.row);
      drawSparkline(ctx, job.group, job.values, { x, y, w: px(job.col + 1) - x, h: py(job.row + 1) - y }, z, job.range);
    }
  }

  // pivot tables without fields: the instructions Excel shows
  for (const pv of sheet.pivots) {
    if (!pv.size || pv.rows.length || pv.cols.length || pv.values.length || pv.filters.length) continue;
    if (pv.row + pv.size.rows <= g.r1 || pv.row > g.r2 || pv.col + pv.size.cols <= g.c1 || pv.col > g.c2) continue;
    const x = px(pv.col);
    const y = py(pv.row);
    drawPivotPlaceholder(ctx, { x, y, w: px(pv.col + pv.size.cols) - x, h: py(pv.row + pv.size.rows) - y }, pv.name, [t('Para generar un informe, elija campos de la lista de campos de la tabla dinámica.')], p, z);
  }

  // manual page breaks
  if (sheet.print.rowBreaks.length || sheet.print.colBreaks.length) {
    ctx.save();
    ctx.strokeStyle = p.headerText;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 3]);
    for (const b of sheet.print.rowBreaks) {
      if (b + 1 < g.r1 || b > g.r2) continue;
      const y = Math.round(py(b + 1)) - 0.5;
      ctx.beginPath();
      ctx.moveTo(g.x, y);
      ctx.lineTo(g.x + g.w, y);
      ctx.stroke();
    }
    for (const b of sheet.print.colBreaks) {
      if (b + 1 < g.c1 || b > g.c2) continue;
      const x = Math.round(px(b + 1)) - 0.5;
      ctx.beginPath();
      ctx.moveTo(x, g.y);
      ctx.lineTo(x, g.y + g.h);
      ctx.stroke();
    }
    ctx.restore();
  }

  // notes
  for (const c of sheet.comments) {
    if (c.row < g.r1 || c.row > g.r2 || c.col < g.c1 || c.col > g.c2) continue;
    drawCommentMarker(ctx, px(c.col + 1), py(c.row), z);
  }
  for (const c of sheet.threads ?? []) {
    if (c.row < g.r1 || c.row > g.r2 || c.col < g.c1 || c.col > g.c2) continue;
    drawCommentMarker(ctx, px(c.col + 1), py(c.row), z, c.resolved ? '#8a8a8a' : '#7a3fc4');
  }

  // green triangle: the cell breaks an error-checking rule
  if (doc.errorChecking) {
    ctx.fillStyle = '#1e9e3a';
    for (let r = g.r1; r <= g.r2; r++) {
      for (let c = g.c1; c <= g.c2; c++) {
        if (!sheet.cells.has(cellKey(r, c)) || !doc.checkOf(r, c)) continue;
        const x = px(c);
        const y = py(r);
        ctx.beginPath();
        ctx.moveTo(x + 1, y + 1);
        ctx.lineTo(x + 1 + 6 * z, y + 1);
        ctx.lineTo(x + 1, y + 1 + 6 * z);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // values that break their validation rule
  if (doc.x.circleInvalid) {
    for (const cell of invalidCached(doc)) {
      if (cell.row < g.r1 || cell.row > g.r2 || cell.col < g.c1 || cell.col > g.c2) continue;
      drawInvalidCircle(ctx, px(cell.col), py(cell.row), px(cell.col + 1) - px(cell.col), py(cell.row + 1) - py(cell.row));
    }
  }

  // drop-down arrow of a list validation on the active cell
  if (activeListValidation(doc)) {
    const a = doc.sel.active;
    if (a.row >= g.r1 && a.row <= g.r2 && a.col >= g.c1 && a.col <= g.c2) {
      const rc = dropdownButtonRect(px(a.col), py(a.row), px(a.col + 1), py(a.row + 1), z);
      if (rc) drawDropdownButton(ctx, rc, p);
    }
  }

  drawOverlays(o, g, px, py);
}

const invalidMemo = new WeakMap<CalcDoc, { version: number; list: { row: number; col: number }[] }>();
function invalidCached(doc: CalcDoc): { row: number; col: number }[] {
  const m = invalidMemo.get(doc);
  if (m && m.version === doc.getVersion()) return m.list;
  const list = doc.x.invalid();
  invalidMemo.set(doc, { version: doc.getVersion(), list });
  return list;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (ctx.measureText(test).width > maxWidth && line !== '') {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = test;
    }
    out.push(line);
  }
  return out;
}

function drawOverlays(o: DrawOptions, g: PaneGeometry, px: (c: number) => number, py: (r: number) => number): void {
  const { ctx, doc, palette: p } = o;
  const rectOf = (r: Rect) => {
    const x = px(r.c1);
    const y = py(r.r1);
    return { x, y, w: px(r.c2 + 1) - x, h: py(r.r2 + 1) - y };
  };
  const visible = (r: Rect) => r.r2 >= g.r1 && r.r1 <= g.r2 && r.c2 >= g.c1 && r.c1 <= g.c2;
  const clampRect = (r: Rect): Rect => ({ r1: Math.max(r.r1, g.r1 - 1), r2: Math.min(r.r2, g.r2 + 1), c1: Math.max(r.c1, g.c1 - 1), c2: Math.min(r.c2, g.c2 + 1) });

  // clipboard marquee
  const clip = doc.clip;
  if (clip && clip.sheetId === doc.activeSheetId && visible(clip.rect)) {
    const rc = rectOf(clampRect(clip.rect));
    ctx.save();
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -o.marquee;
    ctx.strokeRect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2);
    ctx.restore();
  }

  // formula reference highlights
  for (const h of o.refHighlights ?? []) {
    if (!visible(h.rect)) continue;
    const rc = rectOf(clampRect(h.rect));
    ctx.strokeStyle = h.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2);
    ctx.fillStyle = h.color + '22';
    ctx.fillRect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2);
  }

  drawTraceArrows(o, rectOf, visible);
  if (doc.viewMode === 'pageBreak') drawPageBreakPreview(o, rectOf);

  // selection
  const sel = doc.sel;
  const active = sel.active;
  const activeMerge = doc.sheet.merges.find((m) => rectContains(m, active.row, active.col));
  sel.ranges.forEach((r, idx) => {
    if (!visible(r)) return;
    const rc = rectOf(clampRect(r));
    const single = r.r1 === r.r2 && r.c1 === r.c2;
    const isActiveCellOnly = single || (activeMerge && r.r1 === activeMerge.r1 && r.c1 === activeMerge.c1 && r.r2 === activeMerge.r2 && r.c2 === activeMerge.c2);
    if (!isActiveCellOnly) {
      // tint everything except the active cell, leaving its content (and conditional formats) untouched
      ctx.fillStyle = p.accentFill;
      ctx.beginPath();
      ctx.rect(rc.x, rc.y, rc.w, rc.h);
      if (visible({ r1: active.row, c1: active.col, r2: active.row, c2: active.col })) {
        const arc = rectOf(activeMerge ?? { r1: active.row, c1: active.col, r2: active.row, c2: active.col });
        ctx.rect(arc.x, arc.y, arc.w, arc.h);
      }
      ctx.fill('evenodd');
    }
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = idx === sel.ranges.length - 1 ? 2 : 1.5;
    ctx.strokeRect(rc.x + 0.5, rc.y + 0.5, rc.w - 1, rc.h - 1);
  });

  // active cell border (thicker)
  if (visible({ r1: active.row, c1: active.col, r2: active.row, c2: active.col }) || (activeMerge && visible(activeMerge))) {
    const ar = activeMerge ?? { r1: active.row, c1: active.col, r2: active.row, c2: active.col };
    const rc = rectOf(ar);
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(rc.x + 0.5, rc.y + 0.5, rc.w - 1, rc.h - 1);
  }

  // fill handle at the bottom-right of the current range
  const cur = sel.ranges[sel.ranges.length - 1]!;
  if (!doc.edit && cur.r2 >= g.r1 && cur.r2 <= g.r2 && cur.c2 >= g.c1 && cur.c2 <= g.c2 && cur.r2 < MAX_ROWS - 1 && !(cur.r1 === 0 && cur.r2 === MAX_ROWS - 1) && !(cur.c1 === 0 && cur.c2 === MAX_COLS - 1)) {
    const hx = px(cur.c2 + 1);
    const hy = py(cur.r2 + 1);
    ctx.fillStyle = p.accent;
    ctx.fillRect(hx - 4, hy - 4, 7, 7);
    ctx.strokeStyle = p.bg;
    ctx.lineWidth = 1;
    ctx.strokeRect(hx - 4 + 0.5, hy - 4 + 0.5, 6, 6);
  }

  if (o.fillPreview && visible(o.fillPreview)) {
    const rc = rectOf(clampRect(o.fillPreview));
    ctx.save();
    ctx.strokeStyle = p.text;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(rc.x + 0.5, rc.y + 0.5, rc.w - 1, rc.h - 1);
    ctx.restore();
  }
}

function drawHeaders(o: DrawOptions, geoms: PaneGeometry[]): void {
  const { ctx, layout: l, viewport: v, palette: p, doc } = o;
  if (doc.sheet.showHeadings === false) {
    ctx.fillStyle = p.headerBg;
    ctx.fillRect(0, 0, v.width, l.headerH);
    ctx.fillRect(0, 0, l.headerW, v.height);
    if (l.gutterW || l.gutterH) drawOutline(o);
    return;
  }
  const sel = doc.sel;
  ctx.save();
  ctx.font = `${12 * l.zoom}px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const selCols = (c: number) => sel.ranges.some((r) => c >= r.c1 && c <= r.c2);
  const selRows = (r: number) => sel.ranges.some((rg) => r >= rg.r1 && r <= rg.r2);
  const af = doc.sheet.autoFilter;
  const afRange = af && hasActiveFilter(af) ? normRect(af.range) : null;
  // Excel colours the row numbers of a filtered list so the filter is noticeable
  const filteredRow = (r: number) => !!afRange && r > afRange.r1 && r <= afRange.r2;
  const wholeCol = (c: number) => sel.ranges.some((r) => r.r1 === 0 && r.r2 === MAX_ROWS - 1 && c >= r.c1 && c <= r.c2);
  const wholeRow = (r: number) => sel.ranges.some((rg) => rg.c1 === 0 && rg.c2 === MAX_COLS - 1 && r >= rg.r1 && r <= rg.r2);

  // column header band
  ctx.fillStyle = p.headerBg;
  ctx.fillRect(0, 0, v.width, l.headerH);
  ctx.fillRect(0, 0, l.headerW, v.height);
  const colPanes = geoms.filter((g, i, arr) => arr.findIndex((x) => x.c1 === g.c1 && x.c2 === g.c2) === i);
  for (const g of colPanes) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, 0, g.w, l.headerH);
    ctx.clip();
    for (let c = g.c1; c <= g.c2; c++) {
      const x = g.x + colX(l, c) - g.ox;
      const w = colX(l, c + 1) - colX(l, c);
      if (w <= 0) continue;
      const selected = selCols(c);
      if (selected) {
        ctx.fillStyle = wholeCol(c) ? p.accent : p.selectedHeaderBg;
        ctx.fillRect(x, l.gutterH, w, l.headerH - l.gutterH);
        ctx.fillStyle = wholeCol(c) ? '#ffffff' : p.selectedHeaderText;
        ctx.fillRect(x, l.headerH - 2, w, 2);
        if (wholeCol(c)) ctx.fillStyle = '#ffffff';
      } else ctx.fillStyle = p.headerText;
      ctx.fillText(doc.r1c1 ? String(c + 1) : colToName(c), x + w / 2, (l.gutterH + l.headerH) / 2 + 1);
      ctx.strokeStyle = p.headerBorder;
      ctx.beginPath();
      ctx.moveTo(Math.round(x + w) - 0.5, l.gutterH);
      ctx.lineTo(Math.round(x + w) - 0.5, l.headerH);
      ctx.stroke();
    }
    ctx.restore();
  }
  const rowPanes = geoms.filter((g, i, arr) => arr.findIndex((x) => x.r1 === g.r1 && x.r2 === g.r2) === i);
  for (const g of rowPanes) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, g.y, l.headerW, g.h);
    ctx.clip();
    for (let r = g.r1; r <= g.r2; r++) {
      const y = g.y + rowY(l, r) - g.oy;
      const h = rowY(l, r + 1) - rowY(l, r);
      if (h <= 0) continue;
      const selected = selRows(r);
      if (selected) {
        ctx.fillStyle = wholeRow(r) ? p.accent : p.selectedHeaderBg;
        ctx.fillRect(l.gutterW, y, l.headerW - l.gutterW, h);
        ctx.fillStyle = wholeRow(r) ? '#ffffff' : p.selectedHeaderText;
        ctx.fillRect(l.headerW - 2, y, 2, h);
        if (wholeRow(r)) ctx.fillStyle = '#ffffff';
      } else ctx.fillStyle = filteredRow(r) ? p.accent : p.headerText;
      ctx.fillText(String(r + 1), (l.gutterW + l.headerW) / 2, y + h / 2 + 1);
      ctx.strokeStyle = p.headerBorder;
      ctx.beginPath();
      ctx.moveTo(l.gutterW, Math.round(y + h) - 0.5);
      ctx.lineTo(l.headerW, Math.round(y + h) - 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }
  // corner + outer borders
  ctx.fillStyle = p.headerBg;
  ctx.fillRect(0, 0, l.headerW, l.headerH);
  ctx.strokeStyle = p.headerBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, l.headerH - 0.5);
  ctx.lineTo(v.width, l.headerH - 0.5);
  ctx.moveTo(l.headerW - 0.5, 0);
  ctx.lineTo(l.headerW - 0.5, v.height);
  ctx.stroke();
  // select-all triangle
  ctx.fillStyle = p.headerBorder;
  ctx.beginPath();
  ctx.moveTo(l.headerW - 4, l.headerH - 4);
  ctx.lineTo(l.headerW - 4, l.headerH - 12 * l.zoom);
  ctx.lineTo(l.headerW - 12 * l.zoom, l.headerH - 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (l.gutterW || l.gutterH) drawOutline(o);
}

export type OutlineTarget = { kind: 'group'; axis: 'row' | 'col'; group: OutlineGroup } | { kind: 'level'; axis: 'row' | 'col'; level: number };
export interface OutlineItem {
  x: number;
  y: number;
  size: number;
  target: OutlineTarget;
  /** The bracket line of a group, drawn with its button. */
  line?: { x1: number; y1: number; x2: number; y2: number };
}

/** Where every button and bracket of the outline strips lies (used both to draw them and to find the one that was clicked). */
export function outlineItems(doc: CalcDoc, l: Layout, v: Viewport): OutlineItem[] {
  const s = doc.sheet;
  const items: OutlineItem[] = [];
  const step = Math.round(OUTLINE_STEP * l.zoom);
  const size = Math.max(8, Math.round(11 * l.zoom));
  const numbersW = l.headerW - l.gutterW;
  const numbersH = l.headerH - l.gutterH;
  if (l.gutterW) {
    for (let i = 0; i <= maxLevel(s, 'row'); i++) items.push({ x: i * step + (step - size) / 2, y: l.gutterH + (numbersH - size) / 2, size, target: { kind: 'level', axis: 'row', level: i + 1 } });
    for (const g of outlineGroups(s, 'row')) {
      const cx = (g.level - 1) * step + step / 2;
      const y1 = screenY(l, v, g.from);
      const y2 = screenY(l, v, g.to + 1);
      const sy = g.summary >= 0 ? screenY(l, v, g.summary) : 0;
      const sh = g.summary >= 0 ? screenY(l, v, g.summary + 1) - sy : 0;
      items.push({ x: cx - size / 2, y: sh > 0 ? sy + (sh - size) / 2 : -100, size, target: { kind: 'group', axis: 'row', group: g }, line: { x1: cx, y1: y1 + 1, x2: cx, y2: Math.max(y1 + 1, y2 - 2) } });
    }
  }
  if (l.gutterH) {
    for (let j = 0; j <= maxLevel(s, 'col'); j++) items.push({ x: l.gutterW + (numbersW - size) / 2, y: j * step + (step - size) / 2, size, target: { kind: 'level', axis: 'col', level: j + 1 } });
    for (const g of outlineGroups(s, 'col')) {
      const cy = (g.level - 1) * step + step / 2;
      const x1 = screenX(l, v, g.from);
      const x2 = screenX(l, v, g.to + 1);
      const sx = g.summary >= 0 ? screenX(l, v, g.summary) : 0;
      const sw = g.summary >= 0 ? screenX(l, v, g.summary + 1) - sx : 0;
      items.push({ x: sw > 0 ? sx + (sw - size) / 2 : -100, y: cy - size / 2, size, target: { kind: 'group', axis: 'col', group: g }, line: { x1: x1 + 1, y1: cy, x2: Math.max(x1 + 1, x2 - 2), y2: cy } });
    }
  }
  return items;
}

export function outlineHit(doc: CalcDoc, l: Layout, v: Viewport, x: number, y: number): OutlineTarget | null {
  if (!(x < l.gutterW || y < l.gutterH)) return null;
  for (const it of outlineItems(doc, l, v)) if (x >= it.x && x <= it.x + it.size && y >= it.y && y <= it.y + it.size) return it.target;
  return null;
}

function drawOutline(o: DrawOptions): void {
  const { ctx, layout: l, viewport: v, palette: p, doc } = o;
  ctx.save();
  ctx.font = `${10 * l.zoom}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  const rowsClip = new Path2D();
  rowsClip.rect(0, l.headerH, l.gutterW, v.height);
  const colsClip = new Path2D();
  colsClip.rect(l.headerW, 0, v.width, l.gutterH);
  for (const it of outlineItems(doc, l, v)) {
    const isLevel = it.target.kind === 'level';
    ctx.save();
    if (it.target.kind === 'group') ctx.clip(it.target.axis === 'row' ? rowsClip : colsClip);
    else if (it.target.axis === 'row') ctx.clip(new Path2D(`M0 ${l.gutterH}h${l.gutterW}v${l.headerH - l.gutterH}h-${l.gutterW}z`));
    ctx.strokeStyle = p.headerText;
    ctx.fillStyle = p.headerBg;
    if (it.line) {
      ctx.beginPath();
      ctx.moveTo(it.line.x1 + 0.5, it.line.y1 + 0.5);
      ctx.lineTo(it.line.x2 + 0.5, it.line.y2 + 0.5);
      // end tick
      if (it.target.kind === 'group' && it.target.axis === 'row') ctx.lineTo(it.line.x2 + 0.5 + 4, it.line.y2 + 0.5);
      else ctx.lineTo(it.line.x2 + 0.5, it.line.y2 + 0.5 + 4);
      ctx.stroke();
    }
    ctx.fillRect(it.x, it.y, it.size, it.size);
    ctx.strokeRect(Math.round(it.x) + 0.5, Math.round(it.y) + 0.5, it.size - 1, it.size - 1);
    ctx.fillStyle = p.headerText;
    const cx = it.x + it.size / 2;
    const cy = it.y + it.size / 2;
    if (isLevel) ctx.fillText(String((it.target as { level: number }).level), cx, cy + 1);
    else {
      const g = (it.target as { group: OutlineGroup }).group;
      const a = it.size / 2 - 3;
      ctx.beginPath();
      ctx.moveTo(cx - a, Math.round(cy) + 0.5);
      ctx.lineTo(cx + a, Math.round(cy) + 0.5);
      if (g.collapsed) {
        ctx.moveTo(Math.round(cx) + 0.5, cy - a);
        ctx.lineTo(Math.round(cx) + 0.5, cy + a);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

let pageCache: { version: number; sheetId: number; pages: PrintPage[] } | null = null;

/** Page Break Preview: the print area against a grey background, page borders in blue (solid where a break was inserted) and the page number. */
function drawPageBreakPreview(o: DrawOptions, rectOf: (r: Rect) => { x: number; y: number; w: number; h: number }): void {
  const { ctx, doc, layout: l, viewport: v } = o;
  const version = doc.getVersion();
  if (!pageCache || pageCache.version !== version || pageCache.sheetId !== doc.activeSheetId) {
    pageCache = { version, sheetId: doc.activeSheetId, pages: layoutPrint(doc, 'sheet').pages };
  }
  const pages = pageCache.pages;
  const pr = doc.sheet.print;
  ctx.save();
  // grey outside the pages
  ctx.beginPath();
  ctx.rect(l.headerW, l.headerH, v.width, v.height);
  const rects = pages.map((pg) => {
    const rows = pg.rows.filter((r) => !(pr.titleRows && pg.number > 1 && r >= pr.titleRows.r1 && r <= pr.titleRows.r2 && pg.area.r1 > pr.titleRows.r2));
    const cols = pg.cols;
    return { pg, rect: { r1: Math.min(...rows), r2: Math.max(...rows), c1: Math.min(...cols), c2: Math.max(...cols) } };
  });
  for (const { rect } of rects) {
    const rc = rectOf(rect);
    ctx.rect(rc.x, rc.y, rc.w, rc.h);
  }
  ctx.fillStyle = 'rgba(128,128,128,0.28)';
  ctx.fill('evenodd');
  ctx.font = `bold ${Math.max(18, 48 * l.zoom)}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { pg, rect } of rects) {
    const rc = rectOf(rect);
    // blue border: solid next to a manual break, dashed elsewhere
    const manualBottom = pr.rowBreaks.includes(rect.r2);
    const manualRight = pr.colBreaks.includes(rect.c2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#2f6fd1';
    ctx.setLineDash(manualBottom ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(rc.x, rc.y + rc.h);
    ctx.lineTo(rc.x + rc.w, rc.y + rc.h);
    ctx.stroke();
    ctx.setLineDash(manualRight ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(rc.x + rc.w, rc.y);
    ctx.lineTo(rc.x + rc.w, rc.y + rc.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeRect(rc.x, rc.y, 0, 0);
    ctx.fillStyle = 'rgba(100,100,100,0.35)';
    // the label sits in the part of the page that is on screen
    const vx1 = Math.max(rc.x, l.headerW);
    const vx2 = Math.min(rc.x + rc.w, v.width);
    const vy1 = Math.max(rc.y, l.headerH);
    const vy2 = Math.min(rc.y + rc.h, v.height);
    if (vx2 > vx1 && vy2 > vy1) ctx.fillText(t('Página {n}', { n: pg.number }), (vx1 + vx2) / 2, (vy1 + vy2) / 2);
  }
  ctx.restore();
}

/** Auditing arrows: a dot on the source, a line and a head on the formula. Red when an error travels along it; dashed to another sheet. */
function drawTraceArrows(o: DrawOptions, rectOf: (r: Rect) => { x: number; y: number; w: number; h: number }, visible: (r: Rect) => boolean): void {
  const { ctx, doc } = o;
  const arrows = doc.arrows;
  if (!arrows.length) return;
  const here = doc.activeSheetId;
  const mid = (rc: { x: number; y: number; w: number; h: number }) => ({ x: rc.x + rc.w / 2, y: rc.y + rc.h / 2 });
  ctx.save();
  ctx.lineWidth = 1.5;
  for (const a of arrows) {
    const colour = a.error ? '#c42b1c' : '#1f4fbf';
    const toRect: Rect = { r1: a.to.row, c1: a.to.col, r2: a.to.row, c2: a.to.col };
    const fromHere = a.from.sheetId === here;
    const toHere = a.to.sheetId === here;
    if (!fromHere && !toHere) continue;
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.setLineDash([]);
    let p0: { x: number; y: number };
    let p1: { x: number; y: number };
    if (fromHere && toHere) {
      const src = a.from.rect;
      if ((src.r1 !== src.r2 || src.c1 !== src.c2) && visible(src)) {
        const rr = rectOf(src);
        ctx.strokeRect(rr.x + 1, rr.y + 1, rr.w - 2, rr.h - 2);
      }
      p0 = mid(rectOf({ r1: src.r1, c1: src.c1, r2: src.r1, c2: src.c1 }));
      p1 = mid(rectOf(toRect));
    } else if (toHere) {
      // the source is on another sheet: a small sheet mark to the left of the cell, joined by a dashed line
      const rc = rectOf(toRect);
      p1 = mid(rc);
      p0 = { x: rc.x - 26, y: rc.y + rc.h / 2 - 14 };
      ctx.strokeStyle = '#222';
      ctx.fillStyle = '#222';
      ctx.strokeRect(p0.x - 6, p0.y - 5, 12, 10);
      ctx.fillRect(p0.x - 6, p0.y - 5, 12, 3);
      ctx.setLineDash([4, 3]);
    } else {
      const rc = rectOf({ r1: a.from.rect.r1, c1: a.from.rect.c1, r2: a.from.rect.r1, c2: a.from.rect.c1 });
      p0 = mid(rc);
      p1 = { x: rc.x + rc.w + 26, y: rc.y + rc.h / 2 + 14 };
      ctx.strokeStyle = '#222';
      ctx.fillStyle = '#222';
      ctx.setLineDash([4, 3]);
    }
    const go = a.kind === 'prec' ? { sheetId: a.from.sheetId, row: a.from.rect.r1, col: a.from.rect.c1 } : { sheetId: a.to.sheetId, row: a.to.row, col: a.to.col };
    doc.arrowSegs.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y, go });
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    const end = { x: p1.x - (dx / len) * 6, y: p1.y - (dy / len) * 6 };
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(p0.x, p0.y, 3, 0, Math.PI * 2);
    ctx.fill();
    const ang = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(end.x + Math.cos(ang) * 6, end.y + Math.sin(ang) * 6);
    ctx.lineTo(end.x + Math.cos(ang + 2.6) * 7, end.y + Math.sin(ang + 2.6) * 7);
    ctx.lineTo(end.x + Math.cos(ang - 2.6) * 7, end.y + Math.sin(ang - 2.6) * 7);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
