import { Button } from '@fluentui/react-components';
import { TEMPLATES, applyTemplate, deleteImportSpec, getStartup, listImportSpecs, setStartup, templateConflicts, validateImportSpec, validateStartup, type StartupOptions } from '@suitenova/base-core';
import { t } from '@suitenova/core-ui';
import { useState } from 'react';
import { pickAndRead, readPath } from '../fileio';
import type { BaseCtl } from './ctl';
import { Dlg } from './dlg-sheet';
import { runImportSpec } from './import-run';

const close = (ctl: BaseCtl) => {
  ctl.xDialog = null;
  ctl.touch();
};

/** «Nuevo desde plantilla»: tables, forms, reports and queries ready made, built in the open database. */
export function TemplateDialog({ ctl }: { ctl: BaseCtl }) {
  const db = ctl.db!;
  const [id, setId] = useState(TEMPLATES[0]!.id);
  const [sample, setSample] = useState(true);
  const [msg, setMsg] = useState('');
  const tpl = TEMPLATES.find((x) => x.id === id)!;
  const clash = templateConflicts(db, tpl);
  const make = () => {
    try {
      const r = applyTemplate(db, id, { sample });
      ctl.dirty = true;
      db.dirty = true;
      close(ctl);
      ctl.runStartup();
      void r;
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <Dlg
      title={t('Nuevo desde plantilla')}
      onClose={() => close(ctl)}
      actions={
        <>
          <Button onClick={() => close(ctl)}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!!clash.length} onClick={make}>
            {t('Crear la base de datos')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <div role="radiogroup" aria-label={t('Plantillas')} style={{ display: 'grid', gap: 6 }}>
          {TEMPLATES.map((x) => (
            <label key={x.id} className="bs-check" style={{ alignItems: 'flex-start' }}>
              <input type="radio" name="tpl" checked={id === x.id} onChange={() => (setId(x.id), setMsg(''))} />
              <span>
                <b>{t(x.name)}</b>
                <br />
                <span className="bs-hint">{t(x.description)}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="bs-note">
          {t('Contiene')}: {(tpl.ddl.match(/CREATE TABLE (\w+)/g) ?? []).map((s) => s.slice(13)).join(', ')} · {tpl.forms.length + 1} {t('formularios')} · {tpl.reports.length} {t('informes')} · {tpl.queries.length} {t('consultas')}
        </p>
        <label className="bs-check">
          <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /> {t('Con registros de ejemplo')}
        </label>
        <p className="bs-note">{t('Se crea en la base de datos abierta y se abre su formulario de inicio. Para una base de datos aparte use antes «Base de datos nueva».')}</p>
        {clash.length > 0 && (
          <div className="bs-error" role="alert">
            {t('Ya existen {names}. Use una base de datos vacía o cambie esos nombres.', { names: clash.join(', ') })}
          </div>
        )}
        {msg && (
          <div className="bs-error" role="alert">
            {msg}
          </div>
        )}
      </div>
    </Dlg>
  );
}

/** «Opciones de la base de datos actual»: the form that opens first, the title, the navigation pane, and the AutoExec macro. */
export function StartupDialog({ ctl }: { ctl: BaseCtl }) {
  const db = ctl.db!;
  const [o, setO] = useState<StartupOptions>(getStartup(db));
  const problems = validateStartup(db, o);
  const save = () => {
    setStartup(db, o);
    ctl.dirty = true;
    db.dirty = true;
    close(ctl);
  };
  return (
    <Dlg
      title={t('Opciones de inicio')}
      onClose={() => close(ctl)}
      actions={
        <>
          <Button onClick={() => close(ctl)}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={save}>
            {t('Guardar')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <label className="bs-check">
          <input type="checkbox" checked={o.enabled !== false} onChange={(e) => setO({ ...o, enabled: e.target.checked })} /> {t('Ejecutar el inicio al abrir el archivo')}
        </label>
        <label>
          {t('Formulario de inicio')}
          <select aria-label={t('Formulario de inicio')} value={o.form ?? ''} onChange={(e) => setO({ ...o, form: e.target.value || undefined })}>
            <option value="">{t('(ninguno)')}</option>
            {db.objects('form').map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          {t('Título de la aplicación')}
          <input aria-label={t('Título de la aplicación')} value={o.title ?? ''} onChange={(e) => setO({ ...o, title: e.target.value })} />
        </label>
        <label className="bs-check">
          <input type="checkbox" checked={o.showNav !== false} onChange={(e) => setO({ ...o, showNav: e.target.checked })} /> {t('Mostrar el panel de navegación')}
        </label>
        <p className="bs-note">{t('Una macro llamada AutoExec se ejecuta al abrir el archivo, después de abrir el formulario de inicio; si el contenido activo está deshabilitado, se ejecuta cuando se habilita. F11 muestra u oculta el panel de navegación.')}</p>
        {problems.map((p) => (
          <div key={p} className="bs-error" role="alert">
            {p}
          </div>
        ))}
      </div>
    </Dlg>
  );
}

/** «Importaciones guardadas»: runs again the steps of an import that was saved. */
export function SavedImportsDialog({ ctl }: { ctl: BaseCtl }) {
  const db = ctl.db!;
  const [, bump] = useState(0);
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const list = listImportSpecs(db);
  const run = async (name: string) => {
    setMsg('');
    setOk('');
    const entry = list.find((x) => x.name === name)!;
    try {
      const probs = validateImportSpec(db, entry.spec);
      if (probs.length) throw new Error(probs.join(' '));
      let data: Uint8Array | null = null;
      if (entry.spec.source.kind === 'text' || entry.spec.source.kind === 'json' || entry.spec.source.kind === 'db') {
        if (entry.spec.source.path) {
          try {
            data = (await readPath(entry.spec.source.path)).data;
          } catch {
            data = null; // moved: ask for it again
          }
        }
        if (!data) {
          const f = await pickAndRead([{ name: entry.spec.source.file ?? 'Archivo', extensions: ['csv', 'tsv', 'txt', 'json', 'ndjson', 'sqlite', 'sqlite3', 'db'] }]);
          if (!f) return;
          data = f.data;
        }
      }
      const text = entry.spec.source.kind === 'paste' ? await navigator.clipboard.readText() : undefined;
      const r = runImportSpec(db, entry.spec, { data, text });
      db.saveObject('importspec', name, { ...entry.spec, last: new Date().toISOString() });
      ctl.touch();
      setOk(r);
      bump((n) => n + 1);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <Dlg title={t('Importaciones guardadas')} onClose={() => close(ctl)} actions={<Button onClick={() => close(ctl)}>{t('Cerrar')}</Button>}>
      <div className="bs-dlgform">
        {!list.length && <p className="bs-hint">{t('No hay importaciones guardadas. En «Importar datos» marque «Guardar los pasos de la importación».')}</p>}
        {list.map(({ name, spec }) => (
          <div key={name} className="bs-grouprow">
            <strong style={{ flex: 1 }}>{name}</strong>
            <span className="bs-hint">
              {spec.source.file ?? t(spec.source.kind === 'paste' ? 'Portapapeles' : 'Archivo')} → {spec.table || '…'} ({spec.mode === 'append' ? t('anexar') : t('tabla nueva')})
              {spec.last ? ` · ${new Date(spec.last).toLocaleString()}` : ''}
            </span>
            <button type="button" className="bs-btn" aria-label={t('Ejecutar {name}', { name })} onClick={() => void run(name)}>
              {t('Ejecutar')}
            </button>
            <button type="button" className="bs-btn" aria-label={t('Eliminar {name}', { name })} onClick={() => (deleteImportSpec(db, name), ctl.touch(), bump((n) => n + 1))}>
              ✕
            </button>
          </div>
        ))}
        {ok && <p role="status">{ok}</p>}
        {msg && (
          <div className="bs-error" role="alert">
            {msg}
          </div>
        )}
      </div>
    </Dlg>
  );
}
