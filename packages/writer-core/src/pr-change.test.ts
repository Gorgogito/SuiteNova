import { describe, expect, it } from 'vitest';
import { readDocx } from './docx/reader';
import { emptyWriterDoc } from './docx/model';
import { writeDocx } from './docx/writer';
import { nodeTypes, writerSchema } from './schema';
import { DEFAULT_DOC_DEFAULTS } from './styles';
import { defaultPage, defaultSection, makeSection } from './index';

const change = (before: Record<string, unknown>) => ({ id: '1', author: 'Berta', date: '2026-12-14T10:00:00Z', before });

describe('cambios de formato controlados', () => {
  it('párrafo, tabla y celda conservan el formato anterior al guardar y abrir', async () => {
    const p = (text: string, attrs = {}) => nodeTypes.paragraph!.create(attrs, writerSchema.text(text));
    const cell = nodeTypes.table_cell!.create({ colwidth: [200], background: '#ffff00', vAlign: 'middle', prChange: change({ background: '#00ff00', colwidth: [100] }) }, p('c'));
    const table = nodeTypes.table!.create({ align: 'center', prChange: change({ align: 'right', borders: false }) }, nodeTypes.table_row!.create(null, cell));
    const body = [p('centrado', { align: 'center', prChange: change({ style: 'Heading1', indentLeft: 36 }) }), table, p('fin')];
    const { data } = await writeDocx({ ...emptyWriterDoc({ ...DEFAULT_DOC_DEFAULTS }), body: nodeTypes.doc!.create(null, [makeSection(body, defaultSection(defaultPage()))]) });
    const back = (await readDocx(data)).doc.body;
    const found: Record<string, Record<string, unknown>> = {};
    back.descendants((n) => {
      if (n.attrs.prChange) found[n.type.name] = (n.attrs.prChange as { before: Record<string, unknown> }).before;
      return true;
    });
    expect(found.paragraph).toEqual({ style: 'Heading1', indentLeft: 36 });
    expect(found.table).toEqual({ align: 'right', borders: false, plain: true });
    expect(found.table_cell).toEqual({ background: '#00ff00', colwidth: [100] });
  });
});
