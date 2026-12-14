import { describe, expect, it } from 'vitest';
import type { Mark, Node as PMNode } from 'prosemirror-model';
import { combineDocs, rejectedDoc } from './combine';
import { readDocx } from './docx/reader';
import { emptyWriterDoc } from './docx/model';
import { writeDocx } from './docx/writer';
import { nodeTypes, writerSchema } from './schema';
import { defaultPage, defaultSection, makeSection } from './index';
import { DEFAULT_DOC_DEFAULTS } from './styles';

let n = 0;
const opts = { author: 'Berta', date: '2026-12-14T10:00:00Z', makeId: () => `c${n++}` };
type Part = string | [string, 'ins' | 'del', string];
const p = (...parts: Part[]): PMNode =>
  nodeTypes.paragraph!.create(
    null,
    parts.map((x) => {
      if (typeof x === 'string') return writerSchema.text(x);
      const marks: Mark[] = [writerSchema.mark(x[1], { id: 'r' + x[2], author: x[2], date: '2026-12-14T09:00:00Z' })];
      return writerSchema.text(x[0], marks);
    }),
  );
const docOf = (...blocks: PMNode[]) => nodeTypes.doc!.create(null, [makeSection(blocks, defaultSection(defaultPage()))]);
/** The text with what each change did: [+author:text] and [-author:text]. */
const shown = (d: PMNode) => {
  const out: string[] = [];
  d.descendants((node) => {
    if (node.type.name !== 'paragraph') return true;
    let line = '';
    node.forEach((c) => {
      const m = c.marks.find((x) => x.type.name === 'ins' || x.type.name === 'del');
      line += m ? `[${m.type.name === 'ins' ? '+' : '-'}${m.attrs.author}:${c.text}]` : c.text;
    });
    out.push(line);
    return false;
  });
  return out;
};

describe('combining the revisions of two people', () => {
  const current = docOf(p('El plazo es de ', ['diez', 'del', 'Ana'], ['veinte', 'ins', 'Ana'], ' días hábiles'), p('Segundo párrafo'));

  it('adds the changes of a copy that was edited without tracking, under the author given', () => {
    const other = docOf(p('El plazo es de diez días naturales'), p('Segundo párrafo'), p('Uno nuevo de Berta'));
    const r = combineDocs(current, other, opts);
    expect(shown(r.doc)).toEqual(['El plazo es de [-Ana:diez][+Ana:veinte] días [-Berta:hábiles][+Berta:naturales]', 'Segundo párrafo', '[+Berta:Uno nuevo de Berta]']);
    expect(r.conflicts).toBe(0);
    expect(r.changes).toBeGreaterThanOrEqual(3);
    // rejecting everything gives back the original
    expect(shown(rejectedDoc(r.doc))).toEqual(['El plazo es de diez días hábiles', 'Segundo párrafo']);
  });

  it('keeps the authors of a copy that already has tracked changes, and counts what cannot be merged', () => {
    const other = docOf(p(['Aviso: ', 'ins', 'Carla'], 'El plazo es de diez días hábiles'), p('Otro texto distinto del todo, ', ['sin nada en común', 'del', 'Carla']));
    const r = combineDocs(current, other, opts);
    expect(shown(r.doc)[0]).toBe('[+Carla:Aviso: ]El plazo es de [-Ana:diez][+Ana:veinte] días hábiles');
    expect(r.conflicts).toBe(1);
  });
});

describe('tracked rows of a table', () => {
  it('goes to the .docx and comes back', async () => {
    const cell = (t: string) => nodeTypes.table_cell!.create(null, p(t));
    const row = (t: string, kind: 'ins' | 'del' | null) => nodeTypes.table_row!.create(kind ? { change: { kind, id: '9', author: 'Ana', date: '2026-12-14T09:00:00Z' } } : null, [cell(t)]);
    const body = docOf(nodeTypes.table!.create({ headerRow: true }, [row('cabecera', null), row('nueva', 'ins'), row('vieja', 'del')]));
    const back = (await readDocx((await writeDocx({ ...emptyWriterDoc({ ...DEFAULT_DOC_DEFAULTS }), body })).data)).doc;
    const rows: string[] = [];
    back.body.descendants((node) => {
      if (node.type.name === 'table_row') {
        const c = node.attrs.change as { kind: string; author: string } | null;
        rows.push(`${node.textContent}:${c ? `${c.kind}:${c.author}` : '-'}`);
      }
    });
    expect(rows).toEqual(['cabecera:-', 'nueva:ins:Ana', 'vieja:del:Ana']);
  });
});
