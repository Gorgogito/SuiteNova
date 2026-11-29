import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import {
  ROLES, attachData, buildFromData, cleanTable, dataFieldNames, guessColumns, guessKind, unlinkData, updateFromData, type ColumnRole, type DataKind, type DataLink, type DataNote, type DataSheet,
} from '@suitenova/diagram-core';
import { useMemo, useState } from 'react';
import { Modal } from '../calc/modal';
import { pickAndRead } from '../fileio';
import { say } from './Templates';
import type { DiagramCtl } from './ctl';
import { DATA_FILTERS, readDataFile, type DataFile } from './data-read';

export type DataMode = 'new' | 'attach' | 'update';

const TITLES: Record<DataMode, string> = { new: 'Diagrama desde datos', attach: 'Vincular datos a las formas', update: 'Actualizar desde el archivo' };

const KINDS: [DataKind, string][] = [['org', 'Organigrama'], ['flow', 'Diagrama de flujo'], ['shapes', 'Una forma por fila']];

const ROLE_LABEL: Record<ColumnRole, string> = {
  key: 'Identificador de cada fila',
  text: 'Texto de la forma',
  title: 'Segunda línea',
  parent: 'Depende de',
  next: 'Pasos siguientes',
  label: 'Rótulos de las salidas',
  type: 'Tipo de forma',
  lane: 'Función (un carril cada una)',
};

const NEEDED: Record<DataKind, ColumnRole[]> = { org: ['key', 'parent', 'text'], flow: ['key', 'next', 'text'], shapes: ['key', 'text'], attach: ['key'] };

const SHAPES: [string, string][] = [['rect', 'Rectángulo'], ['roundRect', 'Rectángulo redondeado'], ['ellipse', 'Elipse'], ['process', 'Proceso'], ['netServer', 'Servidor'], ['orgPerson', 'Puesto con persona']];

export const noteText = (n: DataNote): string => t(n.text, n.values);

function Notes({ list }: { list: DataNote[] }) {
  if (!list.length) return null;
  return (
    <ul className="dg-notes" data-testid="data-notes">
      {list.map((n, i) => <li key={i}>{noteText(n)}</li>)}
    </ul>
  );
}

function Preview({ table }: { table: DataSheet }) {
  return (
    <div className="dg-preview" data-testid="data-preview">
      <table>
        <thead>
          <tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.slice(0, 5).map((r, i) => (
            <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Choosing a file and its sheet, and saying which column does what; also bringing a linked page up to date. */
export function DataDialog({ ctl, mode, onClose }: { ctl: DiagramCtl; mode: DataMode; onClose: () => void }) {
  const link = ctl.basePage.dataLink;
  const [file, setFile] = useState<DataFile | null>(null);
  const [sheet, setSheet] = useState(0);
  const [kind, setKind] = useState<DataKind>(mode === 'attach' ? 'attach' : 'org');
  const [columns, setColumns] = useState<Partial<Record<ColumnRole, string>>>({});
  const [stencil, setStencil] = useState('rect');
  const [match, setMatch] = useState('');
  const [keepMissing, setKeepMissing] = useState(false);
  const [relayout, setRelayout] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** What was said about the file once the drawing was made; the dialog stays to show it. */
  const [done, setDone] = useState<DataNote[] | null>(null);

  const read = useMemo(() => (file ? cleanTable(file.sheets[sheet]!.rows, say) : null), [file, sheet]);
  const table = read?.table ?? null;
  const fields = useMemo(() => dataFieldNames(ctl.diagram, ctl.pageId), [ctl, ctl.diagram, ctl.pageId]);

  const guess = (tb: DataSheet, k: DataKind) => setColumns(guessColumns(tb, k));
  const useSheet = (f: DataFile, index: number) => {
    setSheet(index);
    const tb = cleanTable(f.sheets[index]!.rows, say).table;
    const k = mode === 'attach' ? 'attach' : guessKind(tb);
    setKind(k);
    guess(tb, k);
  };
  const pick = async () => {
    setError('');
    const chosen = await pickAndRead(DATA_FILTERS.map((f) => ({ ...f, name: t(f.name) }))).catch(() => null);
    if (!chosen) return;
    setBusy(true);
    try {
      const f = await readDataFile(chosen.name, chosen.data);
      setFile(f);
      const before = mode === 'update' ? f.sheets.findIndex((s) => s.name === link?.sheet) : -1;
      useSheet(f, Math.max(0, before));
    } catch (e) {
      setFile(null);
      setError(t((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const wanted = (): DataLink => ({
    file: file!.name,
    ...(file!.sheets[sheet]!.name ? { sheet: file!.sheets[sheet]!.name } : {}),
    kind,
    ...Object.fromEntries(ROLES[kind].filter((r) => columns[r]).map((r) => [r, columns[r]!])),
    key: columns.key ?? table!.columns[0]!,
    ...(kind === 'shapes' ? { stencil } : {}),
    ...(kind === 'attach' && match ? { match } : {}),
    updated: new Date().toISOString(),
  });

  // what an update would do, before doing it
  const update = useMemo(() => {
    if (mode !== 'update' || !table || !link) return null;
    const asked = { ...ctl.basePage, dataLink: { ...link, file: file!.name, ...(file!.sheets[sheet]!.name ? { sheet: file!.sheets[sheet]!.name } : {}) } };
    const r = updateFromData(asked, table, { keepMissing, relayout, say });
    // a file that is refused leaves the page as it was given
    return { ...r, refused: r.page === asked };
  }, [mode, table, link, file, sheet, keepMissing, relayout, ctl]);
  const refused = !!update?.refused;

  const missing = mode !== 'update' && table ? NEEDED[kind].filter((r) => !columns[r]) : [];
  const ready = !!table && !busy && (mode === 'update' ? !refused : table.rows.length > 0 && !missing.length);

  const accept = () => {
    if (!table) return;
    const notes = [...(read?.notes ?? [])];
    if (mode === 'new') {
      const made = buildFromData(table, wanted(), say);
      ctl.addDataPage(made.page);
      notes.push(...made.notes);
    } else if (mode === 'attach') {
      const r = attachData(ctl.basePage, table, wanted());
      if (!r.report.changed) return setError(t('Ninguna forma se llama como las filas de esa columna.'));
      ctl.replacePage(r.page);
      ctl.say(t('{n} forma(s) quedaron vinculadas a su fila.', { n: r.report.changed }));
      notes.push(...r.notes);
    } else if (update) {
      ctl.replacePage(update.page);
      const { changed, added, removed } = update.report;
      ctl.say(t('Datos actualizados: {c} cambiadas, {a} nuevas, {r} quitadas.', { c: changed, a: added, r: removed }));
      notes.push(...update.notes);
    }
    if (notes.length) setDone(notes);
    else onClose();
  };

  const actions = done ? (
    <Button appearance="primary" onClick={onClose}>{t('Cerrar')}</Button>
  ) : (
    <>
      {mode === 'update' && (
        <Button
          onClick={() => {
            ctl.replacePage(unlinkData(ctl.basePage));
            ctl.say(t('La página ya no está vinculada a datos.'));
            onClose();
          }}
        >
          {t('Desvincular')}
        </Button>
      )}
      <Button appearance="primary" disabled={!ready} onClick={accept}>{t(mode === 'new' ? 'Crear' : mode === 'attach' ? 'Vincular' : 'Actualizar')}</Button>
      <Button onClick={onClose}>{t('Cancelar')}</Button>
    </>
  );

  return (
    <Modal title={t(TITLES[mode])} width={640} onClose={onClose} actions={actions}>
      {done ? (
        <Notes list={done} />
      ) : (
        <div data-testid="data-dialog">
          {mode === 'update' && link && (
            <p className="dg-side__hint">
              {t('Esta página se hizo con «{file}» (leído el {date}). Elige el archivo para comparar.', { file: link.sheet ? `${link.file} · ${link.sheet}` : link.file, date: new Date(link.updated).toLocaleString() })}
            </p>
          )}
          {mode === 'attach' && <p className="dg-side__hint">{t('Los datos de cada fila se añaden a la forma de esta página que se llame como ella.')}</p>}
          <div className="dg-datafile">
            <Button onClick={() => void pick()} disabled={busy}>{t('Elegir archivo…')}</Button>
            <span>{file ? file.name : t('Un libro .xlsx o un texto .csv; la primera fila nombra las columnas.')}</span>
          </div>
          {error && <p className="dg-error" role="alert">{error}</p>}
          {file && table && (
            <>
              <div className="dg-form">
                {file.sheets.length > 1 && (
                  <>
                    <label htmlFor="dg-data-sheet">{t('Hoja')}</label>
                    <select id="dg-data-sheet" className="nv-select" value={sheet} onChange={(e) => useSheet(file, Number(e.target.value))}>
                      {file.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
                    </select>
                  </>
                )}
                {mode === 'new' && (
                  <>
                    <label htmlFor="dg-data-kind">{t('Qué dibujar')}</label>
                    <select
                      id="dg-data-kind"
                      className="nv-select"
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value as DataKind);
                        guess(table, e.target.value as DataKind);
                      }}
                    >
                      {KINDS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
                    </select>
                  </>
                )}
                {mode !== 'update' &&
                  ROLES[kind].map((role) => (
                    <div key={role} style={{ display: 'contents' }}>
                      <label htmlFor={`dg-data-${role}`}>{t(ROLE_LABEL[role])}</label>
                      <select id={`dg-data-${role}`} className="nv-select" value={columns[role] ?? ''} onChange={(e) => setColumns((c) => ({ ...c, [role]: e.target.value || undefined }))}>
                        {(!NEEDED[kind].includes(role) || !columns[role]) && <option value="">{t('(ninguna)')}</option>}
                        {table.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  ))}
                {mode === 'new' && kind === 'shapes' && (
                  <>
                    <label htmlFor="dg-data-stencil">{t('Forma para las filas sin tipo')}</label>
                    <select id="dg-data-stencil" className="nv-select" value={stencil} onChange={(e) => setStencil(e.target.value)}>
                      {SHAPES.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
                    </select>
                  </>
                )}
                {mode === 'attach' && (
                  <>
                    <label htmlFor="dg-data-match">{t('Comparar con')}</label>
                    <select id="dg-data-match" className="nv-select" value={match} onChange={(e) => setMatch(e.target.value)}>
                      <option value="">{t('El texto de la forma')}</option>
                      {fields.map((f) => <option key={f} value={f}>{t('El dato «{name}»', { name: f })}</option>)}
                    </select>
                  </>
                )}
              </div>
              {mode === 'update' && update && (
                <>
                  {!refused && (
                    <p data-testid="data-summary">
                      <strong>{t('Formas que cambian: {c} · nuevas: {a} · que se quitan: {r}', { c: update.report.changed, a: update.report.added, r: update.report.removed })}</strong>
                      {update.report.kept > 0 && ` · ${t('sin fila, se conservan: {n}', { n: update.report.kept })}`}
                    </p>
                  )}
                  {link && link.kind !== 'attach' && (
                    <>
                      <label className="dg-check">
                        <input type="checkbox" checked={keepMissing} onChange={(e) => setKeepMissing(e.target.checked)} />
                        {t('Conservar las formas cuyas filas ya no están')}
                      </label>
                      {!(link.kind === 'flow' && link.lane) && (
                        <label className="dg-check">
                          <input type="checkbox" checked={relayout} onChange={(e) => setRelayout(e.target.checked)} />
                          {t('Volver a colocar todas las formas')}
                        </label>
                      )}
                    </>
                  )}
                  <Notes list={update.notes} />
                </>
              )}
              {mode !== 'update' && <Notes list={read?.notes ?? []} />}
              <p className="dg-side__hint">{t('{n} fila(s).', { n: table.rows.length })}</p>
              <Preview table={table} />
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
