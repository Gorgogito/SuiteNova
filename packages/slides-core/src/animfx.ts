import { attrOf, findKid, findKids, kidsOf, parseXml, tagOf, textOfNode, type XNode } from '@suitenova/writer-core';
import { readClr } from './pptx/dml';
import type { Clr } from './types';

/*
 * The "behaviours" of an animation effect, as PowerPoint writes them inside the effect's time node, and their value at any moment.
 * Playing them (instead of imitating each preset by name) is what lets the show reproduce any effect of a file.
 */

export interface Tav {
  /** 0…1 */
  t: number;
  v: number | string;
  /** formula applied to the interpolated value (`$`) */
  fmla?: string;
}

export interface Behaviour {
  kind: 'set' | 'anim' | 'effect' | 'rot' | 'scale' | 'motion' | 'color';
  delay: number;
  dur: number;
  autoRev?: boolean;
  repeat?: number;
  accel?: number;
  decel?: number;
  /** `tmFilter`: how time runs inside the behaviour (bounces) */
  tmFilter?: [number, number][];
  /** the property a `set` or `anim` changes (`ppt_x`, `style.visibility`, `fillcolor`…) */
  attr?: string;
  tav?: Tav[];
  discrete?: boolean;
  from?: number | string;
  to?: number | string;
  by?: number | string;
  /** `animEffect` */
  filter?: string;
  out?: boolean;
  /** `animMotion`, in fractions of the slide */
  path?: string;
  /** `animScale`: percentages ×1000 */
  scale?: { from?: [number, number]; to?: [number, number]; by?: [number, number] };
  /** `animClr` */
  color?: { to?: Clr; hsl?: { h: number; s: number; l: number } };
}

// ------------------------------------------------------------------------------------------------ reading

const NS = 'xmlns:p="p" xmlns:a="a"';
const num = (s: string | undefined): number | undefined => (s === undefined || s === 'indefinite' ? undefined : Number(s));

function valueOf(n: XNode | undefined): number | string | undefined {
  if (!n) return undefined;
  for (const k of kidsOf(n)) {
    const v = attrOf(k, 'val');
    if (tagOf(k) === 'p:strVal' || tagOf(k) === 'strVal') return v ?? '';
    if (tagOf(k) === 'p:fltVal' || tagOf(k) === 'fltVal' || tagOf(k) === 'p:intVal' || tagOf(k) === 'intVal') return Number(v ?? 0);
    if (tagOf(k) === 'p:boolVal' || tagOf(k) === 'boolVal') return v === '1' || v === 'true' ? 1 : 0;
  }
  return undefined;
}

function readOne(n: XNode): Behaviour | undefined {
  const tag = tagOf(n).replace(/^p:/, '');
  const kinds: Record<string, Behaviour['kind']> = { set: 'set', anim: 'anim', animEffect: 'effect', animRot: 'rot', animScale: 'scale', animMotion: 'motion', animClr: 'color' };
  const kind = kinds[tag];
  if (!kind) return undefined;
  const bhvr = findKid(n, 'cBhvr');
  const ctn = findKid(bhvr, 'cTn');
  const st = findKid(findKid(ctn, 'stCondLst'), 'cond');
  const b: Behaviour = { kind, delay: num(st ? attrOf(st, 'delay') : undefined) ?? 0, dur: num(ctn ? attrOf(ctn, 'dur') : undefined) ?? 1 };
  const a = (name: string) => (ctn ? attrOf(ctn, name) : undefined);
  if (a('autoRev') === '1') b.autoRev = true;
  const rep = num(a('repeatCount'));
  if (rep !== undefined) b.repeat = rep / 1000;
  if (a('accel')) b.accel = Number(a('accel')) / 100000;
  if (a('decel')) b.decel = Number(a('decel')) / 100000;
  const filter = a('tmFilter');
  if (filter) b.tmFilter = filter.split(';').map((p) => p.split(',').map(Number) as [number, number]);
  const names = findKids(findKid(bhvr, 'attrNameLst'), 'attrName');
  if (names[0]) b.attr = textOfNode(names[0]) || undefined;
  if (kind === 'set') {
    b.to = valueOf(findKid(n, 'to'));
  } else if (kind === 'anim') {
    if (attrOf(n, 'calcmode') === 'discrete') b.discrete = true;
    const tavs = findKids(findKid(n, 'tavLst'), 'tav').map((t): Tav => {
      const fmla = attrOf(t, 'fmla');
      return { t: (num(attrOf(t, 'tm')) ?? 0) / 100000, v: valueOf(findKid(t, 'val')) ?? 0, ...(fmla ? { fmla } : {}) };
    });
    if (tavs.length) b.tav = tavs;
    for (const k of ['from', 'to', 'by'] as const) {
      const v = attrOf(n, k);
      if (v !== undefined) b[k] = v;
    }
  } else if (kind === 'effect') {
    b.filter = attrOf(n, 'filter');
    b.out = attrOf(n, 'transition') === 'out';
  } else if (kind === 'rot') {
    for (const k of ['from', 'to', 'by'] as const) {
      const v = num(attrOf(n, k));
      if (v !== undefined) b[k] = v / 60000;
    }
  } else if (kind === 'scale') {
    b.scale = {};
    for (const k of ['from', 'to', 'by'] as const) {
      const e = findKid(n, k);
      if (e) b.scale[k] = [(num(attrOf(e, 'x')) ?? 100000) / 100000, (num(attrOf(e, 'y')) ?? 100000) / 100000];
    }
  } else if (kind === 'motion') {
    b.path = attrOf(n, 'path');
  } else if (kind === 'color') {
    const to = findKid(n, 'to');
    const by = findKid(findKid(n, 'by'), 'hsl');
    b.color = {};
    const clr = to ? readClr(to) : undefined;
    if (clr) b.color.to = clr;
    if (by) b.color.hsl = { h: (num(attrOf(by, 'h')) ?? 0) / 60000, s: (num(attrOf(by, 's')) ?? 0) / 100000, l: (num(attrOf(by, 'l')) ?? 0) / 100000 };
  }
  return b;
}

/** The behaviours in the XML of an effect (the children of its `p:childTnLst`). */
export function behavioursOf(xml: string): Behaviour[] {
  const root = parseXml(`<p:x ${NS}>${xml}</p:x>`);
  const out: Behaviour[] = [];
  const walk = (n: XNode) => {
    const b = readOne(n);
    if (b) out.push(b);
    else for (const k of kidsOf(n)) walk(k);
  };
  for (const n of root) walk(n);
  return out;
}

/** How long an effect lasts, in milliseconds. */
export function effectDuration(list: Behaviour[]): number {
  let end = 0;
  for (const b of list) if (b.dur > 1) end = Math.max(end, b.delay + b.dur * (b.autoRev ? 2 : 1));
  return end || 1;
}

/** The same XML lasting `factor` times as long: every duration and delay, except the instant ones. */
export function scaleDurations(xml: string, factor: number): string {
  if (factor === 1) return xml;
  return xml.replace(/\b(dur|delay)="(\d+)"/g, (m, name: string, v: string) => (Number(v) <= 1 ? m : `${name}="${Math.max(2, Math.round(Number(v) * factor))}"`));
}

// ------------------------------------------------------------------------------------------------ formulas

export type Vars = Record<string, number>;

const FUNCTIONS: Record<string, (...a: number[]) => number> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, sqrt: Math.sqrt, pow: Math.pow, min: Math.min, max: Math.max, log: Math.log10, ln: Math.log, asin: Math.asin, acos: Math.acos, atan: Math.atan, exp: Math.exp, floor: Math.floor, ceil: Math.ceil };

/** A formula of PresentationML: `#ppt_x+.5`, `pow($,2)`, `0-#ppt_w/2`. Unknown names are zero. */
export function evaluate(text: string, vars: Vars): number {
  const tokens = text.match(/\d*\.?\d+(?:[eE][-+]?\d+)?|[#$]?[A-Za-z_][\w.]*|\$|[-+*/^(),]/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const primary = (): number => {
    const t = next();
    if (t === undefined) return 0;
    if (t === '(') {
      const v = sum();
      next();
      return v;
    }
    if (t === '-') return -power();
    if (t === '+') return power();
    if (/^[\d.]/.test(t)) return Number(t);
    const name = t.replace(/^#/, '');
    if (peek() === '(') {
      next();
      const args = [sum()];
      while (peek() === ',') (next(), args.push(sum()));
      next();
      return FUNCTIONS[name]?.(...args) ?? 0;
    }
    if (name === 'pi') return Math.PI;
    if (name === 'e') return Math.E;
    return vars[name] ?? 0;
  };
  const power = (): number => {
    const v = primary();
    if (peek() === '^') return (next(), v ** power());
    return v;
  };
  const product = (): number => {
    let v = power();
    while (peek() === '*' || peek() === '/') v = next() === '*' ? v * power() : v / power();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === '+' || peek() === '-') v = next() === '+' ? v + product() : v - product();
    return v;
  };
  const out = sum();
  return Number.isFinite(out) ? out : 0;
}

// ------------------------------------------------------------------------------------------------ motion paths

export interface PathSegment {
  /** 'L' ends at p[0]; 'C' has two control points and the end */
  c: 'M' | 'L' | 'C' | 'Z';
  p: [number, number][];
}

/** `M 0 0 L 0.25 0 C … Z E`, relative commands (lower case) resolved. */
export function parsePath(path: string): PathSegment[] {
  const tokens = path.match(/[A-Za-z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) ?? [];
  const out: PathSegment[] = [];
  let i = 0;
  let cur: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  const isNum = () => i < tokens.length && !/^[A-DF-Za-df-z]$/.test(tokens[i]!) && !/^[eE]$/.test(tokens[i]!);
  while (i < tokens.length) {
    const cmd = tokens[i++]!;
    const C = cmd.toUpperCase();
    const rel = cmd !== C;
    if (C === 'E') break;
    if (C === 'Z') {
      out.push({ c: 'Z', p: [start] });
      cur = start;
      continue;
    }
    const count = C === 'C' ? 3 : 1;
    while (isNum()) {
      const pts: [number, number][] = [];
      for (let k = 0; k < count; k++) {
        const x = Number(tokens[i++] ?? 0);
        const y = Number(tokens[i++] ?? 0);
        pts.push(rel ? [cur[0] + x, cur[1] + y] : [x, y]);
      }
      cur = pts[pts.length - 1]!;
      if (C === 'M') start = cur;
      out.push({ c: C as 'M' | 'L' | 'C', p: pts });
    }
  }
  return out;
}

export function pathString(segments: PathSegment[]): string {
  const f = (n: number) => String(Math.round(n * 1e5) / 1e5);
  return `${segments.map((s) => (s.c === 'Z' ? 'Z' : `${s.c} ${s.p.map(([x, y]) => `${f(x)} ${f(y)}`).join(' ')}`)).join(' ')} E`;
}

/** The path as a polyline, for measuring and drawing. */
export function pathPoints(segments: PathSegment[], steps = 24): [number, number][] {
  const out: [number, number][] = [];
  let cur: [number, number] = [0, 0];
  for (const s of segments) {
    if (s.c === 'C') {
      const [a, b, d] = s.p as [[number, number], [number, number], [number, number]];
      const from = cur;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        const at = (k: 0 | 1) => u * u * u * from[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t * t * t * d[k];
        out.push([at(0), at(1)]);
      }
      cur = d;
    } else {
      cur = s.p[0]!;
      out.push(cur);
    }
  }
  return out;
}

/** The point a fraction `t` of the way along the path (by length). */
export function pointAt(points: [number, number][], t: number): [number, number] {
  if (!points.length) return [0, 0];
  const lengths = points.map((p, i) => (i ? Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1]) : 0));
  let left = lengths.reduce((a, b) => a + b, 0) * Math.max(0, Math.min(1, t));
  for (let i = 1; i < points.length; i++) {
    const len = lengths[i]!;
    if (left <= len && len > 0) {
      const k = left / len;
      return [points[i - 1]![0] + (points[i]![0] - points[i - 1]![0]) * k, points[i - 1]![1] + (points[i]![1] - points[i - 1]![1]) * k];
    }
    left -= len;
  }
  return points[points.length - 1]!;
}

// ------------------------------------------------------------------------------------------------ the state at a moment

/** Where the object is and how big, as fractions of the slide: centre and size. */
export interface FxBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FxState {
  visible?: boolean;
  /** centre and size the effect asks for, as fractions of the slide */
  x: number;
  y: number;
  w: number;
  h: number;
  /** degrees */
  rotate: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  /** progress of each filter (0 hidden … 1 shown) */
  filters: { name: string; arg?: string; shown: number }[];
  colors: { attr: string; to?: Clr; hsl?: { h: number; s: number; l: number }; progress: number }[];
  styles: Record<string, string>;
}

/** 0…1 of a behaviour at `ms`, with auto-reverse, repeats and soft start and end; undefined before it begins. */
export function progress(b: Behaviour, ms: number): number | undefined {
  const local = ms - b.delay;
  if (local < 0) return undefined;
  const dur = Math.max(1, b.dur);
  const cycle = dur * (b.autoRev ? 2 : 1);
  const total = cycle * (b.repeat ?? 1);
  let inCycle = local >= total ? (b.autoRev ? 0 : dur) : local % cycle;
  if (inCycle > dur) inCycle = cycle - inCycle;
  let t = Math.min(1, inCycle / dur);
  const a = b.accel ?? 0;
  const d = b.decel ?? 0;
  if (a || d) {
    // constant acceleration, cruise, constant deceleration
    const speed = 1 / (1 - a / 2 - d / 2);
    if (a && t < a) t = (speed * t * t) / (2 * a);
    else if (d && t > 1 - d) t = 1 - (speed * (1 - t) * (1 - t)) / (2 * d);
    else t = speed * (t - a / 2);
  }
  const f = b.tmFilter;
  if (f && f.length > 1) {
    let i = 0;
    while (i < f.length - 2 && f[i + 1]![0] <= t) i++;
    const [x0, y0] = f[i]!;
    const [x1, y1] = f[i + 1]!;
    t = x1 > x0 ? y0 + ((y1 - y0) * (t - x0)) / (x1 - x0) : y1;
  }
  return t;
}

/** A number written as a formula (`#ppt_x+.5`, `(ppt_w)`) worked out; words stay words. */
const valueIn = (v: number | string, vars: Vars): number | string => (typeof v === 'number' || !/ppt_|[#$]|^[\d\s.()+*/-]+$/.test(v) || v === '' ? v : evaluate(v, vars));

function interpolate(b: Behaviour, t: number, vars: Vars): number | string {
  const value = (v: number | string) => valueIn(v, vars);
  if (b.tav) {
    let i = 0;
    // the last key closes the last span: its formula is the one of the span's first key
    while (i < b.tav.length - 2 && b.tav[i + 1]!.t <= t) i++;
    const a = b.tav[i]!;
    const z = b.tav[Math.min(i + 1, b.tav.length - 1)]!;
    const va = value(a.v);
    const vz = value(z.v);
    const k = z.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (z.t - a.t))) : 0;
    const out = typeof va === 'number' && typeof vz === 'number' && !b.discrete ? va + (vz - va) * k : k >= 1 ? vz : va;
    return a.fmla && typeof out === 'number' ? evaluate(a.fmla, { ...vars, $: out }) : out;
  }
  const base = vars[b.attr ?? ''] ?? 0;
  const from = b.from !== undefined ? value(b.from) : base;
  if (b.to !== undefined) {
    const to = value(b.to);
    return typeof from === 'number' && typeof to === 'number' ? from + (to - from) * t : to;
  }
  if (b.by !== undefined) return Number(from) + Number(value(b.by)) * t;
  return from;
}

/** The state an effect's behaviours give the object `ms` milliseconds after the effect starts. */
export function stateAt(list: Behaviour[], ms: number, box: FxBox): FxState {
  const vars: Vars = { ppt_x: box.x, ppt_y: box.y, ppt_w: box.w, ppt_h: box.h, 'style.opacity': 1, 'style.rotation': 0, r: 0 };
  const s: FxState = { x: box.x, y: box.y, w: box.w, h: box.h, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1, filters: [], colors: [], styles: {} };
  for (const b of list) {
    const t = progress(b, ms);
    if (t === undefined) continue;
    switch (b.kind) {
      case 'set':
      case 'anim': {
        const v = b.kind === 'set' ? (b.to === undefined ? undefined : valueIn(b.to, vars)) : interpolate(b, t, vars);
        if (v === undefined) break;
        const attr = b.attr ?? '';
        if (attr === 'style.visibility') s.visible = v === 'visible';
        else if (attr === 'ppt_x') s.x = Number(v);
        else if (attr === 'ppt_y') s.y = Number(v);
        else if (attr === 'ppt_w') s.w = Number(v);
        else if (attr === 'ppt_h') s.h = Number(v);
        else if (attr === 'style.rotation' || attr === 'r') s.rotate = Number(v);
        else if (attr === 'style.opacity') s.opacity = Number(v);
        else s.styles[attr] = String(v);
        break;
      }
      case 'effect': {
        const m = /^(\w+)(?:\(([^)]*)\))?/.exec(b.filter ?? 'fade');
        s.filters.push({ name: m?.[1] ?? 'fade', ...(m?.[2] ? { arg: m[2] } : {}), shown: b.out ? 1 - t : t });
        break;
      }
      case 'rot':
        s.rotate += b.to !== undefined ? Number(b.from ?? 0) + (Number(b.to) - Number(b.from ?? 0)) * t : Number(b.by ?? 0) * t;
        break;
      case 'scale': {
        const from = b.scale?.from ?? [1, 1];
        const to = b.scale?.to ?? (b.scale?.by ? [from[0] * b.scale.by[0], from[1] * b.scale.by[1]] : from);
        const x = from[0] + (to[0]! - from[0]) * t;
        const y = from[1] + (to[1]! - from[1]) * t;
        // one that says where it starts replaces what came before; a relative one adds to it
        if (b.scale?.from) [s.scaleX, s.scaleY] = [x, y];
        else [s.scaleX, s.scaleY] = [s.scaleX * x, s.scaleY * y];
        break;
      }
      case 'motion': {
        const [dx, dy] = pointAt(pathPoints(parsePath(b.path ?? '')), t);
        s.x += dx;
        s.y += dy;
        break;
      }
      case 'color':
        if (b.color) s.colors.push({ attr: b.attr ?? 'fillcolor', ...b.color, progress: t });
        break;
    }
  }
  return s;
}
