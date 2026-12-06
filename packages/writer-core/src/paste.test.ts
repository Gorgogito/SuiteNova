import { Fragment, Slice } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { nodeTypes, writerSchema } from './schema';

const p = (text?: string) => nodeTypes.paragraph!.create(null, text ? writerSchema.text(text) : []);

/** Lo que hace ProseMirror al pegar varias líneas: un trozo de párrafos abierto por los dos lados. */
function paste(doc: ReturnType<typeof p>, at: number): string {
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, at) });
  return state.tr.replaceSelection(new Slice(Fragment.from([p('uno'), p('dos'), p('tres')]), 1, 1)).doc.toString();
}

describe('pegar varias líneas', () => {
  it('deja párrafos en la hoja, no un cuadro de texto (en un documento vacío)', () => {
    const doc = nodeTypes.doc!.create(null, [nodeTypes.section!.create(null, [p()])]);
    expect(paste(doc, 2)).toBe('doc(section(paragraph("uno"), paragraph("dos"), paragraph("tres")))');
  });

  it('parte el párrafo cuando se pega en medio del texto', () => {
    const doc = nodeTypes.doc!.create(null, [nodeTypes.section!.create(null, [p('AB')])]);
    expect(paste(doc, 3)).toBe('doc(section(paragraph("Auno"), paragraph("dos"), paragraph("tresB")))');
  });
});
