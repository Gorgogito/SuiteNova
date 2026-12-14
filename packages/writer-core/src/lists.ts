/**
 * Lists as Word defines them: nine levels, each with its number format, the text around the number, its indents and the
 * look of the number or bullet. A list node without a definition is a plain one (its `format` and `start`).
 */
import type { Node as PMNode } from 'prosemirror-model';

export interface ListLevel {
  /** `w:numFmt`: decimal, lowerLetter, upperRoman, decimalZero, ordinal, bullet, none… */
  fmt: string;
  /** `w:lvlText`: `%1.%2)` or the bullet character. */
  text: string;
  start: number;
  /** Indent of the text and how far to its left the number starts (pt). */
  left: number;
  hanging: number;
  /** The tab stop of the number, when the level has one of its own (pt). */
  tab?: number;
  /** What follows the number. */
  suffix?: 'space' | 'nothing';
  align?: string;
  font?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  /** Picture bullet, as a data URL. */
  picture?: string;
  /** `w:lvlRestart`: 0 never restarts; n restarts after a level above n. */
  restart?: number;
  /** All the numbers of the text in digits («legal» style). */
  legal?: boolean;
  /** Paragraph style that gets this level (numbered headings). */
  style?: string;
}

export interface ListDef {
  /** Lists with the same id share their numbering. */
  id: string;
  levels: ListLevel[];
  /** Name of the list style that holds it. */
  styleLink?: string;
  /** Word's kind of list: one level, levels chosen one by one, or a true multilevel list (the default). */
  type?: 'singleLevel' | 'hybridMultilevel' | 'multilevel';
}

/** A list style of the document: a name for a list definition. */
export interface ListStyle {
  name: string;
  levels: ListLevel[];
}

const session = Math.random().toString(36).slice(2, 6);
let ids = 0;
export const newListId = (): string => `l${session}-${++ids}`;

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

function roman(n: number): string {
  let out = '';
  for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v; }
  return out;
}

/** a, b… z, aa, bb… as Word does. */
const letter = (n: number): string => (n < 1 ? '' : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1));

export function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case 'lowerLetter': return letter(n);
    case 'upperLetter': return letter(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'decimalZero': return n < 10 ? `0${n}` : String(n);
    case 'ordinal': return `${n}º`;
    case 'none': return '';
    default: return String(n);
  }
}

/** The label of level `at` when the levels have these counts. */
export function levelLabel(levels: ListLevel[], at: number, counts: (number | undefined)[]): string {
  const level = levels[at]!;
  if (level.fmt === 'bullet') return level.text;
  return level.text.replace(/%([1-9])/g, (_, d) => {
    const i = Number(d) - 1;
    const other = levels[i] ?? level;
    return formatNumber(counts[i] ?? other.start, level.legal && i !== at ? 'decimal' : other.fmt);
  });
}

const BULLETS = ['•', 'o', '▪'];

/** The levels of a list that says nothing but its kind and format. */
export function plainLevel(bullet: boolean, format: string, depth: number): ListLevel {
  const at = { left: 36 * (depth + 1), hanging: 18, start: 1 };
  return bullet ? { ...at, fmt: 'bullet', text: BULLETS[depth % 3]! } : { ...at, fmt: format, text: `%${depth + 1}.` };
}

export interface ListedItem {
  /** Position of the list item. */
  pos: number;
  label: string;
  level: ListLevel;
  depth: number;
}

export const isList = (n: PMNode): boolean => n.type.name === 'bullet_list' || n.type.name === 'ordered_list';

/**
 * The definition a list node follows: its own, or the one of the list around it when it says nothing (a level added by
 * demoting an item).
 */
export function inheritedDef(node: PMNode, around: ListDef | null, level: number): ListDef | null {
  const own = (node.attrs.def ?? null) as ListDef | null;
  if (own) return own;
  if (!around) return null;
  return (around.levels[level]?.fmt === 'bullet') === (node.type.name === 'bullet_list') ? around : null;
}

/** The number or bullet of every list item of a document. */
export function listItems(doc: PMNode): ListedItem[] {
  const out: ListedItem[] = [];
  const counters = new Map<string, (number | undefined)[]>();
  const visit = (node: PMNode, pos: number, depth: number, around: ListDef | null): void => {
    if (!isList(node)) {
      node.forEach((child, offset) => visit(child, pos + 1 + offset, depth, around));
      return;
    }
    const bullet = node.type.name === 'bullet_list';
    const level = Math.min((node.attrs.level as number | null) ?? depth, 8);
    const def = inheritedDef(node, around, level);
    const key = def ? def.id : `node ${pos}`;
    let counts = counters.get(key);
    if (!counts) counters.set(key, (counts = []));
    const format = (node.attrs.format as string | undefined) ?? 'decimal';
    const levels = def ? def.levels : Array.from({ length: 9 }, (_, i) => plainLevel(bullet, format, i));
    const restart = def ? (node.attrs.restart as number | null) : ((node.attrs.start as number | undefined) ?? 1);
    if (restart != null) {
      counts[level] = restart - 1;
      counts.length = level + 1;
    }
    node.forEach((item, offset) => {
      const itemPos = pos + 1 + offset;
      const spec = levels[level] ?? plainLevel(bullet, format, level);
      counts![level] = counts![level] === undefined ? spec.start : counts![level]! + 1;
      // the levels below start again, unless theirs says otherwise
      for (let i = level + 1; i < counts!.length; i++) {
        const rule = levels[i]?.restart;
        if (rule === undefined || level < rule) counts![i] = undefined;
      }
      out.push({ pos: itemPos, label: levelLabel(levels, level, counts!), level: spec, depth: level });
      item.forEach((child, inner) => visit(child, itemPos + 1 + inner, depth + 1, def));
    });
  };
  doc.forEach((child, offset) => visit(child, offset, 0, null));
  return out;
}
