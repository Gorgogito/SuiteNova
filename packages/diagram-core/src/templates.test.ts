import { describe, expect, it } from 'vitest';
import {
  CATEGORIES, PLAN_METRE, STENCILS, TEMPLATES, addShape, boundsOf, exportVsdx, importVsdx, isGlued, newPage, parseDiagram, quickShapes, nextStencil, serializeDiagram, stencilOf, templateOf, type Page, type Shape,
} from './index';

describe('the new shapes', () => {
  it('cover organization charts, timelines and floor plans, each family with its quick shapes', () => {
    for (const c of ['org', 'timeline', 'plan']) {
      const mine = STENCILS.filter((s) => s.category === c);
      expect(mine.length, c).toBeGreaterThanOrEqual(7);
      for (const q of quickShapes(mine[0]!.id)) expect(stencilOf(q).category, q).toBe(c);
    }
    for (const c of CATEGORIES.filter((x) => x.id !== 'extra')) for (const q of quickShapes(STENCILS.find((s) => s.category === c.id)!.id)) expect(stencilOf(q).id).toBe(q);
    expect(nextStencil('orgExecutive')).toBe('orgManager');
    expect(nextStencil('orgManager')).toBe('orgPosition');
  });

  it('keep their real size on a plan of any scale', () => {
    const at = (scale: number | undefined) => addShape({ ...newPage(), ...(scale ? { scale } : {}) }, 'planDoor', 200, 200).shape.w;
    expect(at(undefined)).toBeCloseTo(0.9 * PLAN_METRE, 0);
    expect(at(50)).toBeCloseTo(0.9 * PLAN_METRE, 0);
    expect(at(100)).toBeCloseTo((0.9 * PLAN_METRE) / 2, 0);
    // other shapes do not change with the scale
    expect(addShape({ ...newPage(), scale: 100 }, 'rect', 100, 100).shape.w).toBe(120);
  });
});

describe('templates', () => {
  const real = TEMPLATES.filter((t) => t.id !== 'blank');

  it('offers a blank drawing and the seven of the plan', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['blank', 'flow', 'cross', 'org', 'bpmn', 'network', 'timeline', 'plan']);
    expect(templateOf('org')!.name).toBe('Organigrama');
    expect(templateOf('nada')).toBeUndefined();
    for (const t of TEMPLATES) for (const c of t.stencils) expect(CATEGORIES.some((x) => x.id === c), `${t.id} ${c}`).toBe(true);
  });

  it.each(real.map((t) => [t.id, t] as const))('builds %s: a good drawing, inside its page, with every line joined', (_id, t) => {
    const d = t.build();
    expect(parseDiagram(serializeDiagram(d)).warnings).toEqual([]);
    const p = d.pages[0]!;
    expect(p.shapes.length).toBeGreaterThan(5);
    expect(new Set(p.shapes.map((s) => s.id)).size).toBe(p.shapes.length);
    for (const s of p.shapes) {
      const b = boundsOf(s);
      expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= p.width && b.y + b.h <= p.height, `${s.stencil} «${s.text}» ${JSON.stringify(b)}`).toBe(true);
    }
    for (const c of p.connectors) expect(isGlued(c.from) && isGlued(c.to)).toBe(true);
  });

  it('keeps the shapes of a process apart from one another', () => {
    for (const id of ['flow', 'org', 'bpmn', 'network']) {
      const shapes = templateOf(id)!.build().pages[0]!.shapes.filter((s) => s.stencil !== 'text');
      const over = (a: Shape, b: Shape) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      for (let i = 0; i < shapes.length; i++) for (let k = i + 1; k < shapes.length; k++) expect(over(shapes[i]!, shapes[k]!), `${id}: ${shapes[i]!.text} / ${shapes[k]!.text}`).toBe(false);
    }
  });

  it('puts the steps of the swimlanes in the lane of who does them', () => {
    const p = templateOf('cross')!.build().pages[0]!;
    const pool = p.shapes.find((s) => s.container)!;
    const lane = (text: string) => pool.container!.lanes!.find((l) => l.id === p.shapes.find((s) => s.text === text)!.lane)?.title;
    expect(pool.container!.lanes!.map((l) => l.title)).toEqual(['Cliente', 'Ventas', 'Almacén']);
    expect([lane('Hace un pedido'), lane('Registrar el pedido'), lane('Preparar y enviar')]).toEqual(['Cliente', 'Ventas', 'Almacén']);
  });

  it('draws the plan to scale, in metres', () => {
    const p = templateOf('plan')!.build().pages[0]!;
    expect([p.units, p.scale]).toEqual(['m', 50]);
    const room = p.shapes.find((s) => s.text === 'Salón')!;
    expect(room.w / PLAN_METRE).toBeCloseTo(5);
    expect(room.h / PLAN_METRE).toBeCloseTo(4);
  });

  it('can say its texts in another language', () => {
    for (const t of TEMPLATES) {
      const seen = new Set<string>();
      const d = t.build((x) => {
        seen.add(x);
        return `«${x}»`;
      });
      // every word of the drawing went through the translation
      const texts = d.pages.flatMap((p) => [p.name, ...p.shapes.flatMap((s) => [s.text, ...(s.container?.lanes?.map((l) => l.title) ?? [])]), ...p.connectors.map((c) => c.text)]);
      for (const text of texts.filter((x) => /\p{L}{3}/u.test(x))) expect(text, `${t.id}: ${text}`).toContain('«');
    }
  });

  it('goes to Visio and comes back with its shapes', async () => {
    for (const t of real) {
      const d = t.build();
      const back = await importVsdx(await exportVsdx(d));
      expect(back.warnings, t.id).toEqual([]);
      const a: Page = d.pages[0]!;
      const b = back.diagram.pages[0]!;
      const kinds = (p: Page) => p.shapes.map((s) => s.stencil).sort();
      expect(kinds(b), t.id).toEqual(kinds(a));
      expect(b.connectors.length, t.id).toBe(a.connectors.length);
    }
  });
});
