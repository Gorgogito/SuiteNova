import { cbc, ecb } from '@noble/ciphers/aes.js';

/*
 * `mdb-reader` decrypts the pages of a protected Access file with `browserify-aes`, which needs Node streams and `process`. This is the one
 * call it makes (`createDecipheriv('aes-128-cbc', key, iv)`, no padding) over a library without them. Browser build only (see vite.config.ts).
 */
function createDecipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array) {
  const mode = /-(cbc|ecb)$/.exec(algorithm.toLowerCase())?.[1];
  if (!mode) throw new Error(`Cifrado no admitido: ${algorithm}`);
  return {
    setAutoPadding(_on: boolean) {
      /* padding is always off here */
    },
    update(data: Uint8Array): Buffer {
      const plain = mode === 'cbc' ? cbc(key, iv, { disablePadding: true }).decrypt(data) : ecb(key, { disablePadding: true }).decrypt(data);
      return Buffer.from(plain);
    },
  };
}

export default { createDecipheriv };
