/** The ready-made lists of the «Bullets», «Numbering» and «Multilevel list» galleries. */
import { newListId, plainLevel, type ListDef, type ListLevel } from '@suitenova/writer-core';

export const BULLET_CHOICES: { id: string; char: string; label: string }[] = [
  { id: 'disc', char: '•', label: 'Viñeta redonda' },
  { id: 'circle', char: '○', label: 'Viñeta hueca' },
  { id: 'square', char: '▪', label: 'Viñeta cuadrada' },
  { id: 'arrow', char: '➢', label: 'Viñeta de flecha' },
  { id: 'check', char: '✔', label: 'Viñeta de marca' },
  { id: 'diamond', char: '❖', label: 'Viñeta de rombo' },
  { id: 'dash', char: '–', label: 'Viñeta de guion' },
];

export const NUMBER_CHOICES: { id: string; fmt: string; text: string; label: string }[] = [
  { id: 'paren', fmt: 'decimal', text: '%1)', label: 'Numeración 1) 2) 3)' },
  { id: 'letterParen', fmt: 'lowerLetter', text: '%1)', label: 'Numeración a) b) c)' },
  { id: 'romanParen', fmt: 'upperRoman', text: '(%1)', label: 'Numeración (I) (II) (III)' },
  { id: 'zero', fmt: 'decimalZero', text: '%1.', label: 'Numeración 01. 02. 03.' },
  { id: 'ordinal', fmt: 'ordinal', text: '%1', label: 'Numeración 1º 2º 3º' },
];

export const NUMBER_FORMATS: [string, string][] = [
  ['decimal', '1, 2, 3'],
  ['decimalZero', '01, 02, 03'],
  ['ordinal', '1º, 2º, 3º'],
  ['lowerLetter', 'a, b, c'],
  ['upperLetter', 'A, B, C'],
  ['lowerRoman', 'i, ii, iii'],
  ['upperRoman', 'I, II, III'],
  ['bullet', 'Viñeta'],
  ['none', 'Sin número'],
];

const levels = (make: (i: number) => Partial<ListLevel>): ListLevel[] => Array.from({ length: 9 }, (_, i) => ({ ...plainLevel(false, 'decimal', i), ...make(i) }));

/** «1.1.1.»: every number of the levels above. */
const chain = (i: number, end = '.'): string => Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.') + end;

/** Indents of Word's «1. 1.1. 1.1.1.» list, in points. */
const LEGAL_LEFT = [18, 39.6, 61.2, 86.4, 111.6, 136.8, 162, 187.2, 216];
const LEGAL_HANGING = [18, 21.6, 25.2, 32.4, 39.6, 46.8, 54, 61.2, 72];

const HEADINGS = ['Heading1', 'Heading2', 'Heading3'];

/** A new definition with the first level replaced, keeping the other levels of `from`. */
export function withLevel(from: ListDef | null, bullet: boolean, depth: number, level: Partial<ListLevel>): ListDef {
  const base = from?.levels ?? Array.from({ length: 9 }, (_, i) => plainLevel(bullet, 'decimal', i));
  return { id: newListId(), type: from ? from.type : 'hybridMultilevel', levels: base.map((l, i) => (i === depth ? { ...l, font: undefined, picture: undefined, ...level } : l)) };
}

export const MULTILEVEL: { id: string; label: string; make: () => ListLevel[] }[] = [
  { id: 'outline', label: '1) a) i)', make: () => levels((i) => ({ fmt: ['decimal', 'lowerLetter', 'lowerRoman'][i % 3]!, text: `%${i + 1})`, left: 18 * (i + 1), hanging: 18 })) },
  { id: 'legal', label: '1. 1.1. 1.1.1.', make: () => levels((i) => ({ text: chain(i), left: LEGAL_LEFT[i]!, hanging: LEGAL_HANGING[i]! })) },
  { id: 'bullets', label: 'Viñetas ➢ ▪ •', make: () => levels((i) => ({ fmt: 'bullet', text: ['➢', '▪', '•'][i % 3]!, left: 18 * (i + 1), hanging: 18 })) },
  { id: 'headings', label: 'Títulos 1, 1.1, 1.1.1', make: () => levels((i) => ({ text: chain(i, ''), left: 21.6 + 7.2 * i, hanging: 21.6 + 7.2 * i, ...(HEADINGS[i] ? { style: HEADINGS[i] } : {}) })) },
  { id: 'chapter', label: 'Capítulo 1, 1.1', make: () => levels((i) => ({ text: i ? chain(i, '') : 'Capítulo %1', left: i ? 28.8 + 7.2 * i : 72, hanging: i ? 28.8 + 7.2 * i : 72, ...(HEADINGS[i] ? { style: HEADINGS[i] } : {}) })) },
  { id: 'article', label: 'Artículo I, Sección 1.01', make: () => levels((i) => (i === 0 ? { fmt: 'upperRoman', text: 'Artículo %1.', left: 72, hanging: 72 } : i === 1 ? { fmt: 'decimalZero', text: 'Sección %1.%2', left: 90, hanging: 72, legal: true } : { fmt: 'lowerLetter', text: `(%${i + 1})`, left: 18 * (i + 1), hanging: 18 })) },
];
