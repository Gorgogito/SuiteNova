// Comandos de la pestaña Vista: lectura, páginas, división y ventanas.
import type { CommandDef } from '@suitenova/core-ui';
import type { WriterUI } from './commands';
import './messages-views';

export function viewCommands(ui: WriterUI): CommandDef[] {
  const c = ui.ctl;
  const ready = () => !!c.mainView;
  const paged = () => ready() && c.viewMode === 'print';
  const show = (overlay: typeof c.overlay) => () => {
    c.overlay = overlay;
    c.touch();
  };
  return [
    { id: 'writer.view.read', label: 'Modo de lectura', icon: 'book', description: 'Lee el documento a pantalla completa, por pantallas, sin las herramientas de edición.', enabled: ready, run: show('read') },
    { id: 'writer.view.pages', label: 'Varias páginas', icon: 'copy', description: 'Muestra las páginas una al lado de otra; se pulsa una para ir a ella.', enabled: paged, run: show({ columns: 3 }) },
    { id: 'writer.view.onePage', label: 'Una página', icon: 'file', description: 'Muestra una página entera en la ventana.', enabled: paged, run: show({ columns: 1 }) },
    { id: 'writer.view.split', label: 'Dividir', icon: 'panelBottom', description: 'Abre un segundo panel del mismo documento, con su propio desplazamiento, para ver y editar dos partes a la vez.', enabled: ready, checked: () => c.split, run: () => { c.split = !c.split; c.touch(); } },
    { id: 'writer.view.newWindow', label: 'Nueva ventana', icon: 'new', description: 'Abre otra ventana sobre este mismo documento: lo que se escribe en una aparece en la otra.', enabled: ready, run: () => ui.mirrorWindow() },
    { id: 'writer.view.sideBySide', label: 'Ver en paralelo…', icon: 'panelLeft', description: 'Abre otro documento en su ventana y coloca las dos una junto a otra, para compararlos.', enabled: ready, checked: () => !!c.side, run: () => { if (c.side) { c.side.close(); c.side = null; c.touch(); } else void ui.sideBySide(); } },
    { id: 'writer.view.syncScroll', label: 'Desplazamiento sincrónico', icon: 'arrowDown', description: 'En «Ver en paralelo», las dos ventanas se desplazan a la vez.', enabled: () => !!c.side, checked: () => !!c.side?.sync, run: () => c.side?.setSync(!c.side.sync) },
  ];
}
