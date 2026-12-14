import { describe, expect, it } from 'vitest';
import { nodeTypes, writerSchema } from '@suitenova/writer-core';
import { EditorState, type Transaction } from 'prosemirror-state';
import { applyChanges, listChanges, trackTransaction } from './review';

const user = { name: 'Ana', initials: 'A' };
const p = (text: string, attrs = {}) => nodeTypes.paragraph!.create(attrs, writerSchema.text(text));
const cell = (text: string) => nodeTypes.table_cell!.create(null, p(text));
const start = () =>
  EditorState.create({ doc: nodeTypes.doc!.create(null, [p('uno'), nodeTypes.table!.create(null, nodeTypes.table_row!.create(null, [cell('a'), cell('b')]))]) });
/** What the editor does with tracking on. */
const edit = (state: EditorState, fn: (tr: Transaction) => Transaction) => state.apply(trackTransaction(fn(state.tr), state, user));
const resolve = (state: EditorState, accept: boolean) => {
  let tr: Transaction | null = null;
  applyChanges({ state, dispatch: (t: Transaction) => (tr = t) } as never, listChanges(state.doc), accept);
  return state.apply(tr!);
};
const cellAt = (state: EditorState) => {
  let at = -1;
  state.doc.descendants((n, pos) => {
    if (at < 0 && n.type.name === 'table_cell') at = pos;
  });
  return at;
};

describe('control de cambios de formato', () => {
  const centred = () => edit(start(), (tr) => tr.setNodeMarkup(0, undefined, { ...tr.doc.nodeAt(0)!.attrs, align: 'center' }));

  it('registra el formato de párrafo una vez y se puede rechazar', () => {
    const once = centred();
    const twice = edit(once, (tr) => tr.setNodeMarkup(0, undefined, { ...tr.doc.nodeAt(0)!.attrs, indentLeft: 36 }));
    expect(listChanges(twice.doc).map((c) => c.kind)).toEqual(['ppr']);
    const back = resolve(twice, false).doc.nodeAt(0)!.attrs;
    expect([back.align, back.indentLeft, back.prChange]).toEqual([null, 0, null]);
    const kept = resolve(twice, true).doc.nodeAt(0)!.attrs;
    expect([kept.align, kept.indentLeft, kept.prChange]).toEqual(['center', 36, null]);
  });

  it('volver al formato de antes quita la marca', () => {
    const back = edit(centred(), (tr) => tr.setNodeMarkup(0, undefined, { ...tr.doc.nodeAt(0)!.attrs, align: null }));
    expect(listChanges(back.doc)).toEqual([]);
  });

  it('el sombreado de celdas es un solo cambio de la tabla', () => {
    let state = start();
    state = edit(state, (tr) => tr.setNodeMarkup(cellAt(state), undefined, { ...tr.doc.nodeAt(cellAt(state))!.attrs, background: '#ff0000' }));
    expect(listChanges(state.doc).map((c) => c.kind)).toEqual(['tpr']);
    const rejected = resolve(state, false);
    expect(rejected.doc.nodeAt(cellAt(rejected))!.attrs.background).toBeNull();
    expect(listChanges(rejected.doc)).toEqual([]);
  });
});
