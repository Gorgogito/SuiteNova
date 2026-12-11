/** Argument help: which function the caret is in and which argument it is on. */
export interface CallAtCaret {
  /** Name as typed. */
  name: string;
  /** Zero-based argument the caret is in. */
  arg: number;
}

export function callAtCaret(text: string, caret: number, sep: ',' | ';'): CallAtCaret | null {
  if (!text.startsWith('=')) return null;
  const stack: { name: string | null; arg: number }[] = [];
  let i = 0;
  const end = Math.min(caret, text.length);
  while (i < end) {
    const ch = text[i]!;
    if (ch === '"') {
      i++;
      while (i < end && !(text[i] === '"' && text[i + 1] !== '"')) i += text[i] === '"' ? 2 : 1;
      i++;
      continue;
    }
    if (ch === '(') {
      const m = /([A-Za-zÀ-￿][\w.À-￿]*)$/.exec(text.slice(0, i));
      stack.push({ name: m ? m[1]! : null, arg: 0 });
    } else if (ch === ')') stack.pop();
    else if (ch === sep && stack.length) stack[stack.length - 1]!.arg++;
    i++;
  }
  for (let k = stack.length - 1; k >= 0; k--) if (stack[k]!.name) return { name: stack[k]!.name!, arg: stack[k]!.arg };
  return null;
}

/** The argument list of a function split into its arguments (the text between commas, outside brackets). */
export function splitArgs(args: string): string[] {
  return args.split(',').map((a) => a.trim()).filter((a) => a !== '');
}
