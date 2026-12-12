/** Layout of a picture, shape or graphic (position and text wrapping), as the «Layout» dialog of Word shows it. */
import { keptAnchor, newAnchorKey, type Anchor, type AnchorAxis } from '@suitenova/writer-core';

export type LayoutWrap = 'inline' | 'square' | 'tight' | 'through' | 'topAndBottom' | 'behind' | 'front';

export interface LayoutAxis {
  /** By alignment (left, centre…) or at a distance. */
  aligned: boolean;
  align: string;
  cm: number;
  rel: string;
}

export interface ObjectLayout {
  wrap: LayoutWrap;
  side: string;
  h: LayoutAxis;
  v: LayoutAxis;
  /** Distance to the text in cm: top, bottom, left, right. */
  dist: [number, number, number, number];
}

const EMU_CM = 360000;
const EMU_PX = 9525;
const cm = (emu: number): number => Math.round((emu / EMU_CM) * 100) / 100;

export const WRAP_LABELS: [LayoutWrap, string][] = [
  ['inline', 'En línea con el texto'],
  ['square', 'Cuadrado'],
  ['tight', 'Estrecho'],
  ['through', 'Transparente'],
  ['topAndBottom', 'Arriba y abajo'],
  ['behind', 'Detrás del texto'],
  ['front', 'Delante del texto'],
];
export const SIDE_LABELS: [string, string][] = [['bothSides', 'Ambos lados'], ['left', 'Solo a la izquierda'], ['right', 'Solo a la derecha'], ['largest', 'El lado más ancho']];
export const H_ALIGNS: [string, string][] = [['left', 'Izquierda'], ['center', 'Centrada'], ['right', 'Derecha']];
export const V_ALIGNS: [string, string][] = [['top', 'Arriba'], ['center', 'En el centro'], ['bottom', 'Abajo']];
export const H_RELS: [string, string][] = [['column', 'Columna'], ['margin', 'Margen'], ['page', 'Página']];
export const V_RELS: [string, string][] = [['paragraph', 'Párrafo'], ['margin', 'Margen'], ['page', 'Página']];

const readAxis = (a: AnchorAxis): LayoutAxis => ({ aligned: !!a.align, align: a.align ?? '', cm: cm(a.offset ?? 0), rel: a.rel });

/** The current layout of a node, whether it comes from Word or was set here. */
export function layoutOf(attrs: Record<string, any>): ObjectLayout {
  const a = keptAnchor(attrs);
  if (a) {
    const wrap: LayoutWrap = a.wrap === 'none' ? (a.behind ? 'behind' : 'front') : a.wrap;
    return { wrap, side: a.side ?? 'bothSides', h: readAxis(a.h), v: readAxis(a.v), dist: a.dist.map(cm) as ObjectLayout['dist'] };
  }
  const w = (attrs.wrap ?? 'inline') as string;
  const wrap: LayoutWrap = w === 'left' || w === 'right' ? 'square' : w === 'top' || w === 'topBottom' ? 'topAndBottom' : w === 'front' || w === 'behind' ? w : 'inline';
  const free = w === 'front' || w === 'behind';
  const align = w === 'right' ? 'right' : w === 'top' || w === 'topBottom' ? 'center' : 'left';
  return {
    wrap,
    side: 'bothSides',
    h: { aligned: !free, align, cm: free ? cm(Number(attrs.x ?? 0) * EMU_PX) : 0, rel: 'column' },
    v: { aligned: false, align: '', cm: free ? cm(Number(attrs.y ?? 0) * EMU_PX) : 0, rel: 'paragraph' },
    dist: [0, 0, cm(114300), cm(114300)],
  };
}

const writeAxis = (a: LayoutAxis, canAlign: boolean): AnchorAxis => (a.aligned && canAlign && a.align ? { rel: a.rel, align: a.align } : { rel: a.rel, offset: Math.round(a.cm * EMU_CM) });

/** The attributes that give a node of type `type` this layout. */
export function layoutAttrs(type: string, layout: ObjectLayout, attrs: Record<string, any>): Record<string, unknown> {
  const picture = type === 'image';
  if (layout.wrap === 'inline') return { wrap: picture ? null : 'inline', x: 0, y: 0, anchor: null };
  const free = layout.wrap === 'front' || layout.wrap === 'behind';
  const wrap = free ? layout.wrap : layout.wrap === 'topAndBottom' ? (picture ? 'top' : 'topBottom') : layout.h.aligned && layout.h.align === 'right' ? 'right' : 'left';
  const old = (attrs.anchor ?? null) as Anchor | null;
  const anchorWrap = free ? 'none' : (layout.wrap as Anchor['wrap']);
  const anchor: Anchor = {
    h: writeAxis(layout.h, true),
    // Word does not align to a paragraph vertically: there it is always a distance
    v: writeAxis(layout.v, layout.v.rel !== 'paragraph'),
    wrap: anchorWrap,
    behind: layout.wrap === 'behind',
    dist: layout.dist.map((d) => Math.max(0, Math.round(d * EMU_CM))) as Anchor['dist'],
    z: old?.z ?? 251658240,
    overlap: old?.overlap ?? true,
    inCell: old?.inCell ?? true,
    locked: old?.locked ?? false,
    ...(anchorWrap === 'square' || anchorWrap === 'tight' || anchorWrap === 'through' ? { side: layout.side } : {}),
    ...(old?.poly && (anchorWrap === 'tight' || anchorWrap === 'through') ? { poly: old.poly } : {}),
    key: newAnchorKey(),
    base: { wrap, x: 0, y: 0 },
  };
  return { wrap, x: 0, y: 0, anchor };
}

/** The nine places of Word's «Position» gallery: square wrapping, against the margins. */
export const PAGE_POSITIONS: { id: string; label: string; h: string; v: string }[] = (
  [
    ['top', 'arriba'],
    ['center', 'en el centro'],
    ['bottom', 'abajo'],
  ] as const
).flatMap(([v, vl]) =>
  (
    [
      ['left', 'a la izquierda'],
      ['center', 'centrada'],
      ['right', 'a la derecha'],
    ] as const
  ).map(([h, hl]) => ({ id: `${v}-${h}`, label: `En la página: ${vl}, ${hl}`, h, v })),
);

export function positionLayout(h: string, v: string, current: ObjectLayout): ObjectLayout {
  return { ...current, wrap: current.wrap === 'inline' ? 'square' : current.wrap, h: { aligned: true, align: h, cm: 0, rel: 'margin' }, v: { aligned: true, align: v, cm: 0, rel: 'margin' } };
}
