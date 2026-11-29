import { t } from '@suitenova/core-ui';
import { CATEGORIES, STENCILS, createShape, insertMaster, newPage, pageToSvg, shapeRender, type Stencil, type StencilMaster } from '@suitenova/diagram-core';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { galleries, removeGallery, watchGalleries } from './galleries';
import type { DiagramCtl } from './ctl';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A small drawing of the stencil, using the same renderer as the canvas. */
export function StencilThumb({ st }: { st: Stencil }) {
  const k = Math.min(52 / st.w, 34 / st.h);
  const w = st.w * k;
  const h = st.h * k;
  const shape = { ...createShape(st.id, 0, 0), w, h, text: '' };
  const r = shapeRender({ ...shape, style: { ...shape.style, strokeWidth: 1.2, fill: shape.style.fill === 'none' ? 'none' : '#e8f0fa' } });
  return (
    <svg width={56} height={38} viewBox={`${-(56 - w) / 2} ${-(38 - h) / 2} 56 38`} aria-hidden="true">
      <g>
        {r.paths.map((p, i) => (
          <path key={i} d={p.d} fill={p.fill} stroke={p.stroke === 'none' ? (st.id === 'text' ? 'currentColor' : 'none') : p.stroke} strokeWidth={p.strokeWidth} strokeDasharray={st.id === 'text' ? '2 2' : p.dasharray} />
        ))}
        {st.id === 'text' && <text x={w / 2} y={h / 2 + 4} textAnchor="middle" fontSize="12" fill="currentColor">Aa</text>}
      </g>
    </svg>
  );
}

const drawn = new WeakMap<StencilMaster, string>();
/** A small picture of a shape of a gallery, made once. */
function thumbOf(m: StencilMaster): string {
  let src = drawn.get(m);
  if (!src) {
    // as it is on its own paper, whatever scale it was drawn to
    const page = insertMaster({ ...newPage(), grid: 0 }, { ...m, scale: undefined }, m.width / 2, m.height / 2).page;
    src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pageToSvg(page, { area: 'content', margin: 2, transparent: true }))}`;
    drawn.set(m, src);
  }
  return src;
}

/** The shapes shown of one gallery at most (a search reaches the others). */
const SHOWN = 150;

export function StencilPanel({ ctl, onImage, onOpenGallery }: { ctl: DiagramCtl; onImage?: () => void; onOpenGallery?: () => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ basic: true, flow: true });
  const needle = norm(q.trim());
  const mine = useSyncExternalStore(watchGalleries, galleries);
  // a template shows the shapes it is made of
  const asked = ctl.stencilsAsked;
  useEffect(() => {
    if (asked.n) setOpen(Object.fromEntries(asked.open.map((c) => [c, true])));
  }, [asked.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const found = mine.map((g) => ({ ...g, items: g.masters.filter((m) => !needle || norm(m.name).includes(needle)) })).filter((g) => !needle || g.items.length);
  const groups = useMemo(
    () =>
      CATEGORIES.map((c) => ({ ...c, items: STENCILS.filter((s) => s.category === c.id && (!needle || norm(t(s.name)).includes(needle) || norm(s.name).includes(needle))) })).filter((c) => c.items.length),
    [needle],
  );
  return (
    <aside className="dg-panel nv-panel" aria-label={t('Formas')}>
      <input type="search" className="dg-search" aria-label={t('Buscar formas')} placeholder={t('Buscar formas')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="dg-groups">
        {groups.length === 0 && found.length === 0 && <p className="dg-none">{t('Ninguna forma coincide.')}</p>}
        {groups.map((c) => {
          const isOpen = needle ? true : !!open[c.id];
          return (
            <section key={c.id} className="dg-group">
              <button type="button" className="dg-grouphead" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [c.id]: !isOpen })}>
                <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {t(c.name)}
              </button>
              {isOpen && (
                <ul className="dg-items">
                  {c.items.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="dg-item"
                        title={t(s.name)}
                        aria-label={t(s.name)}
                        data-stencil={s.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-nova-stencil', s.id);
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        onClick={() => (s.id === 'image' && onImage ? onImage() : ctl.addStencil(s.id))}
                      >
                        <StencilThumb st={s} />
                        <span>{t(s.name)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {found.map((g) => {
          const isOpen = needle ? true : !!open[g.id];
          return (
            <section key={g.id} className="dg-group" data-gallery={g.name}>
              <div className="dg-galleryhead">
                <button type="button" className="dg-grouphead" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [g.id]: !isOpen })}>
                  <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {g.name}
                </button>
                <button type="button" className="dg-x" aria-label={t('Quitar la galería {name}', { name: g.name })} title={t('Quitar la galería {name}', { name: g.name })} onClick={() => void removeGallery(g.id)}>
                  ×
                </button>
              </div>
              {isOpen && (
                <ul className="dg-items">
                  {g.items.slice(0, SHOWN).map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="dg-item"
                        title={m.prompt ? `${m.name}\n${m.prompt}` : m.name}
                        aria-label={m.name}
                        data-master={m.name}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-nova-master', `${g.id}|${m.id}`);
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        onClick={() => ctl.addMaster(m)}
                      >
                        <img src={thumbOf(m)} alt="" width={56} height={38} draggable={false} />
                        <span>{m.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {isOpen && g.items.length > SHOWN && <p className="dg-none">{t('Hay {n} formas más: búscalas por su nombre.', { n: g.items.length - SHOWN })}</p>}
            </section>
          );
        })}
      </div>
      {onOpenGallery && (
        <button type="button" className="dg-opengallery" onClick={onOpenGallery}>
          {t('Abrir galería (.vssx)…')}
        </button>
      )}
    </aside>
  );
}
