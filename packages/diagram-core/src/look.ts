import { themeCatalog } from '@suitenova/theme-core';
import { defaultFont, defaultStyle, type Connector, type Page, type PageTheme, type QuickColor, type QuickKind, type QuickStyle, type Shape, type Style } from './model';
import { stencilOf } from './stencils';

/*
 * Themes and quick styles. A shape keeps its colours as they are drawn; one that follows a quick style also says which,
 * so that changing the theme of the page can work its colours out again. A format given by hand ends that.
 */

export const QUICK_COLORS: QuickColor[] = ['dk1', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
export const QUICK_KINDS: QuickKind[] = ['outline', 'subtle', 'gradient', 'filled', 'intense'];
/** What a shape without a format of its own follows on a themed page. */
export const THEMED_DEFAULT: QuickStyle = { color: 'accent1', kind: 'subtle' };

const SLOTS = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const;
const DEFAULT_LINE = '#2f4f6f';

/** The themes to choose from: the colour sets Office also uses. */
export function diagramThemes(): PageTheme[] {
  return themeCatalog().map((t) => ({ name: t.colorsName, colors: Object.fromEntries(SLOTS.map((k) => [k, t.colors[k].toLowerCase()])) as PageTheme['colors'], font: defaultFont().family }));
}

const rgb = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
/** `k` parts of the way from one colour to another. */
export const blend = (a: string, b: string, k: number): string => {
  const x = rgb(a);
  const y = rgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('');
};
const light = (c: string): number => {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The text colour of the theme to write on a colour: the light one unless the colour is too pale for it, as Office does. */
const textOn = (theme: PageTheme, fill: string): string => (contrast(light(theme.colors.lt1), light(fill)) >= 2.4 ? theme.colors.lt1 : theme.colors.dk1);

const themeOr = (theme: PageTheme | undefined): PageTheme => theme ?? diagramThemes()[0]!;

/** The line and fill of a quick style with the colours of a theme, and the colour of its text. */
export function quickLook(theme: PageTheme | undefined, q: QuickStyle): { style: Omit<Style, 'opacity' | 'dash'>; text: string } {
  const t = themeOr(theme);
  const c = t.colors[q.color];
  const white = t.colors.lt1;
  const black = '#000000';
  const neutral = q.color === 'dk1';
  switch (q.kind) {
    case 'outline':
      return { style: { fill: white, stroke: c, strokeWidth: 2.25, shadow: false }, text: t.colors.dk1 };
    case 'subtle':
      return { style: { fill: blend(c, white, neutral ? 0.9 : 0.82), stroke: neutral ? blend(c, white, 0.35) : c, strokeWidth: 1.5, shadow: false }, text: t.colors.dk1 };
    case 'gradient': {
      const to = blend(c, white, 0.45);
      return { style: { fill: blend(c, white, 0.88), gradient: { color: to, angle: 90 }, stroke: neutral ? blend(c, white, 0.35) : c, strokeWidth: 1.5, shadow: false }, text: textOn(t, blend(c, white, 0.66)) };
    }
    case 'filled':
      return { style: { fill: c, stroke: blend(c, black, 0.3), strokeWidth: 1.5, shadow: false }, text: textOn(t, c) };
    case 'intense': {
      const fill = blend(c, black, 0.12);
      return { style: { fill, stroke: 'none', strokeWidth: 1.5, shadow: true }, text: textOn(t, fill) };
    }
  }
}

/** The format a shape of a stencil starts with. */
export function stencilStyle(stencil: string): Style {
  return { ...defaultStyle(), ...stencilOf(stencil).style };
}

const same = (a: Style, b: Style) => a.fill === b.fill && a.stroke === b.stroke && a.strokeWidth === b.strokeWidth && a.shadow === b.shadow && !a.gradient && !b.gradient;

/** A shape that was never given colours of its own. */
export const isPlain = (s: Shape): boolean => !s.quick && same(s.style, stencilStyle(s.stencil)) && s.font.color === defaultFont().color;

/**
 * A shape in a quick style. With `keepEmpty`, what has no fill or no line stays so (as when only the theme changes);
 * without it the style is given whole.
 */
export function inQuick(s: Shape, theme: PageTheme | undefined, q: QuickStyle, keepEmpty = false): Shape {
  const look = quickLook(theme, q);
  const { gradient: _g, ...bare } = s.style;
  void _g;
  const style: Style = { ...bare, ...look.style };
  if (keepEmpty && s.style.fill === 'none') {
    style.fill = 'none';
    delete style.gradient;
  }
  if (keepEmpty && s.style.stroke === 'none') style.stroke = 'none';
  // text outside any fill is read on the page, not on the colour of the style
  const text = style.fill === 'none' ? themeOr(theme).colors.dk1 : look.text;
  return { ...s, style, font: { ...s.font, color: text }, quick: q };
}

/** Gives those shapes a quick style. */
export const applyQuickStyle = (page: Page, ids: string[], q: QuickStyle): Page => ({
  ...page,
  shapes: page.shapes.map((s) => (ids.includes(s.id) && !s.locked ? inQuick(s, page.theme, q) : s)),
});

/** The colour of the lines of a theme. */
export const themeLine = (theme: PageTheme | undefined): string => (theme ? blend(theme.colors.accent1, '#000000', 0.25) : DEFAULT_LINE);

/** A new shape as a themed page wants it. */
export function themedShape(s: Shape, theme: PageTheme): Shape {
  const font = s.font.family === defaultFont().family ? { ...s.font, family: theme.font } : s.font;
  if (s.image || !isPlain(s)) return { ...s, font };
  return inQuick({ ...s, font }, theme, THEMED_DEFAULT, true);
}

export function themedConnector(c: Connector, theme: PageTheme): Connector {
  return {
    ...c,
    ...(c.stroke === DEFAULT_LINE ? { stroke: themeLine(theme) } : {}),
    font: c.font.family === defaultFont().family ? { ...c.font, family: theme.font } : c.font,
  };
}

/**
 * The page with another theme, or with none (`null`). What follows a quick style takes the new colours; what had no
 * format of its own now follows the theme; formats given by hand stay.
 */
export function setPageTheme(page: Page, theme: PageTheme | null): Page {
  const before = page.theme;
  const oldFont = before?.font ?? defaultFont().family;
  const newFont = theme?.font ?? defaultFont().family;
  const refont = <T extends { font: Shape['font'] }>(i: T): T => (i.font.family === oldFont ? { ...i, font: { ...i.font, family: newFont } } : i);
  const shapes = page.shapes.map((raw) => {
    const s = refont(raw);
    if (theme) {
      if (s.quick) return inQuick(s, theme, s.quick, true);
      return !s.image && isPlain(s) ? inQuick(s, theme, THEMED_DEFAULT, true) : s;
    }
    if (!s.quick) return s;
    const { quick, ...rest } = s;
    // back to the format of its stencil if it only followed the theme
    if (quick.color !== THEMED_DEFAULT.color || quick.kind !== THEMED_DEFAULT.kind) return rest;
    const plain = stencilStyle(s.stencil);
    return { ...rest, style: { ...plain, opacity: s.style.opacity, dash: s.style.dash }, font: { ...s.font, color: defaultFont().color } };
  });
  const oldLine = themeLine(before);
  const connectors = page.connectors.map((raw) => {
    const c = refont(raw);
    return c.stroke === oldLine ? { ...c, stroke: themeLine(theme ?? undefined) } : c;
  });
  const { theme: _t, ...rest } = page;
  void _t;
  return { ...rest, shapes, connectors, ...(theme ? { theme } : {}) };
}
