import { t, type CommandDef } from '@suitenova/core-ui';
import { ocrCommands } from './commands-ocr';
import '../ocr/messages';
import { neighbor } from '@suitenova/comment-core';
import { BACKGROUNDS, BORDERS, FIELDS, QUICK_COLORS, QUICK_KINDS, STENCILS, canChangeStencil, diagramThemes, type Arrow, type BackgroundKind, type BorderKind, type Dash, type Routing } from '@suitenova/diagram-core';
import { COLOR_NAME, FIELD_LABEL, GRADIENTS, GRADIENT_LABEL, KIND_NAME, TRANSPARENCIES } from './LookControls';
import type { DiagramCtl } from './ctl';
import { resetPicture } from './pichost';

export type DiagramDialog = 'dataNew' | 'dataAttach' | 'dataUpdate' | 'dataGraphics' | 'report' | 'templates' | 'printSetup' | 'spelling' | 'page' | 'rename' | 'png' | 'about' | 'shortcuts' | 'link' | 'layout' | 'macros' | 'macroEditor' | 'macroSecurity' | 'recordMacro' | 'pictureCorrections' | 'pictureColor' | 'pictureArtistic' | 'removeBg' | 'imageAlt' | 'imageText';

export interface DiagramUI {
  ctl: DiagramCtl;
  openDialog(kind: DiagramDialog): void;
  newWindow(): void;
  /** Opens a .vssx file of Visio as a gallery of shapes. */
  openGallery(): Promise<void>;
  open(): Promise<void>;
  save(saveAs: boolean): Promise<void>;
  importVsdx(): Promise<void>;
  exportSvg(): Promise<void>;
  exportVsdx(): Promise<void>;
  print(): void;
  fitPage(): void;
  /** Asks for a picture file and puts it on the page (or on the selected image shapes). */
  insertImage(): void;
  pictureFromClipboard(): void;
  pictureFromScreen(): void;
  pictureIcons(): void;
  /** Follows a link of a shape: a web address, or another page of the diagram. */
  openLink(shape: { link?: { url?: string; page?: string } }): void;
  exportData(): Promise<void>;
  /** The clipboard of the system. */
  copy(): void;
  cut(): void;
  paste(at?: { x: number; y: number }): Promise<void>;
  copyPicture(): Promise<void>;
  close(): void;
}

export const FONT_NAMES = ['Segoe UI', 'Calibri', 'Arial', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Tahoma', 'Times New Roman', 'Verdana'];
export const FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 36, 48, 72];
export const WIDTHS = [0.5, 1, 1.5, 2, 3, 4, 6];
export const DASHES: [Dash, string][] = [['solid', 'Continua'], ['dash', 'Guiones'], ['dot', 'Puntos'], ['dashdot', 'Guion y punto']];
export const ROUTINGS: [Routing, string][] = [['straight', 'Recto'], ['elbow', 'En ángulo'], ['curve', 'Curvo']];
export const ARROWS: [Arrow, string][] = [['none', 'Sin flecha'], ['arrow', 'Flecha'], ['open', 'Flecha abierta'], ['diamond', 'Rombo'], ['diamondOpen', 'Rombo vacío'], ['oval', 'Círculo'], ['bar', 'Barra']];

export const BACKGROUND_LABEL: Record<BackgroundKind, string> = { gradient: 'Fondo degradado', band: 'Fondo con bandas', corner: 'Fondo con círculos', stripes: 'Fondo con franjas' };
export const BORDER_LABEL: Record<BorderKind, string> = { frame: 'Borde con fecha y número', title: 'Borde con título arriba', footer: 'Título al pie' };

export function diagramCommands(ui: DiagramUI): CommandDef[] {
  const c = ui.ctl;
  const defs: CommandDef[] = [];
  const add = (d: CommandDef) => defs.push(d);
  const hasShapes = () => c.selShapes.length > 0;
  const has = () => c.hasSelection;
  const firstFont = () => c.currentFont();
  const warn = (m: string | null) => {
    if (m) window.alert(m);
  };

  // ---- file
  add({ id: 'diagram.new', label: 'Diagrama nuevo', icon: 'new', shortcut: 'Ctrl+N', run: () => ui.newWindow() });
  add({ id: 'diagram.template', label: 'Nuevo desde plantilla…', icon: 'new', description: 'Diagramas de partida: flujo, funciones cruzadas, organigrama, BPMN, red, línea del tiempo y plano.', run: () => ui.openDialog('templates') });
  add({ id: 'diagram.gallery.open', label: 'Abrir galería (.vssx)…', icon: 'shapes', description: 'Trae las formas de una galería de Visio (.vssx) al panel de formas; se quedan en este equipo.', run: () => void ui.openGallery() });
  add({ id: 'diagram.open', label: 'Abrir…', icon: 'open', shortcut: 'Ctrl+O', run: () => void ui.open() });
  add({ id: 'diagram.save', label: 'Guardar', icon: 'save', shortcut: 'Ctrl+S', description: 'Guarda el diagrama como archivo de Nova Diagram (.novadiagram).', run: () => void ui.save(false) });
  add({ id: 'diagram.saveAs', label: 'Guardar como…', icon: 'save', shortcut: 'Ctrl+Shift+S', run: () => void ui.save(true) });
  add({ id: 'diagram.import.vsdx', label: 'Importar de Visio (.vsdx)…', icon: 'open', description: 'Abre un dibujo de Visio guardado como .vsdx. Los .vsd antiguos no se pueden abrir.', run: () => void ui.importVsdx() });
  add({ id: 'diagram.export.vsdx', label: 'Exportar a Visio (.vsdx)…', icon: 'exportFile', run: () => void ui.exportVsdx() });
  add({ id: 'diagram.export.svg', label: 'Exportar página como SVG…', icon: 'exportFile', run: () => void ui.exportSvg() });
  add({ id: 'diagram.export.png', label: 'Exportar página como imagen PNG…', icon: 'image', run: () => ui.openDialog('png') });
  add({ id: 'diagram.print', label: 'Imprimir / PDF', icon: 'print', shortcut: 'Ctrl+P', run: () => ui.print() });
  add({ id: 'diagram.macros', label: 'Macros…', icon: 'run', shortcut: 'Alt+F8', description: 'Ejecuta una macro (un Sub de Nova Basic) del diagrama.', run: () => ui.openDialog('macros') });
  add({ id: 'diagram.macroEditor', label: 'Editor de código…', icon: 'code', shortcut: 'Alt+F11', description: 'Escribe y prueba macros en Nova Basic con los objetos de Visio (Document, Page, Shape…).', run: () => ui.openDialog('macroEditor') });
  add({ id: 'diagram.macroRecord', label: 'Grabar macro…', icon: 'run', description: 'Graba lo que haces en el diagrama como una macro de Nova Basic.', enabled: () => !ui.ctl.recording && ui.ctl.contentEnabled, run: () => ui.openDialog('recordMacro') });
  add({ id: 'diagram.macroPause', label: 'Pausar grabación', icon: 'run', description: 'Pausa o reanuda la grabación de la macro.', enabled: () => !!ui.ctl.recording, run: () => ui.ctl.pauseRecording() });
  add({ id: 'diagram.macroStop', label: 'Detener grabación', icon: 'run', description: 'Termina la grabación y guarda la macro.', enabled: () => !!ui.ctl.recording, run: () => ui.ctl.stopRecording() });
  add({ id: 'diagram.macroSecurity', label: 'Centro de confianza…', icon: 'run', description: 'Nivel de seguridad, lugares de confianza, firma de las macros y biblioteca global.', run: () => ui.openDialog('macroSecurity') });
  add({ id: 'diagram.macroEnable', label: 'Habilitar contenido', icon: 'run', enabled: () => !ui.ctl.contentEnabled, description: 'Permite que se ejecuten las macros de este diagrama.', run: () => ui.ctl.enableContent() });
  add({ id: 'diagram.about', label: 'Acerca de Nova Diagram', icon: 'info', run: () => ui.openDialog('about') });
  add({ id: 'help.shortcuts', label: 'Atajos de teclado', icon: 'keyboard', run: () => ui.openDialog('shortcuts') });

  // ---- edit
  // while a text is being written (in a shape or in a box) the keys of editing belong to it
  // (only for the keys: a button pressed while writing still does what it says)
  const inBox = () => !!document.activeElement?.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable="true"]');
  const writing = () => typeof window !== 'undefined' && window.event?.type === 'keydown' && (!!c.editing || !!c.editingLane || inBox());
  add({ id: 'diagram.undo', label: 'Deshacer', icon: 'undo', shortcut: 'Ctrl+Z', enabled: () => c.canUndo && !writing(), run: () => c.undo() });
  add({ id: 'diagram.redo', label: 'Rehacer', icon: 'redo', shortcut: ['Ctrl+Y', 'Ctrl+Shift+Z'], enabled: () => c.canRedo && !writing(), run: () => c.redo() });
  // Ctrl+C, X and V are answered by the clipboard events of the system, not by the registry
  add({ id: 'diagram.cut', label: 'Cortar', icon: 'cut', hint: 'Ctrl+X', enabled: has, run: () => ui.cut() });
  add({ id: 'diagram.copy', label: 'Copiar', icon: 'copy', hint: 'Ctrl+C', enabled: has, run: () => ui.copy() });
  add({ id: 'diagram.paste', label: 'Pegar', icon: 'paste', hint: 'Ctrl+V', run: () => void ui.paste() });
  add({ id: 'diagram.duplicate', label: 'Duplicar', icon: 'copy', shortcut: 'Ctrl+D', enabled: () => has() && !writing(), run: () => c.duplicate() });
  add({ id: 'diagram.delete', label: 'Eliminar', icon: 'trash', enabled: has, run: () => c.deleteSelection() });
  add({ id: 'diagram.selectAll', label: 'Seleccionar todo', shortcut: 'Ctrl+A', enabled: () => !writing(), run: () => c.selectAll() });
  add({ id: 'diagram.copy.picture', label: 'Copiar como imagen', icon: 'image', description: 'Pone en el portapapeles una imagen de lo seleccionado (o de toda la página) para pegarla en otro programa.', run: () => void ui.copyPicture() });
  add({ id: 'diagram.find', label: 'Buscar…', icon: 'search', shortcut: 'Ctrl+F', description: 'Busca texto en las formas, en las líneas y dentro de las imágenes de todas las páginas, y va a lo que encuentra.', run: () => c.openFind(false) });
  add({ id: 'diagram.replace', label: 'Reemplazar…', icon: 'search', shortcut: 'Ctrl+H', description: 'Busca y cambia texto en las formas, las líneas y los carriles de todas las páginas.', run: () => c.openFind(true) });

  // ---- format painter
  add({ id: 'diagram.format.painter', label: 'Copiar formato', icon: 'formatPainter', description: 'Toma el formato de lo seleccionado; haz clic en otra forma o línea para dárselo. Pulsado dos veces seguidas, sirve para varias (Esc termina).', shortcut: 'Ctrl+Shift+P', enabled: () => !!c.painter || has(), checked: () => !!c.painter, run: () => c.togglePainter() });
  add({ id: 'diagram.format.copy', label: 'Copiar el formato', icon: 'formatPainter', shortcut: 'Ctrl+Shift+C', enabled: has, run: () => c.keepLook() });
  add({ id: 'diagram.format.paste', label: 'Pegar el formato', icon: 'paste', shortcut: 'Ctrl+Shift+V', enabled: () => !!c.keptLook && has(), run: () => c.pasteLook() });

  // ---- another shape in place of the selected ones
  const changeable = () => c.selectedShapes().filter(canChangeStencil);
  for (const s of STENCILS) if (s.category !== 'extra') add({ id: `diagram.change.${s.id}`, get label() { return t('Cambiar la forma por: {name}', { name: t(s.name).toLowerCase() }); }, icon: 'shapes', description: 'Cambia la forma seleccionada sin perder su texto, formato, datos ni conectores.', enabled: () => changeable().length > 0, checked: () => changeable()[0]?.stencil === s.id && !changeable()[0]?.geometry, run: () => c.changeShape(s.id) });

  // ---- tools
  add({ id: 'diagram.tool.select', label: 'Puntero', icon: 'pointer', checked: () => c.tool === 'select', run: () => c.setTool('select') });
  add({ id: 'diagram.tool.connector', label: 'Conector', icon: 'connector', description: 'Arrastra de una forma a otra para conectarlas.', checked: () => c.tool === 'connector', run: () => c.setTool(c.tool === 'connector' ? 'select' : 'connector') });
  add({ id: 'diagram.connect', label: 'Conectar las dos formas seleccionadas', icon: 'link', enabled: () => c.selShapes.length === 2, run: () => warn(c.connectSelected()) });
  add({ id: 'diagram.edittext', label: 'Editar texto', icon: 'text', shortcut: 'F2', enabled: () => c.selShapes.length + c.selConnectors.length === 1, run: () => c.startEditing(c.selShapes[0] ?? c.selConnectors[0] ?? null) });

  // ---- text
  const toggles: [string, 'bold' | 'italic' | 'underline', string, string, string][] = [
    ['diagram.bold', 'bold', 'Negrita', 'bold', 'Ctrl+B'],
    ['diagram.italic', 'italic', 'Cursiva', 'italic', 'Ctrl+I'],
    ['diagram.underline', 'underline', 'Subrayado', 'underline', 'Ctrl+U'],
  ];
  for (const [id, key, label, icon, sc] of toggles) add({ id, label, icon, shortcut: sc, enabled: has, checked: () => !!firstFont()?.[key], run: () => c.setFont({ [key]: !firstFont()?.[key] }) });
  const aligns: [string, 'left' | 'center' | 'right', string, string][] = [['diagram.alignText.left', 'left', 'Alinear texto a la izquierda', 'alignLeft'], ['diagram.alignText.center', 'center', 'Centrar texto', 'alignCenter'], ['diagram.alignText.right', 'right', 'Alinear texto a la derecha', 'alignRight']];
  for (const [id, a, label, icon] of aligns) add({ id, label, icon, enabled: has, checked: () => firstFont()?.align === a, run: () => c.setFont({ align: a }) });
  const valigns: [string, 'top' | 'middle' | 'bottom', string, string][] = [['diagram.valign.top', 'top', 'Texto arriba', 'alignTop'], ['diagram.valign.middle', 'middle', 'Texto en el centro', 'alignMiddle'], ['diagram.valign.bottom', 'bottom', 'Texto abajo', 'alignBottom']];
  for (const [id, a, label, icon] of valigns) add({ id, label, icon, enabled: has, checked: () => firstFont()?.valign === a, run: () => c.setFont({ valign: a }) });
  add({ id: 'diagram.fontGrow', label: 'Aumentar tamaño de fuente', icon: 'plus', shortcut: 'Ctrl+Shift+>', enabled: has, run: () => c.setFont({ size: Math.min(200, (firstFont()?.size ?? 13) + 1) }) });
  add({ id: 'diagram.fontShrink', label: 'Disminuir tamaño de fuente', icon: 'minus', shortcut: 'Ctrl+Shift+<', enabled: has, run: () => c.setFont({ size: Math.max(4, (firstFont()?.size ?? 13) - 1) }) });

  add({ id: 'diagram.bullets', label: 'Viñetas', icon: 'bullets', description: 'Pone o quita viñetas en los párrafos seleccionados (o en todo el texto de las formas).', enabled: () => !!c.textEditor || (!c.editing && hasShapes()), checked: () => c.bulleted, run: () => c.toggleBullets() });

  // ---- connectors
  const lines = () => c.selectedConnectors();
  add({ id: 'diagram.connector.avoid', label: 'Esquivar formas', icon: 'route', description: 'Los conectores en ángulo rodean las formas que hay en su camino. Vale para los seleccionados o, sin ninguno, para los nuevos.', checked: () => c.avoiding, run: () => c.toggleAvoid() });
  add({ id: 'diagram.connector.resetRoute', label: 'Restablecer recorrido', icon: 'connector', description: 'Quita los tramos movidos a mano: el conector vuelve al camino que elige Nova.', enabled: () => lines().some((k) => k.bends), run: () => c.resetRoute() });
  add({ id: 'diagram.connector.centerLabel', label: 'Centrar el rótulo', icon: 'alignCenter', description: 'Devuelve el texto del conector al medio de la línea.', enabled: () => lines().some((k) => k.labelOffset), run: () => c.centerLabel() });
  add({ id: 'diagram.page.jumps', label: 'Saltos de línea', icon: 'connector', description: 'Donde dos conectores se cruzan, el horizontal salta sobre el otro (en esta página).', checked: () => c.basePage.jumps !== false, run: () => c.toggleJumps() });
  add({ id: 'diagram.spelling', label: 'Ortografía…', icon: 'spell', shortcut: 'F7', description: 'Revisa la ortografía de las formas, las líneas y los carriles de todas las páginas.', run: () => { c.finishText(); ui.openDialog('spelling'); } });

  // ---- themes, quick styles, shading
  const themed = () => c.basePage.theme;
  add({ id: 'diagram.theme.none', label: 'Sin tema', icon: 'palette', description: 'Quita el tema de la página: lo que solo seguía el tema vuelve a su formato de origen.', checked: () => !themed(), run: () => c.setTheme(null) });
  diagramThemes().forEach((th, i) => add({ id: `diagram.theme.${i}`, label: th.name, icon: 'palette', description: 'Da los colores del tema a lo que no tiene formato propio y vuelve a calcular los estilos rápidos.', checked: () => themed()?.name === th.name, run: () => c.setTheme(th) }));
  add({ id: 'diagram.theme.everywhere', label: 'Aplicar el tema a todas las páginas', icon: 'palette', run: () => c.themeEverywhere() });
  for (const font of FONT_NAMES) add({ id: `diagram.themefont.${font}`, label: font, icon: 'text', enabled: () => !!themed(), checked: () => themed()?.font === font, run: () => c.setThemeFont(font) });
  for (const kind of QUICK_KINDS) {
    for (const color of QUICK_COLORS) {
      add({ id: `diagram.quick.${kind}.${color}`, get label() { return `${t(KIND_NAME[kind])}, ${t(COLOR_NAME[color])}`; }, icon: 'quickStyles', enabled: hasShapes, checked: () => { const q = c.selectedShapes()[0]?.quick; return q?.kind === kind && q.color === color; }, run: () => c.applyQuick({ color, kind }) });
    }
  }
  for (const k of GRADIENTS) add({ id: `diagram.gradient.${k}`, label: GRADIENT_LABEL[k], icon: 'fillColor', enabled: hasShapes, run: () => c.setGradient(k) });
  for (const n of TRANSPARENCIES) add({ id: `diagram.transparency.${n}`, get label() { return t('Transparencia: {n} %', { n }); }, icon: 'fillColor', enabled: hasShapes, checked: () => { const s = c.selectedShapes()[0]; return !!s && Math.round((1 - s.style.opacity) * 100) === n; }, run: () => c.setOpacity(1 - n / 100) });

  // ---- pages: backgrounds, borders, fit, fields
  const front = () => !c.basePage.isBackground;
  const decorated = (d: 'background' | 'border') => front() && !!c.diagram.pages.find((p) => p.id === c.basePage.backPage)?.shapes.some((s) => (d === 'background' ? s.deco === 'background' : s.deco === 'border' || s.deco === 'title'));
  add({ id: 'diagram.background.none', label: 'Sin fondo dibujado', icon: 'image', enabled: () => decorated('background'), run: () => c.setBackdrop(null) });
  for (const k of BACKGROUNDS) add({ id: `diagram.background.${k}`, label: BACKGROUND_LABEL[k], icon: 'image', description: 'Pone el dibujo en la página de fondo de esta página (la crea si no tiene).', enabled: front, run: () => c.setBackdrop(k) });
  add({ id: 'diagram.background.everywhere', label: 'Usar este fondo en todas las páginas', icon: 'image', enabled: () => front() && !!c.basePage.backPage, run: () => c.backgroundEverywhere() });
  add({ id: 'diagram.border.none', label: 'Sin borde ni título', icon: 'guides', enabled: () => decorated('border'), run: () => c.setBorder(null) });
  for (const k of BORDERS) add({ id: `diagram.border.${k}`, label: BORDER_LABEL[k], icon: 'guides', description: 'Pone un borde con campos en la página de fondo de esta página (la crea si no tiene).', enabled: front, run: () => c.setBorder(k) });
  add({ id: 'diagram.page.fit', label: 'Ajustar la página al dibujo', icon: 'fitPage', description: 'Cambia el tamaño de la página al de su dibujo, con un margen.', enabled: () => c.basePage.shapes.length + c.basePage.connectors.length > 0, run: () => c.fitPageToDrawing() });
  for (const f of FIELDS) add({ id: `diagram.field.${f}`, get label() { return t('Insertar campo: {name}', { name: t(FIELD_LABEL[f]) }); }, icon: 'field', run: () => c.insertField(f) });
  add({ id: 'diagram.print.setup', label: 'Configurar impresión…', icon: 'settings', description: 'Papel, orientación, escala o número de hojas y márgenes de esta página.', run: () => { c.finishText(); ui.openDialog('printSetup'); } });

  // ---- shape and line
  add({ id: 'diagram.shadow', label: 'Sombra', icon: 'shadow', enabled: hasShapes, checked: () => !!c.selectedShapes()[0]?.style.shadow, run: () => c.setStyle({ shadow: !c.selectedShapes()[0]?.style.shadow }) });
  for (const [d, label] of DASHES) add({ id: `diagram.dash.${d}`, label: `Línea: ${label.toLowerCase()}`, icon: 'line', enabled: has, checked: () => (c.selectedShapes()[0]?.style.dash ?? c.selectedConnectors()[0]?.dash) === d, run: () => c.setDash(d) });
  for (const w of WIDTHS) add({ id: `diagram.width.${w}`, label: `Grosor de línea: ${w} px`, icon: 'line', enabled: has, checked: () => (c.selectedShapes()[0]?.style.strokeWidth ?? c.selectedConnectors()[0]?.strokeWidth) === w, run: () => c.setStyle({ strokeWidth: w }) });
  for (const [r, label] of ROUTINGS) add({ id: `diagram.routing.${r}`, label: `Conector: ${label.toLowerCase()}`, icon: 'connector', checked: () => (c.selectedConnectors()[0]?.routing ?? c.routing) === r, run: () => c.setRoutingOf(r) });
  for (const [a, label] of ARROWS) {
    add({ id: `diagram.arrowEnd.${a}`, label: `Extremo final: ${label.toLowerCase()}`, icon: 'arrowRight', checked: () => (c.selectedConnectors()[0]?.endArrow ?? c.endArrow) === a, run: () => c.setArrow('end', a) });
    add({ id: `diagram.arrowStart.${a}`, label: `Extremo inicial: ${label.toLowerCase()}`, icon: 'arrowRight', checked: () => (c.selectedConnectors()[0]?.startArrow ?? c.startArrow) === a, run: () => c.setArrow('start', a) });
  }
  add({ id: 'diagram.lock', label: 'Bloquear forma', icon: 'lock', enabled: hasShapes, run: () => c.setLocked(true) });
  add({ id: 'diagram.unlock', label: 'Desbloquear forma', icon: 'unlock', enabled: hasShapes, run: () => c.setLocked(false) });

  // ---- arrange
  add({ id: 'diagram.front', label: 'Traer al frente', icon: 'moveUp', enabled: hasShapes, run: () => c.order('front') });
  add({ id: 'diagram.back', label: 'Enviar al fondo', icon: 'moveDown', enabled: hasShapes, run: () => c.order('back') });
  add({ id: 'diagram.forward', label: 'Traer adelante', icon: 'moveUp', enabled: hasShapes, run: () => c.order('forward') });
  add({ id: 'diagram.backward', label: 'Enviar atrás', icon: 'moveDown', enabled: hasShapes, run: () => c.order('backward') });
  const many = () => c.selShapes.length >= 2;
  const al: [string, 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom', string, string][] = [
    ['diagram.align.left', 'left', 'Alinear a la izquierda', 'alignLeft'], ['diagram.align.center', 'center', 'Centrar horizontalmente', 'alignCenter'], ['diagram.align.right', 'right', 'Alinear a la derecha', 'alignRight'],
    ['diagram.align.top', 'top', 'Alinear arriba', 'alignTop'], ['diagram.align.middle', 'middle', 'Centrar verticalmente', 'alignMiddle'], ['diagram.align.bottom', 'bottom', 'Alinear abajo', 'alignBottom'],
  ];
  for (const [id, m, label, icon] of al) add({ id, label, icon, enabled: many, run: () => c.align(m) });
  add({ id: 'diagram.distribute.h', label: 'Distribuir horizontalmente', icon: 'distributeH', enabled: () => c.selShapes.length >= 3, run: () => c.distribute('h') });
  add({ id: 'diagram.distribute.v', label: 'Distribuir verticalmente', icon: 'distributeV', enabled: () => c.selShapes.length >= 3, run: () => c.distribute('v') });
  add({ id: 'diagram.match.w', label: 'Mismo ancho', icon: 'matchW', description: 'Iguala el ancho al de la primera forma seleccionada.', enabled: many, run: () => c.match('w') });
  add({ id: 'diagram.match.h', label: 'Mismo alto', icon: 'matchH', enabled: many, run: () => c.match('h') });
  add({ id: 'diagram.match.both', label: 'Mismo tamaño', icon: 'matchB', enabled: many, run: () => c.match('both') });
  add({ id: 'diagram.rotate.right', label: 'Girar 90° a la derecha', icon: 'rotateRight', enabled: hasShapes, run: () => c.rotate(90) });
  add({ id: 'diagram.rotate.left', label: 'Girar 90° a la izquierda', icon: 'rotateLeft', enabled: hasShapes, run: () => c.rotate(-90) });

  // ---- automatic layout
  const kinds: [string, 'layered' | 'tree' | 'radial' | 'circular' | 'grid' | 'organic', string][] = [
    ['layered', 'layered', 'Diseño jerárquico (por capas)'],
    ['tree', 'tree', 'Diseño de árbol'],
    ['radial', 'radial', 'Diseño radial'],
    ['circular', 'circular', 'Diseño circular'],
    ['grid', 'grid', 'Diseño en cuadrícula'],
    ['organic', 'organic', 'Diseño orgánico'],
  ];
  for (const [id, kind, label] of kinds) add({ id: `diagram.layout.${id}`, label, icon: 'layout', description: 'Ordena las formas seleccionadas (o todas, si hay menos de dos seleccionadas) a partir de los conectores. Es un solo paso de deshacer.', run: () => c.applyLayout(kind) });
  for (const [dir, label] of [['TB', 'Dirección: de arriba abajo'], ['BT', 'Dirección: de abajo arriba'], ['LR', 'Dirección: de izquierda a derecha'], ['RL', 'Dirección: de derecha a izquierda']] as const) {
    add({ id: `diagram.layout.dir.${dir}`, label, icon: 'layout', checked: () => c.layoutOptions.dir === dir, run: () => c.setLayoutDir(dir) });
  }
  add({ id: 'diagram.layout.options', label: 'Opciones del diseño automático…', icon: 'settings', run: () => ui.openDialog('layout') });

  // ---- containers and lanes
  const pool = () => c.selectedPool();
  add({ id: 'diagram.container.wrap', label: 'Rodear con un contenedor', icon: 'container', description: 'Pone un contenedor detrás de las formas seleccionadas. El contenedor las sigue y crece con ellas.', enabled: hasShapes, run: () => c.wrapSelection() });
  for (const [mode, label] of [['never', 'Tamaño del contenedor: el que tú pongas'], ['grow', 'Tamaño del contenedor: crece cuando hace falta'], ['fit', 'Tamaño del contenedor: siempre ajustado']] as const) {
    add({ id: `diagram.container.size.${mode}`, label, icon: 'container', enabled: () => c.selectedContainers().length > 0, checked: () => c.selectedContainers()[0]?.container?.autoSize === mode, run: () => c.setAutoSize(mode) });
  }
  add({ id: 'diagram.lane.add', label: 'Agregar un carril', icon: 'lanes', description: 'Agrega un carril después del último que tocaste de la piscina seleccionada.', enabled: () => !!pool(), run: () => c.addLaneAfter() });
  add({ id: 'diagram.lane.remove', label: 'Quitar el carril', icon: 'trash', description: 'Quita el último carril que tocaste; sus formas pasan al carril vecino.', enabled: () => (pool()?.container?.lanes?.length ?? 0) > 1, run: () => c.removeActiveLane() });

  // ---- groups and layers
  add({ id: 'diagram.group', label: 'Agrupar', icon: 'group', shortcut: 'Ctrl+G', description: 'Une las formas seleccionadas: se seleccionan, mueven, cambian de tamaño y giran juntas.', enabled: () => c.canGroup, run: () => c.group() });
  add({ id: 'diagram.ungroup', label: 'Desagrupar', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', enabled: () => c.canUngroup, run: () => c.ungroup() });
  add({ id: 'diagram.layers.pane', label: 'Capas', icon: 'layers', description: 'Muestra, oculta, bloquea y ordena las capas de la página.', checked: () => c.pane === 'layers', run: () => c.togglePane('layers') });
  add({ id: 'diagram.layer.add', label: 'Capa nueva', icon: 'layers', run: () => c.addLayerNamed() });
  add({ id: 'diagram.layer.assign', label: 'Pasar la selección a la capa activa', icon: 'layers', enabled: has, run: () => c.assignSelectionToLayer(c.basePage.activeLayer ?? c.layers[0]!.id) });

  // ---- mirror, links, data, pictures
  add({ id: 'diagram.flip.h', label: 'Reflejar horizontalmente', icon: 'flipH', description: 'Voltea la forma de izquierda a derecha; el texto no se refleja.', enabled: hasShapes, run: () => c.flip('h') });
  add({ id: 'diagram.flip.v', label: 'Reflejar verticalmente', icon: 'flipV', enabled: hasShapes, run: () => c.flip('v') });
  add({ id: 'diagram.link', label: 'Vínculo…', icon: 'link', shortcut: 'Ctrl+K', description: 'Une la forma a una dirección web o a otra página del diagrama. Ctrl+clic abre el vínculo.', enabled: hasShapes, run: () => ui.openDialog('link') });
  add({ id: 'diagram.link.remove', label: 'Quitar el vínculo', icon: 'trash', enabled: () => c.selectedShapes().some((s) => s.link), run: () => c.setLink(null) });
  add({ id: 'diagram.link.open', label: 'Abrir el vínculo', icon: 'link', enabled: () => !!c.selectedShapes()[0]?.link, run: () => { const s = c.selectedShapes()[0]; if (s) ui.openLink(s); } });
  add({ id: 'diagram.image.insert', label: 'Imagen…', icon: 'image', description: 'Inserta una imagen (PNG, JPEG, GIF, WebP o SVG) en la página.', run: () => ui.insertImage() });
  add({ id: 'diagram.image.clipboard', label: 'Imagen del portapapeles', icon: 'paste', description: 'Inserta la imagen que hay en el portapapeles del sistema.', run: () => ui.pictureFromClipboard() });
  add({ id: 'diagram.image.icons', label: 'Iconos…', icon: 'sparkles', description: 'Inserta un icono como imagen.', run: () => ui.pictureIcons() });
  add({ id: 'diagram.image.screenshot', label: 'Recorte de pantalla…', icon: 'image', description: 'Elige una pantalla, ventana o pestaña, marca la zona que quieres, anótala e insértala.', run: () => ui.pictureFromScreen() });
  // the picture tools (the reduced set): they work on the selected shapes that hold a picture and are not locked
  const pics = () => c.selectedShapes().filter((s) => s.image && !s.locked);
  add({ id: 'diagram.image.corrections', label: 'Opciones de corrección de imagen…', icon: 'contrast', description: 'Brillo, contraste y nitidez de la imagen; no la cambian: se pueden quitar con «Restablecer imagen».', enabled: () => pics().length > 0, run: () => ui.openDialog('pictureCorrections') });
  add({ id: 'diagram.image.color', label: 'Opciones de color de imagen…', icon: 'palette', description: 'Saturación, temperatura, transparencia y recolorear la imagen.', enabled: () => pics().length > 0, run: () => ui.openDialog('pictureColor') });
  add({ id: 'diagram.image.artistic', label: 'Opciones de efectos artísticos…', icon: 'sparkles', description: 'Efecto artístico de la imagen y su intensidad.', enabled: () => pics().length > 0, run: () => ui.openDialog('pictureArtistic') });
  add({ id: 'diagram.image.removeBg', label: 'Quitar fondo…', icon: 'eraser', description: 'Quita el fondo de la imagen; puede marcar las áreas que se mantienen o se quitan.', enabled: () => pics().length > 0, run: () => ui.openDialog('removeBg') });
  add({ id: 'diagram.image.alt', label: 'Texto alternativo…', icon: 'image', description: 'Descripción de la imagen para los lectores de pantalla; también va en el SVG.', enabled: () => pics().length > 0, run: () => ui.openDialog('imageAlt') });
  add({ id: 'diagram.image.reset', label: 'Restablecer imagen', icon: 'eraser', description: 'Vuelve a la imagen original: quita los ajustes, los efectos, el fondo quitado y el recorte.', enabled: () => pics().some((s) => s.image!.orig), run: () => void resetPicture(c) });
  for (const [fit, label] of [['contain', 'Ajustar la imagen a la forma'], ['cover', 'Rellenar la forma con la imagen'], ['stretch', 'Estirar la imagen']] as const) {
    add({ id: `diagram.image.${fit}`, label, icon: 'image', enabled: () => c.selectedShapes().some((s) => s.image), checked: () => c.selectedShapes()[0]?.image?.fit === fit, run: () => c.setImageFit(fit) });
  }
  // ---- comments
  const hasThreads = () => c.basePage.threads?.length;
  add({ id: 'diagram.comment.new', label: 'Nuevo comentario', icon: 'commentAdd', description: 'Añade un comentario a la forma seleccionada (o a la página si no hay ninguna).', enabled: () => !c.editing, run: () => c.newComment() });
  add({ id: 'diagram.comment.delete', label: 'Eliminar comentario', icon: 'trash', enabled: () => !!c.selComment && !!hasThreads(), run: () => { const id = c.selComment; if (id) { c.changeThreads((l) => l.filter((q) => q.id !== id)); c.selComment = null; c.touch(); } } });
  add({ id: 'diagram.comment.prev', label: 'Comentario anterior', icon: 'prev', enabled: () => !!hasThreads(), run: () => { const n = neighbor(c.threadList(), c.selComment, -1); if (n) { c.selComment = n.id; if (n.anchor.shape) c.setSelection([n.anchor.shape]); c.pane = 'comments'; c.touch(); } } });
  add({ id: 'diagram.comment.next', label: 'Comentario siguiente', icon: 'next', enabled: () => !!hasThreads(), run: () => { const n = neighbor(c.threadList(), c.selComment, 1); if (n) { c.selComment = n.id; if (n.anchor.shape) c.setSelection([n.anchor.shape]); c.pane = 'comments'; c.touch(); } } });
  add({ id: 'diagram.comment.pane', label: 'Mostrar comentarios', icon: 'comment', checked: () => c.pane === 'comments', run: () => c.togglePane('comments') });
  add({ id: 'diagram.data.pane', label: 'Datos de forma', icon: 'table', description: 'Muestra y edita los datos de la forma seleccionada. En el texto de una forma, {{nombre}} se sustituye por el dato de ese nombre.', checked: () => c.pane === 'data', run: () => c.togglePane('data') });
  add({ id: 'diagram.data.show', label: 'Mostrar los datos bajo la forma', icon: 'text', enabled: () => c.selectedShapes().some((s) => s.data?.length), checked: () => !!c.selectedShapes()[0]?.showData, run: () => c.setShowData(!c.selectedShapes()[0]?.showData) });
  add({ id: 'diagram.data.export', label: 'Exportar los datos de las formas (CSV)…', icon: 'exportFile', run: () => void ui.exportData() });
  add({ id: 'diagram.data.new', label: 'Diagrama desde datos…', icon: 'table', description: 'Dibuja un organigrama, un diagrama de flujo o una forma por fila a partir de un libro de Excel o un CSV.', run: () => ui.openDialog('dataNew') });
  add({ id: 'diagram.data.attach', label: 'Vincular datos a las formas…', icon: 'link', description: 'Añade a las formas de la página los datos de la fila que se llame como ellas.', enabled: () => c.basePage.shapes.length > 0, run: () => ui.openDialog('dataAttach') });
  add({ id: 'diagram.data.update', label: 'Actualizar desde el archivo…', icon: 'redo', description: 'Vuelve a leer el archivo de esta página y pone el dibujo al día.', enabled: () => !!c.basePage.dataLink, run: () => ui.openDialog('dataUpdate') });
  add({ id: 'diagram.data.graphics', label: 'Gráficos de datos…', icon: 'palette', description: 'Muestra los datos de las formas como textos, barras, iconos o colores.', checked: () => !!c.basePage.graphics?.length, run: () => ui.openDialog('dataGraphics') });
  add({ id: 'diagram.data.report', label: 'Informe de formas…', icon: 'table', description: 'Lista y cuenta las formas con sus datos, para Excel, CSV o la propia página.', run: () => ui.openDialog('report') });
  add({ id: 'diagram.check', label: 'Comprobar el diagrama', icon: 'spell', description: 'Busca conectores sueltos y errores de diagramas de flujo, BPMN y carriles.', checked: () => c.pane === 'check', run: () => c.togglePane('check') });

  // ---- insert
  for (const s of STENCILS) add({ id: `diagram.add.${s.id}`, label: s.name, icon: 'shapes', run: () => void c.addStencil(s.id) });

  // ---- pages
  add({ id: 'diagram.page.new', label: 'Página nueva', icon: 'pageNew', run: () => c.newPage() });
  add({ id: 'diagram.page.duplicate', label: 'Duplicar página', icon: 'copy', run: () => c.duplicateCurrentPage() });
  add({
    id: 'diagram.page.delete',
    label: 'Eliminar página',
    icon: 'trash',
    enabled: () => c.diagram.pages.length > 1,
    run: () => {
      if (window.confirm('¿Eliminar esta página y todo su contenido?')) c.deleteCurrentPage();
    },
  });
  add({ id: 'diagram.page.rename', label: 'Cambiar nombre de la página…', icon: 'text', run: () => ui.openDialog('rename') });
  add({ id: 'diagram.page.left', label: 'Mover página a la izquierda', icon: 'moveUp', enabled: () => c.diagram.pages[0]?.id !== c.pageId, run: () => c.moveCurrentPage(-1) });
  add({ id: 'diagram.page.right', label: 'Mover página a la derecha', icon: 'moveDown', enabled: () => c.diagram.pages[c.diagram.pages.length - 1]?.id !== c.pageId, run: () => c.moveCurrentPage(1) });
  add({ id: 'diagram.page.setup', label: 'Configurar página…', icon: 'settings', run: () => ui.openDialog('page') });
  add({ id: 'diagram.page.landscape', label: 'Orientación horizontal', icon: 'landscape', checked: () => c.basePage.width >= c.basePage.height, run: () => { const p = c.basePage; if (p.width < p.height) c.setPageProps({ width: p.height, height: p.width }); } });
  add({ id: 'diagram.page.portrait', label: 'Orientación vertical', icon: 'portrait', checked: () => c.basePage.width < c.basePage.height, run: () => { const p = c.basePage; if (p.width >= p.height) c.setPageProps({ width: p.height, height: p.width }); } });

  // ---- view
  add({ id: 'diagram.rulers.show', label: 'Mostrar reglas', icon: 'ruler', description: 'Arrastra desde una regla para poner una guía.', checked: () => c.options.rulers, run: () => c.setOption('rulers', !c.options.rulers) });
  add({ id: 'diagram.guides.show', label: 'Guías', icon: 'guides', description: 'Arrastra desde una regla para poner una guía.', checked: () => c.options.guides, run: () => c.setOption('guides', !c.options.guides) });
  add({ id: 'diagram.guides.clear', label: 'Quitar todas las guías', icon: 'trash', enabled: () => !!c.basePage.guides?.length, run: () => c.clearGuides() });
  add({ id: 'diagram.snap.smart', label: 'Guías inteligentes', icon: 'magnet', description: 'Al mover una forma, la alinea con las demás y con espacios iguales (Alt lo ignora).', checked: () => c.options.smartGuides, run: () => c.setOption('smartGuides', !c.options.smartGuides) });
  add({ id: 'diagram.autoconnect', label: 'Conexión automática', icon: 'connector', description: 'Al pasar sobre una forma muestra flechas para conectarla con la siguiente.', checked: () => c.options.autoConnect, run: () => c.setOption('autoConnect', !c.options.autoConnect) });
  add({ id: 'diagram.size.pane', label: 'Tamaño y posición', icon: 'size', description: 'Muestra y cambia la posición, el tamaño y el ángulo de lo seleccionado.', checked: () => c.pane === 'size', run: () => c.togglePane('size') });
  add({ id: 'diagram.grid.show', label: 'Mostrar cuadrícula', icon: 'grid', checked: () => c.showGrid, run: () => { c.showGrid = !c.showGrid; c.touch(); } });
  add({ id: 'diagram.grid.snap', label: 'Ajustar a la cuadrícula', icon: 'magnet', checked: () => c.snapToGrid, run: () => { c.snapToGrid = !c.snapToGrid; c.touch(); } });
  add({ id: 'diagram.fit', label: 'Ajustar a la ventana', icon: 'zoomIn', shortcut: 'Ctrl+Shift+H', run: () => ui.fitPage() });
  defs.push(...ocrCommands(ui));
  return defs;
}
