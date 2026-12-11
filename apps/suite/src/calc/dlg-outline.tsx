import { Button, Checkbox, Input, Radio, RadioGroup, Select } from '@fluentui/react-components';
import { cellKey, formatRect, normRect, parseA1, type Rect } from '@suitenova/calc-engine';
import { t } from '@suitenova/core-ui';
import { useMemo, useState } from 'react';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';
import { SUBTOTAL_FUNCTIONS } from './subtotal';

const parseRect = (text: string): Rect | null => {
  const [a, b] = text.trim().toUpperCase().replace(/\$/g, '').split(':');
  const p = a ? parseA1(a) : null;
  const q = b ? parseA1(b) : p;
  return p && q ? normRect({ r1: p.row, c1: p.col, r2: q.row, c2: q.col }) : null;
};

/** The list around the cursor (or the selection when it covers more than one cell). */
export function listRegion(ui: CalcUI): Rect {
  const d = ui.doc;
  const r = d.activeRange;
  if (r.r1 !== r.r2 || r.c1 !== r.c2) return normRect(r);
  const has = (row: number, col: number) => row >= 0 && col >= 0 && !!d.sheet.cells.get(cellKey(row, col))?.value !== false && d.sheet.cells.get(cellKey(row, col))?.value != null && d.sheet.cells.get(cellKey(row, col))?.value !== '';
  let { r1, r2, c1, c2 } = { r1: r.r1, r2: r.r1, c1: r.c1, c2: r.c1 };
  for (let grew = true; grew; ) {
    grew = false;
    const rowHas = (row: number) => { for (let c = c1 - 1; c <= c2 + 1; c++) if (has(row, c)) return true; return false; };
    const colHas = (col: number) => { for (let row = r1 - 1; row <= r2 + 1; row++) if (has(row, col)) return true; return false; };
    if (r1 > 0 && rowHas(r1 - 1)) { r1--; grew = true; }
    if (rowHas(r2 + 1) && r2 < 100000) { r2++; grew = true; }
    if (c1 > 0 && colHas(c1 - 1)) { c1--; grew = true; }
    if (colHas(c2 + 1) && c2 < 16000) { c2++; grew = true; }
  }
  return { r1, r2, c1, c2 };
}

export function SubtotalDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const region = useMemo(() => listRegion(ui), [ui]);
  const headers = useMemo(() => Array.from({ length: region.c2 - region.c1 + 1 }, (_x, j) => String(d.wb.getValue(d.activeSheetId, region.r1, region.c1 + j) ?? '') || t('Columna {n}', { n: j + 1 })), [d, region]);
  const [groupCol, setGroupCol] = useState(0);
  const [fn, setFn] = useState(9);
  const [cols, setCols] = useState<number[]>([headers.length - 1]);
  const [replace, setReplace] = useState(true);
  const [below, setBelow] = useState(true);
  const [error, setError] = useState('');
  const go = () => {
    if (!cols.length) return setError(t('Elige al menos una columna para el subtotal.'));
    const err = d.applySubtotals(region, { groupCol, fn, totalCols: cols, below, replace });
    if (err) return setError(err);
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Subtotal')} onClose={onClose} actions={<><Button onClick={() => { d.removeSubtotals(region); onClose(); focusGridSoon(); }}>{t('Quitar todos')}</Button><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <p style={{ margin: '0 0 8px' }}>{t('La primera fila es el encabezado y los datos deben estar ordenados por la columna que agrupa. Rango:')} <b>{formatRect(region)}</b></p>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 8, alignItems: 'center' }}>
        <label htmlFor="st-group">{t('Para cada cambio en')}</label>
        <Select id="st-group" value={String(groupCol)} onChange={(_e, v) => setGroupCol(Number(v.value))}>{headers.map((h, i) => <option key={i} value={i}>{h}</option>)}</Select>
        <label htmlFor="st-fn">{t('Usar función')}</label>
        <Select id="st-fn" value={String(fn)} onChange={(_e, v) => setFn(Number(v.value))}>{SUBTOTAL_FUNCTIONS.map((f) => <option key={f.code} value={f.code}>{t(f.label)}</option>)}</Select>
      </div>
      <fieldset style={{ margin: '8px 0', border: '1px solid var(--colorNeutralStroke2)', maxHeight: 130, overflow: 'auto' }}>
        <legend>{t('Agregar subtotal a')}</legend>
        {headers.map((h, i) => <div key={i}><Checkbox checked={cols.includes(i)} label={h} onChange={(_e, v) => setCols(v.checked ? [...cols, i].sort((a, b) => a - b) : cols.filter((c) => c !== i))} /></div>)}
      </fieldset>
      <Checkbox checked={replace} onChange={(_e, v) => setReplace(!!v.checked)} label={t('Reemplazar subtotales actuales')} />
      <Checkbox checked={below} onChange={(_e, v) => setBelow(!!v.checked)} label={t('Resumen debajo de los datos')} />
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</p>}
    </Modal>
  );
}

export function AdvancedFilterDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const region = useMemo(() => listRegion(ui), [ui]);
  const [mode, setMode] = useState<'place' | 'copy'>('place');
  const [list, setList] = useState(d.sheet.advanced ? formatRect(normRect(d.sheet.advanced.list)) : formatRect(region));
  const [crit, setCrit] = useState(d.sheet.advanced ? formatRect(normRect(d.sheet.advanced.criteria)) : '');
  const [dest, setDest] = useState('');
  const [unique, setUnique] = useState(false);
  const [error, setError] = useState('');
  const go = () => {
    const l = parseRect(list);
    const c = parseRect(crit);
    if (!l) return setError(t('El rango de la lista no es válido.'));
    if (!c) return setError(t('El rango de criterios no es válido.'));
    if (c.r2 - c.r1 < 1 && c.r1 === c.r2) return setError(t('El rango de criterios necesita una fila de encabezados y al menos una de condiciones.'));
    let copyTo: { row: number; col: number } | null = null;
    if (mode === 'copy') {
      const a = parseA1(dest.trim().toUpperCase());
      if (!a) return setError(t('El destino debe ser una celda, por ejemplo J1.'));
      copyTo = { row: a.row, col: a.col };
    }
    const err = d.applyAdvancedFilter({ list: l, criteria: c, unique }, copyTo);
    if (err) return setError(err);
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Filtro avanzado')} onClose={onClose} actions={<>{d.sheet.advanced && <Button onClick={() => { d.clearAdvancedFilter(); onClose(); focusGridSoon(); }}>{t('Mostrar todo')}</Button>}<Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <RadioGroup value={mode} onChange={(_e, v) => setMode(v.value as 'place' | 'copy')}>
        <Radio value="place" label={t('Filtrar la lista sin moverla a otro lugar')} />
        <Radio value="copy" label={t('Copiar a otro lugar')} />
      </RadioGroup>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 8, alignItems: 'center', margin: '8px 0' }}>
        <label htmlFor="af-list">{t('Rango de la lista')}</label>
        <Input id="af-list" value={list} onChange={(_e, v) => setList(v.value)} />
        <label htmlFor="af-crit">{t('Rango de criterios')}</label>
        <Input id="af-crit" value={crit} onChange={(_e, v) => setCrit(v.value)} />
        <label htmlFor="af-dest">{t('Copiar a')}</label>
        <Input id="af-dest" disabled={mode !== 'copy'} value={dest} onChange={(_e, v) => setDest(v.value)} />
      </div>
      <Checkbox checked={unique} onChange={(_e, v) => setUnique(!!v.checked)} label={t('Solo registros únicos')} />
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</p>}
    </Modal>
  );
}

/** Group / Ungroup when the selection does not say whether rows or columns are meant (as Excel asks). */
export function GroupAxisDialog({ ui, group, onClose }: { ui: CalcUI; group: boolean; onClose: () => void }) {
  const d = ui.doc;
  const [axis, setAxis] = useState<'row' | 'col'>('row');
  const go = () => {
    if (group) d.groupLines(axis);
    else d.ungroupLines(axis);
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={group ? t('Agrupar') : t('Desagrupar')} onClose={onClose} width={320} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <RadioGroup value={axis} onChange={(_e, v) => setAxis(v.value as 'row' | 'col')}>
        <Radio value="row" label={t('Filas')} />
        <Radio value="col" label={t('Columnas')} />
      </RadioGroup>
    </Modal>
  );
}
