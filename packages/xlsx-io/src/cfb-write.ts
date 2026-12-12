/** A compound file (OLE) with one stream: the container of .xls. Streams over 7 MB are refused. */
export function writeCfb(name: string, stream: Uint8Array): Uint8Array {
  const SS = 512;
  // streams under 4096 bytes would live in the mini stream: they are padded to the size that does not
  const data = stream.length < 4096 ? Uint8Array.from([...stream, ...new Uint8Array(4096 - stream.length)]) : stream;
  const nData = Math.ceil(data.length / SS);
  const nDir = 1;
  let nFat = 1;
  while (nFat * 128 < nData + nDir + nFat) nFat++;
  if (nFat > 109) throw new Error('El libro es demasiado grande para el formato .xls (máximo unos 7 MB); guárdelo como .xlsx.');
  const total = 1 + nData + nDir + nFat;
  const out = new Uint8Array(total * SS);
  const dv = new DataView(out.buffer);
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  sig.forEach((b, i) => (out[i] = b));
  dv.setUint16(0x18, 0x003e, true); // minor version
  dv.setUint16(0x1a, 0x0003, true); // major version 3 (512-byte sectors)
  dv.setUint16(0x1c, 0xfffe, true); // little endian
  dv.setUint16(0x1e, 9, true); // sector size 2^9
  dv.setUint16(0x20, 6, true); // mini sector 2^6
  dv.setUint32(0x2c, nFat, true);
  const dirSector = nData;
  const fatStart = nData + nDir;
  dv.setUint32(0x30, dirSector, true);
  dv.setUint32(0x38, 4096, true);
  dv.setUint32(0x3c, 0xfffffffe, true); // no mini FAT
  dv.setUint32(0x40, 0, true);
  dv.setUint32(0x44, 0xfffffffe, true); // no DIFAT sectors
  dv.setUint32(0x48, 0, true);
  for (let i = 0; i < 109; i++) dv.setUint32(0x4c + i * 4, i < nFat ? fatStart + i : 0xffffffff, true);
  // the stream
  out.set(data, SS);
  // the directory: root entry and the stream
  const dir = SS * (1 + dirSector);
  const entry = (at: number, nm: string, type: number, color: number, left: number, right: number, child: number, start: number, size: number) => {
    for (let i = 0; i < nm.length; i++) dv.setUint16(at + i * 2, nm.charCodeAt(i), true);
    dv.setUint16(at + 64, (nm.length + 1) * 2, true);
    out[at + 66] = type;
    out[at + 67] = color;
    dv.setUint32(at + 68, left, true);
    dv.setUint32(at + 72, right, true);
    dv.setUint32(at + 76, child, true);
    dv.setUint32(at + 116, start, true);
    dv.setUint32(at + 120, size, true);
  };
  entry(dir, 'Root Entry', 5, 1, 0xffffffff, 0xffffffff, 1, 0xfffffffe, 0);
  entry(dir + 128, name, 2, 1, 0xffffffff, 0xffffffff, 0xffffffff, 0, data.length);
  for (const at of [dir + 256, dir + 384]) entry(at, '', 0, 0, 0xffffffff, 0xffffffff, 0xffffffff, 0, 0), (out[at + 66] = 0), dv.setUint16(at + 64, 0, true);
  // the FAT
  const fat = SS * (1 + fatStart);
  const fdv = new DataView(out.buffer, fat, nFat * SS);
  for (let i = 0; i < nFat * 128; i++) fdv.setUint32(i * 4, 0xffffffff, true);
  for (let i = 0; i < nData; i++) fdv.setUint32(i * 4, i === nData - 1 ? 0xfffffffe : i + 1, true);
  fdv.setUint32(dirSector * 4, 0xfffffffe, true);
  for (let i = 0; i < nFat; i++) fdv.setUint32((fatStart + i) * 4, 0xfffffffd, true);
  return out;
}
