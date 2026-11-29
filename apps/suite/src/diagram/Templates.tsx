import { t } from '@suitenova/core-ui';
import { TEMPLATES, backgroundChain, fieldsOf, pageToSvg, type Template } from '@suitenova/diagram-core';
import { useMemo, useState } from 'react';
import { Modal } from '../calc/modal';
import { Button } from '@fluentui/react-components';

/** Texts of the templates, in the language of the interface. */
export const say = (text: string): string => text.split('\n').map((line) => t(line)).join('\n');

/** A small picture of the drawing a template starts with. */
function preview(tpl: Template): string {
  const d = tpl.build(say);
  const p = d.pages[0]!;
  // cut to the drawing, so that it is seen as large as the card allows
  const svg = pageToSvg(p, { area: 'content', margin: 24, backgrounds: backgroundChain(d, p), fields: fieldsOf(d, p.id) });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** The templates as cards; the first is a blank drawing. */
export function TemplateGallery({ onPick }: { onPick: (id: string) => void }) {
  // drawn once for each opening of the gallery
  const cards = useMemo(() => TEMPLATES.map((tpl) => ({ tpl, src: preview(tpl) })), []);
  return (
    <ul className="dg-templates" aria-label={t('Plantillas')}>
      {cards.map(({ tpl, src }) => (
        <li key={tpl.id}>
          <button type="button" data-template={tpl.id} onClick={() => onPick(tpl.id)}>
            <img src={src} alt="" />
            <strong>{t(tpl.name)}</strong>
            <span>{t(tpl.description)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TemplatesDialog({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Modal title={t('Nuevo desde plantilla')} width={760} onClose={onClose} actions={<Button onClick={onClose}>{t('Cancelar')}</Button>}>
      <TemplateGallery
        onPick={(id) => {
          onClose();
          onPick(id);
        }}
      />
    </Modal>
  );
}

const WELCOME = 'nova.diagram.welcome';
export const welcomeWanted = (): boolean => {
  try {
    return localStorage.getItem(WELCOME) !== 'off';
  } catch {
    return true;
  }
};

/** What a new window offers before anything is drawn: the templates over the empty page. */
export function Welcome({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [never, setNever] = useState(false);
  return (
    <section className="dg-welcome" aria-label={t('Empezar un diagrama')} data-testid="welcome">
      <header>
        <strong>{t('Empezar un diagrama')}</strong>
        <button type="button" className="dg-x" aria-label={t('Cerrar')} onClick={onClose}>
          ×
        </button>
      </header>
      <TemplateGallery onPick={onPick} />
      <label>
        <input
          type="checkbox"
          checked={never}
          onChange={(e) => {
            setNever(e.target.checked);
            try {
              if (e.target.checked) localStorage.setItem(WELCOME, 'off');
              else localStorage.removeItem(WELCOME);
            } catch {
              /* not remembered */
            }
          }}
        />{' '}
        {t('No ofrecerlas al empezar (siguen en Archivo › Nuevo desde plantilla)')}
      </label>
    </section>
  );
}
