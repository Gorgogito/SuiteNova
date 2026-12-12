/** Lowers each paragraph to the line of its own text, as Word does (see writer-core line-metrics). */
import { paragraphStrut } from '@suitenova/writer-core';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

function decorate(doc: PMNode): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return true;
    const runs: { size?: number | null; family?: string | null }[] = [];
    node.forEach((c) => {
      if (!c.isText) return;
      runs.push({ size: c.marks.find((m) => m.type.name === 'fontSize')?.attrs.value as number | undefined, family: c.marks.find((m) => m.type.name === 'fontFamily')?.attrs.value as string | undefined });
    });
    const style = paragraphStrut(runs);
    if (style) out.push(Decoration.node(pos, pos + node.nodeSize, { style }));
    return false;
  });
  return DecorationSet.create(doc, out);
}

export const lineStrutPlugin = (): Plugin<DecorationSet> =>
  new Plugin<DecorationSet>({
    state: { init: (_c, state) => decorate(state.doc), apply: (tr, old) => (tr.docChanged ? decorate(tr.doc) : old) },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
  });
