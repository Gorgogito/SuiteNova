// Campos, bloques de creación y secciones repetidas sobre el documento abierto.
import { collectBookmarks, docStats, evaluateField, fieldInstr, formatDate, nodeTypes, parseFieldInstr, readDocx, writerSchema, type BuildingBlock, type FieldValues, type RowRepeat } from '@suitenova/writer-core';
import { getLocale } from '@suitenova/core-ui';
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { TableMap } from 'prosemirror-tables';
import type { WriterCtl } from './doc';
import { pageLabelOfPos } from './refs-actions';
import { getUser } from './review';

const locale = (): string => (getLocale() === 'en' ? 'en' : 'es');

/** The text of the nearest paragraph with a style (its name as the file or Word says it), looking back from a position first. */
function styleText(ctl: WriterCtl, style: string, pos: number): string | null {
  const wanted = style.trim().toLowerCase();
  const level = /^[1-9]$/.test(wanted) ? Number(wanted) : null;
  const ids = new Set(
    ctl.styles
      .filter((s) => (level ? s.heading === level : [s.name, s.id, s.wordName ?? ''].some((n) => n.toLowerCase() === wanted)))
      .map((s) => s.id),
  );
  // the English names Word writes in its own instructions
  const heading = /^(?:heading|título) ([1-9])$/.exec(wanted);
  if (heading) ids.add(`Heading${heading[1]}`);
  let before: string | null = null;
  let after: string | null = null;
  ctl.mainView?.state.doc.descendants((n, p) => {
    if (n.type.name !== 'paragraph') return true;
    if (ids.has(n.attrs.style ?? 'Normal') && n.textContent) {
      if (p <= pos) before = n.textContent;
      else after ??= n.textContent;
    }
    return false;
  });
  return before ?? after;
}

/** What the fields of the open document can be worked out from, at a position of its text. */
export function fieldValues(ctl: WriterCtl, pos: number): FieldValues {
  const doc = ctl.mainView?.state.doc;
  const stats = doc ? docStats(doc) : null;
  const page = pageLabelOfPos(ctl, pos);
  return {
    now: new Date(),
    locale: locale(),
    title: ctl.title,
    subject: ctl.subject,
    author: ctl.author,
    keywords: ctl.keywords,
    comments: ctl.description,
    category: ctl.category,
    company: ctl.company,
    custom: Object.fromEntries(ctl.customProps.map((p) => [p.name, p.value])),
    created: ctl.created ? new Date(ctl.created) : null,
    saved: ctl.dirty ? null : new Date(),
    fileName: ctl.fileName ?? 'Documento1.docx',
    userName: getUser().name,
    ...(page !== null ? { page } : {}),
    pages: ctl.pageSpecs.length,
    ...(stats ? { words: stats.words, characters: stats.charsNoSpaces } : {}),
    styleText: (s) => styleText(ctl, s, pos),
    variables: ctl.variables ?? {},
    template: ctl.template ?? 'Normal.dotm',
    revision: ctl.revision ?? 1,
    editMinutes: ctl.editMinutes ?? 0,
    lastSavedBy: ctl.lastModifiedBy ?? getUser().name,
    bookmarkText: (name) => bookmarkText(ctl, name, pos),
    ...sectionNumbers(ctl, pos),
  };
}

/** What a name in a formula stands for: the value a SET field before the position gave it, or the text of the bookmark. */
function bookmarkText(ctl: WriterCtl, name: string, pos: number): string | null {
  const doc = ctl.mainView?.state.doc;
  if (!doc) return null;
  const wanted = name.toLowerCase();
  let set: string | null = null;
  doc.descendants((n, p) => {
    if (p >= pos) return false;
    // SET is kept with the rules of a mail merge
    if (n.type.name !== 'field' || n.attrs.kind !== 'merge-rule' || n.attrs.arg !== 'SET') return true;
    const m = /^\s*(\S+)\s+(?:"([^"]*)"|(\S+))/.exec(String(n.attrs.switches ?? ''));
    if (m && m[1]!.toLowerCase() === wanted) set = m[2] ?? m[3] ?? '';
    return false;
  });
  if (set !== null) return set;
  const mark = [...collectBookmarks(doc)].find(([k]) => k.toLowerCase() === wanted);
  return mark ? mark[1].text : null;
}

/** The number of the section at a position and how many pages it has. */
function sectionNumbers(ctl: WriterCtl, pos: number): { section: number; sectionPages: number } {
  let at = 0;
  ctl.sections().forEach((s, i) => {
    if (s.pos <= pos) at = i;
  });
  return { section: at + 1, sectionPages: Math.max(1, ctl.pageSpecs.filter((p) => p.section === at && !p.blank).length) };
}

/** The result of a field that is not numbering or a reference; undefined when it keeps the one it has. */
export function otherFieldResult(ctl: WriterCtl, node: PMNode, pos: number): string | undefined {
  const a = node.attrs;
  if (!['raw', 'formula', 'section', 'sectionpages', 'date', 'time', 'title', 'author', 'filename', 'page', 'pages', 'numpages', 'merge-rule'].includes(a.kind)) return undefined;
  // the rules of a mail merge are decided by the data of each record
  if (a.kind === 'merge-rule' && (ctl.mailMerge || a.arg !== 'IF')) return undefined;
  const r = evaluateField(fieldInstr(a as never), fieldValues(ctl, pos));
  // a formula of a table cell is worked out with the others of its table
  if (a.kind === 'formula') {
    const $p = ctl.mainView!.state.doc.resolve(pos);
    for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'table') return undefined;
  }
  return r ?? undefined;
}

/** A field as «Insert field» makes it: the spec of its code and, when it can be worked out, its result. */
export function fieldNode(ctl: WriterCtl, code: string, pos: number): PMNode {
  const spec = parseFieldInstr(code) ?? { kind: 'raw', arg: code.trim(), switches: null };
  const result = evaluateField(fieldInstr(spec), fieldValues(ctl, pos));
  return nodeTypes.field!.create({ ...spec, result });
}

/** The field selected (as a node) or right before the cursor. */
export function fieldAt(state: EditorState): { pos: number; node: PMNode } | null {
  const s = state.selection;
  if (s instanceof NodeSelection) return s.node.type.name === 'field' ? { pos: s.from, node: s.node } : null;
  const before = s.$from.nodeBefore;
  if (s.empty && before?.type.name === 'field') return { pos: s.from - before.nodeSize, node: before };
  const after = s.$from.nodeAfter;
  return after?.type.name === 'field' && s.to <= s.from + after.nodeSize ? { pos: s.from, node: after } : null;
}

/** A date written with a picture: as a field that updates itself, or as plain text. */
export function insertDate(ctl: WriterCtl, picture: string, auto: boolean): Command {
  return (state, dispatch) => {
    const node = auto
      ? nodeTypes.field!.create({ kind: 'date', arg: picture, result: formatDate(new Date(), picture, locale()) })
      : writerSchema.text(formatDate(new Date(), picture, locale()), state.storedMarks ?? state.selection.$from.marks());
    void ctl;
    dispatch?.(state.tr.replaceSelectionWith(node, false).scrollIntoView());
    return true;
  };
}

// ------------------------------------------------------------------------------------------------ building blocks

const LIBRARY = 'suitenova.writer.blocks';

/** The blocks kept on this computer, offered in every document. */
export function libraryBlocks(): BuildingBlock[] {
  try {
    const list = JSON.parse(localStorage.getItem(LIBRARY) ?? '[]') as BuildingBlock[];
    return Array.isArray(list) ? list.filter((b) => b && typeof b.name === 'string' && Array.isArray(b.content)) : [];
  } catch {
    return [];
  }
}
const store = (list: BuildingBlock[]) => localStorage.setItem(LIBRARY, JSON.stringify(list));

export const sameBlock = (a: BuildingBlock, b: BuildingBlock) => a.gallery === b.gallery && a.name.toLowerCase() === b.name.toLowerCase();

export function saveBlock(block: BuildingBlock): void {
  store([...libraryBlocks().filter((b) => !sameBlock(b, block)), block]);
}
export function deleteBlock(block: BuildingBlock): void {
  store(libraryBlocks().filter((b) => !sameBlock(b, block)));
}

/** Keep on this computer the AutoText and Quick Parts a Word template or document carries. Returns how many there were. */
export async function importBlocks(data: Uint8Array): Promise<number> {
  const blocks = (await readDocx(data)).doc.buildingBlocks ?? [];
  const named = blocks.filter((b) => b.name && b.content.length);
  if (named.length) store([...libraryBlocks().filter((b) => !named.some((n) => sameBlock(n, b))), ...named]);
  return named.length;
}

/** The blocks of the document (a template brings its own) and then those of this computer. */
export function allBlocks(ctl: WriterCtl): (BuildingBlock & { own: boolean })[] {
  const own = ctl.buildingBlocks;
  return [...own.map((b) => ({ ...b, own: true })), ...libraryBlocks().filter((b) => !own.some((o) => sameBlock(o, b))).map((b) => ({ ...b, own: false }))];
}

/** The selection as the blocks of a new building block (whole paragraphs when it spans more than one). */
export function selectionContent(state: EditorState): unknown[] {
  const { $from, $to, from, to } = state.selection;
  if (from === to) return [];
  if ($from.sameParent($to) && $from.parent.type.name === 'paragraph') return [nodeTypes.paragraph!.create($from.parent.attrs, state.doc.slice(from, to).content).toJSON()];
  const range = $from.blockRange($to, (n) => n.type.name === 'section');
  if (!range) return [];
  const out: unknown[] = [];
  for (let i = range.startIndex; i < range.endIndex; i++) out.push(range.parent.child(i).toJSON());
  return out;
}

/** Put a building block at the cursor: one paragraph joins the line, several go as blocks. */
export function insertBlock(block: BuildingBlock): Command {
  return (state, dispatch) => {
    let nodes: PMNode[];
    try {
      nodes = block.content.map((c) => writerSchema.nodeFromJSON(c));
    } catch {
      return false;
    }
    if (!nodes.length) return false;
    const inline = nodes.length === 1 && nodes[0]!.type.name === 'paragraph' && state.selection.$from.parent.type.name === 'paragraph' && state.selection.$from.parent.content.size > 0;
    const slice = inline ? new Slice(nodes[0]!.content, 0, 0) : new Slice(Fragment.from(nodes), 0, 0);
    dispatch?.(state.tr.replaceSelection(slice).scrollIntoView());
    return true;
  };
}

/** F3: the name of an AutoText before the cursor is replaced by it. */
export function expandAutoText(ctl: WriterCtl): Command {
  return (state, dispatch) => {
    const { $from, empty, from } = state.selection;
    if (!empty) return false;
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼').toLowerCase();
    const found = allBlocks(ctl)
      .filter((b) => b.gallery === 'autoText' && before.endsWith(b.name.toLowerCase()) && !/[\p{L}\p{N}]/u.test(before.charAt(before.length - b.name.length - 1)))
      .sort((a, b) => b.name.length - a.name.length)[0];
    if (!found) return false;
    const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from - found.name.length, from)));
    return insertBlock(found)(selected, dispatch);
  };
}

// ------------------------------------------------------------------------------------------------ repeating sections

const BLOCK = 'content_control_block';

/** The repeating section around the cursor, and which of its items holds it. `rows` is set when the section repeats rows of a
 * table: `section` and `pos` are then the table's. */
export function repeatingAt(state: EditorState): { section: PMNode; pos: number; item: number; rows?: string } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === BLOCK && n.attrs.kind === 'repeating') return { section: n, pos: $from.before(d), item: Math.min($from.index(d), n.childCount - 1) };
    const repeat = n.type.name === 'table_row' ? (n.attrs.repeat as RowRepeat | null) : null;
    if (repeat) return { section: $from.node(d - 1), pos: $from.before(d - 1), item: repeat.item, rows: repeat.id };
  }
  return null;
}

/** The rows of a table with where each one is. */
function rowsOf(table: PMNode, tablePos: number): { row: PMNode; pos: number; repeat: RowRepeat | null }[] {
  const out: { row: PMNode; pos: number; repeat: RowRepeat | null }[] = [];
  table.forEach((row, offset) => out.push({ row, pos: tablePos + 1 + offset, repeat: row.attrs.repeat as RowRepeat | null }));
  return out;
}

/** Make the selected rows of a table the first item of a repeating section. Cells merged with rows outside are not split. */
const wrapRows: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== 'table') depth--;
  if (!depth || $to.depth < depth || $to.before(depth) !== $from.before(depth)) return false;
  const table = $from.node(depth);
  const first = $from.index(depth);
  const last = $to.index(depth);
  const map = TableMap.get(table);
  const crosses = (row: number) => row > 0 && row < map.height && Array.from({ length: map.width }, (_, c) => c).some((c) => map.map[row * map.width + c] === map.map[(row - 1) * map.width + c]);
  if (crosses(first) || crosses(last + 1)) return false;
  const repeat: RowRepeat = { id: `rs-${Date.now().toString(36)}`, title: 'Sección repetida', tag: '', item: 0 };
  const tr = state.tr;
  for (const r of rowsOf(table, $from.before(depth)).slice(first, last + 1)) tr.setNodeMarkup(r.pos, undefined, { ...r.row.attrs, repeat });
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** Make the selected paragraphs and tables the first item of a repeating section. */
export const wrapRepeating: Command = (state, dispatch) => {
  if (repeatingAt(state)) return false;
  const { $from } = state.selection;
  // inside one table what repeats is its rows; inside a single cell too, as in Word
  if (wrapRows(state, dispatch)) return true;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'table' && state.selection.$to.pos < $from.after(d)) return false;
  const range = state.selection.$from.blockRange(state.selection.$to, (n) => n.type.name === 'section' || n.type.name === BLOCK);
  if (!range) return false;
  const blocks: PMNode[] = [];
  for (let i = range.startIndex; i < range.endIndex; i++) blocks.push(range.parent.child(i));
  const id = `rs-${Date.now().toString(36)}`;
  const item = nodeTypes[BLOCK]!.create({ kind: 'item', id: `${id}-1` }, blocks);
  const section = nodeTypes[BLOCK]!.create({ kind: 'repeating', id, title: 'Sección repetida' }, item);
  dispatch?.(state.tr.replaceWith(range.start, range.end, section).scrollIntoView());
  return true;
};

/** A new item after the one with the cursor (or after the last), with the same content. */
export function addItem(pos: number, after: number, rows?: string): Command {
  return (state, dispatch) => {
    const section = state.doc.nodeAt(pos);
    if (section && rows !== undefined) {
      const mine = rowsOf(section, pos).filter((r) => r.repeat?.id === rows);
      const model = mine.filter((r) => r.repeat!.item === after);
      if (!model.length) return false;
      const tr = state.tr;
      for (const r of mine) if (r.repeat!.item > after) tr.setNodeMarkup(r.pos, undefined, { ...r.row.attrs, repeat: { ...r.repeat!, item: r.repeat!.item + 1 } });
      const end = model[model.length - 1]!;
      tr.insert(end.pos + end.row.nodeSize, model.map((r) => r.row.type.create({ ...r.row.attrs, repeat: { ...r.repeat!, item: after + 1 } }, r.row.content)));
      dispatch?.(tr.scrollIntoView());
      return true;
    }
    if (!section || section.attrs.kind !== 'repeating') return false;
    let at = pos + 1;
    for (let i = 0; i <= after && i < section.childCount; i++) at += section.child(i).nodeSize;
    const model = section.child(Math.min(after, section.childCount - 1));
    const copy = model.type.create({ ...model.attrs, id: `${model.attrs.id}-${Date.now().toString(36)}` }, model.content);
    dispatch?.(state.tr.insert(at, copy).scrollIntoView());
    return true;
  };
}

export const removeItem: Command = (state, dispatch) => {
  const here = repeatingAt(state);
  if (!here) return false;
  if (here.rows !== undefined) {
    const mine = rowsOf(here.section, here.pos).filter((r) => r.repeat?.id === here.rows);
    const tr = state.tr;
    // the last item stays as plain rows
    if (mine.every((r) => r.repeat!.item === here.item)) {
      for (const r of mine) tr.setNodeMarkup(r.pos, undefined, { ...r.row.attrs, repeat: null });
    } else {
      for (const r of [...mine].reverse()) {
        if (r.repeat!.item === here.item) tr.delete(r.pos, r.pos + r.row.nodeSize);
        else if (r.repeat!.item > here.item) tr.setNodeMarkup(r.pos, undefined, { ...r.row.attrs, repeat: { ...r.repeat!, item: r.repeat!.item - 1 } });
      }
    }
    dispatch?.(tr.scrollIntoView());
    return true;
  }
  // the last item takes the section with it, leaving what it had
  if (here.section.childCount === 1) {
    dispatch?.(state.tr.replaceWith(here.pos, here.pos + here.section.nodeSize, here.section.child(0).content).scrollIntoView());
    return true;
  }
  let at = here.pos + 1;
  for (let i = 0; i < here.item; i++) at += here.section.child(i).nodeSize;
  dispatch?.(state.tr.delete(at, at + here.section.child(here.item).nodeSize).scrollIntoView());
  return true;
};
