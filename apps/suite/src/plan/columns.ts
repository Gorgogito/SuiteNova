import {
  TASK_TYPE_LABEL, assignResource, dayBasis, dayOfTime, fieldsOf, formatDuration, formatTime, formatValue, isEstimated, isSummary, newAssignment, newResource, nowIn, parseDateTime, parseDuration, schedule, setAssignments, setDuration, setPredecessors, setTaskType, setWork, taskValue,
  setActive, updateTask,
  type FieldContext, type FieldDef, type Project, type Schedule, type TaskType,
} from '@suitenova/plan-core';

export interface ColumnDef {
  id: string;
  label: string;
  width: number;
  align: 'left' | 'right';
}

/** Columns the table starts with. */
export const DEFAULT_COLUMNS = ['name', 'duration', 'start', 'finish', 'percent', 'predecessors', 'resources'];

const WIDTHS: Record<string, number> = { name: 220, id: 36, wbs: 60, duration: 66, start: 124, finish: 124, percent: 62, predecessors: 92, resources: 120, work: 74, actualWork: 80, remainingWork: 80, cost: 92, actualCost: 92, remainingCost: 92, fixedCost: 84, slack: 70, notes: 160, type: 110, constraint: 140, calendar: 110 };
const LABELS: Record<string, string> = { name: 'Nombre de la tarea', duration: 'Duración', start: 'Comienzo', finish: 'Fin', percent: '% compl.', predecessors: 'Predecesoras', resources: 'Recursos' };
const LEFT = new Set(['name', 'predecessors', 'resources', 'notes', 'type', 'constraint', 'calendar', 'wbs']);

export function columnDef(p: Project, id: string): ColumnDef | null {
  const f = fieldsOf(p, 'task').find((x) => x.id === id);
  if (!f) return null;
  return { id, label: LABELS[id] ?? f.label, width: WIDTHS[id] ?? (f.type === 'date' ? 124 : f.type === 'text' ? 120 : 84), align: LEFT.has(id) || f.type === 'text' ? 'left' : 'right' };
}

/** What a cell shows. */
export function cellText(ctx: FieldContext, i: number, id: string): string {
  const t = ctx.p.tasks[i];
  const s = ctx.s.tasks[i];
  if (!t || !s) return '';
  if (id === 'duration') return formatDuration(s.duration, t.elapsed && !s.summary, dayBasis(ctx.p, s.summary ? null : t), isEstimated(ctx.p, i));
  if (id === 'name') return t.name;
  const v = taskValue(ctx, i, id);
  const f = fieldsOf(ctx.p, 'task').find((x) => x.id === id);
  if (f?.type === 'date') return typeof v === 'number' ? formatTime(v, true) : '';
  if (id === 'percent') return `${Math.round(Number(v ?? 0))}`;
  if (id === 'slack') return typeof v === 'number' ? formatDuration(v, false, ctx.p) : '';
  if (f?.type === 'duration') return typeof v === 'number' ? formatDuration(Math.abs(v), false, ctx.p).replace(/^/, v < 0 ? '-' : '') : '';
  return f ? formatValue(ctx, f.type, v) : '';
}

const CUSTOM_EDITABLE = (p: Project, id: string): FieldDef | null => {
  if (!id.startsWith('custom:')) return null;
  const def = p.customFields.find((c) => c.id === id.slice(7) && c.target === 'task');
  return def && !def.formula ? { id, label: def.name, type: def.type === 'list' ? 'text' : def.type } : null;
};

const EDITABLE = new Set(['name', 'duration', 'start', 'finish', 'percent', 'predecessors', 'resources', 'work', 'actualWork', 'fixedCost', 'deadline', 'notes', 'type', 'manual', 'effortDriven', 'elapsed', 'priority', 'active']);

/** What editing a cell needs: the project and, when it is already worked out, its schedule. */
export interface CellContext {
  p: Project;
  s?: Schedule;
}

export function isEditable(ctx: CellContext, i: number, id: string): boolean {
  if (!ctx.p.tasks[i]) return false;
  const summary = isSummary(ctx.p.tasks, i);
  if (summary && !['name', 'notes', 'active'].includes(id) && !id.startsWith('custom:')) return false;
  if (id.startsWith('custom:')) return !!CUSTOM_EDITABLE(ctx.p, id) && !summary;
  return EDITABLE.has(id);
}

/** The columns that can be written in a task that is just starting (the blank row at the end). */
export const canStartWith = (p: Project, id: string): boolean => (id.startsWith('custom:') ? !!CUSTOM_EDITABLE(p, id) : EDITABLE.has(id));

const parseNumber = (v: string): number | null => {
  const n = Number(v.replace(',', '.').replace(/[^\d.\-]/g, ''));
  return v.trim() !== '' && Number.isFinite(n) ? n : null;
};

const YES = /^(s|sí|si|y|yes|true|1|verdadero)$/i;
const NO = /^(n|no|false|0|falso)$/i;

const TYPE_BY_TEXT: Record<string, TaskType> = { unidades: 'units', 'unidades fijas': 'units', units: 'units', duración: 'duration', 'duración fija': 'duration', duracion: 'duration', 'duracion fija': 'duration', duration: 'duration', trabajo: 'work', 'trabajo fijo': 'work', work: 'work' };

/** Apply the text typed in a cell. Returns the new project, or an error message. */
export function applyCell(ctx: CellContext, i: number, id: string, text: string): { project: Project } | { error: string } {
  const p = ctx.p;
  const today = () => dayOfTime(nowIn(p.timeZone));
  const t = p.tasks[i];
  if (!t) return { project: p };
  const v = text.trim();
  const ok = (project: Project) => ({ project });
  switch (id) {
    case 'name': return ok(updateTask(p, t.id, { name: v }));
    case 'notes': return ok(updateTask(p, t.id, { notes: text }));
    case 'duration': {
      const d = parseDuration(v, dayBasis(p, t));
      if (!d) return { error: 'Escribe una duración como 5, 3d, 2sem, 12h, 90min o 2ed (días transcurridos).' };
      if (d.minutes > 5000 * p.minutesPerDay) return { error: 'La duración es demasiado grande.' };
      return ok(setDuration(p, t.id, d.minutes, d.elapsed, d.estimated));
    }
    case 'start':
    case 'finish': {
      if (!v) return ok(p);
      const time = parseDateTime(v, id === 'start' ? 480 : 1020, today());
      if (time === null) return { error: 'Escribe una fecha como 14/03/2025, 14/3 10:30, 14 mar o lun.' };
      if (t.manual) return ok(updateTask(p, t.id, id === 'start' ? { manualStart: time } : { manualFinish: time }));
      // from the finish the task goes as late as it can: a date typed is a limit on that side, as in Project
      const type = p.fromFinish ? (id === 'start' ? 'snlt' : 'fnlt') : id === 'start' ? 'snet' : 'fnet';
      return ok(updateTask(p, t.id, { constraint: { type, date: time } }));
    }
    case 'deadline': {
      if (!v) return ok(updateTask(p, t.id, { deadline: null }));
      const time = parseDateTime(v, 1020, today());
      return time === null ? { error: 'Escribe una fecha como 14/03/2025 o 14/03/2025 17:00.' } : ok(updateTask(p, t.id, { deadline: time }));
    }
    case 'priority': {
      const n = parseNumber(v);
      if (n === null || n < 0 || n > 1000) return { error: 'La prioridad debe estar entre 0 y 1000 (500 es la normal).' };
      return ok(updateTask(p, t.id, { priority: n === 500 ? undefined : Math.round(n) }));
    }
    case 'active': {
      const on = YES.test(v) ? true : NO.test(v) ? false : null;
      if (on === null) return { error: 'Escribe Sí o No.' };
      const r = setActive(p, [t.id], on);
      return r.refused ? { error: 'Las tareas con avance no se pueden desactivar.' } : ok(r.project);
    }
    case 'percent': {
      const n = parseNumber(v);
      if (n === null || n < 0 || n > 100) return { error: 'El porcentaje debe estar entre 0 y 100.' };
      if (t.inactive && n > 0) return { error: 'Una tarea inactiva no puede tener avance: actívala primero.' };
      return ok(updateTask(p, t.id, { percent: Math.round(n) }));
    }
    case 'fixedCost': {
      const n = parseNumber(v || '0');
      return n === null || n < 0 ? { error: 'El costo fijo no es válido.' } : ok(updateTask(p, t.id, { fixedCost: n }));
    }
    case 'work':
    case 'actualWork': {
      if (id === 'actualWork' && !v) return ok(updateTask(p, t.id, { actualWork: null }));
      const d = parseDuration(/\d\s*[a-z]/i.test(v) ? v : `${v}h`, dayBasis(p, t));
      if (!d) return { error: 'Escribe el trabajo en horas, como 40 o 40h (también 2d, 90min).' };
      return ok(id === 'work' ? setWork(p, t.id, d.minutes) : updateTask(p, t.id, { actualWork: d.minutes }));
    }
    case 'type': {
      const k = TYPE_BY_TEXT[v.toLowerCase()] ?? (Object.entries(TASK_TYPE_LABEL).find(([, l]) => l.toLowerCase() === v.toLowerCase())?.[0] as TaskType | undefined);
      return k ? ok(setTaskType(p, t.id, k)) : { error: 'Escribe Unidades fijas, Duración fija o Trabajo fijo.' };
    }
    case 'manual':
    case 'effortDriven':
    case 'elapsed': {
      const on = YES.test(v) ? true : NO.test(v) ? false : null;
      if (on === null) return { error: 'Escribe Sí o No.' };
      if (id === 'manual') {
        if (!on) return ok(updateTask(p, t.id, { manual: false, manualStart: null, manualFinish: null }));
        const st = (ctx.s ?? schedule(p)).tasks[i]!;
        return ok(updateTask(p, t.id, { manual: true, manualStart: st.start, manualFinish: st.finish }));
      }
      if (id === 'elapsed') return ok(updateTask(p, t.id, { elapsed: on }));
      return ok(updateTask(p, t.id, { effortDriven: on }));
    }
    case 'predecessors': {
      const r = setPredecessors(p, i, v);
      return r.error ? { error: r.error } : ok(r.project);
    }
    case 'resources': {
      const out: ReturnType<typeof newAssignment>[] = [];
      const resources = [...p.resources];
      for (const raw of v.split(/[;,]/)) {
        const part = raw.trim();
        if (!part) continue;
        const m = /^(.*?)\s*(?:\[\s*(\d+(?:[.,]\d+)?)\s*(%)?\s*\])?$/.exec(part)!;
        const name = m[1]!.trim();
        if (!name || /[[\]]/.test(name)) return { error: `No se entiende "${part}". Escribe el nombre del recurso y, si quieres, sus unidades: Ana[50%].` };
        let r = resources.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
        // a name that is not in the resource sheet becomes a new work resource, as in Project
        if (!r) resources.push((r = newResource(name)));
        let units = m[2] ? Number(m[2].replace(',', '.')) : 1;
        if (m[3] || (r.type === 'work' && m[2] && units > 10)) units /= 100;
        // someone who was already on the task keeps how they work on it (overtime, contour, rates, actual figures)
        const was = t.assignments.find((a) => a.resource === r!.id);
        if (!out.some((a) => a.resource === r!.id)) out.push(was ? { ...was, units } : newAssignment(r.id, units));
      }
      return ok(setAssignments(resources.length === p.resources.length ? p : { ...p, resources }, t.id, out));
    }
    default: {
      const def = CUSTOM_EDITABLE(p, id);
      if (!def) return ok(p);
      const key = id.slice(7);
      let val: string | number | boolean | null;
      if (!v) val = null;
      else if (def.type === 'number' || def.type === 'cost') {
        const n = parseNumber(v);
        if (n === null) return { error: 'Escribe un número.' };
        val = n;
      } else if (def.type === 'date') {
        const time = parseDateTime(v, 480, today());
        if (time === null) return { error: 'Escribe una fecha como 14/03/2025.' };
        val = time;
      } else if (def.type === 'duration') {
        const d = parseDuration(v, p);
        if (!d) return { error: 'Escribe una duración como 5d o 4h.' };
        val = d.minutes;
      } else if (def.type === 'flag') {
        const on = YES.test(v) ? true : NO.test(v) ? false : null;
        if (on === null) return { error: 'Escribe Sí o No.' };
        val = on;
      } else val = v;
      const cf = p.customFields.find((c) => c.id === key);
      if (cf?.type === 'list' && val !== null && cf.list && !cf.list.some((x) => x.toLowerCase() === String(val).toLowerCase())) return { error: `Elige uno de: ${cf.list.join(', ')}.` };
      return ok(updateTask(p, t.id, { custom: { ...t.custom, [key]: val } }));
    }
  }
}

/** Empty a cell (the Delete key). Returns null when there is nothing in it to take out. */
export function clearCell(ctx: CellContext, i: number, id: string): Project | null {
  const p = ctx.p;
  const t = p.tasks[i];
  if (!t || !isEditable(ctx, i, id)) return null;
  switch (id) {
    case 'name':
      return t.name ? updateTask(p, t.id, { name: '' }) : null;
    case 'notes':
      return t.notes ? updateTask(p, t.id, { notes: '' }) : null;
    case 'duration':
      return setDuration(p, t.id, p.minutesPerDay, false, true);
    case 'start':
    case 'finish': {
      // the date written by hand left a constraint: taking it out frees the task
      const mine = id === 'start' ? ['snet', 'snlt', 'mso'] : ['fnet', 'fnlt', 'mfo'];
      return !t.manual && mine.includes(t.constraint.type) ? updateTask(p, t.id, { constraint: { type: 'asap', date: null } }) : null;
    }
    case 'percent':
      return t.percent ? updateTask(p, t.id, { percent: 0 }) : null;
    case 'predecessors':
      return t.links.length ? updateTask(p, t.id, { links: [] }) : null;
    case 'resources':
      return t.assignments.length ? setAssignments(p, t.id, []) : null;
    case 'actualWork':
      return t.actualWork !== null ? updateTask(p, t.id, { actualWork: null }) : null;
    case 'fixedCost':
      return t.fixedCost ? updateTask(p, t.id, { fixedCost: 0 }) : null;
    case 'deadline':
      return t.deadline !== null ? updateTask(p, t.id, { deadline: null }) : null;
    case 'priority':
      return t.priority !== undefined ? updateTask(p, t.id, { priority: undefined }) : null;
    default: {
      if (!id.startsWith('custom:')) return null;
      const key = id.slice(7);
      return t.custom[key] != null ? updateTask(p, t.id, { custom: { ...t.custom, [key]: null } }) : null;
    }
  }
}

export { assignResource };
