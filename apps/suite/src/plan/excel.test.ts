/** The project taken to a spreadsheet and brought back. */
import { Workbook } from '@suitenova/calc-engine';
import { getLocale, setLocale, t } from '@suitenova/core-ui';
import { addTask, assignResource, dayOf, formatTime, newProject, newResource, schedule, setPredecessors, timeOf, updateTask, type Project } from '@suitenova/plan-core';
import { readXlsx, writeXlsx } from '@suitenova/xlsx-io';
import { describe, expect, it } from 'vitest';
import { exportProjectXlsx, guessColumns, guessSheet, importSheets, parseCsv, readSource, sameCell, type ImportMode, type ImportPlan, type Source } from './excel';
import './messages';

function sample(): Project {
  let p = newProject('Obra', timeOf(dayOf(2026, 3, 2), 480));
  for (const [name, days] of [['Fase', 1], ['Diseño', 3], ['Obra', 5], ['Entrega', 0], ['Suelta', 2]] as [string, number][]) p = addTask(p, null, { name, duration: days * 480 }).project;
  const id = (name: string) => p.tasks.find((t) => t.name === name)!.id;
  for (const name of ['Diseño', 'Obra', 'Entrega']) p = updateTask(p, id(name), { outline: 2 });
  p = setPredecessors(p, 2, '2').project;
  p = setPredecessors(p, 3, '3FS+1d').project;
  p = { ...p, resources: [{ ...newResource('Ana'), id: 'ana', rate: 20 }, { ...newResource('Cemento'), id: 'cem', type: 'material', rate: 8 }], customFields: [{ id: 'z', name: 'Zona', target: 'task', type: 'text' }] };
  p = assignResource(p, id('Diseño'), 'ana', 0.5);
  p = assignResource(p, id('Obra'), 'cem', 20);
  p = updateTask(p, id('Diseño'), { percent: 50, notes: 'Con "comillas";\ny dos líneas', custom: { z: 'Norte' }, fixedCost: 150, deadline: timeOf(dayOf(2026, 3, 31), 1020) });
  p = updateTask(p, id('Suelta'), { constraint: { type: 'snet', date: timeOf(dayOf(2026, 3, 9), 480) }, priority: 700 });
  return p;
}

const plan = (source: Source, p: Project, mode: ImportMode): ImportPlan => {
  const tasks = guessSheet(source, 'tasks');
  const resources = guessSheet(source, 'resources');
  return {
    mode,
    tasks: tasks < 0 ? null : { sheet: tasks, columns: guessColumns(p, 'tasks', source.sheets[tasks]!.header) },
    resources: resources < 0 ? null : { sheet: resources, columns: guessColumns(p, 'resources', source.sheets[resources]!.header) },
  };
};

/** Change cells of the exported file as someone would in a spreadsheet. */
async function edited(p: Project, change: (wb: Workbook, set: (sheet: number, row: number, header: string, value: string | number) => void) => void): Promise<Source> {
  const { workbook } = await readXlsx(await exportProjectXlsx(p));
  const set = (sheet: number, row: number, header: string, value: string | number) => {
    const id = workbook.sheets[sheet]!.id;
    let col = 0;
    while (workbook.getValue(id, 0, col) !== header) if (++col > 60) throw new Error(`sin columna ${header}`);
    workbook.setValue(id, row, col, value);
  };
  change(workbook, set);
  return readSource(await writeXlsx(workbook), 'obra.xlsx');
}

const view = (p: Project) => {
  const s = schedule(p);
  return p.tasks.map((t, i) => [t.name, t.outline, s.tasks[i]!.duration, formatTime(s.tasks[i]!.start), formatTime(s.tasks[i]!.finish), t.constraint.type, t.links.length, t.assignments.map((a) => a.units).join(), Math.round(s.tasks[i]!.percent), s.tasks[i]!.cost]);
};

describe('the spreadsheet of a project', () => {
  it('has the sheets of tasks, resources and assignments, with real dates', async () => {
    const { workbook } = await readXlsx(await exportProjectXlsx(sample()));
    expect(workbook.sheets.map((s) => s.name)).toEqual(['Tareas', 'Recursos', 'Asignaciones', '_NovaPlan']);
    const source = await readSource(await exportProjectXlsx(sample()), 'obra.xlsx');
    expect(source.sheets.map((s) => s.name)).toEqual(['Tareas', 'Recursos', 'Asignaciones']);
    const tasks = source.sheets[0]!;
    const row = Object.fromEntries(tasks.header.map((h, i) => [h, tasks.rows[1]![i]]));
    expect(row).toMatchObject({ 'Nombre de la tarea': 'Diseño', Duración: '3d', Comienzo: '02/03/2026 08:00', '% completado': '50', 'Nombres de los recursos': 'Ana[50%]', Zona: 'Norte', 'Costo fijo': '150', 'Nivel de esquema': '2' });
    expect(source.sheets[2]!.rows).toHaveLength(2);
  });

  it('changes nothing when it comes back untouched, even if saved again by another program', async () => {
    const p = sample();
    const source = await edited(p, () => undefined);
    const r = importSheets(p, source, plan(source, p, 'update'));
    expect(r.warnings).toEqual([]);
    expect([r.added, r.updated, r.missing, r.resourcesAdded, r.resourcesUpdated]).toEqual([0, 0, 0, 0, 0]);
    expect(r.project).toBe(p);
  });

  it('applies only the cells that were changed, as if typed', async () => {
    const p = sample();
    const source = await edited(p, (_wb, set) => {
      set(0, 2, 'Duración', '6d');
      set(0, 3, 'Nombre de la tarea', 'Obra gruesa');
      set(0, 5, 'Comienzo', 46100); // 19/03/2026
      set(0, 5, 'Prioridad', 900);
      set(1, 1, 'Tasa estándar', 25);
    });
    const r = importSheets(p, source, plan(source, p, 'update'));
    expect(r.warnings).toEqual([]);
    expect([r.added, r.updated, r.resourcesUpdated]).toEqual([0, 3, 1]);
    const t = (name: string) => r.project.tasks.find((x) => x.name === name)!;
    expect(t('Diseño').duration).toBe(6 * 480);
    // the dates that only travelled along left no restriction
    expect([t('Diseño').constraint.type, t('Obra gruesa').constraint.type, t('Entrega').constraint.type]).toEqual(['asap', 'asap', 'asap']);
    expect(t('Suelta')).toMatchObject({ priority: 900, constraint: { type: 'snet' } });
    expect(formatTime(t('Suelta').constraint.date!, false)).toBe('19/03/2026');
    expect(r.project.resources[0]!.rate).toBe(25);
    expect(t('Diseño').id).toBe(p.tasks[1]!.id);
  });

  it('keeps the changes made in the project after the file left, where the file was not touched', async () => {
    const p = sample();
    const source = await edited(p, (_wb, set) => set(0, 5, 'Nombre de la tarea', 'Otra'));
    const later = updateTask(p, p.tasks[1]!.id, { duration: 10 * 480, name: 'Diseño final' });
    const r = importSheets(later, source, plan(source, later, 'update'));
    expect(r.project.tasks[1]).toMatchObject({ duration: 4800, name: 'Diseño final' });
    expect(r.project.tasks[4]!.name).toBe('Otra');
  });

  it('adds the rows written in the file where they stand, and keeps the tasks whose row was deleted', async () => {
    const p = sample();
    const source = await edited(p, (wb) => {
      const s = wb.sheets[0]!;
      const column = (h: string) => {
        let c = 0;
        while (wb.getValue(s.id, 0, c) !== h) c++;
        return c;
      };
      // the last row (Suelta) gives its place to a new task under "Obra"
      for (let c = 0; c <= s.maxCol; c++) wb.setValue(s.id, 5, c, null);
      wb.setValue(s.id, 5, column('Id'), 9);
      wb.setValue(s.id, 5, column('Nombre de la tarea'), 'Pintura');
      wb.setValue(s.id, 5, column('Nivel de esquema'), 2);
      wb.setValue(s.id, 5, column('Duración'), 4);
      wb.setValue(s.id, 5, column('Predecesoras'), '3');
      wb.setValue(s.id, 5, column('Nombres de los recursos'), 'Beto; Ana');
    });
    const r = importSheets(p, source, plan(source, p, 'update'));
    expect(r.warnings).toEqual([]);
    expect([r.added, r.missing]).toEqual([1, 1]);
    expect(r.project.tasks.map((t) => t.name)).toEqual(['Fase', 'Diseño', 'Obra', 'Entrega', 'Pintura', 'Suelta']);
    const added = r.project.tasks[4]!;
    expect(added).toMatchObject({ outline: 2, duration: 4 * 480 });
    expect(added.links[0]!.task).toBe(p.tasks[2]!.id);
    expect(r.project.resources.map((x) => x.name)).toContain('Beto');
    expect(added.assignments).toHaveLength(2);
  });

  it('makes a new project that schedules like the one that left', async () => {
    const p = sample();
    const source = await readSource(await exportProjectXlsx(p), 'obra.xlsx');
    const blank = { ...newProject('vacío'), customFields: p.customFields };
    const r = importSheets(blank, source, { ...plan(source, blank, 'new'), name: 'Copia' });
    expect(r.warnings).toEqual([]);
    expect(r.project.name).toBe('Copia');
    expect(view(r.project)).toEqual(view(p));
    expect(r.project.tasks[1]!.notes).toBe(p.tasks[1]!.notes);
    expect(r.project.tasks[1]!.custom.z).toBe('Norte');
    expect(r.project.resources.map((x) => [x.name, x.type, x.rate])).toEqual([['Ana', 'work', 20], ['Cemento', 'material', 8]]);
  });

  it('finds the tasks by number and name in a file made from another copy of the project', async () => {
    const p = sample();
    const bytes = await exportProjectXlsx(p);
    const source = await readSource(bytes, 'obra.xlsx');
    const copy = importSheets({ ...newProject('x'), customFields: p.customFields }, source, plan(source, p, 'new')).project;
    expect(copy.tasks[1]!.id).not.toBe(p.tasks[1]!.id);
    const same = importSheets(copy, source, plan(source, copy, 'update'));
    expect([same.added, same.updated, same.missing, same.resourcesAdded, same.resourcesUpdated, same.warnings]).toEqual([0, 0, 0, 0, 0, []]);
    const changed = await edited(p, (_wb, set) => set(0, 2, 'Duración', '7d'));
    const r = importSheets(copy, changed, plan(changed, copy, 'update'));
    expect([r.added, r.updated, r.project.tasks[1]!.duration]).toEqual([0, 1, 7 * 480]);
  });

  it('does not count as changed what is written another way', async () => {
    const p = sample();
    const source = await edited(p, (_wb, set) => {
      set(0, 2, 'Duración', '3 días');
      set(0, 2, 'Programada manualmente', 'no');
      set(1, 1, 'Tipo', 'work');
    });
    const r = importSheets(p, source, plan(source, p, 'update'));
    expect([r.updated, r.resourcesUpdated, r.warnings]).toEqual([0, 0, []]);
    expect(r.project).toBe(p);
  });

  it('adds the tasks of a file at the end of a project', async () => {
    const p = sample();
    const source = await readSource(await exportProjectXlsx(p), 'obra.xlsx');
    const r = importSheets(p, source, plan(source, p, 'append'));
    expect(r.added).toBe(5);
    expect(r.project.tasks).toHaveLength(10);
    expect(r.project.resources).toHaveLength(2);
    // the links of the new tasks point at the new tasks
    expect(r.project.tasks[7]!.links[0]!.task).toBe(r.project.tasks[6]!.id);
  });

  it('comes back unchanged from a program running in English', async () => {
    const p = sample();
    const was = getLocale();
    setLocale('en');
    try {
      const source = await readSource(await exportProjectXlsx(p, t), 'plan.xlsx');
      expect(source.sheets[0]!.header).toContain('Task name');
      const update = importSheets(p, source, plan(source, p, 'update'), t);
      expect([update.warnings, update.updated, update.added, update.resourcesUpdated]).toEqual([[], 0, 0, 0]);
      const fresh = importSheets({ ...newProject('x'), customFields: p.customFields }, source, plan(source, p, 'new'), t);
      expect(fresh.warnings).toEqual([]);
      expect(view(fresh.project)).toEqual(view(p));
    } finally {
      setLocale(was);
    }
  });

  it('is understood with the headers in English', async () => {
    const p = sample();
    const en: Record<string, string> = { Tareas: 'Tasks', Recursos: 'Resources', 'Nombre de la tarea': 'Task name', Duración: 'Duration', Sí: 'Yes' };
    const source = await readSource(await exportProjectXlsx(p, (s) => en[s] ?? s), 'plan.xlsx');
    expect(source.sheets[0]!.header).toContain('Task name');
    const r = importSheets(p, source, plan(source, p, 'update'), (s) => en[s] ?? s);
    expect([r.warnings, r.updated, r.added]).toEqual([[], 0, 0]);
  });
});

describe('other files', () => {
  it('reads CSV with semicolons, commas or tabs and quoted cells', () => {
    expect(parseCsv('a;b\r\n"x;1";"di ""sí"""\r\n')).toEqual([['a', 'b'], ['x;1', 'di "sí"']]);
    expect(parseCsv('a,b\n1,"2\n3"')).toEqual([['a', 'b'], ['1', '2\n3']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('makes a project from a plain list of activities', async () => {
    const text = 'Plan de la semana\nActividad;Días;Inicio;Responsable;Avance;Presupuesto\nComprar;2;02/03/2026;Ana;100;1.200,50\nArmar;3;04/03/2026;Beto, Ana;0;\nProbar;1;12/03/2026;;;\n';
    const source = await readSource(new TextEncoder().encode(text), 'semana.csv');
    const sheet = source.sheets[0]!;
    expect(sheet.header).toEqual(['Actividad', 'Días', 'Inicio', 'Responsable', 'Avance', 'Presupuesto']);
    const columns = guessColumns(newProject(), 'tasks', sheet.header);
    expect(columns).toEqual(['name', 'duration', 'start', 'resources', 'percent', null]);
    columns[5] = 'fixedCost';
    const r = importSheets(newProject(), source, { mode: 'new', tasks: { sheet: 0, columns }, resources: null, name: 'semana' });
    expect(r.warnings).toEqual([]);
    const s = schedule(r.project);
    expect(r.project.tasks.map((t, i) => [t.name, s.tasks[i]!.duration / 480, formatTime(s.tasks[i]!.start, false)])).toEqual([['Comprar', 2, '02/03/2026'], ['Armar', 3, '04/03/2026'], ['Probar', 1, '12/03/2026']]);
    expect(r.project.tasks.map((t) => t.constraint.type)).toEqual(['asap', 'snet', 'snet']);
    expect(r.project.tasks[0]).toMatchObject({ percent: 100, fixedCost: 1200.5 });
    expect(r.project.resources.map((x) => x.name)).toEqual(['Ana', 'Beto']);
  });

  it('takes the length from the two dates when the file gives no duration', async () => {
    const source = await readSource(new TextEncoder().encode('Tarea,Inicio,Fin\nPintar,02/03/2026,05/03/2026\n'), 'x.csv');
    const r = importSheets(newProject(), source, { mode: 'new', tasks: { sheet: 0, columns: ['name', 'start', 'finish'] }, resources: null });
    expect(r.project.tasks[0]!.duration).toBe(4 * 480);
  });

  it('says which row and column could not be understood, and goes on', async () => {
    const source = await readSource(new TextEncoder().encode('Tarea;Duración;Predecesoras\nUna;mucho;\nDos;2;9\n'), 'x.csv');
    const r = importSheets(newProject(), source, { mode: 'new', tasks: { sheet: 0, columns: ['name', 'duration', 'predecessors'] }, resources: null });
    expect(r.added).toBe(2);
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings[0]).toContain('Fila 2, Duración');
    expect(r.warnings[1]).toContain('La predecesora 9');
  });

  it('compares cells by what they say', () => {
    const p = newProject();
    expect(sameCell(p, 'start', '02/03/2026 08:00', '02/03/2026')).toBe(true);
    expect(sameCell(p, 'start', '02/03/2026 08:00', '02/03/2026 09:00')).toBe(false);
    expect(sameCell(p, 'duration', '5', '5d')).toBe(true);
    expect(sameCell(p, 'predecessors', '2, 1FS', '1FS;2')).toBe(true);
    expect(sameCell(p, 'name', '12', '13')).toBe(false);
    expect(sameCell(p, 'fixedCost', '1500', '1500,00')).toBe(true);
  });
});
