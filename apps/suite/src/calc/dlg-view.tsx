import { Button, Input, Radio, RadioGroup, Select } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { useState } from 'react';
import type { CalcUI } from './commands';
import { focusGridSoon, Modal } from './modal';
import { buildLayout, colX, rowY } from './render';

/** The zoom (percent) at which the selection fills the visible grid. */
export function zoomToSelection(ui: CalcUI): number {
  const d = ui.doc;
  const el = document.querySelector('.calc-grid');
  const r = d.activeRange;
  const l = buildLayout(d, 1);
  const w = colX(l, r.c2 + 1) - colX(l, r.c1);
  const h = rowY(l, r.r2 + 1) - rowY(l, r.r1);
  if (!el || w <= 0 || h <= 0) return 100;
  const z = Math.min((el.clientWidth - l.headerW - 20) / w, (el.clientHeight - l.headerH - 20) / h) * 100;
  return Math.max(10, Math.min(400, Math.floor(z)));
}

export function UnhideSheetDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const hidden = d.wb.sheets.filter((s) => s.state === 'hidden');
  const [sel, setSel] = useState(hidden[0]?.id ?? 0);
  return (
    <Modal title={t('Mostrar hoja')} onClose={onClose} width={340} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" disabled={!hidden.length} onClick={() => { d.unhideSheet(sel); onClose(); focusGridSoon(); }}>{t('Aceptar')}</Button></>}>
      {hidden.length ? (
        <RadioGroup value={String(sel)} onChange={(_e, v) => setSel(Number(v.value))} aria-label={t('Hojas ocultas')}>
          {hidden.map((s) => <Radio key={s.id} value={String(s.id)} label={s.name} />)}
        </RadioGroup>
      ) : <p>{t('No hay hojas ocultas.')}</p>}
    </Modal>
  );
}

export function MoveCopyDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [before, setBefore] = useState('end');
  const [copy, setCopy] = useState(false);
  const others = d.wb.sheets.filter((s) => s.id !== d.activeSheetId && !s.state);
  return (
    <Modal title={t('Mover o copiar')} onClose={onClose} width={380} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={() => { d.moveCopySheet(d.activeSheetId, before === 'end' ? null : Number(before), copy); onClose(); focusGridSoon(); }}>{t('Aceptar')}</Button></>}>
      <p style={{ margin: '0 0 8px' }}>{t('Hoja: {name}', { name: d.sheet.name })}</p>
      <label htmlFor="mc-before">{t('Antes de la hoja')}</label>
      <Select id="mc-before" value={before} onChange={(_e, v) => setBefore(v.value)}>
        {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        <option value="end">{t('(mover al final)')}</option>
      </Select>
      <label style={{ display: 'flex', gap: 6, marginTop: 8 }}><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />{t('Crear una copia')}</label>
    </Modal>
  );
}

export function ZoomDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const [choice, setChoice] = useState(['200', '100', '75', '50', '25'].includes(String(ui.getZoom())) ? String(ui.getZoom()) : 'custom');
  const [custom, setCustom] = useState(String(ui.getZoom()));
  const apply = () => {
    ui.setZoom(choice === 'fit' ? zoomToSelection(ui) : choice === 'custom' ? Number(custom) || 100 : Number(choice));
    onClose();
    focusGridSoon();
  };
  return (
    <Modal title={t('Zoom')} onClose={onClose} width={320} actions={<><Button onClick={onClose}>{t('Cancelar')}</Button><Button appearance="primary" onClick={apply}>{t('Aceptar')}</Button></>}>
      <RadioGroup value={choice} onChange={(_e, v) => setChoice(v.value)}>
        {['200', '100', '75', '50', '25'].map((z) => <Radio key={z} value={z} label={`${z} %`} />)}
        <Radio value="fit" label={t('Ajustar la selección')} />
        <Radio value="custom" label={t('Personalizado')} />
      </RadioGroup>
      <Input aria-label={t('Zoom personalizado (%)')} disabled={choice !== 'custom'} style={{ width: 90, marginTop: 6 }} value={custom} onChange={(_e, v) => setCustom(v.value)} />
    </Modal>
  );
}

export function CustomViewsDialog({ ui, onClose }: { ui: CalcUI; onClose: () => void }) {
  const d = ui.doc;
  const [, bump] = useState(0);
  const list = d.customViews.filter((v) => v.sheetId === d.activeSheetId);
  const [sel, setSel] = useState(list[0]?.name ?? '');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <Modal title={t('Vistas personalizadas')} onClose={onClose} width={440} actions={<Button onClick={onClose}>{t('Cerrar')}</Button>}>
      <label htmlFor="cv-list">{t('Vistas')}</label>
      <Select id="cv-list" value={sel} onChange={(_e, v) => setSel(v.value)}>
        {list.length === 0 && <option value="">{t('(ninguna)')}</option>}
        {list.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
      </Select>
      <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>
        <Button disabled={!sel} onClick={() => { const z = d.showCustomView(sel, d.activeSheetId); if (z) ui.setZoom(z); onClose(); focusGridSoon(); }}>{t('Mostrar')}</Button>
        <Button disabled={!sel} onClick={() => { d.deleteCustomView(sel, d.activeSheetId); setSel(''); bump((n) => n + 1); }}>{t('Eliminar')}</Button>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <Input aria-label={t('Nombre de la vista')} style={{ flex: 1 }} value={name} onChange={(_e, v) => setName(v.value)} />
        <Button onClick={() => { const e = d.saveCustomView(name, ui.getZoom()); setMsg(e ?? ''); if (!e) { setSel(name.trim()); setName(''); bump((n) => n + 1); } }}>{t('Agregar')}</Button>
      </div>
      <p style={{ marginBottom: 0 }}>{t('Una vista guarda las filas y columnas ocultas, el filtro, la configuración de impresión, la selección y el zoom de esta hoja. No se guarda en el archivo.')}</p>
      {msg && <p role="alert" style={{ color: 'var(--colorPaletteRedForeground1)' }}>{msg}</p>}
    </Modal>
  );
}
