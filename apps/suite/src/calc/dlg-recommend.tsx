import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CHART_PRESETS } from '../chart/presets';
import { chartOption } from './chartOption';
import { echarts } from './chartRender';
import { recommendCharts } from './chart-recommend';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';
import './messages-recommend';

function Thumb({ ui, index, chart }: { ui: CalcUI; index: number; chart: ReturnType<typeof recommendCharts>[number]['chart'] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const inst = echarts.init(el, undefined, { renderer: 'canvas' });
    inst.setOption({ ...chartOption(chart, ui.doc.wb, ui.doc.activeSheetId, ui.doc.locale, { text: '#333333', grid: '#dddddd', bg: '#ffffff' }), animation: false }, true);
    inst.resize({ width: 220, height: 140 });
    return () => inst.dispose();
  }, [chart, ui, index]);
  return <div ref={ref} style={{ width: 220, height: 140 }} aria-hidden />;
}

export function RecommendedChartsDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const list = useMemo(() => recommendCharts(d), [d]);
  const [sel, setSel] = useState(list[0]?.id ?? '');
  const [error, setError] = useState('');
  return (
    <Modal
      title={t('Insertar gráfico recomendado')}
      onClose={onClose}
      width={760}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button
            appearance="primary"
            disabled={!sel}
            onClick={() => {
              const err = d.insertChart(sel);
              if (err) setError(err);
              else {
                onClose();
                focusGridSoon();
              }
            }}
          >
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      {list.length === 0 ? (
        <p>{t('Selecciona las celdas con los datos (con títulos arriba y a la izquierda) para ver los gráficos que les sirven.')}</p>
      ) : (
        <div role="listbox" aria-label={t('Gráficos recomendados')} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {list.map((r, i) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected={sel === r.id}
              onClick={() => setSel(r.id)}
              onDoubleClick={() => setSel(r.id)}
              style={{ textAlign: 'left', padding: 6, border: sel === r.id ? '2px solid var(--nv-accent, #217346)' : '1px solid var(--colorNeutralStroke2)', background: 'var(--colorNeutralBackground1)', cursor: 'pointer' }}
            >
              <Thumb ui={ui} index={i} chart={r.chart} />
              <strong style={{ display: 'block' }}>{t(CHART_PRESETS.find((p) => p.id === r.id)?.label ?? r.id)}</strong>
              <span style={{ fontSize: 12 }}>{t(r.reason)}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</p>}
    </Modal>
  );
}
