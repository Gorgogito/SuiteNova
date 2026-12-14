// Los dos juegos de atajos de Writer: los internacionales (Word en inglés) y los de Word en español, que se eligen en
// «Atajos de teclado». Los de Word en español se midieron con `Application.FindKey` en Word 16; los internacionales son
// los de Word en inglés (sin medir: en este equipo no hay un Word en inglés).
import type { CommandDef } from '@suitenova/core-ui';

export type ShortcutScheme = 'intl' | 'es';

const KEY = 'nova.writer.shortcuts';
const listeners = new Set<() => void>();

function stored(): ShortcutScheme {
  try {
    return localStorage.getItem(KEY) === 'es' ? 'es' : 'intl';
  } catch {
    return 'intl';
  }
}

let current: ShortcutScheme | null = null;

export const shortcutScheme = (): ShortcutScheme => (current ??= stored());

export function setShortcutScheme(scheme: ShortcutScheme): void {
  current = scheme;
  try {
    localStorage.setItem(KEY, scheme);
  } catch {
    // sin almacenamiento, vale para esta sesión
  }
  listeners.forEach((l) => l());
}

export function subscribeShortcutScheme(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

type Keys = string | string[] | null;

/** Command id → [internacional, Word en español]. `null`: sin atajo en ese juego. */
export const SHORTCUT_TABLE: Record<string, [Keys, Keys]> = {
  'writer.new': ['Ctrl+N', 'Ctrl+U'],
  'writer.open': [['Ctrl+O', 'Ctrl+F12'], ['Ctrl+A', 'Ctrl+F12']],
  'writer.save': [['Ctrl+S', 'Shift+F12'], ['Ctrl+G', 'Shift+F12']],
  'writer.saveAs': [['F12', 'Ctrl+Shift+S'], 'F12'],
  'writer.print': [['Ctrl+P', 'Ctrl+F2'], ['Ctrl+P', 'Ctrl+F2']],
  'writer.undo': ['Ctrl+Z', 'Ctrl+Z'],
  'writer.redo': [['Ctrl+Y', 'Ctrl+Shift+Z'], 'Ctrl+Y'],
  // Ctrl+A no se enlaza: es del editor o del cuadro en que se escriba (el de ecuaciones, por ejemplo)
  'writer.selectAll': [null, 'Ctrl+E'],
  'writer.pasteText': ['Ctrl+Shift+V', 'Ctrl+Shift+V'],
  'writer.find': ['Ctrl+F', 'Ctrl+B'],
  'writer.replace': ['Ctrl+H', 'Ctrl+L'],
  'writer.goTo': [['Ctrl+G', 'F5'], ['Ctrl+I', 'F5']],

  'writer.bold': ['Ctrl+B', 'Ctrl+N'],
  'writer.italic': ['Ctrl+I', 'Ctrl+K'],
  'writer.underline': ['Ctrl+U', 'Ctrl+S'],
  'writer.doubleUnderline': ['Ctrl+Shift+D', 'Ctrl+Shift+D'],
  'writer.strike': [null, null],
  'writer.superscript': ['Ctrl+Shift++', 'Ctrl+Shift++'],
  'writer.subscript': ['Ctrl+=', 'Ctrl+Shift+0'],
  'writer.smallCaps': ['Ctrl+Shift+K', 'Ctrl+Shift+L'],
  'writer.allCaps': ['Ctrl+Shift+A', 'Ctrl+Shift+U'],
  'writer.case.upper': [null, null],
  'writer.case.cycle': ['Shift+F3', 'Shift+F3'],
  'writer.fontDialog': ['Ctrl+D', 'Ctrl+M'],
  'writer.clearFormat': ['Ctrl+Space', 'Ctrl+Space'],

  'writer.alignLeft': ['Ctrl+L', 'Ctrl+Q'],
  'writer.alignCenter': ['Ctrl+E', 'Ctrl+T'],
  'writer.alignRight': ['Ctrl+R', 'Ctrl+D'],
  'writer.alignJustify': ['Ctrl+J', 'Ctrl+J'],
  'writer.indentMore': ['Ctrl+M', 'Ctrl+H'],
  'writer.indentLess': ['Ctrl+Shift+M', 'Ctrl+Shift+R'],
  'writer.indent.hanging': ['Ctrl+T', 'Ctrl+F'],
  'writer.indent.unhang': ['Ctrl+Shift+T', 'Ctrl+Shift+H'],
  'writer.para.reset': ['Ctrl+Q', 'Ctrl+W'],
  'writer.bullets': ['Ctrl+Shift+L', 'Ctrl+Shift+I'],
  'writer.lineHeight.1': ['Ctrl+1', 'Ctrl+1'],
  'writer.lineHeight.2': ['Ctrl+2', 'Ctrl+2'],
  'writer.lineHeight.1.5': ['Ctrl+5', 'Ctrl+5'],

  'writer.heading.0': ['Ctrl+Shift+N', 'Ctrl+Shift+A'],
  'writer.heading.1': ['Ctrl+Alt+1', 'Ctrl+Shift+1'],
  'writer.heading.2': ['Ctrl+Alt+2', 'Ctrl+Alt+2'],
  'writer.heading.3': ['Ctrl+Alt+3', 'Ctrl+Shift+3'],

  'writer.link': ['Ctrl+K', 'Ctrl+Alt+K'],
  'writer.comment.new': ['Ctrl+Alt+M', 'Ctrl+Alt+A'],
  'writer.track.toggle': ['Ctrl+Shift+E', 'Ctrl+Shift+E'],
  'writer.note.footnote': ['Ctrl+Alt+F', 'Ctrl+Alt+O'],
  'writer.note.endnote': ['Ctrl+Alt+D', 'Ctrl+Alt+L'],
  'writer.review.wordCount': ['Ctrl+Shift+G', 'Ctrl+Shift+G'],
  'writer.view.print': ['Ctrl+Alt+P', 'Ctrl+Alt+D'],
  'writer.view.outline': ['Ctrl+Alt+O', null],
  'writer.view.draft': ['Ctrl+Alt+N', 'Ctrl+Alt+N'],

  'writer.insert.date': ['Alt+Shift+D', 'Alt+Shift+F'],
  'writer.insert.time': ['Alt+Shift+T', 'Alt+Shift+H'],
  'writer.field.page': ['Alt+Shift+P', 'Alt+Shift+P'],
  'writer.field.codes': ['Alt+F9', 'Alt+F9'],

  'writer.outline.promote': ['Alt+Shift+Left', 'Alt+Shift+Left'],
  'writer.outline.demote': ['Alt+Shift+Right', 'Alt+Shift+Right'],
  'writer.outline.up': ['Alt+Shift+Up', 'Alt+Shift+Up'],
  'writer.outline.down': ['Alt+Shift+Down', 'Alt+Shift+Down'],
};

/** Pone a cada comando el atajo del juego elegido; los que no están en la tabla conservan el suyo. */
export function applyShortcuts(defs: CommandDef[], scheme: ShortcutScheme = shortcutScheme()): CommandDef[] {
  const column = scheme === 'es' ? 1 : 0;
  return defs.map((d) => {
    const row = SHORTCUT_TABLE[d.id];
    if (!row) return d;
    const next: CommandDef = { ...d };
    const keys = row[column];
    if (keys === null) delete next.shortcut;
    else next.shortcut = keys;
    // «Seleccionar todo» y compañía ya no son solo una pista: el atajo está enlazado
    if (keys !== null) delete next.hint;
    // en Word en español Ctrl+A abre: en un cuadro de texto sigue siendo «seleccionar todo» (el editor lo trata aparte)
    if (scheme === 'es' && d.id === 'writer.open') next.yieldsToTyping = true;
    return next;
  });
}
