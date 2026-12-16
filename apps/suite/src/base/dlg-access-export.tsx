import { Button } from '@fluentui/react-components';
import { buildAccessExport, type AccessExport } from '@suitenova/base-core';
import { t } from '@suitenova/core-ui';
import { useMemo, useState } from 'react';
import { saveBytes } from '../fileio';
import type { BaseCtl } from './ctl';
import { Dlg } from './dlg-sheet';

interface Report {
  tables: number;
  rows: number;
  relations: number;
  queries: { name: string; ok: boolean; error: string }[];
  errors: string[];
}

/** «Exportar a Access»: creates a .accdb with the tables, data, relations and queries (the desktop app with Access installed). */
export function ExportAccessDialog({ ctl }: { ctl: BaseCtl }) {
  const db = ctl.db!;
  const spec = useMemo<AccessExport>(() => buildAccessExport(db), [db]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Report | null>(null);
  const [saved, setSaved] = useState('');
  const rows = spec.tables.reduce((n, x) => n + x.rows.length, 0);
  const close = () => {
    ctl.xDialog = null;
    ctl.touch();
  };
  const run = async () => {
    setBusy(true);
    setErr('');
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const buf = new Uint8Array(await invoke<ArrayBuffer>('access_export', { spec: JSON.stringify(spec) }));
      const n = new DataView(buf.buffer, buf.byteOffset).getUint32(0, true);
      const report = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n))) as Report;
      const file = await saveBytes((ctl.fileName ?? 'Base de datos1').replace(/\.[^.]+$/, '') + '.accdb', buf.subarray(4 + n), [{ name: 'Access', extensions: ['accdb'] }]);
      if (file) {
        setDone(report);
        setSaved(file.name);
      }
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const list = { margin: '4px 0 8px', paddingLeft: 18, maxHeight: 130, overflowY: 'auto' as const };
  return (
    <Dlg
      title={t('Exportar a Access')}
      onClose={close}
      actions={
        done ? (
          <Button appearance="primary" onClick={close}>
            {t('Aceptar')}
          </Button>
        ) : (
          <>
            <Button onClick={close}>{t('Cancelar')}</Button>
            <Button appearance="primary" disabled={busy || ctl.accessInstalled !== true} onClick={() => void run()}>
              {busy ? t('Creando el archivo…') : t('Exportar…')}
            </Button>
          </>
        )
      }
    >
      <div className="bs-dlgform">
        {!done && (
          <>
            <p>{t('Se crea un archivo .accdb nuevo con {n} tablas ({rows} registros), sus claves, índices y relaciones, y las consultas. La base de datos abierta no cambia.', { n: spec.tables.length, rows })}</p>
            <ul aria-label={t('Lo que no pasa íntegro')} style={list}>
              {spec.notes.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <p className="bs-note">{t('Usa el motor de Access instalado en este equipo; 100 000 registros tardan unos 40 segundos. Las consultas con una sintaxis que Access no entiende se avisan al terminar.')}</p>
          </>
        )}
        {done && (
          <>
            <p role="status">{t('Se creó «{name}»: {tables} tablas, {rows} registros, {rel} relaciones.', { name: saved, tables: done.tables, rows: done.rows, rel: done.relations })}</p>
            {done.queries.some((q) => !q.ok) && (
              <>
                <strong>{t('Consultas que Access no aceptó')}</strong>
                <ul aria-label={t('Consultas que Access no aceptó')} style={list}>
                  {done.queries.filter((q) => !q.ok).map((q) => (
                    <li key={q.name}>
                      {q.name}: {q.error}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {done.errors.length > 0 && (
              <>
                <strong>{t('Avisos')}</strong>
                <ul aria-label={t('Avisos')} style={list}>
                  {done.errors.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {err && (
          <div className="bs-error" role="alert">
            {err}
          </div>
        )}
      </div>
    </Dlg>
  );
}
