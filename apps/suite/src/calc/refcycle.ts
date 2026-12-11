/** F4 while editing a formula: A1 → $A$1 → A$1 → $A1 → A1 for the reference at the caret (or every one inside the selection). */

// a cell or a range end, with optional $; not preceded by a letter, digit, "_" or "." (names, functions, sheet parts)
const REF = /(?<![A-Za-z0-9_.$'])(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(])/g;

const next = (colAbs: boolean, rowAbs: boolean): [boolean, boolean] => (colAbs && rowAbs ? [false, true] : !colAbs && rowAbs ? [true, false] : colAbs && !rowAbs ? [false, false] : [true, true]);

/** Positions of the string literals, whose content is not a reference. */
function inString(text: string, pos: number): boolean {
  let open = false;
  for (let i = 0; i < pos; i++) if (text[i] === '"') open = !open;
  return open;
}

/** Rewrites the references touched by [start, end] (a caret is start === end). Returns the new text and the new selection. */
export function cycleReference(text: string, start: number, end: number): { text: string; start: number; end: number } | null {
  if (!text.startsWith('=')) return null;
  let out = '';
  let last = 0;
  let newStart = start;
  let newEnd = end;
  let changed = false;
  let shift = 0;
  for (const m of text.matchAll(REF)) {
    const from = m.index!;
    const to = from + m[0].length;
    if (inString(text, from)) continue;
    const touched = start === end ? start >= from && start <= to : from < end && to > start;
    if (!touched) continue;
    const [colAbs, rowAbs] = next(m[1] === '$', m[3] === '$');
    const rep = `${colAbs ? '$' : ''}${m[2]}${rowAbs ? '$' : ''}${m[4]}`;
    out += text.slice(last, from) + rep;
    last = to;
    changed = true;
    const delta = rep.length - m[0].length;
    if (from < start) newStart += delta;
    if (from < end || to <= end) newEnd += delta;
    shift += delta;
  }
  void shift;
  if (!changed) return null;
  out += text.slice(last);
  if (start === end) newEnd = newStart;
  return { text: out, start: newStart, end: newEnd };
}
