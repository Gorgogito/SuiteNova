// Reads every .docx of a folder with Nova and writes it again as <name>.rt.docx, for scripts/word-compare/roundtrip.ps1.
// Only with NOVA_ROUNDTRIP=<folder>.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { readDocx, writeDocx } from './index';

const dir = process.env.NOVA_ROUNDTRIP;

describe.skipIf(!dir)('round trip for Word', () => {
  it('writes the copies', async () => {
    for (const name of fs.readdirSync(dir!)) {
      if (!name.endsWith('.docx') || name.endsWith('.rt.docx') || name.startsWith('~')) continue;
      const read = await readDocx(new Uint8Array(fs.readFileSync(path.join(dir!, name))));
      fs.writeFileSync(path.join(dir!, name.replace(/\.docx$/, '.rt.docx')), (await writeDocx(read.doc)).data);
    }
  });
});
