/** «Position» and «Layout options» for pictures, shapes and graphics. */
import { NodeSelection } from 'prosemirror-state';
import type { CommandDef } from '@suitenova/core-ui';
import type { WriterUI } from './commands';
import { PAGE_POSITIONS, layoutAttrs, layoutOf, positionLayout, type ObjectLayout } from './object-layout';

export const LAYOUT_TYPES = ['image', 'shape', 'shape_group', 'smartart', 'chart'];

export function applyLayout(ui: WriterUI, pos: number, layout: ObjectLayout): void {
  const v = ui.ctl.mainView;
  const node = v?.state.doc.nodeAt(pos);
  if (!v || !node || !LAYOUT_TYPES.includes(node.type.name)) return;
  const tr = v.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...layoutAttrs(node.type.name, layout, node.attrs) });
  v.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)).setMeta('nw-no-track', true));
}

export function objectLayoutCommands(ui: WriterUI): CommandDef[] {
  const c = ui.ctl;
  const picked = () => {
    const s = c.mainState?.selection;
    return s instanceof NodeSelection && LAYOUT_TYPES.includes(s.node.type.name) ? { pos: s.from, node: s.node } : null;
  };
  const enabled = () => !!c.mainView && !c.readOnly && !!picked();
  const set = (next: (l: ObjectLayout) => ObjectLayout) => () => {
    const s = picked();
    if (s) applyLayout(ui, s.pos, next(layoutOf(s.node.attrs)));
  };
  return [
    { id: 'writer.object.layout', label: 'Opciones de diseño…', icon: 'settings', description: 'Posición del objeto, ajuste del texto y distancia al texto.', enabled, run: () => { const s = picked(); if (s) ui.openDialog('objectLayout', { pos: s.pos }); } },
    { id: 'writer.object.position.inline', label: 'En línea con el texto', icon: 'alignLeft', enabled, run: set((l) => ({ ...l, wrap: 'inline' })) },
    ...PAGE_POSITIONS.map((p) => ({ id: `writer.object.position.${p.id}`, label: p.label, icon: 'picture', enabled, run: set((l) => positionLayout(p.h, p.v, l)) })),
  ];
}
