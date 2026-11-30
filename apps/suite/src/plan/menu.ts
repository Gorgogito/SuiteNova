/** The menu of the secondary button on a task: the same commands as the ribbon. */
import { t, type CommandRegistry } from '@suitenova/core-ui';
import { fieldsOf } from '@suitenova/plan-core';
import type { MenuItem } from '../mail/ContextMenu';
import { PERCENTS, type PlanUI } from './commands';
import { columnDef } from './columns';
import type { PlanCtl } from './ctl';

const GROUPS = [
  ['plan.cut', 'plan.copy', 'plan.paste'],
  ['plan.task.insert', 'plan.task.delete', 'plan.clear', 'plan.fillDown'],
  ['plan.task.indent', 'plan.task.outdent', 'plan.task.link', 'plan.task.unlink'],
  ['percent', 'plan.task.manual', 'plan.task.auto', 'plan.task.active'],
  ['plan.task.info', 'plan.format.task', 'plan.timeline.add'],
];

/** The menu of a column heading (`column` null = the heading of the numbers). */
export function headerMenu(ctl: PlanCtl, column: string | null, ui: Pick<PlanUI, 'fitColumn'>, chooseColumns: () => void): MenuItem[] {
  const at = column === null ? 0 : ctl.columns.indexOf(column);
  const free = fieldsOf(ctl.project, 'task')
    .filter((f) => f.id !== 'id' && !ctl.columns.includes(f.id))
    .map((f) => ({ id: f.id, label: t(columnDef(ctl.project, f.id)?.label ?? f.label) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const insert: MenuItem = { label: t('Insertar columna'), disabled: !free.length, sub: free.map((f) => ({ label: f.label, run: () => ctl.insertColumn(f.id, at) })) };
  const rest: MenuItem[] = ['separator', { label: t('Columnas de la tabla…'), run: chooseColumns }];
  if (column === null) return [insert, ...rest];
  return [
    insert,
    { label: t('Ocultar columna'), disabled: ctl.columns.length < 2, run: () => ctl.hideColumn(column) },
    { label: t('Mover a la izquierda'), disabled: at === 0, run: () => ctl.moveColumn(column, at - 1) },
    { label: t('Mover a la derecha'), disabled: at === ctl.columns.length - 1, run: () => ctl.moveColumn(column, at + 2) },
    'separator',
    { label: t('Ajustar el ancho'), run: () => ui.fitColumn(column) },
    { label: t('Ancho predeterminado'), disabled: ctl.widths[column] === undefined, run: () => ctl.setWidth(column, null) },
    ...rest,
  ];
}

export function taskMenu(registry: CommandRegistry): MenuItem[] {
  const item = (id: string): MenuItem => {
    const d = registry.get(id)!;
    return { label: t(d.label), hint: registry.shortcutLabel(id), disabled: !registry.isEnabled(id), run: () => registry.run(id) };
  };
  return GROUPS.flatMap((ids, g): MenuItem[] => [
    ...(g ? ['separator' as const] : []),
    ...ids.map((id): MenuItem => (id === 'percent' ? { label: t('% completado'), disabled: !registry.isEnabled('plan.percent.0'), sub: PERCENTS.map((p) => item(`plan.percent.${p}`)) } : item(id))),
  ]);
}
