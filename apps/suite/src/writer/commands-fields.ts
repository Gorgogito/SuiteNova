// Comandos de campos, bloques de creación y secciones repetidas.
import type { CommandDef } from '@suitenova/core-ui';
import type { Command } from 'prosemirror-state';
import type { WriterUI } from './commands';
import { addItem, expandAutoText, fieldAt, removeItem, repeatingAt, wrapRepeating } from './field-actions';
import './messages-fields';

export function fieldCommands(ui: WriterUI): CommandDef[] {
  const c = ui.ctl;
  const defs: CommandDef[] = [];
  const add = (d: CommandDef) => defs.push(d);
  const ready = () => !!c.view;
  const exec = (cmd: Command) => {
    const v = c.view;
    if (!v) return;
    cmd(v.state, v.dispatch, v);
    v.focus();
  };
  const field = () => (c.state ? fieldAt(c.state) : null);
  const repeating = () => (c.state ? repeatingAt(c.state) : null);

  add({ id: 'writer.field.insert', label: 'Insertar campo…', icon: 'hash', description: 'Fecha, propiedades del documento, numeración, condiciones y otros campos de Word.', enabled: ready, run: () => ui.openDialog('field') });
  add({ id: 'writer.field.edit', label: 'Editar campo…', icon: 'hash', enabled: () => ready() && !!field(), run: () => { const f = field(); if (f) ui.openDialog('field', { pos: f.pos }); } });
  add({ id: 'writer.field.codes', label: 'Mostrar códigos de campo', icon: 'code', shortcut: 'Alt+F9', checked: () => c.fieldCodes, run: () => { c.fieldCodes = !c.fieldCodes; c.touch(); } });

  add({ id: 'writer.blocks.save', label: 'Guardar selección como bloque…', icon: 'save', shortcut: 'Alt+F3', description: 'Guarda lo seleccionado como Autotexto o parte rápida para insertarlo otra vez.', enabled: () => ready() && !c.state!.selection.empty, run: () => ui.openDialog('saveBlock') });
  add({ id: 'writer.blocks.manage', label: 'Organizador de bloques de creación…', icon: 'book', run: () => ui.openDialog('blocks') });
  add({ id: 'writer.blocks.expand', label: 'Completar Autotexto', icon: 'spell', shortcut: 'F3', description: 'Cambia el nombre de un Autotexto escrito antes del cursor por su contenido.', enabled: ready, run: () => exec(expandAutoText(c)) });

  add({ id: 'writer.repeat.wrap', label: 'Sección repetida', icon: 'formInput', description: 'Convierte los párrafos, las tablas o las filas de una tabla seleccionados en un bloque que se puede repetir.', enabled: () => ready() && !repeating(), run: () => exec(wrapRepeating) });
  add({ id: 'writer.repeat.add', label: 'Agregar elemento', icon: 'plus', enabled: () => ready() && !!repeating(), run: () => { const r = repeating(); if (r) exec(addItem(r.pos, r.item, r.rows)); } });
  add({ id: 'writer.repeat.remove', label: 'Quitar elemento', icon: 'trash', enabled: () => ready() && !!repeating(), run: () => exec(removeItem) });
  return defs;
}
