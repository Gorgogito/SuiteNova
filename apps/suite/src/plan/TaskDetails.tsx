/** The form under the view (the split view): the selected task, its resources and its predecessors. */
import { t } from '@suitenova/core-ui';
import { TASK_TYPE_LABEL, formatDuration, formatLag, linkCode, type LinkType, type Task, type TaskType } from '@suitenova/plan-core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { cellText } from './columns';
import type { PlanCtl } from './ctl';

/** A box that writes when it is left or Intro is pressed; Esc puts back what was there. */
function Draft({ label, value, disabled, narrow, onCommit }: { label: string; value: string; disabled?: boolean; narrow?: boolean; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value);
  const [round, setRound] = useState(0);
  // what is shown follows the project; a refused value goes back to it
  useEffect(() => setText(value), [value, round]);
  const commit = () => {
    if (text === value) return;
    onCommit(text);
    setRound((n) => n + 1);
  };
  return (
    <input
      className={`nv-input${narrow ? ' pl-narrow' : ''}`}
      aria-label={label}
      value={text}
      data-original={value}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') setText(value);
      }}
    />
  );
}

export function TaskDetails({ ctl }: { ctl: PlanCtl }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const ctx = ctl.ctx;
  const i = ctl.active;
  const task = ctl.project.tasks[i];
  if (!ctx || !task) return <p className="pl-detempty">{t('Selecciona una tarea para ver sus datos.')}</p>;
  const st = ctx.s.tasks[i]!;
  const summary = st.summary;
  const write = (column: string, text: string) => ctl.say(ctl.commitCell(i, column, text) ?? '');
  const p = ctl.project;

  // ---- resources: the same rules as the Resources cell
  const nameOf = (id: string) => p.resources.find((r) => r.id === id)!;
  const resourcesText = (list: Task['assignments']) =>
    list
      .map((a) => {
        const r = nameOf(a.resource);
        return r.type === 'work' ? `${r.name}[${Math.round(a.units * 1000) / 10}%]` : `${r.name}[${a.units}]`;
      })
      .join(';');
  const assigned = new Set(task.assignments.map((a) => a.resource));

  // ---- predecessors: the same rules as the Predecessors cell
  const links = task.links.flatMap((l) => {
    const row = p.tasks.findIndex((x) => x.id === l.task);
    return row < 0 ? [] : [{ l, row }];
  });
  type Edit = { row: number; type: LinkType; lag: string };
  const edits: Edit[] = links.map(({ l, row }) => ({ row, type: l.type, lag: formatLag(l.lag, l.elapsed, p, l.percent) }));
  const writeLinks = (list: Edit[]) => write('predecessors', list.map((e) => `${e.row + 1}${linkCode(e.type)}${e.lag && !/^[+-]/.test(e.lag.trim()) ? `+${e.lag.trim()}` : e.lag.trim()}`).join(';'));
  const free = p.tasks.map((x, row) => ({ x, row })).filter(({ x, row }) => row !== i && !ctx.s.tasks[row]!.summary && !task.links.some((l) => l.task === x.id));

  return (
    <div className="pl-details" role="form" aria-label={t('Detalles de la tarea')}>
      <div className="pl-detfields">
        <div className="pl-detnav">
          <strong>
            {i + 1}. {task.name || t('(sin nombre)')}
          </strong>
          <button type="button" className="nv-btn nv-btn--small" disabled={i <= 0} onClick={() => ctl.select(i - 1)}>
            {t('Anterior')}
          </button>
          <button type="button" className="nv-btn nv-btn--small" disabled={i >= p.tasks.length - 1} onClick={() => ctl.select(i + 1)}>
            {t('Siguiente')}
          </button>
        </div>
        <label>
          {t('Nombre')}
          <Draft key={`n${task.id}`} label={t('Nombre')} value={task.name} onCommit={(v) => write('name', v)} />
        </label>
        <div className="pl-detrow">
          <label>
            {t('Duración')}
            <Draft key={`d${task.id}`} label={t('Duración')} value={cellText(ctx, i, 'duration')} disabled={summary} narrow onCommit={(v) => write('duration', v)} />
          </label>
          <label>
            {t('% completado')}
            <Draft key={`p${task.id}`} label={t('% completado')} value={cellText(ctx, i, 'percent')} disabled={summary} narrow onCommit={(v) => write('percent', v)} />
          </label>
        </div>
        <div className="pl-detrow">
          <label>
            {t('Comienzo')}
            <Draft key={`s${task.id}`} label={t('Comienzo')} value={cellText(ctx, i, 'start')} disabled={summary} onCommit={(v) => write('start', v)} />
          </label>
          <label>
            {t('Fin')}
            <Draft key={`f${task.id}`} label={t('Fin')} value={cellText(ctx, i, 'finish')} disabled={summary} onCommit={(v) => write('finish', v)} />
          </label>
        </div>
        <div className="pl-detrow">
          <label>
            {t('Tipo de tarea')}
            <select className="nv-select" aria-label={t('Tipo de tarea')} value={task.type} disabled={summary} onChange={(e) => write('type', TASK_TYPE_LABEL[e.target.value as TaskType])}>
              {(Object.keys(TASK_TYPE_LABEL) as TaskType[]).map((k) => (
                <option key={k} value={k}>
                  {t(TASK_TYPE_LABEL[k])}
                </option>
              ))}
            </select>
          </label>
          <label className="pl-check">
            <input type="checkbox" checked={task.effortDriven} disabled={summary} onChange={(e) => write('effortDriven', e.target.checked ? 'Sí' : 'No')} /> {t('Conducida por esfuerzo')}
          </label>
          <label className="pl-check">
            <input type="checkbox" checked={task.manual} disabled={summary} onChange={(e) => write('manual', e.target.checked ? 'Sí' : 'No')} /> {t('Programada manualmente')}
          </label>
        </div>
      </div>

      <div className="pl-detlist">
        <table className="pl-styles" aria-label={t('Recursos asignados')}>
          <thead>
            <tr>
              <th>{t('Recurso')}</th>
              <th>{t('Unidades')}</th>
              <th>{t('Trabajo')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {task.assignments.map((a, k) => {
              const r = nameOf(a.resource);
              const calc = ctx.s.assignments.find((x) => x.task === i && x.resource === a.resource);
              const work = r.type === 'work';
              return (
                <tr key={a.resource}>
                  <th scope="row">{r.name}</th>
                  <td>
                    <Draft
                      key={`u${task.id}${a.resource}`}
                      label={t('Unidades de {name}', { name: r.name })}
                      value={work ? `${Math.round(a.units * 1000) / 10}` : `${a.units}`}
                      disabled={summary}
                      narrow
                      onCommit={(v) => {
                        const n = Number(v.replace(',', '.').replace('%', '').trim());
                        if (!Number.isFinite(n) || n <= 0) return ctl.say('Las unidades deben ser un número mayor que cero.');
                        write('resources', resourcesText(task.assignments.map((x, j) => (j === k ? { ...x, units: work ? n / 100 : n } : x))));
                      }}
                    />
                    {work ? ' %' : ''}
                  </td>
                  <td>{work && calc ? formatDuration(calc.work, false, p) : ''}</td>
                  <td>
                    <button type="button" className="nv-btn nv-btn--small" aria-label={t('Quitar {name}', { name: r.name })} disabled={summary} onClick={() => write('resources', resourcesText(task.assignments.filter((_, j) => j !== k)))}>
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <select
          className="nv-select"
          aria-label={t('Añadir recurso')}
          value=""
          disabled={summary || p.resources.every((r) => assigned.has(r.id))}
          onChange={(e) => {
            const r = p.resources.find((x) => x.id === e.target.value);
            if (r) write('resources', [resourcesText(task.assignments), r.name].filter(Boolean).join(';'));
          }}
        >
          <option value="">{t('Añadir recurso…')}</option>
          {p.resources
            .filter((r) => !assigned.has(r.id))
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
        </select>
      </div>

      <div className="pl-detlist">
        <table className="pl-styles" aria-label={t('Predecesoras')}>
          <thead>
            <tr>
              <th>{t('Predecesora')}</th>
              <th>{t('Tipo')}</th>
              <th>{t('Retraso')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {links.map(({ l, row }, k) => {
              const name = `${row + 1}. ${p.tasks[row]!.name}`;
              return (
                <tr key={l.task}>
                  <th scope="row">{name}</th>
                  <td>
                    <select className="nv-select" aria-label={t('Tipo del vínculo con {name}', { name })} value={l.type} disabled={summary} onChange={(e) => writeLinks(edits.map((x, j) => (j === k ? { ...x, type: e.target.value as LinkType } : x)))}>
                      {(['FS', 'SS', 'FF', 'SF'] as LinkType[]).map((type) => (
                        <option key={type} value={type}>
                          {linkCode(type)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Draft key={`l${task.id}${l.task}`} label={t('Retraso con {name}', { name })} value={edits[k]!.lag} disabled={summary} narrow onCommit={(v) => writeLinks(edits.map((x, j) => (j === k ? { ...x, lag: v } : x)))} />
                  </td>
                  <td>
                    <button type="button" className="nv-btn nv-btn--small" aria-label={t('Quitar {name}', { name })} disabled={summary} onClick={() => writeLinks(edits.filter((_, j) => j !== k))}>
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <select className="nv-select" aria-label={t('Añadir predecesora')} value="" disabled={summary || !free.length} onChange={(e) => e.target.value && writeLinks([...edits, { row: Number(e.target.value), type: 'FS', lag: '' }])}>
          <option value="">{t('Añadir predecesora…')}</option>
          {free.map(({ x, row }) => (
            <option key={x.id} value={row}>
              {row + 1}. {x.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
