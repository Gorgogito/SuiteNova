/** The table: its layout in the file, moving tasks, search and replace, and spelling. */
import { compileQuery, DEFAULT_FIND, type FindOptions } from '@suitenova/find-core';
import { newResource, parseProject, serializeProject } from '@suitenova/plan-core';
import nspell from 'nspell';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FindRequest } from '../find';
import { getReviewOptions } from '../spell/options';
import { DocSpellEngine } from '../spell/engine';
import { cellText } from './columns';
import { PlanCtl } from './ctl';
import { fittedWidth } from './fit';
import { planFindHost, searched } from './find-host';
import { headerMenu } from './menu';
import { correct, misspelled } from './spelling';
import './messages';

function sample(): PlanCtl {
  const ctl = new PlanCtl();
  for (const name of ['Planos', 'Permisos', 'Obra', 'Entrega']) ctl.add({ name, duration: 960 });
  return ctl;
}
const names = (ctl: PlanCtl) => ctl.project.tasks.map((t) => t.name);
const request = (text: string, o: Partial<FindOptions> = {}, filters: FindRequest['filters'] = {}): FindRequest => {
  const c = compileQuery(text, { ...DEFAULT_FIND, mode: 'normal', ...o });
  if (!c.ok) throw new Error(c.message);
  return { text, query: c.query, filters };
};

describe('the layout of the table', () => {
  it('changes columns and widths without making an undo step, and saves them with the project', () => {
    const ctl = sample();
    ctl.markSaved('obra.novaplan', null);
    const project = ctl.project;
    ctl.setWidth('name', 300);
    ctl.insertColumn('cost', 1);
    ctl.moveColumn('percent', 0);
    ctl.hideColumn('resources');
    ctl.setSplit(420);
    expect(ctl.columns).toEqual(['percent', 'name', 'cost', 'duration', 'start', 'finish', 'predecessors']);
    expect(ctl.project).toBe(project);
    expect([ctl.dirty, ctl.upToDate]).toEqual([true, false]);
    expect(ctl.columnDefs().find((c) => c.id === 'name')!.width).toBe(300);
    const other = new PlanCtl();
    other.load(parseProject(serializeProject(ctl.saved)), 'obra.novaplan', null);
    expect([other.columns, other.widths, other.split, other.dirty]).toEqual([ctl.columns, { name: 300 }, 420, false]);
    expect(other.project.layout).toBeUndefined();
    other.reset();
    expect([other.columns.length, other.widths, other.split]).toEqual([7, {}, null]);
  });

  it('writes nothing about the layout while it is the standard one', () => {
    const ctl = sample();
    expect(ctl.saved.layout).toBeUndefined();
    ctl.setWidth('name', 10);
    expect(ctl.widths.name).toBe(24);
    ctl.setWidth('name', null);
    expect(ctl.saved.layout).toBeUndefined();
  });

  it('moves columns one place with the heading menu and offers the ones that are not shown', () => {
    const ctl = sample();
    const items = headerMenu(ctl, 'duration', { fitColumn: () => undefined }, () => undefined);
    const run = (label: string) => {
      const it = items.find((x) => x !== 'separator' && x.label === label);
      if (it && it !== 'separator') it.run!();
    };
    run('Mover a la derecha');
    expect(ctl.columns.slice(0, 3)).toEqual(['name', 'start', 'duration']);
    const insert = items[0] as Exclude<(typeof items)[number], 'separator'>;
    expect(insert.sub!.length).toBeGreaterThan(10);
    expect(insert.sub!.some((x) => x !== 'separator' && x.label === 'Duración')).toBe(false);
  });

  it('fits a column to its longest value, with the indent of the names', () => {
    const ctl = sample();
    const measure = (text: string) => text.length * 10;
    const flat = fittedWidth(ctl, 'name', measure, (k) => k);
    ctl.commitCell(1, 'name', 'Un nombre de tarea bastante más largo que el título');
    expect(fittedWidth(ctl, 'name', measure, (k) => k)).toBeGreaterThan(flat);
    ctl.select(1);
    ctl.shift(1);
    const indented = fittedWidth(ctl, 'name', measure, (k) => k);
    expect(indented).toBeGreaterThan(500);
    // a column with short values is as wide as its heading
    expect(fittedWidth(ctl, 'percent', measure, (k) => k)).toBe('% compl.'.length * 10 + 16);
  });
});

describe('moving tasks by dragging', () => {
  it('moves the selected ones in one step and keeps them selected', () => {
    const ctl = sample();
    ctl.selectRow(2);
    ctl.selectRow(3, 'range');
    ctl.moveRows(ctl.selected.map((i) => ctl.project.tasks[i]!.id), 0);
    expect(names(ctl)).toEqual(['Obra', 'Entrega', 'Planos', 'Permisos']);
    expect([ctl.selectedInOrder(), ctl.wholeRows, ctl.active]).toEqual([[0, 1], true, 0]);
    ctl.undo();
    expect(names(ctl)).toEqual(['Planos', 'Permisos', 'Obra', 'Entrega']);
  });

  it('is refused in a grouped table', () => {
    const ctl = sample();
    ctl.commit({ ...ctl.project, view: { filter: null, group: 'g' }, groups: [{ id: 'g', name: 'G', levels: [{ field: 'percent' }] }] });
    ctl.moveRows([ctl.project.tasks[3]!.id], 0);
    expect(names(ctl)[0]).toBe('Planos');
    expect(ctl.message).toMatch(/agrupación/);
  });
});

describe('search and replace', () => {
  it('finds in the columns on show and in the notes, from the cursor on', () => {
    const ctl = sample();
    ctl.patch(0, { notes: 'Pedir permiso' });
    ctl.selectCell(1, 'duration');
    const host = planFindHost(ctl);
    expect(host.find(request('perm'))).toEqual({ count: 2, current: 1 });
    expect([ctl.active, ctl.cursor]).toEqual([1, 'name']);
    host.step(1);
    // the notes have no column: the row is shown and the place is said
    expect([ctl.active, ctl.cursor]).toEqual([0, 'name']);
    expect(ctl.message).toMatch(/Notas.*fila 1/);
    expect(host.list!(request('perm')).map((r) => r.label)).toEqual(['Fila 1 · Notas', 'Fila 2 · Nombre de la tarea']);
    expect(host.find(request('2d')).count).toBe(4);
    expect(host.find(request('2d', {}, { column: 'name' })).count).toBe(0);
    expect(searched(ctl).map((c) => c.id)).toContain('notes');
  });

  it('opens what hides a match', () => {
    const ctl = sample();
    ctl.select(1);
    ctl.shift(1);
    ctl.setAllCollapsed(true);
    expect(ctl.visibleRows()).toEqual([0, 2, 3]);
    planFindHost(ctl).find(request('Permisos'));
    expect([ctl.visibleRows().length, ctl.active]).toEqual([4, 1]);
  });

  it('replaces one match and goes on, leaving dates and durations alone', () => {
    const ctl = sample();
    const host = planFindHost(ctl);
    host.find(request('P'));
    expect(host.replaceCurrent(request('P'), 'X')).toMatchObject({ current: 0 });
    expect(names(ctl).slice(0, 2)).toEqual(['Xlanos', 'Permisos']);
    expect(ctl.active).toBe(1);
    host.find(request('2d'));
    host.replaceCurrent(request('2d'), '9d');
    expect(cellText(ctl.ctx!, 0, 'duration')).toBe('2d');
  });

  it('replaces everything in one step, without matching again what it wrote', () => {
    const ctl = sample();
    ctl.commitCell(0, 'resources', 'Ana');
    ctl.patch(1, { notes: 'a ana' });
    const host = planFindHost(ctl);
    expect(host.replaceAll(request('a'), 'aa')).toBeGreaterThan(3);
    expect(names(ctl)).toEqual(['Plaanos', 'Permisos', 'Obraa', 'Entregaa']);
    expect(ctl.project.tasks[1]!.notes).toBe('aa aanaa');
    // a new name in the resources column assigns a resource of that name
    expect(cellText(ctl.ctx!, 0, 'resources')).toBe('aanaa');
    ctl.undo();
    expect(names(ctl)).toEqual(['Planos', 'Permisos', 'Obra', 'Entrega']);
    expect(host.replaceAll(request('2'), '3')).toBe(0);
  });

  it('works on the resource sheet', () => {
    const ctl = sample();
    ctl.commit({ ...ctl.project, resources: [{ ...newResource('Ana'), group: 'obra' }, newResource('Beto')] });
    ctl.setView('resourceSheet');
    const host = planFindHost(ctl);
    expect(host.find(request('beto')).count).toBe(1);
    expect(ctl.foundResource).toBe(ctl.project.resources[1]!.id);
    expect(host.replaceAll(request('obra'), 'Taller')).toBe(1);
    expect(ctl.project.resources[0]!.group).toBe('Taller');
    host.clear();
    expect(ctl.foundResource).toBeNull();
  });
});

describe('spelling', () => {
  it('finds the misspelled words of names and notes, and corrects them all at once', () => {
    const dir = fileURLToPath(new URL('../../node_modules/dictionary-es/', import.meta.url));
    const es = new DocSpellEngine(nspell(fs.readFileSync(dir + 'index.aff', 'utf8'), fs.readFileSync(dir + 'index.dic', 'utf8')));
    const ctl = sample();
    ctl.patch(0, { name: 'Planoz de la casa', notes: 'Revisar los planoz' });
    ctl.patch(2, { name: 'Obra y planoz' });
    const ctx = { lang: 'es' as const, options: getReviewOptions(), engineFor: () => es, onMissing: () => undefined };
    const found = misspelled(ctl.project, ctx).filter((m) => /planoz/i.test(m.issue.text));
    expect(found.map((m) => [m.row, m.field])).toEqual([[0, 'name'], [0, 'notes'], [2, 'name']]);
    expect(found[1]!.where).toBe('Fila 1 · Notas');
    const fixed = correct(ctl.project, found, 'plano');
    expect(fixed.tasks.map((t) => t.name).slice(0, 3)).toEqual(['plano de la casa', 'Permisos', 'Obra y plano']);
    expect(fixed.tasks[0]!.notes).toBe('Revisar los plano');
  }, 30000);
});
