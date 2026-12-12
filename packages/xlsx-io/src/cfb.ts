/** Reads one stream of a compound file (OLE, the container of .xls and old Office files). */
export function readCfbStream(file: Uint8Array, names: string[]): Uint8Array | null {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (file.length < 512 || sig.some((b, i) => file[i] !== b)) throw new Error('No es un archivo de Office antiguo (.xls).');
  const ss = 1 << dv.getUint16(0x1e, true);
  const mss = 1 << dv.getUint16(0x20, true);
  const cutoff = dv.getUint32(0x38, true);
  const off = (sec: number) => (sec + 1) * ss;
  const sectorChain = (start: number, fat: Int32Array): number[] => {
    const out: number[] = [];
    let s = start;
    while (s >= 0 && s < 0xfffffffa && out.length < fat.length + 1) {
      out.push(s);
      s = fat[s]!;
    }
    return out;
  };
  // FAT: sectors listed in the header and in the DIFAT chain
  const fatSecs: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = dv.getInt32(0x4c + i * 4, true);
    if (s >= 0) fatSecs.push(s);
  }
  let difat = dv.getInt32(0x44, true);
  for (let n = dv.getUint32(0x48, true); n > 0 && difat >= 0; n--) {
    const base = off(difat);
    for (let i = 0; i < ss / 4 - 1; i++) {
      const s = dv.getInt32(base + i * 4, true);
      if (s >= 0) fatSecs.push(s);
    }
    difat = dv.getInt32(base + ss - 4, true);
  }
  const fat = new Int32Array(fatSecs.length * (ss / 4));
  fatSecs.forEach((s, k) => {
    for (let i = 0; i < ss / 4; i++) fat[k * (ss / 4) + i] = dv.getInt32(off(s) + i * 4, true);
  });
  const readChain = (start: number): Uint8Array => {
    const chain = sectorChain(start, fat);
    const out = new Uint8Array(chain.length * ss);
    chain.forEach((s, k) => out.set(file.subarray(off(s), off(s) + ss), k * ss));
    return out;
  };
  const dir = readChain(dv.getInt32(0x30, true));
  const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const len = ddv.getUint16(p + 64, true);
    let name = '';
    for (let i = 0; i < Math.max(0, len / 2 - 1); i++) name += String.fromCharCode(ddv.getUint16(p + i * 2, true));
    entries.push({ name, type: dir[p + 66]!, start: ddv.getInt32(p + 116, true), size: ddv.getUint32(p + 120, true) });
  }
  const want = entries.find((e) => e.type === 2 && names.includes(e.name));
  if (!want) return null;
  if (want.size >= cutoff) return readChain(want.start).subarray(0, want.size);
  // small streams live in the mini stream, which is kept in the root entry
  const root = entries[0]!;
  const mini = readChain(root.start);
  const miniFatBytes = readChain(dv.getInt32(0x3c, true));
  const mdv = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
  const mfat = new Int32Array(miniFatBytes.length / 4);
  for (let i = 0; i < mfat.length; i++) mfat[i] = mdv.getInt32(i * 4, true);
  const chain = sectorChain(want.start, mfat);
  const out = new Uint8Array(chain.length * mss);
  chain.forEach((s, k) => out.set(mini.subarray(s * mss, s * mss + mss), k * mss));
  return out.subarray(0, want.size);
}
