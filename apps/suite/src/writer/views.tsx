// Vistas de la pestaña Vista: «Modo de lectura», «Varias páginas» y «Ver en paralelo».
import { TextSelection } from 'prosemirror-state';
import { t } from '@suitenova/core-ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WriterCtl } from './doc';
import './messages-views';

/** The text as the reader sees it: no page gaps, nothing editable and no marks of the editor. */
export function readingCopy(editor: HTMLElement): HTMLElement {
  const clone = editor.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.nw-gap, .nw-gap-row, .ProseMirror-separator, .ProseMirror-trailingBreak, .ProseMirror-widget, .nw-handle').forEach((n) => n.remove());
  clone.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
  clone.removeAttribute('contenteditable');
  clone.querySelectorAll('.nw-paged').forEach((n) => n.classList.remove('nw-paged'));
  clone.querySelectorAll('[data-cols]').forEach((n) => n.removeAttribute('data-cols'));
  clone.querySelectorAll('.nw-misspelled, .nw-grammar').forEach((n) => n.removeAttribute('class'));
  clone.classList.remove('ProseMirror-focused');
  return clone;
}

export function ReadingView({ ctl, onClose }: { ctl: WriterCtl; onClose: () => void }) {
  const flow = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState(0);
  const [screens, setScreens] = useState(1);
  const [size, setSize] = useState(100);

  useLayoutEffect(() => {
    const box = flow.current;
    const editor = ctl.mainView?.dom as HTMLElement | undefined;
    if (!box || !editor) return;
    (box.firstElementChild as HTMLElement).replaceChildren(readingCopy(editor));
    root.current?.focus();
  }, [ctl]);

  useLayoutEffect(() => {
    const columns = flow.current?.firstElementChild as HTMLElement | null | undefined;
    if (!columns) return;
    const step = columns.clientWidth + 48;
    const n = Math.max(1, Math.ceil((columns.scrollWidth + 48) / step - 0.01));
    setScreens(n);
    const at = Math.min(screen, n - 1);
    if (at !== screen) setScreen(at);
    columns.style.transform = `translateX(${-at * step}px)`;
  }, [screen, size]);

  const turn = (d: number) => setScreen((s) => Math.max(0, Math.min(screens - 1, s + d)));
  return (
    <div
      ref={root}
      className="nw-reading"
      role="dialog"
      aria-label={t('Modo de lectura')}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') turn(1);
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
        else return;
        e.preventDefault();
      }}
    >
      <header>
        <strong>{ctl.docTitle}</strong>
        <span>
          <button type="button" className="nv-btn nv-btn--small" onClick={() => setSize((s) => Math.max(70, s - 10))} aria-label={t('Texto más pequeño')}>
            A−
          </button>
          <button type="button" className="nv-btn nv-btn--small" onClick={() => setSize((s) => Math.min(200, s + 10))} aria-label={t('Texto más grande')}>
            A+
          </button>
          <button type="button" className="nv-btn nv-btn--small" onClick={onClose}>
            {t('Salir del modo de lectura')}
          </button>
        </span>
      </header>
      <div className="nw-reading-body">
        <button type="button" className="nw-reading-turn" onClick={() => turn(-1)} disabled={screen === 0} aria-label={t('Pantalla anterior')}>
          ‹
        </button>
        <div ref={flow} className="nw-reading-flow" style={{ zoom: size / 100 }}>
          <div className="nw-reading-columns" />
        </div>
        <button type="button" className="nw-reading-turn" onClick={() => turn(1)} disabled={screen >= screens - 1} aria-label={t('Pantalla siguiente')}>
          ›
        </button>
      </div>
      <footer role="status">{t('Pantalla {n} de {total}', { n: screen + 1, total: screens })}</footer>
    </div>
  );
}

/** One page of the grid: a copy of that slice of the sheet, or the sheet itself in the page being written in. */
function GridPage({ sheet, rect, scale, number, live, version, onPick }: { sheet: HTMLElement; rect: PageRect; scale: number; number: number; live: boolean; version: number; onPick: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '400px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // the copy, made again when the document changes
  useLayoutEffect(() => {
    const box = inner.current;
    if (!box || live || !seen) return;
    const clone = sheet.cloneNode(true) as HTMLElement;
    place(clone, rect);
    clone.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
    clone.setAttribute('inert', '');
    box.replaceChildren(clone);
  }, [sheet, rect.top, rect.left, live, seen, version]);
  // the real sheet, lent to this page and given back to its place
  useLayoutEffect(() => {
    const box = inner.current;
    const home = sheet.parentElement;
    if (!box || !live || !home) return;
    const before = sheet.getAttribute('style') ?? '';
    box.replaceChildren(sheet);
    place(sheet, rect);
    return () => {
      sheet.setAttribute('style', before);
      home.appendChild(sheet);
    };
  }, [sheet, live]);
  // React writes the style of the sheet again on each change: the place inside this page is put back
  useLayoutEffect(() => {
    if (live && inner.current?.firstChild === sheet) place(sheet, rect);
  });
  return (
    <div
      ref={ref}
      className={`nw-grid-page${live ? ' nw-grid-live' : ''}`}
      style={{ width: rect.width * scale, height: rect.height * scale }}
      data-page={number}
      {...(live
        ? {}
        : {
            role: 'button',
            tabIndex: 0,
            'aria-label': t('Escribir en la página {n}', { n: number }),
            onClick: (e: React.MouseEvent) => onPick(e.clientX, e.clientY),
            onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(0, 0)),
          })}
    >
      <div ref={inner} style={{ position: 'relative', width: rect.width, height: rect.height, overflow: 'hidden', transform: `scale(${scale})`, transformOrigin: 'top left' }} />
    </div>
  );
}

function place(el: HTMLElement, rect: PageRect): void {
  el.style.transform = 'none';
  el.style.position = 'absolute';
  el.style.margin = '0';
  el.style.top = `${-rect.top}px`;
  el.style.left = `${-rect.left}px`;
}

/** Several pages side by side. Pressing one writes in it: the sheet moves there, and follows the cursor from page to page. */
export function PageGrid({ ctl, sheet, columns, onPick, onClose }: { ctl: WriterCtl; sheet: HTMLElement; columns: number; onPick: (top: number) => void; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [live, setLive] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const point = useRef<{ x: number; y: number } | null>(null);
  const rects = ctl.pageRects();
  const state = useRef({ rects, live, onClose });
  state.current = { rects, live, onClose };
  useLayoutEffect(() => {
    setWidth(root.current?.clientWidth ?? 0);
    root.current?.focus();
  }, []);
  // the keys come from the editor too, which is not a child of this component for React
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const key = (e: KeyboardEvent) => {
      // before the editor, which uses Esc to select the block
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (state.current.live === null) return state.current.onClose();
      setLive(null);
      el.focus();
    };
    el.addEventListener('keydown', key, true);
    return () => el.removeEventListener('keydown', key, true);
  }, []);
  // after a change: the copies are made again, and the page being written in is the one with the cursor
  useEffect(() => {
    let copies = 0;
    let follow = 0;
    const off = ctl.subscribe(() => {
      window.clearTimeout(copies);
      copies = window.setTimeout(() => setVersion((n) => n + 1), 400);
      window.clearTimeout(follow);
      follow = window.setTimeout(() => {
        const view = ctl.mainView;
        const { rects: pages, live: at } = state.current;
        if (!view || at === null || !view.hasFocus()) return;
        const box = sheet.getBoundingClientRect();
        const scaleNow = box.width / sheet.offsetWidth || 1;
        const y = (view.coordsAtPos(view.state.selection.head).top - box.top) / scaleNow;
        const found = pages.findIndex((r) => y >= r.top - 2 && y < r.top + r.height);
        if (found >= 0 && found !== at) setLive(found);
      }, 120);
    });
    return () => {
      off();
      window.clearTimeout(copies);
      window.clearTimeout(follow);
    };
  }, [ctl, sheet]);
  // once the sheet is in its page, the cursor goes where the click was
  useEffect(() => {
    const view = ctl.mainView;
    if (live === null || !view) return;
    const at = point.current && (point.current.x || point.current.y) ? view.posAtCoords({ left: point.current.x, top: point.current.y }) : null;
    point.current = null;
    if (at) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
    view.focus();
    root.current?.querySelector('.nw-grid-live')?.scrollIntoView({ block: 'nearest' });
  }, [ctl, live]);
  const page = Math.max(...rects.map((r) => r.width), 1);
  const tall = Math.max(...rects.map((r) => r.height), 1);
  // one page is shown whole; several share the width
  const scale = !width ? 0 : columns === 1 ? Math.min(1, (width - 48) / page, ((root.current?.clientHeight ?? tall) - 80) / tall) : Math.min(1, (width - 24 * (columns + 1)) / columns / page);
  return (
    <div ref={root} className="nw-grid" role="region" aria-label={t('Varias páginas')} tabIndex={-1}>
      <header>
        <span>{live === null ? t('Pulse una página para escribir en ella. Esc cierra la vista.') : t('Escribiendo en la página {n}. Esc deja de escribir.', { n: live + 1 })}</span>
        <span>
          {live !== null && (
            <button type="button" className="nv-btn nv-btn--small" onClick={() => onPick(rects[live]?.top ?? 0)}>
              {t('Abrir en la vista normal')}
            </button>
          )}
          <button type="button" className="nv-btn nv-btn--small" onClick={onClose}>
            {t('Cerrar')}
          </button>
        </span>
      </header>
      <div className="nw-grid-pages">
        {scale > 0 &&
          rects.map((r, i) => (
            <GridPage
              key={i}
              sheet={sheet}
              rect={r}
              scale={scale}
              number={i + 1}
              live={live === i}
              version={version}
              onPick={(x, y) => {
                point.current = { x, y };
                setLive(i);
              }}
            />
          ))}
      </div>
    </div>
  );
}

type PageRect = { top: number; left: number; width: number; height: number };
