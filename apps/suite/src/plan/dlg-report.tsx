/** Making a report: its name and, one after another, the figures, texts, tables and charts it shows. */
import { Button, DialogActions, DialogContent, DialogTitle, Input } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { CHART_KINDS, MAX_REPORT_BLOCKS, METRICS, allFilters, chartableFields, fieldsOf, newBlock, newCustomReport, sanitizeReports, type CustomChartKind, type CustomReport, type FieldDef, type ReportBlock, type ReportScope } from '@suitenova/plan-core';
import { useState } from 'react';
import { StickyDialog } from '../mail/StickyDialog';
import type { PlanCtl } from './ctl';

const BLOCKS: [ReportBlock['kind'], string][] = [
  ['kpis', 'Cifras del proyecto'],
  ['table', 'Tabla'],
  ['chart', 'Gráfico'],
  ['text', 'Texto'],
];
const CHART_LABEL: Record<CustomChartKind, string> = { bar: 'Barras', stack: 'Barras apiladas', line: 'Líneas', pie: 'Circular' };
const blockName = (k: ReportBlock['kind']) => BLOCKS.find(([id]) => id === k)![1];

type Listed = Extract<ReportBlock, { kind: 'table' | 'chart' }>;

/** Fields chosen one by one, in the order they were chosen. */
function FieldList({ label, fields, chosen, max, onChange }: { label: string; fields: FieldDef[]; chosen: string[]; max: number; onChange: (ids: string[]) => void }) {
  const name = (id: string) => {
    const f = fields.find((x) => x.id === id);
    return !f ? id : id.startsWith('custom:') ? f.label : t(f.label);
  };
  return (
    <div className="pl-fieldlist" role="group" aria-label={t(label)}>
      <span>{t(label)}</span>
      {chosen.map((id) => (
        <button key={id} type="button" className="pl-chip" title={t('Quitar')} aria-label={t('Quitar {field}', { field: name(id) })} onClick={() => onChange(chosen.filter((x) => x !== id))}>
          {name(id)} ✕
        </button>
      ))}
      {chosen.length < max && (
        <select className="nv-select" aria-label={t('Añadir campo')} value="" onChange={(e) => e.target.value && onChange([...chosen, e.target.value])}>
          <option value="">{t('Añadir campo…')}</option>
          {fields
            .filter((f) => !chosen.includes(f.id))
            .map((f) => (
              <option key={f.id} value={f.id}>
                {name(f.id)}
              </option>
            ))}
        </select>
      )}
    </div>
  );
}

function ListedBlock({ ctl, block, onChange }: { ctl: PlanCtl; block: Listed; onChange: (b: Listed) => void }) {
  const p = ctl.project;
  const fields = fieldsOf(p, block.scope);
  const patch = (x: Partial<Listed>) => onChange({ ...block, ...x } as Listed);
  const sortable = fields.map((f) => ({ id: f.id, label: f.id.startsWith('custom:') ? f.label : t(f.label) }));
  const changeScope = (scope: ReportScope) => {
    // the fields of tasks and of resources are not the same: start again with the usual ones
    if (block.kind === 'table') patch({ scope, columns: scope === 'task' ? ['name', 'start', 'finish', 'percent'] : ['name', 'type', 'work', 'cost'], filter: null, sort: null, title: scope === 'task' ? t('Tareas') : t('Recursos') });
    else patch({ scope, fields: ['cost'], filter: null, sort: null });
  };
  return (
    <>
      <div className="pl-two">
        <label>
          {t('Título')}
          <Input value={block.title} aria-label={t('Título')} onChange={(_e, d) => patch({ title: d.value })} />
        </label>
        <label>
          {t('De')}
          <select className="nv-select" aria-label={t('De')} value={block.scope} onChange={(e) => changeScope(e.target.value as ReportScope)}>
            <option value="task">{t('Tareas')}</option>
            <option value="resource">{t('Recursos')}</option>
          </select>
        </label>
      </div>
      {block.kind === 'table' ? (
        <FieldList label="Columnas" fields={fields} chosen={block.columns} max={30} onChange={(columns) => patch({ columns })} />
      ) : (
        <>
          <label className="pl-inline">
            {t('Tipo de gráfico')}
            <select className="nv-select" aria-label={t('Tipo de gráfico')} value={block.chart} onChange={(e) => patch({ chart: e.target.value as CustomChartKind })}>
              {CHART_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(CHART_LABEL[k])}
                </option>
              ))}
            </select>
          </label>
          <FieldList label={block.chart === 'pie' ? 'Dato (el circular usa uno)' : 'Datos'} fields={chartableFields(p, block.scope)} chosen={block.fields} max={block.chart === 'pie' ? 1 : 6} onChange={(next) => patch({ fields: next })} />
        </>
      )}
      <div className="pl-inline">
        {block.scope === 'task' && (
          <label className="pl-inline">
            {t('Filtro')}
            <select className="nv-select" aria-label={t('Filtro')} value={block.filter ?? ''} onChange={(e) => patch({ filter: e.target.value || null })}>
              <option value="">{t(block.kind === 'chart' ? 'Tareas que no son de resumen' : 'Todas las tareas')}</option>
              {allFilters(p)
                .filter((f) => f.id !== 'all')
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.builtin ? t(f.name) : f.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label className="pl-inline">
          {t('Ordenar por')}
          <select className="nv-select" aria-label={t('Ordenar por')} value={block.sort ?? ''} onChange={(e) => patch({ sort: e.target.value || null })}>
            <option value="">{t('El orden del proyecto')}</option>
            {sortable.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        {block.sort && (
          <label className="pl-check">
            <input type="checkbox" checked={block.desc} onChange={(e) => patch({ desc: e.target.checked })} /> {t('De mayor a menor')}
          </label>
        )}
        <label className="pl-inline">
          {t('Máximo de filas')}
          <input className="nv-select pl-narrow" type="number" min={1} aria-label={t('Máximo de filas')} value={block.limit ?? ''} onChange={(e) => patch({ limit: Number(e.target.value) >= 1 ? Math.round(Number(e.target.value)) : null })} />
        </label>
      </div>
    </>
  );
}

function ReportForm({ ctl, current, onClose }: { ctl: PlanCtl; current: CustomReport | null; onClose: () => void }) {
  const [report, setReport] = useState<CustomReport>(() => {
    if (current) return current;
    const made = newCustomReport(t('Mi informe'));
    return { ...made, blocks: made.blocks.map((b) => (b.kind === 'table' || b.kind === 'chart' ? { ...b, title: t(b.title) } : b)) };
  });
  const [err, setErr] = useState('');
  const blocks = report.blocks;
  const setBlocks = (next: ReportBlock[]) => setReport({ ...report, blocks: next });
  const patch = (i: number, b: ReportBlock) => setBlocks(blocks.map((x, k) => (k === i ? b : x)));
  const move = (i: number, by: number) => {
    const next = [...blocks];
    const [b] = next.splice(i, 1);
    next.splice(i + by, 0, b!);
    setBlocks(next);
  };

  const ok = () => {
    if (!report.name.trim()) return setErr('Escribe el nombre del informe.');
    if (!blocks.length) return setErr('Añade al menos un elemento.');
    if (blocks.some((b) => (b.kind === 'table' && !b.columns.length) || (b.kind === 'chart' && !b.fields.length) || (b.kind === 'kpis' && !b.metrics.length))) return setErr('Cada elemento necesita al menos un campo.');
    ctl.saveReport(sanitizeReports([{ ...report, name: report.name.trim() }])[0]!);
    onClose();
  };

  return (
    <>
      <DialogTitle>{t(current ? 'Editar informe' : 'Nuevo informe')}</DialogTitle>
      <DialogContent>
        <label className="pl-inline">
          {t('Nombre del informe')}
          <Input value={report.name} aria-label={t('Nombre del informe')} onChange={(_e, d) => setReport({ ...report, name: d.value })} />
        </label>
        {blocks.map((b, i) => (
          <fieldset key={i} className="pl-fieldset pl-block">
            <legend>
              {i + 1}. {t(blockName(b.kind))}
            </legend>
            <div className="pl-blockbar">
              <button type="button" className="nv-btn nv-btn--small" disabled={i === 0} aria-label={t('Subir el elemento {n}', { n: i + 1 })} onClick={() => move(i, -1)}>
                ▲
              </button>
              <button type="button" className="nv-btn nv-btn--small" disabled={i === blocks.length - 1} aria-label={t('Bajar el elemento {n}', { n: i + 1 })} onClick={() => move(i, 1)}>
                ▼
              </button>
              <button type="button" className="nv-btn nv-btn--small" aria-label={t('Quitar el elemento {n}', { n: i + 1 })} onClick={() => setBlocks(blocks.filter((_, k) => k !== i))}>
                ✕
              </button>
            </div>
            {b.kind === 'kpis' && (
              <div className="pl-checks" role="group" aria-label={t('Cifras del proyecto')}>
                {METRICS.map((m) => (
                  <label key={m.id} className="pl-check">
                    <input type="checkbox" checked={b.metrics.includes(m.id)} onChange={(e) => patch(i, { ...b, metrics: METRICS.map((x) => x.id).filter((id) => (id === m.id ? e.target.checked : b.metrics.includes(id))) })} /> {t(m.label)}
                  </label>
                ))}
              </div>
            )}
            {b.kind === 'text' && <textarea className="nv-select pl-reporttext" rows={3} aria-label={t('Texto')} value={b.text} onChange={(e) => patch(i, { ...b, text: e.target.value })} />}
            {(b.kind === 'table' || b.kind === 'chart') && <ListedBlock ctl={ctl} block={b} onChange={(next) => patch(i, next)} />}
          </fieldset>
        ))}
        <div className="pl-inline" role="group" aria-label={t('Añadir un elemento')}>
          <span>{t('Añadir:')}</span>
          {BLOCKS.map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              className="nv-btn nv-btn--small"
              disabled={blocks.length >= MAX_REPORT_BLOCKS}
              onClick={() => {
                const b = newBlock(kind);
                setBlocks([...blocks, b.kind === 'table' || b.kind === 'chart' ? { ...b, title: t(b.title) } : b]);
              }}
            >
              {t(label)}
            </button>
          ))}
        </div>
        {err && (
          <p role="alert" className="pl-error">
            {t(err)}
          </p>
        )}
      </DialogContent>
      <DialogActions>
        {current && (
          <Button
            onClick={() => {
              ctl.deleteReport(current.id);
              onClose();
            }}
          >
            {t('Eliminar el informe')}
          </Button>
        )}
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button appearance="primary" onClick={ok}>
          {t('Aceptar')}
        </Button>
      </DialogActions>
    </>
  );
}

/** `edit` = change the report on screen; otherwise a new one. */
export function ReportDialog({ ctl, edit, onClose }: { ctl: PlanCtl; edit: boolean; onClose: () => void }) {
  const current = edit ? (ctl.project.reports?.find((r) => r.id === ctl.reportId) ?? null) : null;
  return (
    <StickyDialog open onClose={onClose} width={760}>
      <ReportForm ctl={ctl} current={current} onClose={onClose} />
    </StickyDialog>
  );
}
