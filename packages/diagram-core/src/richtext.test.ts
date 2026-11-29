import { describe, expect, it } from 'vitest';
import {
  addShape, applyLook, compartmentRanges, fontShapes, lookOf, newDiagram, newPage, normalizeSpans, pageToSvg, parseDiagram, resolveRich, segments, serializeDiagram, shapeRender,
  shiftBullets, shiftSpans, updateShapes, type Page, type Shape,
} from './index';

const one = (over: Partial<Shape>, stencil = 'process') => {
  const r = addShape({ ...newPage(), grid: 0 }, stencil, 300, 300, { w: 200, h: 120, ...over });
  return { page: r.page, shape: r.shape };
};

describe('spans', () => {
  it('are kept in order, inside the text, joined and with the later one winning', () => {
    expect(normalizeSpans(10, [{ from: 6, to: 20, bold: true }, { from: 0, to: 3, bold: true }, { from: 3, to: 5, bold: true }, { from: 4, to: 8, bold: false, italic: true }, { from: 2, to: 2, italic: true }])).toEqual([
      { from: 0, to: 4, bold: true },
      { from: 4, to: 8, bold: false, italic: true },
      { from: 8, to: 10, bold: true },
    ]);
    expect(segments(6, [{ from: 2, to: 4, size: 20 }])).toEqual([{ from: 0, to: 2, style: {} }, { from: 2, to: 4, style: { size: 20 } }, { from: 4, to: 6, style: {} }]);
  });

  it('follow what is typed before, inside and after them', () => {
    const bold = [{ from: 5, to: 10, bold: true }]; // "Hola mundo", «mundo»
    expect(shiftSpans('Hola mundo', '¡Hola mundo', bold)).toEqual([{ from: 6, to: 11, bold: true }]);
    expect(shiftSpans('Hola mundo', 'Hola muXndo', bold)).toEqual([{ from: 5, to: 11, bold: true }]);
    expect(shiftSpans('Hola mundo', 'Hola mundo cruel', bold)).toEqual(bold);
    expect(shiftSpans('Hola mundo', 'Hola ', bold)).toEqual([]);
    expect(shiftSpans('Hola mundo', 'Adiós mundo', bold)).toEqual([{ from: 6, to: 11, bold: true }]);
  });

  it('keep the bullets on their lines', () => {
    expect(shiftBullets('a\nb\nc', 'nuevo\na\nb\nc', [1, 2])).toEqual([2, 3]);
    expect(shiftBullets('a\nb\nc', 'a\nbb\nc', [1])).toEqual([1]);
    expect(shiftBullets('a\nb\nc', 'a\nc', [1, 2])).toEqual([1]);
    // a line added in a list belongs to it
    expect(shiftBullets('a\nb', 'a\nb\nc', [0, 1])).toEqual([0, 1, 2]);
  });

  it('move with the data that takes the place of a name', () => {
    const r = resolveRich('Es {{quien}} hoy', [{ from: 0, to: 2, bold: true }, { from: 3, to: 12, italic: true }, { from: 13, to: 16, underline: true }], [{ name: 'quien', value: 'Ana' }]);
    expect(r.text).toBe('Es Ana hoy');
    expect(r.spans).toEqual([{ from: 0, to: 2, bold: true }, { from: 3, to: 6, italic: true }, { from: 7, to: 10, underline: true }]);
  });

  it('are kept by edits of the text and dropped by a font set for the whole shape', () => {
    const { page, shape } = one({ text: 'uno dos', spans: [{ from: 4, to: 7, bold: true, size: 20 }], bullets: [0] });
    const typed = updateShapes(page, [shape.id], { text: 'y uno dos' }).shapes[0]!;
    expect(typed.spans).toEqual([{ from: 6, to: 9, bold: true, size: 20 }]);
    expect(typed.bullets).toEqual([0]);
    expect(updateShapes(page, [shape.id], { text: '' }).shapes[0]!.spans).toBeUndefined();
    const sized = fontShapes(page, [shape.id], { size: 10 }).shapes[0]!;
    expect(sized.spans).toEqual([{ from: 4, to: 7, bold: true }]);
    expect(fontShapes(page, [shape.id], { size: 10, bold: false }).shapes[0]!.spans).toBeUndefined();
    expect(applyLook(page, [shape.id], [], lookOf(page, shape.id)!).shapes[0]!.spans).toBeUndefined();
  });

  it('are saved and checked when read', () => {
    const { page } = one({ text: 'ab\ncd', spans: [{ from: 0, to: 2, color: '#ff0000' }], bullets: [1] });
    const d = { ...newDiagram(), pages: [page as Page] };
    expect(parseDiagram(serializeDiagram(d)).diagram.pages[0]!.shapes[0]).toMatchObject({ spans: [{ from: 0, to: 2, color: '#ff0000' }], bullets: [1] });
    const bad = JSON.parse(serializeDiagram(d));
    bad.pages[0].shapes[0].spans = [{ from: -4, to: 99, size: 1e9, color: 'url(x)', bold: 'si' }, { from: 'a' }];
    bad.pages[0].shapes[0].bullets = [7, -1, 'x', 0, 0];
    const s = parseDiagram(JSON.stringify(bad)).diagram.pages[0]!.shapes[0]!;
    expect(s.spans).toEqual([{ from: 0, to: 5, size: 200 }]);
    expect(s.bullets).toEqual([0]);
  });
});

describe('drawing text with formats', () => {
  it('draws each piece with its format, on lines as tall as their biggest letters', () => {
    const { shape } = one({ text: 'grande y chico\notra', spans: [{ from: 0, to: 6, size: 26, bold: true, color: '#ff0000' }] });
    const run = shapeRender(shape).texts[0]!;
    expect(run.lines.map((l) => l.text)).toEqual(['grande y chico', 'otra']);
    expect(run.lines[0]!.pieces!.map((p) => [p.text.trim(), p.font.size, p.font.bold])).toEqual([['grande', 26, true], ['', 13, false], ['y', 13, false], ['chico', 13, false]]);
    // from the base line of the big line to that of the small one: the rest of the first and the top of the second
    expect(run.lines[1]!.y - run.lines[0]!.y).toBeCloseTo(26 * 1.25 - 26 * 0.92 + 13 * 0.92, 5);
  });

  it('wraps by the widths of each format', () => {
    const plain = shapeRender(one({ text: 'palabra palabra palabra palabra', w: 130 }).shape).texts[0]!.lines.length;
    const big = shapeRender(one({ text: 'palabra palabra palabra palabra', w: 130, spans: [{ from: 0, to: 31, size: 24 }] }).shape).texts[0]!.lines.length;
    expect(big).toBeGreaterThan(plain);
    const long = shapeRender(one({ text: 'abcdefghijklmnopqrstuvwxyz', w: 60, spans: [{ from: 0, to: 13, bold: true }] }).shape).texts[0]!.lines;
    expect(long.length).toBeGreaterThan(1);
    expect(long.map((l) => l.text).join('')).toBe('abcdefghijklmnopqrstuvwxyz');
  });

  it('puts a bullet before its paragraphs, with the next lines hanging under the text', () => {
    const { shape } = one({ text: 'título\nun punto bastante largo para dos líneas\notro', bullets: [1, 2], w: 160 });
    const lines = shapeRender(shape).texts[0]!.lines;
    expect(lines[0]!.anchor).toBeUndefined();
    expect(lines[1]!.anchor).toBe('start');
    expect(lines[1]!.x).toBeCloseTo(200 * 0 + 160 * 0.04 + 4, 5);
    expect(lines[1]!.text.startsWith('•')).toBe(true);
    expect(lines[2]!.text.startsWith('•')).toBe(false);
    expect(lines[2]!.x).toBeGreaterThan(lines[1]!.x);
    expect(lines[lines.length - 1]!.text).toContain('otro');
  });

  it('keeps the compartments of a class and their formats', () => {
    expect(compartmentRanges('A\n---\nbb\n----\nc')).toEqual([[0, 1], [6, 8], [14, 15]]);
    const { shape } = one({ text: 'Clase\n---\nuno\ndos', spans: [{ from: 14, to: 17, italic: true }], bullets: [3] }, 'umlClass');
    const runs = shapeRender(shape).texts;
    expect(runs[1]!.lines[1]!.pieces!.map((p) => [p.text, p.font.italic])).toEqual([['•  ', true], ['dos', true]]);
  });

  it('writes the pieces in the SVG', () => {
    const { page } = one({ text: 'a b', spans: [{ from: 2, to: 3, bold: true, color: '#ff0000', underline: true }], font: { family: 'Segoe UI', size: 13, color: '#000000', bold: false, italic: false, underline: false, align: 'center', valign: 'middle' } });
    expect(pageToSvg(page)).toContain('<tspan fill="#ff0000" font-weight="700" text-decoration="underline">b</tspan>');
  });
});
