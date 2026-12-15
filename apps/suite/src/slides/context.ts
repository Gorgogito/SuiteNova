import { t, type CommandRegistry } from '@suitenova/core-ui';
import { moveSection, removeSection } from '@suitenova/slides-core';
import type { MenuAt, MenuItem } from '../mail/ContextMenu';
import type { SlidesUI } from './commands';

/* The menus of the secondary button: on an object, on the empty slide, on a thumbnail and on a section. */

/** A menu entry for a command: its name, state and shortcut come from the command itself. */
function cmd(r: CommandRegistry, id: string, label?: string): MenuItem {
  const c = r.get(id);
  if (!c) return 'separator';
  const shortcut = Array.isArray(c.shortcut) ? c.shortcut[0] : c.shortcut;
  return { label: label ?? t(c.label), hint: shortcut, disabled: !r.isEnabled(id), checked: c.checked ? c.checked() : undefined, run: () => void r.run(id) };
}

/** No separator at the ends or twice in a row. */
export function tidy(items: MenuItem[]): MenuItem[] {
  return items.filter((it, i) => it !== 'separator' || (i > 0 && items[i - 1] !== 'separator' && items.slice(i + 1).some((x) => x !== 'separator')));
}

function layouts(ui: SlidesUI): MenuItem {
  const c = ui.ctl;
  const current = c.slide.layoutId;
  return { label: t('Diseño'), disabled: c.inMaster, sub: c.deck.layouts.map((l) => ({ label: l.name, checked: l.id === current, run: () => c.setLayoutOf(l.id) })) };
}

export function objectMenu(ui: SlidesUI, r: CommandRegistry): MenuItem[] {
  const c = ui.ctl;
  const sel = c.selected;
  const one = sel.length === 1 ? sel[0]! : null;
  const clip: MenuItem[] = [cmd(r, 'slides.cut'), cmd(r, 'slides.copy'), cmd(r, 'slides.paste')];
  const kind: MenuItem[] = [];
  if (one?.kind === 'shape') kind.push({ label: t('Modificar texto'), run: () => c.beginEdit(one.id) }, cmd(r, 'slides.editPoints'));
  if (one?.kind === 'pic') kind.push(cmd(r, 'slides.pic.change'), cmd(r, 'slides.pic.reset'));
  if (one?.kind === 'chart') kind.push(cmd(r, 'slides.chart.edit'));
  if (one?.kind === 'table') kind.push(cmd(r, 'slides.table.rowAbove'), cmd(r, 'slides.table.rowBelow'), cmd(r, 'slides.table.colLeft'), cmd(r, 'slides.table.colRight'), cmd(r, 'slides.table.deleteRows'), cmd(r, 'slides.table.deleteCols'), cmd(r, 'slides.table.merge'), cmd(r, 'slides.table.split'));
  if (one?.kind === 'ole') kind.push(cmd(r, 'slides.object.save'));
  if (sel.some((e) => e.kind === 'ink')) kind.push(cmd(r, 'slides.ink.toShape'));
  return tidy([
    ...clip,
    cmd(r, 'slides.duplicate'),
    cmd(r, 'slides.delete'),
    'separator',
    ...kind,
    'separator',
    { label: t('Agrupar'), disabled: !r.isEnabled('slides.group') && !r.isEnabled('slides.ungroup'), sub: [cmd(r, 'slides.group'), cmd(r, 'slides.ungroup')] },
    { label: t('Traer al frente'), sub: [cmd(r, 'slides.front'), cmd(r, 'slides.forward')] },
    { label: t('Enviar al fondo'), sub: [cmd(r, 'slides.back'), cmd(r, 'slides.backward')] },
    'separator',
    cmd(r, 'slides.insert.hyperlink'),
    cmd(r, 'slides.altText'),
    cmd(r, 'slides.position'),
    cmd(r, 'slides.formatPane'),
    'separator',
    cmd(r, 'slides.insert.comment'),
  ]);
}

export function slideMenu(ui: SlidesUI, r: CommandRegistry): MenuItem[] {
  return tidy([
    cmd(r, 'slides.paste'),
    cmd(r, 'slides.selectAll'),
    'separator',
    cmd(r, 'slides.slide.new'),
    layouts(ui),
    cmd(r, 'slides.design.background'),
    'separator',
    cmd(r, 'slides.view.ruler'),
    cmd(r, 'slides.view.grid'),
    cmd(r, 'slides.view.guides'),
    'separator',
    cmd(r, 'slides.insert.comment'),
  ]);
}

export function thumbMenu(ui: SlidesUI, r: CommandRegistry): MenuItem[] {
  return tidy([
    cmd(r, 'slides.cut'),
    cmd(r, 'slides.copy'),
    cmd(r, 'slides.paste'),
    'separator',
    cmd(r, 'slides.slide.new'),
    cmd(r, 'slides.slide.duplicate'),
    cmd(r, 'slides.slide.delete'),
    'separator',
    cmd(r, 'slides.slide.up'),
    cmd(r, 'slides.slide.down'),
    cmd(r, 'slides.section.add'),
    'separator',
    layouts(ui),
    cmd(r, 'slides.design.background'),
    cmd(r, 'slides.slide.hide'),
    'separator',
    cmd(r, 'slides.insert.comment'),
  ]);
}

export function sectionMenu(ui: SlidesUI, r: CommandRegistry, id: string): MenuItem[] {
  const c = ui.ctl;
  const sections = c.deck.sections;
  const i = sections.findIndex((s) => s.id === id);
  return [
    cmd(r, 'slides.section.manage'),
    { label: t('Mover sección arriba'), disabled: i <= 0, run: () => c.apply('Mover sección', (d) => moveSection(d, id, -1)) },
    { label: t('Mover sección abajo'), disabled: i < 0 || i >= sections.length - 1, run: () => c.apply('Mover sección', (d) => moveSection(d, id, 1)) },
    'separator',
    { label: t('Quitar sección'), run: () => c.apply('Quitar sección', (d) => removeSection(d, id, false)) },
    { label: t('Quitar sección y sus diapositivas'), disabled: sections.length < 2, run: () => c.apply('Quitar sección y diapositivas', (d) => removeSection(d, id, true)) },
    { label: t('Quitar todas las secciones'), run: () => c.apply('Quitar todas las secciones', (d) => ({ ...d, sections: [] })) },
  ];
}

export function contextFor(ui: SlidesUI, r: CommandRegistry, at: { x: number; y: number }, where: 'stage' | 'thumbs', id: string | null): MenuAt {
  if (id?.startsWith('section:')) return { ...at, label: t('Sección'), items: sectionMenu(ui, r, id.slice(8)) };
  if (where === 'thumbs') return { ...at, label: t('Diapositiva'), items: thumbMenu(ui, r) };
  return id ? { ...at, label: t('Objeto'), items: objectMenu(ui, r) } : { ...at, label: t('Diapositiva'), items: slideMenu(ui, r) };
}
