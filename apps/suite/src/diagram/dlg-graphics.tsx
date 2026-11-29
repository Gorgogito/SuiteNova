import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { bandsOf, canArrange, dataFieldNames, newId, rangeOf, type DataGraphic } from '@suitenova/diagram-core';
import { useState } from 'react';
import { Modal } from '../calc/modal';
import type { DiagramCtl } from './ctl';

const KINDS: [DataGraphic['kind'], string][] = [['text', 'Texto'], ['bar', 'Barra'], ['icons', 'Iconos'], ['color', 'Color por valor']];
const ICONS: [NonNullable<DataGraphic['icons']>, string][] = [['lights', 'Círculos de semáforo'], ['arrows', 'Flechas'], ['checks', 'Marcas de verificación']];

const read = (v: string): number | undefined => {
  const n = Number(v.trim().replace(',', '.'));
  return v.trim() && Number.isFinite(n) ? n : undefined;
};

/** A box for a number that may be left to be worked out from the data. */
function Bound({ label, value, auto, onChange }: { label: string; value: number | undefined; auto: number; onChange: (n: number | undefined) => void }) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  return (
    <label className="dg-bound">
      {label}
      <input
        inputMode="decimal"
        value={draft}
        placeholder={String(Math.round(auto * 100) / 100)}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(read(e.target.value));
        }}
      />
    </label>
  );
}

/** The data graphics of the page on screen. */
export function GraphicsDialog({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  const page = ctl.basePage;
  const fields = dataFieldNames(ctl.diagram, page.id);
  const [list, setList] = useState<DataGraphic[]>(() => page.graphics ?? (fields.length ? [{ id: newId('dg'), field: fields[0]!, kind: 'text' }] : []));
  const [arrange, setArrange] = useState(false);
  const change = (id: string, patch: Partial<DataGraphic>) => setList((l) => l.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const isNumber = (field: string) => !!rangeOf(page, field);
  const apply = (legend?: string) => {
    ctl.setGraphics(list, arrange);
    if (legend) ctl.insertLegend(legend);
    onClose();
  };
  const actions = (
    <>
      <Button appearance="primary" onClick={() => apply()} disabled={!fields.length && !page.graphics?.length}>{t('Aceptar')}</Button>
      <Button onClick={onClose}>{t('Cancelar')}</Button>
    </>
  );
  return (
    <Modal title={t('Gráficos de datos')} width={720} onClose={onClose} actions={actions}>
      <div data-testid="graphics-dialog">
        {!fields.length && <p className="dg-side__hint">{t('Las formas de esta página no tienen datos. Añádelos en «Datos de forma» o tráelos de un archivo.')}</p>}
        {list.map((g, i) => {
          const range = rangeOf(page, g.field);
          const bands = bandsOf(page, g);
          const n = i + 1;
          return (
            <fieldset key={g.id} className="dg-graphic">
              <legend>{t('Gráfico {n}', { n })}</legend>
              <select aria-label={t('Dato del gráfico {n}', { n })} className="nv-select" value={g.field} onChange={(e) => change(g.id, { field: e.target.value, min: undefined, max: undefined, low: undefined, high: undefined })}>
                {[...new Set([...fields, g.field])].map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <select aria-label={t('Clase del gráfico {n}', { n })} className="nv-select" value={g.kind} onChange={(e) => change(g.id, { kind: e.target.value as DataGraphic['kind'] })}>
                {KINDS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
              </select>
              {g.kind === 'icons' && (
                <select aria-label={t('Iconos del gráfico {n}', { n })} className="nv-select" value={g.icons ?? 'lights'} onChange={(e) => change(g.id, { icons: e.target.value as DataGraphic['icons'] })}>
                  {ICONS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
                </select>
              )}
              {g.kind === 'bar' && range && (
                <>
                  <Bound key={`min-${g.field}`} label={t('Vacía en')} value={g.min} auto={Math.min(0, range.min)} onChange={(min) => change(g.id, { min })} />
                  <Bound key={`max-${g.field}`} label={t('Llena en')} value={g.max} auto={range.max} onChange={(max) => change(g.id, { max })} />
                </>
              )}
              {(g.kind === 'icons' || g.kind === 'color') && isNumber(g.field) && (
                <>
                  <Bound key={`low-${g.field}`} label={t('Medio desde')} value={g.low} auto={bands.low} onChange={(low) => change(g.id, { low })} />
                  <Bound key={`high-${g.field}`} label={t('Alto desde')} value={g.high} auto={bands.high} onChange={(high) => change(g.id, { high })} />
                </>
              )}
              {(g.kind === 'icons' || g.kind === 'color') && (
                <label className="dg-check">
                  <input type="checkbox" checked={!!g.reverse} onChange={(e) => change(g.id, { reverse: e.target.checked || undefined })} />
                  {t('Menos es mejor')}
                </label>
              )}
              {g.kind !== 'color' && (
                <label className="dg-check">
                  <input type="checkbox" checked={!g.hideName} onChange={(e) => change(g.id, { hideName: e.target.checked ? undefined : true })} />
                  {t('Con el nombre del dato')}
                </label>
              )}
              {(g.kind === 'bar' && !range) || (g.kind === 'icons' && !range && !hasYesNo(ctl, g.field)) ? <p className="dg-error">{t('Ese dato no es un número: no se dibujará.')}</p> : null}
              <div className="dg-graphic__actions">
                {g.kind === 'color' && <Button size="small" onClick={() => apply(g.id)}>{t('Aceptar e insertar leyenda')}</Button>}
                <Button size="small" aria-label={t('Quitar el gráfico {n}', { n })} onClick={() => setList((l) => l.filter((x) => x.id !== g.id))}>{t('Quitar')}</Button>
              </div>
            </fieldset>
          );
        })}
        {fields.length > 0 && <Button onClick={() => setList((l) => [...l, { id: newId('dg'), field: fields[Math.min(l.length, fields.length - 1)]!, kind: 'text' }])}>{t('Agregar gráfico')}</Button>}
        {canArrange(page) && (
          <label className="dg-check">
            <input type="checkbox" checked={arrange} onChange={(e) => setArrange(e.target.checked)} />
            {t('Volver a colocar las formas para que los gráficos no las tapen')}
          </label>
        )}
      </div>
    </Modal>
  );
}

const hasYesNo = (ctl: DiagramCtl, field: string): boolean => ctl.basePage.shapes.some((s) => s.data?.some((d) => d.name === field && (d.value === 'Sí' || d.value === 'No')));
