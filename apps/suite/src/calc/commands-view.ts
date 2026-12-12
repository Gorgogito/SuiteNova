import type { CommandDef } from '@suitenova/core-ui';
import type { CalcUI } from './commands';
import { zoomToSelection } from './dlg-view';
import { buildLayout, colX, rowY } from './render';
import './messages-view';

/** View tab and sheet commands of the third round: views, zoom, headings, formula bar, hidden sheets, move/copy. */
export function viewCommands(ui: CalcUI): CommandDef[] {
  const d = ui.doc;
  const cmds: CommandDef[] = [];
  const add = (c: CommandDef) => cmds.push(c);
  add({ id: 'calc.view.normal', label: 'Normal', icon: 'gridlines', checked: () => d.viewMode === 'normal', description: 'La vista habitual de la hoja.', run: () => d.setViewMode('normal') });
  add({ id: 'calc.view.pageBreak', label: 'Vista previa de salto de página', icon: 'print', checked: () => d.viewMode === 'pageBreak', description: 'Muestra el área de impresión, los saltos de página (azul; continuo si es manual) y el número de cada página.', run: () => d.setViewMode('pageBreak') });
  add({ id: 'calc.view.pageLayout', label: 'Diseño de página', icon: 'print', checked: () => d.viewMode === 'pageLayout', description: 'Muestra la hoja página por página, con márgenes, encabezados y pies, como se imprimirá (solo lectura).', run: () => d.setViewMode('pageLayout') });
  add({ id: 'calc.view.custom', label: 'Vistas personalizadas…', icon: 'eye', description: 'Guarda y recupera filas y columnas ocultas, filtro, impresión, selección y zoom de la hoja.', run: () => ui.openDialog('customViews') });
  add({ id: 'calc.view.headings', label: 'Encabezados', icon: 'gridlines', checked: () => d.sheet.showHeadings !== false, description: 'Muestra u oculta las letras de las columnas y los números de las filas.', run: () => d.toggleHeadings() });
  add({ id: 'calc.view.formulaBar', label: 'Barra de fórmulas', icon: 'fx', checked: () => d.showFormulaBar, description: 'Muestra u oculta la barra de fórmulas.', run: () => d.toggleFormulaBar() });
  add({
    id: 'calc.view.split',
    label: 'Dividir',
    icon: 'table',
    checked: () => !!d.sheet.split,
    description: 'Divide la ventana en paneles que se desplazan por separado, en la celda activa.',
    run: () => {
      if (d.sheet.split) return d.setSplit(null);
      const z = ui.getZoom() / 100;
      const l = buildLayout(d, z);
      const el = document.querySelector('.calc-grid__scroller');
      const availW = Math.max(120, (el?.clientWidth ?? 800) - l.headerW);
      const availH = Math.max(80, (el?.clientHeight ?? 500) - l.headerH);
      const { row, col } = d.sel.active;
      let x = col > 0 ? colX(l, col) - d.view.scrollX : 0;
      let y = row > 0 ? rowY(l, row) - d.view.scrollY : 0;
      if (x <= 0 && y <= 0) {
        x = availW / 2;
        y = availH / 2;
      }
      x = x > 0 ? Math.min(Math.max(x, 40 * z), availW - 40 * z) : 0;
      y = y > 0 ? Math.min(Math.max(y, 40 * z), availH - 40 * z) : 0;
      d.setSplit({ x: x / z, y: y / z });
    },
  });
  add({ id: 'calc.view.zoom', label: 'Zoom…', icon: 'zoomIn', description: 'Elige el aumento de la hoja: valores fijos, la selección o uno personalizado.', run: () => ui.openDialog('zoom') });
  add({ id: 'calc.view.zoomSelection', label: 'Ampliar selección', icon: 'zoomIn', description: 'Ajusta el zoom para que la selección llene la ventana.', run: () => ui.setZoom(zoomToSelection(ui)) });
  add({
    id: 'calc.sheet.hide',
    label: 'Ocultar hoja',
    icon: 'eye',
    enabled: () => d.visibleSheets.length > 1,
    description: 'Oculta la hoja activa de las pestañas (sus datos siguen en el libro).',
    run: () => {
      const e = d.hideSheet(d.activeSheetId);
      if (e) d.setNotice(e);
    },
  });
  add({ id: 'calc.sheet.unhide', label: 'Mostrar hoja…', icon: 'eye', enabled: () => d.wb.sheets.some((s) => s.state === 'hidden'), description: 'Vuelve a mostrar una hoja oculta.', run: () => ui.openDialog('unhideSheet') });
  add({ id: 'calc.sheet.groupAll', label: 'Seleccionar todas las hojas', icon: 'table', enabled: () => d.visibleSheets.length > 1, description: 'Agrupa todas las hojas: lo que escribas o formatees en una se hace en todas (Ctrl o Mayús + clic en las pestañas agrupa algunas).', run: () => d.groupAll() });
  add({ id: 'calc.sheet.ungroup', label: 'Desagrupar hojas', icon: 'table', enabled: () => d.groupIds().length > 0, description: 'Deja de editar varias hojas a la vez.', run: () => d.ungroup() });
  add({ id: 'calc.sheet.moveCopy', label: 'Mover o copiar hoja…', icon: 'table', description: 'Cambia la posición de la hoja o crea una copia.', run: () => ui.openDialog('moveCopySheet') });
  return cmds;
}
