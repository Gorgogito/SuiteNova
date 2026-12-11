/** Text to Columns and the text import wizard: splitting lines at delimiters or at fixed positions, and typing each piece. */
import { parseInput, type Scalar } from '@suitenova/calc-engine';

export type ColType = 'general' | 'text' | 'dmy' | 'mdy' | 'ymd' | 'skip';

export interface SplitOptions {
  kind: 'delimited' | 'fixed';
  tab: boolean;
  semicolon: boolean;
  comma: boolean;
  space: boolean;
  /** Any other single character. */
  other: string;
  /** Treat consecutive delimiters as one. */
  consecutive: boolean;
  /** Text qualifier: a field that starts with it may hold delimiters; doubled, it stands for itself. */
  qualifier: '"' | "'" | '';
  /** Fixed width: the character positions where a new column starts. */
  breaks: number[];
  /** Type of each resulting column (general when missing). */
  types: ColType[];
}

export const SPLIT_DEFAULTS: SplitOptions = { kind: 'delimited', tab: true, semicolon: false, comma: false, space: false, other: '', consecutive: false, qualifier: '"', breaks: [], types: [] };

export function delimiterSet(o: SplitOptions): Set<string> {
  const s = new Set<string>();
  if (o.tab) s.add('\t');
  if (o.semicolon) s.add(';');
  if (o.comma) s.add(',');
  if (o.space) s.add(' ');
  if (o.other) s.add(o.other[0]!);
  return s;
}

/** One line into its pieces. */
export function splitLine(line: string, o: SplitOptions): string[] {
  if (o.kind === 'fixed') {
    const cuts = [...new Set(o.breaks)].filter((b) => b > 0).sort((a, b) => a - b);
    const out: string[] = [];
    let at = 0;
    for (const c of cuts) {
      out.push(line.slice(at, c));
      at = c;
    }
    out.push(line.slice(at));
    return out;
  }
  const delims = delimiterSet(o);
  if (delims.size === 0) return [line];
  const out: string[] = [];
  let field = '';
  let i = 0;
  const q = o.qualifier;
  let atStart = true;
  while (i < line.length) {
    const ch = line[i]!;
    if (q && atStart && ch === q) {
      // quoted field: up to the closing qualifier, a doubled one is a literal
      i++;
      while (i < line.length) {
        if (line[i] === q) {
          if (line[i + 1] === q) {
            field += q;
            i += 2;
            continue;
          }
          i++;
          break;
        }
        field += line[i];
        i++;
      }
      atStart = false;
      continue;
    }
    if (delims.has(ch)) {
      out.push(field);
      field = '';
      i++;
      atStart = true;
      if (o.consecutive) while (i < line.length && delims.has(line[i]!)) i++;
      continue;
    }
    field += ch;
    atStart = false;
    i++;
  }
  out.push(field);
  return out;
}

export interface Typed {
  value: Scalar;
  numFmt?: string;
}

/** A piece typed as the chosen column type says; null when the column is skipped. */
export function typeField(text: string, type: ColType, decimalComma: boolean): Typed | null {
  if (type === 'skip') return null;
  if (text === '') return { value: null };
  if (type === 'text') return { value: text };
  const p = parseInput(text, { decimalComma, dateOrder: type === 'general' ? (decimalComma ? 'dmy' : 'mdy') : type === 'ymd' ? 'dmy' : type });
  if (p.kind === 'text') return { value: p.value };
  return { value: p.value, ...('numFmt' in p && p.numFmt ? { numFmt: p.numFmt } : {}) };
}

/** Lines split and typed: the grid to write. Skipped columns are left out. */
export function splitGrid(lines: string[], o: SplitOptions, decimalComma: boolean): Typed[][] {
  return lines.map((line) => {
    const out: Typed[] = [];
    splitLine(line, o).forEach((piece, i) => {
      const t = typeField(piece, o.types[i] ?? 'general', decimalComma);
      if (t) out.push(t);
    });
    return out;
  });
}
