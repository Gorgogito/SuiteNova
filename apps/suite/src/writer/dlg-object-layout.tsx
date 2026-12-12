import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { useState } from 'react';
import type { WriterUI } from './commands';
import { LAYOUT_TYPES, applyLayout } from './commands-object-layout';
import { Modal, focusDocSoon } from './dialogs';
import { H_ALIGNS, H_RELS, SIDE_LABELS, V_ALIGNS, V_RELS, WRAP_LABELS, layoutOf, type LayoutAxis, type LayoutWrap, type ObjectLayout } from './object-layout';

const DISTANCES = ['Superior', 'Inferior', 'Izquierda', 'Derecha'];

function Select({ label, name, value, options, onChange, disabled }: { label: string; name: string; value: string; options: [string, string][]; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="nc-field" style={{ minWidth: 130 }}>
      <span>{t(label)}</span>
      <select aria-label={t(name)} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {t(text)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Axis({ title, value, aligns, rels, disabled, onChange }: { title: 'Horizontal' | 'Vertical'; value: LayoutAxis; aligns: [string, string][]; rels: [string, string][]; disabled: boolean; onChange: (a: LayoutAxis) => void }) {
  const canAlign = !(title === 'Vertical' && value.rel === 'paragraph');
  const aligned = value.aligned && canAlign;
  // a position that came from Word may be relative to something the list does not offer
  const options = rels.some(([id]) => id === value.rel) ? rels : [...rels, [value.rel, value.rel] as [string, string]];
  return (
    <fieldset disabled={disabled} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
      <legend>{t(title)}</legend>
      <Select label="Colocar" name={`Colocar en ${title.toLowerCase()}`} value={aligned ? 'align' : 'offset'} options={canAlign ? [['offset', 'A una distancia'], ['align', 'Alineada']] : [['offset', 'A una distancia']]} onChange={(m) => onChange({ ...value, aligned: m === 'align', align: value.align || aligns[0]![0] })} />
      {aligned ? (
        <Select label="Alineación" name={`Alineación ${title.toLowerCase()}`} value={value.align} options={aligns} onChange={(align) => onChange({ ...value, align })} />
      ) : (
        <label className="nc-field" style={{ width: 120, flex: 'none' }}>
          <span>{t('Distancia (cm)')}</span>
          <input type="number" step={0.1} aria-label={t(`Distancia ${title.toLowerCase()} en centímetros`)} value={value.cm} onChange={(e) => onChange({ ...value, cm: Number(e.target.value) })} />
        </label>
      )}
      <Select label="Respecto a" name={`Posición ${title.toLowerCase()} respecto a`} value={value.rel} options={options} onChange={(rel) => onChange({ ...value, rel })} />
    </fieldset>
  );
}

export function ObjectLayoutDialog({ ui, pos, onClose }: { ui: WriterUI; pos: number; onClose: () => void }) {
  const node = ui.ctl.mainView?.state.doc.nodeAt(pos);
  const [layout, setLayout] = useState<ObjectLayout>(() => layoutOf(node?.attrs ?? {}));
  if (!node || !LAYOUT_TYPES.includes(node.type.name)) return null;
  const inline = layout.wrap === 'inline';
  const free = layout.wrap === 'behind' || layout.wrap === 'front';
  const sides = layout.wrap === 'square' || layout.wrap === 'tight' || layout.wrap === 'through';
  return (
    <Modal
      title={t('Opciones de diseño')}
      onClose={onClose}
      width={560}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button
            appearance="primary"
            onClick={() => {
              applyLayout(ui, pos, layout);
              onClose();
              focusDocSoon(ui);
            }}
          >
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        <Select label="Ajuste del texto" name="Ajuste del texto" value={layout.wrap} options={WRAP_LABELS} onChange={(wrap) => setLayout({ ...layout, wrap: wrap as LayoutWrap })} />
        <Select label="Ajustar en" name="Ajustar el texto en" value={layout.side} options={SIDE_LABELS} disabled={!sides} onChange={(side) => setLayout({ ...layout, side })} />
      </div>
      <Axis title="Horizontal" value={layout.h} aligns={H_ALIGNS} rels={H_RELS} disabled={inline} onChange={(h) => setLayout({ ...layout, h })} />
      <Axis title="Vertical" value={layout.v} aligns={V_ALIGNS} rels={V_RELS} disabled={inline} onChange={(v) => setLayout({ ...layout, v })} />
      <fieldset disabled={inline || free} style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <legend>{t('Distancia al texto (cm)')}</legend>
        {DISTANCES.map((label, i) => (
          <label key={label} className="nc-field" style={{ width: 100, flex: 'none' }}>
            <span>{t(label)}</span>
            <input
              type="number"
              min={0}
              step={0.1}
              aria-label={t(`Distancia ${label.toLowerCase()} al texto`)}
              value={layout.dist[i]}
              onChange={(e) => setLayout({ ...layout, dist: layout.dist.map((d, j) => (j === i ? Number(e.target.value) : d)) as ObjectLayout['dist'] })}
            />
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}
