// Documentos .doc hechos con Word (con imágenes, encabezados, pies y secciones). No se guardan en el repositorio:
// la prueba se salta si NOVA_DOC_DIR no apunta a la carpeta que los contiene.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { plainText, readDoc, readDocx, writeDocx } from '../index';

const dir = process.env.NOVA_DOC_DIR ?? '';
const has = !!dir && existsSync(join(dir, 'uno.doc'));

const read = (name: string) => readDoc(new Uint8Array(readFileSync(join(dir, name))));
const nodes = (doc: any, type: string) => {
  const out: any[] = [];
  doc.descendants((n: any) => {
    if (n.type.name === type) out.push(n);
  });
  return out;
};

describe.skipIf(!has)('.doc de Word', () => {
  it('lee imágenes en línea y flotantes, encabezado y pie con número de página', async () => {
    const { doc, warnings } = read('uno.doc');
    const images = nodes(doc.body, 'image');
    // lo mismo que lee el lector de .docx del mismo documento guardado por Word
    const same = await readDocx(new Uint8Array(readFileSync(join(dir, 'uno.docx'))));
    const outline = (body: any) => nodes(body, 'paragraph').map((p) => p.content.content.map((n: any) => (n.type.name === 'image' ? `[${n.attrs.width}x${n.attrs.height} ${n.attrs.anchor ? 'flotante' : 'en línea'}]` : n.textContent)).join(''));
    expect(outline(doc.body)).toEqual(outline(same.doc.body));
    expect(images).toHaveLength(3);
    const place = (body: any) => nodes(body, 'image').filter((i) => i.attrs.anchor).map((i) => [i.attrs.wrap, i.attrs.anchor.h.rel, i.attrs.anchor.h.offset, i.attrs.anchor.v.rel, i.attrs.anchor.v.offset, i.attrs.anchor.wrap]);
    expect(place(doc.body)).toEqual(place(same.doc.body));
    const s = doc.body.child(0).attrs;
    const header = doc.parts[s.header.default]!;
    expect(plainText(header)).toContain('Encabezado de prueba');
    expect(nodes(header, 'image')).toHaveLength(1);
    expect(nodes(doc.parts[s.footer.default]!, 'field').map((f) => f.attrs.kind)).toEqual(['page']);
    expect(warnings.join(' ')).not.toMatch(/dibujos/);
    await writeDocx(doc);
  });

  it('lee dos secciones con primera página, pares e impares', () => {
    const { doc } = read('dos.doc');
    expect(doc.body.childCount).toBe(2);
    const [a, b] = [doc.body.child(0).attrs, doc.body.child(1).attrs];
    const text = (id: string | null) => (id ? plainText(doc.parts[id]!).trim() : null);
    expect([text(a.header.first), text(a.header.default), text(a.header.even), text(a.footer.default)]).toEqual(['Solo la primera', 'Impares', 'Pares', 'Pie comun']);
    expect(text(b.header.default)).toBe('Encabezado de la segunda');
    expect(a.titlePg).toBe(true);
    expect(b.titlePg).toBe(false);
    expect(doc.evenAndOdd).toBe(true);
    expect(b.page.width).toBeGreaterThan(b.page.height);
    expect(plainText(doc.body.child(1))).toBe('Seccion apaisada.');
  });
});
