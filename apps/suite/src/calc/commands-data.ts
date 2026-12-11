import type { CommandDef } from '@suitenova/core-ui';
import type { CalcUI } from './commands';
import './messages-data';

/** Commands of the Data tab added in the third round: outline, subtotals, text to columns, import text, advanced filter. */
export function dataCommands(ui: CalcUI): CommandDef[] {
  const d = ui.doc;
  const cmds: CommandDef[] = [];
  const add = (c: CommandDef) => cmds.push(c);

  add({ id: 'calc.textToColumns', label: 'Texto en columnas…', icon: 'listFilter', description: 'Divide el texto de la columna seleccionada en varias columnas por un delimitador o por ancho fijo.', run: () => ui.openDialog('textToColumns') });
  add({ id: 'calc.importText', label: 'Importar texto…', icon: 'file', description: 'Lee un archivo de texto (.txt, .csv) con un asistente: delimitadores, codificación y tipo de cada columna.', run: () => ui.openDialog('importText') });
  add({
    id: 'calc.flashFill',
    label: 'Relleno rápido',
    icon: 'sparkle',
    shortcut: 'Ctrl+E',
    description: 'Aprende el patrón de los ejemplos que escribiste en la columna y rellena las celdas vacías de abajo.',
    run: () => {
      const e = d.flashFill();
      if (e) d.setNotice(e);
    },
  });
  add({ id: 'calc.goalSeek', label: 'Buscar objetivo…', icon: 'calculator', description: 'Cambia el valor de una celda hasta que la fórmula de otra llegue al resultado que quieres.', run: () => ui.openDialog('goalSeek') });
  add({ id: 'calc.dataTable', label: 'Tabla de datos…', icon: 'table', description: 'Calcula una fórmula para varios valores de una o dos celdas de entrada (análisis de hipótesis).', run: () => ui.openDialog('dataTable') });
  add({ id: 'calc.scenarios', label: 'Administrador de escenarios…', icon: 'table', description: 'Guarda conjuntos de valores de entrada con nombre, los muestra y crea un resumen.', run: () => ui.openDialog('scenarios') });
  add({ id: 'calc.consolidate', label: 'Consolidar…', icon: 'table', description: 'Combina los valores de varios rangos (de una o de varias hojas) con una función.', run: () => ui.openDialog('consolidate') });
  add({ id: 'calc.forecast', label: 'Hoja de previsión…', icon: 'chartLine', description: 'Crea una hoja con la previsión lineal de una serie y sus límites de confianza.', run: () => ui.openDialog('forecast') });
  add({ id: 'calc.subtotal', label: 'Subtotal…', icon: 'sum', description: 'Inserta filas de subtotales en cada cambio de una columna y agrupa los datos en un esquema.', run: () => ui.openDialog('subtotal') });
  add({ id: 'calc.advancedFilter', label: 'Filtro avanzado…', icon: 'filter', description: 'Filtra una lista con un rango de criterios, en su lugar o copiando el resultado a otro sitio.', run: () => ui.openDialog('advancedFilter') });
  add({
    id: 'calc.group',
    label: 'Agrupar',
    icon: 'listFilter',
    shortcut: 'Alt+Shift+Derecha',
    description: 'Agrupa las filas o columnas seleccionadas en un nivel más del esquema.',
    run: () => {
      const axis = d.outlineAxis;
      if (axis) d.groupLines(axis);
      else ui.openDialog('group');
    },
  });
  add({
    id: 'calc.ungroup',
    label: 'Desagrupar',
    icon: 'listFilter',
    shortcut: 'Alt+Shift+Izquierda',
    description: 'Quita un nivel del esquema a las filas o columnas seleccionadas.',
    run: () => {
      const axis = d.outlineAxis;
      if (axis) d.ungroupLines(axis);
      else ui.openDialog('ungroup');
    },
  });
  add({ id: 'calc.clearOutline', label: 'Borrar esquema', icon: 'eraser', enabled: () => !!d.sheet.outline && (d.sheet.outline.rows.size > 0 || d.sheet.outline.cols.size > 0), description: 'Quita todos los niveles del esquema y vuelve a mostrar las filas y columnas contraídas.', run: () => d.clearOutlineAll() });
  add({ id: 'calc.showDetail', label: 'Mostrar detalle', icon: 'eye', description: 'Expande el grupo del cursor.', run: () => d.showDetail(true) });
  add({ id: 'calc.hideDetail', label: 'Ocultar detalle', icon: 'eye', description: 'Contrae el grupo del cursor.', run: () => d.showDetail(false) });
  add({
    id: 'calc.summaryBelow',
    label: 'Filas de resumen debajo del detalle',
    icon: 'listFilter',
    checked: () => d.sheet.outline?.summaryBelow ?? true,
    description: 'Pone el botón +/− de las filas agrupadas debajo del detalle (activado) o encima.',
    run: () => d.run('Esquema', () => d.wb.editLayout(d.activeSheetId, (s) => void (s.outline = { ...(s.outline ?? { rows: new Map(), cols: new Map(), summaryRight: true }), summaryBelow: !(s.outline?.summaryBelow ?? true) }))),
  });
  add({
    id: 'calc.summaryRight',
    label: 'Columnas de resumen a la derecha',
    icon: 'listFilter',
    checked: () => d.sheet.outline?.summaryRight ?? true,
    description: 'Pone el botón +/− de las columnas agrupadas a la derecha del detalle (activado) o a la izquierda.',
    run: () => d.run('Esquema', () => d.wb.editLayout(d.activeSheetId, (s) => void (s.outline = { ...(s.outline ?? { rows: new Map(), cols: new Map(), summaryBelow: true }), summaryRight: !(s.outline?.summaryRight ?? true) }))),
  });
  return cmds;
}
