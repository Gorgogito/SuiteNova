import { Button, Checkbox, Input, Select } from '@fluentui/react-components';
import { formatA1 } from '@suitenova/calc-engine';
import { t } from '@suitenova/core-ui';
import { Fragment, useState } from 'react';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';
import { CONSOLIDATE_FUNCTIONS, type ConsolidateFn } from './whatif';

const err = (m: string) => <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{m}</p>;
const grid = { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 8, alignItems: 'center', margin: '8px 0' } as const;

export function GoalSeekDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [set, setSet] = useState(formatA1(d.sel.active.row, d.sel.active.col));
  const [goal, setGoal] = useState('');
  const [change, setChange] = useState('');
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState(false);
  const go = () => {
    const g = Number(goal.replace(',', '.'));
    if (goal.trim() === '' || !Number.isFinite(g)) return setMsg(t('El valor que se busca debe ser un número.'));
    const r = d.goalSeek(set, g, change);
    setOk(r.ok);
    setMsg(r.ok ? `${r.message} ${t('Valor actual: {v}', { v: r.fx! })} · ${change.toUpperCase()} = ${r.x}` : r.message);
    if (r.ok) focusGridSoon();
  };
  return (
    <Modal title={t('Buscar objetivo')} onClose={onClose} width={440} actions={<><Button onClick={onClose}>{ok ? t('Cerrar') : t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <div style={grid}>
        <label htmlFor="gs-set">{t('Definir la celda')}</label>
        <Input id="gs-set" value={set} onChange={(_e, v) => setSet(v.value)} />
        <label htmlFor="gs-goal">{t('Con el valor')}</label>
        <Input id="gs-goal" value={goal} onChange={(_e, v) => setGoal(v.value)} />
        <label htmlFor="gs-change">{t('Para cambiar la celda')}</label>
        <Input id="gs-change" value={change} onChange={(_e, v) => setChange(v.value)} />
      </div>
      {msg && (ok ? <p role="status" data-testid="gs-result">{msg}</p> : err(msg))}
    </Modal>
  );
}

export function ConsolidateDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [fn, setFn] = useState<ConsolidateFn>('SUM');
  const [refs, setRefs] = useState<string[]>([]);
  const [ref, setRef] = useState('');
  const [top, setTop] = useState(false);
  const [left, setLeft] = useState(false);
  const [dest, setDest] = useState(formatA1(d.sel.active.row, d.sel.active.col));
  const [msg, setMsg] = useState('');
  const add = () => {
    if (!d.resolveRange(ref)) return setMsg(t('La referencia «{ref}» no es válida.', { ref }));
    setRefs([...refs, ref.trim()]);
    setRef('');
    setMsg('');
  };
  const go = () => {
    const list = ref.trim() ? [...refs, ref.trim()] : refs;
    const e = d.consolidate(list, fn, { top, left }, dest);
    if (e) return setMsg(e);
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Consolidar')} onClose={onClose} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <div style={grid}>
        <label htmlFor="co-fn">{t('Función')}</label>
        <Select id="co-fn" value={fn} onChange={(_e, v) => setFn(v.value as ConsolidateFn)}>{CONSOLIDATE_FUNCTIONS.map((f) => <option key={f.fn} value={f.fn}>{t(f.label)}</option>)}</Select>
        <label htmlFor="co-ref">{t('Referencia')}</label>
        <span style={{ display: 'flex', gap: 4 }}><Input id="co-ref" style={{ flex: 1 }} value={ref} onChange={(_e, v) => setRef(v.value)} /><Button onClick={add}>{t('Agregar')}</Button></span>
        <label htmlFor="co-dest">{t('Destino')}</label>
        <Input id="co-dest" style={{ width: 110 }} value={dest} onChange={(_e, v) => setDest(v.value)} />
      </div>
      <ul aria-label={t('Todas las referencias')} style={{ margin: '4px 0', paddingLeft: 18, maxHeight: 90, overflow: 'auto' }}>
        {refs.map((r, i) => <li key={i}>{r} <Button size="small" appearance="subtle" aria-label={t('Eliminar {ref}', { ref: r })} onClick={() => setRefs(refs.filter((_x, j) => j !== i))}>✕</Button></li>)}
      </ul>
      <fieldset style={{ border: '1px solid var(--colorNeutralStroke2)' }}>
        <legend>{t('Usar rótulos en')}</legend>
        <Checkbox checked={top} onChange={(_e, v) => setTop(!!v.checked)} label={t('Fila superior')} />
        <Checkbox checked={left} onChange={(_e, v) => setLeft(!!v.checked)} label={t('Columna izquierda')} />
      </fieldset>
      {msg && err(msg)}
    </Modal>
  );
}

export function ForecastDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const r = d.activeRange;
  const [values, setValues] = useState(r.c1 !== r.c2 ? `${formatA1(r.r1, r.c2)}:${formatA1(r.r2, r.c2)}` : `${formatA1(r.r1, r.c1)}:${formatA1(r.r2, r.c2)}`);
  const [times, setTimes] = useState(r.c1 !== r.c2 ? `${formatA1(r.r1, r.c1)}:${formatA1(r.r2, r.c1)}` : '');
  const [periods, setPeriods] = useState('6');
  const [conf, setConf] = useState('95');
  const [msg, setMsg] = useState('');
  const go = () => {
    const e = d.forecastSheet(values, times, Number(periods), Number(conf.replace(',', '.')) / 100);
    if (e) return setMsg(e);
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Crear hoja de previsión')} onClose={onClose} width={460} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Crear')}</Button></>}>
      <p style={{ margin: 0 }}>{t('Previsión lineal sobre una serie histórica.')}</p>
      <div style={grid}>
        <label htmlFor="fc-values">{t('Rango de valores')}</label>
        <Input id="fc-values" value={values} onChange={(_e, v) => setValues(v.value)} />
        <label htmlFor="fc-times">{t('Rango de la escala de tiempo (opcional)')}</label>
        <Input id="fc-times" value={times} onChange={(_e, v) => setTimes(v.value)} />
        <label htmlFor="fc-periods">{t('Periodos a prever')}</label>
        <Input id="fc-periods" style={{ width: 90 }} value={periods} onChange={(_e, v) => setPeriods(v.value)} />
        <label htmlFor="fc-conf">{t('Intervalo de confianza (%)')}</label>
        <Input id="fc-conf" style={{ width: 90 }} value={conf} onChange={(_e, v) => setConf(v.value)} />
      </div>
      {msg && err(msg)}
    </Modal>
  );
}

export function DataTableDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [rowIn, setRowIn] = useState('');
  const [colIn, setColIn] = useState('');
  const [msg, setMsg] = useState('');
  const go = () => {
    const e = d.createDataTable(d.activeRange, rowIn, colIn);
    if (e) return setMsg(e);
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Tabla de datos')} onClose={onClose} width={440} actions={<>{d.sheet.dataTables?.some((x) => d.activeRange.r1 <= x.ref.r2 && d.activeRange.r2 >= x.ref.r1 && d.activeRange.c1 <= x.ref.c2 && d.activeRange.c2 >= x.ref.c1) && <Button onClick={() => { d.removeDataTable(); onClose(); focusGridSoon(); }}>{t('Quitar tabla')}</Button>}<Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <p style={{ margin: 0 }}>{t('Selecciona antes el bloque completo: la fila de valores, la columna de valores y las fórmulas.')}</p>
      <div style={grid}>
        <label htmlFor="dt-row">{t('Celda de entrada (fila)')}</label>
        <Input id="dt-row" value={rowIn} onChange={(_e, v) => setRowIn(v.value)} />
        <label htmlFor="dt-col">{t('Celda de entrada (columna)')}</label>
        <Input id="dt-col" value={colIn} onChange={(_e, v) => setColIn(v.value)} />
      </div>
      {msg && err(msg)}
    </Modal>
  );
}

export function ScenarioDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [, bump] = useState(0);
  const list = d.sheet.scenarios ?? [];
  const [sel, setSel] = useState(0);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [cells, setCells] = useState('');
  const [comment, setComment] = useState('');
  const [values, setValues] = useState<string[] | null>(null);
  const [results, setResults] = useState('');
  const [msg, setMsg] = useState('');
  const refresh = () => bump((n) => n + 1);
  const next = () => {
    if (!name.trim()) return setMsg(t('Escribe un nombre para el escenario.'));
    const cs = d.cellsOfListPublic(cells);
    if (!cs?.length) return setMsg(t('Indica las celdas cambiantes de esta hoja, por ejemplo B1:B3.'));
    setValues(cs.map((c) => d.editText(d.activeSheetId, c.row, c.col)));
    setMsg('');
  };
  const save = () => {
    const e = d.addScenario(name, cells, comment, values ?? undefined);
    if (e) return setMsg(e);
    setAdding(false);
    setValues(null);
    setName('');
    setCells('');
    setComment('');
    setMsg('');
    setSel(Math.max(0, (d.sheet.scenarios?.length ?? 1) - 1));
    refresh();
  };
  const cur = list[sel];
  if (adding) {
    const cs = values ? d.cellsOfListPublic(cells) ?? [] : [];
    return (
      <Modal title={values ? t('Valores del escenario') : t('Agregar escenario')} onClose={onClose} width={440} actions={<><Button onClick={() => { setAdding(false); setValues(null); setMsg(''); }}>{t('Atrás')}</Button>{values ? <Button appearance="primary" onClick={save}>{t('Aceptar')}</Button> : <Button appearance="primary" onClick={next}>{t('Siguiente')}</Button>}</>}>
        {!values ? (
          <div style={grid}>
            <label htmlFor="sc-name">{t('Nombre del escenario')}</label>
            <Input id="sc-name" value={name} onChange={(_e, v) => setName(v.value)} />
            <label htmlFor="sc-cells">{t('Celdas cambiantes')}</label>
            <Input id="sc-cells" value={cells} onChange={(_e, v) => setCells(v.value)} />
            <label htmlFor="sc-comment">{t('Comentario')}</label>
            <Input id="sc-comment" value={comment} onChange={(_e, v) => setComment(v.value)} />
          </div>
        ) : (
          <div style={{ ...grid, maxHeight: 240, overflow: 'auto' }}>
            {cs.map((c, i) => (
              <Fragment key={i}>
                <label htmlFor={`sc-v${i}`}>{formatA1(c.row, c.col)}</label>
                <Input id={`sc-v${i}`} value={values[i] ?? ''} onChange={(_e, v) => setValues(values.map((x, j) => (j === i ? v.value : x)))} />
              </Fragment>
            ))}
          </div>
        )}
        {msg && err(msg)}
      </Modal>
    );
  }
  return (
    <Modal title={t('Administrador de escenarios')} onClose={onClose} width={500} actions={<><Button onClick={onClose}>{t('Cerrar')}</Button></>}>
      <label htmlFor="sc-list">{t('Escenarios')}</label>
      <Select id="sc-list" size="large" value={String(sel)} onChange={(_e, v) => setSel(Number(v.value))} multiple={false}>
        {list.length === 0 && <option value="0">{t('(ninguno)')}</option>}
        {list.map((x, i) => <option key={i} value={i}>{x.name}</option>)}
      </Select>
      {cur && <p style={{ margin: '4px 0' }}>{t('Celdas cambiantes:')} {cur.cells.map((c) => formatA1(c.row, c.col)).join(', ')}{cur.comment ? ` · ${cur.comment}` : ''}</p>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>
        <Button onClick={() => setAdding(true)}>{t('Agregar…')}</Button>
        <Button disabled={!cur} onClick={() => { const e = d.showScenario(sel); setMsg(e ?? ''); }}>{t('Mostrar')}</Button>
        <Button disabled={!cur} onClick={() => { d.deleteScenario(sel); setSel(0); refresh(); }}>{t('Eliminar')}</Button>
      </div>
      <div style={grid}>
        <label htmlFor="sc-results">{t('Celdas de resultado del resumen')}</label>
        <span style={{ display: 'flex', gap: 4 }}>
          <Input id="sc-results" style={{ flex: 1 }} value={results} onChange={(_e, v) => setResults(v.value)} />
          <Button disabled={!list.length} onClick={() => { const e = d.scenarioSummary(results); if (e) setMsg(e); else { onClose(); focusGridSoon(); } }}>{t('Resumen')}</Button>
        </span>
      </div>
      {msg && err(msg)}
    </Modal>
  );
}
