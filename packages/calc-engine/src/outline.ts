/** Outline (Data > Group): rows and columns with a level from 0 to 7; a collapsed group has its members hidden. */
import type { Sheet } from './workbook';

export type Axis = 'row' | 'col';
export const MAX_OUTLINE = 7;

export interface OutlineData {
  rows: Map<number, number>;
  cols: Map<number, number>;
  /** Summary rows below their detail (the default) or above; summary columns to the right or to the left. */
  summaryBelow: boolean;
  summaryRight: boolean;
}

export const newOutline = (): OutlineData => ({ rows: new Map(), cols: new Map(), summaryBelow: true, summaryRight: true });

const levels = (s: Sheet, axis: Axis): Map<number, number> => {
  const o = (s.outline ??= newOutline());
  return axis === 'row' ? o.rows : o.cols;
};
const hiddenOf = (s: Sheet, axis: Axis): Set<number> => (axis === 'row' ? s.hiddenRows : s.hiddenCols);

export const levelOf = (s: Sheet, axis: Axis, i: number): number => s.outline?.[axis === 'row' ? 'rows' : 'cols'].get(i) ?? 0;

export function maxLevel(s: Sheet, axis: Axis): number {
  let m = 0;
  for (const v of s.outline?.[axis === 'row' ? 'rows' : 'cols'].values() ?? []) m = Math.max(m, v);
  return m;
}

/** One more level for the lines a..b. False when a line is already at the deepest level. */
export function group(s: Sheet, axis: Axis, a: number, b: number): boolean {
  const lv = levels(s, axis);
  for (let i = a; i <= b; i++) if ((lv.get(i) ?? 0) >= MAX_OUTLINE) return false;
  for (let i = a; i <= b; i++) lv.set(i, (lv.get(i) ?? 0) + 1);
  return true;
}

/** One level less for the lines a..b; lines that leave the outline are shown again. */
export function ungroup(s: Sheet, axis: Axis, a: number, b: number): void {
  const lv = levels(s, axis);
  const hidden = hiddenOf(s, axis);
  for (let i = a; i <= b; i++) {
    const v = lv.get(i) ?? 0;
    if (v <= 1) {
      lv.delete(i);
      hidden.delete(i);
    } else lv.set(i, v - 1);
  }
}

export function clearOutline(s: Sheet, axis: Axis, a?: number, b?: number): void {
  const lv = levels(s, axis);
  const hidden = hiddenOf(s, axis);
  for (const i of [...lv.keys()]) {
    if (a !== undefined && b !== undefined && (i < a || i > b)) continue;
    lv.delete(i);
    hidden.delete(i);
  }
}

/** Buttons 1…n of the corner: lines of a deeper level than n-1 are hidden, the others shown. */
export function showLevels(s: Sheet, axis: Axis, n: number): void {
  const lv = levels(s, axis);
  const hidden = hiddenOf(s, axis);
  for (const [i, v] of lv) {
    if (v >= n) hidden.add(i);
    else hidden.delete(i);
  }
}

export interface OutlineGroup {
  /** Nesting level of the group (1 is the outermost). */
  level: number;
  from: number;
  to: number;
  /** The line that carries the +/- button: just after the group (summary below/right) or just before it. */
  summary: number;
  collapsed: boolean;
}

/** The groups of an axis, from the lines that have a level. */
export function groups(s: Sheet, axis: Axis): OutlineGroup[] {
  const lv = s.outline?.[axis === 'row' ? 'rows' : 'cols'];
  if (!lv || lv.size === 0) return [];
  const after = axis === 'row' ? (s.outline?.summaryBelow ?? true) : (s.outline?.summaryRight ?? true);
  const hidden = hiddenOf(s, axis);
  const idx = [...lv.keys()].sort((a, b) => a - b);
  const out: OutlineGroup[] = [];
  const top = Math.max(...lv.values());
  for (let level = 1; level <= top; level++) {
    let run: number[] = [];
    const flush = () => {
      if (!run.length) return;
      const from = run[0]!;
      const to = run.at(-1)!;
      out.push({ level, from, to, summary: after ? to + 1 : from - 1, collapsed: run.every((i) => hidden.has(i)) });
      run = [];
    };
    for (const i of idx) {
      if ((lv.get(i) ?? 0) >= level && (run.length === 0 || i === run.at(-1)! + 1)) run.push(i);
      else {
        flush();
        if ((lv.get(i) ?? 0) >= level) run.push(i);
      }
    }
    flush();
  }
  return out;
}

/** The +/- button: collapse a group (all its lines hidden) or expand it (all its lines shown, inner groups included). */
export function toggleGroup(s: Sheet, axis: Axis, g: OutlineGroup): void {
  const hidden = hiddenOf(s, axis);
  for (let i = g.from; i <= g.to; i++) {
    if (g.collapsed) hidden.delete(i);
    else hidden.add(i);
  }
}
