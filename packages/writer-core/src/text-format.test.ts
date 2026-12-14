// Formato de texto y párrafo que Word escribe y Nova conserva: efectos de letra, capitular, bordes, tramas y estilos de carácter.
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DOC_DEFAULTS, bordersOf, defaultSection, dropCapMetrics, emptyWriterDoc, makeSection, nodeTypes, readDocx, shadeCss, textFxOf, writeDocx, writerSchema, type WriterDoc } from './index';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
const doc = (blocks: Parameters<typeof makeSection>[0]): WriterDoc => ({ ...emptyWriterDoc({ ...DEFAULT_DOC_DEFAULTS }), body: nodeTypes.doc!.create(null, [makeSection(blocks, defaultSection())]) });
const run = (t: string, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const par = (inner: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;

/** A .docx with this body (and these styles added), made from one the writer produced. */
async function withBody(body: string, styles = ''): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync((await writeDocx(doc([nodeTypes.paragraph!.create()]))).data);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`);
  if (styles) zip.file('word/styles.xml', (await zip.file('word/styles.xml')!.async('string')).replace('</w:styles>', `${styles}</w:styles>`));
  return zip.generateAsync({ type: 'uint8array' });
}

async function again(body: string, styles = '') {
  const read = await readDocx(await withBody(body, styles));
  const zip = await JSZip.loadAsync((await writeDocx(read.doc)).data);
  return { read: read.doc, xml: await zip.file('word/document.xml')!.async('string'), styles: await zip.file('word/styles.xml')!.async('string') };
}
const paragraphs = (d: WriterDoc) => d.body.firstChild!.content.content;

describe('letter formatting', () => {
  it('keeps effects, hidden text, scale, position, kerning and a border around letters', async () => {
    const rPr = '<w:outline/><w:shadow/><w:vanish/><w:w w:val="150"/><w:kern w:val="28"/><w:position w:val="6"/><w:bdr w:val="single" w:sz="4" w:space="0" w:color="auto"/>';
    const r = await again(par(run('uno', rPr)) + par(run('dos', '<w:emboss/><w:imprint/>')));
    expect(paragraphs(r.read)[0]!.firstChild!.marks.map((m) => m.type.name).sort()).toEqual(['charborder', 'kern', 'outline', 'position', 'scale', 'shadow', 'vanish']);
    for (const tag of ['<w:outline/>', '<w:shadow/>', '<w:vanish/>', '<w:w w:val="150"/>', '<w:kern w:val="28"/>', '<w:position w:val="6"/>', '<w:bdr w:val="single"', '<w:emboss/>', '<w:imprint/>']) expect(r.xml).toContain(tag);
  });

  it('keeps the Word 2010 effects as they are, and draws them', async () => {
    const glow = '<w14:glow w14:rad="101600"><w14:schemeClr w14:val="accent2"/></w14:glow>';
    const r = await again(par(run('brillo', glow)));
    const mark = paragraphs(r.read)[0]!.firstChild!.marks.find((m) => m.type.name === 'textfx')!;
    expect(mark.attrs.css).toContain('text-shadow:0 0 4pt');
    expect(r.xml).toContain(glow);
  });

  it('writes the effects the ribbon offers without changing the colour of the text', () => {
    const fx = textFxOf({ outline: { color: '#ff0000', width: 1 } })!;
    expect(fx.xml).toContain('<w14:textOutline');
    expect(fx.xml).not.toContain('textFill');
    expect(fx.css).toContain('-webkit-text-stroke:0.75pt #FF0000');
  });
});

describe('paragraph formatting', () => {
  it('keeps each border, the line between paragraphs and a shading pattern', async () => {
    const pPr = '<w:pBdr><w:top w:val="dotted" w:sz="12" w:space="1" w:color="auto"/><w:left w:val="single" w:sz="36" w:space="8" w:color="FF0000"/><w:between w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:pBdr><w:shd w:val="pct25" w:color="auto" w:fill="auto"/>';
    const r = await again(par(run('a'), pPr));
    const a = paragraphs(r.read)[0]!.attrs;
    expect(a.border).toMatchObject({ top: { style: 'dotted', width: 1.5, color: null }, left: { style: 'single', width: 4.5, color: '#ff0000', space: 8 } });
    expect(a.border.right).toBeUndefined();
    expect(a.pattern).toEqual({ val: 'pct25', color: null });
    expect(r.xml).toContain(pPr.replace('<w:shd', '<w:shd'));
  });

  it('reads borders saved in the old shape', () => {
    expect(Object.keys(bordersOf({ sides: 'bottom', width: 1 })!)).toEqual(['bottom']);
    expect(Object.keys(bordersOf({ width: 1, color: '#000000' })!)).toHaveLength(4);
    expect(shadeCss(null, { val: 'pct50', color: null })).toEqual(['background-color:#808080']);
  });

  it('puts a dropped capital back in its paragraph and writes its frame again', async () => {
    const frame = '<w:keepNext/><w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/><w:spacing w:after="0" w:line="1018" w:lineRule="exact"/>';
    const r = await again(par(run('C', '<w:position w:val="-8"/><w:sz w:val="132"/>'), frame) + par(run('apitular en el texto')));
    expect(paragraphs(r.read)).toHaveLength(1);
    expect(paragraphs(r.read)[0]!.textContent).toBe('Capitular en el texto');
    expect(paragraphs(r.read)[0]!.attrs.dropCap).toMatchObject({ type: 'drop', lines: 3, chars: 1, size: 66, line: 50.9, position: -4 });
    expect(r.xml.match(/<w:p>/g)).toHaveLength(2);
    expect(r.xml).toContain('<w:framePr w:dropCap="drop" w:lines="3"');
    expect(r.xml).toContain('<w:sz w:val="132"/>');
  });

  it('gives a new dropped capital the size Word gives it', () => {
    // Word, Aptos 12 at 1.158 lines: three lines are 50.9 pt and the letter 66 pt
    const m = dropCapMetrics(3, 12, 'Aptos', 1.158);
    expect(Math.abs(m.line - 50.9)).toBeLessThan(2);
    expect(Math.abs(m.size - 66)).toBeLessThan(5);
  });
});

describe('character and linked styles', () => {
  const styles = '<w:style w:type="character" w:customStyle="1" w:styleId="Resalte"><w:name w:val="Resalte"/><w:rPr><w:b/><w:shadow/><w:color w:val="C00000"/></w:rPr></w:style>'
    + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Aviso"><w:name w:val="Aviso"/><w:link w:val="AvisoCar"/><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:pBdr></w:pPr><w:rPr><w:i/></w:rPr></w:style>'
    + '<w:style w:type="character" w:customStyle="1" w:styleId="AvisoCar"><w:name w:val="Aviso Car"/><w:link w:val="Aviso"/><w:rPr><w:i/></w:rPr></w:style>';

  it('keeps the style on the text, with only what is said over it as direct formatting', async () => {
    const r = await again(par(run('uno', '<w:rStyle w:val="Resalte"/>') + run('dos', '<w:rStyle w:val="Resalte"/><w:i/>')), styles);
    const [one, two] = paragraphs(r.read)[0]!.content.content;
    expect(one!.marks.map((m) => [m.type.name, m.attrs.id])).toEqual([['cstyle', 'Resalte']]);
    expect(two!.marks.map((m) => m.type.name)).toEqual(['cstyle', 'em']);
    expect(r.read.styles!.find((s) => s.id === 'Resalte')).toMatchObject({ type: 'character', bold: true, shadow: true, color: '#c00000' });
    expect(r.xml).toContain('<w:rStyle w:val="Resalte"/>');
    expect(r.styles).toMatch(/w:type="character" w:styleId="Resalte".*?<w:b\/>/);
  });

  it('keeps the link of a linked style and the border of a paragraph style', async () => {
    const r = await again(par(run('a'), '<w:pStyle w:val="Aviso"/>'), styles);
    const def = r.read.styles!.find((s) => s.id === 'Aviso')!;
    expect(def.border!.top).toMatchObject({ style: 'single' });
    expect(r.styles).toContain('<w:basedOn w:val="Normal"/><w:link w:val="AvisoCar"/>');
  });

  it('keeps the kerning and the default tab stop of the document', async () => {
    const d = doc([nodeTypes.paragraph!.create({}, writerSchema.text('a'))]);
    d.defaults = { ...d.defaults, kern: 1, tabStop: 35.4 };
    const back = (await readDocx((await writeDocx(d)).data)).doc;
    expect(back.defaults).toMatchObject({ kern: 1, tabStop: 35.4 });
    expect(back.body.firstChild!.firstChild!.firstChild!.marks).toHaveLength(0);
  });
});
