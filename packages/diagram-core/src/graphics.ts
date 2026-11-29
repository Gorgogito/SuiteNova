import { boundsOf } from './geometry';
import { visibleShapes } from './layers';
import { defaultFont, defaultStyle, type DataGraphic, type Font, type Page, type Shape, type Style } from './model';
import { numberOf } from './values';

/*
 * Data graphics: what the data of the shapes looks like on the drawing. A graphic names a field; every shape that has it
 * shows it as a text, a bar or an icon beside it, or is painted by its value. Nothing of this is kept in the shapes:
 * it is worked out when the page is drawn, from small ordinary shapes, so that every export draws it the same way.
 */

/** Light colours, so that the dark text of a shape can still be read on them. */
export const VALUE_COLORS = ['#cfe2f3', '#fce5cd', '#d9ead3', '#ead1dc', '#fff2cc', '#d9d2e9', '#f4cccc', '#d0e0e3'];
/** Low, middle and high. */
export const BAND_COLORS = ['#f4cccc', '#fff2cc', '#d9ead3'];
const ICON_COLORS = ['#d13438', '#f7a30b', '#107c10'];

export const MARK_WIDTH = 120;
const MAX_LABEL = 40;
const ROW = 18;
const GAP = 4;

const fold = (s: string): string => s.trim().toLowerCase();
export const fieldValueOf = (s: Shape, field: string): string | undefined => s.data?.find((d) => fold(d.name) === fold(field))?.value;

/** The shapes a graphic can speak of. */
const subjects = (page: Page): Shape[] => page.shapes.filter((s) => !s.container && !s.deco && s.data?.length);

/** The least and the greatest number a field has on the page. */
export function rangeOf(page: Page, field: string): { min: number; max: number } | null {
  const all = subjects(page)
    .map((s) => numberOf(fieldValueOf(s, field) ?? ''))
    .filter((n): n is number => n !== null);
  return all.length ? { min: Math.min(...all), max: Math.max(...all) } : null;
}

/** Where the middle band starts and ends: as said, or in thirds of what the page has. */
export function bandsOf(page: Page, g: DataGraphic): { low: number; high: number } {
  const r = rangeOf(page, g.field) ?? { min: 0, max: 100 };
  const third = (r.max - r.min) / 3;
  const low = g.low ?? r.min + third;
  return { low, high: Math.max(low, g.high ?? r.min + 2 * third) };
}

/** 0 for low (bad), 1 for middle, 2 for high (good); the other way round when less is better. */
function bandOf(g: DataGraphic, { low, high }: Scale['bands'], value: string): number | null {
  if (value === 'Sí' || value === 'No') return (value === 'Sí') !== !!g.reverse ? 2 : 0;
  const n = numberOf(value);
  if (n === null) return null;
  const band = n < low ? 0 : n < high ? 1 : 2;
  return g.reverse ? 2 - band : band;
}

/** The values of a field painted by value: text values in the order they appear, each with its colour. */
export function colorKey(page: Page, g: DataGraphic): { value: string; label: string; color: string }[] {
  const values = subjects(page)
    .map((s) => fieldValueOf(s, g.field) ?? '')
    .filter((v) => v !== '');
  if (!values.length) return [];
  if (values.every((v) => numberOf(v) !== null) && new Set(values).size > 1) {
    const { low, high } = bandsOf(page, g);
    const show = (n: number) => String(Math.round(n * 100) / 100);
    const colors = g.reverse ? [...BAND_COLORS].reverse() : BAND_COLORS;
    return [
      { value: '0', label: `< ${show(low)}`, color: colors[0]! },
      { value: '1', label: `${show(low)} – ${show(high)}`, color: colors[1]! },
      { value: '2', label: `≥ ${show(high)}`, color: colors[2]! },
    ];
  }
  return [...new Set(values)].map((v, i) => ({ value: v, label: v, color: VALUE_COLORS[i % VALUE_COLORS.length]! }));
}

/** What a graphic needs to know of the whole page, worked out once. */
interface Scale {
  range: { min: number; max: number } | null;
  bands: { low: number; high: number };
  key: ReturnType<typeof colorKey>;
}

const scaleFor = (page: Page, g: DataGraphic): Scale => ({ range: rangeOf(page, g.field), bands: bandsOf(page, g), key: g.kind === 'color' ? colorKey(page, g) : [] });

function colorFor({ key, bands }: Scale, value: string): string | undefined {
  if (key.length === 3 && key[0]!.value === '0' && key[0]!.label.startsWith('<')) {
    const n = numberOf(value);
    if (n === null) return undefined;
    return key[n < bands.low ? 0 : n < bands.high ? 1 : 2]!.color;
  }
  return key.find((k) => k.value === value)?.color;
}

export interface ShapeGraphics {
  /** The shape is painted with this colour. */
  fill?: string;
  /** Small shapes drawn beside it; they are not part of the page. */
  marks: Shape[];
}

const small = (color: string, size = 11, align: Font['align'] = 'left'): Font => ({ ...defaultFont(), size, color, align });

function mark(id: string, stencil: string, x: number, y: number, w: number, h: number, style: Partial<Style>, text = '', font?: Font, rot = 0): Shape {
  return { id, stencil, x, y, w, h, rot, text, style: { ...defaultStyle(), fill: 'none', stroke: 'none', strokeWidth: 1, ...style }, font: font ?? small('#323130'), locked: true };
}

/** One graphic of one shape, with its top left corner at (x, y). */
function drawGraphic(g: DataGraphic, scale: Scale, value: string, x: number, y: number, id: string): Shape[] {
  const full = (g.hideName ? value : `${g.field}: ${value}`).replace(/\s+/g, ' ');
  // one line: the box widens with the text, and what is very long is cut short
  const named = full.length > MAX_LABEL ? `${full.slice(0, MAX_LABEL - 1)}…` : full;
  const wide = Math.max(MARK_WIDTH, named.length * 7 + 24);
  if (g.kind === 'text') return [mark(`${id}t`, 'rect', x, y, wide, ROW - 2, { fill: '#ffffff', stroke: '#8a8886' }, named, small('#201f1e'))];
  if (g.kind === 'bar') {
    const n = numberOf(value);
    if (n === null) return [];
    const r = scale.range!;
    const min = g.min ?? Math.min(0, r.min);
    const max = g.max ?? r.max;
    const part = max > min ? Math.min(1, Math.max(0, (n - min) / (max - min))) : 1;
    const track = MARK_WIDTH;
    return [
      mark(`${id}n`, 'text', x - 4, y - 3, wide + 8, ROW - 3, {}, named, small('#323130', 10)),
      mark(`${id}b`, 'rect', x, y + ROW - 5, track, 7, { fill: '#edebe9' }),
      ...(part > 0 ? [mark(`${id}v`, 'rect', x, y + ROW - 5, Math.max(1, track * part), 7, { fill: '#2b79c2' })] : []),
    ];
  }
  // icons
  const band = bandOf(g, scale.bands, value);
  if (band === null) return [];
  const color = ICON_COLORS[band]!;
  const box = { x, y: y + 2, s: ROW - 6 };
  const icon =
    g.icons === 'arrows'
      ? band === 1
        ? mark(`${id}i`, 'arrowRight', box.x, box.y, box.s, box.s, { fill: color })
        : mark(`${id}i`, 'triangle', box.x, box.y, box.s, box.s, { fill: color }, '', undefined, (band === 2) !== !!g.reverse ? 0 : 180)
      : g.icons === 'checks'
        ? mark(`${id}i`, 'text', box.x - 4, box.y - 4, box.s + 8, box.s + 8, {}, ['✖', '!', '✔'][band]!, { ...small(color, 14, 'center'), bold: true })
        : mark(`${id}i`, 'ellipse', box.x, box.y, box.s, box.s, { fill: color });
  return [icon, mark(`${id}l`, 'text', x + box.s + 2, y - 1, wide - box.s, ROW, {}, named, small('#323130'))];
}

const worked = new WeakMap<Page, Map<string, ShapeGraphics>>();

/** What the data graphics of a page add to each shape that has the fields they name. */
export function graphicsOf(page: Page): Map<string, ShapeGraphics> {
  const done = worked.get(page);
  if (done) return done;
  const out = new Map<string, ShapeGraphics>();
  worked.set(page, out);
  const list = page.graphics ?? [];
  if (!list.length) return out;
  const scales = list.map((g) => scaleFor(page, g));
  for (const s of subjects(page)) {
    const entry: ShapeGraphics = { marks: [] };
    const b = boundsOf(s);
    let y = b.y;
    list.forEach((g, i) => {
      const value = fieldValueOf(s, g.field);
      if (value === undefined || value === '') return;
      if (g.kind === 'color') {
        entry.fill = colorFor(scales[i]!, value) ?? entry.fill;
        return;
      }
      const drawn = drawGraphic(g, scales[i]!, value, b.x + b.w + GAP, y, `${s.id}~${i}`);
      if (!drawn.length) return;
      entry.marks.push(...drawn.map((m) => (s.layer ? { ...m, layer: s.layer } : m)));
      y += g.kind === 'bar' ? ROW + 6 : ROW;
    });
    if (entry.fill || entry.marks.length) out.set(s.id, entry);
  }
  return out;
}

const coats = new WeakMap<Shape, Shape>();

/** A shape as the graphics paint it; the same object while neither changes, so that it is not drawn again. */
export function painted(s: Shape, g: ShapeGraphics | undefined): Shape {
  if (!g?.fill) return s;
  const last = coats.get(s);
  if (last?.style.fill === g.fill) return last;
  const { gradient: _g, ...style } = s.style;
  const next = { ...s, style: { ...style, fill: g.fill } };
  coats.set(s, next);
  return next;
}

/** The shapes of a page that show, as they are drawn, and the marks of their data graphics. */
export function drawnShapes(page: Page): { shapes: Shape[]; marks: Shape[] } {
  const visible = visibleShapes(page);
  if (!page.graphics?.length) return { shapes: visible, marks: [] };
  const all = graphicsOf(page);
  return { shapes: visible.map((s) => painted(s, all.get(s.id))), marks: visible.flatMap((s) => all.get(s.id)?.marks ?? []) };
}

/** The shapes of a legend for the colours of a graphic, with its top left corner at (x, y); a group of the page. */
export function legendShapes(page: Page, g: DataGraphic, x: number, y: number, group: string): Shape[] {
  const key = colorKey(page, g);
  if (!key.length) return [];
  const w = 170;
  const make = (stencil: string, dx: number, dy: number, mw: number, mh: number, style: Partial<Style>, text: string, font: Font, n: string): Shape => ({ ...mark(`${group}-${n}`, stencil, x + dx, y + dy, mw, mh, style, text, font), locked: false, group, deco: 'legend' });
  return [
    make('rect', 0, 0, w, 28 + key.length * 22, { fill: '#ffffff', stroke: '#8a8886' }, '', small('#201f1e'), 'box'),
    make('text', 6, 3, w - 12, 20, {}, g.field, { ...small('#201f1e', 12), bold: true }, 'title'),
    ...key.flatMap((k, i) => [
      make('rect', 10, 28 + i * 22, 16, 14, { fill: k.color, stroke: '#8a8886' }, '', small('#201f1e'), `c${i}`),
      make('text', 30, 25 + i * 22, w - 36, 20, {}, k.label, small('#201f1e'), `t${i}`),
    ]),
  ];
}
