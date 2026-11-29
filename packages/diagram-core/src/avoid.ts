import type { Dir, Point, Rect } from './geometry';

/*
 * An orthogonal route that goes around shapes: the lines a route may follow are those along the edges of the obstacles
 * and through the ends, and the shortest way with the fewest turns is searched among them (A*).
 */

/** Room kept between a route and a shape. */
export const CLEARANCE = 12;
/** What a turn costs, in pixels of length: a route with fewer turns is preferred to a slightly shorter one. */
const TURN = 30;
/** More shapes than this in the way and the search is not worth its time. */
export const MAX_OBSTACLES = 60;

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });

/** Does an orthogonal segment go through the inside of a box (running along its edge does not count)? */
export function crosses(a: Point, b: Point, r: Rect): boolean {
  const eps = 0.01;
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return x1 > r.x + eps && x0 < r.x + r.w - eps && y1 > r.y + eps && y0 < r.y + r.h - eps;
}

const inside = (p: Point, r: Rect) => p.x > r.x + 0.01 && p.x < r.x + r.w - 0.01 && p.y > r.y + 0.01 && p.y < r.y + r.h - 0.01;

/** A heap of numbers by priority. */
class Queue {
  private items: [number, number][] = [];
  get size(): number {
    return this.items.length;
  }
  push(priority: number, value: number): void {
    const a = this.items;
    a.push([priority, value]);
    for (let i = a.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (a[up]![0] <= a[i]![0]) break;
      [a[up], a[i]] = [a[i]!, a[up]!];
      i = up;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (l + 1 < a.length && a[l + 1]![0] < a[m]![0]) m = l + 1;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top[1];
  }
}

const sorted = (list: number[]) => [...new Set(list.map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b);

/** Right, down, left, up. */
const STEPS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const heading = (d: Dir | null): number => (d ? STEPS.findIndex(([x, y]) => x === d.x && y === d.y) : -1);

/**
 * The points from `from` to `to` (both outside the shapes they leave) around the obstacles. `leaving` is the way the
 * route starts and `arriving` the way out of the shape at the end (the route comes in against it). Null when there is
 * no way, or too much in it.
 */
export function around(from: Point, to: Point, leaving: Dir | null, arriving: Dir | null, shapes: Rect[]): Point[] | null {
  // a shape that holds an end cannot be gone around
  const blocks = shapes.map((s) => grow(s, CLEARANCE)).filter((r) => !inside(from, r) && !inside(to, r));
  if (blocks.length > MAX_OBSTACLES) return null;
  const xs = sorted([from.x, to.x, (from.x + to.x) / 2, ...blocks.flatMap((r) => [r.x, r.x + r.w])]);
  const ys = sorted([from.y, to.y, (from.y + to.y) / 2, ...blocks.flatMap((r) => [r.y, r.y + r.h])]);
  const W = xs.length;
  const H = ys.length;
  const ix = (p: Point) => xs.indexOf(Math.round(p.x * 100) / 100);
  const iy = (p: Point) => ys.indexOf(Math.round(p.y * 100) / 100);
  const start = iy(from) * W + ix(from);
  const goal = iy(to) * W + ix(to);
  // a state is a node and the heading it was reached with
  const state = (node: number, dir: number) => node * 4 + dir;
  const cost = new Map<number, number>();
  const back = new Map<number, number>();
  const queue = new Queue();
  const guess = (node: number) => Math.abs(xs[node % W]! - to.x) + Math.abs(ys[Math.floor(node / W)]! - to.y);
  const first = heading(leaving);
  for (let d = 0; d < 4; d++) {
    // going back into the shape just left is not a way out
    if (first >= 0 && d === (first + 2) % 4) continue;
    const c = first >= 0 && d !== first ? TURN : 0;
    cost.set(state(start, d), c);
    queue.push(c + guess(start), state(start, d));
  }
  const into = arriving ? (heading(arriving) + 2) % 4 : -1;
  const done = new Set<number>();
  while (queue.size) {
    const s = queue.pop();
    if (done.has(s)) continue;
    done.add(s);
    const node = Math.floor(s / 4);
    const dir = s % 4;
    if (node === goal) {
      const path: Point[] = [];
      for (let k: number | undefined = s; k !== undefined; k = back.get(k)) {
        const n = Math.floor(k / 4);
        path.unshift({ x: xs[n % W]!, y: ys[Math.floor(n / W)]! });
      }
      return path;
    }
    const x = node % W;
    const y = Math.floor(node / W);
    for (let d = 0; d < 4; d++) {
      if (d === (dir + 2) % 4) continue;
      const nx = x + STEPS[d]![0];
      const ny = y + STEPS[d]![1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const a = { x: xs[x]!, y: ys[y]! };
      const b = { x: xs[nx]!, y: ys[ny]! };
      if (blocks.some((r) => crosses(a, b, r))) continue;
      const next = ny * W + nx;
      let c = cost.get(s)! + Math.abs(b.x - a.x) + Math.abs(b.y - a.y) + (d !== dir ? TURN : 0);
      // arriving from the side that faces the shape saves a last turn
      if (next === goal && into >= 0 && d !== into) c += d === (into + 2) % 4 ? TURN * 4 : TURN;
      const key = state(next, d);
      if (c >= (cost.get(key) ?? Infinity)) continue;
      cost.set(key, c);
      back.set(key, s);
      queue.push(c + guess(next), key);
    }
  }
  return null;
}
