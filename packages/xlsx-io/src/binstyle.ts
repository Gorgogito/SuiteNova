import type { Border, BorderStyle, HAlign, Style, VAlign } from '@suitenova/calc-engine';
import { applyTint, INDEXED_COLORS } from './colors';

/** Border codes of the binary formats (the same in BIFF8 and BIFF12). */
const BORDER: Record<number, BorderStyle> = { 1: 'thin', 2: 'medium', 3: 'dashed', 4: 'dotted', 5: 'thick', 6: 'double', 7: 'hair', 8: 'dashed', 9: 'dashed', 10: 'dashed', 11: 'dashed', 12: 'dashed', 13: 'dashed' };
export const borderOf = (code: number, color: string | undefined): Border | undefined => {
  const style = BORDER[code];
  return style ? (color ? { style, color } : { style }) : undefined;
};

const H: Record<number, HAlign> = { 1: 'left', 2: 'center', 3: 'right', 4: 'fill', 5: 'justify', 6: 'center', 7: 'justify' };
const V: Record<number, VAlign> = { 0: 'top', 1: 'middle', 2: 'bottom', 3: 'top', 4: 'top' };
export const hAlignOf = (code: number): HAlign | undefined => H[code];
export const vAlignOf = (code: number): VAlign | undefined => V[code];

/** A colour of the legacy palette as "#rrggbb"; undefined for automatic or unknown. */
export function indexedColor(i: number, custom?: Map<number, string>): string | undefined {
  if (i >= 64) return undefined;
  const c = custom?.get(i) ?? INDEXED_COLORS[i];
  return c ? '#' + c.toLowerCase() : undefined;
}

/** A BrtColor (8 bytes at `at`): automatic, indexed, RGB or theme with tint. */
export function brtColor(d: DataView, at: number, theme: string[]): string | undefined {
  const type = d.getUint8(at) >> 1;
  const index = d.getUint8(at + 1);
  const tint = d.getInt16(at + 2, true) / 32767;
  let hex: string | undefined;
  if (type === 1) hex = INDEXED_COLORS[index];
  else if (type === 2) hex = [d.getUint8(at + 4), d.getUint8(at + 5), d.getUint8(at + 6)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  else if (type === 3) hex = theme[index];
  if (!hex) return undefined;
  if (tint) hex = applyTint(hex, tint);
  return '#' + hex.toLowerCase();
}

/** Drops the colours that mean "automatic" (black text) so the cell keeps following the defaults. */
export const textColor = (c: string | undefined): string | undefined => (c && c !== '#000000' ? c : undefined);

export const isEmptyStyle = (s: Style): boolean => Object.keys(s).length === 0;
