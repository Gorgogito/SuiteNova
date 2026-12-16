import { Button } from '@fluentui/react-components';
import { GROUP_PERIODS, PERIOD_NAMES, SUMMARY_FNS, SUMMARY_NAMES, buildReportLayout, type GroupPeriod, type ReportDef, type ReportWizardStyle, type SummaryFn } from '@suitenova/base-core';
import { t } from '@suitenova/core-ui';
import { useMemo, useState } from 'react';
import type { BaseCtl } from './ctl';
import { Dlg } from './dlg-sheet';

const STYLE_LABEL: Record<ReportWizardStyle, string> = { tabular: 'Tabular (un registro por línea)', columnar: 'En columnas (un registro por bloque)' };
interface GroupRow {
  field: string;
  period: GroupPeriod | '';
  interval: number;
}

/** The report wizard of Access: source, fields, grouping (dates by period), sort, totals and layout. It builds an ordinary report that can be edited. */
export function ReportWizardDialog({ ctl }: { ctl: BaseCtl }) {
  const db = ctl.db!;
  const sources = [...db.tableNames().map((n) => `table:${n}`), ...db.objects('query').map((n) => `query:${n}`)];
  const [source, setSource] = useState(sources[0] ?? '');
  const def = useMemo((): ReportDef | null => {
    const [kind, ...rest] = source.split(':');
    return source ? { source: { kind: kind as 'table' | 'query', name: rest.join(':') }, title: '', columns: [], groupBy: null, sums: [], landscape: false } : null;
  }, [source]);
  const info = useMemo(() => {
    if (!def) return { fields: [] as string[], numeric: [] as string[], decimal: [] as string[], dates: [] as string[], error: null as string | null };
    try {
      const sample = ctl.reportSample(def, 60);
      const col = (i: number) => sample.rows.map((r) => r[i]).filter((v) => v !== null && v !== undefined && v !== '');
      const numeric = sample.columns.filter((_, i) => col(i).length && col(i).every((v) => typeof v === 'number'));
      const decimal = numeric.filter((_, __) => true).filter((c) => col(sample.columns.indexOf(c)).some((v) => !Number.isInteger(v as number)));
      const dates = sample.columns.filter((_, i) => col(i).length && col(i).every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)));
      return { fields: sample.columns, numeric, decimal, dates, error: null };
    } catch (e) {
      return { fields: [], numeric: [], decimal: [], dates: [], error: (e as Error).message };
    }
  }, [def, ctl]);
  const [chosenRaw, setChosen] = useState<string[] | null>(null);
  const chosen = chosenRaw?.filter((f) => info.fields.includes(f)) ?? info.fields;
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [sort, setSort] = useState<{ field: string; desc: boolean }>({ field: '', desc: false });
  const [totals, setTotals] = useState<string[]>([]);
  const [summary, setSummary] = useState<SummaryFn>('sum');
  const [style, setStyle] = useState<ReportWizardStyle>('tabular');
  const [landscape, setLandscape] = useState(false);
  const [title, setTitle] = useState('');
  const close = () => {
    ctl.xDialog = null;
    ctl.touch();
  };
  const usable = groups.filter((g) => g.field && chosen.includes(g.field));
  const make = () => {
    if (!def) return;
    const name = def.source.name;
    const layout = buildReportLayout({
      title: title.trim() || name,
      fields: chosen,
      groups: usable.map((g) => ({ field: g.field, ...(g.period ? { period: g.period, interval: g.interval } : {}) })),
      sort: sort.field ? [{ field: sort.field, desc: sort.desc }] : [],
      totals: totals.filter((f) => chosen.includes(f)),
      summary,
      style,
      landscape,
      numeric: info.numeric,
      decimal: info.decimal,
    });
    close();
    ctl.newReport({ ...def, title: title.trim() || name, columns: chosen, layout });
  };
  const setGroup = (i: number, p: Partial<GroupRow>) => setGroups(groups.map((g, j) => (j === i ? { ...g, ...p } : g)));
  return (
    <Dlg
      title={t('Asistente de informes')}
      onClose={close}
      actions={
        <>
          <Button onClick={close}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!def || !chosen.length || !!info.error} onClick={make}>
            {t('Crear el informe')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <label>
          {t('Origen de los datos')}
          <select aria-label={t('Origen del informe nuevo')} value={source} onChange={(e) => (setSource(e.target.value), setChosen(null), setGroups([]), setTotals([]), setSort({ field: '', desc: false }))}>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s.startsWith('table:') ? t('Tabla') : t('Consulta')}: {s.slice(s.indexOf(':') + 1)}
              </option>
            ))}
          </select>
        </label>
        {info.error && (
          <div className="bs-error" role="alert">
            {info.error}
          </div>
        )}
        <b>{t('Campos del informe')}</b>
        <div role="group" aria-label={t('Campos del informe')} style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {info.fields.map((f) => (
            <label key={f} className="bs-check">
              <input type="checkbox" checked={chosen.includes(f)} onChange={(e) => setChosen(e.target.checked ? info.fields.filter((n) => chosen.includes(n) || n === f) : chosen.filter((n) => n !== f))} /> {f}
            </label>
          ))}
        </div>
        <b>{t('Niveles de agrupación')}</b>
        {groups.map((g, i) => (
          <div key={i} className="bs-grouprow">
            <select aria-label={t('Campo del nivel {n}', { n: i + 1 })} value={g.field} onChange={(e) => setGroup(i, { field: e.target.value, period: info.dates.includes(e.target.value) ? g.period : '' })}>
              <option value="" />
              {chosen.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            {info.dates.includes(g.field) && (
              <>
                <select aria-label={t('Agrupar el nivel {n} por', { n: i + 1 })} value={g.period} onChange={(e) => setGroup(i, { period: e.target.value as GroupPeriod | '' })}>
                  <option value="">{t('Cada valor')}</option>
                  {GROUP_PERIODS.map((p) => (
                    <option key={p} value={p}>
                      {t(PERIOD_NAMES[p])}
                    </option>
                  ))}
                </select>
                {g.period && <input type="number" min={1} max={60} aria-label={t('Intervalo del nivel {n}', { n: i + 1 })} value={g.interval} onChange={(e) => setGroup(i, { interval: Math.max(1, Number(e.target.value) || 1) })} />}
              </>
            )}
            <button type="button" className="bs-btn" aria-label={t('Quitar el nivel {n}', { n: i + 1 })} onClick={() => setGroups(groups.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="bs-btn" disabled={groups.length >= 4 || !chosen.length} onClick={() => setGroups([...groups, { field: '', period: '', interval: 1 }])}>
            {t('Agregar nivel')}
          </button>
        </div>
        <div className="bs-grouprow">
          <label>
            {t('Ordenar por')}
            <select aria-label={t('Ordenar el informe nuevo por')} value={sort.field} onChange={(e) => setSort({ ...sort, field: e.target.value })}>
              <option value="" />
              {chosen.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="bs-check">
            <input type="checkbox" checked={sort.desc} disabled={!sort.field} onChange={(e) => setSort({ ...sort, desc: e.target.checked })} /> {t('Descendente')}
          </label>
        </div>
        <b>{t('Totales')}</b>
        <div role="group" aria-label={t('Campos con totales')} style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {chosen.filter((f) => info.numeric.includes(f)).map((f) => (
            <label key={f} className="bs-check">
              <input type="checkbox" checked={totals.includes(f)} onChange={(e) => setTotals(e.target.checked ? [...totals, f] : totals.filter((x) => x !== f))} /> {f}
            </label>
          ))}
          {!info.numeric.length && <span className="bs-hint">{t('No hay campos numéricos.')}</span>}
        </div>
        <label>
          {t('Operación de los totales')}
          <select aria-label={t('Operación de los totales')} value={summary} onChange={(e) => setSummary(e.target.value as SummaryFn)}>
            {SUMMARY_FNS.map((f) => (
              <option key={f} value={f}>
                {t(SUMMARY_NAMES[f])}
              </option>
            ))}
          </select>
        </label>
        <b>{t('Distribución')}</b>
        <div role="radiogroup" aria-label={t('Distribución del informe')} style={{ display: 'grid', gap: 4 }}>
          {(Object.keys(STYLE_LABEL) as ReportWizardStyle[]).map((s) => (
            <label key={s} className="bs-check">
              <input type="radio" name="rwstyle" checked={style === s} onChange={() => setStyle(s)} /> {t(STYLE_LABEL[s])}
            </label>
          ))}
        </div>
        <label className="bs-check">
          <input type="checkbox" checked={landscape} onChange={(e) => setLandscape(e.target.checked)} /> {t('Orientación horizontal')}
        </label>
        <label>
          {t('Título')}
          <input aria-label={t('Título del informe nuevo')} value={title} placeholder={def?.source.name ?? ''} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
    </Dlg>
  );
}
