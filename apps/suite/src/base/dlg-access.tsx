import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import type { BaseCtl } from './ctl';
import { Dlg } from './dlg-sheet';

/** What came across when an Access file was opened, and what did not. */
export function AccessReportDialog({ ctl }: { ctl: BaseCtl }) {
  const arg = ctl.xDialog?.arg;
  const report = arg?.access;
  if (!report) return null;
  const close = () => {
    ctl.xDialog = null;
    ctl.touch();
  };
  const rows = report.tables.reduce((n, x) => n + x.rows, 0);
  const problems = report.queries.filter((q) => !q.ok || q.note);
  const okQueries = report.queries.filter((q) => q.ok && !q.note).length;
  const relations = report.relations.filter((r) => r.ok).length;
  const list = { margin: '4px 0 8px', paddingLeft: 18, maxHeight: 150, overflowY: 'auto' as const };
  return (
    <Dlg
      title={t('Se abrió «{name}» de Access', { name: arg?.from ?? '' })}
      onClose={close}
      actions={
        <Button appearance="primary" onClick={close}>
          {t('Aceptar')}
        </Button>
      }
    >
      <p>{t('Archivo de {format}. Se creó una base de datos nueva con una copia: el archivo de Access no se modifica. Guárdela con Archivo > Guardar.', { format: report.format })}</p>
      <ul aria-label={t('Lo que se trajo')} style={{ margin: '4px 0 8px', paddingLeft: 18 }}>
        <li>{t('{n} tablas con {rows} registros', { n: report.tables.length, rows })}</li>
        <li>{t('{n} relaciones', { n: relations })}</li>
        <li>{t('{ok} de {n} consultas listas para ejecutar', { ok: okQueries, n: report.queries.length })}</li>
      </ul>
      {problems.length > 0 && (
        <>
          <strong>{t('Consultas con avisos')}</strong>
          <ul aria-label={t('Consultas con avisos')} style={list}>
            {problems.map((q) => (
              <li key={q.name}>
                {q.name}: {q.note}
              </li>
            ))}
          </ul>
        </>
      )}
      {report.left.length > 0 && (
        <>
          <strong>{t('No se trajeron')}</strong>
          <ul aria-label={t('No se trajeron')} style={list}>
            {report.left.map((l) => (
              <li key={l.kind}>
                {l.names.length} {l.kind}: {l.names.join(', ')}
              </li>
            ))}
          </ul>
        </>
      )}
      {report.notes.length > 0 && (
        <>
          <strong>{t('Avisos')}</strong>
          <ul aria-label={t('Avisos')} style={list}>
            {report.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </Dlg>
  );
}
