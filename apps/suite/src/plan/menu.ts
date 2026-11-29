/** The menu of the secondary button on a task: the same commands as the ribbon. */
import { t, type CommandRegistry } from '@suitenova/core-ui';
import type { MenuItem } from '../mail/ContextMenu';
import { PERCENTS } from './commands';

const GROUPS = [
  ['plan.cut', 'plan.copy', 'plan.paste'],
  ['plan.task.insert', 'plan.task.delete', 'plan.clear', 'plan.fillDown'],
  ['plan.task.indent', 'plan.task.outdent', 'plan.task.link', 'plan.task.unlink'],
  ['percent', 'plan.task.manual', 'plan.task.auto'],
  ['plan.task.info'],
];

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
