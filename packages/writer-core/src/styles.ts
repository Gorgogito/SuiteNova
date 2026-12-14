import { resolveRef, type DocTheme } from '@suitenova/theme-core';
import { fontStack, LINE_HEIGHT_CSS, singleLine } from './line-metrics';
import { borderCss, shadeCss, TEXT_EFFECT_CSS, TEXT_EFFECTS } from './para-format';
import { BODY_FONT, CHARACTER_STYLES, charStyleClass, DEFAULT_FONT_SIZE, DEFAULT_LINE_HEIGHT, DEFAULT_SPACE_AFTER, PARAGRAPH_STYLES, styleClass, type ParagraphStyleDef } from './schema';

/** Document-wide defaults (Word's "docDefaults"). */
export interface DocDefaults {
  fontFamily: string;
  /** points */
  fontSize: number;
  lineHeight: number;
  spaceAfter: number;
  /** The font is the theme's body (`minor`) or headings (`major`) one: `fontFamily` is what it is for the theme of the moment. */
  fontTheme?: 'major' | 'minor';
  /** Size (points) from which pairs of letters are kerned, and distance between the default tab stops. */
  kern?: number;
  tabStop?: number;
  /** The language of the text that says none of its own. */
  lang?: string;
}

export const DEFAULT_DOC_DEFAULTS: DocDefaults = { fontFamily: BODY_FONT, fontTheme: 'minor', fontSize: DEFAULT_FONT_SIZE, lineHeight: DEFAULT_LINE_HEIGHT, spaceAfter: DEFAULT_SPACE_AFTER };

export type StyleTable = ParagraphStyleDef[];

export const defaultStyles = (): StyleTable => [...PARAGRAPH_STYLES, ...CHARACTER_STYLES].map((s) => ({ ...s }));

/** A style table with the built-in character styles it lacks (tables made before they existed). */
export const withCharacterStyles = (styles: StyleTable): StyleTable => [...styles, ...CHARACTER_STYLES.filter((c) => !styles.some((s) => s.id === c.id)).map((s) => ({ ...s }))];

export const styleById = (styles: StyleTable, id: string | null | undefined): ParagraphStyleDef | undefined => styles.find((s) => s.id === (id ?? 'Normal'));

/** CSS for a document's style table, scoped to `.nw-doc` so several documents never clash. */
export function styleCss(styles: StyleTable, defaults: DocDefaults = DEFAULT_DOC_DEFAULTS, theme?: DocTheme | null): string {
  const face = (family: string | undefined, which: 'major' | 'minor' | undefined): string | undefined => (which && theme ? theme.fonts[which].latin : family);
  const base = face(defaults.fontFamily, defaults.fontTheme) ?? BODY_FONT;
  const root = `.nw-doc{font-family:${fontStack(base)};font-size:${defaults.fontSize}pt;--nw-mult:${defaults.lineHeight};tab-size:${defaults.tabStop ?? 36}pt;--nw-sl:${singleLine(base)};${LINE_HEIGHT_CSS}}\n.nw-doc .nw-p{margin:0 0 ${defaults.spaceAfter}pt 0;${LINE_HEIGHT_CSS}}`;
  const rules = styles.map((s) => {
    const d: string[] = [];
    const family = face(s.fontFamily, s.fontTheme);
    if (family) d.push(`font-family:${fontStack(family)}`, `--nw-sl:${singleLine(family)}`);
    if (s.fontSize) d.push(`font-size:${s.fontSize}pt`);
    if (s.bold) d.push('font-weight:700');
    if (s.italic) d.push('font-style:italic');
    const color = s.colorRef && theme ? resolveRef(theme, s.colorRef) : s.color;
    if (color) d.push(`color:${color}`);
    if (s.spaceBefore !== undefined) d.push(`margin-top:${s.spaceBefore}pt`);
    if (s.spaceAfter !== undefined) d.push(`margin-bottom:${s.spaceAfter}pt`);
    if (s.lineHeight) d.push(`--nw-mult:${s.lineHeight}`);
    if (s.align) d.push(`text-align:${s.align}`);
    if (s.indentLeft) d.push(`margin-left:${s.indentLeft}pt`);
    if (s.underline || s.strike || s.dstrike) d.push(`text-decoration-line:${[s.underline ? 'underline' : '', s.strike || s.dstrike ? 'line-through' : ''].join(' ').trim()}`, ...(s.dstrike ? ['text-decoration-style:double'] : []));
    if (s.caps) d.push(s.caps === 'small' ? 'font-variant:small-caps' : 'text-transform:uppercase');
    if (s.spacing) d.push(`letter-spacing:${s.spacing}pt`);
    if (s.position) d.push(`vertical-align:${s.position}pt`);
    if (s.kern) d.push('font-kerning:normal');
    for (const e of TEXT_EFFECTS) if (s[e]) d.push(TEXT_EFFECT_CSS[e]);
    if (s.vanish) d.push('display:var(--nw-hidden,none)');
    d.push(...shadeCss(s.shadeRef && theme ? resolveRef(theme, s.shadeRef) : s.shade, s.pattern), ...borderCss(s.border, s.indentLeft));
    const cls = s.type === 'character' ? charStyleClass(s.id) : styleClass(s.id);
    return d.length ? `.nw-doc .${cls}{${d.join(';')}}` : '';
  });
  return [root, ...rules].filter(Boolean).join('\n');
}
