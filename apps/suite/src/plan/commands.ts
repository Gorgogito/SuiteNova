import type { CommandDef } from '@suitenova/core-ui';
import { BUILTIN_FILTERS, REPORTS, newResource } from '@suitenova/plan-core';
import type { PlanCtl, PlanView, Scale } from './ctl';
import { commitTyping } from './typing';

export type PlanDialog = 'templates' | 'pageSetup' | 'picture' | 'reportNew' | 'reportEdit' | 'barStyles' | 'textStyles' | 'grid' | 'timescale' | 'taskFormat' | 'spelling' | 'task' | 'project' | 'calendars' | 'baselines' | 'split' | 'customFields' | 'filters' | 'groups' | 'columns' | 'about' | 'shortcuts' | 'level' | 'macros' | 'macroEditor' | 'macroSecurity' | 'recordMacro' | 'recurring' | 'update' | 'resource';

export interface PlanUI {
  ctl: PlanCtl;
  openDialog(kind: PlanDialog): void;
  /** Choose a project to start another one from. */
  fromProject(): void;
  openFind(replace: boolean): void;
  /** Take the picture of the timeline to the clipboard or to a file. */
  timelineImage(kind: 'copy' | 'save'): void;
  /** Zoom the chart in or out, or to what is given. */
  zoomChart(what: 'in' | 'out' | 'project' | 'selection'): void;
  /** Give a column the width of what is in it. */
  fitColumn(column: string): void;
  newWindow(): void;
  open(): Promise<void>;
  save(saveAs: boolean): Promise<void>;
  importMspdi(): Promise<void>;
  exportMspdi(): Promise<void>;
  exportCsv(): Promise<void>;
  exportMspdiExtended(): Promise<void>;
  exportReport(kind: 'csv' | 'html' | 'xlsx'): Promise<void>;
  /** The project to a spreadsheet, and a spreadsheet into the project. */
  exportXlsx(): Promise<void>;
  importSheet(): Promise<void>;
  printReport(): void;
  insertSubproject(): Promise<void>;
  refreshSubproject(): Promise<void>;
  print(): void;
  scrollToToday(): void;
  scrollToSelection(): void;
  /** Copy, cut or paste through the clipboard of the system (the buttons and the menu). */
  clipboard(kind: 'copy' | 'cut' | 'paste'): void;
  close(): void;
}

export const PERCENTS = [0, 25, 50, 75, 100];
export const SCALES: [Scale, string][] = [
  ['hour', 'Horas'],
  ['day', 'Días'],
  ['week', 'Semanas'],
  ['month', 'Meses'],
];
export const VIEWS: [PlanView, string, string][] = [
  ['gantt', 'Diagrama de Gantt', 'chart'],
  ['calendar', 'Calendario', 'calendar'],
  ['timeline', 'Línea de tiempo', 'chart'],
  ['teamPlanner', 'Organizador de equipo', 'table'],
  ['network', 'Diagrama de red (PERT)', 'link'],
  ['taskUsage', 'Uso de tareas', 'table'],
  ['resourceSheet', 'Hoja de recursos', 'table'],
  ['resourceUsage', 'Uso de recursos', 'table'],
  ['resourceGraph', 'Gráfico de recursos', 'chart'],
  ['reports', 'Informes', 'list'],
];
/** Filters offered directly in the ribbon; the dialog lists all of them plus the project's own. */
export const QUICK_FILTERS = ['all', 'critical', 'milestones', 'incomplete', 'late', 'overallocated'];

export function planCommands(ui: PlanUI): CommandDef[] {
  const c = ui.ctl;
  const defs: CommandDef[] = [];
  const add = (d: CommandDef) => defs.push(d);
  const has = () => c.active >= 0;
  const sel = () => c.selected.length > 0;
  const gantt = () => c.view === 'gantt';
  const warn = (msg: string | null) => {
    if (msg) c.say(msg);
  };

  // ---- file
  add({ id: 'plan.new', label: 'Proyecto nuevo', icon: 'new', shortcut: 'Ctrl+N', run: () => ui.newWindow() });
  add({ id: 'plan.template', label: 'Nuevo desde plantilla…', icon: 'new', description: 'Empieza con un proyecto de partida: obra, software, evento, campaña y más.', run: () => ui.openDialog('templates') });
  add({ id: 'plan.fromProject', label: 'Usar un proyecto como partida…', icon: 'open', description: 'Toma el plan de otro proyecto y lo lleva a otra fecha, sin su avance ni sus líneas base.', run: () => ui.fromProject() });
  add({ id: 'plan.open', label: 'Abrir…', icon: 'open', shortcut: 'Ctrl+O', run: () => void ui.open() });
  add({ id: 'plan.save', label: 'Guardar', icon: 'save', shortcut: 'Ctrl+S', description: 'Guarda el proyecto como archivo de Nova Plan (.novaplan).', run: () => void ui.save(false) });
  add({ id: 'plan.saveAs', label: 'Guardar como…', icon: 'save', shortcut: 'Ctrl+Shift+S', run: () => void ui.save(true) });
  add({ id: 'plan.import.mspdi', label: 'Importar de Microsoft Project (XML)…', icon: 'open', description: 'Abre un proyecto guardado en Project como "XML de Project". Los archivos .mpp no se pueden abrir.', run: () => void ui.importMspdi() });
  add({ id: 'plan.export.mspdi', label: 'Exportar a Microsoft Project (XML)…', icon: 'exportFile', run: () => void ui.exportMspdi() });
  add({ id: 'plan.export.mspdi.ext', label: 'Exportar a Project XML con campos extendidos (experimental)…', icon: 'exportFile', description: 'Añade los campos personalizados y la lista completa de divisiones. Los números de campo no están comprobados con Project.', run: () => void ui.exportMspdiExtended() });
  add({ id: 'plan.export.report.csv', label: 'Exportar el informe a CSV…', icon: 'exportFile', enabled: () => c.view === 'reports', run: () => void ui.exportReport('csv') });
  add({ id: 'plan.export.report.html', label: 'Exportar el informe a HTML…', icon: 'exportFile', enabled: () => c.view === 'reports', run: () => void ui.exportReport('html') });
  add({ id: 'plan.print.report', label: 'Imprimir el informe / PDF', icon: 'print', enabled: () => c.view === 'reports', run: () => ui.printReport() });
  add({ id: 'plan.export.csv', label: 'Exportar a CSV…', icon: 'exportFile', run: () => void ui.exportCsv() });
  add({ id: 'plan.export.xlsx', label: 'Exportar a Excel (.xlsx)…', icon: 'exportFile', description: 'Guarda las tareas, los recursos y las asignaciones en un libro de Excel que se puede volver a importar.', run: () => void ui.exportXlsx() });
  add({ id: 'plan.import.sheet', label: 'Importar de Excel o CSV…', icon: 'open', description: 'Trae tareas y recursos de un libro de Excel (.xlsx) o de un archivo CSV, eligiendo qué es cada columna.', run: () => void ui.importSheet() });
  add({ id: 'plan.export.report.xlsx', label: 'Exportar el informe a Excel…', icon: 'exportFile', enabled: () => c.view === 'reports', run: () => void ui.exportReport('xlsx') });
  add({ id: 'plan.pageSetup', label: 'Configurar página…', icon: 'print', description: 'Papel, márgenes, escala, encabezado, pie y leyenda, con vista previa.', enabled: () => c.view === 'gantt' || c.view === 'reports', run: () => ui.openDialog('pageSetup') });
  add({ id: 'plan.copyPicture', label: 'Copiar como imagen…', icon: 'copy', description: 'Copia la tabla y el diagrama de Gantt como imagen, o la guarda como PNG.', enabled: () => gantt() && c.project.tasks.length > 0, run: () => ui.openDialog('picture') });
  add({ id: 'plan.report.new', label: 'Nuevo informe…', icon: 'plus', description: 'Crea un informe con las cifras, textos, tablas y gráficos que elijas.', run: () => ui.openDialog('reportNew') });
  add({ id: 'plan.report.edit', label: 'Editar informe…', icon: 'list', description: 'Cambia o elimina el informe propio que se está viendo.', enabled: () => c.view === 'reports' && !!c.project.reports?.some((r) => r.id === c.reportId), run: () => ui.openDialog('reportEdit') });
  add({ id: 'plan.print', label: 'Imprimir / PDF', icon: 'print', shortcut: 'Ctrl+P', enabled: gantt, run: () => ui.print() });
  add({ id: 'plan.macros', label: 'Macros…', icon: 'run', shortcut: 'Alt+F8', description: 'Ejecuta una macro (un Sub de Nova Basic) del proyecto.', run: () => ui.openDialog('macros') });
  add({ id: 'plan.macroEditor', label: 'Editor de código…', icon: 'code', shortcut: 'Alt+F11', description: 'Escribe y prueba macros en Nova Basic con los objetos de Project (Project, Task, Resource…).', run: () => ui.openDialog('macroEditor') });
  add({ id: 'plan.macroRecord', label: 'Grabar macro…', icon: 'run', description: 'Graba lo que haces en el proyecto como una macro de Nova Basic.', enabled: () => !c.recording && c.contentEnabled, run: () => ui.openDialog('recordMacro') });
  add({ id: 'plan.macroPause', label: 'Pausar grabación', icon: 'run', description: 'Pausa o reanuda la grabación de la macro.', enabled: () => !!c.recording, run: () => c.pauseRecording() });
  add({ id: 'plan.macroStop', label: 'Detener grabación', icon: 'run', description: 'Termina la grabación y guarda la macro.', enabled: () => !!c.recording, run: () => c.stopRecording() });
  add({ id: 'plan.macroSecurity', label: 'Centro de confianza…', icon: 'run', description: 'Nivel de seguridad, lugares de confianza, firma de las macros y biblioteca global.', run: () => ui.openDialog('macroSecurity') });
  add({ id: 'plan.macroEnable', label: 'Habilitar contenido', icon: 'run', enabled: () => !c.contentEnabled, description: 'Permite que se ejecuten las macros de este proyecto.', run: () => c.enableContent() });
  add({ id: 'plan.about', label: 'Acerca de Nova Plan', icon: 'info', run: () => ui.openDialog('about') });
  add({ id: 'help.shortcuts', label: 'Atajos de teclado', icon: 'keyboard', run: () => ui.openDialog('shortcuts') });

  // ---- edit
  add({ id: 'plan.undo', label: 'Deshacer', icon: 'undo', shortcut: 'Ctrl+Z', yieldsToTyping: true, enabled: () => c.canUndo, run: () => c.undo() });
  add({ id: 'plan.redo', label: 'Rehacer', icon: 'redo', shortcut: ['Ctrl+Y', 'Ctrl+Shift+Z'], yieldsToTyping: true, enabled: () => c.canRedo, run: () => c.redo() });

  const picked = () => gantt() && sel();
  add({ id: 'plan.cut', label: 'Cortar', icon: 'cut', hint: 'Ctrl+X', description: 'Quita las tareas seleccionadas (o el contenido de las celdas) y las deja en el portapapeles.', enabled: picked, run: () => ui.clipboard('cut') });
  add({ id: 'plan.copy', label: 'Copiar', icon: 'copy', hint: 'Ctrl+C', description: 'Copia las tareas o las celdas seleccionadas, también para otros programas.', enabled: picked, run: () => ui.clipboard('copy') });
  add({ id: 'plan.paste', label: 'Pegar', icon: 'paste', hint: 'Ctrl+V', description: 'Pega tareas copiadas o celdas, por ejemplo de una hoja de cálculo.', enabled: gantt, run: () => ui.clipboard('paste') });
  add({ id: 'plan.clear', label: 'Borrar contenido', icon: 'eraser', hint: 'Delete', description: 'Vacía las celdas seleccionadas (con tareas enteras seleccionadas, las elimina).', enabled: picked, run: () => c.clearSelection() });
  add({ id: 'plan.fillDown', label: 'Rellenar hacia abajo', icon: 'fillDown', hint: 'Ctrl+D', description: 'Repite las celdas de la primera fila seleccionada (o de la de arriba) en las de debajo.', enabled: () => c.canFillDown, run: () => c.fillDown() });

  // ---- the look of the chart and of the tasks
  const formatted = () => gantt() && sel();
  add({ id: 'plan.format.bold', label: 'Negrita', icon: 'bold', shortcut: 'Ctrl+B', yieldsToTyping: true, enabled: formatted, checked: () => c.active >= 0 && (c.textStyle(c.active).bold ?? !!c.sched?.tasks[c.active]?.summary), run: () => c.toggleText('bold') });
  add({ id: 'plan.format.italic', label: 'Cursiva', icon: 'italic', shortcut: 'Ctrl+I', yieldsToTyping: true, enabled: formatted, checked: () => c.active >= 0 && !!c.textStyle(c.active).italic, run: () => c.toggleText('italic') });
  add({ id: 'plan.format.task', label: 'Formato de la tarea…', icon: 'palette', description: 'Color de la barra, color del texto, fondo, negrita y cursiva de las tareas seleccionadas.', enabled: formatted, run: () => ui.openDialog('taskFormat') });
  add({ id: 'plan.format.clear', label: 'Quitar el formato', icon: 'eraser', description: 'Las tareas seleccionadas vuelven a los estilos del proyecto.', enabled: () => formatted() && c.selected.some((i) => !!c.project.tasks[i]?.format), run: () => c.formatSelected(() => ({})) });
  add({ id: 'plan.gantt.bars', label: 'Estilos de barra…', icon: 'palette', description: 'Color, forma y relleno de cada clase de barra, y qué texto lleva.', enabled: gantt, run: () => ui.openDialog('barStyles') });
  add({ id: 'plan.gantt.text', label: 'Estilos de texto…', icon: 'text', description: 'El texto de las filas según la clase de tarea.', enabled: gantt, run: () => ui.openDialog('textStyles') });
  add({ id: 'plan.gantt.grid', label: 'Cuadrícula…', icon: 'table', description: 'Qué líneas se dibujan en el diagrama.', enabled: gantt, run: () => ui.openDialog('grid') });
  add({ id: 'plan.gantt.timescale', label: 'Escala de tiempo…', icon: 'calendar', description: 'Hasta tres niveles de marcas, con sus unidades y formatos.', enabled: gantt, run: () => ui.openDialog('timescale') });
  add({ id: 'plan.gantt.tracking', label: 'Gantt de seguimiento', icon: 'chart', description: 'Cada tarea con la barra de su línea base debajo de la actual.', enabled: gantt, checked: () => !!c.gantt.tracking, run: () => {
    const on = !c.gantt.tracking;
    c.setGantt({ tracking: on });
    if (on && !c.project.baselines[c.baselineShown]) c.say('Guarda una línea base (Proyecto → Líneas base) para compararla en el diagrama.');
  } });
  add({ id: 'plan.gantt.slack', label: 'Mostrar la holgura', icon: 'minus', description: 'Dibuja detrás de cada barra lo que la tarea puede retrasarse.', enabled: gantt, checked: () => !!c.gantt.slack, run: () => c.setGantt({ slack: !c.gantt.slack }) });
  for (const [id, label] of [['none', 'Sin línea de progreso'], ['status', 'Línea de progreso a la fecha de estado'], ['today', 'Línea de progreso a hoy']] as const) {
    add({ id: `plan.gantt.progress.${id}`, label, icon: 'link', enabled: gantt, checked: () => (c.gantt.progressLine ?? 'none') === id, run: () => c.setGantt({ progressLine: id }) });
  }
  const zoomable = () => gantt() || c.view === 'teamPlanner';
  add({ id: 'plan.zoom.in', label: 'Acercar el diagrama', icon: 'zoomIn', description: 'También con Ctrl y la rueda del ratón sobre el diagrama.', enabled: zoomable, run: () => ui.zoomChart('in') });
  add({ id: 'plan.zoom.out', label: 'Alejar el diagrama', icon: 'zoomOut', enabled: zoomable, run: () => ui.zoomChart('out') });

  // ---- the window and the timeline
  add({ id: 'plan.details', label: 'Vista dividida', icon: 'splitH', description: 'Muestra bajo la vista un formulario de la tarea seleccionada, con sus recursos y predecesoras.', checked: () => c.details, run: () => c.toggleDetails() });
  add({ id: 'plan.inspector', label: 'Inspector de tarea', icon: 'info', description: 'Explica por qué la tarea empieza cuando empieza y qué problemas tiene.', checked: () => c.inspector, run: () => c.toggleInspector() });
  add({ id: 'plan.timeline.add', label: 'Agregar a la línea de tiempo', icon: 'plus', description: 'Muestra las tareas seleccionadas como barras de la línea de tiempo.', enabled: sel, run: () => c.setTimeline('bar') });
  add({ id: 'plan.timeline.callout', label: 'Mostrar como llamada', icon: 'link', description: 'Muestra las tareas seleccionadas en un cuadro sobre la línea de tiempo.', enabled: sel, run: () => c.setTimeline('callout') });
  add({ id: 'plan.timeline.remove', label: 'Quitar de la línea de tiempo', icon: 'minus', enabled: () => c.selected.some((i) => !!c.project.tasks[i]?.timeline), run: () => c.setTimeline(undefined) });
  add({ id: 'plan.timeline.copy', label: 'Copiar la línea de tiempo como imagen', icon: 'copy', enabled: () => c.view === 'timeline', run: () => ui.timelineImage('copy') });
  add({ id: 'plan.timeline.save', label: 'Guardar la línea de tiempo como imagen…', icon: 'exportFile', enabled: () => c.view === 'timeline', run: () => ui.timelineImage('save') });
  add({ id: 'plan.zoom.project', label: 'Ver el proyecto entero', icon: 'fitWidth', enabled: () => gantt() && c.project.tasks.length > 0, run: () => ui.zoomChart('project') });
  add({ id: 'plan.zoom.selection', label: 'Ver las tareas seleccionadas', icon: 'search', enabled: () => gantt() && sel(), run: () => ui.zoomChart('selection') });

  // ---- search, spelling and columns
  const searchable = () => gantt() || c.view === 'resourceSheet';
  add({ id: 'plan.find', label: 'Buscar…', icon: 'search', shortcut: 'Ctrl+F', description: 'Busca en la tabla de tareas (también en las notas) o en la hoja de recursos.', enabled: searchable, run: () => ui.openFind(false) });
  add({ id: 'plan.replace', label: 'Reemplazar…', icon: 'search', shortcut: 'Ctrl+H', description: 'Busca y cambia nombres, notas, recursos asignados y campos de texto.', enabled: searchable, run: () => ui.openFind(true) });
  add({ id: 'plan.spelling', label: 'Ortografía', icon: 'checkSquare', shortcut: 'F7', description: 'Revisa los nombres, las notas y los campos de texto de las tareas.', enabled: () => c.project.tasks.length > 0, run: () => ui.openDialog('spelling') });
  add({ id: 'plan.column.hide', label: 'Ocultar columna', icon: 'minus', description: 'Quita de la tabla la columna de la celda activa.', enabled: () => gantt() && c.columns.length > 1, run: () => c.hideColumn(c.cursor) });
  add({ id: 'plan.column.fit', label: 'Ajustar el ancho', icon: 'fitWidth', description: 'Da a la columna de la celda activa el ancho de su contenido.', enabled: gantt, run: () => ui.fitColumn(c.cursor) });

  // ---- tasks
  add({ id: 'plan.task.insert', label: 'Insertar tarea', icon: 'insertRow', hint: 'Insert', description: 'Añade una tarea vacía encima de la seleccionada.', enabled: () => gantt() && !c.grouped, run: () => c.insert() });
  add({ id: 'plan.task.add', label: 'Tarea nueva', icon: 'plus', shortcut: 'Ctrl+Alt+N', run: () => c.add() });
  add({ id: 'plan.task.milestone', label: 'Hito nuevo', icon: 'milestone', run: () => c.addMilestone() });
  add({ id: 'plan.task.delete', label: 'Eliminar tarea', icon: 'trash', shortcut: 'Ctrl+Delete', yieldsToTyping: true, enabled: sel, run: () => c.deleteSelected() });
  add({ id: 'plan.task.info', label: 'Información de la tarea…', icon: 'info', shortcut: 'Shift+F2', enabled: has, run: () => ui.openDialog('task') });
  add({ id: 'plan.task.indent', label: 'Aumentar sangría (subordinar)', icon: 'indentMore', shortcut: 'Alt+Shift+Right', enabled: () => c.canShift(1), run: () => c.shift(1) });
  add({ id: 'plan.task.outdent', label: 'Disminuir sangría (ascender)', icon: 'indentLess', shortcut: 'Alt+Shift+Left', enabled: () => c.canShift(-1), run: () => c.shift(-1) });
  add({ id: 'plan.task.up', label: 'Mover tarea hacia arriba', icon: 'moveUp', shortcut: 'Alt+Shift+Up', enabled: () => c.canMove(-1), run: () => c.move(-1) });
  add({ id: 'plan.task.down', label: 'Mover tarea hacia abajo', icon: 'moveDown', shortcut: 'Alt+Shift+Down', enabled: () => c.canMove(1), run: () => c.move(1) });
  add({ id: 'plan.task.link', label: 'Vincular tareas', icon: 'link', shortcut: 'Ctrl+F2', description: 'Encadena las tareas seleccionadas (fin a inicio). Selecciona varias con Ctrl+clic.', enabled: () => c.selected.length > 1, run: () => warn(c.linkSelected()) });
  add({ id: 'plan.task.unlink', label: 'Desvincular tareas', icon: 'unlink', shortcut: 'Ctrl+Shift+F2', enabled: () => sel() && c.canUnlink(), run: () => c.unlinkSelected() });
  for (const p of PERCENTS) add({ id: `plan.percent.${p}`, label: `${p} % completado`, icon: 'checkSquare', enabled: sel, run: () => c.setPercent(p) });
  add({ id: 'plan.task.goto', label: 'Ir a la tarea seleccionada', icon: 'search', shortcut: 'Ctrl+Shift+F5', enabled: () => has() && gantt(), run: () => ui.scrollToSelection() });
  add({ id: 'plan.task.manual', label: 'Programar manualmente', icon: 'edit', description: 'Las fechas de la tarea las pones tú; los vínculos no la mueven.', enabled: sel, run: () => c.setManual(true) });
  add({ id: 'plan.task.auto', label: 'Programar automáticamente', icon: 'refresh', description: 'La tarea se programa según sus vínculos, restricciones y calendario.', enabled: sel, run: () => c.setManual(false) });
  add({ id: 'plan.task.active', label: 'Inactivar tarea', icon: 'minus', description: 'La tarea inactiva sigue en el plan, pero no ocupa recursos, no suma ni retiene a las que la siguen. Vuelve a pulsarlo para activarla.', checked: () => !!c.sched?.tasks[c.active]?.inactive, enabled: sel, run: () => c.toggleActive() });
  add({ id: 'plan.task.recurring', label: 'Tarea periódica…', icon: 'refresh', description: 'Crea una tarea que se repite (o cambia la seleccionada).', enabled: () => gantt() && !c.grouped, run: () => ui.openDialog('recurring') });
  add({ id: 'plan.task.onTrack', label: 'Según lo programado', icon: 'checkSquare', description: 'Pone a las tareas seleccionadas el avance que deberían llevar a la fecha de estado (o a hoy).', enabled: sel, run: () => c.markOnTrack() });
  add({ id: 'plan.task.split', label: 'Dividir tarea…', icon: 'splitH', description: 'Interrumpe la tarea en una fecha y la reanuda más tarde.', enabled: () => has() && !!c.sched && !c.sched.tasks[c.active]?.summary && !c.sched.tasks[c.active]?.milestone, run: () => ui.openDialog('split') });
  add({ id: 'plan.task.unsplit', label: 'Quitar divisiones', icon: 'eraser', enabled: () => !!c.activeTask?.splits.length, run: () => c.removeSplitsActive() });
  add({ id: 'plan.subproject.insert', label: 'Insertar subproyecto…', icon: 'open', description: 'Inserta otro proyecto (.novaplan o XML de Project) como tarea de resumen.', run: () => void ui.insertSubproject() });
  add({ id: 'plan.subproject.refresh', label: 'Actualizar subproyecto', icon: 'refresh', description: 'Vuelve a leer el archivo del subproyecto seleccionado.', enabled: () => !!c.activeTask?.subproject?.path, run: () => void ui.refreshSubproject() });

  add({ id: 'plan.subproject.live', label: 'Vínculo vivo', icon: 'link', description: 'El subproyecto se vuelve a leer cuando el archivo cambia (al abrir el proyecto y al volver a esta ventana).', checked: () => !!c.activeTask?.subproject?.live, enabled: () => !!c.activeTask?.subproject?.path, run: () => c.toggleSubprojectLive() });

  // ---- resources
  add({ id: 'plan.level', label: 'Nivelar recursos…', icon: 'settings', description: 'Resuelve las sobreasignaciones retrasando tareas de menor prioridad.', enabled: () => !!c.sched && c.project.resources.length > 0, run: () => ui.openDialog('level') });
  add({ id: 'plan.level.clear', label: 'Borrar nivelación', icon: 'eraser', description: 'Quita los retrasos que añadió la nivelación.', enabled: () => c.project.tasks.some((t) => !!t.levelDelay), run: () => c.clearLevel() });
  add({
    id: 'plan.resource.add',
    label: 'Recurso nuevo',
    icon: 'plus',
    run: () => {
      const r = newResource(`Recurso ${c.project.resources.length + 1}`);
      c.commit({ ...c.project, resources: [...c.project.resources, r] });
      c.setView('resourceSheet');
    },
  });

  add({ id: 'plan.resource.info', label: 'Información del recurso…', icon: 'info', description: 'Tablas de costos (tarifas por fechas y horas extra) y disponibilidad.', enabled: () => c.project.resources.length > 0, run: () => ui.openDialog('resource') });

  // ---- project
  add({ id: 'plan.project.info', label: 'Información del proyecto…', icon: 'info', run: () => ui.openDialog('project') });
  add({ id: 'plan.calendar', label: 'Calendarios laborales…', icon: 'calendar', run: () => ui.openDialog('calendars') });
  add({ id: 'plan.baselines', label: 'Líneas base…', icon: 'save', description: 'Guarda hasta 11 líneas base y elige con cuál se compara el plan.', enabled: () => !!c.sched, run: () => ui.openDialog('baselines') });
  add({ id: 'plan.project.update', label: 'Actualizar proyecto…', icon: 'clock', description: 'Marca el avance previsto hasta una fecha, o reprograma el trabajo no hecho para después.', enabled: () => c.project.tasks.length > 0, run: () => ui.openDialog('update') });
  add({ id: 'plan.status', label: 'Fecha de estado: hoy', icon: 'clock', run: () => c.setStatusToday() });
  add({ id: 'plan.customFields', label: 'Campos personalizados…', icon: 'settings', run: () => ui.openDialog('customFields') });
  add({ id: 'plan.filters', label: 'Filtros…', icon: 'filter', run: () => ui.openDialog('filters') });
  add({ id: 'plan.groups', label: 'Agrupaciones…', icon: 'list', run: () => ui.openDialog('groups') });
  add({ id: 'plan.columns', label: 'Columnas de la tabla…', icon: 'table', run: () => ui.openDialog('columns') });
  for (const id of QUICK_FILTERS) {
    const f = BUILTIN_FILTERS.find((x) => x.id === id);
    if (f) add({ id: `plan.filter.${id}`, label: f.name, icon: 'filter', checked: () => (c.project.view.filter ?? 'all') === id, run: () => c.setFilter(id) });
  }
  add({ id: 'plan.group.none', label: 'Sin agrupar', icon: 'list', checked: () => !c.project.view.group, run: () => c.setGroup(null) });

  // ---- reports
  for (const r of REPORTS) add({ id: `plan.report.${r.id}`, label: r.title, icon: 'list', checked: () => c.view === 'reports' && c.reportId === r.id, run: () => c.setReport(r.id) });

  // ---- view
  for (const [v, label, icon] of VIEWS) add({ id: `plan.view.${v}`, label, icon, checked: () => c.view === v, run: () => c.setView(v) });
  for (const [s, label] of SCALES) add({ id: `plan.scale.${s}`, label: `Escala: ${label.toLowerCase()}`, icon: 'calendar', checked: () => c.scale === s, enabled: gantt, run: () => c.setScale(s) });
  add({ id: 'plan.critical', label: 'Resaltar ruta crítica', icon: 'star', checked: () => c.showCritical, run: () => c.setShowCritical(!c.showCritical) });
  add({ id: 'plan.today', label: 'Ir a hoy', icon: 'clock', enabled: gantt, run: () => ui.scrollToToday() });
  add({ id: 'plan.expandAll', label: 'Expandir todo', icon: 'plus', enabled: gantt, run: () => c.setAllCollapsed(false) });
  add({ id: 'plan.collapseAll', label: 'Contraer todo', icon: 'minus', enabled: gantt, run: () => c.setAllCollapsed(true) });
  for (const [s, label] of [['day', 'Días'], ['week', 'Semanas'], ['month', 'Meses']] as const) add({ id: `plan.step.${s}`, label: `Tablas y gráficos por ${label.toLowerCase()}`, icon: 'calendar', checked: () => c.usageStep === s, run: () => c.setUsageStep(s) });
  // what is being written goes into the project before anything else is done with it; if it is refused, nothing is done
  return defs.map((d) => (d.yieldsToTyping ? d : { ...d, run: () => commitTyping(c) && d.run() }));
}
