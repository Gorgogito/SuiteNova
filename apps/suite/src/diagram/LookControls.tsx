import { Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, Popover, PopoverSurface, PopoverTrigger } from '@fluentui/react-components';
import { Icon, t } from '@suitenova/core-ui';
import { FIELDS, QUICK_COLORS, QUICK_KINDS, quickLook, type QuickColor, type QuickKind } from '@suitenova/diagram-core';
import { ChevronDown } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import '../themes/messages';
import type { DiagramCtl } from './ctl';

export const KIND_NAME: Record<QuickKind, string> = { outline: 'Solo contorno', subtle: 'Sutil', gradient: 'Con degradado', filled: 'Relleno sólido', intense: 'Intenso' };
export const COLOR_NAME: Record<QuickColor, string> = { dk1: 'Neutro', accent1: 'Énfasis 1', accent2: 'Énfasis 2', accent3: 'Énfasis 3', accent4: 'Énfasis 4', accent5: 'Énfasis 5', accent6: 'Énfasis 6' };
export const FIELD_LABEL: Record<(typeof FIELDS)[number], string> = { 'página': 'Número de página', 'páginas': 'Número de páginas', 'nombre de página': 'Nombre de la página', fecha: 'Fecha', hora: 'Hora', documento: 'Nombre del documento' };

export const GRADIENTS = ['none', 'down', 'right', 'diagonal', 'radial'] as const;
export type GradientKind = (typeof GRADIENTS)[number];
export const GRADIENT_LABEL: Record<GradientKind, string> = { none: 'Sin degradado', down: 'Degradado hacia abajo', right: 'Degradado hacia la derecha', diagonal: 'Degradado en diagonal', radial: 'Degradado desde el centro' };
export const TRANSPARENCIES = [0, 25, 50, 75];

/** The quick styles of the theme of the page: a column for each colour, a row for each way of using it. */
export function QuickStyleGallery({ ctl }: { ctl: DiagramCtl }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const [open, setOpen] = useState(false);
  const theme = ctl.basePage.theme;
  const off = !ctl.selShapes.length;
  const current = ctl.selectedShapes()[0]?.quick;
  return (
    <Popover open={open} onOpenChange={(_e, d) => setOpen(d.open)} positioning="below-start">
      <PopoverTrigger disableButtonEnhancement>
        <button type="button" className="nv-btn nv-btn--large nv-btn--menu" aria-haspopup="dialog" aria-label={t('Estilos rápidos')} title={t('Estilos rápidos')} disabled={off}>
          <Icon name="quickStyles" size={28} />
          <span className="nv-btn__label">
            {t('Estilos rápidos')} <ChevronDown size={11} />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverSurface>
        <div className="dg-quickgrid" role="listbox" aria-label={t('Estilos rápidos')}>
          {QUICK_KINDS.flatMap((kind) =>
            QUICK_COLORS.map((color) => {
              const q = quickLook(theme, { color, kind });
              const g = q.style.gradient;
              const name = `${t(KIND_NAME[kind])}, ${t(COLOR_NAME[color])}`;
              return (
                <button
                  key={`${kind}-${color}`}
                  type="button"
                  role="option"
                  aria-selected={current?.color === color && current.kind === kind}
                  aria-label={name}
                  title={name}
                  data-quick-style={`${kind}-${color}`}
                  style={{
                    background: g ? `linear-gradient(180deg, ${q.style.fill}, ${g.color})` : q.style.fill,
                    borderColor: q.style.stroke === 'none' ? q.style.fill : q.style.stroke,
                    borderWidth: kind === 'outline' ? 2 : 1,
                    color: q.text,
                    boxShadow: q.style.shadow ? '2px 2px 3px rgba(0,0,0,0.4)' : undefined,
                  }}
                  onClick={() => {
                    ctl.applyQuick({ color, kind });
                    setOpen(false);
                  }}
                >
                  Aa
                </button>
              );
            }),
          )}
        </div>
      </PopoverSurface>
    </Popover>
  );
}

/** Under the colours of the fill: the shading and the transparency of the selected shapes. */
export function FillExtras({ ctl, close }: { ctl: DiagramCtl; close: () => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const s = ctl.selectedShapes()[0];
  const g = s?.style.gradient;
  const now: GradientKind = !g ? 'none' : g.radial ? 'radial' : g.angle === 0 ? 'right' : g.angle === 45 ? 'diagonal' : 'down';
  const clear = Math.round((1 - (s?.style.opacity ?? 1)) * 100);
  return (
    <div className="dg-fillextras">
      <strong>{t('Degradado')}</strong>
      <div className="dg-fillextras__row">
        {GRADIENTS.map((k) => (
          <button key={k} type="button" className="dg-gradbtn" data-gradient={k} aria-pressed={!!s && now === k} aria-label={t(GRADIENT_LABEL[k])} title={t(GRADIENT_LABEL[k])} disabled={!s} onClick={() => ctl.setGradient(k)} />
        ))}
        <label className="dg-customcolor">
          {t('Segundo color')}
          <input type="color" aria-label={t('Segundo color del relleno')} disabled={!g} value={g?.color ?? '#ffffff'} onChange={(e) => ctl.setGradientColor(e.target.value)} />
        </label>
      </div>
      <strong>{t('Transparencia')}</strong>
      <div className="dg-fillextras__row">
        {TRANSPARENCIES.map((n) => (
          <button
            key={n}
            type="button"
            className="nv-btn nv-btn--small"
            aria-pressed={!!s && clear === n}
            disabled={!s}
            onClick={() => {
              ctl.setOpacity(1 - n / 100);
              close();
            }}
          >
            {n} %
          </button>
        ))}
      </div>
    </div>
  );
}

/** «Campo»: what it inserts goes where the text is being written, or into the selected shapes. */
export function FieldMenu({ ctl }: { ctl: DiagramCtl }) {
  return (
    // opening it does not close the text being written
    <div data-keeps-text>
      <Menu positioning="below-start">
        <MenuTrigger disableButtonEnhancement>
          <button type="button" className="nv-btn nv-btn--large nv-btn--menu" aria-haspopup="menu" aria-label={t('Campo')} title={t('Campo')}>
            <Icon name="field" size={28} />
            <span className="nv-btn__label">
              {t('Campo')} <ChevronDown size={11} />
            </span>
          </button>
        </MenuTrigger>
        <MenuPopover>
          <MenuList>
            {FIELDS.map((f) => (
              <MenuItem key={f} onClick={() => ctl.insertField(f)}>
                {t(FIELD_LABEL[f])}
              </MenuItem>
            ))}
          </MenuList>
        </MenuPopover>
      </Menu>
    </div>
  );
}
