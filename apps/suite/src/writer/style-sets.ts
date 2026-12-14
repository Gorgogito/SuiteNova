// Conjuntos de estilos («Formato del documento»): cambian de una vez los estilos integrados y el espaciado del documento. Los estilos
// propios, el texto y el formato directo no se tocan. Los conjuntos son de Nova Writer, no copias de los de Word.
import { CHARACTER_STYLES, DEFAULT_DOC_DEFAULTS, PARAGRAPH_STYLES, type DocDefaults, type ParagraphStyleDef, type StyleTable } from '@suitenova/writer-core';

export interface StyleSet {
  id: string;
  label: string;
  /** What changes in each built-in style. */
  styles: Record<string, Partial<ParagraphStyleDef>>;
  defaults: Partial<DocDefaults>;
}

const accent = { slot: 'accent1' as const };
const line = (width: number) => ({ style: 'single' as const, width, color: '#4472c4', space: 1 });
const headings = (patch: Partial<ParagraphStyleDef>): Record<string, Partial<ParagraphStyleDef>> => Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`Heading${n}`, { ...patch }]));

export const STYLE_SETS: StyleSet[] = [
  { id: 'default', label: 'Predeterminado', styles: {}, defaults: {} },
  {
    id: 'lines',
    label: 'Con líneas',
    styles: { Title: { border: { bottom: line(1.5) } }, Heading1: { border: { bottom: line(0.75) }, spaceBefore: 18, spaceAfter: 6 }, Heading2: { border: { bottom: line(0.5) }, spaceBefore: 10, spaceAfter: 4 } },
    defaults: {},
  },
  {
    id: 'shaded',
    label: 'Sombreado',
    styles: {
      Heading1: { color: '#ffffff', colorRef: { slot: 'bg1' }, shade: '#4472c4', shadeRef: accent, spaceBefore: 18, spaceAfter: 8, bold: true },
      Heading2: { shade: '#d9e2f3', shadeRef: { slot: 'accent1', tint: 0.8 }, spaceBefore: 10, spaceAfter: 4 },
    },
    defaults: {},
  },
  {
    id: 'centered',
    label: 'Centrado',
    styles: { Title: { align: 'center' }, Subtitle: { align: 'center' }, ...headings({ align: 'center' }), Heading1: { align: 'center', caps: 'small', fontSize: 18 } },
    defaults: {},
  },
  {
    id: 'compact',
    label: 'Compacto',
    styles: { Heading1: { spaceBefore: 8 }, Heading2: { spaceBefore: 0 } },
    defaults: { lineHeight: 1, spaceAfter: 0 },
  },
  {
    id: 'classic',
    label: 'Clásico',
    styles: {
      Title: { fontFamily: 'Cambria', fontTheme: undefined, color: '#000000', colorRef: undefined, align: 'center' },
      ...headings({ fontFamily: 'Cambria', fontTheme: undefined, color: '#000000', colorRef: undefined }),
      Heading1: { fontFamily: 'Cambria', fontTheme: undefined, color: '#000000', colorRef: undefined, bold: true, fontSize: 14, spaceBefore: 24 },
    },
    defaults: { fontFamily: 'Cambria', fontTheme: undefined, spaceAfter: 6, lineHeight: 1.15 },
  },
];

/** The style table and the document defaults with a style set. */
export function withStyleSet(set: StyleSet, styles: StyleTable, defaults: DocDefaults): { styles: StyleTable; defaults: DocDefaults } {
  const builtins = [...PARAGRAPH_STYLES, ...CHARACTER_STYLES];
  const own = new Set(builtins.map((s) => s.id));
  const base: Partial<DocDefaults> = { fontFamily: DEFAULT_DOC_DEFAULTS.fontFamily, fontTheme: DEFAULT_DOC_DEFAULTS.fontTheme, lineHeight: DEFAULT_DOC_DEFAULTS.lineHeight, spaceAfter: DEFAULT_DOC_DEFAULTS.spaceAfter };
  return {
    styles: [...builtins.map((s) => ({ ...s, ...(set.styles[s.id] ?? {}) })), ...styles.filter((s) => !own.has(s.id))],
    defaults: { ...defaults, ...base, ...set.defaults },
  };
}
