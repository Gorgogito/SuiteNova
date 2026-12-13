/**
 * Draws the numbers and bullets of the lists as Word does: the text computed over the whole document (several levels in
 * one number, lists that continue or start again) and the indents of each level. Also the «contextual» spacing.
 */
import { listItems, isList, type ListLevel } from '@suitenova/writer-core';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

/** Bullets written with Symbol or Wingdings, as the Unicode character that looks the same. */
const SYMBOLS: Record<string, string> = {
  '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✔', '\uf076': '❖', '\uf0a8': '◻', '\uf06c': '●', '\uf06e': '■', '\uf071': '❑', '\uf075': '◆', '\uf0e0': '➔', '\uf0f0': '⇨', '\uf0b2': '✧', '\uf02d': '–',
};

export function bulletShown(text: string, font: string | undefined): { text: string; font: string | undefined } {
  const known = SYMBOLS[text];
  return known && /symbol|wingdings/i.test(font ?? 'symbol') ? { text: known, font: undefined } : { text, font };
}

const quote = (s: string): string => `"${s.replace(/["\\]/g, '\\$&')}"`;

/** The paragraph of a list item: where its text and its number go, and what the number looks like. */
function itemAttrs(label: string, level: ListLevel, paragraph: PMNode): Record<string, string> {
  const own = !!(paragraph.attrs.indentLeft || paragraph.attrs.indentFirst);
  const hanging = own ? -(paragraph.attrs.indentFirst as number) : level.hanging;
  const style = own ? [] : [`margin-left:${level.left}pt`, `text-indent:${-level.hanging}pt`];
  style.push(`--nw-hang:${Math.max(0, hanging)}pt`);
  const shown = level.fmt === 'bullet' ? bulletShown(label, level.font) : { text: label, font: level.font };
  if (shown.font) style.push(`--nw-num-font:${quote(shown.font)}`);
  if (level.color) style.push(`--nw-num-color:${level.color}`);
  if (level.bold) style.push('--nw-num-weight:bold');
  if (level.italic) style.push('--nw-num-style:italic');
  if (level.size) style.push(`--nw-num-size:${level.size}pt`);
  if (level.picture) style.push(`--nw-num-picture:url(${quote(level.picture)})`);
  const attrs: Record<string, string> = { 'data-label': level.picture ? '' : shown.text + (level.suffix === 'space' ? ' ' : ''), style: style.join(';') };
  if (level.suffix) attrs['data-suffix'] = level.suffix;
  if (level.align) attrs['data-align'] = level.align;
  if (level.picture) attrs['data-picture'] = '1';
  return attrs;
}

export function listDecorations(doc: PMNode): Decoration[] {
  const out: Decoration[] = [];
  const styles = new Map<number, Record<string, string>>();
  const add = (pos: number, attrs: Record<string, string>) => {
    const cur = styles.get(pos);
    if (!cur) styles.set(pos, { ...attrs });
    else for (const [k, v] of Object.entries(attrs)) cur[k] = k === 'style' && cur[k] ? `${cur[k]};${v}` : v;
  };
  doc.descendants((n, pos) => {
    if (isList(n)) out.push(Decoration.node(pos, pos + n.nodeSize, { class: 'nw-listed' }));
    return !n.isTextblock;
  });
  for (const item of listItems(doc)) {
    const li = doc.nodeAt(item.pos)!;
    li.forEach((child, offset, index) => {
      if (child.type.name !== 'paragraph') return;
      const pos = item.pos + 1 + offset;
      if (index === 0) add(pos, itemAttrs(item.label, item.level, child));
      else if (!child.attrs.indentLeft) add(pos, { style: `margin-left:${item.level.left}pt` });
    });
  }
  // contextual spacing: no space between consecutive paragraphs of the same style that ask for it
  let last: { pos: number; node: PMNode } | null = null;
  const visit = (node: PMNode, pos: number): void => {
    if (node.type.name === 'paragraph') {
      if (last && last.node.attrs.style === node.attrs.style) {
        if (last.node.attrs.contextual) add(last.pos, { style: 'margin-bottom:0' });
        if (node.attrs.contextual) add(pos, { style: 'margin-top:0' });
      }
      last = { pos, node };
      return;
    }
    const through = isList(node) || node.type.name === 'list_item';
    if (!through) last = null;
    node.forEach((child, offset) => visit(child, pos + 1 + offset));
    if (!through) last = null;
  };
  doc.forEach((child, offset) => visit(child, offset));
  for (const [pos, attrs] of styles) out.push(Decoration.node(pos, pos + doc.nodeAt(pos)!.nodeSize, attrs));
  return out;
}

const key = new PluginKey<DecorationSet>('nw-list-labels');

export function listLabelsPlugin(): Plugin {
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, state) => DecorationSet.create(state.doc, listDecorations(state.doc)),
      apply: (tr, set) => (tr.docChanged ? DecorationSet.create(tr.doc, listDecorations(tr.doc)) : set),
    },
    props: { decorations: (state) => key.getState(state) },
  });
}
