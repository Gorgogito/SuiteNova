// Efectos de texto de Word 2010 (`w14:glow`, `shadow`, `reflection`, `textOutline`, `textFill`…): se guardan como vienen en el archivo y de
// ellos sale el CSS con que se ven. Los que ofrece la cinta se escriben con el mismo marcado.
import { resolveRef, type DocTheme } from '@suitenova/theme-core';
import { w14Fx, type WordArtFx } from '@suitenova/wordart-core';
import { attrOf, esc, findKid, findKids, kidsOf, parseXml, tagOf, type XNode } from './xml';

export interface TextFx {
  /** The `w14` elements of the run, in schema order, as XML. */
  xml: string;
  css: string;
}

const ORDER = ['glow', 'shadow', 'reflection', 'textOutline', 'textFill', 'scene3d', 'props3d'];

/** Whether an element of a `w:rPr` (read without prefixes) is a Word 2010 effect: `shadow` is both, told apart by what it says. */
export const isW14 = (n: XNode): boolean => {
  const tag = tagOf(n);
  if (tag === 'shadow') return attrOf(n, 'blurRad') !== undefined || kidsOf(n).length > 0;
  return ORDER.includes(tag);
};

/** The element written again with the `w14` prefix it had. */
function w14Xml(n: XNode): string {
  const attrs = Object.entries((n[':@'] ?? {}) as Record<string, string>).map(([k, v]) => ` w14:${k.replace(/^@_/, '')}="${esc(String(v))}"`).join('');
  const kids = kidsOf(n).map(w14Xml).join('');
  return kids ? `<w14:${tagOf(n)}${attrs}>${kids}</w14:${tagOf(n)}>` : `<w14:${tagOf(n)}${attrs}/>`;
}

const EMU_PT = 12700;
const num = (v: string | undefined, or = 0): number => (v === undefined || !Number.isFinite(Number(v)) ? or : Number(v));
const pt = (emu: string | undefined): number => Math.round((num(emu) / EMU_PT) * 100) / 100;

/** The colour of a fill or effect (`srgbClr` or `schemeClr`, with its transparency) as CSS. */
function colorCss(n: XNode | undefined, theme: DocTheme | undefined, fallback: string): string {
  const c = n && (findKid(n, 'srgbClr') ?? findKid(n, 'schemeClr'));
  if (!c) return fallback;
  let hex = tagOf(c) === 'srgbClr' ? '#' + (attrOf(c, 'val') ?? '000000') : fallback;
  if (tagOf(c) === 'schemeClr' && theme) {
    let v = resolveRef(theme, { slot: attrOf(c, 'val') } as Parameters<typeof resolveRef>[1]) || fallback;
    const mod = findKid(c, 'lumMod');
    const off = findKid(c, 'lumOff');
    if (mod && /^#[0-9a-f]{6}$/i.test(v)) {
      const m = num(attrOf(mod, 'val'), 100000) / 100000, o = num(off && attrOf(off, 'val')) / 100000;
      const k = parseInt(v.slice(1), 16);
      v = '#' + [16, 8, 0].map((s) => Math.max(0, Math.min(255, Math.round(((k >> s) & 255) * m + 255 * o))).toString(16).padStart(2, '0')).join('');
    }
    hex = v;
  }
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return fallback;
  const alpha = findKid(c, 'alpha');
  // in these effects `alpha` is how transparent the colour is
  if (!alpha) return hex;
  const a = 1 - num(attrOf(alpha, 'val')) / 100000;
  const k = parseInt(hex.slice(1), 16);
  return `rgba(${(k >> 16) & 255},${(k >> 8) & 255},${k & 255},${Math.round(a * 100) / 100})`;
}

function fxCss(nodes: XNode[], theme: DocTheme | undefined): string {
  const css: string[] = [];
  const shadows: string[] = [];
  const one = (tag: string) => nodes.find((n) => tagOf(n) === tag);
  const glow = one('glow');
  if (glow) {
    const color = colorCss(glow, theme, '#ffc000');
    const r = pt(attrOf(glow, 'rad'));
    shadows.push(`0 0 ${r / 2}pt ${color}`, `0 0 ${r}pt ${color}`);
  }
  const shadow = one('shadow');
  if (shadow) {
    const dist = pt(attrOf(shadow, 'dist'));
    const dir = (num(attrOf(shadow, 'dir')) / 60000) * (Math.PI / 180);
    shadows.push(`${Math.round(Math.cos(dir) * dist * 100) / 100}pt ${Math.round(Math.sin(dir) * dist * 100) / 100}pt ${pt(attrOf(shadow, 'blurRad'))}pt ${colorCss(shadow, theme, 'rgba(0,0,0,.4)')}`);
  }
  if (shadows.length) css.push(`text-shadow:${shadows.join(',')}`);
  const reflection = one('reflection');
  if (reflection) {
    const alpha = num(attrOf(reflection, 'stA'), 50000) / 100000;
    // only a box of its own is reflected
    css.push('display:inline-block', `-webkit-box-reflect:below ${pt(attrOf(reflection, 'dist')) - 4}pt linear-gradient(transparent 45%,rgba(0,0,0,${alpha}))`);
  }
  const outline = one('textOutline');
  if (outline && !findKid(outline, 'noFill')) css.push(`-webkit-text-stroke:${Math.max(0.25, pt(attrOf(outline, 'w')) || 0.75)}pt ${colorCss(findKid(outline, 'solidFill'), theme, '#000000')}`);
  const fill = one('textFill');
  if (fill) {
    const solid = findKid(fill, 'solidFill');
    const grad = findKid(fill, 'gradFill');
    if (findKid(fill, 'noFill')) css.push('-webkit-text-fill-color:transparent');
    else if (solid) css.push(`-webkit-text-fill-color:${colorCss(solid, theme, '#000000')}`);
    else if (grad) {
      const stops = findKids(findKid(grad, 'gsLst'), 'gs').map((g) => `${colorCss(g, theme, '#000000')} ${num(attrOf(g, 'pos')) / 1000}%`);
      const lin = findKid(grad, 'lin');
      if (stops.length >= 2) css.push(`background-image:linear-gradient(${num(lin && attrOf(lin, 'ang'), 5400000) / 60000 + 90}deg,${stops.join(',')})`, '-webkit-background-clip:text', '-webkit-text-fill-color:transparent');
    }
  }
  return css.join(';');
}

/** The effects among the children of a `w:rPr`, or null when it has none. */
export function textFxOfNodes(kids: XNode[], theme?: DocTheme): TextFx | null {
  const nodes = kids.filter(isW14).sort((a, b) => ORDER.indexOf(tagOf(a)) - ORDER.indexOf(tagOf(b)));
  return nodes.length ? { xml: nodes.map(w14Xml).join(''), css: fxCss(nodes, theme) } : null;
}

export function textFxFromXml(xml: string, theme?: DocTheme): TextFx | null {
  const root = parseXml(`<r>${xml}</r>`)[0];
  return root ? textFxOfNodes(kidsOf(root), theme) : null;
}

/** An effect chosen in the ribbon: the parts of the shared WordArt style it uses; the letters keep their colour unless it gives a fill. */
export function textFxOf(fx: Partial<WordArtFx>, theme?: DocTheme): TextFx | null {
  const xml = w14Fx({ fill: { type: 'none' }, ...fx });
  return textFxFromXml(fx.fill ? xml : xml.replace(/<w14:textFill>.*<\/w14:textFill>/, ''), theme);
}
