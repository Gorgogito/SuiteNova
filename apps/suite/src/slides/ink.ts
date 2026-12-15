import { addElements, addStrokes, eraseInk, inkElement, inkShape, inkToShapes, updateSlide, type InkStroke, type SlideElement } from '@suitenova/slides-core';
import type { SlidesCtl } from './ctl';

/* Drawing on the slide with the pens of the Draw tab. */

export const INK_COLORS = [
  { name: 'Negro', value: '#000000' },
  { name: 'Rojo', value: '#e81123' },
  { name: 'Azul', value: '#004f8b' },
  { name: 'Verde', value: '#008c3a' },
  { name: 'Morado', value: '#5b2d90' },
  { name: 'Naranja', value: '#f6630d' },
  { name: 'Blanco', value: '#ffffff' },
  { name: 'Amarillo', value: '#fffc00' },
  { name: 'Verde lima', value: '#00f900' },
  { name: 'Rosa', value: '#ff40ff' },
];
/** tip sizes in millimetres, as PowerPoint offers them */
export const PEN_SIZES = [0.25, 0.35, 0.5, 1, 2, 3.5];
export const HL_SIZES = [2, 4, 6, 8];
export const mmToPt = (mm: number) => (mm / 25.4) * 72;

/** How long after a stroke the next one near it still belongs to the same drawing (ms). */
const JOIN_MS = 1500;
const last = new WeakMap<SlidesCtl, { id: string; slide: string; at: number }>();

/** The stroke the current pen makes with these points. */
export function penStroke(c: SlidesCtl, pts: number[]): InkStroke {
  const hl = c.tool.kind === 'ink' && c.tool.mode === 'hl';
  const pen = hl ? c.pens.hl : c.pens.pen;
  const w = mmToPt(pen.size);
  return { pts: pts.length === 2 ? [...pts, ...pts] : pts, color: pen.color, w: hl ? w / 2 : w, ...(hl ? { h: w, hl: true } : {}) };
}

/** Puts a finished stroke on the slide: as a shape, joined to the drawing just made, or as a new drawing. */
export function addStroke(c: SlidesCtl, stroke: InkStroke, now = Date.now()): void {
  const slideId = c.slide.id;
  if (c.inkToShape && !stroke.hl) {
    const shape = inkShape(stroke);
    if (shape) {
      c.addElement(shape, { select: false });
      last.delete(c);
      return;
    }
  }
  const prev = last.get(c);
  const el = prev && prev.slide === slideId && now - prev.at < JOIN_MS ? c.slide.shapes.find((e) => e.id === prev.id) : undefined;
  if (el?.kind === 'ink' && !el.xfrm?.rot && !el.xfrm?.flipH && !el.xfrm?.flipV && near(el.xfrm!, stroke.pts)) {
    c.apply('Tinta', (d) => updateSlide(d, slideId, (s) => ({ ...s, shapes: s.shapes.map((e) => (e.id === el.id ? addStrokes(el, [stroke]) : e)) })));
    last.set(c, { id: el.id, slide: slideId, at: now });
    return;
  }
  const made = inkElement([stroke]);
  c.apply('Tinta', (d) => addElements(d, slideId, [made]));
  last.set(c, { id: made.id, slide: slideId, at: now });
}

const near = (box: { x: number; y: number; w: number; h: number }, pts: number[], gap = 36): boolean => pts.some((v, i) => i % 2 === 0 && v >= box.x - gap && v <= box.x + box.w + gap && pts[i + 1]! >= box.y - gap && pts[i + 1]! <= box.y + box.h + gap);

/** The stroke eraser at a point: takes the strokes it touches off every drawing of the slide. */
export function eraseAt(c: SlidesCtl, x: number, y: number, radius: number): void {
  const slideId = c.slide.id;
  let changed = false;
  const shapes: SlideElement[] = [];
  for (const el of c.slide.shapes) {
    if (el.kind !== 'ink' || el.hidden || el.locked) {
      shapes.push(el);
      continue;
    }
    const next = eraseInk(el, x, y, radius);
    if (next !== el) changed = true;
    if (next) shapes.push(next);
  }
  if (!changed) return;
  last.delete(c);
  c.apply('Borrar tinta', (d) => updateSlide(d, slideId, (s) => ({ ...s, shapes })), { keepSelection: true });
}

/** «Ink to shape» on the selected drawings. */
export function convertSelectedInk(c: SlidesCtl): boolean {
  const ids = new Set(c.selected.filter((e) => e.kind === 'ink').map((e) => e.id));
  if (!ids.size) return false;
  const made: string[] = [];
  let changed = false;
  const shapes = c.slide.shapes.flatMap((el) => {
    if (!ids.has(el.id) || el.kind !== 'ink') return [el];
    const next = inkToShapes(el);
    if (next[0] !== el) changed = true;
    made.push(...next.map((e) => e.id));
    return next;
  });
  if (!changed) return false;
  const slideId = c.slide.id;
  c.apply('Tinta a forma', (d) => updateSlide(d, slideId, (s) => ({ ...s, shapes })), { selection: made });
  return true;
}
