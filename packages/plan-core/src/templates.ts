// Starting projects: the ones the program brings, and any project of the user turned into the start of another.
import { setAssignments } from './ops';
import { dayOfTime, MIN_PER_DAY, newAssignment, newProject, newResource, newTask, timeOf, type Day, type Link, type LinkType, type Project, type Resource, type Task, type Time } from './model';
import { editRecurring, insertRecurring } from './recurring';

export interface TemplateOptions {
  /** Name of the new project; empty = that of the template. */
  name?: string;
  /** The day the project starts, or the day it must end when the template is scheduled from the finish. */
  date: Day;
  /** Gives the texts of the template in the language of the program. */
  say?: (text: string) => string;
  currency?: string;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  /** Scheduled backwards from the date given (an event), not forwards from it. */
  fromFinish?: boolean;
  build(options: TemplateOptions): Project;
}

/** A task of a template: key, name, days of work (0 = milestone), predecessors ("a, b:SS+2") and resources ("who, who@3"). */
type Step = [key: string, name: string, days: number, after?: string, who?: string];
interface Phase {
  name: string;
  steps: Step[];
}
interface Who {
  name: string;
  type?: Resource['type'];
  maxUnits?: number;
}
interface Spec {
  id: string;
  name: string;
  description: string;
  fromFinish?: boolean;
  who: Record<string, Who>;
  phases: Phase[];
  /** A meeting every Monday while the project lasts. */
  weekly?: { name: string; times: number };
}

function assemble(spec: Spec, o: TemplateOptions): Project {
  const say = o.say ?? ((s: string) => s);
  let p = newProject(o.name?.trim() || say(spec.name), timeOf(o.date, 480));
  if (o.currency) p = { ...p, currency: o.currency };
  if (spec.fromFinish) p = { ...p, fromFinish: true, finish: timeOf(o.date, 1020) };
  const resources = new Map<string, Resource>();
  for (const [key, w] of Object.entries(spec.who)) resources.set(key, { ...newResource(say(w.name)), type: w.type ?? 'work', maxUnits: w.maxUnits ?? 1 });
  p = { ...p, resources: [...resources.values()] };

  const late: Partial<Task> = spec.fromFinish ? { constraint: { type: 'alap', date: null } } : {};
  const tasks: Task[] = [];
  const ids = new Map<string, string>();
  const staff: [string, string][] = [];
  for (const phase of spec.phases) {
    tasks.push({ ...newTask(say(phase.name), 1), ...late });
    for (const [key, name, days, after, who] of phase.steps) {
      const task = { ...newTask(say(name), 2), ...late, duration: days * p.minutesPerDay };
      const links: Link[] = [];
      for (const part of (after ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
        const m = /^(\w+)(?::(FS|SS|FF|SF)([+-]\d+)?)?$/.exec(part);
        const from = m && ids.get(m[1]!);
        if (!m || !from) throw new Error(`template ${spec.id}: bad predecessor "${part}"`);
        links.push({ task: from, type: (m[2] ?? 'FS') as LinkType, lag: Number(m[3] ?? 0) * p.minutesPerDay });
      }
      ids.set(key, task.id);
      tasks.push({ ...task, links });
      if (who) staff.push([task.id, who]);
    }
  }
  p = { ...p, tasks };
  for (const [id, who] of staff) {
    const list = who.split(',').map((s) => s.trim()).map((s) => {
      const [key, units] = s.split('@');
      const r = resources.get(key!);
      if (!r) throw new Error(`template ${spec.id}: unknown resource "${key}"`);
      return newAssignment(r.id, units ? Number(units) : 1);
    });
    p = setAssignments(p, id, list);
  }
  if (spec.weekly) {
    p = insertRecurring(p, p.tasks.length, say(spec.weekly.name), { freq: 'weekly', every: 1, days: [1], from: o.date, count: spec.weekly.times, duration: 60 }).project;
    // the series goes at the top level, after the phases
    const at = p.tasks.findIndex((t) => t.recurrence);
    const shift = p.tasks[at]!.outline - 1;
    if (shift) p = { ...p, tasks: p.tasks.map((t, i) => (i >= at ? { ...t, outline: t.outline - shift } : t)) };
  }
  return p;
}

const SPECS: Spec[] = [
  {
    id: 'simple',
    name: 'Plan sencillo',
    description: 'Cuatro fases (inicio, planificación, ejecución y cierre) con sus hitos.',
    who: { lead: { name: 'Responsable del proyecto' }, team: { name: 'Equipo', maxUnits: 3 } },
    phases: [
      { name: 'Inicio', steps: [['goal', 'Definir el objetivo y el alcance', 2, '', 'lead'], ['people', 'Identificar a los interesados', 1, 'goal', 'lead'], ['go', 'Inicio aprobado', 0, 'people']] },
      { name: 'Planificación', steps: [['split', 'Desglosar el trabajo', 2, 'go', 'lead, team'], ['estimate', 'Estimar duraciones y recursos', 2, 'split', 'lead'], ['plan', 'Plan aprobado', 0, 'estimate']] },
      { name: 'Ejecución', steps: [['work', 'Hacer el trabajo', 10, 'plan', 'team@2'], ['track', 'Seguir el avance', 10, 'work:SS', 'lead@0.25']] },
      { name: 'Cierre', steps: [['deliver', 'Entregar los resultados', 2, 'work, track', 'lead, team'], ['lessons', 'Anotar las lecciones aprendidas', 1, 'deliver', 'lead'], ['end', 'Proyecto cerrado', 0, 'lessons']] },
    ],
  },
  {
    id: 'construction',
    name: 'Construcción de una vivienda',
    description: 'De los planos a la entrega: cimientos, estructura, instalaciones y acabados.',
    who: {
      boss: { name: 'Jefe de obra' },
      arch: { name: 'Arquitecto' },
      crew: { name: 'Cuadrilla de albañiles', maxUnits: 4 },
      plumb: { name: 'Fontanero' },
      elec: { name: 'Electricista' },
      wood: { name: 'Carpintero' },
      paint: { name: 'Pintor', maxUnits: 2 },
      concrete: { name: 'Hormigón (m³)', type: 'material' },
    },
    phases: [
      { name: 'Preparación', steps: [['drawings', 'Planos y memoria', 15, '', 'arch'], ['permit', 'Licencia de obra', 20, 'drawings'], ['hire', 'Contratar a los proveedores', 10, 'drawings', 'boss']] },
      {
        name: 'Movimiento de tierras y cimientos',
        steps: [['clear', 'Limpiar y replantear el terreno', 2, 'permit, hire', 'crew@2, boss'], ['dig', 'Excavación', 4, 'clear', 'crew@3'], ['found', 'Cimientos', 8, 'dig', 'crew@4, concrete@30'], ['cure', 'Fraguado', 5, 'found']],
      },
      {
        name: 'Estructura',
        steps: [['walls', 'Muros y columnas', 12, 'cure', 'crew@4, concrete@18'], ['slabs', 'Forjados', 10, 'walls', 'crew@4, concrete@25'], ['roof', 'Cubierta', 8, 'slabs', 'crew@3']],
      },
      { name: 'Instalaciones', steps: [['water', 'Fontanería', 8, 'roof', 'plumb'], ['power', 'Electricidad', 8, 'roof', 'elec'], ['air', 'Climatización', 5, 'water, power']] },
      {
        name: 'Acabados',
        steps: [['plaster', 'Tabiques y revoques', 10, 'air', 'crew@3'], ['floor', 'Suelos y revestimientos', 10, 'plaster', 'crew@3'], ['joinery', 'Carpintería', 6, 'floor', 'wood'], ['painting', 'Pintura', 7, 'joinery', 'paint@2']],
      },
      { name: 'Entrega', steps: [['clean', 'Limpieza final', 2, 'painting', 'crew@2'], ['check', 'Inspección final', 1, 'clean', 'arch, boss'], ['keys', 'Entrega de la vivienda', 0, 'check']] },
    ],
  },
  {
    id: 'software',
    name: 'Desarrollo de software',
    description: 'Análisis, diseño, desarrollo, pruebas y puesta en marcha, con una reunión semanal.',
    who: { pm: { name: 'Jefe de proyecto' }, analyst: { name: 'Analista' }, designer: { name: 'Diseñador' }, dev: { name: 'Programador', maxUnits: 3 }, tester: { name: 'Probador' } },
    weekly: { name: 'Reunión de seguimiento', times: 10 },
    phases: [
      { name: 'Análisis', steps: [['reqs', 'Reunir los requisitos', 5, '', 'analyst, pm@0.5'], ['spec', 'Escribir la especificación', 4, 'reqs', 'analyst'], ['reqsOk', 'Requisitos aprobados', 0, 'spec']] },
      { name: 'Diseño', steps: [['arch', 'Arquitectura', 4, 'reqsOk', 'dev'], ['ui', 'Diseño de la interfaz', 6, 'reqsOk', 'designer'], ['designOk', 'Diseño aprobado', 0, 'arch, ui']] },
      { name: 'Desarrollo', steps: [['back', 'Servicios y base de datos', 15, 'designOk', 'dev@2'], ['front', 'Interfaz de usuario', 15, 'designOk', 'dev'], ['join', 'Integración', 5, 'back, front', 'dev@2']] },
      { name: 'Pruebas', steps: [['testPlan', 'Plan de pruebas', 3, 'designOk', 'tester'], ['test', 'Pruebas funcionales', 8, 'join, testPlan', 'tester'], ['fix', 'Corregir los errores', 6, 'test:SS+3', 'dev@2']] },
      { name: 'Puesta en marcha', steps: [['env', 'Preparar el entorno', 2, 'test, fix', 'dev'], ['docs', 'Documentación y formación', 4, 'test, fix', 'analyst'], ['release', 'Publicación', 0, 'env, docs']] },
    ],
  },
  {
    id: 'event',
    name: 'Organización de un evento',
    description: 'Programado hacia atrás desde la fecha del evento: cada tarea, lo más tarde posible.',
    fromFinish: true,
    who: { lead: { name: 'Coordinador' }, press: { name: 'Comunicación' }, team: { name: 'Equipo de apoyo', maxUnits: 3 } },
    phases: [
      { name: 'Planificación', steps: [['aim', 'Fijar los objetivos y el presupuesto', 3, '', 'lead'], ['venue', 'Elegir y reservar el lugar', 10, 'aim', 'lead'], ['vendors', 'Contratar a los proveedores', 8, 'venue', 'lead']] },
      { name: 'Programa', steps: [['speakers', 'Invitar a los ponentes', 10, 'aim', 'team'], ['agenda', 'Cerrar el programa', 5, 'speakers', 'team']] },
      {
        name: 'Difusión',
        steps: [['art', 'Diseñar los materiales', 6, 'agenda', 'press'], ['invite', 'Enviar las invitaciones', 3, 'art, venue', 'press'], ['signup', 'Recibir las inscripciones', 20, 'invite', 'team@0.5']],
      },
      {
        name: 'Preparación final',
        steps: [['confirm', 'Confirmar asistentes y proveedores', 3, 'signup, vendors', 'team'], ['kit', 'Preparar el material y la sala', 2, 'confirm', 'team@2'], ['rehearsal', 'Ensayo general', 1, 'kit', 'lead, team@2']],
      },
      { name: 'El evento', steps: [['day', 'Día del evento', 1, 'rehearsal', 'lead, press, team@3'], ['held', 'Evento celebrado', 0, 'day']] },
    ],
  },
  {
    id: 'marketing',
    name: 'Campaña de marketing',
    description: 'Estrategia, piezas, plan de medios, lanzamiento y análisis de resultados.',
    who: { lead: { name: 'Responsable de marketing' }, writer: { name: 'Redactor' }, designer: { name: 'Diseñador' }, analyst: { name: 'Analista' } },
    phases: [
      { name: 'Estrategia', steps: [['study', 'Estudiar el público y la competencia', 5, '', 'analyst'], ['message', 'Definir los mensajes y los objetivos', 3, 'study', 'lead'], ['budget', 'Presupuesto aprobado', 0, 'message']] },
      {
        name: 'Creación',
        steps: [['copy', 'Textos', 6, 'budget', 'writer'], ['art', 'Diseño gráfico', 8, 'budget', 'designer'], ['video', 'Vídeo', 10, 'art', 'designer'], ['review', 'Revisión y aprobación', 3, 'copy, video', 'lead']],
      },
      { name: 'Preparación', steps: [['media', 'Plan de medios', 4, 'budget', 'lead'], ['page', 'Página de destino', 6, 'review', 'writer, designer'], ['measure', 'Configurar la medición', 2, 'page', 'analyst']] },
      {
        name: 'Lanzamiento',
        steps: [['launch', 'Lanzamiento de la campaña', 0, 'media, measure'], ['publish', 'Publicar y anunciar', 20, 'launch', 'writer@0.5'], ['reply', 'Atender las respuestas', 20, 'publish:SS', 'lead@0.5']],
      },
      { name: 'Resultados', steps: [['results', 'Analizar los resultados', 4, 'publish, reply', 'analyst'], ['report', 'Informe final', 2, 'results', 'lead']] },
    ],
  },
  {
    id: 'move',
    name: 'Traslado de oficina',
    description: 'Inventario, nuevo espacio, servicios, mudanza y entrega de la oficina anterior.',
    who: { lead: { name: 'Coordinador' }, it: { name: 'Informática' }, movers: { name: 'Equipo de mudanzas', maxUnits: 4 }, boxes: { name: 'Cajas', type: 'material' } },
    phases: [
      { name: 'Preparación', steps: [['inventory', 'Hacer el inventario', 3, '', 'lead'], ['layout', 'Medir y distribuir el nuevo espacio', 4, 'inventory', 'lead'], ['company', 'Elegir la empresa de mudanzas', 5, 'inventory']] },
      { name: 'Servicios', steps: [['notify', 'Avisar a proveedores y clientes', 2, 'layout', 'lead'], ['lines', 'Contratar internet y teléfono', 10, 'layout', 'it@0.25'], ['network', 'Instalar la red y los equipos', 4, 'lines', 'it']] },
      { name: 'Mudanza', steps: [['pack', 'Embalar', 3, 'company, network', 'movers@3, boxes@120'], ['carry', 'Trasladar muebles y equipos', 2, 'pack', 'movers@4'], ['desks', 'Montar los puestos de trabajo', 2, 'carry', 'it, movers@2']] },
      { name: 'Cierre', steps: [['trial', 'Probar equipos y accesos', 1, 'desks', 'it'], ['handover', 'Entregar la oficina anterior', 1, 'desks', 'lead'], ['done', 'Traslado terminado', 0, 'trial, handover']] },
    ],
  },
];

const blank: ProjectTemplate = {
  id: 'blank',
  name: 'Proyecto en blanco',
  description: 'Sin tareas: empieza a escribir.',
  build: (o) => {
    const p = newProject(o.name?.trim() || (o.say ?? ((s: string) => s))('Proyecto nuevo'), timeOf(o.date, 480));
    return o.currency ? { ...p, currency: o.currency } : p;
  },
};

export const PROJECT_TEMPLATES: ProjectTemplate[] = [blank, ...SPECS.map((spec): ProjectTemplate => ({ id: spec.id, name: spec.name, description: spec.description, ...(spec.fromFinish ? { fromFinish: true } : {}), build: (o) => assemble(spec, o) }))];

export const projectTemplate = (id: string): ProjectTemplate | undefined => PROJECT_TEMPLATES.find((x) => x.id === id);

export interface StartingPointOptions {
  name?: string;
  /** The new start of the project, or its new end when it is scheduled from the finish. */
  date: Day;
  /** Keep the resources and their assignments (default: yes). */
  resources?: boolean;
}

/**
 * A project of the user as the start of another: the same plan moved to another date, without what happened to it
 * (progress, actual values, baselines, status date) nor its macros. Calendars, rates and availability keep their dates,
 * as they are facts of the calendar.
 */
export function asStartingPoint(source: Project, o: StartingPointOptions): Project {
  const anchor = source.fromFinish && source.finish !== undefined ? source.finish : source.start;
  const days = o.date - dayOfTime(anchor);
  const move = (t: Time): Time => t + days * MIN_PER_DAY;
  const maybe = (t: Time | null): Time | null => (t === null ? null : move(t));
  const keep = o.resources !== false;
  const { macros: _macros, ...rest } = source;
  const tasks = source.tasks.map((t): Task => {
    const { levelDelay: _delay, subproject, recurrence, ...task } = t;
    return {
      ...task,
      percent: 0,
      actualStart: null,
      actualFinish: null,
      actualWork: null,
      actualCost: null,
      constraint: { ...task.constraint, date: maybe(task.constraint.date) },
      deadline: maybe(task.deadline),
      manualStart: maybe(task.manualStart),
      manualFinish: maybe(task.manualFinish),
      assignments: keep ? task.assignments.map((a) => ({ ...a, actualWork: null, actualCost: null })) : [],
      // an inserted project is no longer read again from its file
      ...(subproject ? { subproject: { name: subproject.name, path: subproject.path } } : {}),
      ...(recurrence ? { recurrence: { ...recurrence, from: recurrence.from + days, ...(recurrence.until !== undefined ? { until: recurrence.until + days } : {}) } } : {}),
    };
  });
  let p: Project = {
    ...rest,
    name: o.name?.trim() || source.name,
    start: move(source.start),
    ...(source.finish !== undefined ? { finish: move(source.finish) } : {}),
    tasks,
    resources: keep ? source.resources : [],
    baselines: source.baselines.map(() => null),
    statusDate: null,
  };
  // the days of a series are worked out again, so that a weekly one stays on its weekday
  if (days) for (const t of tasks) if (t.recurrence) p = editRecurring(p, t.id, t.name, t.recurrence).project;
  return p;
}
