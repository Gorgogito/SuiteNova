import type { CommandDef } from '@suitenova/core-ui';
import type { CalcUI } from './commands';
import './messages-formulas';

/** Commands of the Formulas tab: calculation options, auditing, evaluation, watch window, reference style. */
export function formulaCommands(ui: CalcUI): CommandDef[] {
  const d = ui.doc;
  const cmds: CommandDef[] = [];
  const add = (c: CommandDef) => cmds.push(c);

  const setMode = (mode: 'auto' | 'manual') => {
    d.wb.calc = { ...d.wb.calc, mode };
    d.dirty = true;
    if (mode === 'auto') d.wb.recalcAll();
    else d.touch();
  };
  add({ id: 'calc.calcAuto', label: 'Automático', icon: 'calculator', description: 'Las fórmulas se vuelven a calcular al cambiar una celda de la que dependen.', checked: () => d.wb.calc.mode !== 'manual', run: () => setMode('auto') });
  add({ id: 'calc.calcManual', label: 'Manual', icon: 'calculator', description: 'Las fórmulas solo se vuelven a calcular al pulsar F9 (Calcular ahora).', checked: () => d.wb.calc.mode === 'manual', run: () => setMode('manual') });
  add({ id: 'calc.calcSheet', label: 'Calcular hoja', icon: 'calculator', shortcut: 'Shift+F9', description: 'Vuelve a calcular las fórmulas de la hoja activa.', run: () => d.wb.recalcSheet(d.activeSheetId) });
  add({ id: 'calc.calcOptions', label: 'Opciones de cálculo…', icon: 'calculator', description: 'Modo de cálculo y referencias circulares con iteración.', run: () => ui.openDialog('calcOptions') });
  // ---- auditing
  const note = (m: string | null) => {
    if (m) d.setNotice(m);
  };
  add({ id: 'calc.tracePrecedents', label: 'Rastrear precedentes', icon: 'fx', description: 'Dibuja flechas desde las celdas que usa la fórmula de la celda activa. Cada pulsación añade un nivel.', run: () => note(d.trace('prec')) });
  add({ id: 'calc.traceDependents', label: 'Rastrear dependientes', icon: 'fx', description: 'Dibuja flechas hasta las fórmulas que usan la celda activa. Cada pulsación añade un nivel.', run: () => note(d.trace('dep')) });
  add({ id: 'calc.removeArrows', label: 'Quitar flechas', icon: 'fx', description: 'Quita las flechas de rastreo de la hoja.', enabled: () => d.traceRoots.length > 0, run: () => d.removeArrows() });
  add({ id: 'calc.traceError', label: 'Rastrear error', icon: 'fx', description: 'Dibuja flechas hasta las celdas que producen el error de la celda activa.', run: () => note(d.traceError()) });
  add({ id: 'calc.errorCheck', label: 'Comprobación de errores…', icon: 'check', description: 'Recorre los errores de la hoja: de fórmula, números como texto, fórmulas incoherentes y más.', run: () => ui.openDialog('errorCheck') });
  add({ id: 'calc.errorOptions', label: 'Opciones de comprobación de errores…', icon: 'check', description: 'Qué reglas marcan una celda con un triángulo verde y restablecer los errores omitidos.', run: () => ui.openDialog('errorOptions') });
  add({ id: 'calc.errorCheckBackground', label: 'Marcar errores de fórmula', icon: 'check', description: 'Muestra un triángulo verde en las celdas que incumplen una regla de comprobación.', checked: () => d.errorChecking, run: () => { d.errorChecking = !d.errorChecking; d.touch(); } });
  add({ id: 'calc.evaluate', label: 'Evaluar fórmula…', icon: 'fx', description: 'Evalúa la fórmula de la celda activa paso a paso.', run: () => ui.openDialog('evaluate') });
  add({ id: 'calc.watchWindow', label: 'Ventana Inspección', icon: 'eye', description: 'Sigue el valor de unas celdas desde cualquier hoja.', checked: () => d.watchOpen, run: () => { d.watchOpen = !d.watchOpen; d.touch(); } });
  add({ id: 'calc.r1c1', label: 'Estilo de referencia F1C1', icon: 'fx', description: 'Muestra y escribe las referencias como F1C1 (fila y columna con números) en lugar de A1.', checked: () => d.r1c1, run: () => { d.wb.calc = { ...d.wb.calc, r1c1: !d.wb.calc.r1c1 }; d.dirty = true; d.touch(); } });
  return cmds;
}
