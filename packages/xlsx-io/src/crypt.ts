// MD5, SHA-1 and RC4, in plain code: the old Excel encryption needs them and the browser has no MD5 or RC4.

const rotl = (x: number, n: number): number => (x << n) | (x >>> (32 - n));

const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];

function pad(data: Uint8Array, bigEndian: boolean): Uint8Array {
  const n = ((data.length + 8) >> 6) + 1;
  const out = new Uint8Array(n * 64);
  out.set(data);
  out[data.length] = 0x80;
  const dv = new DataView(out.buffer);
  const bits = data.length * 8;
  if (bigEndian) dv.setUint32(out.length - 4, bits >>> 0, false);
  else dv.setUint32(out.length - 8, bits >>> 0, true);
  if (bigEndian) dv.setUint32(out.length - 8, Math.floor(bits / 2 ** 32), false);
  else dv.setUint32(out.length - 4, Math.floor(bits / 2 ** 32), true);
  return out;
}

export function md5(data: Uint8Array): Uint8Array {
  const m = pad(data, false);
  const dv = new DataView(m.buffer);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  for (let o = 0; o < m.length; o += 64) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d;
      d = c;
      c = b;
      b = (b + rotl((a + f + K[i]! + dv.getUint32(o + g * 4, true)) | 0, S[i]!)) | 0;
      a = t;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v >>> 0, true));
  return out;
}

export function sha1(data: Uint8Array): Uint8Array {
  const m = pad(data, true);
  const dv = new DataView(m.buffer);
  let h0 = 0x67452301, h1 = 0xefcdab89 | 0, h2 = 0x98badcfe | 0, h3 = 0x10325476, h4 = 0xc3d2e1f0 | 0;
  const w = new Array<number>(80);
  for (let o = 0; o < m.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4, false);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc | 0; }
      else { f = b ^ c ^ d; k = 0xca62c1d6 | 0; }
      const t = (rotl(a, 5) + f + e + k + w[i]!) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((v, i) => ov.setUint32(i * 4, v >>> 0, false));
  return out;
}

/** The keystream of RC4, `skip` bytes in. */
export class Rc4 {
  private s = new Uint8Array(256);
  private i = 0;
  private j = 0;
  constructor(key: Uint8Array) {
    for (let i = 0; i < 256; i++) this.s[i] = i;
    let j = 0;
    for (let i = 0; i < 256; i++) {
      j = (j + this.s[i]! + key[i % key.length]!) & 255;
      [this.s[i], this.s[j]] = [this.s[j]!, this.s[i]!];
    }
  }
  next(): number {
    this.i = (this.i + 1) & 255;
    this.j = (this.j + this.s[this.i]!) & 255;
    [this.s[this.i], this.s[this.j]] = [this.s[this.j]!, this.s[this.i]!];
    return this.s[(this.s[this.i]! + this.s[this.j]!) & 255]!;
  }
  apply(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(data.length);
    for (let k = 0; k < data.length; k++) out[k] = data[k]! ^ this.next();
    return out;
  }
}

export const utf16le = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    out[i * 2] = s.charCodeAt(i) & 255;
    out[i * 2 + 1] = s.charCodeAt(i) >> 8;
  }
  return out;
};

export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

export const u32le = (n: number): Uint8Array => Uint8Array.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);

/** The workbook needs a password, or the one given is wrong. */
export class PasswordError extends Error {
  constructor(readonly wrong: boolean) {
    super(wrong ? 'La contraseña no es correcta.' : 'El libro está protegido con contraseña.');
    this.name = 'PasswordError';
  }
}
