/** The misspelled words of a project: the names, notes and text fields of its tasks. */
import { t } from '@suitenova/core-ui';
import { updateTask, type Project, type Task } from '@suitenova/plan-core';
import type { SpellPlace } from '../spell/PlacesSpellDialog';
import { reviewPlainText, applyFixToText } from '../spell/plain';
import type { ReviewCtx } from '../spell/review';

export interface Misspelled extends SpellPlace {
  task: string;
  row: number;
  /** "name", "notes" or "custom:<id>". */
  field: string;
}

function textsOf(p: Project, task: Task): { field: string; label: string; text: string }[] {
  const custom = p.customFields
    // a value chosen from a list is not for the speller to change
    .filter((c) => c.target === 'task' && c.type === 'text' && !c.formula)
    .map((c) => ({ field: `custom:${c.id}`, label: c.name, text: String(task.custom[c.id] ?? '') }));
  return [{ field: 'name', label: t('Nombre'), text: task.name }, { field: 'notes', label: t('Notas'), text: task.notes }, ...custom];
}

export function misspelled(p: Project, ctx: ReviewCtx): Misspelled[] {
  const options = { ...ctx.options, grammar: false };
  return p.tasks.flatMap((task, row) =>
    textsOf(p, task).flatMap(({ field, label, text }) =>
      reviewPlainText(text, { ...ctx, options })
        .filter((issue) => issue.kind === 'spelling')
        .map((issue) => ({ key: `${task.id}:${field}:${issue.from}:${issue.text}`, issue, where: `${t('Fila {row}', { row: row + 1 })} · ${label}`, context: text, changeable: true, task: task.id, row, field })),
    ),
  );
}

/** Write `text` instead of each of these words. */
export function correct(p: Project, places: Misspelled[], text: string): Project {
  let next = p;
  // from the end of each text, so that the places before keep theirs
  for (const m of [...places].sort((a, b) => b.issue.from - a.issue.from)) {
    const task = next.tasks.find((x) => x.id === m.task);
    if (!task) continue;
    const old = m.field === 'name' ? task.name : m.field === 'notes' ? task.notes : String(task.custom[m.field.slice(7)] ?? '');
    if (old.slice(m.issue.from, m.issue.to) !== m.issue.text) continue;
    const fixed = applyFixToText(old, { from: m.issue.from, to: m.issue.to, text });
    next = updateTask(next, task.id, m.field === 'name' ? { name: fixed } : m.field === 'notes' ? { notes: fixed } : { custom: { ...task.custom, [m.field.slice(7)]: fixed } });
  }
  return next;
}
