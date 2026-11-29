import { Button } from '@fluentui/react-components';
import { toCsv } from '@suitenova/base-core';
import { t } from '@suitenova/core-ui';
import { BUILTIN_NAMES, MAX_TABLE_ROWS, REPORT_BUILTINS, dataFieldNames, numberOf, reportTable, shapeReport, type ReportSpec, type ReportTable } from '@suitenova/diagram-core';
import { useMemo, useState } from 'react';
import { Modal } from '../calc/modal';
import { saveBytes } from '../fileio';
import { say } from './Templates';
import type { DiagramCtl } from './ctl';

type Preset = 'data' | 'count' | 'custom';
const SHOWN = 100;
const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Diagrama';

/** The report as a workbook: the headings in bold and the numbers as numbers. */
export async function reportWorkbook(table: ReportTable, name: string): Promise<Uint8Array> {
  const [{ Workbook }, { writeXlsx }] = await Promise.all([import('@suitenova/calc-engine'), import('@suitenova/xlsx-io')]);
  const wb = new Workbook();
  const sheet = wb.sheets[0]!;
  wb.renameSheet(sheet.id, name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Informe');
  const bold = wb.styles.intern({ bold: true });
  const put = (row: number, col: number, text: string, strong: boolean) => {
    if (!text) return;
    // only what reads back as it is written goes as a number
    const value = /^-?(0|[1-9]\d*)(\.\d+)?$/.test(text) ? Number(text) : text;
    wb.setCell(sheet.id, row, col, { value, style: strong ? bold : 0 });
  };
  table.columns.forEach((c, i) => put(0, i, c, true));
  table.rows.forEach((r, n) => r.forEach((c, i) => put(n + 1, i, c, table.strong.includes(n))));
  table.columns.forEach((c, i) => sheet.colWidths.set(i, Math.min(320, Math.max(70, Math.max(c.length, ...table.rows.map((r) => (r[i] ?? '').length)) * 7 + 16))));
  return writeXlsx(wb);
}

export function ReportDialog({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  const [all, setAll] = useState(false);
  const pageId = all ? undefined : ctl.pageId;
  const fields = dataFieldNames(ctl.diagram, pageId);
  const startFields = dataFieldNames(ctl.diagram, ctl.pageId);
  const [preset, setPreset] = useState<Preset>(startFields.length ? 'data' : 'count');
  const [columns, setColumns] = useState<string[]>(['@text', '@shape']);
  const [groupBy, setGroupBy] = useState('');
  const [sum, setSum] = useState<string[]>([]);
  const [onlyData, setOnlyData] = useState(false);
  const [error, setError] = useState('');

  const spec: ReportSpec =
    preset === 'data'
      ? { pageId, columns: ['@text', '@shape', ...fields], onlyData: true }
      : preset === 'count'
        ? { pageId, columns: [], groupBy: '@shape' }
        : { pageId, columns, groupBy: groupBy || undefined, sum, onlyData };
  const table = useMemo(() => reportTable(shapeReport(ctl.diagram, spec, say), say), [ctl.diagram, JSON.stringify(spec)]);

  const title = (c: string) => (c.startsWith('@') ? t(BUILTIN_NAMES[c as keyof typeof BUILTIN_NAMES]) : c);
  const choices: string[] = [...REPORT_BUILTINS, ...fields];
  const numeric = ['@width', '@height', ...fields.filter((f) => ctl.diagram.pages.some((p) => p.shapes.some((s) => s.data?.some((d) => d.name === f && numberOf(d.value) !== null))))];
  const flip = (list: string[], set: (v: string[]) => void, c: string, order: string[]) => set(list.includes(c) ? list.filter((x) => x !== c) : order.filter((x) => x === c || list.includes(x)));
  const name = preset === 'count' ? t('Recuento de formas') : t('Informe de formas');
  const empty = table.rows.length <= 1;

  const save = async (kind: 'xlsx' | 'csv') => {
    setError('');
    try {
      const base = `${fileName(ctl.basePage.name)}-${t('informe')}`;
      const data = kind === 'xlsx' ? await reportWorkbook(table, name) : new TextEncoder().encode('﻿' + toCsv(table.columns, table.rows));
      const saved = await saveBytes(`${base}.${kind}`, data, [kind === 'xlsx' ? { name: t('Libro de Excel'), extensions: ['xlsx'] } : { name: 'CSV', extensions: ['csv'] }]);
      if (saved) ctl.say(t('Informe guardado en «{name}».', { name: saved.name }));
    } catch (e) {
      setError(t('No se pudo guardar: {error}', { error: (e as Error).message }));
    }
  };

  const actions = (
    <>
      <Button disabled={empty} onClick={() => void save('xlsx')}>{t('Guardar para Excel…')}</Button>
      <Button disabled={empty} onClick={() => void save('csv')}>{t('Guardar CSV…')}</Button>
      <Button
        disabled={empty}
        onClick={() => {
          const left = ctl.insertReport(table, name);
          ctl.say(left ? t('Se insertó el informe; {n} filas no caben en una tabla.', { n: left }) : t('Se insertó el informe en la página.'));
          onClose();
        }}
      >
        {t('Insertar en la página')}
      </Button>
      <Button appearance="primary" onClick={onClose}>{t('Cerrar')}</Button>
    </>
  );

  return (
    <Modal title={t('Informe de formas')} width={760} onClose={onClose} actions={actions}>
      <div data-testid="report-dialog">
        <div className="dg-form">
          <label htmlFor="dg-rep-preset">{t('Informe')}</label>
          <select id="dg-rep-preset" className="nv-select" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
            <option value="data">{t('Datos de las formas')}</option>
            <option value="count">{t('Recuento de formas')}</option>
            <option value="custom">{t('A medida')}</option>
          </select>
          <label htmlFor="dg-rep-scope">{t('De qué')}</label>
          <select id="dg-rep-scope" className="nv-select" value={all ? 'all' : 'page'} onChange={(e) => setAll(e.target.value === 'all')}>
            <option value="page">{t('Esta página')}</option>
            <option value="all">{t('Todas las páginas')}</option>
          </select>
          {preset === 'custom' && (
            <>
              <label htmlFor="dg-rep-group">{t('Agrupar por')}</label>
              <select id="dg-rep-group" className="nv-select" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                <option value="">{t('(sin agrupar)')}</option>
                {choices.map((c) => <option key={c} value={c}>{title(c)}</option>)}
              </select>
            </>
          )}
        </div>
        {preset === 'custom' && (
          <>
            <fieldset className="dg-checks">
              <legend>{t('Columnas del informe')}</legend>
              {choices.map((c) => (
                <label key={c} className="dg-check">
                  <input type="checkbox" checked={columns.includes(c)} onChange={() => flip(columns, setColumns, c, choices)} />
                  {title(c)}
                </label>
              ))}
            </fieldset>
            <fieldset className="dg-checks">
              <legend>{t('Sumar')}</legend>
              {numeric.map((c) => (
                <label key={c} className="dg-check">
                  <input type="checkbox" checked={sum.includes(c)} onChange={() => flip(sum, setSum, c, numeric)} />
                  {title(c)}
                </label>
              ))}
            </fieldset>
            <label className="dg-check">
              <input type="checkbox" checked={onlyData} onChange={(e) => setOnlyData(e.target.checked)} />
              {t('Solo las formas con datos')}
            </label>
          </>
        )}
        {error && <p className="dg-error" role="alert">{error}</p>}
        <div className="dg-preview dg-preview--tall" data-testid="report-preview">
          <table>
            <thead>
              <tr>{table.columns.map((c, i) => <th key={i}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.slice(0, SHOWN).map((r, n) => (
                <tr key={n} className={table.strong.includes(n) ? 'is-strong' : undefined}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        {table.rows.length > SHOWN && <p className="dg-side__hint">{t('Se muestran {n} de {m} filas; al guardar van todas (en la página, hasta {max}).', { n: SHOWN, m: table.rows.length, max: MAX_TABLE_ROWS })}</p>}
      </div>
    </Modal>
  );
}
