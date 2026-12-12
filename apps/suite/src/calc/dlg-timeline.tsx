import { Button, Checkbox } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { useState } from 'react';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';
import './messages-recommend';

export function TimelineDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const pv = d.x.pivotAtActive();
  const fields = pv ? d.wb.pivotDateFields(pv.pivot) : [];
  const [picked, setPicked] = useState<string[]>([]);
  if (!pv) return null;
  return (
    <Modal
      title={t('Insertar escalas de tiempo')}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button
            appearance="primary"
            disabled={!picked.length}
            onClick={() => {
              for (const f of picked) d.x.insertTimeline(pv.pivot.id, f);
              onClose();
              focusGridSoon();
            }}
          >
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <p>{t('Campos de fecha de {name}', { name: pv.pivot.name })}</p>
      {fields.length === 0 ? (
        <p>{t('La tabla dinámica no tiene campos con fechas (números con formato de fecha).')}</p>
      ) : (
        <div role="group" aria-label={t('Campos')} style={{ maxHeight: 260, overflow: 'auto', display: 'grid', gap: 2 }}>
          {fields.map((f) => (
            <Checkbox key={f} label={f} checked={picked.includes(f)} onChange={(_e, v) => setPicked(v.checked ? [...picked, f] : picked.filter((x) => x !== f))} />
          ))}
        </div>
      )}
    </Modal>
  );
}
