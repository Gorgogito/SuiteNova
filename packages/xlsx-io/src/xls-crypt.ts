// Decrypts the workbook stream of an .xls protected with a password (RC4 of Office 97–2003 and the CryptoAPI variant).
import { concat, md5, PasswordError, Rc4, sha1, u32le, utf16le } from './crypt';

/** Records that stay in the clear. */
const CLEAR = new Set([0x809, 0x2f, 0x194, 0x195, 0xe1, 0x196, 0x138]);

const eq = (a: Uint8Array, b: Uint8Array, n = Math.min(a.length, b.length)): boolean => {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Returns the stream with the records after FilePass decrypted; the stream itself when nothing is encrypted. */
export function decryptXls(stream: Uint8Array, password: string | undefined): Uint8Array {
  // find FilePass
  let p = 0;
  let fp = -1;
  while (p + 4 <= stream.length) {
    const type = stream[p]! | (stream[p + 1]! << 8);
    const len = stream[p + 2]! | (stream[p + 3]! << 8);
    if (type === 0x2f) {
      fp = p;
      break;
    }
    if (type === 0x0a) return stream;
    p += 4 + len;
  }
  if (fp < 0) return stream;
  const len = stream[fp + 2]! | (stream[fp + 3]! << 8);
  const d = new DataView(stream.buffer, stream.byteOffset + fp + 4, len);
  const bytes = (at: number, n: number) => stream.subarray(fp + 4 + at, fp + 4 + at + n);
  if (d.getUint16(0, true) === 0) throw new Error('El libro usa la ofuscación XOR de Excel 5/95; ábralo en Excel y guárdelo sin contraseña.');
  if (password === undefined) throw new PasswordError(false);
  const pw = utf16le(password);
  let keyFor: (block: number) => Uint8Array;
  const minor = d.getUint16(4, true);
  if (d.getUint16(2, true) === 1 && minor === 1) {
    const salt = bytes(6, 16);
    const h0 = md5(pw).subarray(0, 5);
    const rep = new Uint8Array(16 * 21);
    for (let i = 0; i < 16; i++) rep.set(concat(h0, salt), i * 21);
    const h1 = md5(rep).subarray(0, 5);
    keyFor = (block) => md5(concat(h1, u32le(block)));
    const rc = new Rc4(keyFor(0));
    const verifier = rc.apply(bytes(22, 16));
    const hash = rc.apply(bytes(38, 16));
    if (!eq(md5(verifier), hash)) throw new PasswordError(true);
  } else if (minor >= 2) {
    // CryptoAPI: flags, header size, header, verifier
    const hsize = d.getUint32(10, true);
    const keyBits = d.getUint32(30, true) || 128;
    const v = 14 + hsize;
    const salt = bytes(v + 4, 16);
    const h0 = sha1(concat(salt, pw));
    const n = keyBits / 8;
    keyFor = (block) => {
      const k = sha1(concat(h0, u32le(block))).subarray(0, n);
      return n === 5 ? concat(k, new Uint8Array(11)) : k;
    };
    const rc = new Rc4(keyFor(0));
    const verifier = rc.apply(bytes(v + 20, 16));
    const hash = rc.apply(bytes(v + 40, 20));
    if (!eq(sha1(verifier), hash, 20)) throw new PasswordError(true);
  } else throw new Error('El cifrado de este libro no es uno de los que Nova entiende.');

  const out = new Uint8Array(stream);
  const cache = new Map<number, Uint8Array>();
  const stream1k = (block: number): Uint8Array => {
    let k = cache.get(block);
    if (!k) {
      k = new Rc4(keyFor(block)).apply(new Uint8Array(1024));
      cache.set(block, k);
    }
    return k;
  };
  const decrypt = (from: number, to: number) => {
    for (let q = from; q < to; q++) out[q] = stream[q]! ^ stream1k(Math.floor(q / 1024))[q % 1024]!;
  };
  p = fp + 4 + len;
  while (p + 4 <= stream.length) {
    const type = stream[p]! | (stream[p + 1]! << 8);
    const rl = stream[p + 2]! | (stream[p + 3]! << 8);
    if (!CLEAR.has(type)) decrypt(p + 4 + (type === 0x85 ? 4 : 0), Math.min(p + 4 + rl, stream.length));
    p += 4 + rl;
  }
  return out;
}
