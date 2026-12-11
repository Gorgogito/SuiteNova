/** Colours of the references of a formula being edited, and where they are in the text. */
export const REF_COLORS = ['#4472c4', '#ed7d31', '#a64d79', '#2f855a', '#7f6000', '#00b0f0', '#c00000'];

export interface RefToken {
  start: number;
  end: number;
  /** Position among the references of the formula; its colour is REF_COLORS[index % 7]. */
  index: number;
}

const REF =
  /(?<![\w.$])(?:(?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(?:\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\w(!])/g;

/** References in formula text (A1 style), in reading order, ignoring the ones inside quotation marks. */
export function refTokens(text: string): RefToken[] {
  if (!text.startsWith('=')) return [];
  // blank the strings so their content is not read as references, keeping every offset
  const masked = text.replace(/"(?:[^"]|"")*"?/g, (m) => ' '.repeat(m.length));
  const out: RefToken[] = [];
  for (const m of masked.matchAll(REF)) out.push({ start: m.index!, end: m.index! + m[0].length, index: out.length });
  return out;
}
