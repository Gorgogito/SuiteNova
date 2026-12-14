import { parseShortcut } from '@suitenova/core-ui';
import { docFromText } from '@suitenova/writer-core';
import { describe, expect, it } from 'vitest';
import { writerCommands, type WriterUI } from './commands';
import { WriterCtl } from './doc';
import { nextCase } from './format-tools';
import { applyShortcuts, SHORTCUT_TABLE } from './shortcuts';
import { EditorState, TextSelection } from 'prosemirror-state';

const defs = () => writerCommands({ ctl: new WriterCtl() } as unknown as WriterUI);
const keysOf = (s: string | string[] | undefined) => (s ? (Array.isArray(s) ? s : [s]) : []);

describe('atajos de Writer', () => {
  it('cada entrada de la tabla es un comando que existe', () => {
    const ids = new Set(defs().map((d) => d.id));
    expect(Object.keys(SHORTCUT_TABLE).filter((id) => !ids.has(id))).toEqual([]);
  });

  it.each(['intl', 'es'] as const)('en el juego %s ninguna combinación hace dos cosas', (scheme) => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const d of applyShortcuts(defs(), scheme)) {
      for (const k of keysOf(d.shortcut)) {
        const p = parseShortcut(k);
        const id = `${p.ctrl}${p.shift}${p.alt}${p.key}`;
        if (seen.has(id)) clashes.push(`${k}: ${seen.get(id)} y ${d.id}`);
        seen.set(id, d.id);
      }
    }
    expect(clashes).toEqual([]);
  });

  it('el juego de Word en español cambia negrita, guardar y buscar', () => {
    const es = new Map(applyShortcuts(defs(), 'es').map((d) => [d.id, keysOf(d.shortcut)]));
    expect(es.get('writer.bold')).toEqual(['Ctrl+N']);
    expect(es.get('writer.save')).toContain('Ctrl+G');
    expect(es.get('writer.find')).toEqual(['Ctrl+B']);
    expect(es.get('writer.strike')).toEqual([]);
  });

  it('Mayús+F3 da vueltas entre mayúsculas, minúsculas y título', () => {
    const at = (text: string) => {
      const doc = docFromText(text);
      const state = EditorState.create({ doc });
      return nextCase(state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc))));
    };
    expect(at('hola mundo')).toBe('title');
    expect(at('HOLA')).toBe('lower');
    expect(at('Hola Mundo')).toBe('upper');
  });
});
