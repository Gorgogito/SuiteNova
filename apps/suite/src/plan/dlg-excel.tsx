/** Bringing tasks and resources in from a spreadsheet: which sheet, which column is which and what to do with them. */
import { Button, DialogActions, DialogContent, DialogTitle } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { useMemo, useState } from 'react';
import { StickyDialog } from '../mail/StickyDialog';
import type { PlanCtl } from './ctl';
import { fieldsFor, guessColumns, guessSheet, importSheets, type ImportMode, type ImportPlan, type ImportResult, type Scope, type SheetChoice, type Source } from './excel';

const MODES: [ImportMode, string][] = [
  ['update', 'Actualizar este proyecto: cambiar lo que se editó y añadir las filas nuevas'],
  ['append', 'Añadir las tareas al final de este proyecto'],
  ['new', 'Crear un proyecto nuevo con el archivo'],
];
const SAMPLE_ROWS = 3;

export interface ImportRequest {
  source: Source;
  fileName: string;
}

const bare = (name: string) => name.replace(/\.[^.]+$/, '');

function Mapping({ ctl, source, scope, choice, onChange }: { ctl: PlanCtl; source: Source; scope: Scope; choice: SheetChoice | null; onChange: (c: SheetChoice | null) => void }) {
  const label = scope === 'tasks' ? 'Hoja de las tareas' : 'Hoja de los recursos';
  const sheet = choice ? source.sheets[choice.sheet] : null;
  const fields = fieldsFor(ctl.project, scope);
  return (
    <fieldset className="pl-fieldset">
      <legend>{t(scope === 'tasks' ? 'Tareas' : 'Recursos')}</legend>
      <label className="pl-inline">
        {t(label)}
        <select
          className="nv-select"
          aria-label={t(label)}
          value={choice?.sheet ?? -1}
          onChange={(e) => {
            const n = Number(e.target.value);
            onChange(n < 0 ? null : { sheet: n, columns: guessColumns(ctl.project, scope, source.sheets[n]!.header) });
          }}
        >
          <option value={-1}>{t('(no importar)')}</option>
          {source.sheets.map((s, i) => (
            <option key={i} value={i}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {sheet && choice && (
        <div className="pl-mapping">
          <table className="pl-usage" aria-label={t(scope === 'tasks' ? 'Columnas de las tareas' : 'Columnas de los recursos')}>
            <thead>
              <tr>
                <th>{t('Columna del archivo')}</th>
                <th>{t('Campo de Nova Plan')}</th>
                <th>{t('Primeras filas')}</th>
              </tr>
            </thead>
            <tbody>
              {sheet.header.map((h, c) => (
                <tr key={c}>
                  <td>{h || t('(columna {n})', { n: c + 1 })}</td>
                  <td>
                    <select
                      className="nv-select"
                      aria-label={t('Campo para {column}', { column: h || c + 1 })}
                      value={choice.columns[c] ?? ''}
                      onChange={(e) => {
                        const id = e.target.value || null;
                        // a field takes one column: choosing it here takes it away from the other
                        onChange({ ...choice, columns: choice.columns.map((x, k) => (k === c ? id : id && x === id ? null : x)) });
                      }}
                    >
                      <option value="">{t('(no importar)')}</option>
                      {fields.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.id.startsWith('custom:') ? f.label : t(f.label)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="pl-sample">
                    {sheet.rows
                      .slice(0, SAMPLE_ROWS)
                      .map((r) => r[c] ?? '')
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </fieldset>
  );
}

function ImportForm({ ctl, request, onDone, onClose }: { ctl: PlanCtl; request: ImportRequest; onDone: (r: ImportResult, mode: ImportMode) => void; onClose: () => void }) {
  const { source, fileName } = request;
  const choose = (scope: Scope): SheetChoice | null => {
    const n = guessSheet(source, scope);
    return n < 0 ? null : { sheet: n, columns: guessColumns(ctl.project, scope, source.sheets[n]!.header) };
  };
  const [tasks, setTasks] = useState<SheetChoice | null>(() => choose('tasks'));
  const [resources, setResources] = useState<SheetChoice | null>(() => choose('resources'));
  // a file that left from here, or an empty project, say what is most likely wanted
  const [mode, setMode] = useState<ImportMode>(() => (!ctl.project.tasks.length ? 'new' : source.base ? 'update' : 'append'));

  const plan: ImportPlan = { mode, tasks, resources, name: bare(fileName) };
  const nameless = !!tasks && !tasks.columns.includes('name');
  const nameless2 = !!resources && !resources.columns.includes('name');
  const result = useMemo(
    () => (nameless || nameless2 || (!tasks && !resources) ? null : importSheets(ctl.project, source, plan, t)),
    [tasks, resources, mode, source, ctl.project], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const problem = !tasks && !resources ? 'Elige al menos una hoja.' : nameless ? 'Indica qué columna tiene el nombre de la tarea.' : nameless2 ? 'Indica qué columna tiene el nombre del recurso.' : '';
  const nothing = result && !result.added && !result.updated && !result.resourcesAdded && !result.resourcesUpdated;

  return (
    <>
      <DialogTitle>{t('Importar desde Excel o CSV')}</DialogTitle>
      <DialogContent>
        <p className="pl-hint">{fileName}</p>
        <fieldset className="pl-fieldset">
          <legend>{t('Qué hacer')}</legend>
          {MODES.map(([id, label]) => (
            <label key={id} className="pl-check">
              <input type="radio" name="pl-import-mode" checked={mode === id} onChange={() => setMode(id)} /> {t(label)}
            </label>
          ))}
        </fieldset>
        <Mapping ctl={ctl} source={source} scope="tasks" choice={tasks} onChange={setTasks} />
        <Mapping ctl={ctl} source={source} scope="resources" choice={resources} onChange={setResources} />
        {problem && (
          <p role="alert" className="pl-error">
            {t(problem)}
          </p>
        )}
        {result && (
          <div role="status" className="pl-importsum">
            <p>
              {t('Tareas: {added} nuevas, {updated} cambiadas. Recursos: {radded} nuevos, {rupdated} cambiados.', { added: result.added, updated: result.updated, radded: result.resourcesAdded, rupdated: result.resourcesUpdated })}
              {result.missing > 0 && ` ${t('{n} tareas del proyecto no están en el archivo: se conservan.', { n: result.missing })}`}
            </p>
            {result.warnings.length > 0 && (
              <>
                <p>{t('No se pudo aplicar todo ({n}):', { n: result.warnings.length })}</p>
                <ul className="pl-warnings">
                  {result.warnings.slice(0, 30).map((w) => (
                    <li key={w}>{t(w)}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button
          appearance="primary"
          disabled={!result || !!nothing}
          onClick={() => {
            if (result) onDone(result, mode);
            onClose();
          }}
        >
          {t('Importar')}
        </Button>
      </DialogActions>
    </>
  );
}

export function ImportDialog({ ctl, request, onDone, onClose }: { ctl: PlanCtl; request: ImportRequest | null; onDone: (r: ImportResult, mode: ImportMode) => void; onClose: () => void }) {
  return (
    <StickyDialog open={!!request} onClose={onClose} width={820}>
      {request && <ImportForm key={request.fileName} ctl={ctl} request={request} onDone={onDone} onClose={onClose} />}
    </StickyDialog>
  );
}
