/** Starting a project: the templates with a small picture of each plan, and a project of the user as the start of another. */
import { Button, Checkbox, DialogActions, DialogContent, DialogTitle, Input } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { PROJECT_TEMPLATES, asStartingPoint, dayOfTime, dowOf, isSummary, parseDateText, schedule, todayDay, type Day, type Project, type ProjectTemplate } from '@suitenova/plan-core';
import { useMemo, useState } from 'react';
import { StickyDialog } from '../mail/StickyDialog';
import { fmtDate } from './ctl';

/** The Monday that comes next (today when it is one). */
export const nextMonday = (today: Day = todayDay()): Day => today + ((1 - dowOf(today) + 7) % 7);

/** The date a template is offered with: next Monday to start, or a Friday about three months later to end. */
export const defaultDate = (tpl: Pick<ProjectTemplate, 'fromFinish'>, today: Day = todayDay()): Day => nextMonday(today) + (tpl.fromFinish ? 88 : 0);

const PICTURE = { width: 160, height: 96 };

/** The bars of a plan, small. */
function Picture({ project }: { project: Project }) {
  const s = schedule(project);
  // the meetings of a series would fill the picture with dots
  const series = new Set<number>();
  project.tasks.forEach((task, i) => {
    if (!task.recurrence) return;
    for (let k = i; k < project.tasks.length && (k === i || project.tasks[k]!.outline > task.outline); k++) series.add(k);
  });
  const rows = project.tasks.map((_, i) => i).filter((i) => !series.has(i));
  const from = Math.min(...rows.map((i) => s.tasks[i]!.start));
  const to = Math.max(...rows.map((i) => s.tasks[i]!.finish));
  const x = (time: number) => 4 + ((time - from) / Math.max(1, to - from)) * (PICTURE.width - 10);
  const step = Math.min(8, (PICTURE.height - 8) / Math.max(1, rows.length));
  return (
    <svg viewBox={`0 0 ${PICTURE.width} ${PICTURE.height}`} aria-hidden="true">
      {!rows.length && [1, 2, 3, 4, 5].map((n) => <line key={n} x1={4} x2={PICTURE.width - 4} y1={n * 16} y2={n * 16} className="pl-tpl-line" />)}
      {rows.map((i, n) => {
        const a = x(s.tasks[i]!.start);
        const w = Math.max(1.5, x(s.tasks[i]!.finish) - a);
        const y = 4 + n * step;
        const h = Math.max(1.5, step * 0.62);
        if (isSummary(project.tasks, i)) return <rect key={i} x={a} y={y} width={w} height={h * 0.6} className="pl-tpl-summary" />;
        if (s.tasks[i]!.finish === s.tasks[i]!.start) return <path key={i} d={`M${a} ${y}l${h / 2} ${h / 2}l${-h / 2} ${h / 2}l${-h / 2} ${-h / 2}z`} className="pl-tpl-summary" />;
        return <rect key={i} x={a} y={y} width={w} height={h} rx={0.8} className="pl-tpl-bar" />;
      })}
    </svg>
  );
}

function DateAndName({ name, onName, namePlaceholder, date, onDate, fromFinish, onEnter }: { name: string; onName: (v: string) => void; namePlaceholder: string; date: string; onDate: (v: string) => void; fromFinish: boolean; onEnter: () => void }) {
  const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && (e.preventDefault(), onEnter());
  return (
    <div className="pl-tpl-fields">
      <label>
        {t('Nombre del proyecto')}
        <Input value={name} placeholder={namePlaceholder} onChange={(_e, d) => onName(d.value)} onKeyDown={enter} />
      </label>
      <label>
        {fromFinish ? t('Termina el') : t('Comienza el')}
        <Input value={date} onChange={(_e, d) => onDate(d.value)} onKeyDown={enter} />
      </label>
    </div>
  );
}

const BAD_DATE = 'Escribe la fecha como 14/03/2025.';

export function TemplateGallery({ onCreate, onFromProject }: { onCreate: (id: string, date: Day, name: string) => void; onFromProject: () => void }) {
  // calculated once for each opening of the gallery
  const cards = useMemo(() => PROJECT_TEMPLATES.map((tpl) => ({ tpl, project: tpl.build({ date: defaultDate(tpl), say: t }) })), []);
  const [chosen, setChosen] = useState('blank');
  const [name, setName] = useState('');
  const [start, setStart] = useState(() => fmtDate(defaultDate({})));
  const [finish, setFinish] = useState(() => fmtDate(defaultDate({ fromFinish: true })));
  const [error, setError] = useState('');
  const card = cards.find((c) => c.tpl.id === chosen) ?? cards[0]!;
  const fromFinish = !!card.tpl.fromFinish;
  const create = (id: string = card.tpl.id) => {
    const tpl = cards.find((c) => c.tpl.id === id)!.tpl;
    const day = parseDateText(tpl.fromFinish ? finish : start);
    if (day === null) return setError(BAD_DATE);
    onCreate(id, day, name);
  };
  const s = card.project.tasks.length ? schedule(card.project) : null;
  return (
    <div className="pl-tpl">
      <ul className="pl-templates" aria-label={t('Plantillas')}>
        {cards.map(({ tpl, project }) => (
          <li key={tpl.id}>
            <button
              type="button"
              data-template={tpl.id}
              aria-pressed={tpl.id === card.tpl.id}
              onClick={() => {
                setChosen(tpl.id);
                setError('');
              }}
              onDoubleClick={() => create(tpl.id)}
            >
              <Picture project={project} />
              <strong>{t(tpl.name)}</strong>
              <span>{t(tpl.description)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="pl-tpl-detail">
        <DateAndName name={name} onName={setName} namePlaceholder={card.project.name} date={fromFinish ? finish : start} onDate={(v) => (fromFinish ? setFinish(v) : setStart(v), setError(''))} fromFinish={fromFinish} onEnter={() => create()} />
        <Button appearance="primary" onClick={() => create()}>
          {t('Crear proyecto')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="pl-error">
          {t(error)}
        </p>
      )}
      <p className="pl-hint" data-testid="template-summary">
        {s
          ? `${t('{n} tareas · {r} recursos · {d} días laborables.', { n: card.project.tasks.length, r: card.project.resources.length, d: Math.round(s.duration / card.project.minutesPerDay) })} ${t('Las duraciones son de ejemplo y los recursos son puestos sin tarifa: ajústalos a tu caso.')}`
          : t('Sin tareas: empieza a escribir.')}
      </p>
      <div>
        <Button onClick={onFromProject}>{t('Usar un proyecto como partida…')}</Button>
      </div>
    </div>
  );
}

export function TemplatesDialog({ open, onCreate, onFromProject, onClose }: { open: boolean; onCreate: (id: string, date: Day, name: string) => void; onFromProject: () => void; onClose: () => void }) {
  return (
    <StickyDialog open={open} onClose={onClose} width={820}>
      {open && (
        <>
          <DialogTitle>{t('Nuevo desde plantilla')}</DialogTitle>
          <DialogContent>
            <TemplateGallery
              onCreate={(id, date, name) => {
                onClose();
                onCreate(id, date, name);
              }}
              onFromProject={() => {
                onClose();
                onFromProject();
              }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>{t('Cancelar')}</Button>
          </DialogActions>
        </>
      )}
    </StickyDialog>
  );
}

/**
 * The date a project used as a start is offered with: the next one that falls on the weekday it started on, so that its
 * dates keep their weekdays. Planned backwards, the weekday is that of its end, as far ahead as the plan is long.
 */
export function startingDate(source: Project, today: Day = todayDay()): Day {
  const end = source.fromFinish && source.finish !== undefined ? source.finish : null;
  const s = end === null ? null : schedule(source);
  const base = today + (s ? dayOfTime(s.finish) - dayOfTime(s.start) : 0);
  return base + ((dowOf(dayOfTime(end ?? source.start)) - dowOf(base) + 7) % 7);
}

export interface StartingRequest {
  project: Project;
  fileName: string;
}

function StartingForm({ request, onCreate, onClose }: { request: StartingRequest; onCreate: (project: Project) => void; onClose: () => void }) {
  const source = request.project;
  const fromFinish = !!source.fromFinish;
  const [name, setName] = useState(source.name);
  const [date, setDate] = useState(() => fmtDate(startingDate(source)));
  const [resources, setResources] = useState(true);
  const [error, setError] = useState('');
  const create = () => {
    const day = parseDateText(date);
    if (day === null) return setError(BAD_DATE);
    onCreate(asStartingPoint(source, { name, date: day, resources }));
  };
  return (
    <>
      <DialogTitle>{t('Usar un proyecto como partida')}</DialogTitle>
      <DialogContent>
        <p className="pl-hint">{t('«{name}». Tareas: {n}. Recursos: {r}.', { name: request.fileName, n: source.tasks.length, r: source.resources.length })}</p>
        <DateAndName name={name} onName={setName} namePlaceholder={source.name} date={date} onDate={(v) => (setDate(v), setError(''))} fromFinish={fromFinish} onEnter={create} />
        <Checkbox checked={resources} onChange={(_e, d) => setResources(d.checked === true)} label={t('Conservar los recursos y sus asignaciones')} />
        <p className="pl-hint">{t('Se quitan el avance, los datos reales, las líneas base, la fecha de estado y las macros. Las fechas de las tareas se mueven con el proyecto; los calendarios y las tarifas conservan las suyas. El archivo elegido no se modifica.')}</p>
        {error && (
          <p role="alert" className="pl-error">
            {t(error)}
          </p>
        )}
      </DialogContent>
      <DialogActions>
        <Button appearance="primary" onClick={create}>
          {t('Crear proyecto')}
        </Button>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
      </DialogActions>
    </>
  );
}

export function StartingDialog({ request, onCreate, onClose }: { request: StartingRequest | null; onCreate: (project: Project) => void; onClose: () => void }) {
  return (
    <StickyDialog open={!!request} onClose={onClose} width={560}>
      {request && <StartingForm request={request} onCreate={onCreate} onClose={onClose} />}
    </StickyDialog>
  );
}

const WELCOME = 'nova.plan.welcome';
export const welcomeWanted = (): boolean => {
  try {
    return localStorage.getItem(WELCOME) !== 'off';
  } catch {
    return true;
  }
};

/** What a new window offers before anything is written: the templates over the empty table. */
export function Welcome({ onCreate, onFromProject, onClose }: { onCreate: (id: string, date: Day, name: string) => void; onFromProject: () => void; onClose: () => void }) {
  const [never, setNever] = useState(false);
  return (
    <section className="pl-welcome" aria-label={t('Empezar un proyecto')} data-testid="welcome" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <header>
        <strong>{t('Empezar un proyecto')}</strong>
        <button type="button" className="pl-x" aria-label={t('Cerrar')} onClick={onClose}>
          ×
        </button>
      </header>
      <TemplateGallery onCreate={onCreate} onFromProject={onFromProject} />
      <label>
        <input
          type="checkbox"
          checked={never}
          onChange={(e) => {
            setNever(e.target.checked);
            try {
              if (e.target.checked) localStorage.setItem(WELCOME, 'off');
              else localStorage.removeItem(WELCOME);
            } catch {
              // without storage the choice lasts only for this window
            }
          }}
        />{' '}
        {t('No mostrar al empezar')}
      </label>
    </section>
  );
}
