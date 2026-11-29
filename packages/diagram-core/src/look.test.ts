import { describe, expect, it } from 'vitest';
import {
  addConnector, addShape, applyBackground, applyBorder, applyLook, applyQuickStyle, backgroundChain, backgroundEverywhere, deletePage, diagramThemes, exportArea, fieldsOf, fitPage,
  fontShapes, fromUnit, lookOf, newConnector, newDiagram, newPage, niceStep, pageToSvg, parseDiagram, printDocument, printLayout, quickLook, resolveText, serializeDiagram, setBackground,
  setBackPage, setPageTheme, shapeRender, showUnit, styleShapes, toUnit, addPage, type Diagram, type Page,
} from './index';

const themes = diagramThemes();
const office = themes[0]!;
const other = themes.find((t) => t.colors.accent1 !== office.colors.accent1)!;

const two = (): { page: Page; a: string; b: string } => {
  const a = addShape({ ...newPage(), grid: 0 }, 'process', 100, 100, { text: 'A' });
  const b = addShape(a.page, 'text', 400, 100, { text: 'B' });
  return { page: addConnector(b.page, newConnector({ shape: a.shape.id, port: 'auto' }, { shape: b.shape.id, port: 'auto' })), a: a.shape.id, b: b.shape.id };
};

describe('themes and quick styles', () => {
  it('offers the colour sets as themes, all with their colours', () => {
    expect(themes.length).toBeGreaterThan(10);
    for (const t of themes) for (const v of Object.values(t.colors)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('gives a theme to what has no format of its own and keeps what was formatted by hand', () => {
    const t = two();
    const mine = styleShapes(addShape(t.page, 'rect', 100, 300).page, [], {});
    const own = mine.shapes[2]!.id;
    const painted = styleShapes(mine, [own], { fill: '#ff00ff' });
    const p = setPageTheme(painted, office);
    expect(p.theme).toEqual(office);
    expect(p.shapes[0]!.quick).toEqual({ color: 'accent1', kind: 'subtle' });
    expect(p.shapes[0]!.style.fill).toBe(quickLook(office, p.shapes[0]!.quick!).style.fill);
    // a text box has no fill and keeps none
    expect(p.shapes[1]!.style.fill).toBe('none');
    expect(p.shapes[1]!.style.stroke).toBe('none');
    expect(p.shapes[2]!.style.fill).toBe('#ff00ff');
    expect(p.shapes[2]!.quick).toBeUndefined();
    expect(p.connectors[0]!.stroke).not.toBe('#2f4f6f');
  });

  it('works the colours out again with another theme, and goes back without one', () => {
    const t = two();
    const first = applyQuickStyle(setPageTheme(t.page, office), [t.b], { color: 'accent2', kind: 'filled' });
    const second = setPageTheme(first, other);
    expect(second.shapes[0]!.style.fill).toBe(quickLook(other, { color: 'accent1', kind: 'subtle' }).style.fill);
    expect(second.shapes[1]!.style.fill).toBe(other.colors.accent2);
    expect(second.connectors[0]!.stroke).not.toBe(first.connectors[0]!.stroke);
    const none = setPageTheme(second, null);
    expect(none.theme).toBeUndefined();
    expect(none.shapes[0]!.style).toEqual(t.page.shapes[0]!.style);
    // a style chosen by hand keeps its colours, no longer tied to a theme
    expect(none.shapes[1]!.style.fill).toBe(other.colors.accent2);
    expect(none.shapes[1]!.quick).toBeUndefined();
    expect(none.connectors[0]!.stroke).toBe('#2f4f6f');
  });

  it('starts new shapes and lines in the theme of the page, and its font', () => {
    const themed = setPageTheme(newPage(), { ...office, font: 'Georgia' });
    const a = addShape(themed, 'process', 100, 100);
    expect(a.shape.quick).toEqual({ color: 'accent1', kind: 'subtle' });
    expect(a.shape.font.family).toBe('Georgia');
    const k = addConnector(a.page, newConnector({ x: 0, y: 0 }, { x: 10, y: 10 })).connectors[0]!;
    expect(k.stroke).not.toBe('#2f4f6f');
    expect(k.font.family).toBe('Georgia');
  });

  it('ties a quick style until a colour is given by hand, and copies it with the format', () => {
    const t = two();
    const p = applyQuickStyle(t.page, [t.a], { color: 'accent6', kind: 'gradient' });
    const s = p.shapes[0]!;
    expect(s.style.gradient).toBeDefined();
    expect(styleShapes(p, [t.a], { dash: 'dot' }).shapes[0]!.quick).toEqual(s.quick);
    const solid = styleShapes(p, [t.a], { fill: '#00ff00' }).shapes[0]!;
    expect(solid.quick).toBeUndefined();
    expect(solid.style.gradient).toBeUndefined();
    expect(fontShapes(p, [t.a], { color: '#ff0000' }).shapes[0]!.quick).toBeUndefined();
    expect(fontShapes(p, [t.a], { bold: true }).shapes[0]!.quick).toEqual(s.quick);
    const copied = applyLook(p, [t.b], [], lookOf(p, t.a)!).shapes[1]!;
    expect(copied.quick).toEqual(s.quick);
    expect(copied.style.gradient).toEqual(s.style.gradient);
  });

  it('draws a shaded fill along its angle, in the shape and in the exported picture', () => {
    const t = two();
    const p = styleShapes(t.page, [t.a], { gradient: { color: '#000000', angle: 90 } });
    const s = p.shapes[0]!;
    const r = shapeRender(s);
    expect(r.paths[0]!.fill).toBe(`url(#${r.gradient!.id})`);
    expect(r.gradient!.linear).toEqual({ x1: s.w / 2, y1: 0, x2: s.w / 2, y2: s.h });
    expect(shapeRender({ ...s, style: { ...s.style, gradient: { color: '#000000', angle: 0, radial: true } } }).gradient!.radial).toMatchObject({ cx: s.w / 2, cy: s.h / 2 });
    expect(pageToSvg(p)).toContain(`<linearGradient id="${r.gradient!.id}"`);
    // without a fill there is nothing to shade
    expect(shapeRender({ ...s, style: { ...s.style, fill: 'none' } }).gradient).toBeUndefined();
  });
});

describe('fields', () => {
  const d: Diagram = { ...newDiagram('Planta'), pages: [newPage('Uno'), { ...newPage('Atrás'), isBackground: true }, newPage('Dos')] };

  it('counts the pages that are not backgrounds', () => {
    const now = new Date(2026, 10, 28, 9, 5);
    expect(fieldsOf(d, d.pages[2]!.id, now)).toEqual({ page: 2, pages: 2, pageName: 'Dos', file: 'Planta', now });
    const ctx = fieldsOf(d, d.pages[2]!.id, now, 'planos');
    expect(resolveText('{{página}}/{{páginas}} · {{nombre de página}} · {{fecha}} {{hora}} · {{documento}} · {{Page}}', undefined, ctx)).toBe('2/2 · Dos · 28/11/2026 09:05 · planos · 2');
    // a datum of the shape wins over a field of the same name; unknown names stay
    expect(resolveText('{{página}} {{otra}}', [{ name: 'Página', value: 'x' }], ctx)).toBe('x {{otra}}');
    expect(resolveText('{{página}}', undefined)).toBe('{{página}}');
  });

  it('shows on each page the number of that page, also from a background', () => {
    const back: Page = { ...addShape({ ...newPage('Fondo'), isBackground: true }, 'text', 200, 700, { text: 'Pág. {{página}} de {{páginas}}', w: 200 }).page };
    const pages = [back, { ...newPage('Uno'), backPage: back.id }, { ...newPage('Dos'), backPage: back.id }];
    const html = printDocument({ name: 'x', pages });
    expect([...html.matchAll(/<section/g)]).toHaveLength(2);
    expect(html).toContain('Pág. 1 de 2');
    expect(html).toContain('Pág. 2 de 2');
  });
});

describe('background pages', () => {
  const base = (): Diagram => {
    const d = newDiagram();
    return addPage(d, d.pages[0]!.id).diagram;
  };

  it('puts a drawn background behind a page, replaces it and takes it away', () => {
    let d = base();
    const id = d.pages[0]!.id;
    d = applyBackground(d, id, 'band');
    expect(d.pages).toHaveLength(3);
    const back = backgroundChain(d, d.pages[0]!)[0]!;
    expect(back.isBackground).toBe(true);
    expect(back.shapes.every((s) => s.deco === 'background')).toBe(true);
    d = applyBorder(d, id, 'title');
    d = applyBackground(d, id, 'gradient');
    const now = backgroundChain(d, d.pages[0]!)[0]!;
    // the background goes below the border
    expect(now.shapes.map((s) => s.deco)).toEqual(['background', 'border', 'title', 'title']);
    expect(d.pages).toHaveLength(3);
    d = applyBackground(d, id, null);
    expect(backgroundChain(d, d.pages[0]!)[0]!.shapes.some((s) => s.deco === 'background')).toBe(false);
    d = applyBorder(d, id, null);
    // an empty background page nobody uses goes away
    expect(d.pages).toHaveLength(2);
    expect(d.pages[0]!.backPage).toBeUndefined();
  });

  it('is shared by all pages when asked, and is never behind itself', () => {
    let d = applyBackground(base(), base().pages[0]!.id, null);
    d = base();
    d = applyBackground(d, d.pages[0]!.id, 'corner');
    d = backgroundEverywhere(d, d.pages[0]!.id);
    const back = d.pages[2]!;
    expect(d.pages.slice(0, 2).map((p) => p.backPage)).toEqual([back.id, back.id]);
    expect(setBackPage(d, back.id, back.id)).toBe(d);
    const second = { ...newPage('Más atrás'), isBackground: true };
    d = setBackPage({ ...d, pages: [...d.pages, second] }, back.id, second.id);
    expect(setBackPage(d, second.id, back.id)).toBe(d);
    expect(backgroundChain(d, d.pages[0]!).map((p) => p.name)).toEqual(['Más atrás', back.name]);
    d = deletePage(d, back.id);
    expect(d.pages.every((p) => p.backPage !== back.id)).toBe(true);
  });

  it('keeps one page that shows', () => {
    const d = base();
    const a = setBackground(d, d.pages[0]!.id, true);
    expect(a.pages[0]!.isBackground).toBe(true);
    expect(setBackground(a, a.pages[1]!.id, true)).toBe(a);
    const only = deletePage(a, a.pages[1]!.id);
    expect(only).toBe(a);
  });

  it('draws the background below and does not print it by itself', () => {
    let d = base();
    d = applyBackground(d, d.pages[0]!.id, 'gradient');
    const svg = pageToSvg(d.pages[0]!, { backgrounds: backgroundChain(d, d.pages[0]!) });
    expect(svg).toContain('Gradient');
    expect([...printDocument(d).matchAll(/<section/g)]).toHaveLength(2);
  });
});

describe('page size, units and printing', () => {
  it('fits a page to its drawing, with lines, turns and guides', () => {
    const t = two();
    const p = fitPage({ ...t.page, guides: [{ id: 'g', axis: 'x', pos: 100 }] }, 20);
    const left = Math.min(...p.shapes.map((s) => s.x));
    expect(left).toBe(20);
    expect(Math.min(...p.shapes.map((s) => s.y))).toBe(20);
    expect(p.width).toBe(Math.ceil(Math.max(...p.shapes.map((s) => s.x + s.w)) + 20));
    expect(p.guides![0]!.pos).toBe(100 + 20 - t.page.shapes[0]!.x);
    expect(fitPage(newPage())).toMatchObject({ width: 1123, height: 794 });
  });

  it('shows measures in the units of the page and at its scale', () => {
    const p = { units: 'cm' as const };
    expect(showUnit(p, 96)).toBe('2.54');
    expect(fromUnit(p, 2.54)).toBeCloseTo(96);
    const plan = { units: 'm' as const, scale: 100 };
    expect(toUnit(plan, 96 / 2.54)).toBeCloseTo(1);
    expect(showUnit({}, 96.4)).toBe('96');
    expect([niceStep(0.3), niceStep(1), niceStep(23), niceStep(70)]).toEqual([0.5, 1, 50, 100]);
  });

  it('shares a page out over sheets, at a scale or fitted into some', () => {
    const area = { x: 0, y: 0, w: 1600, h: 900 };
    const page = { width: 1600, height: 900 };
    expect(printLayout(page, area)).toMatchObject({ width: 1600, height: 900, across: 1, down: 1, scale: 1 });
    const setup = { paper: 'A4', landscape: true, mode: 'scale' as const, scale: 100, across: 1, down: 1, margin: 38 };
    const tiles = printLayout({ ...page, print: setup }, area);
    expect([tiles.width, tiles.height, tiles.across, tiles.down, tiles.sheets.length]).toEqual([1123, 794, 2, 2, 4]);
    // the sheets follow one another over the drawing, which is centred in them
    expect(tiles.sheets[1]!.view.x - tiles.sheets[0]!.view.x).toBe(1123 - 76);
    expect(tiles.sheets[0]!.view.x).toBeLessThan(0);
    expect(printLayout({ ...page, print: { ...setup, scale: 50 } }, area).sheets).toHaveLength(1);
    const one = printLayout({ ...page, print: { ...setup, mode: 'fit' } }, area);
    expect(one.sheets).toHaveLength(1);
    expect(one.scale).toBeCloseTo((1123 - 76) / 1600);
    expect(printLayout({ ...page, print: { ...setup, mode: 'fit', across: 3, down: 2 } }, area).sheets).toHaveLength(6);
    expect(printLayout({ ...page, print: { ...setup, scale: 1000 } }, { x: 0, y: 0, w: 50000, h: 50000 }).sheets.length).toBeLessThanOrEqual(100);
  });

  it('prints each sheet of paper at its size with the part it shows', () => {
    const t = two();
    const page = { ...t.page, print: { paper: 'A5', landscape: false, mode: 'scale' as const, scale: 100, across: 1, down: 1, margin: 20 } };
    const html = printDocument({ name: 'x', pages: [page] });
    expect(html).toContain('@page s0{size:559px 794px;margin:0}');
    expect([...html.matchAll(/<section/g)]).toHaveLength(printLayout(page, exportArea(page)).sheets.length);
    expect(html).toContain('left:20px;top:20px;width:519px;height:754px');
  });

  it('gives a new page the theme, background, units and paper of the one before', () => {
    const d = newDiagram();
    const first = { ...d.pages[0]!, theme: office, units: 'mm' as const, scale: 50 };
    const added = addPage({ ...d, pages: [first] }, first.id).page;
    expect(added).toMatchObject({ theme: office, units: 'mm', scale: 50 });
  });
});

describe('saving all of it', () => {
  it('goes to the file and comes back, and damaged values are dropped', () => {
    let d = newDiagram();
    const t = two();
    let page = setPageTheme(t.page, office);
    page = styleShapes(page, [t.a], { gradient: { color: '#112233', angle: 45, radial: true } });
    page = { ...page, units: 'cm', scale: 20, print: { paper: 'Letter', landscape: true, mode: 'fit', scale: 100, across: 2, down: 1, margin: 30 } };
    d = applyBorder({ ...d, pages: [page] }, page.id, 'footer');
    const back = parseDiagram(serializeDiagram(d)).diagram;
    expect(back).toEqual(d);
    const raw = JSON.parse(serializeDiagram(d));
    raw.pages[0].theme.colors.accent1 = 'red';
    raw.pages[0].units = 'leguas';
    raw.pages[0].scale = 'x';
    raw.pages[0].print = { paper: 'folio', scale: 99999, across: -3 };
    raw.pages[0].shapes[0].quick = { color: 'accent9', kind: 'filled' };
    raw.pages[0].shapes[0].style.gradient = { color: 'url(javascript:1)' };
    raw.pages[0].backPage = 'nada';
    raw.pages[1].backPage = raw.pages[1].id;
    const p = parseDiagram(JSON.stringify(raw)).diagram.pages;
    expect(p[0]!.theme).toBeUndefined();
    expect(p[0]!.units).toBeUndefined();
    expect(p[0]!.scale).toBeUndefined();
    expect(p[0]!.print).toMatchObject({ paper: 'page', scale: 1000, across: 1 });
    expect(p[0]!.shapes[0]!.quick).toBeUndefined();
    expect(p[0]!.shapes[0]!.style.gradient).toBeUndefined();
    expect(p[0]!.backPage).toBeUndefined();
    expect(p[1]!.backPage).toBeUndefined();
  });
});
