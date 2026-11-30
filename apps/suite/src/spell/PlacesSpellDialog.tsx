import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { SPELL_LANGS, type SpellLang } from '@suitenova/spell-core';
import { useEffect, useMemo, useState } from 'react';
import { Modal, field } from '../calc/modal';
import { addToUserDictionary, ignoreWord, loadSpeller, loadedEngine } from './load';
import { getReviewOptions, onReviewOptions } from './options';
import { defaultFieldLang } from './ProofTextarea';
import type { Issue, ReviewCtx } from './review';

/** A word not found in the dictionary, somewhere in a product that is not a flowing document. */
export interface SpellPlace {
  /** The same for a word while its place and position do not change. */
  key: string;
  issue: Issue;
  /** Where it is, to say it («Page 2», «Row 4 · Notes»). */
  where: string;
  /** The text it is in. */
  context: string;
  changeable: boolean;
}

export interface PlacesSpellDialogProps<T extends SpellPlace> {
  /** The words that are wrong in the product as it is now. */
  find(ctx: ReviewCtx): T[];
  /** Whatever the product keeps its text in: when it changes, it is looked at again. */
  version: unknown;
  /** Take the person to the place. */
  show(place: T): void;
  /** Write `text` instead of each of these words, as one step. */
  change(places: T[], text: string): void;
  /** Prefix of the ids of the controls. */
  id: string;
  onClose: () => void;
}

/** Spelling (F7) over many separate texts: goes through them and offers to change, skip or add to the dictionary. */
export function PlacesSpellDialog<T extends SpellPlace>({ find, version, show, change, id, onClose }: PlacesSpellDialogProps<T>) {
  const [lang, setLang] = useState<SpellLang>(defaultFieldLang);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [choice, setChoice] = useState('');
  useEffect(() => {
    let alive = true;
    setReady(false);
    setFailed(false);
    loadSpeller(lang).then(
      () => alive && setReady(true),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [lang]);
  useEffect(() => onReviewOptions(() => setTick((n) => n + 1)), []);
  const found: T[] = useMemo(
    () => (ready ? find({ lang, options: getReviewOptions(), engineFor: loadedEngine, onMissing: (l) => void loadSpeller(l).then(() => setTick((n) => n + 1), () => {}) }).filter((f) => !skipped.has(f.key)) : []),
    [ready, version, lang, skipped, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const cur = found[0];
  const suggestions = useMemo(() => (cur ? (loadedEngine(cur.issue.lang)?.suggest(cur.issue.text) ?? []) : []), [cur?.issue.text, cur?.issue.lang, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setChoice(suggestions[0] ?? '');
    if (cur) show(cur);
  }, [cur?.key, suggestions]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (all: boolean) => {
    if (!cur || !choice) return;
    change(all ? found.filter((f) => f.issue.text === cur.issue.text && f.changeable) : [cur], choice);
    setTick((n) => n + 1);
  };
  const engine = cur ? loadedEngine(cur.issue.lang) : null;
  return (
    <Modal title={t('Ortografía')} onClose={onClose} actions={<Button appearance="primary" onClick={onClose}>{t('Cerrar')}</Button>}>
      <div style={field}>
        <label htmlFor={`${id}-lang`}>{t('Idioma')}</label>
        <select
          id={`${id}-lang`}
          className="nv-select"
          value={lang}
          onChange={(e) => {
            const l = e.target.value as SpellLang;
            try {
              localStorage.setItem('nova.spell.lang', l);
            } catch {
              /* not remembered */
            }
            setLang(l);
          }}
        >
          {SPELL_LANGS.map((l) => (
            <option key={l.id} value={l.id}>
              {t(l.label)}
            </option>
          ))}
        </select>
      </div>
      {failed && <p role="alert">{t('No se pudo cargar el diccionario.')}</p>}
      {!ready && !failed && <p>{t('Cargando el diccionario…')}</p>}
      {ready && !cur && (
        <p role="status" data-testid="spell-done" style={{ fontWeight: 600 }}>
          {t('La revisión ortográfica ha terminado.')}
        </p>
      )}
      {ready && cur && (
        <>
          <p style={{ margin: '0 0 6px', fontSize: 12, opacity: 0.8 }}>
            {cur.where} · {t('quedan {n}', { n: found.length })}
            {!cur.changeable && ` · ${t('bloqueada')}`}
          </p>
          <div style={field}>
            <label>{t('No está en el diccionario')}</label>
            <div style={{ fontWeight: 600, padding: '4px 8px', border: '1px solid var(--colorNeutralStroke2)', borderRadius: 4 }} data-testid="spell-word">
              {cur.issue.text}
            </div>
            <div style={{ fontStyle: 'italic', fontSize: 12, opacity: 0.8, maxHeight: 50, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{cur.context}</div>
          </div>
          <div style={field}>
            <label htmlFor={`${id}-sug`}>{t('Sugerencias')}</label>
            <select id={`${id}-sug`} size={5} value={choice} onChange={(e) => setChoice(e.target.value)} style={{ width: '100%' }}>
              {suggestions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {suggestions.length === 0 && <span style={{ opacity: 0.7 }}>{t('(sin sugerencias)')}</span>}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button disabled={!choice || !cur.changeable} onClick={() => apply(false)}>
              {t('Cambiar')}
            </Button>
            <Button disabled={!choice || !cur.changeable} onClick={() => apply(true)}>
              {t('Cambiar todas')}
            </Button>
            <Button onClick={() => setSkipped((s) => new Set(s).add(cur.key))}>{t('Omitir una vez')}</Button>
            <Button disabled={!engine} onClick={() => (ignoreWord(engine!, cur.issue.text), setTick((n) => n + 1))}>{t('Omitir todo')}</Button>
            <Button onClick={() => (addToUserDictionary(null, cur.issue.text), setTick((n) => n + 1))}>{t('Agregar al diccionario')}</Button>
          </div>
        </>
      )}
    </Modal>
  );
}
