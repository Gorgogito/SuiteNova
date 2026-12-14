import { t, useCore } from '@suitenova/core-ui';
import { BG_STYLES, chainFor, clrCss, colorContext, resolveClr, styleFill } from '@suitenova/slides-core';
import type { SlidesUI } from './commands';
import { Gallery, useUi } from './ribbonParts';
import { ArtisticItems } from '../images/galleries';
import { slidesPictureHost } from './pichost';

export function BgStylesGallery({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const exec = useCore().registry.run.bind(useCore().registry);
  const slide = c.deck.slides[0];
  const cc = slide ? colorContext(chainFor(c.deck, slide)) : null;
  // each swatch is drawn with the theme's own background fill, the style's colour and its light or dark map
  const css = (s: (typeof BG_STYLES)[number]): string => {
    if (!cc) return '#888';
    const theme = chainFor(c.deck, slide!).theme;
    const fill = styleFill(theme, { idx: s.idx })?.fill;
    const slot = s.scheme === 'bg1' ? (s.dark ? 'dk1' : 'lt1') : s.dark ? 'dk2' : 'lt2';
    const ph = { ...cc, phClr: resolveClr({ scheme: slot }, cc) };
    if (fill?.t === 'solid') return clrCss(fill.c, ph);
    if (fill?.t === 'grad') return `linear-gradient(180deg, ${fill.stops.map((st) => `${clrCss(st.c, ph)} ${st.pos / 1000}%`).join(', ')})`;
    return clrCss({ scheme: slot }, cc);
  };
  return (
    <Gallery label={t('Estilos de fondo')} icon="paintbucket" size="small">
      {(close) => (
        <div className="sl-bggrid" role="menu" aria-label={t('Estilos de fondo')}>
          {BG_STYLES.map((s) => (
            <button key={s.id} type="button" role="menuitem" aria-label={`${t('Estilo')} ${s.id}`} title={`${t('Estilo')} ${s.id}`} style={{ background: css(s) }} onClick={() => (exec(`slides.design.bgstyle.${s.id}`), close())} />
          ))}
        </div>
      )}
    </Gallery>
  );
}

/** Artistic effects of the selected pictures (the shared list: it applies the effect on the original, with the usual intensity). */
export function ArtisticMenu({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  return (
    <Gallery label={t('Efectos artísticos')} icon="sparkles" size="small" iconOnly>
      {(close) => <ArtisticItems host={slidesPictureHost(c)} close={close} onOptions={() => ui.openDialog('pictureArtistic')} />}
    </Gallery>
  );
}
