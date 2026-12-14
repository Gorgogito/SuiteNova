import { t } from '@suitenova/core-ui';
import type { Deck } from '@suitenova/slides-core';
import type { AssetUrls } from '../render/assets';
import { SlideCanvas } from '../render/SlideCanvas';

/** «See all slides» during a show: a thumbnail of each one to jump to it. */
export function SlideGrid({ deck, urls, current, onPick, onClose }: { deck: Deck; urls: AssetUrls; current: number; onPick: (index: number) => void; onClose: () => void }) {
  const k = 220 / deck.size.w;
  return (
    <div className="sl-allslides" role="dialog" aria-label={t('Todas las diapositivas')} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <div className="sl-allslides__bar">
        <span>{t('Todas las diapositivas')}</span>
        <button type="button" aria-label={t('Cerrar')} onClick={onClose}>✕</button>
      </div>
      <div className="sl-allslides__list">
        {deck.slides.map((s, i) => (
          <button key={s.id} type="button" className="sl-allslides__item" aria-current={i === current} aria-label={t('Diapositiva {n}', { n: i + 1 })} onClick={() => onPick(i)}>
            <span style={{ display: 'block', width: 220, height: deck.size.h * k, overflow: 'hidden', pointerEvents: 'none' }}>
              <span style={{ display: 'block', transform: `scale(${k})`, transformOrigin: '0 0', width: deck.size.w, height: deck.size.h, position: 'relative' }}>
                <SlideCanvas deck={deck} slide={s} urls={urls} slideNumber={i + 1} mode="thumb" prompts={false} />
              </span>
            </span>
            <span>{i + 1}{s.hidden ? ` · ${t('oculta')}` : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
