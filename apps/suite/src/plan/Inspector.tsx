/** The task inspector: why the selected task starts when it does, what is wrong with it and what can be done. */
import { t } from '@suitenova/core-ui';
import { CONSTRAINT_LABEL, formatDuration, formatLag, formatTime, inspectTask, linkCode, type Factor, type Problem } from '@suitenova/plan-core';
import { useSyncExternalStore, type ReactNode } from 'react';
import type { PlanCtl } from './ctl';

export function Inspector({ ctl, onLevel, onClose }: { ctl: PlanCtl; onLevel: () => void; onClose: () => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const s = ctl.sched;
  const i = ctl.active;
  const p = ctl.project;
  const task = p.tasks[i];
  const r = s && task ? inspectTask(p, s, i) : null;
  const row = (k: number) => `${k + 1} «${p.tasks[k]!.name}»`;
  const act = (label: string, run: () => void) => (
    <button type="button" className="nv-btn nv-btn--small" onClick={run}>
      {t(label)}
    </button>
  );
  const go = (k: number) => act('Ir a ella', () => ctl.reveal(k, 'name'));

  const factor = (f: Factor): { text: string; action?: ReactNode } => {
    const date = formatTime(f.allows);
    switch (f.kind) {
      case 'projectStart':
        return { text: t('Comienzo del proyecto: {date}', { date }) };
      case 'link': {
        const l = f.link!;
        if (f.bridged) return { text: t('Predecesora {task}, inactiva: la tarea sigue a lo que seguía aquella y permite empezar el {date}', { task: row(f.task!), date }), action: go(f.task!) };
        return { text: t('Predecesora {task} ({link}): permite empezar el {date}', { task: row(f.task!), link: `${linkCode(l.type)}${formatLag(l.lag, l.elapsed, p, l.percent)}`, date }), action: go(f.task!) };
      }
      case 'constraint':
        return {
          text: t('Restricción «{name}» del {date}', { name: t(CONSTRAINT_LABEL[f.constraint!]), date: formatTime(f.date!) }),
          action: act('Quitar la restricción', () => ctl.patch(i, { constraint: { type: 'asap', date: null } })),
        };
      case 'leveling':
        return { text: t('Retraso por nivelación de {time}: hasta el {date}', { time: formatDuration(f.minutes!, false, p), date }), action: act('Quitar el retraso', () => ctl.patch(i, { levelDelay: undefined })) };
      case 'manual':
        return { text: t('Programada manualmente: las fechas son las que se escribieron.'), action: act('Programar automáticamente', () => ctl.setManual(false)) };
      case 'alap':
        return { text: t('Lo más tarde posible: se retrasa hasta donde no mueve a las demás ({date}).', { date }) };
      case 'projectFinish':
        return { text: t('El proyecto se programa desde su fin ({date}): la tarea se coloca lo más tarde posible.', { date: formatTime(f.date!) }) };
      case 'summary':
        return { text: t('Es un resumen: empieza con su subtarea {task}.', { task: row(f.task!) }), action: go(f.task!) };
    }
  };

  const problem = (x: Problem): { text: string; action?: ReactNode } => {
    switch (x.kind) {
      case 'deadline':
        return { text: t('Termina después de la fecha límite ({date}).', { date: formatTime(x.date!) }) };
      case 'conflict':
        return { text: t('La restricción no deja respetar los vínculos, que pedirían empezar el {date}.', { date: formatTime(x.date!) }) };
      case 'negativeSlack':
        return { text: t('Holgura negativa de {time}.', { time: formatDuration(x.minutes!, false, p) }) };
      case 'overallocated':
        return { text: t('Sobreasignación de {name} en esas fechas.', { name: p.resources.find((y) => y.id === x.resource)?.name ?? '' }), action: act('Nivelar recursos…', onLevel) };
      case 'ignoredLink':
        return { text: t('Un vínculo con una tarea de resumen no se admite y se ignora.') };
      case 'manualAgainstLinks':
        return { text: t('Los vínculos pedirían empezar el {date}.', { date: formatTime(x.date!) }) };
    }
  };

  return (
    <aside className="pl-inspector" aria-label={t('Inspector de tarea')}>
      <header>
        <h2>{t('Inspector de tarea')}</h2>
        <button type="button" className="nv-btn nv-btn--small" aria-label={t('Cerrar')} onClick={onClose}>
          ✕
        </button>
      </header>
      {!r || !task ? (
        <p>{t('Selecciona una tarea para ver sus datos.')}</p>
      ) : (
        <>
          <p className="pl-insname">
            {i + 1}. {task.name || t('(sin nombre)')}
          </p>
          <p>
            {t('Comienzo')}: {formatTime(r.start)}
            <br />
            {t('Fin')}: {formatTime(r.finish)}
          </p>
          {r.inactive && (
            <p className="pl-note">
              {t('Tarea inactiva: no ocupa recursos, no suma ni retiene a las que la siguen.')} {act('Activarla', () => ctl.toggleActive())}
            </p>
          )}
          {r.problems.length > 0 && (
            <>
              <h3>{t('Problemas')}</h3>
              <ul className="pl-insproblems">
                {r.problems.map((x, k) => {
                  const v = problem(x);
                  return (
                    <li key={k} data-problem={x.kind}>
                      {v.text} {v.action}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <h3>{t('Por qué empieza entonces')}</h3>
          <ul className="pl-insfactors">
            {[...r.factors]
              .sort((a, b) => Number(b.driving) - Number(a.driving))
              .map((f, k) => {
                const v = factor(f);
                return (
                  <li key={k} data-factor={f.kind} className={f.driving ? 'is-driving' : ''}>
                    {f.driving && <strong className="pl-insmark">{t('Decide la fecha')}</strong>}
                    <span>{v.text}</span> {v.action}
                  </li>
                );
              })}
          </ul>
          <h3>{t('Calendario')}</h3>
          <p>
            {r.calendar.elapsed
              ? t('Duración transcurrida: cuenta todo el tiempo, también el no laborable.')
              : r.calendar.withResources
                ? t('«{name}», y solo cuando también trabaja alguno de sus recursos.', { name: r.calendar.name })
                : r.calendar.own
                  ? t('«{name}», propio de la tarea.', { name: r.calendar.name })
                  : t('«{name}», el del proyecto.', { name: r.calendar.name })}
          </p>
        </>
      )}
    </aside>
  );
}
