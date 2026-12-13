/** Bullet, numbering and multilevel list galleries, and the numbering of the list at the cursor. */
import type { CommandDef } from '@suitenova/core-ui';
import { isList, newListId, type ListDef, type ListLevel } from '@suitenova/writer-core';
import type { Transaction } from 'prosemirror-state';
import type { WriterUI } from './commands';
import { applyListDef, continueNumbering, listAt, numberHeadings, restartNumbering } from './list-ops';
import { BULLET_CHOICES, MULTILEVEL, NUMBER_CHOICES, withLevel } from './list-presets';

/** The definition and level of the list at the cursor. */
export function currentList(ui: WriterUI): { def: ListDef | null; depth: number; bullet: boolean } {
  const state = ui.ctl.mainState;
  const inner = state && listAt(state);
  if (!state || !inner) return { def: null, depth: 0, bullet: false };
  let def: ListDef | null = null;
  let depth = -1;
  for (let d = 1; d <= inner.depth; d++) {
    const n = state.selection.$from.node(d);
    if (!isList(n)) continue;
    depth++;
    def = (n.attrs.def as ListDef | null) ?? def;
  }
  return { def, depth: Math.min((inner.node.attrs.level as number | null) ?? depth, 8), bullet: inner.node.type.name === 'bullet_list' };
}

export function runList(ui: WriterUI, make: () => Transaction | null): void {
  const view = ui.ctl.mainView;
  const tr = view && make();
  if (view && tr) view.dispatch(tr.scrollIntoView());
  ui.ctl.focus();
}

/** Applies levels as a list: to the headings when they are linked to heading styles, else where the cursor is. */
export function applyLevels(ui: WriterUI, levels: ListLevel[], styleLink?: string): void {
  const def: ListDef = { id: newListId(), levels, ...(styleLink ? { styleLink } : {}) };
  const state = () => ui.ctl.mainState!;
  runList(ui, () => (levels.some((l) => l.style) && numberHeadings(state(), def)) || applyListDef(state(), def));
}

export function listCommands(ui: WriterUI): CommandDef[] {
  const c = ui.ctl;
  const ready = () => !!c.mainView && !c.readOnly;
  const inList = () => ready() && !!c.mainState && !!listAt(c.mainState);
  const one = (bullet: boolean, level: (depth: number) => Partial<ListLevel>) => () => {
    const cur = currentList(ui);
    const def = withLevel(cur.def, cur.def ? cur.bullet : bullet, cur.depth, level(cur.depth));
    runList(ui, () => applyListDef(c.mainState!, def));
  };
  return [
    ...BULLET_CHOICES.map((b) => ({ id: `writer.bullets.${b.id}`, label: b.label, icon: 'list', enabled: ready, run: one(true, () => ({ fmt: 'bullet', text: b.char })) })),
    { id: 'writer.bullets.define', label: 'Definir nueva viñeta…', icon: 'settings', enabled: ready, run: () => ui.openDialog('list', { mode: 'bullet' }) },
    ...NUMBER_CHOICES.map((n) => ({ id: `writer.numbering.${n.id}`, label: n.label, icon: 'listOrdered', enabled: ready, run: one(false, (depth) => ({ fmt: n.fmt, text: n.text.replace('%1', `%${depth + 1}`) })) })),
    { id: 'writer.numbering.define', label: 'Definir nuevo formato de número…', icon: 'settings', enabled: ready, run: () => ui.openDialog('list', { mode: 'number' }) },
    { id: 'writer.list.restart', label: 'Reiniciar en 1', icon: 'listOrdered', enabled: inList, run: () => runList(ui, () => restartNumbering(c.mainState!, 1)) },
    { id: 'writer.list.continue', label: 'Continuar numeración', icon: 'listOrdered', enabled: inList, run: () => runList(ui, () => continueNumbering(c.mainState!)) },
    { id: 'writer.list.value', label: 'Establecer valor de numeración…', icon: 'listOrdered', enabled: inList, run: () => ui.openDialog('list', { mode: 'value' }) },
    ...MULTILEVEL.map((m) => ({ id: `writer.multilevel.${m.id}`, label: m.label, icon: 'listOrdered', enabled: ready, run: () => applyLevels(ui, m.make()) })),
    { id: 'writer.multilevel.define', label: 'Definir nueva lista multinivel…', icon: 'settings', description: 'Formato, texto, sangrías y estilo de cada nivel; se puede guardar como estilo de lista.', enabled: ready, run: () => ui.openDialog('list', { mode: 'multi' }) },
  ];
}
