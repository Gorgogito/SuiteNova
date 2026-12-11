/** R1C1 reference style: Row 2, Column 3 is R2C3; relative references count from the cell that holds the formula. */
import { MAX_COLS, MAX_ROWS, formatA1 } from './addr';

/** The reference part for an address: R[-1]C[2], R5C$… (absolute ones count from the sheet). */
export function r1c1Part(abs: boolean, n: number, origin: number): string {
  return abs ? String(n + 1) : n === origin ? '' : `[${n - origin}]`;
}

export function printR1C1(a: { row: number; col: number; absRow: boolean; absCol: boolean }, origin: { row: number; col: number; letter?: string }): string {
  return `${origin.letter ?? 'R'}${r1c1Part(a.absRow, a.row, origin.row)}C${r1c1Part(a.absCol, a.col, origin.col)}`;
}

const refRe = (letter: string) => new RegExp('^' + letter + '(?:\\[(-?\\d+)\\]|(\\d+))?C(?:\\[(-?\\d+)\\]|(\\d+))?(?![A-Za-z0-9_(.!])', 'i');
const BEFORE = /[A-Za-z0-9_.$'!\]]/;

/** Turns the R1C1 references of typed formula text (without "=") into A1 ones, leaving strings and sheet names alone. */
export function r1c1ToA1(text: string, row: number, col: number, letter = 'R'): string {
  const REF = refRe(letter);
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && !(text[j] === '"' && text[j + 1] !== '"')) j += text[j] === '"' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < text.length && !(text[j] === "'" && text[j + 1] !== "'")) j += text[j] === "'" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch.toUpperCase() === letter && !(i > 0 && BEFORE.test(text[i - 1]!))) {
      const m = REF.exec(text.slice(i));
      if (m) {
        const absR = m[2] !== undefined;
        const absC = m[4] !== undefined;
        const r = absR ? Number(m[2]) - 1 : row + (m[1] !== undefined ? Number(m[1]) : 0);
        const c = absC ? Number(m[4]) - 1 : col + (m[3] !== undefined ? Number(m[3]) : 0);
        out += r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS ? '#REF!' : formatA1(r, c, absR, absC);
        i += m[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}
