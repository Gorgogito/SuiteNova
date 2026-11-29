import type { Font } from '@suitenova/diagram-core';
import { EditorView } from 'prosemirror-view';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { issueAt, onReviewOptions, ReviewMenu, setSpell, WordMenu, wordUnderPointer, type Issue, type ReviewHost, type WordTarget } from '../spell';
import { defaultFieldLang } from '../spell/ProofTextarea';
import { loadSpeller } from '../spell/load';
import { ThesaurusDialog, pmThesaurusHost } from '../spell/ThesaurusPane';
import type { DiagramCtl } from './ctl';
import { allBulleted, docFrom, plainSlice, setStyle, startSelection, styleAt, textFrom, textState, toggleBullets, type RichText, type Written } from './text-pm';

export interface TextEditorProps {
  ctl: DiagramCtl;
  /** The shape or connector whose text is written. */
  id: string;
  /** Parts of the text may have their own format (the label of a connector may not). */
  rich: boolean;
  initial: RichText;
  font: Font;
  style: React.CSSProperties;
  scale: number;
  /** Called when the editor closes with its focus: the canvas takes it back. */
  onLeave: () => void;
}

/** What stays open while it is used: the editor itself, what changes the format of the text, menus and dialogs. */
const KEEPS = '[data-keeps-text], [data-nv-item="group:font"], .nv-tab, .nv-sp-menu, [role="dialog"], [role="menu"]';

/**
 * Reads what was just selected before the editor is changed from outside (the dictionary arriving, a command of the
 * ribbon): the browser says it a moment later, and redrawing before that would put the old selection back.
 */
const readSelection = (v: EditorView): void => (v as unknown as { domObserver?: { flush(): void } }).domObserver?.flush();

/** The editor drawn over a shape or a label while its text is written. */
export function TextEditor({ ctl, id, rich, initial, font, style, scale, onLeave }: TextEditorProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [menu, setMenu] = useState<{ issue: Issue | null; word: WordTarget | null; x: number; y: number } | null>(null);
  const [synonyms, setSynonyms] = useState(false);
  const base = useRef(font);
  base.current = font;
  const leave = useRef(onLeave);
  leave.current = onLeave;

  useLayoutEffect(() => {
    // the text typed over a selected shape takes the place of its text
    const seed = ctl.editSeed;
    const first = docFrom(initial.text, initial.spans, initial.bullets);
    let state = startSelection(textState(first, { base: () => base.current, lang: () => defaultFieldLang(), done: (accept) => ctl.finishText(accept) }), true);
    const original = JSON.stringify(textFrom(state.doc, base.current));
    const typing = ctl.startTyping(original, (v) => ctl.setWritten(id, JSON.parse(v) as Written));
    const report = (v: EditorView) => typing.type(JSON.stringify(textFrom(v.state.doc, base.current)));
    if (seed !== null) {
      state = state.apply(state.tr.insertText(seed));
    }
    let shown = '';
    const v = new EditorView(host.current!, {
      state,
      dispatchTransaction(tr) {
        v.updateState(v.state.apply(tr));
        if (tr.docChanged) report(v);
        // the ribbon shows the format where the cursor is
        const now = JSON.stringify([styleAt(v.state, base.current), allBulleted(v.state)]);
        if (now !== shown) {
          shown = now;
          ctl.touch();
        }
      },
      attributes: { class: 'dg-pm', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Texto de la forma' },
      clipboardTextSerializer: (slice) => slice.content.textBetween(0, slice.content.size, '\n'),
      clipboardTextParser: (text) => plainSlice(text),
      handleDOMEvents: {
        contextmenu(self, event) {
          const at = self.posAtCoords({ left: event.clientX, top: event.clientY });
          const issue = at ? issueAt(self, at.pos) : null;
          const word = issue ? null : wordUnderPointer(self, event);
          if (!issue && !word) return false;
          event.preventDefault();
          setMenu({ issue, word, x: event.clientX, y: event.clientY });
          return true;
        },
      },
    });
    view.current = v;
    if (seed !== null) report(v);
    ctl.editorInsert = (text) => {
      readSelection(v);
      v.dispatch(v.state.tr.insertText(text));
      v.focus();
    };
    if (rich) {
      ctl.textEditor = {
        format: (patch) => {
          readSelection(v);
          setStyle(patch)(v.state, v.dispatch.bind(v));
          v.focus();
        },
        style: () => styleAt(v.state, base.current),
        bulleted: () => allBulleted(v.state),
        toggleBullets: () => {
          readSelection(v);
          toggleBullets(v.state, v.dispatch.bind(v));
          v.focus();
        },
      };
    }
    const lang = defaultFieldLang();
    const check = (patch: Parameters<typeof setSpell>[1]) => {
      if (v.isDestroyed) return;
      readSelection(v);
      setSpell(v, patch);
    };
    void loadSpeller(lang).then(
      (engine) => check({ engine, on: true, lang }),
      () => undefined,
    );
    const off = onReviewOptions(() => check({}));
    // pressing anywhere else closes the editor and keeps what was written
    const outside = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || wrap.current?.contains(t) || t.closest(KEEPS)) return;
      ctl.finishText(true);
    };
    document.addEventListener('pointerdown', outside, true);
    v.focus();
    ctl.touch();
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      off();
      const had = v.hasFocus();
      typing.done();
      ctl.textEditor = null;
      ctl.editorInsert = null;
      view.current = null;
      v.destroy();
      if (had) leave.current();
    };
    // the editor lives as long as the same text is being written
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // the font of the shape may change while writing (alignment, or all of the text given one format)
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    readSelection(v);
    v.updateState(v.state);
  }, [font]);

  // with a menu open, Esc closes the menu only: it does not also leave the text as it was before
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
      view.current?.focus();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [menu]);

  const reviewHost = (v: EditorView): ReviewHost => ({ lang: defaultFieldLang(), views: () => [{ id: 'edit', view: v }], focus: () => v.focus() });
  const v = view.current;
  // in the application (its fonts), outside the editor
  const menus = wrap.current?.closest('.dg-app') ?? document.body;
  const css = {
    ...style,
    '--dg-k': scale,
    fontFamily: `"${font.family}", sans-serif`,
    fontSize: font.size * scale,
    fontWeight: font.bold ? 700 : 400,
    fontStyle: font.italic ? 'italic' : 'normal',
    color: font.color,
    textAlign: font.align,
    justifyContent: font.valign === 'top' ? 'flex-start' : font.valign === 'bottom' ? 'flex-end' : 'center',
  } as React.CSSProperties;

  return (
    <div
      ref={wrap}
      className="dg-editor"
      style={css}
      // the keys of writing belong to the text
      onKeyDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        // pressing the room around the lines puts the cursor in the text
        if (e.target === wrap.current) {
          e.preventDefault();
          view.current?.focus();
        }
      }}
    >
      <div ref={host} />
      {/* the menus go outside the editor: a turned shape would turn them and move them */}
      {menu?.issue && v && createPortal(<ReviewMenu host={reviewHost(v)} viewId="edit" issue={menu.issue} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />, menus)}
      {menu && !menu.issue && menu.word && v && createPortal(<WordMenu host={reviewHost(v)} view={v} target={menu.word} x={menu.x} y={menu.y} onClose={() => setMenu(null)} onThesaurus={() => setSynonyms(true)} />, menus)}
      {synonyms && v && (
        <ThesaurusDialog
          host={pmThesaurusHost(reviewHost(v))}
          onClose={() => {
            setSynonyms(false);
            v.focus();
          }}
        />
      )}
    </div>
  );
}
