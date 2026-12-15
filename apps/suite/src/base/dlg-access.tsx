import { Button, Spinner } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { t } from '@suitenova/core-ui';
import type { BaseCtl } from './ctl';
import { Dlg } from './dlg-sheet';

/** What came across when an Access file was opened, and what did not. */
export function AccessReportDialog({ ctl }: { ctl: BaseCtl }) {
  const arg = ctl.xDialog?.arg;
  const report = arg?.access;
  // is Access installed here? (only the desktop app can ask, and only then can it bring the forms, reports, macros and modules)
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    import('@tauri-apps/api/core').then(({ invoke }) => invoke<boolean>('access_installed')).then((v) => live && setInstalled(v), () => live && setInstalled(false));
    return () => {
      live = false;
    };
  }, []);
  if (!report) return null;
  const close = () => {
    ctl.xDialog = null;
    ctl.touch();
  };
  const rows = report.tables.reduce((n, x) => n + x.rows, 0);
  const problems = report.queries.filter((q) => !q.ok || q.note);
  const okQueries = report.queries.filter((q) => q.ok && !q.note).length;
  const relations = report.relations.filter((r) => r.ok).length;
  const objects = arg?.objects;
  const canBring = installed === true && !!ctl.accessSource && !objects;
  // once the objects are brought, forms, reports, macros and modules are no longer «not brought»
  const left = objects ? report.left.filter((l) => !/formulario|informe|macro|m[oó]dulo/i.test(l.kind)) : report.left;
  const list = { margin: '4px 0 8px', paddingLeft: 18, maxHeight: 150, overflowY: 'auto' as const };
  return (
    <Dlg
      title={t('Se abrió «{name}» de Access', { name: arg?.from ?? '' })}
      onClose={close}
      actions={
        <>
          {canBring && (
            <Button disabled={!!arg?.objectsBusy} onClick={() => void ctl.bringAccessObjects()}>
              {t('Traer formularios, informes, macros y módulos')}
            </Button>
          )}
          <Button appearance="primary" onClick={close}>
            {t('Aceptar')}
          </Button>
        </>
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
      {objects && (
        <>
          <strong>{t('Traídos con Access')}</strong>
          <ul aria-label={t('Traídos con Access')} style={{ margin: '4px 0 8px', paddingLeft: 18 }}>
            <li>{t('{n} formularios, {r} informes, {m} macros y {c} módulos', { n: objects.forms, r: objects.reports, m: objects.macros, c: objects.modules })}</li>
          </ul>
          <p>{t('Las macros, el código y los eventos no se ejecutan hasta que use «Habilitar contenido» en la barra amarilla.')}</p>
          {objects.failed.length > 0 && (
            <ul aria-label={t('No se pudieron convertir')} style={list}>
              {objects.failed.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
          {objects.notes.length > 0 && (
            <>
              <strong>{t('Avisos de la conversión')}</strong>
              <ul aria-label={t('Avisos de la conversión')} style={list}>
                {objects.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {!objects && report.left.some((l) => /formulario|informe|macro|m[oó]dulo/i.test(l.kind)) && (
        <p>
          {installed === true && ctl.accessSource
            ? t('Los formularios, informes, macros y módulos se pueden traer con Access, que está instalado en este equipo. Se abre una copia del archivo en segundo plano, sin ejecutar macros ni código.')
            : installed === false
              ? t('Los formularios, informes, macros y módulos solo se pueden traer en un equipo con Access instalado (aplicación de escritorio).')
              : ''}
        </p>
      )}
      {arg?.objectsBusy && <Spinner size="tiny" label={t('Access está leyendo los objetos…')} />}
      {arg?.objectsError && <p role="alert">{t('No se pudieron traer los objetos: {error}', { error: arg.objectsError })}</p>}
      {left.length > 0 && (
        <>
          <strong>{t('No se trajeron')}</strong>
          <ul aria-label={t('No se trajeron')} style={list}>
            {left.map((l) => (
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
