import { FORMAT_MARKS, PR_KEYS, markTypes, nodeTypes, type CommentData, type PrChange, type RowChange } from '@suitenova/writer-core';
import { Fragment, Mark, Slice, type Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { AddMarkStep, AttrStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep, type Step } from 'prosemirror-transform';
import { TableMap, removeRow } from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';

// ------------------------------------------------------------------------------------------------ the user

export interface UserInfo {
  name: string;
  initials: string;
}

export { getUser, setUser } from '../comments/identity';
export { initialsOf } from '@suitenova/comment-core';

let seq = 0;
export const newId = (prefix: string): string => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

// ------------------------------------------------------------------------------------------------ comments

/** The range of text each comment is anchored to. */
export function commentRanges(doc: PMNode): Map<string, { from: number; to: number }> {
  const out = new Map<string, { from: number; to: number }>();
  doc.descendants((node, pos) => {
    if (!node.isInline) return true;
    for (const m of node.marks) {
      if (m.type.name !== 'comment') continue;
      const r = out.get(m.attrs.id);
      const to = pos + node.nodeSize;
      if (r) {
        r.from = Math.min(r.from, pos);
        r.to = Math.max(r.to, to);
      } else out.set(m.attrs.id, { from: pos, to });
    }
    return true;
  });
  return out;
}

/** Anchor a new comment on the selection (or on the word at the caret). Returns the comment id and its data. */
export function addCommentMark(view: EditorView, text: string, user: UserInfo): CommentData | null {
  const { state } = view;
  let { from, to } = state.selection;
  if (from === to) {
    // the word around the caret
    const $p = state.doc.resolve(from);
    const t = $p.parent.textContent;
    let a = $p.parentOffset;
    let b = a;
    while (a > 0 && /[\p{L}\p{N}]/u.test(t[a - 1]!)) a--;
    while (b < t.length && /[\p{L}\p{N}]/u.test(t[b]!)) b++;
    if (a === b) return null;
    from = $p.start() + a;
    to = $p.start() + b;
  }
  const id = newId('k');
  const tr = state.tr.addMark(from, to, markTypes.comment!.create({ id })).setMeta('nw-no-track', true);
  view.dispatch(tr);
  return { id, author: user.name, initials: user.initials, date: new Date().toISOString(), text, parent: null, done: false };
}

/** Remove the anchor marks of comments from the document. */
export function removeCommentMarks(view: EditorView, ids: string[]): void {
  const { state } = view;
  const tr = state.tr;
  const set = new Set(ids);
  state.doc.descendants((node, pos) => {
    if (!node.isInline) return true;
    for (const m of node.marks) if (m.type.name === 'comment' && set.has(m.attrs.id)) tr.removeMark(pos, pos + node.nodeSize, m);
    return true;
  });
  if (tr.docChanged) view.dispatch(tr.setMeta('nw-no-track', true));
}

// ------------------------------------------------------------------------------------------------ tracked changes

export interface Change {
  /** `ins` / `del` of text and objects; `pins` / `pdel` of a paragraph mark; `fmt` of the formatting of text; `rins` / `rdel` of table rows; `ppr` / `tpr` of the properties of a paragraph or of a table and its cells. */
  kind: 'ins' | 'del' | 'pins' | 'pdel' | 'fmt' | 'rins' | 'rdel' | 'ppr' | 'tpr';
  id: string;
  author: string;
  date: string;
  ranges: { from: number; to: number }[];
  /** Text of the change (for the list). */
  text: string;
}

/** Every tracked change of the document in order. Text marks with the same id form one change. */
export function listChanges(doc: PMNode): Change[] {
  const byKey = new Map<string, Change>();
  const order: Change[] = [];
  const add = (kind: Change['kind'], attrs: { id: string; author: string; date: string }, from: number, to: number, text: string) => {
    const key = `${kind}:${attrs.id}:${attrs.author}`;
    let c = byKey.get(key);
    if (!c) {
      c = { kind, id: attrs.id, author: attrs.author, date: attrs.date, ranges: [], text: '' };
      byKey.set(key, c);
      order.push(c);
    }
    const last = c.ranges[c.ranges.length - 1];
    if (last && last.to === from) last.to = to;
    else c.ranges.push({ from, to });
    c.text += text;
  };
  // what a tracked row holds is part of the change of the row
  const rows: { from: number; to: number; kind: string; author: string }[] = [];
  const inRow = (pos: number, kind: 'ins' | 'del', author: string) => rows.some((r) => r.kind === kind && r.author === author && pos > r.from && pos < r.to);
  // one change for the properties of a table and its cells, by author
  const tableChanges = (table: PMNode, pos: number) => {
    const found = new Map<string, PrChange>();
    const note = (c: PrChange | null) => c && !found.has(c.author) && found.set(c.author, c);
    note(table.attrs.prChange as PrChange | null);
    table.forEach((row) => row.forEach((cell) => note(cell.attrs.prChange as PrChange | null)));
    for (const c of found.values()) {
      const key = `tpr:${pos}:${c.author}`;
      const change: Change = { kind: 'tpr', id: c.id, author: c.author, date: c.date, ranges: [{ from: pos, to: pos + table.nodeSize }], text: table.textContent.slice(0, 80) || '—' };
      byKey.set(key, change);
      order.push(change);
    }
  };
  doc.descendants((node, pos) => {
    if (node.type.name === 'table') tableChanges(node, pos);
    if (node.type.name === 'paragraph' && node.attrs.prChange) add('ppr', node.attrs.prChange as PrChange, pos, pos + node.nodeSize, node.textContent || '¶');
    if (node.type.name === 'table_row' && node.attrs.change) {
      const c = node.attrs.change as RowChange;
      rows.push({ from: pos, to: pos + node.nodeSize, kind: c.kind, author: c.author });
      const cells: string[] = [];
      node.forEach((cell) => cell.textContent && cells.push(cell.textContent));
      add(c.kind === 'ins' ? 'rins' : 'rdel', c, pos, pos + node.nodeSize, cells.join(' · ') || '—');
    }
    if (node.isInline) {
      for (const m of node.marks) {
        if ((m.type.name === 'ins' || m.type.name === 'del') && inRow(pos, m.type.name, m.attrs.author)) continue;
        if (m.type.name === 'ins') add('ins', m.attrs as never, pos, pos + node.nodeSize, node.isText ? node.text! : '¤');
        else if (m.type.name === 'del') add('del', m.attrs as never, pos, pos + node.nodeSize, node.isText ? node.text! : '¤');
        else if (m.type.name === 'fmt') add('fmt', m.attrs as never, pos, pos + node.nodeSize, node.isText ? node.text! : '¤');
      }
    } else if (node.type.name === 'paragraph') {
      if (node.attrs.ins && !inRow(pos, 'ins', node.attrs.ins.author)) add('pins', node.attrs.ins, pos + node.nodeSize - 1, pos + node.nodeSize, '¶');
      if (node.attrs.del && !inRow(pos, 'del', node.attrs.del.author)) add('pdel', node.attrs.del, pos + node.nodeSize - 1, pos + node.nodeSize, '¶');
    }
    return true;
  });
  // keep the order of the first range
  return order.sort((a, b) => a.ranges[0]!.from - b.ranges[0]!.from);
}

const sameDay = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10);
void sameDay;

function markFragment(f: Fragment, mark: Mark): Fragment {
  const out: PMNode[] = [];
  f.forEach((n) => {
    if (n.isInline) out.push(n.mark(mark.addToSet(n.marks.filter((m) => m.type !== mark.type))));
    else out.push(n.copy(markFragment(n.content, mark)));
  });
  return Fragment.fromArray(out);
}

function markRows(f: Fragment, change: RowChange): Fragment {
  const out: PMNode[] = [];
  f.forEach((n) => {
    if (n.isInline || n.isTextblock) out.push(n);
    else if (n.type.name === 'table_row') out.push(n.type.create({ ...n.attrs, change }, markRows(n.content, change), n.marks));
    else out.push(n.copy(markRows(n.content, change)));
  });
  return Fragment.fromArray(out);
}

/**
 * Turn the edit of a transaction into a tracked change: inserted text gets an `ins` mark and deleted text keeps its place
 * with a `del` mark (deleted paragraph marks and inserted ones are recorded on the paragraph). Edits that cannot be
 * tracked are applied as they are.
 */
export function trackTransaction(tr: Transaction, state: EditorState, user: UserInfo): Transaction {
  if (!tr.docChanged || tr.getMeta('nw-no-track') || tr.getMeta('nw-load')) return tr;
  const steps = tr.steps;
  // only plain replacements, with positions going from the end of the document to its start (typing, deleting, replace all)
  let prevFrom = Infinity;
  // changes of properties are recorded when the edit is only formatting (alignment, indents, shading of cells…)
  const formatOnly = tr.getMeta('addToHistory') !== false && steps.every((s) => s instanceof AddMarkStep || s instanceof RemoveMarkStep || propsTarget(s) !== null);
  for (const s of steps) {
    if (s instanceof AddMarkStep || s instanceof RemoveMarkStep || (formatOnly && propsTarget(s) !== null)) continue;
    if (!(s instanceof ReplaceStep)) return tr;
    if (s.from > prevFrom) return tr;
    prevFrom = s.from;
  }
  const date = new Date().toISOString();
  const rev = { id: newId('r'), author: user.name, date };
  const insMark = (at: number, doc: PMNode): Mark => {
    // typing right after our own insertion continues it
    const before = doc.resolve(at).nodeBefore;
    const prev = before?.marks.find((m) => m.type.name === 'ins' && m.attrs.author === user.name);
    return prev ?? markTypes.ins!.create(rev);
  };
  const delMark = markTypes.del!.create(rev);
  const nt = state.tr;
  let caret: number | null = null;
  const oldHead = state.selection.head;
  for (const step of steps) {
    const props = formatOnly ? propsTarget(step) : null;
    if (props !== null) {
      trackProps(nt, step, props, rev);
      continue;
    }
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
      // a change of formatting is recorded with the formatting the text had, once (the first one is the one to go back to)
      const formatting = FORMAT_MARKS.includes(step.mark.type.name);
      const segs: { from: number; to: number; before: Mark[] }[] = [];
      if (formatting) {
        nt.doc.nodesBetween(step.from, step.to, (node, pos) => {
          if (!node.isInline || !node.isText) return true;
          const own = node.marks.some((m) => (m.type.name === 'ins' && m.attrs.author === user.name) || m.type.name === 'del' || m.type.name === 'fmt');
          if (!own) segs.push({ from: Math.max(step.from, pos), to: Math.min(step.to, pos + node.nodeSize), before: node.marks.filter((m) => FORMAT_MARKS.includes(m.type.name)) });
          return true;
        });
      }
      nt.step(step);
      for (const sg of segs) {
        const before = JSON.stringify(sg.before.map((m) => ({ type: m.type.name, attrs: m.attrs })));
        nt.addMark(sg.from, sg.to, markTypes.fmt!.create({ ...rev, before }));
      }
      continue;
    }
    const s = step as ReplaceStep;
    const doc = nt.doc;
    const { from, to } = s;
    let insertAt = to;
    // 1) the deleted part stays, marked
    if (to > from) {
      const removable: { from: number; to: number }[] = [];
      const paragraphs: number[] = [];
      const rows: number[] = [];
      doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === 'table_row' && pos >= from && pos + node.nodeSize <= to) {
          const change = node.attrs.change as RowChange | null;
          // a row this author had inserted goes away for good
          if (change?.kind === 'ins' && change.author === user.name) {
            removable.push({ from: pos, to: pos + node.nodeSize });
            return false;
          }
          if (!change) rows.push(pos);
        }
        if (node.isInline) {
          const a = Math.max(from, pos);
          const b = Math.min(to, pos + node.nodeSize);
          const own = node.marks.find((m) => m.type.name === 'ins' && m.attrs.author === user.name);
          if (own) removable.push({ from: a, to: b });
          else if (!node.marks.some((m) => m.type.name === 'del')) nt.addMark(a, b, delMark);
        } else if (node.type.name === 'paragraph' && pos + node.nodeSize - 1 < to && pos + node.nodeSize - 1 >= from) {
          paragraphs.push(pos);
        }
        return true;
      });
      for (const p of paragraphs) {
        const para = nt.doc.nodeAt(p);
        if (para && !para.attrs.del && !para.attrs.ins) nt.setNodeMarkup(p, undefined, { ...para.attrs, del: rev });
      }
      for (const p of rows) nt.setNodeMarkup(p, undefined, { ...nt.doc.nodeAt(p)!.attrs, change: { kind: 'del', ...rev } });
      for (const r of removable.reverse()) {
        nt.delete(r.from, r.to);
        insertAt -= r.to - r.from;
      }
    }
    // 2) the inserted part gets the insertion mark
    if (s.slice.size > 0) {
      const mark = insMark(insertAt, nt.doc);
      const marked = markFragment(s.slice.content, mark);
      // whole rows that are inserted (a new row, a new table) are recorded on the rows too
      const slice = new Slice(s.slice.openStart || s.slice.openEnd ? marked : markRows(marked, { kind: 'ins', ...rev }), s.slice.openStart, s.slice.openEnd);
      const before = nt.doc.content.size;
      nt.step(new ReplaceStep(insertAt, insertAt, slice));
      const added = nt.doc.content.size - before;
      // an inserted paragraph break is recorded on the paragraph that ends there
      if (slice.content.childCount > 1 || (slice.openStart > 0 && slice.openEnd > 0 && slice.content.childCount >= 2)) {
        const $a = nt.doc.resolve(insertAt);
        const para = $a.parent;
        if (para.type.name === 'paragraph' && !para.attrs.ins) nt.setNodeMarkup($a.before(), undefined, { ...para.attrs, ins: rev });
      }
      caret = insertAt + added;
    } else {
      // a deletion: the caret goes before the deleted text when deleting backwards, after it when deleting forwards
      caret = oldHead >= to ? from : to;
    }
  }
  if (caret !== null) {
    const $c = nt.doc.resolve(Math.max(0, Math.min(caret, nt.doc.content.size)));
    nt.setSelection(TextSelection.near($c, -1));
  }
  nt.setMeta('addToHistory', tr.getMeta('addToHistory'));
  nt.scrollIntoView();
  for (const key of ['uiEvent', 'paste', 'composition', 'pointer']) {
    const v = tr.getMeta(key);
    if (v !== undefined) nt.setMeta(key, v);
  }
  return nt;
}

// ------------------------------------------------------------------------------------------------ accept and reject

function applyOne(tr: Transaction, c: Change, accept: boolean): void {
  // from the end so that the earlier ranges keep their positions
  const ranges = [...c.ranges].sort((a, b) => b.from - a.from);
  for (const r of ranges) {
    const from = tr.mapping.map(r.from);
    const to = tr.mapping.map(r.to);
    // what was inside something already taken out is gone
    if (from >= to) continue;
    if (c.kind === 'ppr' || c.kind === 'tpr') {
      applyProps(tr, from, c, accept);
    } else if (c.kind === 'rins' || c.kind === 'rdel') {
      applyRows(tr, from, to, c, accept);
    } else if (c.kind === 'fmt') {
      if (!accept) {
        // go back to the formatting the text had: take off what is formatting now and put the old one back
        const nodes: { a: number; b: number; before: { type: string; attrs: Record<string, unknown> }[] }[] = [];
        tr.doc.nodesBetween(from, to, (node, pos) => {
          const f = node.isText ? node.marks.find((m) => m.type.name === 'fmt') : undefined;
          if (!f) return true;
          let before: { type: string; attrs: Record<string, unknown> }[] = [];
          try {
            before = JSON.parse(f.attrs.before);
          } catch {
            /* damaged: the text goes back to no formatting */
          }
          nodes.push({ a: Math.max(from, pos), b: Math.min(to, pos + node.nodeSize), before });
          return true;
        });
        for (const n of nodes) {
          for (const name of FORMAT_MARKS) if (markTypes[name]) tr.removeMark(n.a, n.b, markTypes[name]!);
          for (const m of n.before) if (markTypes[m.type]) tr.addMark(n.a, n.b, markTypes[m.type]!.create(m.attrs));
        }
      }
      tr.removeMark(from, to, markTypes.fmt);
    } else if (c.kind === 'ins') {
      if (accept) tr.removeMark(from, to, markTypes.ins);
      else tr.delete(from, to);
    } else if (c.kind === 'del') {
      if (accept) tr.delete(from, to);
      else tr.removeMark(from, to, markTypes.del);
    } else {
      // a paragraph mark: r covers the end token of the paragraph
      const $e = tr.doc.resolve(from);
      const paraStart = $e.before();
      const para = $e.parent;
      if (para.type.name !== 'paragraph') continue;
      const clear = (key: 'ins' | 'del') => tr.setNodeMarkup(paraStart, undefined, { ...para.attrs, [key]: null });
      const join = () => {
        const after = paraStart + para.nodeSize;
        const next = tr.doc.nodeAt(after);
        if (next && next.type.name === 'paragraph') {
          tr.join(after);
          // the merged paragraph keeps the properties of the paragraph whose mark survives
          tr.setNodeMarkup(paraStart, undefined, { ...next.attrs, ins: null, del: null });
        } else clear(c.kind === 'pins' ? 'ins' : 'del');
      };
      if (c.kind === 'pins') accept ? clear('ins') : join();
      else accept ? join() : clear('del');
    }
  }
}

/** The attributes a node had before a tracked change of its properties. */
function oldAttrs(node: PMNode, change: PrChange): Record<string, unknown> {
  const spec = node.type.spec.attrs ?? {};
  // the width of a cell only goes back if the change says which it was
  const keys = PR_KEYS[node.type.name]!.filter((k) => k !== 'colwidth' || 'colwidth' in change.before);
  return { ...node.attrs, ...Object.fromEntries(keys.map((k) => [k, k in change.before ? change.before[k] : spec[k]?.default])) };
}

/** Accept or reject a change of properties: of one paragraph, or of a table and its cells. */
function applyProps(tr: Transaction, at: number, c: Change, accept: boolean): void {
  const node = tr.doc.nodeAt(at);
  if (!node) return;
  const targets: number[] = [at];
  if (c.kind === 'tpr') {
    node.forEach((row, rowAt) => row.forEach((_cell, cellAt) => targets.push(at + 1 + rowAt + 1 + cellAt)));
  }
  for (const pos of targets) {
    const n = tr.doc.nodeAt(pos)!;
    const change = n.attrs.prChange as PrChange | null;
    if (!change || change.author !== c.author) continue;
    tr.setNodeMarkup(pos, undefined, { ...(accept ? n.attrs : oldAttrs(n, change)), prChange: null });
  }
}

/** The position of the node whose attributes a step changes, when that is all it does. */
function propsTarget(s: Step): number | null {
  if (s instanceof AttrStep) return s.pos;
  if (s instanceof ReplaceAroundStep && (s as unknown as { structure: boolean }).structure && s.gapFrom === s.from + 1 && s.gapTo === s.to - 1 && s.insert === 1 && s.slice.content.childCount === 1) return s.from;
  return null;
}

/** Apply a step that changes attributes and record what the node had, once: the first one is the one to go back to. */
function trackProps(nt: Transaction, step: Step, at: number, rev: { id: string; author: string; date: string }): void {
  const old = nt.doc.nodeAt(at);
  nt.step(step);
  const now = nt.doc.nodeAt(at);
  if (!old || !now || old.type !== now.type) return;
  const keys = PR_KEYS[now.type.name];
  if (!keys || (now.attrs.ins as { author?: string } | null)?.author === rev.author) return;
  const spec = now.type.spec.attrs ?? {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  if (keys.every((k) => same(old.attrs[k], now.attrs[k]))) return;
  const known = old.attrs.prChange as PrChange | null;
  const before = known ? known.before : Object.fromEntries(keys.filter((k) => !same(old.attrs[k], spec[k]?.default)).map((k) => [k, old.attrs[k]]));
  const change: PrChange = known ?? { ...rev, before };
  // put back as it was: there is no change left
  const back = keys.every((k) => k === 'colwidth' || same(now.attrs[k], k in change.before ? change.before[k] : spec[k]?.default));
  nt.setNodeMarkup(at, undefined, { ...now.attrs, prChange: back ? null : change });
}

/** Accept or reject the rows of one change between two positions: the row goes away, or stays as a plain one. */
function applyRows(tr: Transaction, from: number, to: number, c: Change, accept: boolean): void {
  const found: number[] = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name !== 'table_row') return true;
    const change = node.attrs.change as RowChange | null;
    if (pos >= from && change && change.id === c.id && change.author === c.author) found.push(pos);
    return true;
  });
  const remove = (c.kind === 'rins') !== accept;
  const mark = c.kind === 'rins' ? markTypes.ins! : markTypes.del!;
  for (const pos of found.reverse()) {
    const row = tr.doc.nodeAt(pos)!;
    const $row = tr.doc.resolve(pos);
    const table = $row.parent;
    if (remove) {
      if (table.childCount === 1) tr.delete($row.before(), $row.after());
      else removeRow(tr, { map: TableMap.get(table), tableStart: $row.start(), table, left: 0, top: $row.index(), right: TableMap.get(table).width, bottom: $row.index() + 1 }, $row.index());
      continue;
    }
    tr.setNodeMarkup(pos, undefined, { ...row.attrs, change: null });
    const inside: { pos: number; node: PMNode }[] = [];
    row.descendants((n, p) => {
      if (n.type.name === 'paragraph') inside.push({ pos: pos + 1 + p, node: n });
      return true;
    });
    for (const p of inside) {
      for (const m of p.node.content.content.flatMap((n) => n.marks.filter((x) => x.type === mark && x.attrs.author === c.author))) tr.removeMark(p.pos + 1, p.pos + p.node.nodeSize - 1, m);
      const key = c.kind === 'rins' ? 'ins' : 'del';
      if ((p.node.attrs[key] as { author?: string } | null)?.author === c.author) tr.setNodeMarkup(p.pos, undefined, { ...p.node.attrs, [key]: null });
    }
  }
}

export function applyChanges(view: EditorView, changes: Change[], accept: boolean): void {
  if (!changes.length) return;
  const tr = view.state.tr;
  // later changes first so that positions stay valid
  for (const c of [...changes].sort((a, b) => b.ranges[0]!.from - a.ranges[0]!.from)) applyOne(tr, c, accept);
  view.dispatch(tr.setMeta('nw-no-track', true).scrollIntoView());
}

/** Style rules that hide the marks of the reviewers that are not being shown: their text looks as if it were accepted. */
export function reviewerCss(hidden: Set<string>, commentIds: string[]): string {
  const out: string[] = [];
  for (const author of hidden) {
    const a = `[data-author="${author.replace(/["\\\n]/g, '\\$&')}"]`;
    out.push(`.nw-sheet ins.nw-ins${a}{color:inherit !important;text-decoration:none !important;background:none !important}`);
    out.push(`.nw-sheet del.nw-del${a},.nw-sheet tr.nw-row-del${a}{display:none !important}`);
    out.push(`.nw-sheet span.nw-fmt${a}{border:0 !important;background:none !important}`);
    out.push(`.nw-sheet tr.nw-row-ins${a}>*{background:none !important}`);
  }
  for (const id of commentIds) out.push(`.nw-sheet .nw-comment[data-id="${id.replace(/["\\\n]/g, '\\$&')}"]{background:none !important;border:0 !important}`);
  return out.join('\n');
}

export function changesIn(doc: PMNode, from: number, to: number): Change[] {
  return listChanges(doc).filter((c) => c.ranges.some((r) => r.from < to && r.to > from) || (from === to && c.ranges.some((r) => r.from <= from && r.to >= from)));
}

export function nextChange(state: EditorState, dir: 1 | -1): Change | null {
  const all = listChanges(state.doc);
  if (!all.length) return null;
  const head = state.selection.head;
  if (dir === 1) return all.find((c) => c.ranges[0]!.from >= head && !(c.ranges[0]!.from === head && state.selection.empty && false)) ?? all[0]!;
  const before = [...all].reverse().find((c) => c.ranges[0]!.to <= head - (state.selection.empty ? 0 : 0) - (state.selection.empty ? 1 : 0));
  return before ?? all[all.length - 1]!;
}

export function selectChange(view: EditorView, c: Change): void {
  const r = c.ranges[0]!;
  const doc = view.state.doc;
  const from = Math.min(r.from, doc.content.size);
  const to = Math.min(r.to, doc.content.size);
  const sel = c.kind === 'ppr' || c.kind === 'tpr' ? TextSelection.near(doc.resolve(from + 1), 1) : c.kind === 'pins' || c.kind === 'pdel' ? TextSelection.near(doc.resolve(Math.max(1, from - 1)), -1) : TextSelection.create(doc, from, Math.max(from, to));
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
  view.focus();
}

// ------------------------------------------------------------------------------------------------ protection

export type ProtectionMode = 'readOnly' | 'forms' | 'comments' | 'trackedChanges';

/** Where a step touches content controls (for form filling and locked controls). */
function inControl($from: ReturnType<PMNode['resolve']>, $to: ReturnType<PMNode['resolve']>): { whole: PMNode | null; same: boolean } {
  for (let d = Math.min($from.depth, $to.depth); d > 0; d--) {
    const a = $from.node(d);
    if ((a.type.name === 'content_control' || a.type.name === 'content_control_block') && a === $to.node(d)) return { whole: a, same: true };
  }
  return { whole: null, same: false };
}

/**
 * Editing restrictions and locked content controls. `getMode` returns the active restriction of the document, if any.
 */
export function protectionPlugin(getMode: () => ProtectionMode | null): Plugin {
  return new Plugin({
    filterTransaction(tr) {
      if (!tr.docChanged || tr.getMeta('nw-allow')) return true;
      const mode = getMode();
      for (let i = 0; i < tr.steps.length; i++) {
        const step = tr.steps[i]!;
        const doc = tr.docs[i]!;
        const range = step instanceof ReplaceStep ? { from: step.from, to: step.to } : null;
        if (mode === 'readOnly') return false;
        if (mode === 'comments') {
          const ok = (step instanceof AddMarkStep || step instanceof RemoveMarkStep) && (step as AddMarkStep).mark.type.name === 'comment';
          if (!ok && !tr.getMeta('nw-comment')) return false;
        }
        if (mode === 'forms' && !tr.getMeta('nw-form')) {
          if (!range) return false;
          const c = inControl(doc.resolve(range.from), doc.resolve(range.to));
          if (!c.same) return false;
        }
        // locked controls
        if (range) {
          const $f = doc.resolve(range.from);
          const $t = doc.resolve(range.to);
          const c = inControl($f, $t);
          if (c.whole?.attrs.lock === 'contentLocked' && !tr.getMeta('nw-form')) return false;
          // deleting a control that cannot be deleted
          let blocked = false;
          doc.nodesBetween(range.from, range.to, (node, pos) => {
            if ((node.type.name === 'content_control' || node.type.name === 'content_control_block') && (node.attrs.lock === 'sdtLocked' || node.attrs.lock === 'sdtContentLocked') && pos >= range.from && pos + node.nodeSize <= range.to) blocked = true;
            return !blocked;
          });
          if (blocked) return false;
        }
      }
      return true;
    },
  });
}

void nodeTypes;
