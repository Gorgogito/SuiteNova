import { sha1, md5 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';

/*
 * `mdb-reader` (which opens Access files) asks `create-hash` for SHA-1/256/384/512 and MD5. That package needs Node streams and `process`,
 * which a web page does not have. This is the same call (`createHash(name).update(bytes).digest()`) over libraries without them. Only the
 * browser build uses it (see `resolve.alias` in vite.config.ts); under Node the library uses `crypto` itself.
 */
const ALGORITHMS = { sha1, md5, sha256, sha384, sha512 } as const;

export default function createHash(algorithm: string) {
  const make = ALGORITHMS[algorithm.toLowerCase().replace('-', '') as keyof typeof ALGORITHMS];
  if (!make) throw new Error(`Algoritmo de hash no admitido: ${algorithm}`);
  const h = make.create();
  const api = {
    update(data: Uint8Array) {
      h.update(data);
      return api;
    },
    digest(): Buffer {
      return Buffer.from(h.digest());
    },
  };
  return api;
}
