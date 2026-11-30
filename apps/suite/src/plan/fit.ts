/** The width a column needs to show everything in it. */
import { cellText, columnDef } from './columns';
import { MAX_COLUMN, type Column, type PlanCtl } from './ctl';

export type Measure = (text: string, bold: boolean) => number;

const PADDING = 16;
const MIN_FIT = 40;

export function fittedWidth(ctl: PlanCtl, id: Column, measure: Measure, label: (key: string) => string): number {
  const ctx = ctl.ctx;
  const def = columnDef(ctl.project, id);
  if (!def) return MIN_FIT;
  let width = measure(label(def.label), true);
  if (ctx) {
    ctl.project.tasks.forEach((task, i) => {
      // the name also carries the indent of its level and the button that folds a summary
      const extra = id === 'name' ? (ctl.grouped ? 16 : (task.outline - 1) * 14 + 16) : 0;
      width = Math.max(width, measure(cellText(ctx, i, id), !!ctx.s.tasks[i]?.summary) + extra);
    });
  }
  return Math.max(MIN_FIT, Math.min(MAX_COLUMN, Math.ceil(width) + PADDING));
}

/** Measures with the type of the table on screen (a rough guess where there is nothing to draw with). */
export function screenMeasure(): Measure {
  const cell = typeof document === 'undefined' ? null : document.querySelector('.pl-td:not(.pl-id)');
  const canvas = cell ? document.createElement('canvas').getContext('2d') : null;
  if (!cell || !canvas) return (text) => text.length * 7;
  const style = getComputedStyle(cell);
  return (text, bold) => {
    canvas.font = `${bold ? 600 : 400} ${style.fontSize} ${style.fontFamily}`;
    return canvas.measureText(text).width;
  };
}
