import { SPAN_KEYS, normalizeSpans, segments, type Font, type TextSpan } from '@suitenova/diagram-core';
import { baseKeymap, selectAll } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Schema, Slice, Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Command } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { autoCorrectPlugin } from '../writer/autocorrect';
import { getAutoCorrect } from '../spell/autocorrect';
import { spellPlugin } from '../spell/pm';

/*
 * The text of a shape while it is written. In the diagram it is a plain string with the formats of its parts as ranges
 * and its bulleted paragraphs by number; here it is a document of paragraphs whose letters carry marks. A mark says the
 * value of one property where it differs from the font of the shape.
 */

type Key = (typeof SPAN_KEYS)[number];
export type TextStyle = Pick<Font, Key>;

export interface RichText {
  text: string;
  spans: TextSpan[];
  bullets: number[];
}

/** What is left of an editing: the text, and what became true of the whole of it (it goes to the font of the shape). */
export interface Written extends RichText {
  font: Partial<TextStyle>;
}

const CSS: Record<Key, (v: unknown) => string> = {
  bold: (v) => `font-weight:${v ? 700 : 400}`,
  italic: (v) => `font-style:${v ? 'italic' : 'normal'}`,
  // an underline is drawn by a decoration: a part cannot take away the one of what holds it
  underline: () => '',
  color: (v) => `color:${String(v)}`,
  size: (v) => `font-size:calc(var(--dg-k, 1) * ${Number(v)}px)`,
  family: (v) => `font-family:"${String(v).replace(/["\\;]/g, '')}", sans-serif`,
};

const read = (key: Key, raw: string): string | number | boolean | null => {
  if (key === 'bold' || key === 'italic' || key === 'underline') return raw === 'true';
  if (key === 'size') {
    const n = Number(raw);
    return n >= 4 && n <= 200 ? n : null;
  }
  if (key === 'color') return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : null;
  return raw && raw.length <= 80 ? raw : null;
};

export const textSchema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'text*',
      attrs: { bullet: { default: false } },
      toDOM: (n) => ['p', n.attrs.bullet ? { class: 'dg-bullet' } : {}, 0],
      parseDOM: [{ tag: 'p', getAttrs: (dom) => ({ bullet: (dom as HTMLElement).classList.contains('dg-bullet') }) }],
    },
    text: {},
  },
  marks: Object.fromEntries(
    SPAN_KEYS.map((key) => [
      key,
      {
        attrs: { v: {} },
        toDOM: (m: Mark) => ['span', { 'data-dg': key, 'data-v': String(m.attrs.v), style: CSS[key](m.attrs.v) }, 0] as const,
        // only what was copied here comes back; the formats of other programs are left out
        parseDOM: [{ tag: `span[data-dg="${key}"]`, getAttrs: (dom: string | HTMLElement) => {
          const v = read(key, (dom as HTMLElement).getAttribute('data-v') ?? '');
          return v === null ? false : { v };
        } }],
      },
    ]),
  ),
});

const paragraph = textSchema.nodes.paragraph!;
const markOf = (key: Key, v: unknown): Mark => textSchema.marks[key]!.create({ v });

export function docFrom(text: string, spans: readonly TextSpan[] | undefined, bullets: readonly number[] | undefined): PMNode {
  const parts = segments(text.length, spans);
  let start = 0;
  const paragraphs = text.split('\n').map((line, i) => {
    const end = start + line.length;
    const runs = parts
      .filter((p) => p.to > start && p.from < end)
      .map((p) => textSchema.text(text.slice(Math.max(p.from, start), Math.min(p.to, end)), SPAN_KEYS.filter((k) => p.style[k] !== undefined).map((k) => markOf(k, p.style[k]))));
    start = end + 1;
    return paragraph.create({ bullet: !!bullets?.includes(i) }, runs);
  });
  return textSchema.nodes.doc!.create(null, paragraphs);
}

const valueOf = (marks: readonly Mark[], key: Key, base: TextStyle): TextStyle[Key] => (marks.find((m) => m.type.name === key)?.attrs.v as TextStyle[Key] | undefined) ?? base[key];

/** The text of the document, with the formats as ranges over it. What every letter shares goes to the font. */
export function textFrom(doc: PMNode, base: TextStyle): Written {
  const lines: string[] = [];
  const bullets: number[] = [];
  const runs: { from: number; to: number; marks: readonly Mark[] }[] = [];
  let at = 0;
  doc.forEach((p, _offset, i) => {
    if (p.attrs.bullet) bullets.push(i);
    let line = '';
    p.forEach((c) => {
      const s = c.text ?? '';
      runs.push({ from: at + line.length, to: at + line.length + s.length, marks: c.marks });
      line += s;
    });
    lines.push(line);
    at += line.length + 1;
  });
  const text = lines.join('\n');
  const font: Partial<TextStyle> = {};
  const spans: TextSpan[] = [];
  for (const key of SPAN_KEYS) {
    const first = runs.length ? valueOf(runs[0]!.marks, key, base) : base[key];
    const shared = runs.every((r) => valueOf(r.marks, key, base) === first) ? first : base[key];
    if (shared !== base[key]) Object.assign(font, { [key]: shared });
    for (const r of runs) {
      const v = valueOf(r.marks, key, base);
      if (v !== shared) spans.push({ from: r.from, to: r.to, [key]: v });
    }
  }
  return { text, spans: normalizeSpans(text.length, spans), bullets, font };
}

// ------------------------------------------------------------------------------------------------ commands

/** The format where the cursor is, or that of all the selected letters (a yes or no one only when all of them have it). */
export function styleAt(state: EditorState, base: TextStyle): TextStyle {
  const { from, to, empty, $from } = state.selection;
  const found: (readonly Mark[])[] = [];
  if (!empty) state.doc.nodesBetween(from, to, (n) => void (n.isText && found.push(n.marks)));
  if (!found.length) found.push(state.storedMarks ?? $from.marks());
  const out = Object.fromEntries(SPAN_KEYS.map((k) => [k, valueOf(found[0]!, k, base)])) as unknown as TextStyle;
  for (const k of ['bold', 'italic', 'underline'] as const) out[k] = found.every((m) => !!valueOf(m, k, base));
  return out;
}

/** Gives a format to the selection (to what is typed next when nothing is selected). */
export function setStyle(patch: Partial<TextStyle>): Command {
  return (state, dispatch) => {
    if (!dispatch) return true;
    const { from, to, empty, $from } = state.selection;
    const tr = state.tr;
    if (empty) {
      let marks = state.storedMarks ?? $from.marks();
      for (const k of SPAN_KEYS) if (patch[k] !== undefined) marks = markOf(k, patch[k]).addToSet(marks);
      tr.setStoredMarks(marks);
    } else for (const k of SPAN_KEYS) if (patch[k] !== undefined) tr.addMark(from, to, markOf(k, patch[k]));
    dispatch(tr);
    return true;
  };
}

function selected(state: EditorState): { node: PMNode; pos: number }[] {
  const out: { node: PMNode; pos: number }[] = [];
  const { from, to } = state.selection;
  state.doc.forEach((node, pos) => {
    if (pos + node.nodeSize > from && pos < Math.max(to, from + 1)) out.push({ node, pos });
  });
  return out;
}

export const allBulleted = (state: EditorState): boolean => selected(state).every((p) => !!p.node.attrs.bullet);

export const toggleBullets: Command = (state, dispatch) => {
  if (dispatch) {
    const on = !allBulleted(state);
    const tr = state.tr;
    for (const { pos } of selected(state)) tr.setNodeMarkup(pos, undefined, { bullet: on });
    dispatch(tr);
  }
  return true;
};

/** Enter: another paragraph like this one; on an empty item of a list, the list ends. */
export const newParagraph: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (empty && $from.parent.attrs.bullet && !$from.parent.content.size) {
    dispatch?.(state.tr.setNodeMarkup($from.before(), undefined, { bullet: false }));
    return true;
  }
  if (dispatch) {
    const marks = state.storedMarks ?? $from.marks();
    const tr = state.tr.deleteSelection();
    const at = tr.selection.$from;
    tr.split(at.pos, 1, [{ type: paragraph, attrs: at.parent.attrs }]);
    dispatch(tr.ensureMarks(marks).scrollIntoView());
  }
  return true;
};

/** Backspace at the start of an item takes its bullet away, keeping the text. */
const dropBullet: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset || !$from.parent.attrs.bullet) return false;
  dispatch?.(state.tr.setNodeMarkup($from.before(), undefined, { bullet: false }));
  return true;
};

const insertTab: Command = (state, dispatch) => {
  dispatch?.(state.tr.insertText('\t'));
  return true;
};

// ------------------------------------------------------------------------------------------------ state

/** Underlines where the format of the letters, or that of the shape, says so. */
const underlines = (base: () => TextStyle): Plugin =>
  new Plugin({
    props: {
      decorations(state) {
        const out: Decoration[] = [];
        state.doc.descendants((n, pos) => {
          if (n.isText && valueOf(n.marks, 'underline', base())) out.push(Decoration.inline(pos, pos + n.nodeSize, { class: 'dg-underline' }));
        });
        return DecorationSet.create(state.doc, out);
      },
    },
  });

/** Plain text from another program: a paragraph for each line, empty ones too. */
export function plainSlice(text: string): Slice {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return new Slice(Fragment.from(lines.map((l) => paragraph.create(null, l ? textSchema.text(l) : undefined))), 1, 1);
}

export interface TextOptions {
  base: () => TextStyle;
  lang: () => string;
  done: (accept: boolean) => void;
}

/** Bold, italic and the other formats come from the commands of the ribbon (and their keys), not from here. */
export function textState(doc: PMNode, o: TextOptions): EditorState {
  const end = (accept: boolean): Command => (_s, dispatch) => {
    if (dispatch) o.done(accept);
    return true;
  };
  return EditorState.create({
    doc,
    plugins: [
      history(),
      underlines(o.base),
      spellPlugin(() => ({ noCheck: false, lang: null })),
      // the corrections that need links, raised letters or marks of a document stay out
      autoCorrectPlugin(() => ({ ...getAutoCorrect(), autoLinks: false, ordinals: false, markup: false }), () => o.lang()),
      keymap({
        'Mod-Enter': end(true),
        Escape: end(false),
        Tab: insertTab,
        'Shift-Tab': end(true),
        Enter: newParagraph,
        'Shift-Enter': newParagraph,
        Backspace: dropBullet,
        'Mod-z': undo,
        'Mod-y': redo,
        'Mod-Shift-z': redo,
        'Mod-a': selectAll,
      }),
      keymap(baseKeymap),
    ],
  });
}

/** The whole text selected (on opening), or the cursor at its end (after what was typed over the shape). */
export function startSelection(state: EditorState, all: boolean): EditorState {
  const to = TextSelection.atEnd(state.doc);
  const from = all ? TextSelection.atStart(state.doc) : to;
  return state.apply(state.tr.setSelection(TextSelection.between(from.$from, to.$to)));
}
