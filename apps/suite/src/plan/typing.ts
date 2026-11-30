/**
 * What is being written in a box of the work area (a cell of the table, a box of the resource sheet) and has not reached
 * the project yet. Saving, printing and the rest take it in first, and closing the window asks about it.
 */
import { isTypingTarget } from '@suitenova/core-ui';
import type { PlanCtl } from './ctl';

type Box = HTMLInputElement | HTMLTextAreaElement;

/** The box of the work area with the keyboard, if any (the boxes of the dialogs are outside it). */
function activeBox(): Box | null {
  if (typeof document === 'undefined') return null;
  const el = document.activeElement;
  // the boxes of the search bar are not part of the project
  return el && isTypingTarget(el) && (el as Element).closest('.pl-app') && !(el as Element).closest('.nv-find-bar') ? (el as Box) : null;
}

/** Is something written that differs from what was there? */
export function hasTypedChange(): boolean {
  const box = activeBox();
  return !!box && box.value !== (box.dataset.original ?? box.defaultValue);
}

/**
 * Finish what is being written, as leaving the box does. False when it was not accepted (the reason is in the status bar),
 * so whatever was going to happen next should wait.
 */
export function commitTyping(ctl: PlanCtl): boolean {
  const box = activeBox();
  if (!box) return true;
  const refused = ctl.refused;
  const cell = box.classList.contains('pl-edit');
  const grid = cell ? box.closest<HTMLElement>('.pl-table') : null;
  box.blur();
  grid?.focus();
  return ctl.refused === refused;
}
