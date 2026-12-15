import * as CFB from 'cfb';
import { newDeck, newId } from './defaults';
import { docFromText, makeDoc, type ParaSpec } from './text';
import type { Deck, Fill, Ln, ParaProps, PicEl, RunProps, ShapeEl, Slide, SlideElement, Xfrm } from './types';

/*
 * PowerPoint 97-2003 (.ppt), read only. From the binary records ([MS-PPT], [MS-ODRAW]): the slides in order, their size, the
 * shapes with their position, outline and fill, pictures, the text with its basic formatting, the background and the notes.
 * Groups are opened into their shapes; charts, tables, SmartArt and objects appear only as what they are drawn with; masters,
 * animations and transitions are not read. A file without the records needed for that gives the text of its slides only.
 */

const SLIDE_PERSIST = 0x03f3;
const SLIDE_LIST = 0x0ff0;
const TEXT_HEADER = 0x0f9f;
const TEXT_CHARS = 0x0fa0;
const TEXT_BYTES = 0x0fa8;
const STYLE_TEXT = 0x0fa1;
const OUTLINE_REF = 0x0f9e;
const PLACEHOLDER = 0x0bc3;
const DOCUMENT = 0x03e8;
const DOCUMENT_ATOM = 0x03e9;
const SLIDE_ATOM = 0x03ef;
const SHOW_INFO = 0x03f9;
const COLOR_SCHEME = 0x07f0;
const FONT_ENTITY = 0x0fb7;
const USER_EDIT = 0x0ff5;
const PERSIST_DIR = 0x1772;
const CURRENT_USER = 0x0ff6;
const DG = 0xf002;
const SPGR = 0xf003;
const SP = 0xf004;
const FBSE = 0xf007;
const FSPGR = 0xf009;
const FSP = 0xf00a;
const FOPT = 0xf00b;
const CLIENT_TEXTBOX = 0xf00d;
const CHILD_ANCHOR = 0xf00f;
const CLIENT_ANCHOR = 0xf010;
const CLIENT_DATA = 0xf011;

/** MSOSPT shape types → preset geometry */
const SHAPES: Record<number, string> = {
  1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon',
  11: 'plus', 12: 'star5', 13: 'rightArrow', 15: 'homePlate', 16: 'cube', 19: 'arc', 20: 'line', 22: 'can', 23: 'donut', 32: 'straightConnector1',
  56: 'pentagon', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow',
  69: 'leftRightArrow', 70: 'upDownArrow', 84: 'bevel', 87: 'leftBrace', 88: 'rightBrace', 92: 'star24', 96: 'smileyFace', 106: 'cloudCallout',
  109: 'flowChartProcess', 110: 'flowChartDecision', 116: 'flowChartTerminator', 183: 'sun', 184: 'moon', 202: 'rect',
};

interface Rec {
  ver: number;
  inst: number;
  type: number;
  /** start and end of the body */
  at: number;
  end: number;
}

interface Stream {
  b: Uint8Array;
  dv: DataView;
}
const stream = (b: Uint8Array): Stream => ({ b, dv: new DataView(b.buffer, b.byteOffset, b.byteLength) });

function recAt(s: Stream, p: number, limit = s.b.length): Rec | null {
  if (p < 0 || p + 8 > limit) return null;
  const vi = s.dv.getUint16(p, true);
  const len = s.dv.getUint32(p + 4, true);
  if (p + 8 + len > limit) return null;
  return { ver: vi & 0xf, inst: vi >> 4, type: s.dv.getUint16(p + 2, true), at: p + 8, end: p + 8 + len };
}
function kids(s: Stream, r: { at: number; end: number }): Rec[] {
  const out: Rec[] = [];
  for (let p = r.at; ; ) {
    const c = recAt(s, p, r.end);
    if (!c) return out;
    out.push(c);
    p = c.end;
  }
}
const kid = (s: Stream, r: Rec | undefined, type: number, inst?: number): Rec | undefined => (r ? kids(s, r).find((c) => c.type === type && (inst === undefined || c.inst === inst)) : undefined);
const find = (s: Stream, r: Rec, type: number): Rec | undefined => {
  for (const c of kids(s, r)) {
    if (c.type === type) return c;
    if (c.ver === 0xf) {
      const hit = find(s, c, type);
      if (hit) return hit;
    }
  }
  return undefined;
};

const utf16 = (s: Stream, r: Rec) => new TextDecoder('utf-16le').decode(s.b.subarray(r.at, r.end));
const latin = (s: Stream, r: Rec) => new TextDecoder('windows-1252').decode(s.b.subarray(r.at, r.end));
const clean = (t: string) => t.replace(/\u0000/g, '');
const pt = (master: number) => master / 8;

interface TextRec {
  /** 0 title, 1 body, 2 notes, 4 other, 5 centred body, 6 centred title… */
  type: number;
  text: string;
  style?: Rec;
}

/** The texts that follow one another in a text box or in the slide list. */
function texts(s: Stream, recs: Rec[]): TextRec[] {
  const out: TextRec[] = [];
  let type = 4;
  for (const r of recs) {
    if (r.type === TEXT_HEADER && r.end - r.at >= 4) type = s.dv.getUint32(r.at, true);
    else if (r.type === TEXT_CHARS) out.push({ type, text: clean(utf16(s, r)) });
    else if (r.type === TEXT_BYTES) out.push({ type, text: clean(latin(s, r)) });
    else if (r.type === STYLE_TEXT && out.length) out[out.length - 1]!.style = r;
  }
  return out;
}

interface Scheme {
  colors: string[];
}
const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
function scheme(s: Stream, container: Rec | undefined): Scheme {
  const r = container ? kids(s, container).find((c) => c.type === COLOR_SCHEME && c.inst === 1) : undefined;
  const colors = ['#ffffff', '#000000', '#808080', '#000000', '#bbe0e3', '#333399', '#009999', '#99cc00'];
  if (r && r.end - r.at >= 32) for (let i = 0; i < 8; i++) colors[i] = hex(s.b[r.at + i * 4]!, s.b[r.at + i * 4 + 1]!, s.b[r.at + i * 4 + 2]!);
  return { colors };
}

/** The runs and paragraphs of a text box with its StyleTextPropAtom (bold, italic, underline, size, colour, font, alignment, level). */
function richDoc(s: Stream, t: TextRec, sch: Scheme, fonts: Map<number, string>): unknown {
  const text = t.text;
  const paraRuns: { n: number; lvl: number; p: ParaProps }[] = [];
  const charRuns: { n: number; r: RunProps }[] = [];
  const st = t.style;
  if (st) {
    let p = st.at;
    const u16 = () => ((p += 2), s.dv.getUint16(p - 2, true));
    const u32 = () => ((p += 4), s.dv.getUint32(p - 4, true));
    let n = 0;
    while (n < text.length + 1 && p + 10 <= st.end) {
      const count = u32();
      const lvl = u16();
      const mask = u32();
      const props: ParaProps = {};
      if (mask & 0x000f) {
        const flags = u16();
        if (mask & 0x0001 && !(flags & 1)) props.bullet = { kind: 'none' };
      }
      if (mask & 0x0080) {
        const ch = String.fromCharCode(u16());
        props.bullet = props.bullet ?? { kind: 'char', char: ch };
      }
      if (mask & 0x0010) p += 2;
      if (mask & 0x0040) p += 2;
      if (mask & 0x0020) p += 4;
      if (mask & 0x0800) {
        const a = u16();
        props.algn = a === 1 ? 'ctr' : a === 2 ? 'r' : a === 3 ? 'just' : 'l';
      }
      for (const bit of [0x1000, 0x2000, 0x4000, 0x0100, 0x0400, 0x8000]) if (mask & bit) p += 2;
      if (mask & 0x100000) {
        const tabs = u16();
        p += tabs * 4;
      }
      if (mask & 0x10000) p += 2;
      if (mask & 0xe0000) p += 2;
      if (mask & 0x200000) p += 2;
      paraRuns.push({ n: count, lvl, p: props });
      n += count;
    }
    n = 0;
    while (n < text.length + 1 && p + 8 <= st.end) {
      const count = u32();
      const mask = u32();
      const r: RunProps = {};
      if (mask & 0xffff) {
        const f = u16();
        if (mask & 0x0001 && f & 1) r.b = true;
        if (mask & 0x0002 && f & 2) r.i = true;
        if (mask & 0x0004 && f & 4) r.u = 'sng';
      }
      if (mask & 0x10000) {
        const name = fonts.get(u16());
        if (name && !name.startsWith('+')) r.latin = name;
      }
      if (mask & 0x200000) p += 2;
      if (mask & 0x400000) p += 2;
      if (mask & 0x800000) p += 2;
      if (mask & 0x20000) r.sz = u16();
      if (mask & 0x40000) {
        const [cr, cg, cb, index] = [s.b[p]!, s.b[p + 1]!, s.b[p + 2]!, s.b[p + 3]!];
        p += 4;
        const rgb = index === 0xfe ? hex(cr, cg, cb) : sch.colors[index];
        if (rgb) r.color = { rgb };
      }
      if (mask & 0x80000) {
        const v = s.dv.getInt16(p, true);
        p += 2;
        if (v) r.baseline = v;
      }
      charRuns.push({ n: count, r });
      n += count;
    }
  }
  const paras: ParaSpec[] = [];
  let at = 0;
  let pi = 0;
  let pUsed = 0;
  let ci = 0;
  let cUsed = 0;
  for (const line of text.split('\r')) {
    while (paraRuns[pi] && pUsed + paraRuns[pi]!.n <= at) pUsed += paraRuns[pi++]!.n;
    const para = paraRuns[pi];
    const runs: NonNullable<ParaSpec['runs']> = [];
    let buf = '';
    let cur: RunProps | undefined;
    const flush = () => {
      if (buf) runs.push({ text: buf, r: cur });
      buf = '';
    };
    let end: RunProps | undefined;
    for (let k = 0; k <= line.length; k++, at++) {
      while (charRuns[ci] && cUsed + charRuns[ci]!.n <= at) cUsed += charRuns[ci++]!.n;
      const r = charRuns[ci]?.r;
      if (k === line.length) {
        end = r;
        continue;
      }
      if (r !== cur) {
        flush();
        cur = r;
      }
      if (line[k] === '\u000b') {
        flush();
        runs.push({ br: true, r });
      } else buf += line[k];
    }
    flush();
    paras.push({ runs, lvl: para?.lvl ?? 0, p: para?.p, end });
  }
  return makeDoc(paras).toJSON();
}

interface Ctx {
  s: Stream;
  pictures: Stream | null;
  /** 1-based: the offset of each picture in the Pictures stream */
  blips: number[];
  fonts: Map<number, string>;
  deck: Deck;
  assets: Map<number, string>;
  skipped: Set<string>;
}

function asset(ctx: Ctx, pib: number): string | undefined {
  const hit = ctx.assets.get(pib);
  if (hit) return hit;
  const pics = ctx.pictures;
  const off = ctx.blips[pib - 1];
  const r = pics && off !== undefined ? recAt(pics, off) : null;
  if (!pics || !r) return undefined;
  // JPEG or PNG: one or two 16-byte identifiers (odd instance) and a tag byte before the picture
  const mime = r.type === 0xf01d || r.type === 0xf02a ? 'image/jpeg' : r.type === 0xf01e ? 'image/png' : null;
  if (!mime) {
    ctx.skipped.add('imágenes en formatos de Windows (EMF, WMF o BMP)');
    return undefined;
  }
  const id = newId('a');
  ctx.deck.assets[id] = { id, mime, data: pics.b.slice(r.at + (r.inst & 1 ? 33 : 17), r.end), name: `imagen.${mime === 'image/png' ? 'png' : 'jpg'}` };
  ctx.assets.set(pib, id);
  return id;
}

/** The properties of a shape: id → value (simple ones). */
function options(s: Stream, sp: Rec): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of kids(s, sp)) {
    if (r.type !== FOPT && r.type !== 0xf122 && r.type !== 0xf121) continue;
    for (let i = 0; i < r.inst && r.at + i * 6 + 6 <= r.end; i++) out.set(s.dv.getUint16(r.at + i * 6, true) & 0x3fff, s.dv.getInt32(r.at + i * 6 + 2, true));
  }
  return out;
}

function color(v: number, sch: Scheme): string {
  const u = v >>> 0;
  if (u >>> 24 === 0x08) return sch.colors[u & 0xff] ?? '#000000';
  return hex(u & 0xff, (u >>> 8) & 0xff, (u >>> 16) & 0xff);
}
/** A boolean property: its value when the file sets it (the high half says which bits are set), else the default. */
const flag = (o: Map<number, number>, id: number, bit: number, def: boolean): boolean => {
  const v = o.get(id);
  return v !== undefined && v & (bit << 16) ? !!(v & bit) : def;
};

function anchorOf(s: Stream, sp: Rec, map: (x: number, y: number) => [number, number]): Xfrm | null {
  const child = kid(s, sp, CHILD_ANCHOR);
  const client = kid(s, sp, CLIENT_ANCHOR);
  let x1: number;
  let y1: number;
  let x2: number;
  let y2: number;
  if (child && child.end - child.at >= 16) {
    [x1, y1] = map(s.dv.getInt32(child.at, true), s.dv.getInt32(child.at + 4, true));
    [x2, y2] = map(s.dv.getInt32(child.at + 8, true), s.dv.getInt32(child.at + 12, true));
  } else if (client) {
    const small = client.end - client.at === 8;
    const v = (i: number) => (small ? s.dv.getInt16(client.at + i * 2, true) : s.dv.getInt32(client.at + i * 4, true));
    // top, left, right, bottom
    [x1, y1, x2, y2] = [v(1), v(0), v(2), v(3)];
  } else return null;
  return { x: pt(Math.min(x1, x2)), y: pt(Math.min(y1, y2)), w: pt(Math.abs(x2 - x1)), h: pt(Math.abs(y2 - y1)) };
}

interface Found {
  shapes: SlideElement[];
  /** for the placeholders: what they are */
  roles: Map<string, 'title' | 'body'>;
  /** a centred title or a subtitle: the slide is a title slide */
  cover: boolean;
}

function readShapes(ctx: Ctx, dg: Rec, sch: Scheme, outline: TextRec[]): Found {
  const { s } = ctx;
  const found: Found = { shapes: [], roles: new Map(), cover: false };
  const shape = (sp: Rec, map: (x: number, y: number) => [number, number]) => {
    const fsp = kid(s, sp, FSP);
    if (!fsp) return;
    const flags = s.dv.getUint32(fsp.at + 4, true);
    if (flags & 0x0005 || flags & 0x0400) return; // the group itself, the patriarch or the background
    const type = fsp.inst;
    const o = options(s, sp);
    if (flag(o, 959, 0x0002, false)) return; // hidden
    let xfrm = anchorOf(s, sp, map);
    if (!xfrm) return;
    const rot = ((o.get(4) ?? 0) / 65536 + 360) % 360;
    if (rot) {
      // turned near 90° or 270°, the anchor holds the box as it looks: swap its sides about the centre
      if ((rot >= 45 && rot < 135) || (rot >= 225 && rot < 315)) xfrm = { x: xfrm.x + (xfrm.w - xfrm.h) / 2, y: xfrm.y + (xfrm.h - xfrm.w) / 2, w: xfrm.h, h: xfrm.w };
      xfrm.rot = Math.round(rot * 100) / 100;
    }
    if (flags & 0x0040) xfrm.flipH = true;
    if (flags & 0x0080) xfrm.flipV = true;

    const data = kid(s, sp, CLIENT_DATA);
    const ph = data ? kid(s, data, PLACEHOLDER) : undefined;
    const phId = ph ? s.b[ph.at + 4]! : 0;
    const box = kid(s, sp, CLIENT_TEXTBOX);
    let text: TextRec | undefined;
    if (box) {
      const inside = kids(s, box);
      const ref = inside.find((r) => r.type === OUTLINE_REF);
      if (ref) {
        text = outline[s.dv.getInt32(ref.at, true)];
        const style = inside.find((r) => r.type === STYLE_TEXT);
        if (text && style) text = { ...text, style };
      } else text = texts(s, inside)[0];
    }
    const pib = o.get(260);
    const lineOn = flag(o, 511, 0x0008, !(ph || type === 202 || type === 75));
    const fillOn = flag(o, 447, 0x0010, !(ph || type === 202 || type === 75 || type === 20 || type === 32));
    const fill: Fill = fillOn ? { t: 'solid', c: { rgb: color(o.get(385) ?? 0x08000004, sch) } } : { t: 'none' };
    const ln: Ln = lineOn ? { w: (o.get(459) ?? 9525) / 12700, fill: { t: 'solid', c: { rgb: color(o.get(448) ?? 0x08000001, sch) } } } : { fill: { t: 'none' } };

    if (pib) {
      const src = asset(ctx, pib);
      if (src) {
        const pic: PicEl = { kind: 'pic', id: newId(), name: 'Imagen', src, xfrm, ...(lineOn ? { ln } : {}) };
        found.shapes.push(pic);
      } else if (type === 75) ctx.skipped.add('objetos sin una imagen que se pueda mostrar');
      return;
    }
    const prst = SHAPES[type] ?? (type === 0 ? null : 'rect');
    if (!prst) {
      ctx.skipped.add('formas libres');
      return;
    }
    if (!SHAPES[type]) ctx.skipped.add('algunas formas (quedan como rectángulos)');
    const role = phId === 13 || phId === 15 || phId === 17 ? 'title' : [14, 16, 18, 19].includes(phId) ? 'body' : undefined;
    const centred = text && (text.type === 5 || text.type === 6);
    const el: ShapeEl = {
      kind: 'shape',
      id: newId(),
      name: role === 'title' ? 'Título' : role === 'body' ? 'Contenido' : type === 202 ? 'Cuadro de texto' : prst,
      geom: { prst },
      xfrm,
      fill,
      ln,
      ...(type === 202 ? { isTextBox: true } : {}),
    };
    if (text) {
      // what the masters give by default is not read: a plain box is 18 pt black text from the top left
      el.text = { body: type === 202 || ph ? { wrap: 'square' } : { wrap: 'square', anchor: 'ctr' }, doc: richDoc(s, text, sch, ctx.fonts) as never };
      if (!ph && type !== 202 && !text.style) el.text.doc = docFromText(text.text.replace(/\r/g, '\n'), { algn: 'ctr' }) as never;
      if (centred) el.text.body.anchor = el.text.body.anchor ?? 'ctr';
    }
    if (role) found.roles.set(el.id, role);
    if (phId === 15 || phId === 16) found.cover = true;
    found.shapes.push(el);
  };

  const group = (spgr: Rec, map: (x: number, y: number) => [number, number]) => {
    let inner = map;
    let first = true;
    for (const r of kids(s, spgr)) {
      if (r.type === SP) {
        if (first) {
          first = false;
          // a group maps the coordinates of its children onto its own anchor
          const own = kid(s, r, FSPGR);
          const patriarch = (kid(s, r, FSP) ? s.dv.getUint32(kid(s, r, FSP)!.at + 4, true) : 0) & 0x0004;
          const box = patriarch ? null : anchorOf(s, r, map);
          if (own && box) {
            const [l, t, rr, b] = [0, 4, 8, 12].map((o) => s.dv.getInt32(own.at + o, true)) as [number, number, number, number];
            const kx = rr === l ? 1 : (box.w * 8) / (rr - l);
            const ky = b === t ? 1 : (box.h * 8) / (b - t);
            inner = (x, y) => [box.x * 8 + (x - l) * kx, box.y * 8 + (y - t) * ky];
          }
        }
        shape(r, inner);
      } else if (r.type === SPGR) group(r, inner);
    }
  };
  const top = kid(s, dg, SPGR);
  if (top) group(top, (x, y) => [x, y]);
  return found;
}

function background(ctx: Ctx, dg: Rec | undefined, sch: Scheme): string | undefined {
  if (!dg) return undefined;
  const sp = kids(ctx.s, dg).find((r) => r.type === SP);
  if (!sp) return undefined;
  const o = options(ctx.s, sp);
  const v = o.get(385);
  return v === undefined ? sch.colors[0] : color(v, sch);
}

/** Everything the records give. Throws when they are not there. */
function readFull(main: Uint8Array, user: Uint8Array, pictures: Uint8Array | null): { deck: Deck; warnings: string[] } {
  const s = stream(main);
  const us = stream(user);
  const cu = recAt(us, 0);
  if (!cu || cu.type !== CURRENT_USER) throw new Error('sin usuario actual');
  // every save appends an edit: the newest directory entry of each object wins
  const persist = new Map<number, number>();
  let docId = 0;
  const seen = new Set<number>();
  for (let off = us.dv.getUint32(cu.at + 8, true); off && !seen.has(off); ) {
    seen.add(off);
    const edit = recAt(s, off);
    if (!edit || edit.type !== USER_EDIT) break;
    docId ||= s.dv.getUint32(edit.at + 16, true);
    const dir = recAt(s, s.dv.getUint32(edit.at + 12, true));
    if (dir?.type === PERSIST_DIR) {
      for (let p = dir.at; p + 4 <= dir.end; ) {
        const head = s.dv.getUint32(p, true);
        p += 4;
        for (let i = 0; i < head >>> 20 && p + 4 <= dir.end; i++, p += 4) {
          const id = (head & 0xfffff) + i;
          if (!persist.has(id)) persist.set(id, s.dv.getUint32(p, true));
        }
      }
    }
    off = s.dv.getUint32(edit.at + 8, true);
  }
  const object = (id: number) => recAt(s, persist.get(id) ?? -1);
  const doc = object(docId);
  if (!doc || doc.type !== DOCUMENT) throw new Error('sin documento');

  const fonts = new Map<number, string>();
  const collect = (r: Rec) => {
    for (const c of kids(s, r)) {
      if (c.type === FONT_ENTITY) fonts.set(c.inst, clean(utf16(s, { ...c, end: Math.min(c.end, c.at + 64) })).split('\u0000')[0]!);
      else if (c.ver === 0xf) collect(c);
    }
  };
  collect(doc);

  const blips: number[] = [];
  const store = find(s, doc, 0xf001);
  if (store) for (const r of kids(s, store)) blips.push(r.type === FBSE && r.end - r.at >= 32 ? s.dv.getUint32(r.at + 28, true) : -1);

  interface Listed {
    persistId: number;
    id: number;
    outline: TextRec[];
  }
  const list = (instance: number): Listed[] => {
    const container = kid(s, doc, SLIDE_LIST, instance);
    const out: { persistId: number; id: number; recs: Rec[] }[] = [];
    if (container)
      for (const r of kids(s, container)) {
        if (r.type === SLIDE_PERSIST) out.push({ persistId: s.dv.getUint32(r.at, true), id: s.dv.getUint32(r.at + 12, true), recs: [] });
        else out[out.length - 1]?.recs.push(r);
      }
    return out.map((x) => ({ persistId: x.persistId, id: x.id, outline: texts(s, x.recs) }));
  };
  const masters = new Map(list(1).map((m) => [m.id, m.persistId]));
  const notes = new Map(list(2).map((n) => [n.id, n.persistId]));
  const slides = list(0);
  if (!slides.length) throw new Error('sin diapositivas');

  const deck = newDeck();
  const atom = kid(s, doc, DOCUMENT_ATOM);
  if (atom) {
    const w = pt(s.dv.getInt32(atom.at, true));
    const h = pt(s.dv.getInt32(atom.at + 4, true));
    if (w > 0 && h > 0) deck.size = { w, h };
  }
  const ctx: Ctx = { s, pictures: pictures ? stream(pictures) : null, blips, fonts, deck, assets: new Map(), skipped: new Set() };
  const layoutFor: Record<number, string> = { 0: 'title', 1: 'obj', 7: 'titleOnly', 8: 'twoObj', 16: 'blank' };
  const blank = deck.layouts.find((l) => l.type === 'blank') ?? deck.layouts[deck.layouts.length - 1]!;

  const made: Slide[] = [];
  for (const entry of slides) {
    const c = object(entry.persistId);
    if (!c) continue;
    const info = kid(s, c, SLIDE_ATOM);
    const masterRef = info ? s.dv.getUint32(info.at + 12, true) : 0;
    const notesRef = info ? s.dv.getUint32(info.at + 16, true) : 0;
    const slideFlags = info ? s.dv.getUint16(info.at + 20, true) : 0;
    const master = object(masters.get(masterRef) ?? -1) ?? undefined;
    const sch = slideFlags & 0x0002 && master ? scheme(s, master) : scheme(s, c);
    const drawing = find(s, c, DG);
    const found: Found = drawing ? readShapes(ctx, drawing, sch, entry.outline) : { shapes: [], roles: new Map(), cover: false };
    // the layout the file names, or the one its placeholders ask for (PowerPoint often writes «blank» for all)
    const roles = [...found.roles.values()];
    const titles = roles.filter((r) => r === 'title').length;
    const bodies = roles.length - titles;
    const wanted = found.cover ? 'title' : bodies > 1 ? 'twoObj' : bodies ? 'obj' : titles ? 'titleOnly' : layoutFor[info ? s.dv.getUint32(info.at, true) : 16];
    const layout = deck.layouts.find((l) => l.type === wanted) ?? blank;

    // placeholders take their identity from the layout, so that titles are titles
    const taken = new Set<string>();
    const shapes = found.shapes.map((el) => {
      const role = found.roles.get(el.id);
      if (el.kind !== 'shape' || !role) return el;
      const like = layout.shapes.find((x): x is ShapeEl => x.kind === 'shape' && !!x.ph && !taken.has(x.id) && (role === 'title' ? x.ph.type === 'title' || x.ph.type === 'ctrTitle' : ['body', 'obj', 'subTitle'].includes(x.ph.type)));
      if (!like) return el;
      taken.add(like.id);
      const plain = { ...el, ph: like.ph };
      delete plain.fill;
      delete plain.ln;
      if (plain.text) plain.text = { ...plain.text, body: {} };
      return plain;
    });

    const slide: Slide = { id: newId('s'), layoutId: layout.id, shapes };
    const show = kid(s, c, SHOW_INFO);
    if (show && show.end - show.at >= 12 && s.dv.getUint16(show.at + 10, true) & 0x0004) slide.hidden = true;
    const bgFrom = slideFlags & 0x0004 && master ? find(s, master, DG) : drawing;
    const bg = background(ctx, bgFrom, slideFlags & 0x0004 && master ? scheme(s, master) : sch);
    if (bg && bg !== '#ffffff') slide.bg = { fill: { t: 'solid', c: { rgb: bg } } };
    const n = notesRef ? object(notes.get(notesRef) ?? -1) : null;
    const nd = n ? find(s, n, DG) : undefined;
    if (nd) {
      const found2 = readShapes({ ...ctx, skipped: new Set() }, nd, sch, []);
      const body = found2.shapes.find((e): e is ShapeEl => e.kind === 'shape' && !!e.text);
      if (body?.text) slide.notes = { body: {}, doc: body.text.doc };
    }
    made.push(slide);
  }
  if (!made.length) throw new Error('sin diapositivas');
  deck.slides = made;
  const lost = ctx.skipped.size ? ` Además: no se muestran o se simplifican ${[...ctx.skipped].join(', ')}.` : '';
  return {
    deck,
    warnings: [`Archivo .ppt (formato binario antiguo): se importan las diapositivas con sus formas, imágenes, texto con formato básico, fondo de color y notas. El patrón, los temas, las animaciones y las transiciones no se leen, y los gráficos, las tablas y el SmartArt quedan como las formas con que se dibujan o como imagen.${lost}`],
  };
}

/** Only the text of the slide list: for files that lack the records the full reader needs. */
function readText(main: Uint8Array): { deck: Deck; warnings: string[] } {
  const s = stream(main);
  const slides: { title?: string; body: string[] }[] = [];
  const walk = (r: { at: number; end: number }, listed: boolean) => {
    let cur: { title?: string; body: string[] } | null = null;
    let type = 4;
    for (const c of kids(s, r)) {
      if (c.ver === 0xf) walk(c, c.type === SLIDE_LIST ? c.inst === 0 : listed);
      else if (!listed) continue;
      else if (c.type === SLIDE_PERSIST) {
        cur = { body: [] };
        slides.push(cur);
        type = 4;
      } else if (c.type === TEXT_HEADER && c.end - c.at >= 4) type = s.dv.getUint32(c.at, true);
      else if (cur && (c.type === TEXT_CHARS || c.type === TEXT_BYTES)) {
        const parts = clean(c.type === TEXT_CHARS ? utf16(s, c) : latin(s, c)).split(/[\r\u000b]/);
        if (type === 0 || type === 6) cur.title = [cur.title, ...parts].filter(Boolean).join(' ');
        else if (type !== 2) cur.body.push(...parts.filter((x, _i, a) => x.length || a.length === 1));
      }
    }
  };
  walk({ at: 0, end: s.b.length }, false);
  if (!slides.length) throw new Error('No se encontró texto de diapositivas en el archivo .ppt.');

  const deck = newDeck();
  const obj = deck.layouts.find((l) => l.type === 'obj') ?? deck.layouts[1] ?? deck.layouts[0]!;
  deck.slides = slides.map((x) => ({
    id: newId('s'),
    layoutId: obj.id,
    shapes: obj.shapes.flatMap((e) => {
      if (e.kind !== 'shape' || !e.ph) return [];
      const title = e.ph.type === 'title' || e.ph.type === 'ctrTitle';
      const content = title ? x.title : ['body', 'obj', 'subTitle'].includes(e.ph.type) ? x.body.join('\n') : '';
      return content ? [{ ...e, id: newId(), xfrm: undefined, text: { body: {}, doc: docFromText(content) as never } }] : [];
    }),
  }));
  return { deck, warnings: ['Archivo .ppt (formato binario antiguo): solo se ha importado el texto de los títulos y de los cuerpos de las diapositivas. El formato, las imágenes, las tablas, los gráficos y las notas no se leen. Para conservarlo todo, guárdalo como .pptx con PowerPoint o LibreOffice.'] };
}

export function readPpt(data: Uint8Array): { deck: Deck; warnings: string[] } {
  let main: Uint8Array | null = null;
  let user: Uint8Array | null = null;
  let pictures: Uint8Array | null = null;
  try {
    const c = CFB.read(data, { type: 'array' });
    const get = (name: string) => {
      const f = CFB.find(c, name);
      return f?.content ? Uint8Array.from(f.content as ArrayLike<number>) : null;
    };
    main = get('/PowerPoint Document');
    user = get('/Current User');
    pictures = get('/Pictures');
    // an encrypted presentation keeps its records unreadable
    if (CFB.find(c, '/EncryptedSummary')) throw new Error('cifrado');
  } catch (e) {
    if ((e as Error).message === 'cifrado') throw new Error('La presentación .ppt está protegida con contraseña y no se puede abrir.');
    /* not a compound file */
  }
  if (!main) throw new Error('El archivo no es una presentación de PowerPoint 97-2003 válida.');
  if (user) {
    try {
      return readFull(main, user, pictures);
    } catch {
      /* damaged or unusual: what can be read is the text */
    }
  }
  return readText(main);
}
