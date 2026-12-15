import { Button } from '@fluentui/react-components';
import { COND_OPS, MAX_SHEET_RULES, checkRule, describeRule, type CondOp, type SheetRule, type SubLink } from '@suitenova/base-core';
import { t } from '@suitenova/core-ui';
import { useState } from 'react';
import type { BaseCtl, SheetState, Tab } from './ctl';
import { Dlg } from './dlg-sheet';

const close = (ctl: BaseCtl) => {
  ctl.sheetDialog = null;
  ctl.touch();
};

const OP_LABEL: Record<CondOp, string> = { eq: 'es igual a', ne: 'no es igual a', gt: 'es mayor que', lt: 'es menor que', ge: 'es mayor o igual que', le: 'es menor o igual que', between: 'está entre', notbetween: 'no está entre', contains: 'contiene', notcontains: 'no contiene', begins: 'comienza con', notbegins: 'no comienza con', ends: 'termina con', notends: 'no termina con', blank: 'está vacío', notblank: 'no está vacío' };

const blankRule = (field: string): SheetRule => ({ field, kind: 'value', op: 'lt', value: '', bg: '#f8d7da', color: '#842029' });

/** A small sample of how a rule looks. */
const Swatch = ({ r }: { r: SheetRule }) => (
  <span className="bs-condsw" style={{ background: r.bg, color: r.color, fontWeight: r.bold ? 700 : undefined, fontStyle: r.italic ? 'italic' : undefined, textDecoration: r.underline ? 'underline' : undefined }}>
    {t('Abc 123')}
  </span>
);

// ------------------------------------------------------------------------------------------------ conditional formats

/** The conditional formats of a datasheet: a list of rules, the first that holds gives the look of the cell (or of the whole record). */
export function ConditionalDialog({ ctl, tab, sheet, fields, activeCol }: { ctl: BaseCtl; tab: Tab; sheet: SheetState; fields: string[]; activeCol: string | null }) {
  const [rules, setRules] = useState<SheetRule[]>(sheet.cond);
  const [sel, setSel] = useState<number | null>(null);
  const [draft, setDraft] = useState<SheetRule>(blankRule(activeCol && fields.includes(activeCol) ? activeCol : (fields[0] ?? '')));
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<SheetRule>) => (setDraft((d) => ({ ...d, ...p })), setError(null));

  const pick = (i: number) => {
    setSel(i);
    setDraft({ ...rules[i]! });
    setError(null);
  };
  const save = () => {
    const bad = checkRule(draft, fields);
    if (bad) return setError(t(bad));
    if (sel === null) {
      if (rules.length >= MAX_SHEET_RULES) return setError(t('Una hoja de datos admite hasta {n} reglas.', { n: MAX_SHEET_RULES }));
      setRules([...rules, draft]);
      setSel(rules.length);
    } else setRules(rules.map((r, i) => (i === sel ? draft : r)));
    setError(null);
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setRules(next);
    setSel(sel === i ? j : sel === j ? i : sel);
  };
  const del = (i: number) => {
    setRules(rules.filter((_r, k) => k !== i));
    if (sel === i) setSel(null);
    else if (sel !== null && sel > i) setSel(sel - 1);
  };
  const needs = draft.op !== 'blank' && draft.op !== 'notblank';

  return (
    <Dlg
      title={t('Formato condicional')}
      onClose={() => close(ctl)}
      actions={
        <>
          <Button onClick={() => close(ctl)}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={() => (ctl.setSheet(tab, { cond: rules }), close(ctl))}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform" style={{ minWidth: 440 }}>
        {rules.length === 0 ? (
          <p className="bs-note">{t('Todavía no hay reglas. Cuando una regla se cumple, la celda (o el registro) toma su color y su estilo; si se cumplen varias, vale la primera de la lista.')}</p>
        ) : (
          <ul className="bs-condlist" aria-label={t('Reglas de formato')}>
            {rules.map((r, i) => (
              <li key={i} className={sel === i ? 'is-sel' : ''}>
                <input type="checkbox" aria-label={`${t('Regla activa')} ${i + 1}`} checked={!r.off} onChange={(e) => setRules(rules.map((x, k) => (k === i ? { ...x, off: e.target.checked ? undefined : true } : x)))} />
                <Swatch r={r} />
                <button type="button" className="bs-condpick" aria-pressed={sel === i} onClick={() => pick(i)}>
                  {describeRule(r)}
                </button>
                <Button size="small" appearance="subtle" aria-label={`${t('Subir la regla')} ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </Button>
                <Button size="small" appearance="subtle" aria-label={`${t('Bajar la regla')} ${i + 1}`} disabled={i === rules.length - 1} onClick={() => move(i, 1)}>
                  ↓
                </Button>
                <Button size="small" appearance="subtle" aria-label={`${t('Eliminar la regla')} ${i + 1}`} onClick={() => del(i)}>
                  ✕
                </Button>
              </li>
            ))}
          </ul>
        )}
        <fieldset className="bs-relcfg" style={{ margin: 0 }}>
          <legend>{sel === null ? t('Nueva regla') : `${t('Regla')} ${sel + 1}`}</legend>
          <div className="bs-condform">
            <label>
              {t('La regla se cumple cuando')}
              <select aria-label={t('Tipo de regla')} value={draft.kind} onChange={(e) => set({ kind: e.target.value as SheetRule['kind'] })}>
                <option value="value">{t('el valor del campo…')}</option>
                <option value="expr">{t('la expresión es verdadera')}</option>
              </select>
            </label>
            <label>
              {draft.kind === 'value' ? t('Campo') : t('Se aplica al campo')}
              <select aria-label={t('Campo de la regla')} value={draft.field} disabled={draft.kind === 'expr' && !!draft.whole} onChange={(e) => set({ field: e.target.value })}>
                {fields.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            {draft.kind === 'value' ? (
              <>
                <label>
                  {t('Condición')}
                  <select aria-label={t('Condición de la regla')} value={draft.op ?? 'eq'} onChange={(e) => set({ op: e.target.value as CondOp })}>
                    {COND_OPS.map((o) => (
                      <option key={o} value={o}>
                        {t(OP_LABEL[o])}
                      </option>
                    ))}
                  </select>
                </label>
                {needs && (
                  <label>
                    {t('Valor')}
                    <input aria-label={t('Valor de la regla')} value={draft.value ?? ''} onChange={(e) => set({ value: e.target.value })} />
                  </label>
                )}
                {(draft.op === 'between' || draft.op === 'notbetween') && (
                  <label>
                    {t('y')}
                    <input aria-label={t('Segundo valor de la regla')} value={draft.value2 ?? ''} onChange={(e) => set({ value2: e.target.value })} />
                  </label>
                )}
              </>
            ) : (
              <label className="bs-wide">
                {t('Expresión')}
                <input aria-label={t('Expresión de la regla')} value={draft.expr ?? ''} placeholder={t('[Saldo] < 0 And [Estado] = "Abierto"')} onChange={(e) => set({ expr: e.target.value })} />
              </label>
            )}
            <label className="bs-inline bs-wide">
              <input type="checkbox" aria-label={t('Aplicar a todo el registro')} checked={!!draft.whole} onChange={(e) => set({ whole: e.target.checked || undefined })} />
              {t('Aplicar a todo el registro (no solo a la celda)')}
            </label>
            <label className="bs-inline">
              <input type="checkbox" aria-label={t('Usar color de fondo')} checked={!!draft.bg} onChange={(e) => set({ bg: e.target.checked ? '#f8d7da' : undefined })} />
              {t('Fondo')}
              {draft.bg && <input type="color" aria-label={t('Color de fondo')} value={draft.bg} onChange={(e) => set({ bg: e.target.value })} />}
            </label>
            <label className="bs-inline">
              <input type="checkbox" aria-label={t('Usar color de texto')} checked={!!draft.color} onChange={(e) => set({ color: e.target.checked ? '#842029' : undefined })} />
              {t('Texto')}
              {draft.color && <input type="color" aria-label={t('Color del texto')} value={draft.color} onChange={(e) => set({ color: e.target.value })} />}
            </label>
            <div className="bs-wide" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <label className="bs-inline">
                <input type="checkbox" aria-label={t('Negrita')} checked={!!draft.bold} onChange={(e) => set({ bold: e.target.checked || undefined })} />
                <b>{t('Negrita')}</b>
              </label>
              <label className="bs-inline">
                <input type="checkbox" aria-label={t('Cursiva')} checked={!!draft.italic} onChange={(e) => set({ italic: e.target.checked || undefined })} />
                <i>{t('Cursiva')}</i>
              </label>
              <label className="bs-inline">
                <input type="checkbox" aria-label={t('Subrayado')} checked={!!draft.underline} onChange={(e) => set({ underline: e.target.checked || undefined })} />
                <u>{t('Subrayado')}</u>
              </label>
              <span style={{ marginLeft: 'auto' }}>
                <Swatch r={draft} />
              </span>
            </div>
          </div>
          {error && (
            <div className="bs-error" role="alert" style={{ position: 'static', marginTop: 6 }}>
              {error}
            </div>
          )}
          <div className="bs-toolbar">
            <Button size="small" appearance="primary" onClick={save}>
              {sel === null ? t('Agregar la regla') : t('Guardar la regla')}
            </Button>
            {sel !== null && (
              <Button size="small" onClick={() => (setSel(null), setDraft(blankRule(draft.field)), setError(null))}>
                {t('Regla nueva')}
              </Button>
            )}
          </div>
        </fieldset>
      </div>
    </Dlg>
  );
}

// ------------------------------------------------------------------------------------------------ subdatasheet

/** Which related table shows under each record: the first related one, none, or one the user chooses. */
export function SubDialog({ ctl, tab, sheet, links }: { ctl: BaseCtl; tab: Tab; sheet: SheetState; links: SubLink[] }) {
  const [choice, setChoice] = useState(sheet.sub || 'auto');
  const pairs = (l: SubLink) => l.childCols.map((c, i) => `${l.child}.${c} → ${l.parentCols[i]}`).join(', ');
  return (
    <Dlg
      title={t('Subhoja de datos')}
      onClose={() => close(ctl)}
      actions={
        <>
          <Button onClick={() => close(ctl)}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={() => (ctl.setSheet(tab, { sub: choice }), close(ctl))}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div className="bs-dlgform">
        <div className="bs-sublist" role="radiogroup" aria-label={t('Subhoja de datos')}>
          <label className="bs-check">
            <input type="radio" name="sub" checked={choice === 'auto'} onChange={() => setChoice('auto')} /> {links.length ? t('Automática: la primera tabla relacionada ({child})', { child: links[0]!.child }) : t('Automática (no hay tablas relacionadas)')}
          </label>
          <label className="bs-check">
            <input type="radio" name="sub" checked={choice === 'none'} onChange={() => setChoice('none')} /> {t('Ninguna')}
          </label>
          {links.map((l) => (
            <label key={`${l.child}|${l.childCols.join()}`} className="bs-check">
              <input type="radio" name="sub" checked={choice === l.child} onChange={() => setChoice(l.child)} /> {l.child} <small>({pairs(l)})</small>
            </label>
          ))}
        </div>
        <p className="bs-note">{t('Los registros de la tabla elegida se ven bajo cada registro, con el signo + de la izquierda. Se unen por los campos de la relación.')}</p>
      </div>
    </Dlg>
  );
}
