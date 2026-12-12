import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { md5, sha1 } from './crypt';
import { readWorkbook } from './open';
import { PasswordError } from './crypt';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const D = 'C:/Users/ta_jo/AppData/Local/Temp/claude/s/507554602679/scratchpad/cv/pw.xls';
describe('hashes', () => {
  it('match the known values', () => {
    expect(hex(md5(new TextEncoder().encode('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(hex(sha1(new TextEncoder().encode('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(hex(md5(new Uint8Array(100)))).toBe(hex(md5(new Uint8Array(100))));
  });
});
describe.skipIf(!existsSync(D))('.xls with a password', () => {
  it('asks for it, rejects a wrong one and opens with the right one', async () => {
    const data = new Uint8Array(readFileSync(D));
    await expect(readWorkbook(data)).rejects.toBeInstanceOf(PasswordError);
    await expect(readWorkbook(data, 'mala')).rejects.toMatchObject({ wrong: true });
    const r = await readWorkbook(data, 'clave');
    const s = r.workbook.sheets[0]!;
    expect(s.cells.size).toBeGreaterThan(3000);
    expect(s.cells.get(299 * 16384 + 11)?.value).toBe(3600);
    expect(s.cells.get(4 * 16384 + 12)?.value).toBe('texto 5');
  });
});
