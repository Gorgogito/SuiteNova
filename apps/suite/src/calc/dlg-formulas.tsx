import { Button, Checkbox, Input, Radio, RadioGroup } from '@fluentui/react-components';
import { cellKey, evalFrom, evalRestart, evalStep, evalStepInto, evalView, formatA1, localizedFunctionName, type EvalState } from '@suitenova/calc-engine';
import { t } from '@suitenova/core-ui';
import { CHECK_KINDS, neighbourFormula, scanSheet, type CheckIssue, type CheckKind } from './errcheck';
import { useState } from 'react';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';

export function CalcOptionsDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const o = d.wb.calc;
  const [mode, setMode] = useState<'auto' | 'manual' | 'autoNoTable'>(o.mode);
  const [iterate, setIterate] = useState(o.iterate);
  const [r1c1, setR1c1] = useState(!!o.r1c1);
  const [count, setCount] = useState(String(o.maxIterations));
  const [change, setChange] = useState(String(o.maxChange));
  const [error, setError] = useState('');
  const go = () => {
    const n = Number(count);
    const c = Number(change.replace(',', '.'));
    if (!Number.isInteger(n) || n < 1 || n > 32767) return setError(t('Las iteraciones deben ser un número entero de 1 a 32767.'));
    if (!Number.isFinite(c) || c <= 0) return setError(t('El cambio máximo debe ser un número mayor que 0.'));
    d.wb.calc = { mode, iterate, maxIterations: n, maxChange: c, ...(r1c1 ? { r1c1: true } : {}) };
    d.dirty = true;
    d.wb.recalcAll();
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Opciones de cálculo')} onClose={onClose} width={480} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend>{t('Cálculo del libro')}</legend>
        <RadioGroup value={mode} onChange={(_e, v) => setMode(v.value as typeof mode)}>
          <Radio value="auto" label={t('Automático')} />
          <Radio value="autoNoTable" label={t('Automático excepto para tablas de datos')} />
          <Radio value="manual" label={t('Manual')} />
        </RadioGroup>
      </fieldset>
      <fieldset style={{ border: 'none', padding: 0, margin: '12px 0 0' }}>
        <legend>{t('Cálculo iterativo')}</legend>
        <Checkbox checked={iterate} onChange={(_e, v) => setIterate(!!v.checked)} label={t('Habilitar cálculo iterativo')} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 8, alignItems: 'center', marginTop: 8 }}>
          <label htmlFor="calc-it-n">{t('Número máximo de iteraciones')}</label>
          <Input id="calc-it-n" value={count} disabled={!iterate} onChange={(_e, v) => setCount(v.value)} />
          <label htmlFor="calc-it-c">{t('Cambio máximo')}</label>
          <Input id="calc-it-c" value={change} disabled={!iterate} onChange={(_e, v) => setChange(v.value)} />
        </div>
      </fieldset>
      <fieldset style={{ border: 'none', padding: 0, margin: '12px 0 0' }}>
        <legend>{t('Trabajar con fórmulas')}</legend>
        <Checkbox checked={r1c1} onChange={(_e, v) => setR1c1(!!v.checked)} label={t(d.locale === 'es' ? 'Estilo de referencia F1C1' : 'Estilo de referencia R1C1')} />
      </fieldset>
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------- Evaluate formula
export function EvaluateDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const a = d.sel.active;
  const cell = d.sheet.cells.get(cellKey(a.row, a.col));
  const start = (): EvalState | null => (cell?.formula ? evalFrom(d.activeSheetId, a.row, a.col, cell.formula.ast) : null);
  const [st, setSt] = useState<EvalState | null>(start);
  // «Entrar en» stacks the formula of the cell being looked into over the one it came from
  const [parents, setParents] = useState<EvalState[]>([]);
  const into = st ? evalStepInto(d.wb, st) : null;
  const opts = d.locale === 'es' ? { sep: ';', dec: ',', fn: (n: string) => localizedFunctionName(n, 'es'), bool: ['VERDADERO', 'FALSO'] as [string, string] } : {};
  const view = st ? evalView(st, opts) : null;
  return (
    <Modal title={t('Evaluar fórmula')} onClose={onClose} width={560} actions={
      <>
        <Button disabled={!into} onClick={() => { if (st && into) { setParents([...parents, st]); setSt(into); } }}>{t('Entrar en')}</Button>
        <Button disabled={parents.length === 0} onClick={() => { setSt(parents.at(-1)!); setParents(parents.slice(0, -1)); }}>{t('Salir de')}</Button>
        <Button disabled={!st} onClick={() => st && setSt(evalRestart(st))}>{t('Reiniciar')}</Button>
        <Button appearance="primary" disabled={!st || !!view?.done} onClick={() => st && setSt(evalStep(d.wb, st))}>{t('Evaluar')}</Button>
        <Button onClick={onClose}>{t('Cerrar')}</Button>
      </>
    }>
      {!view ? (
        <p>{t('La celda activa no contiene una fórmula.')}</p>
      ) : (
        <>
          <p style={{ margin: '0 0 4px' }}>{t('Referencia')}: <b>{st ? `${st.sheetId === d.activeSheetId ? '' : (d.wb.sheets.find((x) => x.id === st.sheetId)?.name ?? '') + '!'}${formatA1(st.row, st.col)}` : formatA1(a.row, a.col)}</b></p>
          <p style={{ margin: '0 0 4px' }}>{view.done ? t('Resultado') : t('Evaluación')}:</p>
          <pre data-testid="eval-text" style={{ border: '1px solid var(--colorNeutralStroke1)', padding: 8, margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'Consolas, monospace' }}>
            {'='}
            {view.done ? view.text : (<>{view.text.slice(0, view.from)}<u style={{ textDecorationThickness: 2 }}>{view.text.slice(view.from, view.to)}</u>{view.text.slice(view.to)}</>)}
          </pre>
          {!view.done && <p style={{ color: 'var(--colorNeutralForeground3)' }}>{t('Pulsa Evaluar para sustituir la parte subrayada por su valor.')}</p>}
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------- Error checking
export const CHECK_TEXT: Record<CheckKind, { title: string; help: string }> = {
  error: { title: 'Error en la celda {cell}', help: 'La fórmula da un error. Revisa las celdas que usa o la sintaxis.' },
  textNumber: { title: 'Número con formato de texto en la celda {cell}', help: 'La celda contiene un número guardado como texto: no se suma ni se ordena como número.' },
  inconsistent: { title: 'Fórmula incoherente en la celda {cell}', help: 'La fórmula no coincide con el patrón de las fórmulas de alrededor.' },
  omitsAdjacent: { title: 'La fórmula de la celda {cell} omite celdas adyacentes', help: 'La fórmula no incluye números que están junto al rango que usa.' },
  unlocked: { title: 'Fórmula desbloqueada en la celda {cell}', help: 'La celda contiene una fórmula y no está bloqueada: se podrá cambiar al proteger la hoja.' },
};

/** What «Convertir en número», «Copiar fórmula…» and «Bloquear la celda» do. */
export function fixLabelOf(kind: CheckKind): string | null {
  return kind === 'textNumber' ? 'Convertir en número' : kind === 'inconsistent' ? 'Copiar fórmula de arriba' : kind === 'unlocked' ? 'Bloquear la celda' : null;
}

export function fixIssue(d: CalcUI['doc'], cur: CheckIssue): void {
  if (cur.kind === 'textNumber') {
    const v = String(d.sheet.cells.get(cellKey(cur.row, cur.col))?.value ?? '');
    d.setCellsText([{ sheetId: cur.sheetId, row: cur.row, col: cur.col, text: v.trim() }]);
  } else if (cur.kind === 'inconsistent') {
    const f = neighbourFormula(d.sheet, cur.row, cur.col);
    if (f) d.setCellsText([{ sheetId: cur.sheetId, row: cur.row, col: cur.col, text: f }]);
  } else if (cur.kind === 'unlocked') d.applyStyle({ locked: true }, 'Bloquear celda');
}

export function CheckOptionsDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [on, setOn] = useState<Set<CheckKind>>(new Set(d.checkRules));
  const [reset, setReset] = useState(false);
  return (
    <Modal title={t('Opciones de comprobación de errores')} onClose={onClose} width={520} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={() => { d.checkRules = on; if (reset) d.resetIgnored(); d.touch(); onClose(); focusGridSoon(); }}>{t('Aceptar')}</Button></>}>
      <p>{t('Reglas de comprobación de errores')}</p>
      {CHECK_KINDS.map((k) => (
        <div key={k}><Checkbox checked={on.has(k)} onChange={(_e, v) => setOn((cur) => { const n = new Set(cur); if (v.checked) n.add(k); else n.delete(k); return n; })} label={t(RULE_LABEL[k])} /></div>
      ))}
      <div style={{ marginTop: 8 }}><Checkbox checked={reset} onChange={(_e, v) => setReset(!!v.checked)} label={t('Restablecer los errores omitidos')} /></div>
    </Modal>
  );
}

const RULE_LABEL: Record<CheckKind, string> = {
  error: 'Celdas que contienen fórmulas que dan un error',
  textNumber: 'Números con formato de texto o precedidos por un apóstrofo',
  inconsistent: 'Fórmulas incoherentes con las fórmulas adyacentes',
  omitsAdjacent: 'Fórmulas que omiten celdas en una región',
  unlocked: 'Celdas desbloqueadas que contienen fórmulas',
};

export function ErrorCheckDialog({ ui, onClose, onEvaluate }: { ui: CalcUI; onClose: () => void; onEvaluate: () => void }) {
  const d = ui.doc;
  const rules = d.checkRules;
  const [list, setList] = useState<CheckIssue[]>(() => scanSheet(d.wb, d.sheet, rules, d.ignoredChecks));
  const [i, setI] = useState(0);
  const cur = list[Math.min(i, list.length - 1)];
  const go = (n: number) => {
    const next = ((n % list.length) + list.length) % list.length;
    setI(next);
    const it = list[next]!;
    d.selectCell(it.row, it.col);
  };
  const refresh = () => {
    const fresh = scanSheet(d.wb, d.sheet, rules, d.ignoredChecks);
    setList(fresh);
    setI((k) => Math.min(k, Math.max(0, fresh.length - 1)));
    if (fresh[Math.min(i, fresh.length - 1)]) d.selectCell(fresh[Math.min(i, fresh.length - 1)]!.row, fresh[Math.min(i, fresh.length - 1)]!.col);
  };
  if (cur && (d.sel.active.row !== cur.row || d.sel.active.col !== cur.col) && i === 0 && list.length) setTimeout(() => d.selectCell(cur.row, cur.col), 0);
  const cell = cur ? formatA1(cur.row, cur.col) : '';
  const text = cur ? CHECK_TEXT[cur.kind] : null;
  const fix = () => {
    if (!cur) return;
    fixIssue(d, cur);
    refresh();
  };
  const fixLabel = cur ? fixLabelOf(cur.kind) : null;
  return (
    <Modal title={t('Comprobación de errores')} onClose={onClose} width={560} actions={
      <>
        <Button disabled={list.length < 2} onClick={() => go(i - 1)}>{t('Anterior')}</Button>
        <Button disabled={list.length < 2} onClick={() => go(i + 1)}>{t('Siguiente')}</Button>
        <Button onClick={onClose}>{t('Cerrar')}</Button>
      </>
    }>
      {!cur || !text ? (
        <p>{t('Se completó la comprobación de errores de la hoja.')}</p>
      ) : (
        <>
          <p><b>{t(text.title, { cell })}</b></p>
          <p>{d.editText(cur.sheetId, cur.row, cur.col)}</p>
          <p style={{ color: 'var(--colorNeutralForeground3)' }}>{t(text.help)}</p>
          <p style={{ color: 'var(--colorNeutralForeground3)' }}>{t('{n} de {total}', { n: Math.min(i, list.length - 1) + 1, total: list.length })}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
            {fixLabel && <Button onClick={fix}>{t(fixLabel)}</Button>}
            {d.sheet.cells.get(cellKey(cur.row, cur.col))?.formula && <Button onClick={() => { d.selectCell(cur.row, cur.col); onClose(); onEvaluate(); }}>{t('Mostrar pasos de cálculo')}</Button>}
            <Button onClick={() => { d.ignoreCheck(cur.sheetId, cur.row, cur.col, cur.kind); refresh(); }}>{t('Omitir error')}</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------- Watch window
export function WatchPanel({ ui }: { ui: CalcUI }) {
  const d = ui.doc;
  return (
    <aside className="calc-pane" aria-label={t('Ventana Inspección')} style={{ width: 380 }}>
      <header>
        <b>{t('Ventana Inspección')}</b>
        <button type="button" className="calc-pane__x" aria-label={t('Cerrar el panel')} onClick={() => ((d.watchOpen = false), d.touch())}>×</button>
      </header>
      <div style={{ padding: '6px 10px', display: 'flex', gap: 6 }}>
        <Button size="small" onClick={() => d.addWatch()}>{t('Agregar inspección')}</Button>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>{[t('Hoja'), t('Celda'), t('Valor'), t('Fórmula')].map((h) => <th key={h} style={{ textAlign: 'left', padding: '2px 8px', borderBottom: '1px solid var(--colorNeutralStroke2)' }}>{h}</th>)}<th /></tr>
        </thead>
        <tbody>
          {d.watches.map((w, i) => {
            const sheet = d.wb.sheets.find((s) => s.id === w.sheetId);
            if (!sheet) return null;
            const c = sheet.cells.get(cellKey(w.row, w.col));
            return (
              <tr key={`${w.sheetId}:${w.row}:${w.col}`} style={{ cursor: 'pointer' }} onClick={() => { d.activateSheet(w.sheetId); d.selectCell(w.row, w.col); }}>
                <td style={{ padding: '2px 8px' }}>{sheet.name}</td>
                <td style={{ padding: '2px 8px' }}>{formatA1(w.row, w.col)}</td>
                <td style={{ padding: '2px 8px' }}>{d.display(w.sheetId, w.row, w.col).text}</td>
                <td style={{ padding: '2px 8px' }}>{c?.formula ? d.editText(w.sheetId, w.row, w.col) : ''}</td>
                <td><button type="button" className="calc-pane__x" aria-label={t('Eliminar inspección')} onClick={(e) => { e.stopPropagation(); d.removeWatch(i); }}>×</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {d.watches.length === 0 && <p className="calc-pane__hint">{t('Selecciona una celda y pulsa «Agregar inspección» para seguir su valor desde cualquier hoja.')}</p>}
    </aside>
  );
}
