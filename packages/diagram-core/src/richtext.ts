import type { DataField, TextSpan } from './model';
import { fieldText, type FieldContext } from './fields';

/*
 * Formatting of parts of the text of a shape. The text stays a plain string (what is searched, replaced and read by
 * macros); the formats are ranges over it that say only what differs from the font of the shape, and the paragraphs
 * with a bullet are listed by number.
 */

export type SpanStyle = Omit<TextSpan, 'from' | 'to'>;
export const SPAN_KEYS = ['bold', 'italic', 'underline', 'color', 'size', 'family'] as const;

const styleOf = (s: TextSpan | SpanStyle): SpanStyle => Object.fromEntries(SPAN_KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) as SpanStyle;
const same = (a: SpanStyle, b: SpanStyle): boolean => SPAN_KEYS.every((k) => a[k] === b[k]);

/** The spans in order, inside the text, without overlaps (a later one wins) and with equal neighbours joined. */
export function normalizeSpans(length: number, spans: readonly TextSpan[] | undefined): TextSpan[] {
  if (!spans?.length) return [];
  const clipped = spans.map((s) => ({ ...s, from: Math.max(0, Math.min(length, Math.floor(s.from))), to: Math.max(0, Math.min(length, Math.floor(s.to))) })).filter((s) => s.to > s.from);
  const cuts = [...new Set(clipped.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
  const out: TextSpan[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i]!;
    const to = cuts[i + 1]!;
    const style: SpanStyle = {};
    for (const s of clipped) if (s.from <= from && s.to >= to) Object.assign(style, styleOf(s));
    if (!Object.keys(style).length) continue;
    const last = out[out.length - 1];
    if (last && last.to === from && same(last, style)) last.to = to;
    else out.push({ from, to, ...style });
  }
  return out;
}

/** The whole text cut where the format changes. */
export function segments(length: number, spans: readonly TextSpan[] | undefined): { from: number; to: number; style: SpanStyle }[] {
  const out: { from: number; to: number; style: SpanStyle }[] = [];
  let at = 0;
  for (const s of normalizeSpans(length, spans)) {
    if (s.from > at) out.push({ from: at, to: s.from, style: {} });
    out.push({ from: s.from, to: s.to, style: styleOf(s) });
    at = s.to;
  }
  if (at < length) out.push({ from: at, to: length, style: {} });
  return out;
}

/** How much of the two texts is the same at the start and at the end. */
function common(a: string, b: string): { head: number; tail: number } {
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { head, tail };
}

/** The spans of a text after it was rewritten: what did not change keeps its format; what was typed inside a format takes it. */
export function shiftSpans(before: string, after: string, spans: readonly TextSpan[] | undefined): TextSpan[] {
  if (!spans?.length) return [];
  const { head, tail } = common(before, after);
  const delta = after.length - before.length;
  const move = (at: number, end: boolean) => {
    if (at <= head && !(at === head && !end && at >= before.length - tail)) return at;
    if (at >= before.length - tail) return at + delta;
    return end ? after.length - tail : head;
  };
  return normalizeSpans(after.length, spans.map((s) => ({ ...s, from: move(s.from, false), to: move(s.to, true) })));
}

/** The bulleted paragraphs after the text was rewritten. */
export function shiftBullets(before: string, after: string, bullets: readonly number[] | undefined): number[] {
  if (!bullets?.length) return [];
  const a = before.split('\n');
  const b = after.split('\n');
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const delta = b.length - a.length;
  const out = new Set<number>();
  for (const i of bullets) {
    if (i < head || delta === 0) out.add(i);
    else if (i >= a.length - tail) out.add(i + delta);
    else if (i < b.length - tail) out.add(i);
  }
  // lines added after or inside a line of a list belong to it
  const grown = head < a.length - tail ? head : head - 1;
  if (delta > 0 && bullets.includes(grown)) for (let k = head; k <= head + delta && k < b.length - tail; k++) out.add(k);
  return [...out].filter((i) => i >= 0 && i < b.length).sort((x, y) => x - y);
}

/** The spans without some properties (what is set for the whole text takes their place). */
export function dropStyle(spans: readonly TextSpan[] | undefined, keys: readonly string[]): TextSpan[] {
  return (spans ?? []).map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !keys.includes(k))) as unknown as TextSpan).filter((s) => SPAN_KEYS.some((k) => s[k] !== undefined));
}

/** A piece of a text with its spans, counted from its start. */
export function sliceSpans(spans: readonly TextSpan[] | undefined, from: number, to: number): TextSpan[] {
  return normalizeSpans(to - from, (spans ?? []).map((s) => ({ ...s, from: s.from - from, to: s.to - from })));
}

/** The text with `{{name}}` replaced by the shape data, and the spans moved with it. */
export function resolveRich(text: string, spans: readonly TextSpan[] | undefined, data?: DataField[], fields?: FieldContext): { text: string; spans: TextSpan[] } {
  if ((!data?.length && !fields) || !text.includes('{{')) return { text, spans: [...(spans ?? [])] };
  let out = '';
  let from = 0;
  /** Where each change starts and ends in the original, and where it lands. */
  const moved: { a: number; b: number; x: number; y: number }[] = [];
  for (const m of text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
    const value = fieldText(m[1]!, data, fields);
    if (value === undefined) continue;
    out += text.slice(from, m.index);
    moved.push({ a: m.index, b: m.index + m[0].length, x: out.length, y: out.length + value.length });
    out += value;
    from = m.index + m[0].length;
  }
  out += text.slice(from);
  const at = (pos: number, end: boolean) => {
    let shift = 0;
    for (const r of moved) {
      if (pos <= r.a) break;
      if (pos < r.b) return end ? r.y : r.x;
      shift = r.y - r.b;
    }
    return pos + shift;
  };
  return { text: out, spans: normalizeSpans(out.length, (spans ?? []).map((s) => ({ ...s, from: at(s.from, false), to: at(s.to, true) }))) };
}

/** Where each compartment of a class starts and ends in its text. */
export function compartmentRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (const m of text.matchAll(/\n-{3,}\n?/g)) {
    out.push([from, m.index]);
    from = m.index + m[0].length;
  }
  out.push([from, text.length]);
  return out;
}
