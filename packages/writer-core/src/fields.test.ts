import { describe, expect, it } from 'vitest';
import { applyFieldFormat, codeToInstr, displayCode, evaluateField, FIELD_CLOSE, FIELD_OPEN, FIELD_SEP, formatDate, formatPicture } from './fields';
import { fieldInstr, parseFieldInstr } from './docx/shared';
import { readDocx } from './docx/reader';
import { writeDocx } from './docx/writer';
import { nodeTypes, writerSchema } from './schema';
import { emptyWriterDoc } from './docx/model';

const day = new Date(2026, 2, 5, 17, 4, 9);
const p = (...c: unknown[]) => nodeTypes.paragraph!.create(null, c as never);
const text = (s: string) => writerSchema.text(s);

describe('field formats', () => {
  it('formats a date with a Word picture', () => {
    expect(formatDate(day, "d 'de' MMMM 'de' yyyy")).toBe('5 de marzo de 2026');
    expect(formatDate(day, 'dd/MM/yy HH:mm:ss')).toBe('05/03/26 17:04:09');
    expect(formatDate(day, 'h:mm am/pm', 'en')).toBe('5:04 pm');
  });
  it('applies numeric pictures and general switches', () => {
    expect(formatPicture(1234.5, '#,##0.00')).toBe('1,234.50');
    expect(formatPicture(-3, '$0')).toBe('$-3');
    expect(applyFieldFormat('4', '\\* roman')).toBe('iv');
    expect(applyFieldFormat('4', '\\* ROMAN')).toBe('IV');
    expect(applyFieldFormat('informe de prueba', '\\* Caps')).toBe('Informe De Prueba');
    expect(applyFieldFormat('hola', '\\* Upper \\* MERGEFORMAT')).toBe('HOLA');
    expect(applyFieldFormat('12', '\\# "0.0"')).toBe('12.0');
  });
});

describe('field evaluation', () => {
  const values = { now: day, title: 'Informe', custom: { Proyecto: 'Nova' }, company: 'Empresa', pages: 3, words: 20, styleText: (s: string) => (s === 'Título 1' ? 'Capítulo' : null) };
  it('works out what it knows', () => {
    expect(evaluateField('TITLE \\* Upper', values)).toBe('INFORME');
    expect(evaluateField('DOCPROPERTY "Proyecto"', values)).toBe('Nova');
    expect(evaluateField('DOCPROPERTY Company', values)).toBe('Empresa');
    expect(evaluateField('STYLEREF "Título 1"', values)).toBe('Capítulo');
    expect(evaluateField('IF 2 > 1 "mayor" "menor"', values)).toBe('mayor');
    expect(evaluateField('IF "abc" = "a*" sí no', values)).toBe('sí');
    expect(evaluateField('QUOTE "texto citado"', values)).toBe('texto citado');
    expect(evaluateField('DATE \\@ "yyyy-MM-dd"', values)).toBe('2026-03-05');
    expect(evaluateField('USERNAME', values)).toBeNull();
  });
  it('works out the fields inside first', () => {
    const instr = `IF ${FIELD_OPEN} NUMPAGES ${FIELD_SEP}1${FIELD_CLOSE} = "1" "una página" "varias"`;
    expect(evaluateField(instr, values)).toBe('varias');
    expect(evaluateField(instr, {})).toBe('una página');
    expect(displayCode(instr)).toBe('IF {  NUMPAGES  } = "1" "una página" "varias"');
    expect(codeToInstr('IF {NUMPAGES} = 1 a b')).toBe(`IF ${FIELD_OPEN}NUMPAGES${FIELD_CLOSE} = 1 a b`);
  });
  it('keeps the switches of an instruction', () => {
    for (const code of ['PAGE \\* roman', 'TITLE \\* Upper', 'DATE \\@ "d/MM/yyyy" \\* MERGEFORMAT']) expect(fieldInstr(parseFieldInstr(code)!).trim()).toBe(code);
  });
});

describe('fields, controls and building blocks in .docx', () => {
  const doc = async (blocks: unknown[], extra: object = {}) => {
    const base = (await readDocx((await writeDocx({ body: writerSchema.nodes.doc!.create(null, nodeTypes.section!.create(null, p(text('x')))), parts: {}, evenAndOdd: false, defaults: { fontFamily: 'Calibri', fontSize: 11, lineHeight: 1, spaceAfter: 8 }, comments: [], trackChanges: false, protection: null, watermark: null, sources: [], citeStyle: 'apa', notes: {} as never, macros: [], mailMerge: null, signature: null, isTemplate: false })).data)).doc;
    const body = writerSchema.nodes.doc!.create(null, nodeTypes.section!.create(base.body.firstChild!.attrs, blocks as never));
    return (await readDocx((await writeDocx({ ...base, body, ...extra })).data)).doc;
  };
  const first = <T>(d: { body: import('prosemirror-model').Node }, name: string): T[] => {
    const out: T[] = [];
    d.body.descendants((n) => {
      if (n.type.name === name) out.push(n.attrs as T);
    });
    return out;
  };
  it('keeps a field inside another one', async () => {
    const instr = `IF ${FIELD_OPEN} NUMPAGES ${FIELD_SEP}1${FIELD_CLOSE} = "1" "una" "varias"`;
    const spec = parseFieldInstr(instr)!;
    const back = await doc([p(nodeTypes.field!.create({ ...spec, result: 'una' }))]);
    const f = first<{ kind: string; switches: string; result: string }>(back, 'field');
    expect(f).toHaveLength(1);
    expect(f[0]!.switches).toContain(`${FIELD_OPEN} NUMPAGES ${FIELD_SEP}1${FIELD_CLOSE}`);
    expect(f[0]!.result).toBe('una');
  });
  it('keeps a repeating section, properties and building blocks', async () => {
    const item = (t: string) => nodeTypes.content_control_block!.create({ kind: 'item' }, p(text(t)));
    const back = await doc([nodeTypes.content_control_block!.create({ kind: 'repeating', title: 'Lista', tag: 'items' }, [item('uno'), item('dos')])], {
      company: 'Empresa',
      customProps: [{ name: 'Proyecto', type: 'lpwstr', value: 'Nova' }],
      buildingBlocks: [{ name: 'despedida', gallery: 'autoText', category: 'General', content: [p(text('Atentamente')).toJSON()] }],
    });
    expect(first<{ kind: string }>(back, 'content_control_block').map((a) => a.kind)).toEqual(['repeating', 'item', 'item']);
    expect(back.company).toBe('Empresa');
    expect(back.customProps).toEqual([{ name: 'Proyecto', type: 'lpwstr', value: 'Nova' }]);
    expect(back.buildingBlocks?.[0]).toMatchObject({ name: 'despedida', gallery: 'autoText', category: 'General' });
    expect(JSON.stringify(back.buildingBlocks?.[0]!.content)).toContain('Atentamente');
  });
});

describe('more fields', () => {
  it('writes numbers in words as Word does', () => {
    const say = (n: number, f: string, locale = 'es') => applyFieldFormat(String(n), `\\* ${f}`, locale);
    expect([1, 21, 100, 101, 1001, 21000, 1234].map((n) => say(n, 'CardText'))).toEqual(['Uno', 'Veintiuno', 'Ciento', 'Ciento uno', 'Mil uno', 'Veintiuno mil', 'Mil doscientos treinta y cuatro']);
    expect([1, 21, 101].map((n) => say(n, 'OrdText'))).toEqual(['Primero', 'Vigésimo primero', 'Centésimo primero']);
    expect(say(1250, 'DollarText')).toBe('Mil doscientos cincuenta con 00/100');
    expect(say(255, 'Hex')).toBe('FF');
    expect([21, 101, 21000].map((n) => say(n, 'CardText', 'en'))).toEqual(['twenty-one', 'one hundred one', 'twenty-one thousand']);
    expect([21, 101, 1250].map((n) => say(n, 'OrdText', 'en'))).toEqual(['twenty-first', 'one hundred first', 'one thousand two hundred fiftieth']);
    expect(say(2000000, 'CardText')).toContain('¡Error!');
  });
  it('works out formulas outside tables', () => {
    expect(evaluateField('= (2+3)*4^2', {})).toBe('80');
    expect(evaluateField('= ROUND(2.567,1) + SUM(1,2,3)', {})).toBe('8.6');
    expect(evaluateField('= Precio * 4 \\# "0.00"', { bookmarkText: (n) => (n === 'Precio' ? '25' : null) })).toBe('100.00');
    expect(evaluateField('= Nada * 4', {})).toBeNull();
    expect(evaluateField(`= ${FIELD_OPEN} PAGE ${FIELD_SEP}1${FIELD_CLOSE} + 1`, { page: 4 })).toBe('5');
  });
  it('works out variables, symbols and comparisons', () => {
    expect(evaluateField('DOCVARIABLE cliente', { variables: { cliente: 'ACME' } })).toBe('ACME');
    expect(evaluateField('SYMBOL 169', {})).toBe('©');
    expect(evaluateField('COMPARE 5 > 3', {})).toBe('1');
    expect(evaluateField('MACROBUTTON Saludar Pulse aquí', {})).toBe('Pulse aquí');
    expect(parseFieldInstr('SYMBOL 169')).toEqual({ kind: 'raw', arg: 'SYMBOL 169', switches: null });
    expect(parseFieldInstr('INCLUDEPICTURE "a.png"')).toBeNull();
  });
  it('keeps the rows of a repeating section and the variables', async () => {
    const cell = (t: string) => nodeTypes.table_cell!.create(null, p(text(t)));
    const row = (t: string, item: number | null) => nodeTypes.table_row!.create(item === null ? null : { repeat: { id: '7', title: 'Filas', tag: 'filas', item } }, [cell(t)]);
    const base = (await readDocx((await writeDocx(emptyWriterDoc({ fontFamily: 'Calibri', fontSize: 11, lineHeight: 1, spaceAfter: 8 }))).data)).doc;
    const table = nodeTypes.table!.create(null, [row('cabecera', null), row('uno', 0), row('dos', 1), row('total', null)]);
    const body = writerSchema.nodes.doc!.create(null, nodeTypes.section!.create(base.body.firstChild!.attrs, [table]));
    const back = (await readDocx((await writeDocx({ ...base, body, variables: { cliente: 'ACME' } })).data)).doc;
    const rows: string[] = [];
    back.body.descendants((n) => {
      if (n.type.name === 'table_row') rows.push(`${n.textContent}:${(n.attrs.repeat as { item: number; tag: string } | null)?.item ?? '-'}:${(n.attrs.repeat as { tag: string } | null)?.tag ?? ''}`);
    });
    expect(rows).toEqual(['cabecera:-:', 'uno:0:filas', 'dos:1:filas', 'total:-:']);
    expect(back.variables).toEqual({ cliente: 'ACME' });
  });
});
