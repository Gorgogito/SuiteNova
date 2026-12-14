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
    { id: 'writer.view.newWindow', label: 'Nueva ventana', icon: 'new', description: 'Abre otra ventana que muestra este documento y sigue sus cambios. Es de consulta.', enabled: ready, run: () => ui.mirrorWindow() },
    { id: 'writer.view.sideBySide', label: 'Ver en paralelo…', icon: 'panelLeft', description: 'Muestra otro documento a la derecha, como texto continuo y sin editar, para compararlos a la vista.', enabled: ready, checked: () => !!c.side, run: () => { if (c.side) { c.side = null; c.touch(); } else void ui.sideBySide(); } },
  ];
}
