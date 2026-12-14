// Formato de párrafo y de carácter de Word que comparten la pantalla y el archivo: bordes por lado, tramas, capitular y efectos de letra.
import { singleLine } from './line-metrics';

export type BorderStyle = 'single' | 'thick' | 'double' | 'dotted' | 'dashed' | 'dotDash' | 'dotDotDash' | 'triple' | 'wave';
export const BORDER_STYLES: BorderStyle[] = ['single', 'thick', 'double', 'dotted', 'dashed', 'dotDash', 'dotDotDash', 'triple', 'wave'];

/** One line of a border. `width` and `space` (distance to the text) are points; `color` null is Word's «automatic». */
export interface BorderSide {
  style: BorderStyle;
  width: number;
  color: string | null;
  space: number;
}

export const SIDES = ['top', 'left', 'bottom', 'right', 'between'] as const;
export type Side = (typeof SIDES)[number];
/** The borders of a paragraph. `between` is drawn between consecutive paragraphs with the same borders. */
export type ParaBorders = Partial<Record<Side, BorderSide>>;

/** The borders as the current shape, also from the old one (`{ width, color, space, sides: 'bottom', style }`) saved documents may hold. */
export function bordersOf(value: unknown): ParaBorders | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (SIDES.some((s) => v[s])) return v as ParaBorders;
  if (v.width === undefined && v.color === undefined && v.sides === undefined) return null;
  const line: BorderSide = { style: (v.style as BorderStyle) ?? 'single', width: (v.width as number) ?? 0.5, color: (v.color as string) ?? null, space: (v.space as number) ?? 1 };
  return v.sides === 'bottom' ? { bottom: line } : { top: line, left: line, bottom: line, right: line };
}

const CSS_STYLE: Record<BorderStyle, string> = { single: 'solid', thick: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed', dotDash: 'dashed', dotDotDash: 'dotted', triple: 'double', wave: 'dashed' };

/** `border-width style colour` of a line; a double line needs room for its two strokes. */
export function borderLineCss(line: BorderSide): string {
  const width = line.style === 'double' ? line.width * 3 : line.style === 'triple' ? line.width * 5 : line.width;
  return `${width}pt ${CSS_STYLE[line.style] ?? 'solid'} ${line.color ?? 'currentColor'}`;
}

/** CSS of the borders of a paragraph; as in Word, the side lines stand outside the text, which keeps its width. */
export function borderCss(value: unknown, indentLeft = 0, indentRight = 0): string[] {
  const b = bordersOf(value);
  if (!b) return [];
  const css: string[] = [];
  for (const side of ['top', 'left', 'bottom', 'right'] as const) {
    const line = b[side];
    if (!line) continue;
    css.push(`border-${side}:${borderLineCss(line)}`, `padding-${side}:${line.space}pt`);
  }
  if (b.left) css.push(`margin-left:${indentLeft - b.left.space - b.left.width}pt`);
  if (b.right) css.push(`margin-right:${indentRight - b.right.space - b.right.width}pt`);
  return css;
}

/** A shading pattern of Word (`pct25`, `horzStripe`…) drawn over the fill. */
export interface ShadePattern {
  val: string;
  color: string | null;
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (top: string, under: string, part: number): string => {
  const a = rgb(top), b = rgb(under);
  return '#' + a.map((v, i) => Math.round(v * part + b[i]! * (1 - part)).toString(16).padStart(2, '0')).join('');
};

const STRIPES: Record<string, number> = { horzStripe: 0, vertStripe: 90, diagStripe: 135, reverseDiagStripe: 45, thinHorzStripe: 0, thinVertStripe: 90, thinDiagStripe: 135, thinReverseDiagStripe: 45 };

/** CSS of a paragraph's shading: its fill and, over it, its pattern. */
export function shadeCss(fill: string | null | undefined, pattern: ShadePattern | null | undefined): string[] {
  const color = pattern?.color ?? '#000000';
  if (pattern) {
    if (pattern.val === 'solid') return [`background-color:${color}`];
    const pct = /^pct(\d+)$/.exec(pattern.val);
    if (pct) return [`background-color:${mix(color, fill ?? '#ffffff', Number(pct[1]) / 100)}`];
    const angle = STRIPES[pattern.val];
    const stripes = (deg: number) => `repeating-linear-gradient(${deg}deg,${color} 0 1px,transparent 1px ${pattern.val.startsWith('thin') ? 4 : 6}px)`;
    const image = angle !== undefined ? stripes(angle) : /Cross$/i.test(pattern.val) ? `${stripes(pattern.val.toLowerCase().includes('diag') ? 45 : 0)},${stripes(pattern.val.toLowerCase().includes('diag') ? 135 : 90)}` : null;
    return [...(fill ? [`background-color:${fill}`] : []), ...(image ? [`background-image:${image}`] : [])];
  }
  return fill ? [`background-color:${fill}`] : [];
}

/** A dropped capital: the first `chars` letters of the paragraph, `lines` lines high, in the text or in the margin. */
export interface DropCap {
  type: 'drop' | 'margin';
  lines: number;
  chars: number;
  /** Distance to the text, points. */
  space: number;
  /** Size of the letter, height of its frame and how much its baseline is lowered or raised, all in points (as Word writes them). */
  size: number;
  line: number;
  position: number;
  /** Font of the letter when it is not the one of the text. */
  font?: string | null;
}

/** Height of the letters of the usual fonts, as a part of their size (what decides how big a dropped capital is). */
const CAP_HEIGHT = 0.64;

/** The sizes Word gives a dropped capital so that it stands on the baseline of the last of its lines. */
export function dropCapMetrics(lines: number, bodySize: number, family: string, lineMultiple: number): { size: number; line: number; position: number } {
  const lineHeight = bodySize * singleLine(family) * lineMultiple;
  return { size: Math.round((bodySize + ((lines - 1) * lineHeight) / CAP_HEIGHT) * 2) / 2, line: Math.round(lines * lineHeight * 20) / 20, position: -Math.max(1, lines - 1) - (lines > 2 ? 2 : 0) };
}

/** Effects of the letters that are only on or off. */
export const TEXT_EFFECTS = ['shadow', 'outline', 'emboss', 'imprint'] as const;
export type TextEffect = (typeof TEXT_EFFECTS)[number];

export const TEXT_EFFECT_CSS: Record<TextEffect, string> = {
  shadow: 'text-shadow:0.06em 0.06em 0.04em rgba(0,0,0,.45)',
  outline: '-webkit-text-stroke:0.025em currentColor;-webkit-text-fill-color:#fff',
  emboss: '-webkit-text-fill-color:#e4e4e4;text-shadow:-1px -1px 0 #fff,1px 1px 0 #6e6e6e',
  imprint: '-webkit-text-fill-color:#d6d6d6;text-shadow:-1px -1px 0 #6e6e6e,1px 1px 0 #fff',
};
