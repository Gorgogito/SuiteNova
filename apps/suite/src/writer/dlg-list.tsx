import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { levelLabel, plainLevel, type ListLevel } from '@suitenova/writer-core';
import { useState } from 'react';
import { applyLevels, applyListStyle, currentList, runList } from './commands-list';
import type { WriterUI } from './commands';
import { Modal } from './dialogs';
import { restartNumbering, updateListsOfStyle } from './list-ops';
import { BULLET_CHOICES, NUMBER_FORMATS, withLevel } from './list-presets';
import { applyListDef } from './list-ops';

const STORE = 'nova.writer.listStyles';
const CM = 72 / 2.54;
const cm = (pt: number): number => Math.round((pt / CM) * 100) / 100;

interface SavedStyle {
  name: string;
  levels: ListLevel[];
}

export function savedListStyles(): SavedStyle[] {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) ?? '[]') as SavedStyle[];
    return Array.isArray(list) ? list.filter((s) => s.name && s.levels?.length === 9) : [];
  } catch {
    return [];
  }
}

const HEADING_LINKS: [string, string][] = [['', 'Ninguno'], ...[1, 2, 3, 4, 5, 6].map((n): [string, string] => [`Heading${n}`, `Título ${n}`])];

export type ListDialogMode = 'bullet' | 'number' | 'multi' | 'value';

function ValueDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const [value, setValue] = useState(1);
  return (
    <Modal
      title={t('Establecer valor de numeración')}
      onClose={onClose}
      width={360}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button
            appearance="primary"
            disabled={!(value >= 0)}
            onClick={() => {
              onClose();
              runList(ui, () => restartNumbering(ui.ctl.mainState!, Math.floor(value)));
            }}
          >
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <label className="nc-field">
        <span>{t('Empezar en')}</span>
        <input type="number" min={0} aria-label={t('Empezar en')} value={value} onChange={(e) => setValue(Number(e.target.value))} />
      </label>
    </Modal>
  );
}

function DefineDialog({ ui, mode, onClose }: { ui: WriterUI; mode: 'bullet' | 'number' | 'multi'; onClose: () => void }) {
  const [cur] = useState(() => currentList(ui));
  const [levels, setLevels] = useState<ListLevel[]>(() => {
    const bullet = mode === 'bullet';
    const base = cur.def?.levels ?? Array.from({ length: 9 }, (_, i) => plainLevel(cur.def ? cur.bullet : bullet, 'decimal', i));
    return base.map((l, i) => {
      if (i !== cur.depth || mode === 'multi') return { ...l };
      if (bullet) return l.fmt === 'bullet' ? { ...l } : { ...l, fmt: 'bullet', text: '•' };
      return l.fmt === 'bullet' ? { ...l, fmt: 'decimal', text: `%${i + 1}.`, font: undefined, picture: undefined } : { ...l };
    });
  });
  const [at, setAt] = useState(cur.depth);
  const [saveAs, setSaveAs] = useState('');
  // the styles of the document first, then those kept on this computer
  const [saved, setSaved] = useState<SavedStyle[]>(() => [...ui.ctl.listStyles, ...savedListStyles().filter((s) => !ui.ctl.listStyles.some((d) => d.name === s.name))]);
  const level = levels[at]!;
  const set = (patch: Partial<ListLevel>) => setLevels(levels.map((l, i) => (i === at ? { ...l, ...patch } : l)));
  const bullet = level.fmt === 'bullet';

  const apply = () => {
    onClose();
    const name = saveAs.trim();
    if (name) localStorage.setItem(STORE, JSON.stringify([...savedListStyles().filter((s) => s.name !== name), { name, levels }]));
    if (mode === 'multi') return name ? applyListStyle(ui, { name, levels }) : applyLevels(ui, levels);
    const def = withLevel(cur.def, cur.def ? cur.bullet : mode === 'bullet', at, levels[at]!);
    // the level as chosen, font and picture included
    def.levels[at] = levels[at]!;
    runList(ui, () => applyListDef(ui.ctl.mainState!, def));
  };

  const remove = () => {
    const name = saveAs.trim();
    localStorage.setItem(STORE, JSON.stringify(savedListStyles().filter((s) => s.name !== name)));
    ui.ctl.deleteListStyle(name);
    runList(ui, () => updateListsOfStyle(ui.ctl.mainState!, name, null));
    setSaved(saved.filter((s) => s.name !== name));
    setSaveAs('');
  };

  const picture = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => set({ fmt: 'bullet', text: '•', font: undefined, picture: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const preview = Array.from({ length: mode === 'multi' ? 4 : 1 }, (_, k) => (mode === 'multi' ? k : at));
  const title = mode === 'multi' ? 'Definir nueva lista multinivel' : mode === 'bullet' ? 'Definir nueva viñeta' : 'Definir nuevo formato de número';

  return (
    <Modal
      title={t(title)}
      onClose={onClose}
      width={560}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={apply}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {mode === 'multi' && (
          <label className="nc-field" style={{ width: 90, flex: 'none' }}>
            <span>{t('Nivel')}</span>
            <select aria-label={t('Nivel')} value={at} onChange={(e) => setAt(Number(e.target.value))}>
              {levels.map((_, i) => (
                <option key={i} value={i}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        {mode !== 'bullet' && (
          <label className="nc-field">
            <span>{t('Estilo de número')}</span>
            <select aria-label={t('Estilo de número')} value={level.fmt} onChange={(e) => set(e.target.value === 'bullet' ? { fmt: 'bullet', text: '•' } : { fmt: e.target.value, ...(bullet ? { text: `%${at + 1}.`, font: undefined, picture: undefined } : {}) })}>
              {NUMBER_FORMATS.map(([id, label]) => (
                <option key={id} value={id}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="nc-field" style={{ width: 170, flex: 'none' }}>
          <span>{t(bullet ? 'Carácter' : 'Texto del número')}</span>
          <input aria-label={t(bullet ? 'Carácter' : 'Texto del número')} value={level.text} onChange={(e) => set({ text: e.target.value, ...(bullet ? { picture: undefined } : {}) })} />
        </label>
        {!bullet && (
          <label className="nc-field" style={{ width: 90, flex: 'none' }}>
            <span>{t('Empezar en')}</span>
            <input type="number" min={0} aria-label={t('Empezar en')} value={level.start} onChange={(e) => set({ start: Number(e.target.value) })} />
          </label>
        )}
        <label className="nc-field" style={{ width: 160, flex: 'none' }}>
          <span>{t('Fuente')}</span>
          <input aria-label={t('Fuente del número')} value={level.font ?? ''} placeholder={t('La del párrafo')} onChange={(e) => set({ font: e.target.value || undefined })} />
        </label>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" checked={!!level.bold} onChange={(e) => set({ bold: e.target.checked || undefined })} />
          {t('Negrita')}
        </label>
      </div>
      {bullet && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
          {BULLET_CHOICES.map((b) => (
            <Button key={b.id} size="small" aria-label={t(b.label)} onClick={() => set({ text: b.char, font: undefined, picture: undefined })}>
              {b.char}
            </Button>
          ))}
          <label className="nc-field" style={{ marginLeft: 8 }}>
            <span>{t('Imagen como viñeta')}</span>
            <input type="file" accept="image/png,image/jpeg,image/gif" aria-label={t('Imagen como viñeta')} onChange={(e) => picture(e.target.files?.[0])} />
          </label>
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8, alignItems: 'flex-end' }}>
        <label className="nc-field" style={{ width: 130, flex: 'none' }}>
          <span>{t('Posición del texto (cm)')}</span>
          <input type="number" step={0.25} min={0} aria-label={t('Posición del texto en centímetros')} value={cm(level.left)} onChange={(e) => set({ left: Number(e.target.value) * CM })} />
        </label>
        <label className="nc-field" style={{ width: 130, flex: 'none' }}>
          <span>{t('Alineación del número (cm)')}</span>
          <input type="number" step={0.25} aria-label={t('Posición del número en centímetros')} value={cm(level.left - level.hanging)} onChange={(e) => set({ hanging: level.left - Number(e.target.value) * CM })} />
        </label>
        {mode === 'multi' && (
          <label className="nc-field">
            <span>{t('Vincular nivel al estilo')}</span>
            <select aria-label={t('Vincular nivel al estilo')} value={level.style ?? ''} onChange={(e) => set({ style: e.target.value || undefined })}>
              {HEADING_LINKS.map(([id, label]) => (
                <option key={id} value={id}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div aria-label={t('Vista previa de la lista')} style={{ border: '1px solid var(--colorNeutralStroke1)', borderRadius: 4, padding: 8, marginTop: 10 }}>
        {preview.map((i) => (
          <div key={i} style={{ paddingLeft: Math.max(0, levels[i]!.left - levels[i]!.hanging), whiteSpace: 'nowrap', overflow: 'hidden' }}>
            <span style={{ fontFamily: levels[i]!.font, fontWeight: levels[i]!.bold ? 700 : undefined, display: 'inline-block', minWidth: Math.max(18, levels[i]!.hanging) }}>
              {levels[i]!.picture ? <img src={levels[i]!.picture} alt="" style={{ width: '0.75em' }} /> : levelLabel(levels, i, levels.map((l) => l.start))}
            </span>
            {levels[i]!.style ? t(HEADING_LINKS.find(([id]) => id === levels[i]!.style)?.[1] ?? '') : t('Texto de ejemplo')}
          </div>
        ))}
      </div>
      {mode === 'multi' && (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, alignItems: 'flex-end' }}>
          {saved.length > 0 && (
            <label className="nc-field">
              <span>{t('Estilos de lista guardados')}</span>
              <select aria-label={t('Estilos de lista guardados')} value="" onChange={(e) => { const found = saved.find((s) => s.name === e.target.value); if (found) { setLevels(found.levels); setSaveAs(found.name); } }}>
                <option value="">{t('Elegir…')}</option>
                {saved.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="nc-field">
            <span>{t('Guardar como estilo de lista')}</span>
            <input aria-label={t('Nombre del estilo de lista')} value={saveAs} placeholder={t('Nombre (opcional)')} onChange={(e) => setSaveAs(e.target.value)} />
          </label>
          {saved.some((s) => s.name === saveAs.trim()) && <Button onClick={remove}>{t('Eliminar estilo')}</Button>}
        </div>
      )}
    </Modal>
  );
}

export function ListDialog({ ui, mode, onClose }: { ui: WriterUI; mode: ListDialogMode; onClose: () => void }) {
  return mode === 'value' ? <ValueDialog ui={ui} onClose={onClose} /> : <DefineDialog ui={ui} mode={mode} onClose={onClose} />;
}
