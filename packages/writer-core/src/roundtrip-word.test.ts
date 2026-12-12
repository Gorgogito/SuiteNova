// What Word writes and Nova must keep when it saves again (found comparing with Word 16).
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DOC_DEFAULTS, defaultSection, emptyWriterDoc, makeSection, nodeTypes, paragraphStrut, readDocx, writeDocx, writerSchema, type WriterDoc } from './index';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const text = (t: string) => writerSchema.text(t);
const para = (t: string) => nodeTypes.paragraph!.create({}, text(t));
const doc = (blocks: Parameters<typeof makeSection>[0]): WriterDoc => ({ ...emptyWriterDoc({ ...DEFAULT_DOC_DEFAULTS }), body: nodeTypes.doc!.create(null, [makeSection(blocks, defaultSection())]) });
const xml = async (d: WriterDoc, path = 'word/document.xml') => (await JSZip.loadAsync((await writeDocx(d)).data)).file(path)!.async('string');

/** A .docx with this body, made from one the writer produced. */
async function withBody(body: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync((await writeDocx(doc([para('x')]))).data);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}
const run = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const fld = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;

describe('round trip with Word', () => {
  it('bullets keep their symbol', async () => {
    const list = nodeTypes.bullet_list!.create(null, [nodeTypes.list_item!.create(null, [para('uno')])]);
    const numbering = await xml(doc([list]), 'word/numbering.xml');
    expect(numbering).toContain('w:lvlText w:val=""');
    expect(numbering).not.toContain('w:lvlText w:val=""');
  });

  it('a comment survives in a document with a header', async () => {
    const d = doc([nodeTypes.paragraph!.create({}, [text('antes '), writerSchema.text('comentado', [writerSchema.marks.comment!.create({ id: 'c0' })])])]);
    d.comments = [{ id: 'c0', author: 'A', initials: 'A', date: '2026-01-01T00:00:00Z', text: 'ojo', parent: null, done: false }];
    d.parts = { h: nodeTypes.doc!.create(null, [para('Encabezado con varios'), para('párrafos')]) };
    d.body = nodeTypes.doc!.create(null, [makeSection(d.body.firstChild!.content, { ...defaultSection(), header: { default: 'h', first: null, even: null } })]);
    const out = await xml(d);
    expect(out).toContain('commentRangeStart');
    expect(out).toContain('commentRangeEnd');
  });

  it('a bookmark that wraps paragraphs is kept', async () => {
    const r = await readDocx(await withBody(`<w:bookmarkStart w:id="0" w:name="marca1"/><w:p>${run('dentro')}</w:p><w:bookmarkEnd w:id="0"/>`));
    expect(await xml(r.doc)).toContain('w:name="marca1"');
  });

  it('a table of contents written as a bare field stays one', async () => {
    const body = `<w:p>${fld('begin')}<w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" </w:instrText></w:r>${fld('separate')}${run('Uno')}</w:p><w:p>${run('Dos')}</w:p><w:p>${fld('end')}${run('Capítulo')}</w:p>`;
    const r = await readDocx(await withBody(body));
    const kinds: string[] = [];
    r.doc.body.descendants((n) => void (n.type.name === 'generated' && kinds.push(`${n.attrs.kind}:${n.childCount}`)));
    expect(kinds).toEqual(['toc:2']);
    expect(await xml(r.doc)).toContain('TOC \\o &quot;1-2&quot;');
  });

  it('no empty paragraph is added after a table that a paragraph follows', async () => {
    const cell = nodeTypes.table_cell!.create(null, [para('a')]);
    const table = nodeTypes.table!.create(null, [nodeTypes.table_row!.create(null, [cell])]);
    const out = await xml(doc([table, para('después')]));
    expect(out).toMatch(/<\/w:tbl><w:p><w:r>/);
    expect(await xml(doc([table]))).toMatch(/<\/w:tbl><w:p><w:pPr><w:spacing w:after="0"\/>/);
  });
});

describe('fields Nova does not work out', () => {
  it('keep their instruction and result', async () => {
    const body = `<w:p>${fld('begin')}<w:r><w:instrText xml:space="preserve"> STYLEREF "Título 1" </w:instrText></w:r>${fld('separate')}${run('Capítulo')}${fld('end')}</w:p>`;
    const out = await xml((await readDocx(await withBody(body))).doc);
    expect(out).toContain('STYLEREF &quot;Título 1&quot;');
    expect(out).toContain('>Capítulo<');
  });
});

describe('line height of a paragraph', () => {
  it('follows the runs when none uses the defaults', () => {
    expect(paragraphStrut([{ size: 9, family: 'Georgia' }, { size: 10, family: 'Arial' }])).toContain('font-size:9pt');
    expect(paragraphStrut([{ size: 9 }, {}])).toBeNull();
    expect(paragraphStrut([])).toBeNull();
  });
});
