/**
 * Pictures of a binary Word document: the OfficeArt records (MS-ODRAW) that hold them, inline in the «Data» stream or in the
 * drawing group of the document for the floating ones.
 */

export interface Blip {
  mime: string;
  data: Uint8Array;
}

const u16 = (d: Uint8Array, o: number) => d[o]! | (d[o + 1]! << 8);
const u32 = (d: Uint8Array, o: number) => (d[o]! | (d[o + 1]! << 8) | (d[o + 2]! << 16) | (d[o + 3]! << 24)) >>> 0;

interface Rec {
  ver: number;
  instance: number;
  type: number;
  start: number;
  end: number;
}

function* records(b: Uint8Array, from: number, to: number): Generator<Rec> {
  let p = from;
  while (p + 8 <= to) {
    const v = u16(b, p);
    const len = u32(b, p + 4);
    const end = p + 8 + len;
    if (end > to) return;
    yield { ver: v & 0xf, instance: v >> 4, type: u16(b, p + 2), start: p + 8, end };
    p = end;
  }
}

/** A DIB (a bitmap without its file header) as a .bmp. */
function bmpOf(dib: Uint8Array): Uint8Array {
  const header = u32(dib, 0);
  const bits = header === 12 ? u16(dib, 10) : u16(dib, 14);
  const used = header >= 40 ? u32(dib, 32) : 0;
  const palette = bits <= 8 ? (used || 1 << bits) * (header === 12 ? 3 : 4) : 0;
  const out = new Uint8Array(dib.length + 14);
  const dv = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  dv.setUint32(2, out.length, true);
  dv.setUint32(10, 14 + header + palette, true);
  out.set(dib, 14);
  return out;
}

/** The picture of a blip record, or null when it is of a kind a browser cannot draw (EMF, WMF, PICT, TIFF). */
function blipOf(b: Uint8Array, r: Rec): Blip | null {
  const jpeg = r.type === 0xf01d || r.type === 0xf02a;
  if (!jpeg && r.type !== 0xf01e && r.type !== 0xf01f) return null;
  // one or two 16-byte identifiers (the odd instance says two) and one tag byte come before the file
  const skip = (r.instance & 1 ? 32 : 16) + 1;
  const data = b.subarray(r.start + skip, r.end);
  if (!data.length) return null;
  if (r.type === 0xf01f) return { mime: 'image/bmp', data: bmpOf(data) };
  return { mime: jpeg ? 'image/jpeg' : 'image/png', data };
}

const isBlip = (type: number) => type >= 0xf018 && type <= 0xf117;

/** The blip of a «file block store entry»: embedded in it, or at an offset of the delay stream. */
function blipOfEntry(b: Uint8Array, r: Rec, delay: Uint8Array | null): Blip | null {
  if (r.end - r.start < 36) return null;
  const name = b[r.start + 33]!;
  const at = r.start + 36 + name;
  for (const x of records(b, at, r.end)) if (isBlip(x.type)) return blipOf(b, x);
  const offset = u32(b, r.start + 28);
  if (delay && offset !== 0xffffffff) for (const x of records(delay, offset, delay.length)) return isBlip(x.type) ? blipOf(delay, x) : null;
  return null;
}

/** First picture found inside the records of a region (an inline picture). */
export function findBlip(b: Uint8Array, from: number, to: number): Blip | null {
  for (const r of records(b, from, to)) {
    if (r.type === 0xf007) {
      const blip = blipOfEntry(b, r, null);
      if (blip) return blip;
    } else if (isBlip(r.type)) {
      return blipOf(b, r);
    } else if (r.ver === 0xf) {
      const inner = findBlip(b, r.start, r.end);
      if (inner) return inner;
    }
  }
  return null;
}

/** The pictures of the floating shapes, by shape id. */
export function floatingPictures(table: Uint8Array, at: number, length: number, delay: Uint8Array): Map<number, Blip> {
  const out = new Map<number, Blip>();
  if (!length || at + length > table.length) return out;
  const end = at + length;
  const store: (Blip | null)[] = [];
  const shapes: { id: number; blip: number }[] = [];
  const shape = (from: number, to: number) => {
    let id = 0;
    let blip = 0;
    for (const r of records(table, from, to)) {
      if (r.type === 0xf00a) id = u32(table, r.start);
      // properties: 6 bytes each, the instance says how many; 0x104 is the picture of the shape
      else if (r.type === 0xf00b) for (let i = 0; i < r.instance; i++) if ((u16(table, r.start + i * 6) & 0x3fff) === 0x104) blip = u32(table, r.start + i * 6 + 2);
    }
    if (id && blip) shapes.push({ id, blip });
  };
  const walk = (from: number, to: number) => {
    for (const r of records(table, from, to)) {
      if (r.type === 0xf001) for (const e of records(table, r.start, r.end)) store.push(e.type === 0xf007 ? blipOfEntry(table, e, delay) : null);
      else if (r.type === 0xf004) shape(r.start, r.end);
      else if (r.ver === 0xf) walk(r.start, r.end);
    }
  };
  // the drawing group first, then one drawing per story, each after a byte that says which
  let p = at;
  let first = true;
  while (p + 8 <= end) {
    if (!first) p += 1;
    if (p + 8 > end) break;
    const len = u32(table, p + 4);
    walk(p, Math.min(end, p + 8 + len));
    p += 8 + len;
    first = false;
  }
  for (const s of shapes) {
    const blip = store[s.blip - 1];
    if (blip) out.set(s.id, blip);
  }
  return out;
}
