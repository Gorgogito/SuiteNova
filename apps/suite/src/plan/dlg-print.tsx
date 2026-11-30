/** Page setup with its preview, and the picture of the Gantt chart. */
import { Button, DialogActions, DialogContent, DialogTitle, Input } from '@fluentui/react-components';
import { getLocale, t } from '@suitenova/core-ui';
import { MAX_PAGE_SCALE, MIN_PAGE_SCALE, PAGE_FIELDS, PAGE_PLACES, PAPERS, PAPER_NAMES, defaultPage, pageFieldCode, parseDateTime, sanitizePage, type PageField, type PageSetup, type PaperId, type Time } from '@suitenova/plan-core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StickyDialog } from '../mail/StickyDialog';
import type { PlanCtl } from './ctl';
import { pictureScale } from './picture';
import { ganttPictureSvg, ganttPrintHtml, sheetLayout, type PrintInput } from './print';

export interface Range {
  from: Time;
  to: Time;
}

/** Draws the whole chart (or the part between two moments) as it is to be printed. */
export type Capture = (range?: Range) => Promise<PrintInput | null>;

/** Two dates written by hand: the range they mean, nothing when both are empty, or what is wrong. */
export function readRange(from: string, to: string, whole: Range): Range | undefined | string {
  if (!from.trim() && !to.trim()) return undefined;
  const a = from.trim() ? parseDateTime(from, 0) : whole.from;
  const b = to.trim() ? parseDateTime(to, 1439) : whole.to;
  if (a === null || b === null) return 'Escribe las fechas como 14/03/2025.';
  return b > a ? { from: a, to: b } : 'La fecha final debe ser posterior a la inicial.';
}

const PAGE_FIELD_LABELS: Record<PageField, string> = { project: 'Nombre del proyecto', page: 'Número de página', pages: 'Total de páginas', pageOf: 'Página N de M', date: 'Fecha de hoy', time: 'Hora', start: 'Comienzo del proyecto', finish: 'Fin del proyecto', statusDate: 'Fecha de estado' };
const MARGINS = [['top', 'Superior'], ['bottom', 'Inferior'], ['left', 'Izquierdo'], ['right', 'Derecho']] as const;
const PLACE_LABELS = { left: 'Izquierda', center: 'Centro', right: 'Derecha' } as const;
const TABS = [['page', 'Página'], ['margins', 'Márgenes'], ['header', 'Encabezado'], ['footer', 'Pie de página'], ['content', 'Contenido']] as const;
type Tab = (typeof TABS)[number][0];
const PREVIEW_WIDTH = 520;

/** The usual page, with the fields of its header and footer written in the language of the program. */
function usualPage(): PageSetup {
  const d = defaultPage();
  if (getLocale() !== 'en') return d;
  return { ...d, header: { ...d.header, left: pageFieldCode('project', true) }, footer: { ...d.footer, right: pageFieldCode('pageOf', true) } };
}

function PageSetupForm({ ctl, capture, report, onPrint, onClose }: { ctl: PlanCtl; capture: Capture; report: ((setup: PageSetup, width: number) => string | null) | null; onPrint: (setup: PageSetup, input: PrintInput | null) => void; onClose: () => void }) {
  const [setup, setSetup] = useState<PageSetup>(() => ctl.project.page ?? usualPage());
  const [tab, setTab] = useState<Tab>('page');
  const [input, setInput] = useState<PrintInput | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState<Range | undefined>(undefined);
  const [err, setErr] = useState('');
  // numbers are kept as written while they are being typed
  const [typed, setTyped] = useState<Record<string, string>>({});
  const lastText = useRef<{ band: 'header' | 'footer'; place: 'left' | 'center' | 'right' }>({ band: 'header', place: 'left' });
  const gantt = !report;

  useEffect(() => {
    if (!gantt) return;
    let alive = true;
    void capture(range).then((got) => alive && setInput(got));
    return () => {
      alive = false;
    };
  }, [capture, gantt, range]);

  const patch = (p: Partial<PageSetup>) => setSetup((s) => ({ ...s, ...p }));
  const clean = useMemo(() => sanitizePage(setup)!, [setup]);
  const preview = useMemo(() => (report ? report(clean, PREVIEW_WIDTH) : input ? ganttPrintHtml({ ...input, page: clean }, PREVIEW_WIDTH) : null), [report, input, clean]);
  const sheets = useMemo(() => {
    if (!gantt || !input) return null;
    const l = sheetLayout({ ...input, page: clean });
    return { total: l.strips.length * l.down, across: l.strips.length, down: l.down, percent: Math.round(l.scale * 100) };
  }, [gantt, input, clean]);

  const number = (key: string, label: string, value: number, set: (n: number) => void, min: number, max: number) => (
    <label>
      {t(label)}
      <input
        className="nv-select pl-narrow"
        type="number"
        min={min}
        max={max}
        aria-label={t(label)}
        value={typed[key] ?? String(value)}
        onChange={(e) => {
          setTyped((x) => ({ ...x, [key]: e.target.value }));
          const n = Number(e.target.value);
          if (e.target.value.trim() && Number.isFinite(n) && n >= min && n <= max) set(n);
        }}
        onBlur={() => setTyped(({ [key]: _, ...rest }) => rest)}
      />
    </label>
  );

  const save = () => {
    const same = JSON.stringify(clean) === JSON.stringify(ctl.project.page ?? sanitizePage(usualPage()));
    if (!same) ctl.commit({ ...ctl.project, page: clean });
  };

  const applyRange = () => {
    const s = ctl.sched;
    const got = readRange(from, to, { from: s?.start ?? ctl.project.start, to: s?.finish ?? ctl.project.start });
    if (typeof got === 'string') return setErr(got);
    setErr('');
    setRange(got);
  };

  const band = (which: 'header' | 'footer') => (
    <div className="pl-pagefields">
      {PAGE_PLACES.map((place) => (
        <label key={place}>
          {t(PLACE_LABELS[place])}
          <Input value={setup[which][place]} aria-label={`${t(which === 'header' ? 'Encabezado' : 'Pie de página')}: ${t(PLACE_LABELS[place])}`} onFocus={() => (lastText.current = { band: which, place })} onChange={(_e, d) => patch({ [which]: { ...setup[which], [place]: d.value } })} />
        </label>
      ))}
      <label>
        {t('Insertar un campo')}
        <select
          className="nv-select"
          aria-label={t('Insertar un campo')}
          value=""
          onChange={(e) => {
            const place = lastText.current.band === which ? lastText.current.place : 'left';
            const code = pageFieldCode(e.target.value as PageField, getLocale() === 'en');
            patch({ [which]: { ...setup[which], [place]: `${setup[which][place]}${setup[which][place] ? ' ' : ''}${code}` } });
          }}
        >
          <option value="" disabled>
            {t('Elige…')}
          </option>
          {PAGE_FIELDS.map((f) => (
            <option key={f} value={f}>
              {t(PAGE_FIELD_LABELS[f])}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label className="pl-check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} /> {t(label)}
    </label>
  );
  // a report flows from page to page: only the paper and its margins apply to it
  const tabs = TABS.filter(([id]) => gantt || id === 'page' || id === 'margins');

  return (
    <>
      <DialogTitle>{t('Configurar página')}</DialogTitle>
      <DialogContent>
        <div className="pl-pagesetup">
          <div className="pl-pageopts">
            <div className="pl-viewbar" role="tablist" aria-label={t('Configurar página')}>
              {tabs.map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} className={`pl-tab${tab === id ? ' is-on' : ''}`} onClick={() => setTab(id)}>
                  {t(label)}
                </button>
              ))}
            </div>
            {tab === 'page' && (
              <div className="pl-pagefields">
                <label>
                  {t('Papel')}
                  <select className="nv-select" aria-label={t('Papel')} value={setup.paper} onChange={(e) => patch({ paper: e.target.value as PaperId })}>
                    {(Object.keys(PAPERS) as PaperId[]).map((id) => (
                      <option key={id} value={id}>
                        {t(PAPER_NAMES[id])}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('Orientación')}
                  <select className="nv-select" aria-label={t('Orientación')} value={setup.landscape ? 'landscape' : 'portrait'} onChange={(e) => patch({ landscape: e.target.value === 'landscape' })}>
                    <option value="landscape">{t('Horizontal')}</option>
                    <option value="portrait">{t('Vertical')}</option>
                  </select>
                </label>
                {gantt && (
                  <fieldset className="pl-fieldset">
                    <legend>{t('Escala')}</legend>
                    <label className="pl-check">
                      <input type="radio" name="pl-scale" checked={!setup.fit} onChange={() => setSetup(({ fit: _, ...s }) => s)} /> {t('Ajustar al porcentaje')}
                    </label>
                    {!setup.fit && number('scale', 'Porcentaje', setup.scale, (n) => patch({ scale: n }), MIN_PAGE_SCALE, MAX_PAGE_SCALE)}
                    <label className="pl-check">
                      <input type="radio" name="pl-scale" checked={!!setup.fit} onChange={() => patch({ fit: { wide: 1, tall: 1 } })} /> {t('Ajustar a un número de hojas')}
                    </label>
                    {setup.fit && (
                      <div className="pl-inline">
                        {number('wide', 'Hojas de ancho', setup.fit.wide, (n) => patch({ fit: { ...setup.fit!, wide: Math.round(n) } }), 1, 50)}
                        {number('tall', 'Hojas de alto', setup.fit.tall, (n) => patch({ fit: { ...setup.fit!, tall: Math.round(n) } }), 1, 200)}
                      </div>
                    )}
                  </fieldset>
                )}
              </div>
            )}
            {tab === 'margins' && (
              <div className="pl-pagefields">
                {MARGINS.map(([id, label]) => (
                  <div key={id}>{number(`m-${id}`, label, clean.margins[id], (n) => patch({ margins: { ...setup.margins, [id]: n } }), 0, 60)}</div>
                ))}
                <p className="pl-hint">{t('En milímetros.')}</p>
              </div>
            )}
            {tab === 'header' && band('header')}
            {tab === 'footer' && band('footer')}
            {tab === 'content' && (
              <div className="pl-pagefields">
                {check('Imprimir la leyenda', setup.legend, (v) => patch({ legend: v }))}
                {check('Imprimir las columnas de la tabla', setup.table, (v) => patch({ table: v }))}
                {check('Repetir los nombres en cada hoja', setup.repeatName, (v) => patch({ repeatName: v }))}
                <fieldset className="pl-fieldset">
                  <legend>{t('Fechas que se imprimen (solo esta vez)')}</legend>
                  <label>
                    {t('Desde')}
                    <Input value={from} placeholder={t('(todo el proyecto)')} onChange={(_e, d) => setFrom(d.value)} onBlur={applyRange} />
                  </label>
                  <label>
                    {t('Hasta')}
                    <Input value={to} placeholder={t('(todo el proyecto)')} onChange={(_e, d) => setTo(d.value)} onBlur={applyRange} />
                  </label>
                </fieldset>
              </div>
            )}
            {err && (
              <p role="alert" className="pl-error">
                {t(err)}
              </p>
            )}
            <p role="status" className="pl-hint">
              {!sheets ? '' : sheets.total === 1 ? t('Una hoja, al {percent} %.', { percent: sheets.percent }) : t('{n} hojas ({across} de ancho × {down} de alto), al {percent} %.', { n: sheets.total, across: sheets.across, down: sheets.down, percent: sheets.percent })}
            </p>
          </div>
          <iframe className="pl-preview" title={t('Vista previa')} sandbox="allow-same-origin" srcDoc={preview ?? ''} />
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setSetup(usualPage())}>{t('Restablecer')}</Button>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button
          onClick={() => {
            save();
            onClose();
          }}
        >
          {t('Guardar')}
        </Button>
        <Button
          appearance="primary"
          disabled={!preview}
          onClick={() => {
            save();
            onPrint(clean, input);
            onClose();
          }}
        >
          {t('Imprimir / PDF')}
        </Button>
      </DialogActions>
    </>
  );
}

export interface PictureRequest {
  svg: string;
  width: number;
  height: number;
}

function PictureForm({ ctl, capture, screen, selected, onTake, onClose }: { ctl: PlanCtl; capture: Capture; screen: Range | null; selected: number[]; onTake: (to: 'clipboard' | 'file', picture: PictureRequest) => void; onClose: () => void }) {
  const [rows, setRows] = useState<'all' | 'selected'>('all');
  const [dates, setDates] = useState<'all' | 'screen' | 'between'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState<Range | undefined>(undefined);
  const [table, setTable] = useState(true);
  const [legend, setLegend] = useState(false);
  const [input, setInput] = useState<PrintInput | null>(null);
  const [err, setErr] = useState('');

  const whole = { from: ctl.sched?.start ?? ctl.project.start, to: ctl.sched?.finish ?? ctl.project.start };
  const readDates = (which = dates) => {
    if (which === 'all') return void (setErr(''), setRange(undefined));
    if (which === 'screen') return void (setErr(''), setRange(screen ?? undefined));
    const got = readRange(from, to, whole);
    if (typeof got === 'string') return void setErr(got);
    setErr('');
    setRange(got);
  };

  useEffect(() => {
    let alive = true;
    void capture(range).then((got) => alive && setInput(got));
    return () => {
      alive = false;
    };
  }, [capture, range]);

  const picture = useMemo(() => (input ? ganttPictureSvg(input, { table, legend, ...(rows === 'selected' ? { only: selected } : {}) }) : null), [input, table, legend, rows, selected]);
  const scale = picture ? pictureScale(picture.width, picture.height) : null;

  const radio = <T extends string>(name: string, value: T, now: T, label: string, set: (v: T) => void, disabled = false) => (
    <label className="pl-check">
      <input type="radio" name={name} checked={now === value} disabled={disabled} onChange={() => set(value)} /> {t(label)}
    </label>
  );
  const take = (target: 'clipboard' | 'file') => {
    if (!picture) return;
    onTake(target, picture);
    onClose();
  };

  return (
    <>
      <DialogTitle>{t('Copiar como imagen')}</DialogTitle>
      <DialogContent>
        <div className="pl-pagesetup">
          <div className="pl-pageopts">
            <fieldset className="pl-fieldset">
              <legend>{t('Filas')}</legend>
              {radio('pl-prows', 'all', rows, 'Todas las que se ven en la tabla', setRows)}
              {radio('pl-prows', 'selected', rows, 'Solo las seleccionadas', setRows, !selected.length)}
            </fieldset>
            <fieldset className="pl-fieldset">
              <legend>{t('Fechas')}</legend>
              {radio('pl-pdates', 'all', dates, 'Todo el proyecto', (v) => (setDates(v), readDates(v)))}
              {radio('pl-pdates', 'screen', dates, 'Lo que se ve en pantalla', (v) => (setDates(v), readDates(v)), !screen)}
              {radio('pl-pdates', 'between', dates, 'Entre dos fechas', (v) => (setDates(v), readDates(v)))}
              {dates === 'between' && (
                <div className="pl-two">
                  <label>
                    {t('Desde')}
                    <Input value={from} onChange={(_e, d) => setFrom(d.value)} onBlur={() => readDates()} />
                  </label>
                  <label>
                    {t('Hasta')}
                    <Input value={to} onChange={(_e, d) => setTo(d.value)} onBlur={() => readDates()} />
                  </label>
                </div>
              )}
            </fieldset>
            <label className="pl-check">
              <input type="checkbox" checked={table} onChange={(e) => setTable(e.target.checked)} /> {t('Incluir las columnas de la tabla')}
            </label>
            <label className="pl-check">
              <input type="checkbox" checked={legend} onChange={(e) => setLegend(e.target.checked)} /> {t('Incluir la leyenda')}
            </label>
            {err && (
              <p role="alert" className="pl-error">
                {t(err)}
              </p>
            )}
            <p role="status" className="pl-hint">
              {!picture ? '' : scale === null ? t('La imagen sería demasiado grande: elige menos filas o menos fechas.') : t('Imagen de {w} × {h} píxeles.', { w: Math.round(picture.width * scale), h: Math.round(picture.height * scale) })}
            </p>
          </div>
          <div className="pl-picture">{picture && <img alt={t('Vista previa')} width={picture.width} height={picture.height} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture.svg)}`} />}</div>
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button disabled={!picture || scale === null} onClick={() => take('file')}>
          {t('Guardar como PNG…')}
        </Button>
        <Button appearance="primary" disabled={!picture || scale === null} onClick={() => take('clipboard')}>
          {t('Copiar al portapapeles')}
        </Button>
      </DialogActions>
    </>
  );
}

export function PageSetupDialog(props: Parameters<typeof PageSetupForm>[0]) {
  return (
    <StickyDialog open onClose={props.onClose} width={940}>
      <PageSetupForm {...props} />
    </StickyDialog>
  );
}

export function PictureDialog(props: Parameters<typeof PictureForm>[0]) {
  return (
    <StickyDialog open onClose={props.onClose} width={940}>
      <PictureForm {...props} />
    </StickyDialog>
  );
}
