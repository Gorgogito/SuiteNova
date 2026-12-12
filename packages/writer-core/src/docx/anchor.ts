/**
 * Where a floating object is and how the text goes around it (`wp:anchor`). Nova draws it with `wrap`, `x` and `y`; the
 * rest of the anchor is kept as Word wrote it and written back while the object is not changed, so that a position
 * relative to the page, an alignment or a tight wrap are not lost.
 */
import { attrOf, esc, findKid, kidsOf, tagOf, textOfNode, type XNode } from './xml';

const EMU_PER_PX = 9525;

export interface AnchorAxis {
  rel: string;
  align?: string;
  /** EMU */
  offset?: number;
}

export interface Anchor {
  h: AnchorAxis;
  v: AnchorAxis;
  wrap: 'square' | 'tight' | 'through' | 'topAndBottom' | 'none';
  side?: string;
  behind: boolean;
  /** Distance to the text: top, bottom, left, right (EMU). */
  dist: [number, number, number, number];
  /** Order among the floating objects. */
  z: number;
  overlap: boolean;
  inCell: boolean;
  locked: boolean;
  /** Points of the outline for a tight wrap, in the 0–21600 space of the object. */
  poly?: [number, number][];
  /** Tells the object apart on screen (see the writer's float layout). */
  key: string;
  /** `wrap`, `x` and `y` of the node when the anchor was read: while they stay, the anchor is written as it was. */
  base: { wrap: string | null; x: number; y: number };
}

const flag = (v: string | undefined, fallback = false): boolean => (v === undefined ? fallback : v === '1' || v === 'true');
const int = (v: string | undefined): number => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);

function axis(node: XNode | undefined, fallback: string): AnchorAxis {
  const out: AnchorAxis = { rel: attrOf(node ?? {}, 'relativeFrom') ?? fallback };
  const align = findKid(node ?? {}, 'align');
  const offset = findKid(node ?? {}, 'posOffset');
  if (align) out.align = textOfNode(align).trim();
  else if (offset) out.offset = int(textOfNode(offset).trim());
  return out;
}

const WRAPS = { wrapSquare: 'square', wrapTight: 'tight', wrapThrough: 'through', wrapTopAndBottom: 'topAndBottom', wrapNone: 'none' } as const;

let keys = 0;
const session = Math.random().toString(36).slice(2, 6);
/** A name for the anchor of an object, unique while the program runs. */
export const newAnchorKey = (): string => `a${session}-${++keys}`;

export function parseAnchor(anchor: XNode, base: Anchor['base']): Anchor {
  // the position may come inside an AlternateContent (percentages of Word 2010): the fallback has the plain one
  const child = (name: string): XNode | undefined => {
    const direct = findKid(anchor, name);
    if (direct) return direct;
    for (const alt of kidsOf(anchor)) {
      if (tagOf(alt) !== 'AlternateContent') continue;
      const fb = findKid(alt, 'Fallback');
      const found = fb && findKid(fb, name);
      if (found) return found;
    }
    return undefined;
  };
  const wrapNode = kidsOf(anchor).find((k) => tagOf(k) in WRAPS);
  const wrap = wrapNode ? WRAPS[tagOf(wrapNode) as keyof typeof WRAPS] : 'none';
  const out: Anchor = {
    h: axis(child('positionH'), 'column'),
    v: axis(child('positionV'), 'paragraph'),
    wrap,
    behind: flag(attrOf(anchor, 'behindDoc')),
    dist: [int(attrOf(anchor, 'distT')), int(attrOf(anchor, 'distB')), int(attrOf(anchor, 'distL')), int(attrOf(anchor, 'distR'))],
    z: int(attrOf(anchor, 'relativeHeight')),
    overlap: flag(attrOf(anchor, 'allowOverlap'), true),
    inCell: flag(attrOf(anchor, 'layoutInCell'), true),
    locked: flag(attrOf(anchor, 'locked')),
    key: newAnchorKey(),
    base,
  };
  const side = wrapNode && attrOf(wrapNode, 'wrapText');
  if (side) out.side = side;
  const poly = wrapNode && findKid(wrapNode, 'wrapPolygon');
  if (poly) out.poly = kidsOf(poly).filter((p) => tagOf(p) === 'start' || tagOf(p) === 'lineTo').map((p) => [int(attrOf(p, 'x')), int(attrOf(p, 'y'))]);
  return out;
}

/** The anchor to write for a node, or null when there is none or its wrapping was changed. A dragged object keeps the rest. */
export function keptAnchor(attrs: { anchor?: unknown; wrap?: unknown; x?: unknown; y?: unknown }): Anchor | null {
  const a = attrs.anchor as Anchor | null | undefined;
  if (!a || (attrs.wrap ?? null) !== a.base.wrap) return null;
  const move = (ax: AnchorAxis, px: number): AnchorAxis => (px ? { rel: ax.rel, offset: (ax.offset ?? 0) + Math.round(px * EMU_PER_PX) } : ax);
  return { ...a, h: move(a.h, Number(attrs.x ?? 0) - a.base.x), v: move(a.v, Number(attrs.y ?? 0) - a.base.y) };
}

const axisXml = (tag: 'positionH' | 'positionV', ax: AnchorAxis): string =>
  `<wp:${tag} relativeFrom="${esc(ax.rel)}">${ax.align ? `<wp:align>${esc(ax.align)}</wp:align>` : `<wp:posOffset>${ax.offset ?? 0}</wp:posOffset>`}</wp:${tag}>`;

function wrapXml(a: Anchor): string {
  if (a.wrap === 'none') return '<wp:wrapNone/>';
  if (a.wrap === 'topAndBottom') return '<wp:wrapTopAndBottom/>';
  const side = `wrapText="${esc(a.side ?? 'bothSides')}"`;
  if (a.wrap === 'square') return `<wp:wrapSquare ${side}/>`;
  const tag = a.wrap === 'tight' ? 'wrapTight' : 'wrapThrough';
  const pts = a.poly?.length ? a.poly : ([[0, 0], [0, 21600], [21600, 21600], [21600, 0], [0, 0]] as [number, number][]);
  const poly = `<wp:wrapPolygon edited="0"><wp:start x="${pts[0]![0]}" y="${pts[0]![1]}"/>${pts.slice(1).map(([x, y]) => `<wp:lineTo x="${x}" y="${y}"/>`).join('')}</wp:wrapPolygon>`;
  return `<wp:${tag} ${side}>${poly}</wp:${tag}>`;
}

/** `wp:anchor`: the position comes before the size, and what the object is (`rest`) after the wrapping. */
export function anchorXml(a: Anchor, extent: string, rest: string): string {
  const [t, b, l, r] = a.dist;
  return (
    `<wp:anchor distT="${t}" distB="${b}" distL="${l}" distR="${r}" simplePos="0" relativeHeight="${a.z || 251658240}" behindDoc="${a.behind ? 1 : 0}" locked="${a.locked ? 1 : 0}" layoutInCell="${a.inCell ? 1 : 0}" allowOverlap="${a.overlap ? 1 : 0}">` +
    `<wp:simplePos x="0" y="0"/>${axisXml('positionH', a.h)}${axisXml('positionV', a.v)}${extent}<wp:effectExtent l="0" t="0" r="0" b="0"/>${wrapXml(a)}${rest}</wp:anchor>`
  );
}
