import type { SlideElement } from '@suitenova/slides-core';
import { describe, expect, it } from 'vitest';
import { pairObjects } from './morphPairs';

const el = (id: string, more: Partial<SlideElement> = {}) => ({ kind: 'shape', id, ...more }) as SlideElement;
const ids = (pairs: [SlideElement, SlideElement][]) => pairs.map(([a, b]) => `${a.id}>${b.id}`).sort();

describe('pairs for Morph', () => {
  it('takes a name with !! above any other identity', () => {
    const before = [el('a', { name: '!!x', guid: '1' }), el('b', { name: 'B', guid: '2' })];
    const after = [el('c', { name: '!!x', guid: '2' }), el('d', { name: 'B', guid: '9' })];
    expect(ids(pairObjects(before, after))).toEqual(['a>c', 'b>d']);
  });

  it('follows the identity a duplicated object keeps, and leaves new ones alone', () => {
    const before = [el('a', { guid: '1' }), el('b', { srcId: 3, name: 'B' })];
    const after = [el('c', { guid: '1' }), el('d', { srcId: 3, name: 'B' }), el('e', { name: 'nuevo' })];
    expect(ids(pairObjects(before, after))).toEqual(['a>c', 'b>d']);
  });

  it('pairs by the same text when nothing else says', () => {
    const text = (s: string) => ({ text: { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: s }] }] } } }) as never;
    expect(ids(pairObjects([el('a', text('Hola'))], [el('b', text('Otro')), el('c', text('Hola'))]))).toEqual(['a>c']);
  });
});
