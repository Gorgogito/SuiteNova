import { Selection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

/** Lo que tiene su propio comportamiento al hacer clic: no se le quita. */
const OWN_CLICK = '.ProseMirror, button, input, select, textarea, .nw-hf-tag, .nw-fn-area';

/** La posición del documento más cercana a un punto de la pantalla, aunque el punto esté en un margen o bajo el texto. */
function nearestPos(view: EditorView, x: number, y: number): number {
  const sections = view.dom.querySelectorAll<HTMLElement>(':scope > section');
  const first = sections[0];
  const last = sections[sections.length - 1];
  if (!first || !last) return Selection.atEnd(view.state.doc).from;
  if (y < first.getBoundingClientRect().top) return Selection.atStart(view.state.doc).from;
  if (y >= last.getBoundingClientRect().bottom) return Selection.atEnd(view.state.doc).from;
  const section = [...sections].find((s) => y < s.getBoundingClientRect().bottom) ?? last;
  const r = section.getBoundingClientRect();
  const at = view.posAtCoords({ left: Math.min(Math.max(x, r.left + 1), r.right - 1), top: Math.max(y, r.top + 1) });
  return at?.pos ?? Selection.atEnd(view.state.doc).from;
}

/**
 * Como en Word: toda la hoja sirve para escribir. Un clic fuera del texto (márgenes, el espacio en blanco que queda debajo) lleva el
 * cursor al punto más cercano; con Mayús o arrastrando se extiende la selección. Devuelve si se hizo cargo del clic.
 */
export function placeCursorFromPage(view: EditorView, e: MouseEvent): boolean {
  if (e.button !== 0) return false;
  const target = e.target as HTMLElement | null;
  if (!target || target.closest(OWN_CLICK)) return false;
  e.preventDefault();
  const select = (head: number, anchor: number | null) => {
    const { doc } = view.state;
    const $head = doc.resolve(head);
    const sel = anchor === null ? Selection.near($head) : TextSelection.between(doc.resolve(anchor), $head);
    view.dispatch(view.state.tr.setSelection(sel));
  };
  select(nearestPos(view, e.clientX, e.clientY), e.shiftKey ? view.state.selection.anchor : null);
  view.focus();
  const anchor = view.state.selection.anchor;
  const move = (ev: MouseEvent) => select(nearestPos(view, ev.clientX, ev.clientY), anchor);
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
  return true;
}
