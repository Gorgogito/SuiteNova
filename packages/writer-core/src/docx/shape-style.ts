/**
 * The theme style of a shape (`wps:style`): where Word takes the outline, the fill and the text colour of a shape from
 * when the shape does not say them itself. It is kept and written back.
 */
import { modColor, parseHex, themeColor, toHex, type DocTheme, type Rgb, type SchemeSlot } from '@suitenova/theme-core';
import { attrOf, esc, findKid, kidsOf, tagOf, type XNode } from './xml';

export interface StyleRef {
  idx: string;
  color: { tag: 'schemeClr' | 'srgbClr'; val: string; mods: [string, string][] } | null;
}

export interface ShapeStyle {
  ln?: StyleRef;
  fill?: StyleRef;
  effect?: StyleRef;
  font?: StyleRef;
  /** What the shape took from the style: while it stays, it is not written over it. */
  base: { fill: string | null; stroke: string | null; strokeWidth: number | null };
}

const PARTS = [['lnRef', 'ln'], ['fillRef', 'fill'], ['effectRef', 'effect'], ['fontRef', 'font']] as const;

/** DrawingML `shade` and `tint` work on linear light. */
function linear(color: string, share: number, towards: 0 | 1): string {
  const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  return toHex(parseHex(color).map((c) => Math.round(toSrgb(towards + (toLin(c / 255) - towards) * share) * 255)) as Rgb);
}

/** The colour of a `solidFill` or of a reference, as `#rrggbb`. */
export function dmlColor(holder: XNode | undefined, theme: DocTheme | undefined): string | null {
  const node = holder && kidsOf(holder).find((k) => tagOf(k) === 'srgbClr' || tagOf(k) === 'schemeClr');
  return node ? resolveColor(refColor(node), theme) : null;
}

const refColor = (node: XNode): NonNullable<StyleRef['color']> => ({
  tag: tagOf(node) as 'schemeClr' | 'srgbClr',
  val: attrOf(node, 'val') ?? '',
  mods: kidsOf(node).map((m) => [tagOf(m), attrOf(m, 'val') ?? '']),
});

export function resolveColor(c: StyleRef['color'], theme: DocTheme | undefined): string | null {
  if (!c) return null;
  let out: string;
  if (c.tag === 'srgbClr') {
    if (!/^[0-9a-f]{6}$/i.test(c.val)) return null;
    out = '#' + c.val.toLowerCase();
  } else {
    if (!theme || c.val === 'phClr') return null;
    out = themeColor(theme, c.val as SchemeSlot);
    if (!out) return null;
  }
  for (const [name, raw] of c.mods) {
    const v = Number(raw) / 100000;
    if (!Number.isFinite(v)) continue;
    if (name === 'lumMod') out = modColor(out, { lumMod: v });
    else if (name === 'lumOff') out = modColor(out, { lumOff: v });
    else if (name === 'satMod') out = modColor(out, { satMod: v });
    else if (name === 'shade') out = linear(out, v, 0);
    else if (name === 'tint') out = linear(out, v, 1);
  }
  return out.toLowerCase();
}

export function readShapeStyle(style: XNode | undefined): Omit<ShapeStyle, 'base'> | null {
  if (!style) return null;
  const out: Omit<ShapeStyle, 'base'> = {};
  for (const [tag, key] of PARTS) {
    const node = findKid(style, tag);
    if (!node) continue;
    const color = kidsOf(node).find((k) => tagOf(k) === 'srgbClr' || tagOf(k) === 'schemeClr');
    out[key] = { idx: attrOf(node, 'idx') ?? '0', color: color ? refColor(color) : null };
  }
  return out;
}

export function shapeStyleXml(s: ShapeStyle): string {
  const color = (c: StyleRef['color']) => (c ? `<a:${c.tag} val="${esc(c.val)}">${c.mods.map(([n, v]) => `<a:${n}${v ? ` val="${esc(v)}"` : ''}/>`).join('')}</a:${c.tag}>` : '');
  const refs = PARTS.map(([tag, key]) => (s[key] ? `<a:${tag} idx="${esc(s[key]!.idx)}">${color(s[key]!.color)}</a:${tag}>` : '')).join('');
  return refs ? `<wps:style>${refs}</wps:style>` : '';
}
