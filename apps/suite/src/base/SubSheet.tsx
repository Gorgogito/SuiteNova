import { t } from '@suitenova/core-ui';
import { formatField, type SubLink } from '@suitenova/base-core';
import { useState, useSyncExternalStore } from 'react';
import type { BaseCtl } from './ctl';
import { GridView } from './GridView';

/** Height of the subdatasheet panel of an open record: a bar, the header and up to six records. */
export const SUB_ROW_H = 22;
export const SUB_MAX_ROWS = 6;
export const subPanelHeight = (n: number): number => 26 + SUB_ROW_H + Math.max(1, Math.min(n, SUB_MAX_ROWS)) * SUB_ROW_H + 4;

/** The condition that picks the records of the related table that belong to a record: each link field equals the key of the record. */
export const subFilters = (link: SubLink, keys: unknown[]) => link.childCols.map((c, i) => ({ col: c, op: 'eq' as const, value: String(keys[i]) }));
/** A record without a key (empty) has no related records: an empty value would match every record with an empty link. */
export const subBlank = (keys: unknown[]): boolean => keys.some((k) => k === null || k === undefined || k === '');

/** The records of a related table under a record of the table above. They are edited in place, as in the datasheet itself. */
export function SubSheet({ ctl, link, keys }: { ctl: BaseCtl; link: SubLink; keys: unknown[] }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const db = ctl.db!;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  let cols: ReturnType<typeof db.columns> = [];
  try {
    cols = db.columns(link.child);
  } catch {
    return <div className="bs-subbar">{t('La tabla relacionada ya no existe.')}</div>;
  }
  const meta = db.getMeta(link.child);
  const blank = subBlank(keys);
  const rows = blank ? [] : db.browse(link.child, { filters: subFilters(link, keys), limit: 200 }).rows;
  const total = blank ? 0 : db.count(link.child, undefined, undefined, subFilters(link, keys));
  const add = () => {
    try {
      db.insertRow(link.child, Object.fromEntries(link.childCols.map((c, i) => [c, keys[i]])));
      ctl.touch();
    } catch (e) {
      window.alert((e as Error).message);
    }
  };
  const remove = () => {
    const rids = [...selected].map((i) => Number(rows[i]?.[0])).filter((n) => Number.isFinite(n));
    if (!rids.length || !window.confirm(t('¿Eliminar {n} registros? Podrá deshacerlo con Ctrl+Z.', { n: rids.length }))) return;
    try {
      db.deleteRows(link.child, rids);
      setSelected(new Set());
      ctl.touch();
    } catch (e) {
      window.alert((e as Error).message);
    }
  };
  return (
    <>
      <div className="bs-subbar">
        <b>{link.child}</b>
        <span aria-live="polite">{total > rows.length ? t('{n} de {total} registros', { n: rows.length, total }) : t('{n} registros', { n: total })}</span>
        <button type="button" className="bs-btn" disabled={selected.size === 0} onClick={remove}>
          {t('Eliminar registros')}
        </button>
        <button type="button" className="bs-btn" disabled={blank} onClick={add}>
          {t('Nuevo registro')}
        </button>
      </div>
      <GridView
        columns={cols.map((c) => ({ name: c.name, type: c.type, caption: meta.fields[c.name]?.caption, readOnly: !!c.generated, display: (v) => formatField(v, c.type, meta.fields[c.name]) }))}
        rowCount={rows.length}
        getRow={(i) => (rows[i] ? rows[i]!.slice(1) : null)}
        selected={selected}
        onSelect={setSelected}
        rowH={SUB_ROW_H}
        fontSize={12}
        onCommit={(r, col, text) => {
          const rid = Number(rows[r]?.[0]);
          if (!Number.isFinite(rid)) return t('El registro ya no existe.');
          try {
            db.updateCell(link.child, rid, col.name, text);
            ctl.touch();
            return null;
          } catch (e) {
            return (e as Error).message;
          }
        }}
      />
    </>
  );
}
