import { Button, Checkbox, Input, Radio, RadioGroup } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { useState } from 'react';
import type { CalcUI } from './commands';
import { ALL_TYPES, type SpecialKind } from './gotospecial';
import { PASTE_DEFAULTS, type PasteOptions, type PasteWhat } from './doc';
import type { SeriesOptions } from './series';
import { field, focusGridSoon, Modal } from './modal';

const WHAT: [PasteWhat, string][] = [
  ['all', 'Todo'],
  ['formulas', 'Fórmulas'],
  ['values', 'Valores'],
  ['formats', 'Formatos'],
  ['comments', 'Comentarios y notas'],
  ['validation', 'Validación'],
  ['allTheme', 'Todo usando el tema de origen'],
  ['allNoBorders', 'Todo excepto bordes'],
  ['colWidths', 'Ancho de las columnas'],
  ['formulasNumFmt', 'Fórmulas y formatos de número'],
  ['valuesNumFmt', 'Valores y formatos de número'],
];
const OPS: [PasteOptions['op'], string][] = [
  ['none', 'Ninguna'],
  ['add', 'Sumar'],
  ['sub', 'Restar'],
  ['mul', 'Multiplicar'],
  ['div', 'Dividir'],
];

/** Paste Special: what to paste, an operation with what is already there, skip blanks, transpose and paste link. */
export function PasteSpecialDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const [o, setO] = useState<PasteOptions>({ ...PASTE_DEFAULTS });
  const own = ui.doc.hasOwnClip();
  const go = async (opts: PasteOptions = o) => {
    let text: string | null = null;
    try {
      text = (await navigator.clipboard?.readText()) ?? null;
    } catch {
      text = null;
    }
    const err = ui.doc.paste(text, opts);
    onClose();
    focusGridSoon();
    if (err) window.alert(err);
  };
  return (
    <Modal
      title={t('Pegado especial')}
      onClose={onClose}
      width={520}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="secondary" disabled={!own} onClick={() => void go({ ...o, link: true })}>{t('Pegar vínculos')}</Button>
          <Button appearance="primary" onClick={() => void go()}>{t('Aceptar')}</Button>
        </>
      }
    >
      {!own && <p>{t('Lo que hay en el portapapeles viene de fuera de Nova Calc: solo se puede pegar como texto.')}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend>{t('Pegar')}</legend>
          <RadioGroup value={o.what} onChange={(_e, v) => setO({ ...o, what: v.value as PasteWhat })}>
            {WHAT.map(([k, label]) => (
              <Radio key={k} value={k} label={t(label)} disabled={!own && k !== 'all' && k !== 'values' && k !== 'formulas'} />
            ))}
          </RadioGroup>
        </fieldset>
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend>{t('Operación')}</legend>
          <RadioGroup value={o.op} onChange={(_e, v) => setO({ ...o, op: v.value as PasteOptions['op'] })}>
            {OPS.map(([k, label]) => (
              <Radio key={k} value={k} label={t(label)} disabled={!own} />
            ))}
          </RadioGroup>
          <Checkbox label={t('Omitir blancos')} checked={o.skipBlanks} onChange={(_e, v) => setO({ ...o, skipBlanks: !!v.checked })} />
          <Checkbox label={t('Transponer')} checked={o.transpose} onChange={(_e, v) => setO({ ...o, transpose: !!v.checked })} />
        </fieldset>
      </div>
    </Modal>
  );
}

/** Insert cells / Delete cells: which way the other cells move, or a whole row or column. */
export function CellsDialog({ ui, insert, onClose }: { ui: CalcUI; insert: boolean; onClose: () => void }) {
  const d = ui.doc;
  const [way, setWay] = useState<string>(insert ? 'down' : 'up');
  const [error, setError] = useState('');
  const go = () => {
    let err: string | null = null;
    if (way === 'row') insert ? d.insertRows() : d.deleteRows();
    else if (way === 'col') insert ? d.insertCols() : d.deleteCols();
    else err = d.shiftCells(way as 'down' | 'right' | 'up' | 'left');
    if (err) setError(err);
    else {
      onClose();
      focusGridSoon();
    }
  };
  const options: [string, string][] = insert
    ? [['right', 'Desplazar las celdas hacia la derecha'], ['down', 'Desplazar las celdas hacia abajo'], ['row', 'Insertar toda una fila'], ['col', 'Insertar toda una columna']]
    : [['left', 'Desplazar las celdas hacia la izquierda'], ['up', 'Desplazar las celdas hacia arriba'], ['row', 'Eliminar toda la fila'], ['col', 'Eliminar toda la columna']];
  return (
    <Modal title={insert ? t('Insertar celdas') : t('Eliminar celdas')} onClose={onClose} width={420} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <RadioGroup value={way} onChange={(_e, v) => { setWay(v.value); setError(''); }}>
        {options.map(([k, label]) => (
          <Radio key={k} value={k} label={t(label)} />
        ))}
      </RadioGroup>
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{t(error)}</p>}
    </Modal>
  );
}

const KINDS: [SpecialKind, string][] = [
  ['comments', 'Comentarios y notas'],
  ['constants', 'Constantes'],
  ['formulas', 'Fórmulas'],
  ['blanks', 'Celdas en blanco'],
  ['region', 'Región actual'],
  ['array', 'Matriz actual'],
  ['rowDiff', 'Diferencias entre filas'],
  ['colDiff', 'Diferencias entre columnas'],
  ['precedents', 'Precedentes'],
  ['dependents', 'Dependientes'],
  ['lastCell', 'Última celda'],
  ['visible', 'Solo celdas visibles'],
  ['condFormats', 'Formatos condicionales'],
  ['validation', 'Validación de datos'],
];

/** Go To Special: choose a kind of cell and select them all. */
export function GoToSpecialDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const [kind, setKind] = useState<SpecialKind>('constants');
  const [types, setTypes] = useState({ ...ALL_TYPES });
  const [deep, setDeep] = useState(false);
  const [same, setSame] = useState(false);
  const [message, setMessage] = useState('');
  const go = () => {
    const err = ui.doc.goToSpecial({ kind, types, deep, same });
    if (err) setMessage(err);
    else {
      onClose();
      focusGridSoon();
    }
  };
  const hasTypes = kind === 'constants' || kind === 'formulas';
  return (
    <Modal title={t('Ir a especial')} onClose={onClose} width={560} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <RadioGroup value={kind} onChange={(_e, v) => { setKind(v.value as SpecialKind); setMessage(''); }}>
          {KINDS.map(([k, label]) => (
            <Radio key={k} value={k} label={t(label)} />
          ))}
        </RadioGroup>
        <div>
          {hasTypes && (
            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
              <legend>{t('Tipos de resultado')}</legend>
              {(['numbers', 'text', 'logical', 'errors'] as const).map((k) => (
                <Checkbox key={k} label={t({ numbers: 'Números', text: 'Texto', logical: 'Valores lógicos', errors: 'Errores' }[k])} checked={types[k]} onChange={(_e, v) => setTypes({ ...types, [k]: !!v.checked })} />
              ))}
            </fieldset>
          )}
          {(kind === 'precedents' || kind === 'dependents') && (
            <RadioGroup value={deep ? 'all' : 'direct'} onChange={(_e, v) => setDeep(v.value === 'all')}>
              <Radio value="direct" label={t('Solo directos')} />
              <Radio value="all" label={t('Todos los niveles')} />
            </RadioGroup>
          )}
          {kind === 'validation' && (
            <RadioGroup value={same ? 'same' : 'all'} onChange={(_e, v) => setSame(v.value === 'same')}>
              <Radio value="all" label={t('Todas')} />
              <Radio value="same" label={t('Iguales a la celda activa')} />
            </RadioGroup>
          )}
        </div>
      </div>
      {message && <p role="alert">{t(message)}</p>}
    </Modal>
  );
}

/** Fill > Series: direction, type, time unit, step and limit. */
export function SeriesDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const r = d.activeRange;
  const [by, setBy] = useState<'cols' | 'rows'>(r.c2 - r.c1 > r.r2 - r.r1 ? 'rows' : 'cols');
  const [type, setType] = useState<SeriesOptions['type']>('linear');
  const [unit, setUnit] = useState<SeriesOptions['unit']>('day');
  const [step, setStep] = useState('1');
  const [stop, setStop] = useState('');
  const [error, setError] = useState('');
  const num = (s: string) => Number(s.replace(',', '.'));
  const go = () => {
    const st = num(step);
    if (!Number.isFinite(st)) return setError(t('El incremento debe ser un número.'));
    if (stop.trim() !== '' && !Number.isFinite(num(stop))) return setError(t('El límite debe ser un número.'));
    const err = d.fillSeriesWith(by, { type, unit, step: st, stop: stop.trim() === '' ? undefined : num(stop) });
    if (err) setError(t(err));
    else {
      onClose();
      focusGridSoon();
    }
  };
  return (
    <Modal title={t('Series')} onClose={onClose} width={520} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={go}>{t('Aceptar')}</Button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend>{t('Serie en')}</legend>
          <RadioGroup value={by} onChange={(_e, v) => setBy(v.value as 'cols' | 'rows')}>
            <Radio value="rows" label={t('Filas')} />
            <Radio value="cols" label={t('Columnas')} />
          </RadioGroup>
        </fieldset>
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend>{t('Tipo')}</legend>
          <RadioGroup value={type} onChange={(_e, v) => setType(v.value as SeriesOptions['type'])}>
            <Radio value="linear" label={t('Lineal')} />
            <Radio value="growth" label={t('Geométrica')} />
            <Radio value="date" label={t('Cronológica')} />
            <Radio value="auto" label={t('Autorrellenar')} />
          </RadioGroup>
        </fieldset>
      </div>
      {type === 'date' && (
        <fieldset style={{ border: 'none', padding: 0, margin: '8px 0' }}>
          <legend>{t('Unidad de tiempo')}</legend>
          <RadioGroup layout="horizontal" value={unit} onChange={(_e, v) => setUnit(v.value as SeriesOptions['unit'])}>
            <Radio value="day" label={t('Día')} />
            <Radio value="weekday" label={t('Día laborable')} />
            <Radio value="month" label={t('Mes')} />
            <Radio value="year" label={t('Año')} />
          </RadioGroup>
        </fieldset>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={field}>
          <label htmlFor="ser-step">{t('Incremento')}</label>
          <Input id="ser-step" value={step} onChange={(_e, v) => { setStep(v.value); setError(''); }} disabled={type === 'auto'} />
        </div>
        <div style={field}>
          <label htmlFor="ser-stop">{t('Límite')}</label>
          <Input id="ser-stop" value={stop} onChange={(_e, v) => { setStop(v.value); setError(''); }} disabled={type === 'auto'} />
        </div>
      </div>
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</p>}
    </Modal>
  );
}
