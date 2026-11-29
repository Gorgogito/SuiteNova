import { Button, DialogActions, DialogContent, DialogTitle, Input } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { PAGE_SIZES, PAPERS, UNITS, backgroundChain, defaultPrint, exportArea, fromUnit, printLayout, printablePage, scaleOf, showUnit, unitOf, type PrintSetup, type Unit } from '@suitenova/diagram-core';
import { useState } from 'react';
import type { DiagramCtl } from './ctl';

export const UNIT_LABEL: Record<Unit, string> = { px: 'Píxeles', mm: 'Milímetros', cm: 'Centímetros', in: 'Pulgadas', m: 'Metros', ft: 'Pies' };

const num = (v: string) => Number(v.trim().replace(',', '.'));

/** Size, grid, units and scale, colour and background of the page on screen. */
export function PageSetup({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  const p = ctl.basePage;
  const [units, setUnits] = useState<Unit>(unitOf(p));
  const [scale, setScale] = useState(String(scaleOf(p)));
  // what is typed is kept in pixels of paper, so that changing the unit or the scale does not change the page
  const [size, setSize] = useState({ width: p.width, height: p.height, grid: p.grid });
  const [drafts, setDrafts] = useState<{ width?: string; height?: string; grid?: string }>({});
  const [spread, setSpread] = useState(String(p.spread ?? 10));
  const [bg, setBg] = useState(p.background);
  const [back, setBack] = useState(p.backPage ?? '');
  const [isBack, setIsBack] = useState(!!p.isBackground);
  const [err, setErr] = useState('');
  const real = num(scale);
  const measure = { units, scale: real > 0 ? real : 1 };
  const preset = Object.entries(PAGE_SIZES).find(([, [a, b]]) => (a === size.width && b === size.height) || (b === size.width && a === size.height))?.[0] ?? '';
  const backs = ctl.diagram.pages.filter((x) => x.isBackground && x.id !== p.id);
  const shown = (k: 'width' | 'height' | 'grid') => drafts[k] ?? showUnit(measure, size[k]);
  const type = (k: 'width' | 'height' | 'grid', v: string) => {
    setDrafts((d) => ({ ...d, [k]: v }));
    const n = num(v);
    if (v.trim() && Number.isFinite(n)) setSize((s) => ({ ...s, [k]: Math.round(fromUnit(measure, n) * 100) / 100 }));
    else setSize((s) => ({ ...s, [k]: NaN }));
  };
  const ok = () => {
    if (!(real >= 0.001 && real <= 100000)) return setErr('La escala debe estar entre 0,001 y 100000.');
    const W = Math.round(size.width);
    const H = Math.round(size.height);
    const G = Math.round(size.grid * 100) / 100;
    // a page that is already larger (a drawing from a large table) can stay as it is
    const fits = (v: number, now: number) => v >= 100 && (v <= 20000 || v === Math.round(now));
    if (!(fits(W, p.width) && fits(H, p.height))) return setErr(t('El ancho y el alto deben estar entre {a} y {b} {u}.', { a: showUnit(measure, 100), b: showUnit(measure, 20000), u: units }));
    if (!(G >= 0 && G <= 200)) return setErr(t('La cuadrícula debe estar entre 0 y {b} {u}.', { b: showUnit(measure, 200), u: units }));
    const S = num(spread);
    if (!(S >= 0 && S <= 60)) return setErr('La separación de conectores debe estar entre 0 y 60 px.');
    const problem = ctl.setupPage({ width: W, height: H, grid: G, background: bg, spread: S, units: units === 'px' ? undefined : units, scale: real === 1 ? undefined : real }, { back: back || null, isBackground: isBack });
    if (problem) return setErr(problem);
    onClose();
  };
  return (
    <>
      <DialogTitle>{t('Configurar página')}</DialogTitle>
      <DialogContent>
        <div className="dg-form">
          <label htmlFor="dg-pg-preset">{t('Tamaño predefinido')}</label>
          <select
            id="dg-pg-preset"
            className="nv-select"
            value={preset}
            onChange={(e) => {
              const [a, b] = PAGE_SIZES[e.target.value] ?? [size.width, size.height];
              // keep the current orientation
              const land = p.width >= p.height;
              setSize((s) => ({ ...s, width: land ? Math.max(a, b) : Math.min(a, b), height: land ? Math.min(a, b) : Math.max(a, b) }));
              setDrafts((d) => ({ grid: d.grid }));
            }}
          >
            <option value="">{t('Personalizado')}</option>
            {Object.keys(PAGE_SIZES).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <label htmlFor="dg-pg-units">{t('Unidades')}</label>
          <select
            id="dg-pg-units"
            className="nv-select"
            value={units}
            onChange={(e) => {
              setUnits(e.target.value as Unit);
              setDrafts({});
            }}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t(UNIT_LABEL[u])}
              </option>
            ))}
          </select>
          <label htmlFor="dg-pg-scale">{t('Escala del dibujo (1 : n)')}</label>
          <Input
            id="dg-pg-scale"
            value={scale}
            onChange={(_e, d) => {
              setScale(d.value);
              setDrafts({});
            }}
          />
          <label htmlFor="dg-pg-w">{t('Ancho ({u})', { u: units })}</label>
          <Input id="dg-pg-w" value={shown('width')} onChange={(_e, d) => type('width', d.value)} />
          <label htmlFor="dg-pg-h">{t('Alto ({u})', { u: units })}</label>
          <Input id="dg-pg-h" value={shown('height')} onChange={(_e, d) => type('height', d.value)} />
          <label htmlFor="dg-pg-grid">{t('Cuadrícula ({u}, 0 = ninguna)', { u: units })}</label>
          <Input id="dg-pg-grid" value={shown('grid')} onChange={(_e, d) => type('grid', d.value)} />
          <label htmlFor="dg-pg-spread">{t('Separación de conectores en un mismo punto (px, 0 = juntos)')}</label>
          <Input id="dg-pg-spread" value={spread} onChange={(_e, d) => setSpread(d.value)} />
          <label htmlFor="dg-pg-bg">{t('Color de fondo')}</label>
          <input id="dg-pg-bg" type="color" value={/^#[0-9a-f]{6}$/i.test(bg) ? bg : '#ffffff'} onChange={(e) => setBg(e.target.value)} />
          <label htmlFor="dg-pg-back">{t('Página de fondo')}</label>
          <select id="dg-pg-back" className="nv-select" value={back} onChange={(e) => setBack(e.target.value)}>
            <option value="">{t('Ninguna')}</option>
            {backs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <span />
          <label>
            <input type="checkbox" checked={isBack} onChange={(e) => setIsBack(e.target.checked)} /> {t('Esta página es un fondo de otras (no se imprime ni se numera)')}
          </label>
        </div>
        {err && <p role="alert" className="dg-error">{t(err)}</p>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button appearance="primary" onClick={ok}>
          {t('Aceptar')}
        </Button>
      </DialogActions>
    </>
  );
}

const PAPER_LABEL = (k: string) => (k === 'page' ? t('Del tamaño de la página') : k);

/** How the page on screen goes onto paper, with a picture of the sheets it takes. */
export function PrintForm({ ctl, onClose, onPrint }: { ctl: DiagramCtl; onClose: () => void; onPrint: () => void }) {
  const page = ctl.basePage;
  const [setup, setSetup] = useState<PrintSetup>(page.print ?? defaultPrint());
  const [margin, setMargin] = useState(String(Math.round(((page.print?.margin ?? 0) * 25.4) / 96)));
  const mm = num(margin);
  const now: PrintSetup = { ...setup, margin: Math.round((Math.max(0, Number.isFinite(mm) ? mm : 0) * 96) / 25.4) };
  const set = (patch: Partial<PrintSetup>) => setSetup((s) => ({ ...s, ...patch }));
  const area = exportArea(printablePage(page), { backgrounds: backgroundChain(ctl.diagram, page) });
  const layout = printLayout({ ...page, print: now }, area);
  // the picture of the sheets: the paper one after another, each with the part of the drawing it takes
  const whole = { w: layout.across * layout.width, h: layout.down * layout.height };
  const k = Math.min(260 / whole.w, 180 / whole.h);
  const parts = layout.sheets.map(({ view }, i) => {
    const x = (i % layout.across) * layout.width;
    const y = Math.floor(i / layout.across) * layout.height;
    const x0 = Math.max(view.x, area.x);
    const y0 = Math.max(view.y, area.y);
    const w = Math.min(view.x + view.w, area.x + area.w) - x0;
    const h = Math.min(view.y + view.h, area.y + area.h) - y0;
    return { x, y, drawn: w > 0 && h > 0 ? { x: x + layout.margin + (x0 - view.x) * layout.scale, y: y + layout.margin + (y0 - view.y) * layout.scale, w: w * layout.scale, h: h * layout.scale } : null };
  });
  const apply = () => {
    const d = defaultPrint();
    const usual = (Object.keys(d) as (keyof PrintSetup)[]).every((key) => d[key] === now[key]);
    ctl.setPrint(usual ? undefined : now);
  };
  const whole1 = (v: string, hi: number) => Math.min(hi, Math.max(1, Math.round(num(v)) || 1));
  return (
    <>
      <DialogTitle>{t('Configurar impresión')}</DialogTitle>
      <DialogContent>
        <div className="dg-form">
          <label htmlFor="dg-pr-paper">{t('Papel')}</label>
          <select id="dg-pr-paper" className="nv-select" value={setup.paper} onChange={(e) => set({ paper: e.target.value, ...(e.target.value !== 'page' && setup.paper === 'page' ? { landscape: page.width >= page.height } : {}) })}>
            {PAPERS.map((x) => (
              <option key={x} value={x}>
                {PAPER_LABEL(x)}
              </option>
            ))}
          </select>
          <label htmlFor="dg-pr-orient">{t('Orientación')}</label>
          <select id="dg-pr-orient" className="nv-select" value={setup.landscape ? 'l' : 'p'} disabled={setup.paper === 'page'} onChange={(e) => set({ landscape: e.target.value === 'l' })}>
            <option value="p">{t('Orientación vertical')}</option>
            <option value="l">{t('Orientación horizontal')}</option>
          </select>
          <label htmlFor="dg-pr-mode">{t('Tamaño del dibujo')}</label>
          <select id="dg-pr-mode" className="nv-select" value={setup.mode} onChange={(e) => set({ mode: e.target.value as PrintSetup['mode'] })}>
            <option value="scale">{t('A una escala (con las hojas que haga falta)')}</option>
            <option value="fit">{t('Ajustar a un número de hojas')}</option>
          </select>
          {setup.mode === 'scale' ? (
            <>
              <label htmlFor="dg-pr-scale">{t('Escala (%)')}</label>
              <input id="dg-pr-scale" type="number" min={5} max={1000} value={setup.scale} onChange={(e) => set({ scale: Math.min(1000, Math.max(5, num(e.target.value) || 100)) })} />
            </>
          ) : (
            <>
              <label htmlFor="dg-pr-across">{t('Hojas a lo ancho')}</label>
              <input id="dg-pr-across" type="number" min={1} max={10} value={setup.across} onChange={(e) => set({ across: whole1(e.target.value, 10) })} />
              <label htmlFor="dg-pr-down">{t('Hojas a lo alto')}</label>
              <input id="dg-pr-down" type="number" min={1} max={10} value={setup.down} onChange={(e) => set({ down: whole1(e.target.value, 10) })} />
            </>
          )}
          <label htmlFor="dg-pr-margin">{t('Márgenes (mm)')}</label>
          <input id="dg-pr-margin" type="number" min={0} max={100} value={margin} onChange={(e) => setMargin(e.target.value)} />
        </div>
        <p role="status" data-testid="print-sheets">
          {layout.sheets.length === 1 ? t('1 hoja') : t('{n} hojas ({a} × {b})', { n: layout.sheets.length, a: layout.across, b: layout.down })} · {t('dibujo al {p} %', { p: Math.round(layout.scale * 100) })}
        </p>
        <svg className="dg-sheets" width={whole.w * k + 2} height={whole.h * k + 2} role="img" aria-label={t('Vista de las hojas')}>
          {parts.map((s, i) => (
            <g key={i}>
              <rect x={1 + s.x * k} y={1 + s.y * k} width={layout.width * k} height={layout.height * k} className="dg-sheet" />
              {s.drawn && <rect className="dg-sheets__drawing" x={1 + s.drawn.x * k} y={1 + s.drawn.y * k} width={s.drawn.w * k} height={s.drawn.h * k} />}
            </g>
          ))}
        </svg>
        <p className="dg-side__note">{t('Cada página guarda su configuración. Lo que hagan los márgenes y el papel de la impresora depende de su ventana de impresión.')}</p>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button
          onClick={() => {
            apply();
            onClose();
          }}
        >
          {t('Aceptar')}
        </Button>
        <Button
          appearance="primary"
          onClick={() => {
            apply();
            onClose();
            onPrint();
          }}
        >
          {t('Imprimir')}
        </Button>
      </DialogActions>
    </>
  );
}
