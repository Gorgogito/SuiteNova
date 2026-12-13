/** Operations on the lists of the document: give them a definition, start again, continue, number the headings. */
import { isList, newListId, nodeTypes, plainLevel, type ListDef } from '@suitenova/writer-core';
import type { Node as PMNode } from 'prosemirror-model';
import { wrapInList } from 'prosemirror-schema-list';
import type { EditorState, Transaction } from 'prosemirror-state';

/** The list around the cursor: the innermost, or the outermost one. */
export function listAt(state: EditorState, outermost = false): { node: PMNode; pos: number; depth: number } | null {
  const { $from } = state.selection;
  let found: { node: PMNode; pos: number; depth: number } | null = null;
  for (let d = $from.depth; d > 0; d--) {
    if (!isList($from.node(d))) continue;
    found = { node: $from.node(d), pos: $from.before(d), depth: d };
    if (!outermost) break;
  }
  return found;
}

const typeFor = (def: ListDef, level: number) => (def.levels[level]?.fmt === 'bullet' ? nodeTypes.bullet_list! : nodeTypes.ordered_list!);

const plainFormat = (fmt: string): string => (['lowerLetter', 'upperLetter', 'lowerRoman', 'upperRoman'].includes(fmt) ? fmt : 'decimal');

/** Gives the list at `pos`, and the lists inside it, the definition `def`. Positions do not change. */
function define(tr: Transaction, pos: number, node: PMNode, def: ListDef, depth: number): void {
  const level = Math.min((node.attrs.level as number | null) ?? depth, 8);
  const type = typeFor(def, level);
  const attrs: Record<string, unknown> = { def: depth === 0 ? def : null, restart: node.attrs.restart, level: node.attrs.level };
  if (type === nodeTypes.ordered_list) Object.assign(attrs, { format: plainFormat(def.levels[level]!.fmt), start: def.levels[level]!.start });
  tr.setNodeMarkup(pos, type, attrs);
  node.forEach((item, offset) => {
    item.forEach((child, inner) => {
      if (isList(child)) define(tr, pos + 1 + offset + 1 + inner, child, def, depth + 1);
    });
  });
}

/** The lists that are not inside another one. */
function topLists(doc: PMNode): { node: PMNode; pos: number }[] {
  const out: { node: PMNode; pos: number }[] = [];
  doc.descendants((n, pos) => {
    if (!isList(n)) return !n.isTextblock;
    out.push({ node: n, pos });
    return false;
  });
  return out;
}

/**
 * Applies a list definition where the cursor is: to the whole list it belongs to (with the ones that share its
 * numbering), or to the selected paragraphs, which become a list.
 */
export function applyListDef(state: EditorState, def: ListDef): Transaction | null {
  const tr = state.tr;
  let here = listAt(state, true);
  if (!here) {
    let wrapped: Transaction | null = null;
    wrapInList(typeFor(def, 0))(state, (t) => (wrapped = t));
    if (!wrapped) return null;
    const after = state.apply(wrapped);
    here = listAt(after, true);
    if (!here) return null;
    for (const step of (wrapped as Transaction).steps) tr.step(step);
    tr.doc.nodesBetween(here.pos, here.pos + here.node.nodeSize, (n, pos) => {
      if (n.type.name === 'paragraph') tr.setNodeMarkup(pos, undefined, { ...n.attrs, contextual: true, indentLeft: 0, indentFirst: 0 });
      return true;
    });
    here = { ...here, node: tr.doc.nodeAt(here.pos)! };
  }
  const shared = (here.node.attrs.def as ListDef | null)?.id;
  const targets = topLists(tr.doc).filter((l) => l.pos === here!.pos || (shared && (l.node.attrs.def as ListDef | null)?.id === shared));
  for (const l of targets) define(tr, l.pos, l.node, def, 0);
  return tr;
}

/** Starts the numbering again at `value` from the item of the cursor on. */
export function restartNumbering(state: EditorState, value: number): Transaction | null {
  const list = listAt(state);
  if (!list) return null;
  const { $from } = state.selection;
  const index = $from.index(list.depth);
  const tr = state.tr;
  let pos = list.pos;
  if (index > 0) {
    // the items from here on become a list of their own
    const itemStart = $from.before(list.depth + 1);
    tr.split(itemStart, 1);
    // the split closes a list there and opens the next one right after
    pos = itemStart + 1;
  }
  const node = tr.doc.nodeAt(pos)!;
  const def = list.node.attrs.def as ListDef | null;
  // a nested list inherits the definition: it has to say it to start again
  let inherited = def;
  for (let d = list.depth - 1; !inherited && d > 0; d--) if (isList($from.node(d))) inherited = $from.node(d).attrs.def as ListDef | null;
  const attrs: Record<string, unknown> = { ...node.attrs, def: inherited, restart: inherited ? value : null };
  if (node.type === nodeTypes.ordered_list) attrs.start = value;
  if (inherited && inherited !== def) {
    let level = -1;
    for (let d = 1; d <= list.depth; d++) if (isList($from.node(d))) level++;
    attrs.level = node.attrs.level ?? level;
  }
  return tr.setNodeMarkup(pos, undefined, attrs);
}

/** Continues the numbering of the previous list of the same kind. */
export function continueNumbering(state: EditorState): Transaction | null {
  const list = listAt(state, true);
  if (!list) return null;
  const before = topLists(state.doc).filter((l) => l.pos < list.pos && l.node.type === list.node.type);
  const prev = before[before.length - 1];
  if (!prev) return null;
  let def = prev.node.attrs.def as ListDef | null;
  const tr = state.tr;
  if (!def) {
    const bullet = prev.node.type === nodeTypes.bullet_list;
    const format = (prev.node.attrs.format as string | undefined) ?? 'decimal';
    def = { id: newListId(), type: 'hybridMultilevel', levels: Array.from({ length: 9 }, (_, i) => ({ ...plainLevel(bullet, format, i), start: i ? 1 : ((prev.node.attrs.start as number | undefined) ?? 1) })) };
    tr.setNodeMarkup(prev.pos, undefined, { ...prev.node.attrs, def });
  }
  return tr.setNodeMarkup(list.pos, undefined, { ...list.node.attrs, def, restart: null });
}

/** Turns the headings with a style linked to a level of `def` into items of that list. */
export function numberHeadings(state: EditorState, def: ListDef): Transaction | null {
  const linked = new Map(def.levels.map((l, i) => [l.style, i] as const).filter(([style]) => !!style));
  const found: { pos: number; node: PMNode; level: number }[] = [];
  const listed: { pos: number; node: PMNode }[] = [];
  state.doc.descendants((n, pos, parent) => {
    if (n.type.name !== 'paragraph' || !linked.has(n.attrs.style as string)) return !n.isTextblock;
    if (parent?.type === nodeTypes.list_item) listed.push({ pos, node: n });
    else found.push({ pos, node: n, level: linked.get(n.attrs.style as string)! });
    return false;
  });
  if (!found.length && !listed.length) return null;
  const tr = state.tr;
  // headings already in a list take the new definition
  for (const l of topLists(state.doc)) if (listed.some((h) => h.pos > l.pos && h.pos < l.pos + l.node.nodeSize)) define(tr, l.pos, l.node, def, 0);
  for (const h of found.reverse()) {
    const item = nodeTypes.list_item!.create(null, h.node.type.create({ ...h.node.attrs, indentLeft: 0, indentFirst: 0 }, h.node.content, h.node.marks));
    const attrs = { def, level: h.level || null };
    const list = typeFor(def, h.level).create(attrs, item);
    const at = tr.mapping.map(h.pos);
    const $at = tr.doc.resolve(at);
    if ($at.parent.canReplaceWith($at.index(), $at.index() + 1, list.type)) tr.replaceWith(at, at + h.node.nodeSize, list);
  }
  return tr.docChanged ? tr : null;
}
