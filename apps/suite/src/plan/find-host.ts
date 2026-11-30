/**
 * Search and replace in a project: the columns on show, the notes and the text fields of the tasks (in the resource
 * sheet, the names, groups and addresses of the resources). Only text is replaced: names, notes, resource assignments and
 * text fields; dates, durations and the like are found but left alone.
 */
import { t } from '@suitenova/core-ui';
import { expandReplacement, findInText, replaceAllInText, type Compiled, type Match } from '@suitenova/find-core';
import { filteredRows, updateTask, type Project, type Resource } from '@suitenova/plan-core';
import type { FindHost, FindRequest, FindStatus } from '../find';
import { applyCell, cellText, columnDef } from './columns';
import type { PlanCtl } from './ctl';

interface Place {
  /** Task row, or resource position in the resource sheet. */
  index: number;
  column: string;
  text: string;
}
type Hit = Place & { match: Match };

const RESOURCE_FIELDS: [keyof Resource & ('name' | 'group' | 'email'), string][] = [
  ['name', 'Nombre del recurso'],
  ['group', 'Grupo'],
  ['email', 'Correo'],
];

/** The custom fields whose values are plain text (a formula is calculated). */
const textFields = (p: Project) => p.customFields.filter((c) => c.target === 'task' && !c.formula && (c.type === 'text' || c.type === 'list')).map((c) => `custom:${c.id}`);

export const replaceable = (p: Project, column: string): boolean => column === 'name' || column === 'notes' || column === 'resources' || textFields(p).includes(column);

/** The columns a search goes through, in the order it goes through them. */
export function searched(ctl: PlanCtl): { id: string; label: string }[] {
  if (ctl.view === 'resourceSheet') return RESOURCE_FIELDS.map(([id, label]) => ({ id, label }));
  const ids = [...new Set([...ctl.columns, 'notes', ...textFields(ctl.project)])];
  return ids.flatMap((id) => {
    const def = columnDef(ctl.project, id);
    return def ? [{ id, label: def.label }] : [];
  });
}

function places(ctl: PlanCtl, only: string): Place[] {
  const columns = searched(ctl)
    .map((c) => c.id)
    .filter((c) => !only || c === only);
  const p = ctl.project;
  if (ctl.view === 'resourceSheet') return p.resources.flatMap((r, index) => columns.map((column) => ({ index, column, text: String(r[column as 'name'] ?? '') })));
  const ctx = ctl.ctx;
  if (!ctx) return [];
  return filteredRows(ctx, p.view.filter).flatMap((index) => columns.map((column) => ({ index, column, text: column === 'notes' ? p.tasks[index]!.notes : cellText(ctx, index, column) })));
}

const matches = (ctl: PlanCtl, q: Compiled, only: string): Hit[] => places(ctl, only).flatMap((p) => findInText(q, p.text).map((match) => ({ ...p, match })));

/** The project with a new text in a cell, or why it cannot have it. */
function rewrite(p: Project, place: Place, text: string): { project: Project } | { error: string } {
  const task = p.tasks[place.index]!;
  if (place.column === 'notes') return { project: updateTask(p, task.id, { notes: text }) };
  return applyCell({ p }, place.index, place.column, text);
}

const only = (req: FindRequest) => (typeof req.filters.column === 'string' ? req.filters.column : '');

export function planFindHost(ctl: PlanCtl): FindHost {
  let last: FindRequest | null = null;
  let cur = -1;
  const status = (list: Hit[]): FindStatus => ({ count: list.length, current: list.length ? cur : -1 });
  const label = (column: string) => t(searched(ctl).find((c) => c.id === column)?.label ?? column);
  const show = (h: Hit | undefined) => {
    if (!h) return;
    if (ctl.view === 'resourceSheet') {
      ctl.foundResource = ctl.project.resources[h.index]?.id ?? null;
      ctl.touch();
      return;
    }
    ctl.reveal(h.index, h.column);
    // a match in a column that is not on show: say where it is
    ctl.say(ctl.columns.includes(h.column) ? '' : t('Se encontró en «{column}» de la fila {row}.', { column: label(h.column), row: h.index + 1 }));
  };
  const replaceIn = (req: FindRequest, template: string, h: Hit): boolean => {
    const text = h.text.slice(0, h.match.start) + expandReplacement(req.query, h.match, template) + h.text.slice(h.match.end);
    if (ctl.view === 'resourceSheet') {
      const id = ctl.project.resources[h.index]!.id;
      ctl.commit({ ...ctl.project, resources: ctl.project.resources.map((r) => (r.id === id ? { ...r, [h.column]: text } : r)) });
      return true;
    }
    if (!replaceable(ctl.project, h.column)) return false;
    const r = rewrite(ctl.project, h, text);
    if ('error' in r) {
      ctl.say(r.error);
      return false;
    }
    ctl.commit(r.project);
    return true;
  };

  return {
    get features() {
      return { modes: ['normal' as const, 'regex' as const], replace: true, filters: [{ id: 'column', label: 'Buscar en', kind: 'select' as const, options: searched(ctl).map((c) => ({ value: c.id, label: t(c.label) })) }] };
    },
    selectionText: () => '',
    find(req) {
      last = req;
      const list = matches(ctl, req.query, only(req));
      // from the row with the cursor on
      const from = ctl.view === 'resourceSheet' ? 0 : Math.max(0, ctl.cursorRow);
      const i = list.findIndex((h) => h.index >= from);
      cur = list.length ? Math.max(0, i) : -1;
      show(list[cur]);
      return status(list);
    },
    step(dir) {
      if (!last) return { count: 0, current: -1 };
      const list = matches(ctl, last.query, only(last));
      if (!list.length) return status(list);
      cur = (cur + dir + list.length) % list.length;
      show(list[cur]);
      return status(list);
    },
    replaceCurrent(req, template) {
      last = req;
      let list = matches(ctl, req.query, only(req));
      if (!list.length) return status(list);
      cur = Math.min(Math.max(cur, 0), list.length - 1);
      const h = list[cur]!;
      const end = h.match.start + expandReplacement(req.query, h.match, template).length;
      if (replaceIn(req, template, h)) {
        list = matches(ctl, req.query, only(req));
        // on to what follows what was written (which may match again)
        const after = list.findIndex((x) => x.index > h.index || (x.index === h.index && (order(x.column) > order(h.column) || (x.column === h.column && x.match.start >= end))));
        cur = after >= 0 ? after : list.length ? 0 : -1;
      } else cur = (cur + 1) % list.length;
      show(list[cur]);
      return status(list);
    },
    replaceAll(req, template) {
      let count = 0;
      const where = places(ctl, only(req));
      if (ctl.view === 'resourceSheet') {
        const resources = ctl.project.resources.map((r) => ({ ...r }));
        for (const place of where) {
          const r = replaceAllInText(req.query, place.text, template);
          if (!r.count || r.text === place.text) continue;
          count += r.count;
          (resources[place.index] as unknown as Record<string, string>)[place.column] = r.text;
        }
        if (count) ctl.commit({ ...ctl.project, resources });
        return count;
      }
      // one step to undo, whatever the number of cells
      let next = ctl.project;
      for (const place of where) {
        if (!replaceable(next, place.column)) continue;
        const r = replaceAllInText(req.query, place.text, template);
        if (!r.count || r.text === place.text) continue;
        const done = rewrite(next, place, r.text);
        if ('error' in done || done.project === next) continue;
        next = done.project;
        count += r.count;
      }
      if (count) ctl.commit(next);
      cur = -1;
      return count;
    },
    list: (req) => matches(ctl, req.query, only(req)).map((h, i) => ({ label: `${t('Fila {row}', { row: h.index + 1 })} · ${label(h.column)}`, detail: (h.text.split('\n').find((l) => findInText(req.query, l).length) ?? h.text).slice(0, 80), go: () => { cur = i; show(h); } })),
    clear() {
      cur = -1;
      if (ctl.foundResource) {
        ctl.foundResource = null;
        ctl.touch();
      }
    },
  };

  /** Position of a column in the order of the search. */
  function order(column: string): number {
    return searched(ctl).findIndex((c) => c.id === column);
  }
}
