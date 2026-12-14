// Lo que del formato de Word no puede dibujar cada párrafo por sí solo: el cuadro que comparten párrafos seguidos con los mismos bordes,
// la letra capital y la escala de caracteres (que hay que medir para hacerle sitio).
import { borderLineCss, bordersOf, type DropCap } from '@suitenova/writer-core';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

/** Width in px of each piece of scaled text (by the position it starts at), measured after layout. */
type Widths = Map<number, number>;

const key = new PluginKey<{ widths: Widths; deco: DecorationSet }>('textDecor');

const boxKey = (p: PMNode): string | null => (bordersOf(p.attrs.border) ? JSON.stringify([p.attrs.border, p.attrs.indentLeft, p.attrs.indentRight]) : null);

/** Consecutive paragraphs with the same borders make one box: inside it only the line `between` is drawn. */
function boxDecorations(parent: PMNode, start: number, out: Decoration[]): void {
  const kids: { node: PMNode; pos: number }[] = [];
  parent.forEach((node, offset) => kids.push({ node, pos: start + offset }));
  const same = (a: PMNode, b: PMNode | undefined) => !!b && a.type.name === 'paragraph' && b.type.name === 'paragraph' && boxKey(a) !== null && boxKey(a) === boxKey(b);
  kids.forEach(({ node, pos }, i) => {
    const prev = same(node, kids[i - 1]?.node);
    const next = same(node, kids[i + 1]?.node);
    if (!prev && !next) return;
    const between = bordersOf(node.attrs.border)!.between;
    const css: string[] = [];
    if (prev) css.push(`border-top:${between ? borderLineCss(between) : 'none'}`, `padding-top:${between?.space ?? 0}pt`, 'margin-top:0');
    if (next) css.push('border-bottom:none', `padding-bottom:${between?.space ?? 0}pt`, 'margin-bottom:0');
    out.push(Decoration.node(pos, pos + node.nodeSize, { style: css.join(';') + ';' }));
  });
}

/** The first letters of a paragraph with a dropped capital, floated over its first lines (or standing in the margin). */
function dropCapDecorations(p: PMNode, pos: number, out: Decoration[]): void {
  const cap = p.attrs.dropCap as DropCap | null;
  if (!cap) return;
  let from = -1;
  p.forEach((child, offset) => {
    if (from < 0 && child.isText) from = pos + 1 + offset;
  });
  const to = from + cap.chars;
  if (from < 0 || to > pos + 1 + p.content.size) return;
  const margin = cap.type === 'margin';
  const css = [`font-size:${cap.size}pt`, `line-height:${cap.line}pt`, `height:${cap.line}pt`, 'text-indent:0', 'vertical-align:baseline', margin ? `position:absolute;right:100%;margin-right:${cap.space}pt` : `float:left;margin-right:${cap.space}pt`];
  if (cap.font) css.push(`font-family:"${cap.font.replace(/["\\;]/g, '')}"`);
  out.push(Decoration.inline(from, to, { class: 'nw-dropcap', style: css.join(';') }));
  out.push(Decoration.node(pos, pos + p.nodeSize, { style: margin ? 'position:relative;' : 'display:flow-root;' }));
}

/** The words (their positions) that have a scale, with it. */
function scaledWords(p: PMNode, pos: number): { from: number; to: number; scale: number }[] {
  const out: { from: number; to: number; scale: number }[] = [];
  p.forEach((child, offset) => {
    if (!child.isText) return;
    const mark = child.marks.find((m) => m.type.name === 'scale');
    if (!mark) return;
    const scale = (mark.attrs.value as number) / 100;
    for (const m of child.text!.matchAll(/[^\s]+/g)) out.push({ from: pos + 1 + offset + m.index, to: pos + 1 + offset + m.index + m[0].length, scale });
  });
  return out;
}

function build(doc: PMNode, widths: Widths): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph') {
      dropCapDecorations(node, pos, out);
      for (const w of scaledWords(node, pos)) {
        // search highlights and the like split a word in several boxes: each one makes room for its own width
        const cuts = [w.from, ...[...widths.keys()].filter((k) => k > w.from && k < w.to).sort((a, b) => a - b), w.to];
        for (let i = 0; i + 1 < cuts.length; i++) {
          const extra = (widths.get(cuts[i]!) ?? 0) * (w.scale - 1);
          out.push(Decoration.inline(cuts[i]!, cuts[i + 1]!, { class: 'nw-scaled', nodeName: 'span', style: `display:inline-block;transform:scaleX(${w.scale});transform-origin:left;margin-right:${extra.toFixed(2)}px` }));
        }
      }
      return false;
    }
    if (!node.isTextblock) boxDecorations(node, pos + 1, out);
    return true;
  });
  return DecorationSet.create(doc, out);
}

/** The layout width of every box of scaled text (a transform does not change it). */
function measure(view: EditorView): Widths {
  const out: Widths = new Map();
  for (const span of view.dom.querySelectorAll<HTMLElement>('.nw-scaled')) out.set(view.posAtDOM(span, 0), span.offsetWidth);
  return out;
}

export function textDecorPlugin(): Plugin {
  return new Plugin<{ widths: Widths; deco: DecorationSet }>({
    key,
    state: {
      init: (_c, s) => ({ widths: new Map(), deco: build(s.doc, new Map()) }),
      apply(tr, v) {
        const meta = tr.getMeta(key) as Widths | undefined;
        if (meta) return { widths: meta, deco: build(tr.doc, meta) };
        if (!tr.docChanged) return v;
        const widths: Widths = new Map();
        v.widths.forEach((w, p) => widths.set(tr.mapping.map(p), w));
        return { widths, deco: build(tr.doc, widths) };
      },
    },
    props: { decorations: (state) => key.getState(state)?.deco },
    view(initial) {
      let raf = 0;
      const run = (view: EditorView) => {
        raf = 0;
        const next = measure(view);
        const cur = key.getState(view.state)?.widths;
        if (!cur) return;
        let same = next.size === cur.size;
        if (same) for (const [p, w] of next) if (Math.abs((cur.get(p) ?? -9) - w) > 0.5) same = false;
        if (!same) view.dispatch(view.state.tr.setMeta(key, next).setMeta('addToHistory', false));
      };
      const schedule = (view: EditorView) => {
        if (!raf) raf = requestAnimationFrame(() => run(view));
      };
      schedule(initial);
      return {
        update(view, prev) {
          // other decorations (a search) split the boxes without changing the document
          if (prev.doc !== view.state.doc || view.dom.querySelector('.nw-scaled')) schedule(view);
        },
        destroy() {
          if (raf) cancelAnimationFrame(raf);
        },
      };
    },
  });
}
