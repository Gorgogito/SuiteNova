// «Combinar» documentos, como en Word: las revisiones de dos personas sobre el mismo texto quedan juntas, cada una con su autor.
// Se trabaja por párrafos: cada uno se reconoce por su texto original (el que queda al rechazar todos sus cambios).
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import type { CommentData } from './docx/model';
import { align, compareDocs, type CompareOptions } from './review-tools';

export interface CombineResult {
  doc: PMNode;
  /** The comments of the other document that had to be added. */
  comments: CommentData[];
  /** Changes of the other document that are now in the result. */
  changes: number;
  /** Paragraphs of the other document whose original text does not agree with this one: their changes could not be merged. */
  conflicts: number;
}

export interface CombineOptions extends CompareOptions {
  currentComments?: CommentData[];
  otherComments?: CommentData[];
}

const has = (n: PMNode, name: string): Mark | undefined => n.marks.find((m) => m.type.name === name);
const paragraphs = (doc: PMNode): { node: PMNode; pos: number }[] => {
  const out: { node: PMNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return true;
    out.push({ node, pos });
    return false;
  });
  return out;
};

/** One character of the original text of a paragraph, or one object in it. */
interface Unit {
  key: string;
  node: PMNode;
}

/** A paragraph as its original text and what was inserted before each unit of it. */
function split(p: PMNode): { units: Unit[]; inserts: PMNode[][] } {
  const units: Unit[] = [];
  const inserts: PMNode[][] = [[]];
  p.forEach((child) => {
    if (has(child, 'ins')) {
      inserts[inserts.length - 1]!.push(child);
      return;
    }
    const parts = child.isText ? [...child.text!].map((ch) => ({ key: ch, node: child.type.schema.text(ch, child.marks) })) : [{ key: `￼${child.type.name}`, node: child }];
    for (const u of parts) {
      units.push(u);
      inserts.push([]);
    }
  });
  return { units, inserts };
}

const originalText = (p: PMNode): string => split(p).units.map((u) => u.key).join('');

/** The text a document had before any change: deleted text back, inserted text and inserted paragraphs gone. */
export function rejectedDoc(doc: PMNode): PMNode {
  const walk = (node: PMNode): PMNode | null => {
    if (node.type.name === 'table_row' && (node.attrs.change as { kind: string } | null)?.kind === 'ins') return null;
    if (node.type.name === 'paragraph') {
      if (node.attrs.ins) return null;
      const content: PMNode[] = [];
      node.forEach((c) => {
        if (!has(c, 'ins')) content.push(c.mark(c.marks.filter((m) => !['del', 'fmt'].includes(m.type.name))));
      });
      return node.type.create({ ...node.attrs, del: null }, content, node.marks);
    }
    if (node.isLeaf || node.isText) return node;
    const kids: PMNode[] = [];
    node.forEach((c) => {
      const k = walk(c);
      if (k) kids.push(k);
    });
    const attrs = node.type.name === 'table_row' ? { ...node.attrs, change: null } : node.attrs;
    return node.type.create(attrs, kids, node.marks);
  };
  return walk(doc)!;
}

const tracked = (doc: PMNode): boolean => {
  let found = false;
  doc.descendants((n) => {
    if (n.attrs.ins || n.attrs.del || n.attrs.change || n.marks.some((m) => m.type.name === 'ins' || m.type.name === 'del')) found = true;
    return !found;
  });
  return found;
};

function mergeParagraph(a: PMNode, b: PMNode): { node: PMNode; changes: number } {
  const x = split(a);
  const y = split(b);
  const out: PMNode[] = [];
  let changes = 0;
  let inChange = false;
  const inserted = (nodes: PMNode[]) => nodes.map((n) => (n.isText ? n.text : n.type.name)).join('');
  for (let i = 0; i <= x.units.length; i++) {
    out.push(...x.inserts[i]!);
    // the same words inserted by both at the same place are kept once
    if (y.inserts[i]!.length && inserted(y.inserts[i]!) !== inserted(x.inserts[i]!)) {
      out.push(...y.inserts[i]!);
      changes++;
    }
    const unit = x.units[i];
    if (!unit) break;
    const other = y.units[i]!.node;
    let marks = unit.node.marks;
    const del = has(other, 'del');
    const newDeletion = !!del && !has(unit.node, 'del');
    if (newDeletion) marks = del!.addToSet(marks);
    if (newDeletion && !inChange) changes++;
    inChange = newDeletion;
    for (const m of other.marks) if (m.type.name === 'comment') marks = m.addToSet(marks);
    out.push(unit.node.mark(marks));
  }
  return { node: a.type.create({ ...a.attrs, del: a.attrs.del ?? b.attrs.del }, Fragment.fromArray(out), a.marks), changes: changes + (b.attrs.del && !a.attrs.del ? 1 : 0) };
}

/**
 * Put the revisions of `other` into `current`. When `other` has no tracked changes of its own, what it changed with respect
 * to the original of `current` is marked first, with the author given. Tables and sections are those of `current`.
 */
export function combineDocs(current: PMNode, other: PMNode, opts: CombineOptions): CombineResult {
  const revised = tracked(other) ? other : compareDocs(rejectedDoc(current), other, opts).doc;
  const mine = paragraphs(current);
  const theirs = paragraphs(revised);
  // the paragraphs that were there before the changes, on each side
  const oa = mine.filter((p) => !p.node.attrs.ins);
  const ob = theirs.filter((p) => !p.node.attrs.ins);
  const { match } = align(oa.map((p) => originalText(p.node)), ob.map((p) => originalText(p.node)));
  const partner = new Map<PMNode, number>();
  match.forEach((a, b) => a >= 0 && partner.set(ob[b]!.node, a));

  let changes = 0;
  let conflicts = 0;
  const replace = new Map<number, PMNode>();
  const after = new Map<number, PMNode[]>();
  const before: PMNode[] = [];
  let last: number | null = null;
  for (const t of theirs) {
    const a = partner.get(t.node);
    if (a === undefined) {
      const touched = !!t.node.attrs.ins || !!t.node.attrs.del || tracked(t.node);
      if (!t.node.attrs.ins) {
        if (touched) conflicts++;
        continue;
      }
      changes++;
      if (last === null) before.push(t.node);
      else after.set(last, [...(after.get(last) ?? []), t.node]);
      continue;
    }
    const target = oa[a]!;
    last = target.pos;
    const theirsText = originalText(t.node);
    if (originalText(target.node) !== theirsText) {
      if (tracked(t.node) || t.node.attrs.del) conflicts++;
      continue;
    }
    const merged = mergeParagraph(target.node, t.node);
    changes += merged.changes;
    replace.set(target.pos, merged.node);
  }

  let pendingBefore = before;
  const rebuild = (node: PMNode, pos: number): PMNode[] => {
    if (node.type.name === 'paragraph') {
      const head = pendingBefore;
      pendingBefore = [];
      return [...head, replace.get(pos) ?? node, ...(after.get(pos) ?? [])];
    }
    if (node.isLeaf || node.isTextblock) return [node];
    const kids: PMNode[] = [];
    node.forEach((c, offset) => kids.push(...rebuild(c, pos + 1 + offset)));
    return [node.copy(Fragment.fromArray(kids))];
  };
  const top: PMNode[] = [];
  current.forEach((c, offset) => top.push(...rebuild(c, offset)));
  const doc = current.copy(Fragment.fromArray(top));

  const used = new Set<string>();
  doc.descendants((n) => {
    for (const m of n.marks) if (m.type.name === 'comment') used.add(m.attrs.id as string);
  });
  const known = new Set((opts.currentComments ?? []).map((c) => c.id));
  const comments = (opts.otherComments ?? []).filter((c) => !known.has(c.id) && (used.has(c.id) || (c.parent && used.has(c.parent))));
  return { doc, comments, changes, conflicts };
}
