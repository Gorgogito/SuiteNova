/**
 * The height of one line of a font, as a multiple of its size. Word multiplies the «line spacing» of a paragraph by this
 * (a 12 pt Calibri line of «single» spacing is 14.6 pt, not 12), and CSS multiplies only by the size, so Nova has to do
 * it itself. The figures are the ascent, descent and line gap of the fonts that come with Windows and Office; Carlito and
 * Caladea, which stand in for Calibri and Cambria, have the same ones.
 */
const SINGLE: Record<string, number> = {
  calibri: 1.2207,
  'calibri light': 1.2207,
  carlito: 1.2207,
  cambria: 1.1724,
  caladea: 1.1724,
  arial: 1.1499,
  'arial narrow': 1.1479,
  'times new roman': 1.1499,
  'courier new': 1.1328,
  verdana: 1.2153,
  georgia: 1.1362,
  tahoma: 1.207,
  'trebuchet ms': 1.1611,
  'segoe ui': 1.3301,
  consolas: 1.1709,
  'comic sans ms': 1.3936,
  impact: 1.2197,
  garamond: 1.125,
  aptos: 1.2207,
};

/** Fonts not in the list take the usual value of text fonts. */
export const singleLine = (family: string | null | undefined): number => SINGLE[String(family ?? '').trim().toLowerCase()] ?? 1.17;

/** The font stack of a family: the metric-compatible stand-in goes right after the font itself. */
export const fontStack = (family: string): string => {
  const low = family.trim().toLowerCase();
  const stand = low === 'cambria' ? 'Caladea' : 'Carlito';
  return `'${family}', ${stand}, 'Segoe UI', sans-serif`;
};

/** Line height of anything inside a document: a fixed one if the paragraph has it, otherwise the multiple of the font's line. */
export const LINE_HEIGHT_CSS = 'line-height:var(--nw-exact, calc(var(--nw-mult) * var(--nw-sl)))';

/**
 * Word measures a line with the fonts of its text only. The paragraph element would reserve at least a line of the
 * document's font, so a paragraph whose text is all smaller (or in a font with shorter lines) would come out too tall:
 * this gives the style that lowers the paragraph to the smallest of its runs, or null when some text uses the defaults.
 */
export function paragraphStrut(runs: readonly { size?: number | null; family?: string | null }[]): string | null {
  if (!runs.length) return null;
  const css: string[] = [];
  if (runs.every((r) => r.size)) css.push(`font-size:${Math.min(...runs.map((r) => r.size!))}pt`);
  if (runs.every((r) => r.family)) {
    const shortest = runs.map((r) => r.family!).reduce((a, b) => (singleLine(b) < singleLine(a) ? b : a));
    css.push(`font-family:${fontStack(shortest)}`, `--nw-sl:${singleLine(shortest)}`);
  }
  return css.length ? css.join(';') : null;
}
