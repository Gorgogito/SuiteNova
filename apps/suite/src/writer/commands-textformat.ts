// Comandos de formato de texto y párrafo: efectos de texto, bordes, tabulaciones, letra capital, conjuntos de estilos e inspector.
import type { CommandDef } from '@suitenova/core-ui';
import { bordersOf, dropCapMetrics, markTypes, styleById, textFxOf, type BorderSide, type DropCap, type ParaBorders, type Side } from '@suitenova/writer-core';
import type { Command, EditorState } from 'prosemirror-state';
import type { WriterUI } from './commands';
import { selectionParagraph, setMark, updateParagraphs } from './editing';
import { STYLE_SETS } from './style-sets';
import './messages-textformat';

/** The effects of the ribbon: what each one gives to the shared WordArt markup. */
export const TEXT_FX_PRESETS: { id: string; label: string; fx: Parameters<typeof textFxOf>[0] }[] = [
  { id: 'glowBlue', label: 'Resplandor azul', fx: { glow: { color: '#4472c4', alpha: 0.6, radius: 8 } } },
  { id: 'glowOrange', label: 'Resplandor naranja', fx: { glow: { color: '#ed7d31', alpha: 0.6, radius: 8 } } },
  { id: 'glowGold', label: 'Resplandor dorado', fx: { glow: { color: '#ffc000', alpha: 0.6, radius: 8 } } },
  { id: 'shadowSoft', label: 'Sombra difuminada', fx: { shadow: { color: '#000000', alpha: 0.4, blur: 4, dx: 2.83, dy: 2.83 } } },
  { id: 'reflection', label: 'Reflejo', fx: { reflection: { alpha: 0.5, size: 0.45, gap: 0 } } },
  { id: 'outlineBlue', label: 'Contorno azul', fx: { outline: { color: '#2f5496', width: 1 } } },
  { id: 'outlineRed', label: 'Contorno rojo', fx: { outline: { color: '#c00000', width: 1 } } },
  { id: 'gradient', label: 'Relleno degradado', fx: { fill: { type: 'gradient', angle: 90, stops: [{ pos: 0, color: '#4472c4' }, { pos: 1, color: '#c00000' }] } } },
];

const QUICK_BORDERS: { id: string; label: string; sides: Side[] }[] = [
  { id: 'bottom', label: 'Borde inferior', sides: ['bottom'] },
  { id: 'top', label: 'Borde superior', sides: ['top'] },
  { id: 'left', label: 'Borde izquierdo', sides: ['left'] },
  { id: 'right', label: 'Borde derecho', sides: ['right'] },
  { id: 'outside', label: 'Bordes externos', sides: ['top', 'left', 'bottom', 'right'] },
  { id: 'all', label: 'Todos los bordes', sides: ['top', 'left', 'bottom', 'right', 'between'] },
];

export const defaultLine = (side: Side): BorderSide => ({ style: 'single', width: 0.5, color: null, space: side === 'left' || side === 'right' ? 4 : 1 });

/** Adds the sides to the selected paragraphs, or takes them away when the first one already has them all. */
export function toggleBorders(sides: Side[]): Command {
  return (state, dispatch) => {
    const have = bordersOf(selectionParagraph(state)?.attrs.border) ?? {};
    const off = sides.every((s) => have[s]);
    return updateParagraphs((n) => {
      const b: ParaBorders = { ...(bordersOf(n.attrs.border) ?? {}) };
      for (const s of sides) {
        if (off) delete b[s];
        else b[s] ??= defaultLine(s);
      }
      return { border: Object.keys(b).length ? b : null };
    })(state, dispatch);
  };
}

/** Font, size and spacing of the letters of the paragraph, which is what decides how tall a dropped capital is. */
export function paragraphMetrics(ui: WriterUI, state: EditorState): { size: number; family: string; mult: number } {
  const c = ui.ctl;
  const p = selectionParagraph(state);
  const style = styleById(c.styles, p?.attrs.style);
  const first = p?.firstChild?.marks ?? [];
  const size = (first.find((m) => m.type === markTypes.fontSize)?.attrs.value as number | undefined) ?? style?.fontSize ?? c.defaults.fontSize;
  const family = (first.find((m) => m.type === markTypes.fontFamily)?.attrs.value as string | undefined) ?? style?.fontFamily ?? c.defaults.fontFamily;
  const mult = p && p.attrs.lineHeight && !p.attrs.lineRule ? (p.attrs.lineHeight as number) : (style?.lineHeight ?? c.defaults.lineHeight);
  return { size, family, mult };
}

/** A dropped capital of the current paragraph (or none). */
export function setDropCap(ui: WriterUI, type: DropCap['type'] | null, lines = 3, space = 0, font: string | null = null): Command {
  return (state, dispatch) => {
    const p = selectionParagraph(state);
    if (!p || (type && !p.textContent.trim())) return false;
    const m = paragraphMetrics(ui, state);
    const cap: DropCap | null = type ? { type, lines, space, chars: (p.attrs.dropCap as DropCap | null)?.chars ?? 1, font, ...dropCapMetrics(lines, m.size, font ?? m.family, m.mult) } : null;
    return updateParagraphs((n) => (n === p ? { dropCap: cap, indentFirst: cap ? 0 : n.attrs.indentFirst } : {}))(state, dispatch);
  };
}

export function textFormatCommands(ui: WriterUI): CommandDef[] {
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
  const para = () => (c.state ? selectionParagraph(c.state) : null);

  for (const p of TEXT_FX_PRESETS) {
    add({ id: `writer.textfx.${p.id}`, label: p.label, icon: 'sparkles', enabled: ready, run: () => { const fx = textFxOf(p.fx, c.theme); if (fx) exec(setMark(markTypes.textfx!, { ...fx })); } });
  }
  add({ id: 'writer.textfx.clear', label: 'Quitar efectos de texto', icon: 'eraser', enabled: ready, run: () => { for (const name of ['textfx', 'shadow', 'outline', 'emboss', 'imprint']) exec(setMark(markTypes[name]!, null)); } });

  for (const b of QUICK_BORDERS) add({ id: `writer.borders.${b.id}`, label: b.label, icon: 'borders', enabled: ready, checked: () => b.sides.every((s) => !!bordersOf(para()?.attrs.border)?.[s]), run: () => exec(toggleBorders(b.sides)) });
  add({ id: 'writer.borders.none', label: 'Sin borde', icon: 'borders', enabled: ready, run: () => exec(updateParagraphs({ border: null })) });
  add({ id: 'writer.bordersDialog', label: 'Bordes y sombreado…', icon: 'borders', description: 'Línea, color, grosor y lados del borde del párrafo o del texto, y su relleno o trama.', enabled: ready, run: () => ui.openDialog('borders') });
  add({ id: 'writer.tabsDialog', label: 'Tabulaciones…', icon: 'ruler', description: 'Posiciones de tabulación del párrafo, su alineación y su relleno.', enabled: ready, run: () => ui.openDialog('tabs') });

  const cap = () => (para()?.attrs.dropCap as DropCap | null | undefined) ?? null;
  add({ id: 'writer.dropCap.none', label: 'Sin letra capital', icon: 'dropCap', enabled: ready, checked: () => !cap(), run: () => exec(setDropCap(ui, null)) });
  add({ id: 'writer.dropCap.drop', label: 'En el texto', icon: 'dropCap', enabled: ready, checked: () => cap()?.type === 'drop', run: () => exec(setDropCap(ui, 'drop')) });
  add({ id: 'writer.dropCap.margin', label: 'En el margen', icon: 'dropCap', enabled: ready, checked: () => cap()?.type === 'margin', run: () => exec(setDropCap(ui, 'margin')) });
  add({ id: 'writer.dropCap.options', label: 'Opciones de letra capital…', icon: 'settings', enabled: ready, run: () => ui.openDialog('dropCap') });

  for (const s of STYLE_SETS) add({ id: `writer.styleSet.${s.id}`, label: s.label, icon: 'palette', enabled: ready, run: () => { c.applyStyleSet(s); c.view?.focus(); } });

  add({ id: 'writer.styleInspector', label: 'Inspector de estilos', icon: 'info', description: 'Muestra el estilo del párrafo y del texto, y el formato puesto encima de ellos.', enabled: ready, checked: () => c.styleInspector, run: () => { c.styleInspector = !c.styleInspector; c.touch(); } });
  return defs;
}
