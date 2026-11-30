/** Dialogs of scheduling: recurring tasks, updating the project and the information of a resource. */
import { Button, DialogActions, DialogContent, DialogTitle, Input } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import {
  RATE_TABLES, dayOfTime, dowOf, dateOfDay, formatDate, formatDuration, formatTime, nowIn, occurrences, parseDateTime, parseDuration, ratesOn, schedule,
  type Availability, type RateRow, type Recurrence, type Resource, type UpdateMode,
} from '@suitenova/plan-core';
import { useState, type ReactNode } from 'react';
import { StickyDialog } from '../mail/StickyDialog';
import type { PlanCtl } from './ctl';

const WEEKDAYS: [number, string][] = [[1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [0, 'Domingo']];
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const ORDINALS: [number, string][] = [[1, 'primer'], [2, 'segundo'], [3, 'tercer'], [4, 'cuarto'], [5, 'último']];

function Frame({ title, onClose, onOk, error, children }: { title: string; onClose: () => void; onOk: () => void; error: string; children: ReactNode }) {
  return (
    <>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {children}
        {error && (
          <p role="alert" className="pl-error">
            {t(error)}
          </p>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button appearance="primary" onClick={onOk}>
          {t('Aceptar')}
        </Button>
      </DialogActions>
    </>
  );
}

const number = (v: string): number | null => {
  const n = Number(v.trim().replace(',', '.'));
  return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};
const whole = (v: string, lo: number, hi: number): number | null => {
  const n = number(v);
  return n !== null && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

// ---------- recurring tasks ----------

function RecurringForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const p = ctl.project;
  // on a recurring task, it is changed; elsewhere, a new one is made
  const current = ctl.activeTask?.recurrence ? ctl.activeTask : null;
  const r = current?.recurrence;
  const first = r?.from ?? dayOfTime(p.fromFinish ? (ctl.sched?.start ?? p.start) : p.start);
  const [name, setName] = useState(current?.name ?? '');
  const [duration, setDuration] = useState(r ? formatDuration(r.duration, !!r.elapsed, p) : '1d');
  const [freq, setFreq] = useState<Recurrence['freq']>(r?.freq ?? 'weekly');
  const [every, setEvery] = useState(String(r?.every ?? 1));
  const [workdays, setWorkdays] = useState(r?.workdays ?? true);
  const [days, setDays] = useState<number[]>(r?.days ?? [dowOf(first)]);
  const [byDay, setByDay] = useState(!r?.nth);
  const [day, setDay] = useState(String(r?.day ?? dateOfDay(first).getUTCDate()));
  const [week, setWeek] = useState(r?.nth?.week ?? 1);
  const [dow, setDow] = useState(r?.nth?.dow ?? dowOf(first));
  const [month, setMonth] = useState(r?.month ?? dateOfDay(first).getUTCMonth());
  const [from, setFrom] = useState(formatDate(first));
  const [byCount, setByCount] = useState(r ? r.count !== undefined : true);
  const [count, setCount] = useState(String(r?.count ?? 10));
  const [until, setUntil] = useState(formatDate(r?.until ?? first + 90));
  const [err, setErr] = useState('');

  /** The pattern as it stands, or what is wrong with it. */
  const read = (): Recurrence | string => {
    const d = parseDuration(duration.trim(), p);
    if (!d) return 'Escribe una duración como 5, 3d, 12h o 90min.';
    const n = whole(every, 1, 999);
    if (n === null) return 'El intervalo debe ser un número entero entre 1 y 999.';
    const start = parseDateTime(from);
    if (start === null) return 'La fecha de inicio no es válida (14/03/2025).';
    const out: Recurrence = { freq, every: n, from: dayOfTime(start), duration: d.minutes, ...(d.elapsed ? { elapsed: true } : {}) };
    if (freq === 'daily') {
      if (workdays) out.workdays = true;
    } else if (freq === 'weekly') {
      if (!days.length) return 'Elige al menos un día de la semana.';
      out.days = [...days].sort((a, b) => a - b);
    } else {
      if (byDay) {
        const k = whole(day, 1, 31);
        if (k === null) return 'El día del mes debe estar entre 1 y 31.';
        out.day = k;
      } else out.nth = { week, dow };
      if (freq === 'yearly') out.month = month;
    }
    if (byCount) {
      const k = whole(count, 1, 500);
      if (k === null) return 'El número de repeticiones debe estar entre 1 y 500.';
      out.count = k;
    } else {
      const end = parseDateTime(until);
      if (end === null) return 'La fecha final no es válida (14/03/2025).';
      out.until = dayOfTime(end);
    }
    return out;
  };

  const preview = (() => {
    const got = read();
    if (typeof got === 'string') return '';
    const cal = ctl.sched?.calendars.default;
    const found = occurrences(got, (d) => !cal || cal.periodsOf(d).length > 0);
    if (!found.length) return t('Con esos datos la tarea no se repite ninguna vez.');
    return t('{n} veces, del {from} al {to}.', { n: found.length, from: formatDate(found[0]!), to: formatDate(found[found.length - 1]!) });
  })();

  const ok = () => {
    if (!name.trim()) return setErr('Escribe el nombre de la tarea.');
    const got = read();
    if (typeof got === 'string') return setErr(got);
    const bad = ctl.saveRecurring(name.trim(), got, current?.id);
    if (bad) return setErr(bad);
    onClose();
  };

  return (
    <Frame title={t(current ? 'Cambiar la tarea periódica' : 'Tarea periódica')} onClose={onClose} onOk={ok} error={err}>
      <div className="pl-two">
        <label>
          {t('Nombre')}
          <Input value={name} onChange={(_e, d) => setName(d.value)} autoFocus />
        </label>
        <label>
          {t('Duración')}
          <Input value={duration} onChange={(_e, d) => setDuration(d.value)} />
        </label>
      </div>
      <fieldset className="pl-fieldset">
        <legend>{t('Se repite')}</legend>
        <div className="pl-inline">
          <select className="nv-select" aria-label={t('Frecuencia')} value={freq} onChange={(e) => setFreq(e.target.value as Recurrence['freq'])}>
            <option value="daily">{t('Cada día')}</option>
            <option value="weekly">{t('Cada semana')}</option>
            <option value="monthly">{t('Cada mes')}</option>
            <option value="yearly">{t('Cada año')}</option>
          </select>
          <label>
            {t('de cada')} <input className="nv-select pl-narrow" aria-label={t('Intervalo')} value={every} onChange={(e) => setEvery(e.target.value)} />
          </label>
        </div>
        {freq === 'daily' && (
          <label className="pl-check">
            <input type="checkbox" checked={workdays} onChange={(e) => setWorkdays(e.target.checked)} /> {t('Contar solo los días laborables')}
          </label>
        )}
        {freq === 'weekly' && (
          <div className="pl-inline" role="group" aria-label={t('Días de la semana')}>
            {WEEKDAYS.map(([k, label]) => (
              <label key={k} className="pl-check">
                <input type="checkbox" checked={days.includes(k)} onChange={(e) => setDays(e.target.checked ? [...days, k] : days.filter((x) => x !== k))} /> {t(label)}
              </label>
            ))}
          </div>
        )}
        {(freq === 'monthly' || freq === 'yearly') && (
          <>
            {freq === 'yearly' && (
              <label className="pl-inline">
                {t('Mes')}
                <select className="nv-select" aria-label={t('Mes')} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                  {MONTHS.map((m, k) => (
                    <option key={m} value={k}>
                      {t(m)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="pl-inline">
              <label className="pl-check">
                <input type="radio" name="pl-rec-by" checked={byDay} onChange={() => setByDay(true)} /> {t('El día')}
              </label>
              <input className="nv-select pl-narrow" aria-label={t('Día del mes')} value={day} disabled={!byDay} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div className="pl-inline">
              <label className="pl-check">
                <input type="radio" name="pl-rec-by" checked={!byDay} onChange={() => setByDay(false)} /> {t('El')}
              </label>
              <select className="nv-select" aria-label={t('Cuál')} value={week} disabled={byDay} onChange={(e) => setWeek(Number(e.target.value))}>
                {ORDINALS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {t(label)}
                  </option>
                ))}
              </select>
              <select className="nv-select" aria-label={t('Día de la semana')} value={dow} disabled={byDay} onChange={(e) => setDow(Number(e.target.value))}>
                {WEEKDAYS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </fieldset>
      <fieldset className="pl-fieldset">
        <legend>{t('Intervalo de repetición')}</legend>
        <label className="pl-inline">
          {t('Desde')}
          <input className="nv-select" aria-label={t('Desde')} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <div className="pl-inline">
          <label className="pl-check">
            <input type="radio" name="pl-rec-end" checked={byCount} onChange={() => setByCount(true)} /> {t('Terminar después de')}
          </label>
          <input className="nv-select pl-narrow" aria-label={t('Repeticiones')} value={count} disabled={!byCount} onChange={(e) => setCount(e.target.value)} />
          <span>{t('veces')}</span>
        </div>
        <div className="pl-inline">
          <label className="pl-check">
            <input type="radio" name="pl-rec-end" checked={!byCount} onChange={() => setByCount(false)} /> {t('Terminar el')}
          </label>
          <input className="nv-select" aria-label={t('Fecha final')} value={until} disabled={byCount} onChange={(e) => setUntil(e.target.value)} />
        </div>
      </fieldset>
      <p className="pl-note" role="status">
        {preview} {t('Una repetición en un día no laborable pasa al siguiente día laborable.')}
      </p>
    </Frame>
  );
}

// ---------- update project ----------

function UpdateForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const p = ctl.project;
  const [mode, setMode] = useState<UpdateMode>('percent');
  const [date, setDate] = useState(formatTime(p.statusDate ?? nowIn(p.timeZone)));
  const [selected, setSelected] = useState(false);
  const [err, setErr] = useState('');
  const ok = () => {
    const when = parseDateTime(date, mode === 'reschedule' ? 480 : 1020);
    if (when === null) return setErr('Escribe una fecha como 14/03/2025 o 14/03/2025 17:00.');
    if (selected && !ctl.selected.length) return setErr('Selecciona alguna tarea o actualiza todo el proyecto.');
    const n = ctl.updateProgress(when, mode, selected);
    ctl.say(n ? (n === 1 ? t('1 tarea actualizada.') : t('{n} tareas actualizadas.', { n })) : t('Ninguna tarea necesitaba cambios a esa fecha.'));
    onClose();
  };
  const choice = (value: UpdateMode, label: string) => (
    <label className="pl-check">
      <input type="radio" name="pl-up-mode" checked={mode === value} onChange={() => setMode(value)} /> {t(label)}
    </label>
  );
  return (
    <Frame title={t('Actualizar proyecto')} onClose={onClose} onOk={ok} error={err}>
      <fieldset className="pl-fieldset">
        <legend>{t('Qué hacer')}</legend>
        {choice('percent', 'Marcar el avance previsto hasta la fecha (de 0 a 100 %)')}
        {choice('complete', 'Marcar solo como completadas (100 %) las que deberían haber terminado')}
        {choice('reschedule', 'Reprogramar el trabajo no hecho para que empiece después de la fecha')}
      </fieldset>
      <label className="pl-inline">
        {t('Fecha')}
        <input className="nv-select" aria-label={t('Fecha')} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <fieldset className="pl-fieldset">
        <legend>{t('A qué tareas')}</legend>
        <label className="pl-check">
          <input type="radio" name="pl-up-scope" checked={!selected} onChange={() => setSelected(false)} /> {t('Todo el proyecto')}
        </label>
        <label className="pl-check">
          <input type="radio" name="pl-up-scope" checked={selected} onChange={() => setSelected(true)} /> {t('Solo las tareas seleccionadas')}
        </label>
      </fieldset>
      {mode === 'reschedule' && <p className="pl-note">{t('Una tarea en curso se divide: lo hecho se queda y el resto empieza después de la fecha. Una sin empezar recibe la restricción «No comenzar antes del».')}</p>}
    </Frame>
  );
}

// ---------- resource information ----------

/** A rate row as it is being written. */
interface RateDraft {
  from: string;
  rate: string;
  overtimeRate: string;
  costPerUse: string;
}
interface PeriodDraft {
  from: string;
  to: string;
  units: string;
}
const money = (n: number): string => String(n).replace('.', ',');

/** The rows of each cost rate table; the first one is what applies from the beginning. */
function tablesOf(r: Resource): RateDraft[][] {
  return RATE_TABLES.map((_, table) => {
    const start = ratesOn(r, table, -Infinity);
    const later = (r.rates ?? []).filter((x) => x.table === table && x.from !== null).sort((a, b) => a.from! - b.from!);
    return [{ ...start, from: null }, ...later].map((x) => ({ from: x.from === null ? '' : formatDate(x.from), rate: money(x.rate), overtimeRate: money(x.overtimeRate), costPerUse: money(x.costPerUse) }));
  });
}

function ResourceForm({ ctl, onClose }: { ctl: PlanCtl; onClose: () => void }) {
  const p = ctl.project;
  const [id, setId] = useState(ctl.foundResource && p.resources.some((r) => r.id === ctl.foundResource) ? ctl.foundResource : p.resources[0]!.id);
  return <ResourceFields key={id} ctl={ctl} resource={p.resources.find((r) => r.id === id)!} onPick={setId} onClose={onClose} />;
}

function ResourceFields({ ctl, resource: r, onPick, onClose }: { ctl: PlanCtl; resource: Resource; onPick: (id: string) => void; onClose: () => void }) {
  const p = ctl.project;
  const [tab, setTab] = useState<'rates' | 'availability'>('rates');
  const [table, setTable] = useState(0);
  const [tables, setTables] = useState(() => tablesOf(r));
  const [periods, setPeriods] = useState<PeriodDraft[]>(() => (r.availability ?? []).map((a) => ({ from: a.from === null ? '' : formatDate(a.from), to: a.to === null ? '' : formatDate(a.to), units: money(Math.round(a.units * 1000) / 10) })));
  const [err, setErr] = useState('');
  const rows = tables[table]!;
  const setRows = (next: RateDraft[]) => setTables(tables.map((x, k) => (k === table ? next : x)));
  // writing again takes the last complaint away
  const patchRow = (k: number, patch: Partial<RateDraft>) => {
    setErr('');
    setRows(rows.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  };
  const patchPeriod = (k: number, patch: Partial<PeriodDraft>) => {
    setErr('');
    setPeriods(periods.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  };

  const ok = () => {
    const fail = (m: string, where: 'rates' | 'availability', which = table) => {
      setTab(where);
      setTable(which);
      setErr(m);
    };
    const rates: RateRow[] = [];
    let base = { rate: r.rate, overtimeRate: r.overtimeRate ?? 0, costPerUse: r.costPerUse };
    if (r.type !== 'cost') {
      for (let k = 0; k < tables.length; k++) {
        for (let j = 0; j < tables[k]!.length; j++) {
          const row = tables[k]![j]!;
          const rate = number(row.rate || '0');
          const overtimeRate = number(row.overtimeRate || '0');
          const costPerUse = number(row.costPerUse || '0');
          if (rate === null || overtimeRate === null || costPerUse === null) return fail('Las tarifas y los costos son números mayores o iguales que cero.', 'rates', k);
          let from: number | null = null;
          if (j > 0) {
            const time = parseDateTime(row.from);
            if (time === null) return fail('Cada cambio de tarifa necesita la fecha desde la que se aplica (14/03/2025).', 'rates', k);
            from = dayOfTime(time);
            if (rates.some((x) => x.table === k && x.from === from)) return fail('Hay dos cambios de tarifa en la misma fecha.', 'rates', k);
          }
          if (j === 0 && k === 0) base = { rate, overtimeRate, costPerUse };
          else if (j > 0 || rate || overtimeRate || costPerUse) rates.push({ table: k, from, rate, overtimeRate, costPerUse });
        }
      }
    }
    const availability: Availability[] = [];
    for (const row of periods) {
      const units = number(row.units);
      const from = row.from.trim() ? parseDateTime(row.from) : null;
      const to = row.to.trim() ? parseDateTime(row.to) : null;
      if (units === null) return fail('Las unidades se escriben en tanto por ciento (100 es una persona).', 'availability');
      if ((row.from.trim() && from === null) || (row.to.trim() && to === null)) return fail('Escribe las fechas como 14/03/2025.', 'availability');
      if (from !== null && to !== null && to < from) return fail('Un periodo no puede terminar antes de empezar.', 'availability');
      availability.push({ from: from === null ? null : dayOfTime(from), to: to === null ? null : dayOfTime(to), units: units / 100 });
    }
    const { overtimeRate: _o, rates: _r, availability: _a, ...rest } = r;
    const next: Resource = { ...rest, ...base, ...(base.overtimeRate ? { overtimeRate: base.overtimeRate } : {}), ...(rates.length ? { rates } : {}), ...(availability.length ? { availability } : {}) };
    if (!base.overtimeRate) delete next.overtimeRate;
    const project = { ...ctl.project, resources: ctl.project.resources.map((x) => (x.id === r.id ? next : x)) };
    try {
      schedule(project);
    } catch (e) {
      return setErr((e as Error).message);
    }
    if (JSON.stringify(next) !== JSON.stringify(r)) ctl.commit(project);
    onClose();
  };

  const cell = (value: string, label: string, onChange: (v: string) => void, disabled = false, placeholder = '') => <input className="nv-input" aria-label={label} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;

  return (
    <Frame title={t('Información del recurso')} onClose={onClose} onOk={ok} error={err}>
      <label className="pl-inline">
        {t('Recurso')}
        <select className="nv-select" aria-label={t('Recurso')} value={r.id} onChange={(e) => onPick(e.target.value)}>
          {p.resources.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div className="pl-tabs" role="tablist">
        {([['rates', 'Costos'], ['availability', 'Disponibilidad']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`pl-tab${tab === k ? ' is-on' : ''}`} onClick={() => setTab(k)}>
            {t(label)}
          </button>
        ))}
      </div>
      <div className="pl-panel" role="tabpanel">
        {tab === 'rates' &&
          (r.type === 'cost' ? (
            <p className="pl-note">{t('Un recurso de costo no tiene tarifas: el importe se escribe en cada asignación.')}</p>
          ) : (
            <>
              <div className="pl-tabs" role="tablist" aria-label={t('Tabla de costos')}>
                {RATE_TABLES.map((name, k) => (
                  <button key={name} type="button" role="tab" aria-selected={table === k} className={`pl-tab${table === k ? ' is-on' : ''}`} onClick={() => setTable(k)}>
                    {name}
                    {k === 0 ? ` (${t('predeterminada')})` : ''}
                  </button>
                ))}
              </div>
              <table className="pl-restable" aria-label={t('Tarifas')}>
                <thead>
                  <tr>
                    <th>{t('Se aplica desde')}</th>
                    <th>{r.type === 'work' ? t('Tasa estándar (por hora)') : t('Costo por unidad')}</th>
                    {r.type === 'work' && <th>{t('Tasa de horas extra')}</th>}
                    <th>{t('Costo por uso')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, k) => (
                    <tr key={k}>
                      <td>{k === 0 ? <span>{t('el comienzo')}</span> : cell(row.from, `${t('Se aplica desde')}, ${k + 1}`, (v) => patchRow(k, { from: v }), false, 'dd/mm/aaaa')}</td>
                      <td>{cell(row.rate, `${t('Tasa')}, ${k + 1}`, (v) => patchRow(k, { rate: v }))}</td>
                      {r.type === 'work' && <td>{cell(row.overtimeRate, `${t('Tasa de horas extra')}, ${k + 1}`, (v) => patchRow(k, { overtimeRate: v }))}</td>}
                      <td>{cell(row.costPerUse, `${t('Costo por uso')}, ${k + 1}`, (v) => patchRow(k, { costPerUse: v }))}</td>
                      <td>
                        {k > 0 && (
                          <button type="button" className="nv-btn nv-btn--small" aria-label={`${t('Quitar')} ${k + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== k))}>
                            ✕
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" className="nv-btn nv-btn--small" onClick={() => setRows([...rows, { ...rows[rows.length - 1]!, from: '' }])}>
                {t('Añadir un cambio de tarifa')}
              </button>
              <p className="pl-note">{t('Cada asignación usa la tabla A salvo que se elija otra en «Información de la tarea».')}</p>
            </>
          ))}
        {tab === 'availability' &&
          (r.type !== 'work' ? (
            <p className="pl-note">{t('Solo los recursos de trabajo tienen disponibilidad.')}</p>
          ) : (
            <>
              <p className="pl-note">
                {periods.length ? t('Fuera de estos periodos el recurso no tiene unidades.') : t('Sin periodos, el recurso tiene siempre sus unidades máximas ({n} %).', { n: Math.round(r.maxUnits * 100) })}
              </p>
              {periods.length > 0 && (
                <table className="pl-restable" aria-label={t('Disponibilidad')}>
                  <thead>
                    <tr>
                      <th>{t('Desde')}</th>
                      <th>{t('Hasta')}</th>
                      <th>{t('Unidades (%)')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {periods.map((row, k) => (
                      <tr key={k}>
                        <td>{cell(row.from, `${t('Desde')}, ${k + 1}`, (v) => patchPeriod(k, { from: v }), false, t('(sin límite)'))}</td>
                        <td>{cell(row.to, `${t('Hasta')}, ${k + 1}`, (v) => patchPeriod(k, { to: v }), false, t('(sin límite)'))}</td>
                        <td>{cell(row.units, `${t('Unidades (%)')}, ${k + 1}`, (v) => patchPeriod(k, { units: v }))}</td>
                        <td>
                          <button type="button" className="nv-btn nv-btn--small" aria-label={`${t('Quitar')} ${k + 1}`} onClick={() => setPeriods(periods.filter((_, j) => j !== k))}>
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <button type="button" className="nv-btn nv-btn--small" onClick={() => setPeriods([...periods, { from: '', to: '', units: String(Math.round(r.maxUnits * 100)) }])}>
                {t('Añadir un periodo')}
              </button>
            </>
          ))}
      </div>
    </Frame>
  );
}

export type ProgramDialogKind = 'recurring' | 'update' | 'resource';

export function ProgramDialog({ ctl, id, onClose }: { ctl: PlanCtl; id: ProgramDialogKind; onClose: () => void }) {
  return (
    <StickyDialog open onClose={onClose} width={id === 'resource' ? 760 : 600}>
      {id === 'recurring' && <RecurringForm ctl={ctl} onClose={onClose} />}
      {id === 'update' && <UpdateForm ctl={ctl} onClose={onClose} />}
      {id === 'resource' && ctl.project.resources.length > 0 && <ResourceForm ctl={ctl} onClose={onClose} />}
    </StickyDialog>
  );
}
