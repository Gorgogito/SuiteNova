import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import type { ColumnFilter, FilterOp } from '@suitenova/base-core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BaseCtl, SheetState, Tab } from './ctl';
import { FindPanel } from '../find';
import { baseFindHost } from './find-host';

/** Fluent leaves aria-hidden on the page when a dialog unmounts without closing: give the page back once no dialog is left. */
export function useRestorePage(): void {
  useEffect(
    () => () => {
      for (const ms of [0, 120, 500]) {
        setTimeout(() => {
          if (document.querySelector('[role=dialog]')) return;
          for (const el of document.querySelectorAll('body > [aria-hidden=true], #root[aria-hidden=true]')) el.removeAttribute('aria-hidden');
          document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
        }, ms);
      }
    },
    [],
  );
}

export function Dlg({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useRestorePage();
  return (
    <Dialog open modalType="modal" onOpenChange={(_e, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 520, width: '92vw' }}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>{children}</DialogContent>
          <DialogActions>{actions ?? <Button appearance="primary" onClick={onClose}>{t('Cerrar')}</Button>}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

const closeDialog = (ctl: BaseCtl) => {
  ctl.sheetDialog = null;
  ctl.touch();
};

const isNumeric = (type: string) => /^(INTEGER|REAL)$/i.test(type);

// ------------------------------------------------------------------------------------------------ column menu

/** Menu of a column header: sort, filter (by value list or condition), hide, freeze and width. */
export function ColumnMenu({ ctl, tab, sheet, table, col, rect, search, filters, onClose }: { ctl: BaseCtl; tab: Tab; sheet: SheetState; table: string; col: string; rect: DOMRect; search: string; filters: ColumnFilter[]; onClose: () => void }) {
  const db = ctl.db!;
  const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const values = useMemo(() => db.distinct(table, col, { search, filters, limit: 300 }), [db, table, col, search, JSON.stringify(filters)]); // eslint-disable-line react-hooks/exhaustive-deps
  const existing = sheet.filters.find((f) => f.col === col && f.op === 'in');
  const [chosen, setChosen] = useState<Set<string | null>>(() => new Set(existing?.values ?? values.map((v) => v.value)));
  const shown = values.filter((v) => (v.value ?? t('(Vacíos)')).toLowerCase().includes(q.toLowerCase()));
  const index = ctl.sheetOf(tab) && 0;
  void index;

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const patch = (p: Partial<SheetState>) => ctl.setSheet(tab, p);
  const filteredHere = sheet.filters.some((f) => f.col === col);
  const colsVisible = db.columns(table).filter((c) => !sheet.hidden.includes(c.name));
  const pos = colsVisible.findIndex((c) => c.name === col);
  const item = (label: string, run: () => void, disabled = false) => (
    <button type="button" role="menuitem" className="bs-mi" disabled={disabled} onClick={() => (run(), onClose())}>
      {label}
    </button>
  );
  const applyValues = () => {
    const rest = sheet.filters.filter((f) => !(f.col === col && f.op === 'in'));
    const all = values.length > 0 && values.every((v) => chosen.has(v.value));
    patch({ filters: all ? rest : [...rest, { col, op: 'in', values: [...chosen] }], filterOn: true });
    onClose();
  };
  const left = Math.min(rect.left, window.innerWidth - 260);
  return (
    <div ref={ref} role="menu" aria-label={`${t('Menú de la columna')} ${col}`} className="bs-colmenu" style={{ left, top: rect.bottom + 2 }}>
      {item(t('Ordenar de A a Z'), () => patch({ sorts: [{ col, desc: false }] }))}
      {item(t('Ordenar de Z a A'), () => patch({ sorts: [{ col, desc: true }] }))}
      {item(t('Quitar el orden'), () => patch({ sorts: [] }), !sheet.sorts.length)}
      <hr />
      {item(t('Filtro por condición…'), () => ((ctl.sheetDialog = { kind: 'filter', col }), ctl.touch()))}
      {item(`${t('Borrar el filtro de')} «${col}»`, () => patch({ filters: sheet.filters.filter((f) => f.col !== col) }), !filteredHere)}
      <div className="bs-valist">
        <input type="search" aria-label={t('Buscar valores')} placeholder={t('Buscar valores')} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="bs-vrow">
          <input
            type="checkbox"
            checked={shown.length > 0 && shown.every((v) => chosen.has(v.value))}
            aria-label={t('Seleccionar todo')}
            onChange={(e) => setChosen((c) => { const n = new Set(c); for (const v of shown) e.target.checked ? n.add(v.value) : n.delete(v.value); return n; })}
          />
          <b>{t('(Seleccionar todo)')}</b>
        </label>
        <div className="bs-vlist" role="group" aria-label={t('Valores')}>
          {shown.map((v) => (
            <label key={v.value ?? '∅'} className="bs-vrow">
              <input type="checkbox" checked={chosen.has(v.value)} onChange={(e) => setChosen((c) => { const n = new Set(c); e.target.checked ? n.add(v.value) : n.delete(v.value); return n; })} />
              <span>{v.value ?? t('(Vacíos)')}</span>
              <small>{v.n}</small>
            </label>
          ))}
          {values.length >= 300 && <p className="bs-note">{t('Solo se muestran los 300 primeros valores.')}</p>}
        </div>
        <Button size="small" appearance="primary" onClick={applyValues}>
          {t('Aplicar')}
        </Button>
      </div>
      <hr />
      {item(t('Ocultar la columna'), () => patch({ hidden: [...sheet.hidden, col] }), colsVisible.length <= 1)}
      {item(t('Inmovilizar hasta esta columna'), () => patch({ frozen: pos + 1 }))}
      {item(t('Liberar las columnas'), () => patch({ frozen: 0 }), sheet.frozen === 0)}
      {item(t('Seleccionar columna'), () => ctl.sheetApi?.selectColumn(col))}
      {item(t('Ancho de columna…'), () => ((ctl.sheetDialog = { kind: 'width', col }), ctl.touch()))}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ filter by condition

const TEXT_OPS: [FilterOp, string][] = [['contains', 'Contiene'], ['notcontains', 'No contiene'], ['begins', 'Comienza con'], ['ends', 'Termina con'], ['eq', 'Es igual a'], ['ne', 'No es igual a'], ['null', 'Está vacío'], ['notnull', 'No está vacío']];
const NUM_OPS: [FilterOp, string][] = [['eq', 'Es igual a'], ['ne', 'No es igual a'], ['gt', 'Es mayor que'], ['ge', 'Es mayor o igual que'], ['lt', 'Es menor que'], ['le', 'Es menor o igual que'], ['between', 'Está entre'], ['null', 'Está vacío'], ['notnull', 'No está vacío']];
export const OP_LABEL: Record<FilterOp, string> = { contains: 'Contiene', notcontains: 'No contiene', begins: 'Comienza con', ends: 'Termina con', eq: 'Es igual a', ne: 'No es igual a', gt: 'Es mayor que', ge: 'Es mayor o igual que', lt: 'Es menor que', le: 'Es menor o igual que', between: 'Está entre', null: 'Está vacío', notnull: 'No está vacío', in: 'Es uno de' };

/** Filter of one column by a condition (text, number or date). */
export function FilterDialog({ ctl, tab, sheet, col, type }: { ctl: BaseCtl; tab: Tab; sheet: SheetState; col: string; type: string }) {
  const ops = isNumeric(type) || /DATE|BOOLEAN/i.test(type) ? NUM_OPS : TEXT_OPS;
  const cur = sheet.filters.find((f) => f.col === col && f.op !== 'in');
  const [op, setOp] = useState<FilterOp>(cur?.op ?? ops[0]![0]);
  const [v1, setV1] = useState(cur?.value ?? '');
  const [v2, setV2] = useState(cur?.value2 ?? '');
  const needs = op !== 'null' && op !== 'notnull';
  const apply = () => {
    const rest = sheet.filters.filter((f) => !(f.col === col && f.op !== 'in'));
    ctl.setSheet(tab, { filters: [...rest, { col, op, ...(needs ? { value: v1 } : {}), ...(op === 'between' ? { value2: v2 } : {}) }], filterOn: true });
    closeDialog(ctl);
  };
  const ok = !needs || (v1 !== '' && (op !== 'between' || v2 !== ''));
  return (
    <Dlg
      title={`${t('Filtro')}: ${col}`}
      onClose={() => closeDialog(ctl)}
      actions={
        <>
          <Button onClick={() => closeDialog(ctl)}>{t('Cancelar')}</Button>
          {cur && (
            <Button onClick={() => (ctl.setSheet(tab, { filters: sheet.filters.filter((f) => f.col !== col) }), closeDialog(ctl))}>{t('Quitar el filtro')}</Button>
          )}
          <Button appearance="primary" disabled={!ok} onClick={apply}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <label>
          {t('Condición')}
          <select aria-label={t('Condición')} value={op} onChange={(e) => setOp(e.target.value as FilterOp)}>
            {ops.map(([o, l]) => (
              <option key={o} value={o}>
                {t(l)}
              </option>
            ))}
          </select>
        </label>
        {needs && (
          <label>
            {t('Valor')}
            <input aria-label={t('Valor')} value={v1} autoFocus onChange={(e) => setV1(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && apply()} />
          </label>
        )}
        {op === 'between' && (
          <label>
            {t('y')}
            <input aria-label={t('Segundo valor')} value={v2} onChange={(e) => setV2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && apply()} />
          </label>
        )}
        <p className="bs-note">{t('Las fechas se escriben como AAAA-MM-DD. Si ya hay otros filtros, se aplican todos a la vez.')}</p>
      </div>
    </Dlg>
  );
}

// ------------------------------------------------------------------------------------------------ find and replace

/** Find and replace in the datasheet (in the order and with the filter that are on screen). */
export function FindReplaceDialog({ ctl, table, sheetOpts, cols, activeCol, activeRow, rowCount, replace, onGo, onChanged }: { ctl: BaseCtl; table: string; sheetOpts: object; cols: string[]; activeCol: string | null; activeRow: number | null; rowCount: number; replace: boolean; onGo: (row: number, col?: string) => void; onChanged: () => void }) {
  // the cursor moves while the panel is open: the host reads it through a reference
  const live = useRef({ activeCol, activeRow, rowCount, onGo, onChanged });
  live.current = { activeCol, activeRow, rowCount, onGo, onChanged };
  const host = useMemo(
    () => baseFindHost({ ctl, table, sheetOpts, cols, active: () => ({ col: live.current.activeCol, row: live.current.activeRow }), rows: () => live.current.rowCount, onGo: (r, c) => live.current.onGo(r, c), onChanged: () => live.current.onChanged() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctl, table],
  );
  return (
    <Dlg title={t('Buscar y reemplazar')} onClose={() => closeDialog(ctl)}>
      <FindPanel host={host} replace={replace} onClose={() => closeDialog(ctl)} />
    </Dlg>
  );
}

// ------------------------------------------------------------------------------------------------ columns and numbers

/** Which columns are shown, and how many stay in place when scrolling. */
export function ColumnsDialog({ ctl, tab, sheet, cols }: { ctl: BaseCtl; tab: Tab; sheet: SheetState; cols: string[] }) {
  const [hidden, setHidden] = useState(new Set(sheet.hidden));
  const [frozen, setFrozen] = useState(sheet.frozen);
  const shown = cols.filter((c) => !hidden.has(c));
  return (
    <Dlg
      title={t('Mostrar columnas')}
      onClose={() => closeDialog(ctl)}
      actions={
        <>
          <Button onClick={() => closeDialog(ctl)}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!shown.length} onClick={() => (ctl.setSheet(tab, { hidden: [...hidden], frozen: Math.min(frozen, shown.length) }), closeDialog(ctl))}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <div role="group" aria-label={t('Columnas')} style={{ maxHeight: 260, overflow: 'auto' }}>
          {cols.map((c) => (
            <label key={c} className="bs-check" style={{ display: 'block' }}>
              <input type="checkbox" checked={!hidden.has(c)} onChange={(e) => setHidden((h) => { const n = new Set(h); e.target.checked ? n.delete(c) : n.add(c); return n; })} /> {c}
            </label>
          ))}
        </div>
        <label>
          {t('Columnas inmovilizadas')}
          <input type="number" min={0} max={shown.length} aria-label={t('Columnas inmovilizadas')} value={frozen} onChange={(e) => setFrozen(Math.max(0, Number(e.target.value) || 0))} />
        </label>
      </div>
    </Dlg>
  );
}

/** Asks for one number (column width, row height). */
export function NumberDialog({ ctl, title, label, value, min, max, onOk }: { ctl: BaseCtl; title: string; label: string; value: number; min: number; max: number; onOk: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  const n = Number(v);
  const ok = Number.isFinite(n) && n >= min && n <= max;
  useEffect(() => setV(String(value)), [value]);
  return (
    <Dlg
      title={title}
      onClose={() => closeDialog(ctl)}
      actions={
        <>
          <Button onClick={() => closeDialog(ctl)}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!ok} onClick={() => (onOk(Math.round(n)), closeDialog(ctl))}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <label>
          {label}
          <input type="number" min={min} max={max} aria-label={label} value={v} autoFocus onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && (onOk(Math.round(n)), closeDialog(ctl))} />
        </label>
        <p className="bs-note">{t('Entre {min} y {max}.', { min, max })}</p>
      </div>
    </Dlg>
  );
}

// ------------------------------------------------------------------------------------------------ right-click menu of a cell or record

/** The menu of the right button on a cell or a record selector: the same commands as the ribbon, on what is selected. */
export function CellMenu({ ctl, x, y, onClose }: { ctl: BaseCtl; x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);
  const api = ctl.sheetApi;
  const value = api?.activeValue() ?? null;
  const shown = value === null ? '' : value.length > 24 ? `${value.slice(0, 24)}…` : value;
  const item = (id: string, label: string, shortcut?: string) => (
    <button key={id} type="button" role="menuitem" className="bs-mi" disabled={!ctl.can(id)} onClick={() => (onClose(), setTimeout(() => ctl.run(id), 0))}>
      <span>{label}</span>
      {shortcut && <kbd className="bs-mikey">{shortcut}</kbd>}
    </button>
  );
  const by = (id: string, label: string) => item(`base.sheet.filterBy.${id}`, `${t(label)} «${shown}»`);
  const onMove = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return (
    <div ref={ref} role="menu" aria-label={t('Menú de la hoja de datos')} className="bs-colmenu" style={pos} onKeyDown={onMove}>
      {item('base.sheet.cut', t('Cortar'), 'Ctrl+X')}
      {item('base.sheet.copy', t('Copiar'), 'Ctrl+C')}
      {item('base.sheet.paste', t('Pegar'), 'Ctrl+V')}
      <hr />
      {item('base.sheet.sortAsc', t('Ordenar de A a Z'))}
      {item('base.sheet.sortDesc', t('Ordenar de Z a A'))}
      {item('base.sheet.sortClear', t('Quitar orden'))}
      <hr />
      {by('eq', 'Es igual a')}
      {by('ne', 'No es igual a')}
      {by('contains', 'Contiene')}
      {by('notcontains', 'No contiene')}
      {item('base.sheet.filter', t('Filtro…'))}
      {item('base.sheet.filterClear', t('Quitar todos los filtros'))}
      <hr />
      {item('base.sheet.new', t('Nuevo registro'), 'Ctrl++')}
      {item('base.sheet.delete', t('Eliminar registro'), 'Ctrl+−')}
      <hr />
      {item('base.sheet.find', t('Buscar…'), 'Ctrl+F')}
    </div>
  );
}

/** A small menu opened with the right button: a list of commands, with arrow keys, Escape and focus on the first one. */
export function PopMenu({ x, y, label, items, onClose }: { x: number; y: number; label: string; items: ({ label: string; run: () => void; disabled?: boolean } | 'sep')[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);
  const onMove = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return (
    <div ref={ref} role="menu" aria-label={label} className="bs-colmenu" style={pos} onKeyDown={onMove}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <hr key={i} />
        ) : (
          <button key={i} type="button" role="menuitem" className="bs-mi" disabled={it.disabled} onClick={() => (onClose(), setTimeout(it.run, 0))}>
            {it.label}
          </button>
        ),
      )}
    </div>
  );
}
