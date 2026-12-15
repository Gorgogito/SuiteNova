/*
 * Ink: strokes drawn with a pen or a highlighter. In the model a drawing is one element with its strokes in the points of its own
 * box; in the file it is what PowerPoint writes, InkML (W3C) referred to by `p:contentPart`.
 */

import { newId } from './defaults';
import type { ConnEl, InkEl, InkStroke, ShapeEl, SlideElement, Xfrm } from './types';

const PT_PER_CM = 72 / 2.54;
const half = (s: InkStroke) => Math.max(s.w, s.h ?? s.w) / 2;

function bounds(strokes: InkStroke[]): Xfrm {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of strokes) {
    const r = half(s);
    for (let i = 0; i + 1 < s.pts.length; i += 2) {
      x0 = Math.min(x0, s.pts[i]! - r);
      y0 = Math.min(y0, s.pts[i + 1]! - r);
      x1 = Math.max(x1, s.pts[i]! + r);
      y1 = Math.max(y1, s.pts[i + 1]! + r);
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) } : { x: 0, y: 0, w: 1, h: 1 };
}

const shift = (strokes: InkStroke[], dx: number, dy: number): InkStroke[] => strokes.map((s) => ({ ...s, pts: s.pts.map((v, i) => v + (i % 2 ? dy : dx)) }));

/** A drawing from strokes given in slide points. */
export function inkElement(strokes: InkStroke[], name = 'Entrada de lápiz'): InkEl {
  const b = bounds(strokes);
  return { kind: 'ink', id: newId(), name, xfrm: b, box: { w: b.w, h: b.h }, strokes: shift(strokes, -b.x, -b.y) };
}

/** The strokes of a drawing in slide points (as placed and scaled; rotation and flips are not applied). */
export function inkStrokes(el: InkEl): InkStroke[] {
  const x = el.xfrm ?? { x: 0, y: 0, w: el.box.w, h: el.box.h };
  const kx = x.w / el.box.w;
  const ky = x.h / el.box.h;
  return el.strokes.map((s) => ({ ...s, w: s.w * Math.sqrt(kx * ky), ...(s.h !== undefined ? { h: s.h * Math.sqrt(kx * ky) } : {}), pts: s.pts.map((v, i) => (i % 2 ? x.y + v * ky : x.x + v * kx)) }));
}

/** More strokes on a drawing (slide points). */
export function addStrokes(el: InkEl, more: InkStroke[]): InkEl {
  const next = inkElement([...inkStrokes(el), ...more], el.name);
  return { ...el, xfrm: next.xfrm, box: next.box, strokes: next.strokes, inkml: undefined };
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** The stroke eraser: takes away the whole strokes touched at a point. Returns the same drawing when nothing is touched, null when nothing is left. */
export function eraseInk(el: InkEl, x: number, y: number, radius = 5): InkEl | null {
  const box = el.xfrm ?? { x: 0, y: 0, w: el.box.w, h: el.box.h };
  // the point as the drawing sees it before it was turned
  let px = x;
  let py = y;
  if (box.rot || box.flipH || box.flipV) {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const a = (-(box.rot ?? 0) * Math.PI) / 180;
    const dx = (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
    const dy = (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
    px = cx + (box.flipH ? -dx : dx);
    py = cy + (box.flipV ? -dy : dy);
  }
  const placed = inkStrokes(el);
  const keep = el.strokes.filter((_s, k) => {
    const s = placed[k]!;
    for (let i = 0; i + 1 < s.pts.length; i += 2) {
      const j = i + 3 < s.pts.length ? i + 2 : i;
      if (segmentDistance(px, py, s.pts[i]!, s.pts[i + 1]!, s.pts[j]!, s.pts[j + 1]!) <= radius + half(s)) return false;
    }
    return true;
  });
  if (keep.length === el.strokes.length) return el;
  return keep.length ? { ...el, strokes: keep, inkml: undefined } : null;
}

// ------------------------------------------------------------------------------------------------ ink to shape

/** Ramer-Douglas-Peucker. */
function simplify(p: [number, number][], eps: number): [number, number][] {
  if (p.length < 3) return p;
  const a = p[0]!;
  const b = p[p.length - 1]!;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = segmentDistance(p[i]![0], p[i]![1], a[0], a[1], b[0], b[1]);
    if (d > worst) [worst, at] = [d, i];
  }
  return worst <= eps ? [a, b] : [...simplify(p.slice(0, at + 1), eps).slice(0, -1), ...simplify(p.slice(at), eps)];
}

/** A stroke drawn roughly as a line, rectangle, ellipse, triangle or diamond becomes that shape; anything else stays ink. */
export function inkShape(s: InkStroke): ShapeEl | ConnEl | null {
  const p: [number, number][] = [];
  for (let i = 0; i + 1 < s.pts.length; i += 2) p.push([s.pts[i]!, s.pts[i + 1]!]);
  if (p.length < 2) return null;
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const b = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  const diag = Math.hypot(b.w, b.h);
  if (diag < 12) return null;
  const first = p[0]!;
  const last = p[p.length - 1]!;
  const ln = { w: s.w, fill: { t: 'solid' as const, c: { rgb: s.color } } };
  const closed = Math.hypot(last[0] - first[0], last[1] - first[1]) < diag * 0.2 && p.length > 4;
  if (!closed) {
    if (p.some((q) => segmentDistance(q[0], q[1], first[0], first[1], last[0], last[1]) > diag * 0.06)) return null;
    return { kind: 'cxn', id: newId(), name: 'Conector recto', geom: { prst: 'line' }, ln, xfrm: { x: Math.min(first[0], last[0]), y: Math.min(first[1], last[1]), w: Math.abs(last[0] - first[0]), h: Math.abs(last[1] - first[1]), ...(last[0] < first[0] ? { flipH: true } : {}), ...(last[1] < first[1] ? { flipV: true } : {}) } };
  }
  if (b.w < 8 || b.h < 8) return null;
  const make = (prst: string, name: string): ShapeEl => ({ kind: 'shape', id: newId(), name, geom: { prst }, fill: { t: 'none' }, ln, xfrm: { ...b } });
  // the corners: cut the loop at the point farthest from the start, so that both halves are open lines
  const far = p.reduce((m, q, i) => (Math.hypot(q[0] - first[0], q[1] - first[1]) > Math.hypot(p[m]![0] - first[0], p[m]![1] - first[1]) ? i : m), 0);
  const corners = [...simplify(p.slice(0, far + 1), diag * 0.05).slice(0, -1), ...simplify(p.slice(far), diag * 0.05).slice(0, -1)];
  // a start in the middle of a side is not a corner
  const real = corners.filter((q, i) => {
    const prev = corners[(i + corners.length - 1) % corners.length]!;
    const next = corners[(i + 1) % corners.length]!;
    return segmentDistance(q[0], q[1], prev[0], prev[1], next[0], next[1]) > diag * 0.05;
  });
  // how far the points are from the ellipse of the box
  const off = p.reduce((t, q) => t + Math.abs(Math.hypot((q[0] - b.x - b.w / 2) / (b.w / 2), (q[1] - b.y - b.h / 2) / (b.h / 2)) - 1), 0) / p.length;
  if (real.length > 4 || off < 0.08) return off < 0.15 ? make('ellipse', 'Elipse') : null;
  if (real.length === 3) return make('triangle', 'Triángulo isósceles');
  if (real.length === 4) {
    // near the middle of each side of the box: a diamond; near its corners: a rectangle
    const mid = real.filter((q) => Math.min(Math.abs(q[0] - b.x - b.w / 2) / b.w, Math.abs(q[1] - b.y - b.h / 2) / b.h) < 0.15).length;
    return mid >= 3 ? make('diamond', 'Rombo') : make('rect', 'Rectángulo');
  }
  return null;
}

/** `el` with its strokes recognised as shapes where they can be: the shapes, plus the ink that stays. */
export function inkToShapes(el: InkEl): SlideElement[] {
  const rest: InkStroke[] = [];
  const shapes: SlideElement[] = [];
  for (const s of inkStrokes(el)) {
    const shape = s.hl ? null : inkShape(s);
    if (shape) shapes.push(shape);
    else rest.push(s);
  }
  if (!shapes.length) return [el];
  return rest.length ? [...shapes, inkElement(rest, el.name)] : shapes;
}

// ------------------------------------------------------------------------------------------------ InkML

const INKML = 'http://www.w3.org/2003/InkML';
const n3 = (v: number) => Math.round(v * 1000) / 1000;

/** The InkML of a drawing: what was read while untouched, or generated with positions in slide centimetres. */
export function inkmlOf(el: InkEl): string {
  if (el.inkml) return el.inkml;
  const strokes = inkStrokes(el);
  const brushes: string[] = [];
  const brushOf = (s: InkStroke): number => {
    const w = n3(s.w / PT_PER_CM);
    const h = n3((s.h ?? s.w) / PT_PER_CM);
    const prop = (name: string, value: string, units = '') => `<inkml:brushProperty name="${name}" value="${value}"${units ? ` units="${units}"` : ''}/>`;
    const body =
      prop('width', String(w), 'cm') +
      prop('height', String(h), 'cm') +
      prop('color', s.color.toUpperCase()) +
      (s.a !== undefined && s.a < 1 ? prop('transparency', String(Math.round((1 - s.a) * 255))) : '') +
      (s.hl ? prop('tip', 'rectangle') + prop('rasterOp', 'maskPen') : '') +
      prop('ignorePressure', '1');
    const at = brushes.indexOf(body);
    return at >= 0 ? at : brushes.push(body) - 1;
  };
  const traces = strokes
    .map((s) => {
      const pts: string[] = [];
      for (let i = 0; i + 1 < s.pts.length; i += 2) pts.push(`${Math.round((s.pts[i]! / PT_PER_CM) * 1000)} ${Math.round((s.pts[i + 1]! / PT_PER_CM) * 1000)}`);
      return `<inkml:trace contextRef="#ctx0" brushRef="#br${brushOf(s)}">${pts.join(',')}</inkml:trace>`;
    })
    .join('');
  const channel = (name: string) => `<inkml:channel name="${name}" type="integer" min="-2.14748E9" max="2.14748E9" units="cm"/>`;
  const res = (name: string) => `<inkml:channelProperty channel="${name}" name="resolution" value="1000" units="1/cm"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?><inkml:ink xmlns:inkml="${INKML}"><inkml:definitions><inkml:context xml:id="ctx0"><inkml:inkSource xml:id="inkSrc0"><inkml:traceFormat>${channel('X')}${channel('Y')}</inkml:traceFormat><inkml:channelProperties>${res('X')}${res('Y')}</inkml:channelProperties></inkml:inkSource></inkml:context>${brushes.map((b, i) => `<inkml:brush xml:id="br${i}">${b}</inkml:brush>`).join('')}</inkml:definitions>${traces}</inkml:ink>`;
}

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const CM: Record<string, number> = { cm: 1, mm: 0.1, in: 2.54, m: 100, pt: 2.54 / 72 };

/**
 * The strokes of an InkML drawing, in points (from the origin of its own coordinates). Reads the channels X and Y with their
 * resolution and the difference encodings (`'` velocity, `"` acceleration) that Office writes.
 */
export function readInkml(xml: string): InkStroke[] {
  const tags = (name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g'))];
  const format = tags('traceFormat')[0]?.[2] ?? '';
  const channels = [...format.matchAll(/<(?:\w+:)?channel\b[^>]*>/g)].map((m) => ({ name: attr(m[0], 'name') ?? '', units: attr(m[0], 'units') }));
  if (!channels.length) channels.push({ name: 'X', units: undefined }, { name: 'Y', units: undefined });
  // centimetres per unit of a channel: by its resolution, or by its units (himetric when nothing says)
  const scale = (name: string): number => {
    const prop = [...xml.matchAll(/<(?:\w+:)?channelProperty\b[^>]*>/g)].find((m) => attr(m[0], 'channel') === name && attr(m[0], 'name') === 'resolution')?.[0];
    const unit = channels.find((c) => c.name === name)?.units;
    const res = prop ? Number(attr(prop, 'value')) : 0;
    const per = prop ? /^1\/(\w+)$/.exec(attr(prop, 'units') ?? '')?.[1] : undefined;
    if (res > 0 && per && CM[per] !== undefined) return CM[per]! / res;
    return res > 0 && unit && CM[unit] !== undefined ? CM[unit]! / res : 0.001;
  };
  const xi = channels.findIndex((c) => c.name === 'X');
  const yi = channels.findIndex((c) => c.name === 'Y');
  const kx = scale('X') * PT_PER_CM;
  const ky = scale('Y') * PT_PER_CM;

  const brushes = new Map<string, Omit<InkStroke, 'pts'>>();
  for (const m of tags('brush')) {
    const id = attr(m[1]!, 'xml:id');
    if (!id) continue;
    const props = new Map<string, { value: string; units?: string }>();
    for (const q of (m[2] ?? '').matchAll(/<(?:\w+:)?brushProperty\b[^>]*>/g)) props.set(attr(q[0], 'name') ?? '', { value: attr(q[0], 'value') ?? '', units: attr(q[0], 'units') });
    const size = (name: string): number | undefined => {
      const p = props.get(name);
      return p ? Number(p.value) * (CM[p.units ?? 'cm'] ?? 1) * PT_PER_CM : undefined;
    };
    const w = size('width') ?? 1;
    const h = size('height');
    const hl = props.get('rasterOp')?.value === 'maskPen';
    const clear = Number(props.get('transparency')?.value ?? 0);
    brushes.set(id, { color: (props.get('color')?.value ?? '#000000').toLowerCase(), w, ...(h !== undefined && Math.abs(h - w) > 0.01 ? { h } : {}), ...(hl ? { hl: true } : {}), ...(clear > 0 ? { a: Math.max(0, 1 - clear / 255) } : {}) });
  }

  const out: InkStroke[] = [];
  for (const m of tags('trace')) {
    const brush = brushes.get((attr(m[1]!, 'brushRef') ?? '').replace('#', '')) ?? { color: '#000000', w: 1 };
    const mode: string[] = [];
    const last: number[] = [];
    const speed: number[] = [];
    const pts: number[] = [];
    for (const point of (m[2] ?? '').split(',')) {
      const values: number[] = [];
      let i = 0;
      for (const t of point.matchAll(/([!'"]?)\s*(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[*?TF])/g)) {
        if (t[1]) mode[i] = t[1];
        const v = Number(t[2]);
        if (Number.isFinite(v)) {
          if (mode[i] === "'") {
            speed[i] = v;
            last[i] = (last[i] ?? 0) + v;
          } else if (mode[i] === '"') {
            speed[i] = (speed[i] ?? 0) + v;
            last[i] = (last[i] ?? 0) + speed[i]!;
          } else {
            speed[i] = v - (last[i] ?? v);
            last[i] = v;
          }
        }
        values[i] = last[i] ?? 0;
        i++;
      }
      if (i > Math.max(xi, yi)) pts.push(values[xi]! * kx, values[yi]! * ky);
    }
    if (pts.length) out.push({ ...brush, pts: pts.length === 2 ? [...pts, ...pts] : pts });
  }
  return out;
}

/** A drawing read from a file: `xfrm` is the box the slide gives it; the InkML is kept to write it back while it is not edited. */
export function inkFromFile(xml: string, xfrm: Xfrm | undefined): InkEl | null {
  const strokes = readInkml(xml);
  if (!strokes.length) return null;
  const el = inkElement(strokes);
  return { ...el, xfrm: xfrm ?? el.xfrm, inkml: xml };
}
