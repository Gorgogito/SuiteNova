import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readPpt } from './ppt';
import { docText } from './text';

const CFB = createRequire(import.meta.url)('cfb') as { utils: { cfb_new(): unknown; cfb_add(c: unknown, p: string, d: Buffer): void }; write(c: unknown, o: { type: string }): Buffer };

const rec = (verInst: number, type: number, body: Buffer) => {
  const h = Buffer.alloc(8);
  h.writeUInt16LE(verInst, 0);
  h.writeUInt16LE(type, 2);
  h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
};
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const header = (t: number) => rec(0, 0x0f9f, u32(t));
const chars = (s: string) => rec(0, 0x0fa0, Buffer.from(s, 'utf16le'));
const bytes = (s: string) => rec(0, 0x0fa8, Buffer.from(s, 'latin1'));
const persist = () => rec(0, 0x03f3, Buffer.alloc(20));

describe('ppt (text only)', () => {
  it('reads the slides in order with their titles and bodies', () => {
    const list = rec(0x000f, 0x0ff0, Buffer.concat([persist(), header(0), chars('Plan anual'), header(1), chars('Primero\rSegundo\rTercero'), persist(), header(0), bytes('Resultados'), header(1), bytes('Ventas')]));
    const doc = rec(0x000f, 0x03e8, list);
    const c = CFB.utils.cfb_new();
    CFB.utils.cfb_add(c, '/PowerPoint Document', doc);
    const out = readPpt(new Uint8Array(CFB.write(c, { type: 'buffer' })));
    expect(out.deck.slides.length).toBe(2);
    const text = (i: number) => out.deck.slides[i]!.shapes.map((e) => (e.kind === 'shape' && e.text ? docText(e.text.doc) : '')).join('|');
    expect(text(0)).toContain('Plan anual');
    expect(text(0)).toContain('Primero\nSegundo\nTercero');
    expect(text(1)).toContain('Resultados');
    expect(out.warnings[0]).toMatch(/solo se ha importado el texto/);
  });
  it('rejects files that are not presentations', () => {
    expect(() => readPpt(new Uint8Array([1, 2, 3]))).toThrow();
  });
});

const i32 = (...n: number[]) => { const b = Buffer.alloc(4 * n.length); n.forEach((v, i) => b.writeInt32LE(v, i * 4)); return b; };
const i16 = (...n: number[]) => { const b = Buffer.alloc(2 * n.length); n.forEach((v, i) => b.writeInt16LE(v, i * 2)); return b; };
const box = (inst: number, type: number, ...body: Buffer[]) => rec((inst << 4) | 0xf, type, Buffer.concat(body));
const atom = (inst: number, type: number, body: Buffer) => rec(inst << 4, type, body);

describe('ppt (records)', () => {
  it('reads the size, the shapes with their place and fill, the text format and the hidden slides', () => {
    const list = atom(0, 0x03f3, i32(2, 0, 0, 256, 0));
    const documentBox = box(0, 0x03e8, atom(0, 0x03e9, i32(5760, 4320, 0, 0, 0, 0, 0, 0, 0, 0)), box(0, 0x0ff0, list));
    // a rounded rectangle at (96, 80) of 192 × 96 master units, turned 90°, red, with bold text of 24 pt
    const style = Buffer.concat([i32(5), i16(0), i32(0), i32(5), i32(0x20001), i16(1, 24)]);
    const shape = box(0, 0xf004, atom(2, 0xf00a, i32(1025, 0x0a00)), atom(3, 0xf00b, Buffer.concat([i16(385), i32(0x0000ff), i16(4), i32(90 << 16), i16(447), i32(0x00100010)])), atom(0, 0xf010, i16(32, 144, 240, 224)), box(0, 0xf00d, header(4), chars('Hola'), atom(0, 0x0fa1, style)));
    const drawing = box(0, 0x040c, box(0, 0xf002, box(0, 0xf003, box(0, 0xf004, atom(0, 0xf00a, i32(1024, 0x0005))), shape)));
    const slide = box(0, 0x03ee, atom(0, 0x03ef, Buffer.concat([i32(16, 0, 0, 0, 0), i16(0, 0)])), atom(0, 0x03f9, Buffer.concat([i32(0, 0), i16(0, 0x0004, 0, 0)])), drawing);
    const offSlide = documentBox.length;
    const offDir = offSlide + slide.length;
    const dir = atom(0, 0x1772, i32((2 << 20) | 1, 0, offSlide));
    const offEdit = offDir + dir.length;
    const edit = atom(0, 0x0ff5, i32(0, 0, 0, offDir, 1, 0, 0));
    const c = CFB.utils.cfb_new();
    CFB.utils.cfb_add(c, '/PowerPoint Document', Buffer.concat([documentBox, slide, dir, edit]));
    CFB.utils.cfb_add(c, '/Current User', atom(0, 0x0ff6, i32(20, 0, offEdit, 0, 0)));
    const out = readPpt(new Uint8Array(CFB.write(c, { type: 'buffer' })));
    expect(out.deck.size).toMatchObject({ w: 720, h: 540 });
    const [s] = out.deck.slides;
    expect(s!.hidden).toBe(true);
    const e = s!.shapes[0]!;
    expect(e.kind === 'shape' && e.geom).toEqual({ prst: 'roundRect' });
    // turned a quarter: the anchor holds the box as it looks
    expect(e.xfrm).toMatchObject({ x: 12, y: 10, w: 24, h: 12, rot: 90 });
    expect(e.kind === 'shape' && e.fill).toEqual({ t: 'solid', c: { rgb: '#ff0000' } });
    const doc = JSON.stringify(e.kind === 'shape' && e.text?.doc);
    expect(doc).toContain('Hola');
    expect(doc).toContain('24');
  });
});
