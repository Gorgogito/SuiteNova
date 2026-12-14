// Vistas de la pestaña Vista: «Modo de lectura», «Varias páginas» y «Ver en paralelo».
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

/** One page of the grid: a window onto a copy of the sheet, made when it comes into view. */
function GridPage({ sheet, rect, scale, number, onPick }: { sheet: HTMLElement; rect: { top: number; left: number; width: number; height: number }; scale: number; number: number; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || !inner.current || inner.current.firstChild) return;
        const clone = sheet.cloneNode(true) as HTMLElement;
        clone.style.transform = 'none';
        clone.style.position = 'absolute';
        clone.style.margin = '0';
        clone.style.top = `${-rect.top}px`;
        clone.style.left = `${-rect.left}px`;
        clone.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
        inner.current.appendChild(clone);
      },
      { rootMargin: '400px' },
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, [sheet, rect.top, rect.left]);
  return (
    <button type="button" ref={ref} className="nw-grid-page" style={{ width: rect.width * scale, height: rect.height * scale }} onClick={onPick} aria-label={t('Ir a la página {n}', { n: number })}>
      <div ref={inner} inert style={{ position: 'relative', width: rect.width, height: rect.height, overflow: 'hidden', transform: `scale(${scale})`, transformOrigin: 'top left' }} />
    </button>
  );
}

export function PageGrid({ ctl, sheet, columns, onPick, onClose }: { ctl: WriterCtl; sheet: HTMLElement; columns: number; onPick: (top: number) => void; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const rects = ctl.pageRects();
  useLayoutEffect(() => {
    setWidth(root.current?.clientWidth ?? 0);
    root.current?.focus();
  }, []);
  const page = Math.max(...rects.map((r) => r.width), 1);
  const tall = Math.max(...rects.map((r) => r.height), 1);
  // one page is shown whole; several share the width
  const scale = !width ? 0 : columns === 1 ? Math.min(1, (width - 48) / page, ((root.current?.clientHeight ?? tall) - 80) / tall) : Math.min(1, (width - 24 * (columns + 1)) / columns / page);
  return (
    <div ref={root} className="nw-grid" role="dialog" aria-label={t('Varias páginas')} tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), onClose())}>
      <header>
        <span>{t('Vista de las páginas: pulse una para seguir editando en ella.')}</span>
        <button type="button" className="nv-btn nv-btn--small" onClick={onClose}>
          {t('Cerrar')}
        </button>
      </header>
      <div className="nw-grid-pages">
        {scale > 0 && rects.map((r, i) => <GridPage key={i} sheet={sheet} rect={r} scale={scale} number={i + 1} onPick={() => onPick(r.top)} />)}
      </div>
    </div>
  );
}

/** The other document of «View side by side», as running text with its own styles, and the scrolling of both tied. */
export function SidePane({ name, html, other, sync, onSync, onClose }: { name: string; html: string; other: HTMLElement | null; sync: boolean; onSync: (v: boolean) => void; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(0);
  useEffect(() => {
    const win = frame.current?.contentWindow;
    const el = win?.document.scrollingElement;
    if (!sync || !win || !el || !other) return;
    // the two move by the same fraction of their length; the one that is being followed does not answer back
    let busy = false;
    const follow = (from: Element, to: Element) => () => {
      if (busy) return;
      busy = true;
      const room = from.scrollHeight - from.clientHeight;
      to.scrollTop = room > 0 ? (from.scrollTop / room) * (to.scrollHeight - to.clientHeight) : 0;
      requestAnimationFrame(() => (busy = false));
    };
    const a = follow(other, el);
    const b = follow(el, other);
    other.addEventListener('scroll', a);
    win.addEventListener('scroll', b);
    return () => {
      other.removeEventListener('scroll', a);
      win.removeEventListener('scroll', b);
    };
  }, [sync, other, ready]);
  return (
    <aside className="nw-side" aria-label={t('Documento en paralelo')}>
      <header>
        <strong>{name}</strong>
        <label>
          <input type="checkbox" checked={sync} onChange={(e) => onSync(e.target.checked)} /> {t('Desplazamiento sincrónico')}
        </label>
        <button type="button" className="nv-btn nv-btn--small" onClick={onClose}>
          {t('Cerrar')}
        </button>
      </header>
      <iframe ref={frame} title={name} srcDoc={html} sandbox="allow-same-origin" onLoad={() => setReady((n) => n + 1)} />
    </aside>
  );
}
