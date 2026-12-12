import { describe, expect, it } from 'vitest';
import { PAGE_POSITIONS, layoutAttrs, layoutOf, positionLayout, type ObjectLayout } from './object-layout';

const base: ObjectLayout = { wrap: 'square', side: 'bothSides', h: { aligned: true, align: 'right', cm: 0, rel: 'margin' }, v: { aligned: false, align: '', cm: 1.5, rel: 'paragraph' }, dist: [0, 0, 0.32, 0.32] };

describe('diseño de un objeto', () => {
  it('lo que se aplica es lo que se vuelve a leer', () => {
    const attrs = layoutAttrs('shape', base, {});
    expect(attrs.wrap).toBe('right');
    expect(layoutOf(attrs as Record<string, unknown>)).toEqual(base);
  });

  it('«arriba y abajo» usa el nombre de cada tipo de objeto', () => {
    const l = { ...base, wrap: 'topAndBottom' as const };
    expect(layoutAttrs('image', l, {}).wrap).toBe('top');
    expect(layoutAttrs('shape', l, {}).wrap).toBe('topBottom');
  });

  it('en línea quita el ancla', () => {
    expect(layoutAttrs('image', { ...base, wrap: 'inline' }, {})).toEqual({ wrap: null, x: 0, y: 0, anchor: null });
    expect(layoutAttrs('chart', { ...base, wrap: 'inline' }, {}).wrap).toBe('inline');
  });

  it('en vertical no se alinea respecto al párrafo', () => {
    const attrs = layoutAttrs('shape', { ...base, v: { aligned: true, align: 'center', cm: 2, rel: 'paragraph' } }, {});
    expect(layoutOf(attrs as Record<string, unknown>).v.aligned).toBe(false);
  });

  it('ofrece las nueve posiciones en la página', () => {
    expect(PAGE_POSITIONS).toHaveLength(9);
    const l = positionLayout('center', 'bottom', { ...base, wrap: 'inline' });
    expect(l.wrap).toBe('square');
    expect(l.h).toMatchObject({ align: 'center', rel: 'margin' });
    expect(l.v).toMatchObject({ align: 'bottom', rel: 'margin' });
  });
});
