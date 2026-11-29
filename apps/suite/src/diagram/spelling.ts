import type { Diagram } from '@suitenova/diagram-core';
import { reviewPlainText } from '../spell/plain';
import type { Issue, ReviewCtx } from '../spell/review';
import { changeable, places, type Place } from './places';

/** A word not found in the dictionary, with where it is. */
export interface Misspelled extends Place {
  issue: Issue;
  /** The same for a word while its place and position do not change. */
  key: string;
  changeable: boolean;
}

/** The misspelled words of the shapes, lines and lanes of every page. Names of data between braces are not words. */
export function misspelled(d: Diagram, ctx: ReviewCtx): Misspelled[] {
  const options = { ...ctx.options, grammar: false };
  return places(d)
    .filter((p) => p.kind !== 'picture')
    .flatMap((p) => {
      const clean = p.text.replace(/\{\{[^{}]*\}\}/g, (m) => ' '.repeat(m.length));
      return reviewPlainText(clean, { ...ctx, options })
        .filter((issue) => issue.kind === 'spelling')
        .map((issue) => ({ ...p, issue, key: `${p.pageId}:${p.id}:${p.lane ?? ''}:${issue.from}:${issue.text}`, changeable: changeable(d, p) }));
    });
}
