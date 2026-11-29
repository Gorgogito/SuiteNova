import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import nspell from 'nspell';
import { addShape, insertIntoConnector, newConnector, newDiagram, addConnector, type Font } from '@suitenova/diagram-core';
import { TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { DocSpellEngine } from '../spell/engine';
import { getReviewOptions } from '../spell/options';
import { DiagramCtl } from './ctl';
import { misspelled } from './spelling';
import { docFrom, newParagraph, plainSlice, setStyle, styleAt, textFrom, textState, toggleBullets, type TextStyle } from './text-pm';

const base: TextStyle = { bold: false, italic: false, underline: false, color: '#000000', size: 13, family: 'Segoe UI' };

const state = (text: string, spans: Parameters<typeof docFrom>[1] = [], bullets: number[] = []): EditorState => textState(docFrom(text, spans, bullets), { base: () => base, lang: () => 'es', done: () => undefined });
const select = (s: EditorState, from: number, to = from): EditorState => s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)));
const run = (s: EditorState, command: Command): EditorState => {
  let next = s;
  command(s, (tr) => (next = s.apply(tr)));
  return next;
};

describe('the text of a shape in its editor', () => {
  it('goes in and comes out with its formats and bullets', () => {
    const spans = [{ from: 0, to: 6, bold: true, size: 20 }, { from: 14, to: 17, color: '#c00000', underline: true }];
    const out = textFrom(docFrom('Título\nuno\ndos y más\n', spans, [1, 2]), base);
    expect(out).toEqual({ text: 'Título\nuno\ndos y más\n', spans: [{ from: 0, to: 6, bold: true, size: 20 }, { from: 14, to: 17, underline: true, color: '#c00000' }], bullets: [1, 2], font: {} });
  });

  it('keeps a part that lacks what the shape has', () => {
    const bold = { ...base, bold: true };
    const out = textFrom(docFrom('una dos', [{ from: 4, to: 7, bold: false }], []), bold);
    expect(out.spans).toEqual([{ from: 4, to: 7, bold: false }]);
    expect(out.font).toEqual({});
  });

  it('gives to the shape what all of its letters share, also across lines', () => {
    const all = state('uno\ndos');
    const s = run(select(all, 1, all.doc.content.size - 1), setStyle({ bold: true, size: 18 }));
    expect(textFrom(s.doc, base)).toEqual({ text: 'uno\ndos', spans: [], bullets: [], font: { bold: true, size: 18 } });
  });

  it('formats the selected letters, and what is typed next when none are', () => {
    let s = run(select(state('hola mundo'), 6, 11), setStyle({ italic: true }));
    expect(textFrom(s.doc, base).spans).toEqual([{ from: 5, to: 10, italic: true }]);
    expect(styleAt(s, base).italic).toBe(true);
    expect(styleAt(select(s, 1, 11), base).italic).toBe(false);
    s = run(select(s, 11), setStyle({ italic: false, color: '#0070c0' }));
    s = s.apply(s.tr.insertText('!'));
    expect(textFrom(s.doc, base).spans).toEqual([{ from: 5, to: 10, italic: true }, { from: 10, to: 11, color: '#0070c0' }]);
  });

  it('puts bullets on the touched paragraphs and ends a list on an empty one', () => {
    let s = run(select(state('a\nb\nc'), 4, 7), toggleBullets);
    expect(textFrom(s.doc, base).bullets).toEqual([1, 2]);
    s = run(select(s, 8), newParagraph);
    expect(textFrom(s.doc, base)).toMatchObject({ text: 'a\nb\nc\n', bullets: [1, 2, 3] });
    s = run(s, newParagraph);
    expect(textFrom(s.doc, base)).toMatchObject({ text: 'a\nb\nc\n', bullets: [1, 2] });
  });

  it('keeps the empty lines of text pasted from elsewhere', () => {
    const s = state('');
    const next = s.apply(s.tr.replaceSelection(plainSlice('uno\r\n\r\ndos')));
    expect(textFrom(next.doc, base).text).toBe('uno\n\ndos');
  });
});

describe('connectors and shapes in the app', () => {
  it('makes new connectors go around shapes and toggles it on the selected ones', () => {
    const ctl = new DiagramCtl();
    const a = ctl.addStencil('rect', { x: 100, y: 100 });
    const b = ctl.addStencil('rect', { x: 500, y: 100 });
    ctl.addConnectorBetween({ shape: a.id, port: 1 }, { shape: b.id, port: 3 });
    const id = ctl.selConnectors[0]!;
    expect(ctl.basePage.connectors[0]!.avoid).toBe(true);
    expect(ctl.avoiding).toBe(true);
    ctl.edit((p) => ({ ...p, connectors: p.connectors.map((c) => ({ ...c, bends: [{ x: 300, y: 250 }], labelOffset: { x: 5, y: 5 } })) }));
    ctl.setSelection([], [id]);
    ctl.resetRoute();
    ctl.centerLabel();
    expect(ctl.basePage.connectors[0]!.bends).toBeUndefined();
    expect(ctl.basePage.connectors[0]!.labelOffset).toBeUndefined();
    ctl.toggleAvoid();
    expect(ctl.basePage.connectors[0]!.avoid).toBeUndefined();
    ctl.clearSelection();
    ctl.toggleAvoid();
    expect(ctl.avoiding).toBe(false);
    ctl.toggleJumps();
    expect(ctl.basePage.jumps).toBe(false);
    ctl.toggleJumps();
    expect('jumps' in ctl.basePage).toBe(false);
  });

  it('takes turns made by hand along with both shapes, and splits a connector in one step', () => {
    const ctl = new DiagramCtl();
    const a = ctl.addStencil('rect', { x: 100, y: 100 });
    const b = ctl.addStencil('rect', { x: 500, y: 100 });
    ctl.addConnectorBetween({ shape: a.id, port: 2 }, { shape: b.id, port: 2 });
    ctl.edit((p) => ({ ...p, connectors: p.connectors.map((c) => ({ ...c, bends: [{ x: 100, y: 250 }, { x: 500, y: 250 }] })) }));
    ctl.setSelection([a.id, b.id], []);
    ctl.nudge(10, 20);
    expect(ctl.basePage.connectors[0]!.bends).toEqual([{ x: 110, y: 270 }, { x: 510, y: 270 }]);
    const before = ctl.basePage.connectors[0]!.id;
    const c = ctl.addStencil('rect', { x: 300, y: 270 }, before);
    expect(ctl.basePage.connectors.map((k) => [(k.from as { shape: string }).shape, (k.to as { shape: string }).shape])).toEqual([[a.id, c.id], [c.id, b.id]]);
    ctl.undo();
    expect(ctl.basePage.connectors).toHaveLength(1);
    expect(ctl.basePage.shapes).toHaveLength(2);
    expect(insertIntoConnector(ctl.basePage, before, a.id)).toBeNull();
  });

  it('puts bullets on whole shapes and keeps formats when a macro or a search rewrites a text', () => {
    const ctl = new DiagramCtl();
    const a = ctl.addStencil('rect', { x: 100, y: 100 });
    ctl.setWritten(a.id, { text: 'uno\ndos', spans: [{ from: 4, to: 7, bold: true }], bullets: [], font: {} as Partial<Font> });
    ctl.setSelection([a.id]);
    expect(ctl.bulleted).toBe(false);
    ctl.toggleBullets();
    expect(ctl.basePage.shapes[0]!.bullets).toEqual([0, 1]);
    expect(ctl.bulleted).toBe(true);
    ctl.rewriteTexts([{ place: { pageId: ctl.pageId, pageName: '', id: a.id, kind: 'shape', text: 'uno\ndos' }, from: 0, to: 3, text: 'primero' }], (t, f) => t.slice(0, f.from) + f.text + t.slice(f.to));
    expect(ctl.basePage.shapes[0]!.text).toBe('primero\ndos');
    expect(ctl.basePage.shapes[0]!.spans).toEqual([{ from: 8, to: 11, bold: true }]);
    ctl.toggleBullets();
    expect(ctl.basePage.shapes[0]!.bullets).toBeUndefined();
  });
});

describe('spelling of the whole diagram', () => {
  const dir = fileURLToPath(new URL('../../node_modules/dictionary-es/', import.meta.url));
  const es = new DocSpellEngine(nspell(fs.readFileSync(dir + 'index.aff', 'utf8'), fs.readFileSync(dir + 'index.dic', 'utf8')));

  it('finds wrong words in shapes and lines of every page, and leaves data names alone', () => {
    const one = addShape(newDiagram().pages[0]!, 'rect', 100, 100, { text: 'Pedido recivido de {{clientte}}' });
    const two = addShape(one.page, 'rect', 400, 100, { text: 'Correcto', locked: true });
    const page = addConnector(two.page, newConnector({ shape: one.shape.id, port: 'auto' }, { shape: two.shape.id, port: 'auto' }, { text: 'enviadp' }));
    const d = { ...newDiagram(), pages: [page] };
    const found = misspelled(d, { lang: 'es', options: getReviewOptions(), engineFor: () => es, onMissing: () => undefined });
    expect(found.map((f) => [f.kind, f.issue.text, f.text.slice(f.issue.from, f.issue.to), f.changeable])).toEqual([
      ['shape', 'recivido', 'recivido', true],
      ['connector', 'enviadp', 'enviadp', true],
    ]);
  });
});
