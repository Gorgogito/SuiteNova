/** The dialogs of the look of the Gantt chart: bars, text, grid lines, time marks and the format of single tasks. */
import { Button, DialogActions, DialogContent, DialogTitle } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import {
  BAR_KINDS, BAR_PATTERNS, BAR_SHAPES, GRID_SWITCHES, LABELLED, LABEL_PLACES, TEXT_KINDS, TIER_FORMATS, TIER_UNITS, dayOf, fieldsOf, gridOn,
  type BarKind, type BarStyle, type GanttSettings, type GridSwitch, type LabelPlace, type Labelled, type TextKind, type TextStyle, type TierUnit, type TimeTier,
} from '@suitenova/plan-core';
import { useState, type ReactNode } from 'react';
import { StickyDialog } from '../mail/StickyDialog';
import { DEFAULT_COLORS, labelsOf } from './bars';
import { columnDef } from './columns';
import type { PlanCtl } from './ctl';
import { timescale } from './timescale';

export type GanttDialogId = 'barStyles' | 'textStyles' | 'grid' | 'timescale' | 'taskFormat';

const BAR_NAMES: Record<BarKind, string> = { task: 'Tarea', critical: 'Tarea crítica', manual: 'Tarea manual', milestone: 'Hito', summary: 'Resumen', progress: 'Avance', baseline: 'Línea base', slack: 'Holgura' };
const SHAPE_NAMES = { rounded: 'Redondeada', square: 'Recta', thin: 'Fina' };
const PATTERN_NAMES = { solid: 'Lisa', stripes: 'Rayada', hollow: 'Hueca' };
const LABELLED_NAMES: Record<Labelled, string> = { task: 'Tarea', milestone: 'Hito', summary: 'Resumen' };
const PLACE_NAMES: Record<LabelPlace, string> = { left: 'Izquierda', inside: 'Dentro', right: 'Derecha' };
const LABEL_FIELDS = ['name', 'resources', 'duration', 'start', 'finish', 'percent', 'wbs', 'work', 'cost', 'slack'];
const TEXT_NAMES: Record<TextKind, string> = { all: 'Todas las tareas', summary: 'Resúmenes', milestone: 'Hitos', critical: 'Tareas críticas' };
const GRID_NAMES: Record<GridSwitch, string> = {
  rows: 'Líneas de las filas',
  columns: 'Líneas de las fechas',
  nonworking: 'Sombrear el tiempo no laborable',
  links: 'Flechas de los vínculos',
  today: 'Línea de hoy',
  status: 'Línea de la fecha de estado',
  projectStart: 'Comienzo del proyecto',
  projectFinish: 'Fin del proyecto',
};
const UNIT_NAMES: Record<TierUnit, string> = { year: 'Años', quarter: 'Trimestres', month: 'Meses', week: 'Semanas', day: 'Días', hour: 'Horas' };

/** A dialog that edits a copy and applies it on accept. */
function Frame({ title, onClose, onOk, onReset, children }: { title: string; onClose: () => void; onOk: () => void; onReset?: () => void; children: ReactNode }) {
  return (
    <>
      <DialogTitle>{t(title)}</DialogTitle>
      <DialogContent>{children}</DialogContent>
      <DialogActions>
        {onReset && <Button onClick={onReset}>{t('Restablecer')}</Button>}
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button
          appearance="primary"
          onClick={() => {
            onOk();
            onClose();
          }}
        >
          {t('Aceptar')}
        </Button>
      </DialogActions>
    </>
  );
}

/** A colour that may be left as it is: a box to say it is chosen, and the colour. */
function Color({ label, value, fallback, onChange }: { label: string; value: string | undefined; fallback: string; onChange: (v: string | undefined) => void }) {
  return (
    <span className="pl-color">
      <input type="checkbox" aria-label={`${label}: ${t('color propio')}`} checked={!!value} onChange={(e) => onChange(e.target.checked ? fallback : undefined)} />
      <input type="color" aria-label={`${label}: ${t('color')}`} value={value ?? fallback} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}

function BarStylesForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const [bars, setBars] = useState<NonNullable<GanttSettings['bars']>>(ctl.gantt.bars ?? {});
  const [labels, setLabels] = useState<NonNullable<GanttSettings['labels']>>(ctl.gantt.labels ?? {});
  const patch = (k: BarKind, p: Partial<BarStyle>) => setBars((b) => ({ ...b, [k]: { ...b[k], ...p } }));
  const fields = fieldsOf(ctl.project, 'task').filter((f) => LABEL_FIELDS.includes(f.id) || f.id.startsWith('custom:'));
  return (
    <Frame
      title="Estilos de barra"
      onClose={onClose}
      onOk={() => ctl.setGantt({ bars, labels })}
      onReset={() => {
        setBars({});
        setLabels({});
      }}
    >
      <table className="pl-styles" aria-label={t('Estilos de barra')}>
        <thead>
          <tr>
            <th>{t('Barra')}</th>
            <th>{t('Color')}</th>
            <th>{t('Forma')}</th>
            <th>{t('Relleno')}</th>
          </tr>
        </thead>
        <tbody>
          {BAR_KINDS.map((k) => {
            const name = t(BAR_NAMES[k]);
            // a line has no shape of its own
            const plain = k === 'progress' || k === 'baseline' || k === 'slack';
            return (
              <tr key={k}>
                <th scope="row">{name}</th>
                <td>
                  <Color label={name} value={bars[k]?.color} fallback={DEFAULT_COLORS[k]} onChange={(color) => patch(k, { color })} />
                </td>
                <td>
                  {!plain && (
                    <select className="nv-select" aria-label={`${name}: ${t('Forma')}`} value={bars[k]?.shape ?? ''} onChange={(e) => patch(k, { shape: (e.target.value || undefined) as BarStyle['shape'] })}>
                      <option value="">{t('(la normal)')}</option>
                      {BAR_SHAPES.map((s) => (
                        <option key={s} value={s}>
                          {t(SHAPE_NAMES[s])}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td>
                  <select className="nv-select" aria-label={`${name}: ${t('Relleno')}`} value={bars[k]?.pattern ?? ''} onChange={(e) => patch(k, { pattern: (e.target.value || undefined) as BarStyle['pattern'] })}>
                    <option value="">{t('(el normal)')}</option>
                    {BAR_PATTERNS.map((s) => (
                      <option key={s} value={s}>
                        {t(PATTERN_NAMES[s])}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3 className="pl-subhead">{t('Texto en las barras')}</h3>
      <table className="pl-styles" aria-label={t('Texto en las barras')}>
        <thead>
          <tr>
            <th>{t('Barra')}</th>
            {LABEL_PLACES.map((p) => (
              <th key={p}>{t(PLACE_NAMES[p])}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LABELLED.map((k) => {
            const now = labelsOf({ ...ctl.gantt, labels }, k);
            return (
              <tr key={k}>
                <th scope="row">{t(LABELLED_NAMES[k])}</th>
                {LABEL_PLACES.map((p) => (
                  <td key={p}>
                    {(p !== 'inside' || k === 'task') && (
                      <select className="nv-select" aria-label={`${t(LABELLED_NAMES[k])}: ${t(PLACE_NAMES[p])}`} value={now[p] ?? ''} onChange={(e) => setLabels((l) => ({ ...l, [k]: { ...now, [p]: e.target.value } }))}>
                        <option value="">{t('(nada)')}</option>
                        {fields.map((f) => (
                          <option key={f.id} value={f.id}>
                            {t(columnDef(ctl.project, f.id)?.label ?? f.label)}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Frame>
  );
}

/** Bold or italic that may be left as the other rules say. */
function Tri({ label, value, onChange }: { label: string; value: boolean | undefined; onChange: (v: boolean | undefined) => void }) {
  return (
    <select className="nv-select" aria-label={label} value={value === undefined ? '' : value ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'yes')}>
      <option value="">{t('(sin cambiar)')}</option>
      <option value="yes">{t('Sí')}</option>
      <option value="no">{t('No')}</option>
    </select>
  );
}

function TextRow({ name, style, onChange }: { name: string; style: TextStyle; onChange: (s: TextStyle) => void }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        <Color label={`${name}, ${t('Texto')}`} value={style.color} fallback="#c00000" onChange={(color) => onChange({ ...style, color })} />
      </td>
      <td>
        <Color label={`${name}, ${t('Fondo')}`} value={style.fill} fallback="#fff2ab" onChange={(fill) => onChange({ ...style, fill })} />
      </td>
      <td>
        <Tri label={`${name}: ${t('Negrita')}`} value={style.bold} onChange={(bold) => onChange({ ...style, bold })} />
      </td>
      <td>
        <Tri label={`${name}: ${t('Cursiva')}`} value={style.italic} onChange={(italic) => onChange({ ...style, italic })} />
      </td>
    </tr>
  );
}

function TextTable({ label, children }: { label: string; children: ReactNode }) {
  return (
    <table className="pl-styles" aria-label={label}>
      <thead>
        <tr>
          <th />
          <th>{t('Texto')}</th>
          <th>{t('Fondo')}</th>
          <th>{t('Negrita')}</th>
          <th>{t('Cursiva')}</th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function TextStylesForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const [text, setText] = useState<NonNullable<GanttSettings['text']>>(ctl.gantt.text ?? {});
  return (
    <Frame title="Estilos de texto" onClose={onClose} onOk={() => ctl.setGantt({ text })} onReset={() => setText({})}>
      <p>{t('Se aplican a las filas de la tabla, en este orden: todas, resúmenes o hitos, y críticas. Lo que se da a una tarea gana a todos.')}</p>
      <TextTable label={t('Estilos de texto')}>
        {TEXT_KINDS.map((k) => (
          <TextRow key={k} name={t(TEXT_NAMES[k])} style={text[k] ?? {}} onChange={(s) => setText((x) => ({ ...x, [k]: s }))} />
        ))}
      </TextTable>
    </Frame>
  );
}

function TaskFormatForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const active = ctl.activeTask?.format ?? {};
  const [bar, setBar] = useState(active.bar);
  const [text, setText] = useState<TextStyle>(active.text ?? {});
  const n = ctl.selected.length;
  return (
    <Frame
      title="Formato de la tarea"
      onClose={onClose}
      onOk={() => ctl.formatSelected(() => ({ bar, text }))}
      onReset={() => {
        setBar(undefined);
        setText({});
      }}
    >
      <p>{n === 1 ? ctl.activeTask?.name || t('1 tarea') : t('{n} tareas', { n })}</p>
      <div className="pl-formatbar">
        <span>{t('Color de la barra')}</span>
        <Color label={t('Barra')} value={bar} fallback={DEFAULT_COLORS.task} onChange={setBar} />
      </div>
      <TextTable label={t('Texto de la tarea')}>
        <TextRow name={t('Tarea')} style={text} onChange={setText} />
      </TextTable>
    </Frame>
  );
}

function GridForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const [grid, setGrid] = useState<NonNullable<GanttSettings['grid']>>(ctl.gantt.grid ?? {});
  return (
    <Frame title="Cuadrícula" onClose={onClose} onOk={() => ctl.setGantt({ grid })} onReset={() => setGrid({})}>
      <div className="pl-checks">
        {GRID_SWITCHES.map((k) => (
          <label key={k}>
            <input type="checkbox" checked={gridOn({ grid }, k)} onChange={(e) => setGrid((g) => ({ ...g, [k]: e.target.checked }))} /> {t(GRID_NAMES[k])}
          </label>
        ))}
      </div>
      <div className="pl-formatbar">
        <span>{t('Color de las líneas')}</span>
        <Color label={t('Líneas')} value={grid.color} fallback="#c8c8c8" onChange={(color) => setGrid((g) => ({ ...g, color }))} />
      </div>
    </Frame>
  );
}

/** What the marks of a tier look like, around the start of the project. */
function sample(tier: TimeTier, start: number): string {
  const day = Math.floor(start / 1440) || dayOf(2025, 1, 6);
  const [marks] = timescale([tier], day, day + (tier.unit === 'year' ? 1500 : tier.unit === 'quarter' ? 400 : tier.unit === 'month' ? 150 : tier.unit === 'hour' ? 1 : 30), day, day + 2000, 1, () => false);
  return marks!.slice(0, 4).map((m) => m.label.replace('\n', ' ')).join(' | ');
}

function TimescaleForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const [auto, setAuto] = useState(!ctl.gantt.timescale);
  const [tiers, setTiers] = useState<TimeTier[]>(() => ctl.tiers.map((x) => ({ ...x })));
  const patch = (i: number, p: Partial<TimeTier>) => setTiers((all) => all.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const level = (i: number) => (tiers.length === 1 ? t('Nivel único') : i === 0 ? t('Nivel superior') : i === tiers.length - 1 ? t('Nivel inferior') : t('Nivel intermedio'));
  return (
    <Frame title="Escala de tiempo" onClose={onClose} onOk={() => ctl.setGantt({ timescale: auto ? undefined : tiers })}>
      <label className="pl-check">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> {t('Elegir las marcas según el zoom')}
      </label>
      <fieldset disabled={auto} className="pl-fieldset">
        <div className="pl-formatbar">
          <label htmlFor="pl-tiers">{t('Niveles')}</label>
          <select
            id="pl-tiers"
            className="nv-select"
            value={tiers.length}
            onChange={(e) => {
              const n = Number(e.target.value);
              setTiers((all) => (n <= all.length ? all.slice(all.length - n) : [...Array.from({ length: n - all.length }, (): TimeTier => ({ unit: 'year', count: 1, format: 'yyyy' })), ...all]));
            }}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <table className="pl-styles" aria-label={t('Niveles')}>
          <thead>
            <tr>
              <th />
              <th>{t('Unidades')}</th>
              <th>{t('Cada')}</th>
              <th>{t('Formato')}</th>
            </tr>
          </thead>
          <tbody>
            {tiers.map((tier, i) => (
              <tr key={i}>
                <th scope="row">{level(i)}</th>
                <td>
                  <select className="nv-select" aria-label={`${level(i)}: ${t('Unidades')}`} value={tier.unit} onChange={(e) => patch(i, { unit: e.target.value as TierUnit, count: 1, format: TIER_FORMATS[e.target.value as TierUnit][0]! })}>
                    {TIER_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {t(UNIT_NAMES[u])}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input type="number" className="nv-select pl-narrow" aria-label={`${level(i)}: ${t('Cada')}`} min={1} max={100} value={tier.count} onChange={(e) => patch(i, { count: Math.max(1, Math.min(100, Math.round(Number(e.target.value)) || 1)) })} />
                </td>
                <td>
                  <select className="nv-select" aria-label={`${level(i)}: ${t('Formato')}`} value={tier.format} onChange={(e) => patch(i, { format: e.target.value })}>
                    {TIER_FORMATS[tier.unit].map((f) => (
                      <option key={f} value={f}>
                        {sample({ ...tier, format: f }, ctl.project.start)}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </fieldset>
    </Frame>
  );
}

const FORMS = { barStyles: BarStylesForm, textStyles: TextStylesForm, grid: GridForm, timescale: TimescaleForm, taskFormat: TaskFormatForm };

export function GanttDialog({ ctl, id, onClose }: { ctl: PlanCtl; id: GanttDialogId; onClose: () => void }) {
  const Form = FORMS[id];
  return (
    <StickyDialog open onClose={onClose} width={id === 'grid' ? 460 : 720}>
      <Form ctl={ctl} onClose={onClose} />
    </StickyDialog>
  );
}
