import { Button, Checkbox, Input, Radio, RadioGroup, Select } from '@fluentui/react-components';
import { cellKey, formatA1, parseA1 } from '@suitenova/calc-engine';
import { t } from '@suitenova/core-ui';
import { useMemo, useRef, useState } from 'react';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';
import { SPLIT_DEFAULTS, splitGrid, splitLine, type ColType, type SplitOptions } from './textsplit';

const TYPES: [ColType, string][] = [['general', 'General'], ['text', 'Texto'], ['dmy', 'Fecha: DMA'], ['mdy', 'Fecha: MDA'], ['ymd', 'Fecha: AMD'], ['skip', 'No importar columna (saltar)']];
const ENCODINGS: [string, string][] = [['utf-8', 'Unicode (UTF-8)'], ['windows-1252', 'Europeo occidental (Windows)'], ['utf-16le', 'Unicode (UTF-16)']];

/** Text to Columns (the lines come from the selected cells) and Import Text (they come from a file). */
export function SplitDialog({ ui, mode, onClose }: { ui: CalcUI; mode: 'columns' | 'import'; onClose: () => void }) {
  const d = ui.doc;
  const sel = d.activeRange;
  const col0 = Math.min(sel.c1, sel.c2);
  const row0 = Math.min(sel.r1, sel.r2);
  const row1 = Math.max(sel.r1, sel.r2);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState('');
  const [encoding, setEncoding] = useState('utf-8');
  const [startRow, setStartRow] = useState('1');
  const [o, setO] = useState<SplitOptions>(() => ({ ...SPLIT_DEFAULTS, tab: mode === 'import' ? true : false, comma: false }));
  const [breaks, setBreaks] = useState('');
  const [dest, setDest] = useState(formatA1(row0, col0));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [colSel, setColSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const lines = useMemo(() => {
    if (mode === 'columns') {
      const out: string[] = [];
      for (let r = row0; r <= row1; r++) {
        const c = d.sheet.cells.get(cellKey(r, col0));
        out.push(c ? (c.formula ? d.display(d.activeSheetId, r, col0).text : String(c.value ?? '')) : '');
      }
      return out;
    }
    if (!bytes) return [];
    const text = new TextDecoder(encoding).decode(bytes).replace(/^﻿/, '');
    const all = text.split(/\r\n|\n|\r/);
    if (all.at(-1) === '') all.pop();
    return all.slice(Math.max(0, (Number(startRow) || 1) - 1));
  }, [mode, bytes, encoding, startRow, d, row0, row1, col0]);

  const opts: SplitOptions = { ...o, breaks: o.kind === 'fixed' ? breaks.split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0) : [] };
  const preview = lines.slice(0, 6).map((l) => splitLine(l, opts));
  const cols = Math.max(1, ...preview.map((p) => p.length));
  const setType = (i: number, type: ColType) => setO((cur) => {
    const types = [...cur.types];
    while (types.length <= i) types.push('general');
    types[i] = type;
    return { ...cur, types };
  });

  const go = () => {
    const at = parseA1(dest.trim().toUpperCase());
    if (!at) return setError(t('El destino debe ser una celda, por ejemplo B2.'));
    if (!lines.length) return setError(t('No hay texto que dividir.'));
    const grid = splitGrid(lines, opts, d.decimalComma);
    // data that would be overwritten (the source column itself is replaced without asking)
    if (!confirm) {
      for (let i = 0; i < grid.length; i++) {
        for (let j = 0; j < grid[i]!.length; j++) {
          const r = at.row + i;
          const c = at.col + j;
          const own = mode === 'columns' && c === col0 && at.col === col0;
          if (!own && d.sheet.cells.get(cellKey(r, c))?.value != null && d.sheet.cells.get(cellKey(r, c))?.value !== '') return setError(t('Ya hay datos en el destino. Marca «Reemplazar» para continuar.'));
        }
      }
    }
    d.writeGrid(at.row, at.col, grid, mode === 'columns' ? 'Texto en columnas' : 'Importar texto');
    onClose();
    focusGridSoon();
  };
  const num = (k: 'tab' | 'semicolon' | 'comma' | 'space', label: string) => <Checkbox key={k} checked={o[k]} onChange={(_e, v) => setO({ ...o, [k]: !!v.checked })} label={t(label)} />;
  return (
    <Modal title={mode === 'columns' ? t('Convertir texto en columnas') : t('Importar texto')} onClose={onClose} width={720} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" disabled={!lines.length} onClick={go}>{mode === 'columns' ? t('Finalizar') : t('Importar')}</Button></>}>
      {mode === 'import' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
          <Button onClick={() => input.current?.click()}>{t('Elegir archivo…')}</Button>
          <span>{fileName || t('Ningún archivo')}</span>
          <input ref={input} type="file" hidden aria-label={t('Archivo de texto')} accept=".txt,.csv,.tsv,.prn,.dat,text/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setBytes(new Uint8Array(await f.arrayBuffer())); setFileName(f.name); } e.target.value = ''; }} />
          <label htmlFor="sp-enc">{t('Origen del archivo')}</label>
          <Select id="sp-enc" value={encoding} onChange={(_e, v) => setEncoding(v.value)}>{ENCODINGS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select>
          <label htmlFor="sp-start">{t('Comenzar a importar en la fila')}</label>
          <Input id="sp-start" style={{ width: 70 }} value={startRow} onChange={(_e, v) => setStartRow(v.value)} />
        </div>
      )}
      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend>{t('Tipo de los datos originales')}</legend>
        <RadioGroup layout="horizontal" value={o.kind} onChange={(_e, v) => setO({ ...o, kind: v.value as SplitOptions['kind'] })}>
          <Radio value="delimited" label={t('Delimitados')} />
          <Radio value="fixed" label={t('Ancho fijo')} />
        </RadioGroup>
      </fieldset>
      {o.kind === 'delimited' ? (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' }}>
          {num('tab', 'Tabulación')}{num('semicolon', 'Punto y coma')}{num('comma', 'Coma')}{num('space', 'Espacio')}
          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            <Checkbox checked={o.other !== ''} onChange={(_e, v) => setO({ ...o, other: v.checked ? '|' : '' })} label={t('Otro')} />
            <Input aria-label={t('Otro delimitador')} style={{ width: 50 }} maxLength={1} value={o.other} onChange={(_e, v) => setO({ ...o, other: v.value })} />
          </span>
          <Checkbox checked={o.consecutive} onChange={(_e, v) => setO({ ...o, consecutive: !!v.checked })} label={t('Considerar separadores consecutivos como uno solo')} />
          <label htmlFor="sp-q">{t('Calificador de texto')}</label>
          <Select id="sp-q" value={o.qualifier} onChange={(_e, v) => setO({ ...o, qualifier: v.value as SplitOptions['qualifier'] })}>
            <option value={'"'}>{'"'}</option><option value="'">{"'"}</option><option value="">{t('{ninguno}')}</option>
          </Select>
        </div>
      ) : (
        <div style={{ margin: '8px 0' }}>
          <label htmlFor="sp-breaks">{t('Posiciones de corte (número de carácter, separadas por comas)')}</label>
          <Input id="sp-breaks" value={breaks} onChange={(_e, v) => setBreaks(v.value)} />
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
        <label htmlFor="sp-col">{t('Formato de los datos en columnas')}</label>
        <Select id="sp-col" value={String(colSel)} onChange={(_e, v) => setColSel(Number(v.value))}>
          {Array.from({ length: cols }, (_x, i) => <option key={i} value={i}>{t('Columna {n}', { n: i + 1 })}</option>)}
        </Select>
        <Select aria-label={t('Tipo de la columna')} value={o.types[colSel] ?? 'general'} onChange={(_e, v) => setType(colSel, v.value as ColType)}>
          {TYPES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </Select>
      </div>
      <div style={{ overflow: 'auto', maxHeight: 150, border: '1px solid var(--colorNeutralStroke2)' }} data-testid="split-preview">
        <table style={{ borderCollapse: 'collapse', fontSize: 12 }}>
          <tbody>{preview.map((p, i) => <tr key={i}>{Array.from({ length: cols }, (_x, j) => <td key={j} style={{ border: '1px solid var(--colorNeutralStroke2)', padding: '1px 6px', opacity: o.types[j] === 'skip' ? 0.4 : 1 }}>{p[j] ?? ''}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
        <label htmlFor="sp-dest">{t('Destino')}</label>
        <Input id="sp-dest" style={{ width: 110 }} value={dest} onChange={(_e, v) => setDest(v.value)} />
        <Checkbox checked={confirm} onChange={(_e, v) => setConfirm(!!v.checked)} label={t('Reemplazar el contenido de las celdas de destino')} />
      </div>
      {error && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{error}</p>}
    </Modal>
  );
}
