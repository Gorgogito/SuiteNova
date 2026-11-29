import { describe, expect, it } from 'vitest';
import {
  CLEARANCE, addConnector, addShape, around, boundsOf, cloneItems, crosses, followBends, insertIntoConnector, jumpPaths, moveSegment, moveShapes, newConnector, newDiagram, newPage,
  pageToSvg, parseDiagram, routeOf, serializeDiagram, throughBends, updateConnectors, type Connector, type Page, type Point, type Shape,
} from './index';

function page(...list: [string, number, number, Partial<Shape>?][]) {
  let p: Page = { ...newPage(), grid: 0 };
  const shapes = list.map(([stencil, x, y, over]) => {
    const r = addShape(p, stencil, x, y, over);
    p = r.page;
    return r.shape;
  });
  return { p, shapes };
}
const orthogonal = (pts: Point[]) => pts.slice(1).every((q, i) => Math.abs(q.x - pts[i]!.x) < 0.01 || Math.abs(q.y - pts[i]!.y) < 0.01);
const clear = (pts: Point[], s: Shape) => !pts.slice(1).some((q, i) => crosses(pts[i]!, q, boundsOf(s)));
const join = (p: Page, a: Shape, b: Shape, over: Partial<Connector> = {}) => addConnector(p, newConnector({ shape: a.id, port: 1 }, { shape: b.id, port: 3 }, over));

describe('going around shapes', () => {
  const { p, shapes } = page(['process', 100, 200], ['process', 700, 200], ['process', 400, 200, { w: 120, h: 160 }]);
  const [a, b, wall] = shapes as [Shape, Shape, Shape];

  it('goes straight through unless asked to avoid', () => {
    const q = join(p, a, b);
    expect(clear(routeOf(q.connectors[0]!, q).points, wall)).toBe(false);
  });

  it('goes around what is in the way, leaving and arriving by its points', () => {
    const q = join(p, a, b, { avoid: true });
    const pts = routeOf(q.connectors[0]!, q).points;
    expect(orthogonal(pts)).toBe(true);
    for (const s of [a, b, wall]) expect(clear(pts, s)).toBe(true);
    expect(pts[0]).toEqual({ x: a.x + a.w, y: a.y + a.h / 2 });
    expect(pts[pts.length - 1]).toEqual({ x: b.x, y: b.y + b.h / 2 });
    expect(pts[1]!.x).toBeGreaterThan(pts[0]!.x);
    expect(pts[pts.length - 2]!.x).toBeLessThan(b.x);
    expect(pts.length).toBeLessThanOrEqual(8);
  });

  it('keeps the simple route when nothing is in the way, and follows a shape that moves out of it', () => {
    const free = join(moveShapes(p, [wall.id], 0, 600), a, b, { avoid: true });
    expect(routeOf(free.connectors[0]!, free).points).toHaveLength(2);
  });

  it('finds a way among many, and gives up without one', () => {
    const boxes = [{ x: 40, y: -100, w: 40, h: 240 }, { x: 120, y: 40, w: 40, h: 240 }];
    const way = around({ x: 0, y: 100 }, { x: 220, y: 100 }, { x: 1, y: 0 }, { x: -1, y: 0 }, boxes)!;
    expect(orthogonal(way)).toBe(true);
    for (const r of boxes) expect(way.slice(1).some((q, i) => crosses(way[i]!, q, r))).toBe(false);
    // shut in on all sides
    const ring = [{ x: -60, y: -60, w: 120, h: 30 }, { x: -60, y: 30, w: 120, h: 30 }, { x: -60, y: -60, w: 30, h: 120 }, { x: 30, y: -60, w: 30, h: 120 }];
    expect(around({ x: 0, y: 0 }, { x: 300, y: 0 }, null, null, ring)).toBeNull();
    expect(around({ x: 0, y: 0 }, { x: 300, y: 0 }, null, null, Array.from({ length: 61 }, (_, i) => ({ x: 50, y: i * 100, w: 10, h: 10 })))).toBeNull();
    expect(CLEARANCE).toBeGreaterThan(0);
  });
});

describe('turns moved by hand', () => {
  const { p, shapes } = page(['process', 100, 100], ['process', 500, 300]);
  const [a, b] = shapes as [Shape, Shape];
  const base = join(p, a, b);
  const c = base.connectors[0]!;
  const pts = routeOf(c, base).points;

  it('drags a stretch sideways keeping both ends', () => {
    // the upright stretch in the middle
    const i = pts.findIndex((q, k) => k + 1 < pts.length && Math.abs(q.x - pts[k + 1]!.x) < 0.01);
    const bends = moveSegment(pts, i, { x: 250, y: 0 });
    const q = updateConnectors(base, [c.id], { bends });
    const after = routeOf(q.connectors[0]!, q).points;
    expect(orthogonal(after)).toBe(true);
    expect(after.some((v, k) => k + 1 < after.length && Math.abs(v.x - 250) < 0.01 && Math.abs(after[k + 1]!.x - 250) < 0.01)).toBe(true);
    expect([after[0], after[after.length - 1]]).toEqual([pts[0], pts[pts.length - 1]]);
  });

  it('adds short pieces when the stretch touches an end, also on a straight line', () => {
    const line = [{ x: 0, y: 0 }, { x: 300, y: 0 }];
    const bends = moveSegment(line, 0, { x: 100, y: 80 });
    const path = throughBends(line[0]!, { x: 1, y: 0 }, bends, line[1]!, { x: -1, y: 0 });
    expect(orthogonal(path)).toBe(true);
    expect(path).toHaveLength(6);
    expect(path[2]!.y).toBe(80);
    expect(path[3]!.y).toBe(80);
    expect(moveSegment(line, 5, { x: 0, y: 0 })).toEqual([]);
  });

  it('adds the corners that are missing, along the way the points look', () => {
    const path = throughBends({ x: 0, y: 0 }, { x: 1, y: 0 }, [{ x: 100, y: 60 }], { x: 300, y: 200 }, { x: 0, y: -1 });
    expect(path).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 300, y: 60 }, { x: 300, y: 200 }]);
  });

  it('moves them with both ends, drops them when the ends part, and copies them along', () => {
    const q = updateConnectors(base, [c.id], { bends: [{ x: 300, y: 100 }, { x: 300, y: 300 }] });
    expect(followBends(q, moveShapes(q, [a.id, b.id], 10, 20)).connectors[0]!.bends).toEqual([{ x: 310, y: 120 }, { x: 310, y: 320 }]);
    // only one end moved: the turns stay where they were put
    expect(followBends(q, moveShapes(q, [a.id], 10, 20)).connectors[0]!.bends).toEqual(q.connectors[0]!.bends);
    const apart = moveShapes(moveShapes(q, [a.id], 10, 0), [b.id], -40, 0);
    expect(followBends(q, apart).connectors[0]!.bends).toBeUndefined();
    // turns changed on purpose are not touched
    const set = updateConnectors(moveShapes(q, [a.id, b.id], 10, 20), [c.id], { bends: [{ x: 1, y: 1 }] });
    expect(followBends(q, set).connectors[0]!.bends).toEqual([{ x: 1, y: 1 }]);
    expect(cloneItems(q, [a.id, b.id], [c.id], 5, 5).connectors[0]!.bends![0]).toEqual({ x: 305, y: 105 });
  });
});

describe('labels, jumps and files', () => {
  it('puts a label where it was dragged', () => {
    const { p, shapes } = page(['process', 100, 100], ['process', 500, 100]);
    const q = join(p, shapes[0]!, shapes[1]!, { text: 'sí', labelOffset: { x: 10, y: -30 } });
    const r = routeOf(q.connectors[0]!, q);
    expect(r.mid).toEqual({ x: r.center.x + 10, y: r.center.y - 30 });
  });

  it('hops the level line over the upright one, once for lines side by side', () => {
    let p: Page = newPage();
    const line = (x0: number, y0: number, x1: number, y1: number) => newConnector({ x: x0, y: y0 }, { x: x1, y: y1 }, { routing: 'straight' });
    const level = line(0, 100, 400, 100);
    const back = line(400, 200, 0, 200);
    for (const c of [level, back, line(100, 0, 100, 300), line(104, 0, 104, 300), line(250, 150, 250, 300)]) p = addConnector(p, c);
    const hops = jumpPaths(p);
    expect(hops.get(level.id)).toBe('M0,100 L94,100 A6,6 0 0 1 106,100 L400,100');
    // going left the hop still bulges upwards, and the short line only crosses the lower one
    expect(hops.get(back.id)).toBe('M400,200 L256,200 A6,6 0 0 0 244,200 L106,200 A6,6 0 0 0 94,200 L0,200');
    expect(hops.size).toBe(2);
    expect(jumpPaths({ ...p, jumps: false }).size).toBe(0);
    expect(pageToSvg(p)).toContain('A6,6 0 0 1 106,100');
  });

  it('splits a connector with a shape put on it', () => {
    const { p, shapes } = page(['process', 100, 100], ['process', 600, 100], ['decision', 350, 100]);
    const [a, b, d] = shapes as [Shape, Shape, Shape];
    const q = join(p, a, b, { text: 'va', startArrow: 'oval', bends: [{ x: 1, y: 1 }] });
    const done = insertIntoConnector(q, q.connectors[0]!.id, d.id)!;
    expect(done.connectors.map((c) => [c.from, c.to, c.text, c.startArrow, c.endArrow, c.bends])).toEqual([
      [{ shape: a.id, port: 1 }, { shape: d.id, port: 'auto' }, 'va', 'oval', 'arrow', undefined],
      [{ shape: d.id, port: 'auto' }, { shape: b.id, port: 3 }, '', 'none', 'arrow', undefined],
    ]);
    expect(insertIntoConnector(q, q.connectors[0]!.id, a.id)).toBeNull();
  });

  it('keeps all of it in the file, checked', () => {
    const { p, shapes } = page(['process', 100, 100], ['process', 500, 100]);
    const q = { ...join(p, shapes[0]!, shapes[1]!, { avoid: true, bends: [{ x: 300, y: 10 }], labelOffset: { x: 3, y: 4 } }), jumps: false };
    const d = { ...newDiagram(), pages: [q] };
    const back = parseDiagram(serializeDiagram(d)).diagram.pages[0]!;
    expect(back.jumps).toBe(false);
    expect(back.connectors[0]).toMatchObject({ avoid: true, bends: [{ x: 300, y: 10 }], labelOffset: { x: 3, y: 4 } });
    const bad = JSON.parse(serializeDiagram(d));
    Object.assign(bad.pages[0].connectors[0], { avoid: 'si', bends: [{ x: 'no' }], labelOffset: 'x' });
    expect(parseDiagram(JSON.stringify(bad)).diagram.pages[0]!.connectors[0]).toMatchObject({ bends: [{ x: 0, y: 0 }] });
    expect(parseDiagram(JSON.stringify(bad)).diagram.pages[0]!.connectors[0]!.avoid).toBeUndefined();
  });
});
