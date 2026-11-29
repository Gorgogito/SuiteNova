/** Writing data as in Project: the blank row, whole tasks and cells, the clipboard and filling down. */
import { dayOf, newResource, timeOf } from '@suitenova/plan-core';
import { describe, expect, it } from 'vitest';
import { cellText } from './columns';
import { PlanCtl } from './ctl';
import { writeRows } from './paste';
import { describeChange } from './recorder';
import './messages';

const T = (d: number, minute = 480) => timeOf(dayOf(2025, 3, d), minute);

/** A project starting on Monday 2025-03-03 with three tasks in a row. */
function sample(): PlanCtl {
  const ctl = new PlanCtl();
  ctl.project = { ...ctl.project, start: T(3) };
  for (const name of ['A', 'B', 'C']) ctl.add({ name, duration: 960 });
  return ctl;
}
const names = (ctl: PlanCtl) => ctl.project.tasks.map((t) => t.name);
const cell = (ctl: PlanCtl, i: number, col: string) => cellText(ctl.ctx!, i, col);
const column = (ctl: PlanCtl, col: string) => ctl.project.tasks.map((_, i) => cell(ctl, i, col));

describe('the blank row', () => {
  it('starts a task with what is written in it, a guess of one day', () => {
    const ctl = new PlanCtl();
    expect(ctl.cursorRow).toBe(0);
    expect(ctl.commitCell(0, 'name', 'Primera')).toBeNull();
    expect(names(ctl)).toEqual(['Primera']);
    expect(cell(ctl, 0, 'duration')).toBe('1d?');
    ctl.goEntry('duration');
    expect(ctl.cursorRow).toBe(1);
    expect(ctl.commitCell(1, 'duration', '3d')).toBeNull();
    expect(names(ctl)).toEqual(['Primera', '']);
    expect(cell(ctl, 1, 'duration')).toBe('3d');
    expect([ctl.onEntry, ctl.active]).toEqual([false, 1]);
    ctl.undo();
    expect(names(ctl)).toEqual(['Primera']);
  });

  it('adds nothing for an empty or refused value, and leaves the cursor where the user took it', () => {
    const ctl = sample();
    ctl.goEntry('duration');
    expect(ctl.commitCell(3, 'duration', '  ')).toBeNull();
    expect(ctl.commitCell(3, 'duration', 'mucho')).toMatch(/duración/);
    expect(names(ctl)).toHaveLength(3);
    ctl.selectCell(0, 'name');
    // the editor of the blank row closes after the click on another cell
    expect(ctl.commitCell(3, 'name', 'D')).toBeNull();
    expect([ctl.active, names(ctl).length]).toEqual([0, 4]);
  });

  it('is the last stop of the arrows and of Tab', () => {
    const ctl = sample();
    ctl.selectCell(2, 'name');
    ctl.moveSelection(1);
    expect([ctl.onEntry, ctl.cursorRow, ctl.selected]).toEqual([true, 3, []]);
    ctl.moveSelection(1);
    expect(ctl.cursorRow).toBe(3);
    ctl.moveSelection(-1);
    expect(ctl.active).toBe(2);
    ctl.selectCell(2, ctl.columns.at(-1)!);
    expect(ctl.moveCell(1)).toBe(true);
    expect([ctl.cursorRow, ctl.cursor]).toEqual([3, 'name']);
    ctl.selectCell(0, 'name');
    expect(ctl.moveCell(-1)).toBe(false);
    ctl.goEntry(ctl.columns.at(-1)!);
    expect(ctl.moveCell(1)).toBe(false);
  });
});

describe('rows and cells', () => {
  it('extends a selection of rows with Shift more than one step, and of columns', () => {
    const ctl = sample();
    ctl.selectCell(0, 'name');
    ctl.moveSelection(1, true);
    ctl.moveSelection(1, true);
    expect(ctl.selectedInOrder()).toEqual([0, 1, 2]);
    ctl.moveSelection(-1, true);
    expect(ctl.selectedInOrder()).toEqual([0, 1]);
    ctl.setCursor('duration', true);
    expect(ctl.selectedColumns).toEqual(['name', 'duration']);
    ctl.setCursor('name');
    expect(ctl.selectedColumns).toEqual(['name']);
  });

  it('inserts an empty task above each selected one', () => {
    const ctl = sample();
    ctl.selectCell(1, 'duration');
    ctl.insert();
    expect(names(ctl)).toEqual(['A', '', 'B', 'C']);
    expect([ctl.active, ctl.cursor]).toEqual([1, 'name']);
    ctl.undo();
    ctl.selectRow(1);
    ctl.selectRow(2, 'range');
    ctl.insert();
    expect(names(ctl)).toEqual(['A', '', '', 'B', 'C']);
    ctl.goEntry();
    ctl.insert();
    expect(names(ctl)).toHaveLength(6);
  });

  it('empties cells with Delete, and removes whole tasks', () => {
    const ctl = sample();
    ctl.commitCell(1, 'predecessors', '1');
    ctl.commitCell(2, 'resources', 'Ana');
    ctl.commitCell(2, 'start', '20/03/2025');
    ctl.selectCell(1, 'predecessors');
    ctl.clearSelection();
    expect(ctl.project.tasks[1]!.links).toEqual([]);
    ctl.selectCell(2, 'duration');
    ctl.setCursor('resources', true);
    ctl.clearSelection();
    expect([cell(ctl, 2, 'duration'), cell(ctl, 2, 'resources'), ctl.project.tasks[2]!.constraint.type]).toEqual(['1d?', '', 'asap']);
    expect(ctl.project.resources).toHaveLength(1);
    ctl.undo();
    expect(cell(ctl, 2, 'resources')).toBe('Ana');
    ctl.selectRow(1);
    ctl.clearSelection();
    expect(names(ctl)).toEqual(['A', 'C']);
  });

  it('fills down from the first selected row, or from the one above', () => {
    const ctl = sample();
    ctl.commitCell(0, 'duration', '5?');
    ctl.selectCell(0, 'duration');
    ctl.moveSelection(1, true);
    ctl.moveSelection(1, true);
    ctl.fillDown();
    expect(column(ctl, 'duration')).toEqual(['5d?', '5d?', '5d?']);
    ctl.commitCell(1, 'name', 'Repetida');
    ctl.selectCell(2, 'name');
    ctl.fillDown();
    expect(names(ctl)).toEqual(['A', 'Repetida', 'Repetida']);
    ctl.selectCell(0, 'name');
    expect(ctl.canFillDown).toBe(false);
  });
});

describe('the clipboard', () => {
  it('copies cells as text with tabs and pastes them elsewhere, past the end too', () => {
    const ctl = sample();
    ctl.selectCell(0, 'name');
    ctl.moveSelection(1, true);
    ctl.setCursor('duration', true);
    expect(ctl.copy()).toEqual({ text: 'A\t2d\r\nB\t2d', payload: null });
    ctl.selectCell(2, 'name');
    expect(ctl.paste()).toBe(true);
    expect(names(ctl)).toEqual(['A', 'B', 'A', 'B']);
    expect(ctl.selectedInOrder()).toEqual([2, 3]);
    expect(ctl.selectedColumns).toEqual(['name', 'duration']);
    ctl.undo();
    expect(names(ctl)).toEqual(['A', 'B', 'C']);
  });

  it('takes a block from a spreadsheet: new tasks, resources, links and dates, in one step', () => {
    const ctl = sample();
    ctl.goEntry('name');
    ctl.paste({ text: 'D\t3\t\t\t\t5\tEva\r\nE\t1s\t10/03/2025\t21/03/2025\t\t\r\n', payload: null });
    expect(names(ctl)).toEqual(['A', 'B', 'C', 'D', 'E']);
    // the link of D points at the row pasted below it
    expect(cell(ctl, 3, 'predecessors')).toBe('5');
    expect(cell(ctl, 3, 'resources')).toBe('Eva');
    expect(cell(ctl, 4, 'duration')).toBe('5d');
    expect(cell(ctl, 4, 'start')).toBe('10/03/2025 08:00');
    ctl.undo();
    expect([names(ctl).length, ctl.project.resources.length]).toEqual([3, 0]);
  });

  it('reads a start and a finish pasted together as a start and a length', () => {
    const ctl = sample();
    const w = writeRows(ctl.project, [{ index: 0, values: [['start', '10/03/2025'], ['finish', '14/03/2025']] }]);
    expect(w.errors).toEqual([]);
    expect(w.project.tasks[0]).toMatchObject({ duration: 5 * 480, constraint: { type: 'snet', date: T(10) } });
    const bad = writeRows(ctl.project, [{ index: 0, values: [['start', '10/03/2025'], ['finish', '03/03/2025']] }]);
    expect(bad.errors.map((e) => e.column)).toEqual(['finish']);
  });

  it('keeps what it can and says what it could not read', () => {
    const ctl = sample();
    ctl.selectCell(0, 'name');
    ctl.paste({ text: 'Uno\tmucho\r\nDos\t4\r\nTres\tpoco', payload: null });
    expect(names(ctl)).toEqual(['Uno', 'Dos', 'Tres']);
    expect(column(ctl, 'duration')).toEqual(['2d', '4d', '2d']);
    expect(ctl.message).toMatch(/2 celdas.*fila 1 \(Duración\)/);
  });

  it('puts one value in every selected cell', () => {
    const ctl = sample();
    ctl.selectCell(0, 'duration');
    ctl.moveSelection(1, true);
    ctl.moveSelection(1, true);
    ctl.paste({ text: '7\r\n', payload: null });
    expect(column(ctl, 'duration')).toEqual(['7d', '7d', '7d']);
  });

  it('leaves summaries as they are calculated', () => {
    const ctl = sample();
    ctl.select(1);
    ctl.shift(1);
    ctl.selectCell(0, 'name');
    ctl.paste({ text: 'Resumen\t9\r\nHija\t4', payload: null });
    expect(ctl.message).toBe('');
    expect(column(ctl, 'duration').slice(0, 2)).toEqual(['4d', '4d']);
    expect(names(ctl)[0]).toBe('Resumen');
  });

  it('copies and moves whole tasks, also when only their text comes back', () => {
    const ctl = sample();
    ctl.commitCell(1, 'predecessors', '1');
    ctl.commitCell(2, 'predecessors', '2');
    ctl.selectRow(1);
    const data = ctl.copy()!;
    expect(data.payload).toBeTruthy();
    expect(data.text.split('\t')[0]).toBe('B');
    ctl.goEntry();
    // the button reads only text from the system: the tasks copied here come with it
    ctl.paste({ text: `${data.text}\r\n`, payload: null });
    expect(names(ctl)).toEqual(['A', 'B', 'C', 'B']);
    expect([ctl.wholeRows, ctl.active]).toEqual([true, 3]);
    ctl.undo();
    ctl.selectRow(1);
    ctl.cut();
    expect(names(ctl)).toEqual(['A', 'C']);
    ctl.selectRow(1);
    ctl.paste(ctl.clip!);
    expect(names(ctl)).toEqual(['A', 'B', 'C']);
    expect(column(ctl, 'predecessors')).toEqual(['', '1', '2']);
  });

  it('pastes tasks from another window with their resources', () => {
    const a = sample();
    a.commit({ ...a.project, resources: [{ ...newResource('Ana'), rate: 12 }] });
    a.commitCell(0, 'resources', 'Ana');
    a.selectRow(0);
    const data = a.copy()!;
    const b = new PlanCtl();
    expect(b.paste(data)).toBe(true);
    expect(b.project.tasks.map((t) => t.name)).toEqual(['A']);
    expect(b.project.resources.map((r) => [r.name, r.rate])).toEqual([['Ana', 12]]);
    expect(new PlanCtl().paste()).toBe(false);
  });
});

describe('recording what is written', () => {
  const replay = (act: (c: PlanCtl) => void, setup?: PlanCtl) => {
    const a = setup ?? sample();
    const b = new PlanCtl();
    b.commit(a.project);
    a.startRecording('M', '');
    act(a);
    a.stopRecording();
    b.macros = a.macros;
    b.contentEnabled = true;
    const r = b.macroRt.run('M');
    return { a, b, r, code: a.macros[0]!.code };
  };
  const shape = (c: PlanCtl) => c.project.tasks.map((t, i) => [t.name, cell(c, i, 'duration'), cell(c, i, 'predecessors'), cell(c, i, 'resources')]);

  it('replays pasted rows with links to rows below and resources created on the way', () => {
    const { a, b, r } = replay((c) => {
      c.goEntry('name');
      c.paste({ text: 'D\t3?\t\t\t\t5\tEva\r\nE\t4\t\t\t\t\t', payload: null });
      c.selectCell(0, 'duration');
      c.clearSelection();
    });
    expect(r.ok).toBe(true);
    expect(shape(b)).toEqual(shape(a));
    expect(b.project.resources.map((x) => x.name)).toEqual(['Eva']);
  });

  it('replays a task inserted above another and an edit of the same step', () => {
    const { a, b, r } = replay((c) => {
      c.select(1);
      c.insert();
      c.commitCell(1, 'name', 'Metida');
      c.commitCell(1, 'duration', '6?');
    });
    expect(r.ok).toBe(true);
    expect(shape(b)).toEqual(shape(a));
  });

  it('says a guess again after writing the duration', () => {
    const c = sample();
    const d = describeChange(c.project, { ...c.project, tasks: c.project.tasks.map((t, i) => (i === 0 ? { ...t, duration: 2400, estimated: true } : t)) });
    expect(d.lines).toEqual(['ActiveProject.Tasks(1).Duration = 2400', 'ActiveProject.Tasks(1).Estimated = True']);
  });
});
