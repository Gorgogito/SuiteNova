import { describe, expect, it } from 'vitest';
import {
  addShape, applyQuickStyle, arrangeData, canArrange, attachData, buildFromData, exportVsdx, importVsdx, checkDiagram, checkPage, cleanTable, colorKey, columnType, contentBounds, dataFieldNames, graphicsOf, guessColumns, guessKind, insertTable, isGlued,
  isIgnored, legendShapes, newDiagram, newPage, numberOf, pageToSvg, parseDiagram, reportTable, serializeDiagram, shapeRender, shapeReport, stencilNamed, TEMPLATES, unlinkData, updateFromData, type DataKind, type DataLink, type DataSheet, type Page, type Shape,
} from './index';

const table = (...rows: string[][]): DataSheet => cleanTable(rows).table;
const linkOf = (t: DataSheet, kind: DataKind, over: Partial<DataLink> = {}): DataLink => ({ file: 'C:\\datos\\Equipo.xlsx', kind, key: t.columns[0]!, ...guessColumns(t, kind), updated: '2026-11-29T10:00:00.000Z', ...over });
const org = () =>
  table(
    ['Nombre', 'Cargo', 'Depende de', 'Sueldo'],
    ['Ana', 'Dirección general', '', '9000'],
    ['Luis', 'Jefe de ventas', 'Ana', '6000'],
    ['Marta', 'Jefa de compras', 'Ana', '5500'],
    ['Pedro', 'Vendedor', 'Luis', '3000'],
    ['Rosa', 'Asistente', 'Ana', '2500'],
  );
const named = (page: Page, row: string): Shape => page.shapes.find((s) => s.row === row)!;
const joins = (page: Page): string[] => page.connectors.map((c) => `${page.shapes.find((s) => isGlued(c.from) && s.id === c.from.shape)?.row}>${page.shapes.find((s) => isGlued(c.to) && s.id === c.to.shape)?.row}${c.text ? `:${c.text}` : ''}`).sort();
const overlaps = (page: Page): number => {
  const s = page.shapes.filter((x) => !x.container);
  let n = 0;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (s[i]!.x < s[j]!.x + s[j]!.w && s[j]!.x < s[i]!.x + s[i]!.w && s[i]!.y < s[j]!.y + s[j]!.h && s[j]!.y < s[i]!.y + s[i]!.h) n++;
  return n;
};

describe('tables', () => {
  it('names the columns by the first row with anything and drops what is empty', () => {
    const t = cleanTable([['', '', ''], ['Id', '', 'Id'], ['1', '', 'a'], ['', '', ''], ['2', '', 'b']]).table;
    expect(t).toEqual({ columns: ['Id', 'Id 2'], rows: [['1', 'a'], ['2', 'b']] });
  });

  it('tells what each column holds', () => {
    expect(columnType(['1', '2.5', ''])).toBe('number');
    // a code with leading zeros is not a number, and neither is a comma that the field could not show
    expect(columnType(['007', '12'])).toBe('text');
    expect(columnType(['3,5'])).toBe('text');
    expect(columnType(['01/02/2026', '2026-03-04'])).toBe('date');
    expect(columnType(['sí', 'NO', 'verdadero'])).toBe('bool');
    expect(['3,5', '1.234,5', '1,234.5', '€ 20', '12%', 'abc', ''].map(numberOf)).toEqual([3.5, 1234.5, 1234.5, 20, 12, null, null]);
  });

  it('guesses which column does what', () => {
    expect(guessKind(org())).toBe('org');
    expect(guessColumns(org(), 'org')).toEqual({ key: 'Nombre', parent: 'Depende de', title: 'Cargo', text: 'Nombre' });
    const flow = table(['ID', 'Descripción', 'Siguiente', 'Rótulo', 'Tipo', 'Función'], ['1', 'a', '2', '', '', '']);
    expect(guessKind(flow)).toBe('flow');
    expect(guessColumns(flow, 'flow')).toEqual({ key: 'ID', next: 'Siguiente', label: 'Rótulo', type: 'Tipo', lane: 'Función', text: 'Descripción' });
    expect(guessKind(table(['Equipo'], ['x']))).toBe('shapes');
    expect([stencilNamed('Decisión'), stencilNamed('Start/End'), stencilNamed('Rectángulo'), stencilNamed('Servidor'), stencilNamed('nada de esto')]).toEqual(['decision', 'terminator', 'rect', 'netServer', undefined]);
  });
});

describe('drawings made from data', () => {
  it('draws an organization chart with its data, arranged as a tree', () => {
    const t = org();
    const { page, notes } = buildFromData(t, linkOf(t, 'org'));
    expect(notes).toEqual([]);
    expect(page.name).toBe('Equipo');
    expect(page.shapes.map((s) => [s.row, s.stencil])).toEqual([['Ana', 'orgExecutive'], ['Luis', 'orgManager'], ['Marta', 'orgPosition'], ['Pedro', 'orgPosition'], ['Rosa', 'orgPosition']]);
    expect(named(page, 'Luis').text).toBe('Luis\nJefe de ventas');
    expect(named(page, 'Luis').data).toContainEqual({ name: 'Sueldo', value: '6000', type: 'number' });
    expect(joins(page)).toEqual(['Ana>Luis', 'Ana>Marta', 'Ana>Rosa', 'Luis>Pedro']);
    expect(page.connectors.every((c) => c.linked && c.endArrow === 'none')).toBe(true);
    expect(named(page, 'Pedro').y).toBeGreaterThan(named(page, 'Luis').y);
    expect(overlaps(page)).toBe(0);
    for (const s of page.shapes) expect(s.x >= 0 && s.x + s.w <= page.width && s.y + s.h <= page.height).toBe(true);
    expect(page.dataLink!.columns).toEqual(t.columns);
  });

  it('says what it could not join, and numbers rows that share a name', () => {
    const t = table(['Nombre', 'Depende de'], ['A', 'B'], ['B', 'A'], ['C', 'Nadie'], ['C', '']);
    const { page, notes } = buildFromData(t, linkOf(t, 'org'));
    expect(page.shapes.map((s) => s.row)).toEqual(['A', 'B', 'C', 'C (2)']);
    expect(notes.map((n) => n.values)).toEqual([{ n: 1 }, { n: 1, names: 'Nadie' }, { name: 'A' }]);
  });

  const steps = (lanes = false) =>
    table(
      ['ID', 'Descripción', 'Siguiente', 'Rótulo', 'Tipo', ...(lanes ? ['Función'] : [])],
      ...[
        ['1', 'Recibir', '2', '', 'Inicio', 'Ventas'],
        ['2', '¿Hay?', '3, 4', 'Sí, No', '', 'Ventas'],
        ['3', 'Enviar', '5', '', '', 'Almacén'],
        ['4', 'Pedir', '2', '', '', 'Compras'],
        ['5', 'Fin', '', '', 'Fin', 'Almacén'],
      ].map((r) => (lanes ? r : r.slice(0, 5))),
    );

  it('draws a flowchart from the steps that follow each one', () => {
    const t = steps();
    const { page } = buildFromData(t, linkOf(t, 'flow'));
    expect(page.shapes.map((s) => s.stencil)).toEqual(['terminator', 'decision', 'process', 'process', 'terminator']);
    expect(joins(page)).toEqual(['1>2', '2>3:Sí', '2>4:No', '3>5', '4>2']);
    expect(overlaps(page)).toBe(0);
    expect(checkPage(page)).toEqual([]);
  });

  it('puts each step in the lane of who does it, from left to right', () => {
    const t = steps(true);
    const { page } = buildFromData(t, linkOf(t, 'flow'));
    const pool = page.shapes.find((s) => s.container?.kind === 'pool')!;
    expect(pool.container!.lanes!.map((l) => l.title)).toEqual(['Ventas', 'Almacén', 'Compras']);
    const laneOf = (row: string) => pool.container!.lanes!.find((l) => l.id === named(page, row).lane)?.title;
    expect(['1', '3', '4'].map(laneOf)).toEqual(['Ventas', 'Almacén', 'Compras']);
    expect(page.shapes.filter((s) => s.row).every((s) => s.parent === pool.id)).toBe(true);
    expect(['1', '2', '3', '5'].map((r) => named(page, r).x + named(page, r).w / 2)).toEqual([...['1', '2', '3', '5'].map((r) => named(page, r).x + named(page, r).w / 2)].sort((a, b) => a - b));
    expect(overlaps(page)).toBe(0);
    for (const s of page.shapes.filter((x) => x.row)) expect(s.x >= pool.x && s.x + s.w <= pool.x + pool.w && s.y >= pool.y && s.y + s.h <= pool.y + pool.h).toBe(true);
    expect(checkPage(page)).toEqual([]);
  });

  it('draws one shape for each row when nothing joins them', () => {
    const t = table(['Equipo', 'Tipo'], ['Uno', 'Servidor'], ['Dos', ''], ['Tres', '']);
    const { page } = buildFromData(t, linkOf(t, 'shapes', { stencil: 'ellipse' }));
    expect(page.shapes.map((s) => s.stencil)).toEqual(['netServer', 'ellipse', 'ellipse']);
    expect(page.connectors).toEqual([]);
    expect(overlaps(page)).toBe(0);
  });
});

describe('large tables', () => {
  it('keep their size in the file, and are told about', () => {
    const t = table(['ID', 'Siguiente', 'Función'], ...Array.from({ length: 150 }, (_, i) => [String(i), i < 149 ? String(i + 1) : '', 'A']));
    const { page, notes } = buildFromData(t, linkOf(t, 'flow'));
    expect(page.width).toBeGreaterThan(30000);
    expect(notes.map((n) => n.values)).toEqual([{ w: page.width, h: page.height }]);
    const back = parseDiagram(serializeDiagram({ ...newDiagram('d'), pages: [page] })).diagram.pages[0]!;
    expect([back.width, back.height]).toEqual([page.width, page.height]);
    const pool = (p: Page) => p.shapes.find((s) => s.container)!;
    expect([pool(back).w, pool(back).container!.lanes![0]!.size]).toEqual([pool(page).w, pool(page).container!.lanes![0]!.size]);
  });
});

describe('updating from the data', () => {
  const made = () => {
    const t = org();
    return { t, page: buildFromData(t, linkOf(t, 'org')).page };
  };

  it('changes nothing when the file says the same', () => {
    const { t, page } = made();
    const r = updateFromData(page, t);
    expect(r.report).toEqual({ changed: 0, added: 0, removed: 0, kept: 0 });
    expect(r.page.shapes).toEqual(page.shapes);
    expect(r.page.connectors).toEqual(page.connectors);
  });

  it('changes, adds, removes and rejoins, leaving the rest where it was', () => {
    const { page: first } = made();
    // moved by hand, with a field and a note of the user's own, and a line drawn by hand
    const pedro = named(first, 'Pedro');
    const page: Page = {
      ...first,
      shapes: first.shapes.map((s) => (s.row === 'Luis' ? { ...s, x: s.x + 7, style: { ...s.style, fill: '#ff0000' }, data: [...s.data!, { name: 'Nota', value: 'mía' }] } : s)),
      connectors: [...first.connectors, { ...first.connectors[0]!, id: 'mine', linked: undefined, from: { shape: pedro.id, port: 'auto' }, to: { shape: named(first, 'Marta').id, port: 'auto' } }],
    };
    const t = table(
      ['Nombre', 'Cargo', 'Depende de', 'Sueldo'],
      ['Ana', 'Dirección general', '', '9000'],
      ['Luis', 'Director comercial', 'Ana', '6500'],
      ['Marta', 'Jefa de compras', 'Ana', '5500'],
      ['Pedro', 'Vendedor', 'Marta', '3000'],
      ['Iván', 'Vendedor', 'Luis', '2800'],
    );
    const r = updateFromData(page, t);
    // Luis has another post and Pedro another boss
    expect(r.report).toEqual({ changed: 2, added: 1, removed: 1, kept: 0 });
    const luis = named(r.page, 'Luis');
    expect(luis.text).toBe('Luis\nDirector comercial');
    expect([luis.x, luis.y, luis.style.fill]).toEqual([named(page, 'Luis').x, named(page, 'Luis').y, '#ff0000']);
    expect(luis.data!.map((d) => `${d.name}=${d.value}`)).toEqual(['Nombre=Luis', 'Cargo=Director comercial', 'Depende de=Ana', 'Sueldo=6500', 'Nota=mía']);
    expect(r.page.shapes.some((s) => s.row === 'Rosa')).toBe(false);
    // the line of the user stays; the one that stood for the new dependency is not added twice
    expect(joins(r.page)).toEqual(['Ana>Luis', 'Ana>Marta', 'Luis>Iván', 'Marta>Pedro', 'Pedro>Marta']);
    expect(overlaps(r.page)).toBe(0);
    expect(named(r.page, 'Iván').y).toBeGreaterThan(luis.y);
    // again: nothing left to do
    expect(updateFromData(r.page, t).report).toEqual({ changed: 0, added: 0, removed: 0, kept: 0 });
  });

  it('can keep the shapes whose rows are gone, and arrange again', () => {
    const { t, page } = made();
    const less = { ...t, rows: t.rows.filter((r) => r[0] !== 'Pedro') };
    const r = updateFromData(page, less, { keepMissing: true, relayout: true });
    expect(r.report).toEqual({ changed: 0, added: 0, removed: 0, kept: 1 });
    expect(r.page.shapes).toHaveLength(5);
    expect(r.page.shapes.filter((s) => s.row)).toHaveLength(4);
    expect(overlaps(r.page)).toBe(0);
  });

  it('refuses a file that lost a column or has no rows', () => {
    const { t, page } = made();
    const bad = { columns: ['Nombre'], rows: [['Ana']] };
    expect(updateFromData(page, bad).page).toBe(page);
    expect(updateFromData(page, bad).notes[0]!.values).toEqual({ name: 'Depende de' });
    expect(updateFromData(page, { ...t, rows: [] }).page).toBe(page);
    expect(updateFromData(newPage(), t).notes).toHaveLength(1);
  });

  it('moves a step to its new lane, makes new lanes and widens the pool', () => {
    const t = table(['ID', 'Siguiente', 'Función'], ['1', '2', 'A'], ['2', '', 'B']);
    const first = buildFromData(t, linkOf(t, 'flow')).page;
    const next = table(['ID', 'Siguiente', 'Función'], ['1', '2', 'A'], ['2', '3', 'C'], ['3', '4', 'C'], ['4', '', 'A']);
    const r = updateFromData(first, next);
    expect(r.report).toMatchObject({ added: 2, removed: 0 });
    const pool = r.page.shapes.find((s) => s.container?.kind === 'pool')!;
    expect(pool.container!.lanes!.map((l) => l.title)).toEqual(['A', 'B', 'C']);
    const laneOf = (row: string) => pool.container!.lanes!.find((l) => l.id === named(r.page, row).lane)?.title;
    expect(['1', '2', '3', '4'].map(laneOf)).toEqual(['A', 'C', 'C', 'A']);
    expect(overlaps(r.page)).toBe(0);
    for (const s of r.page.shapes.filter((x) => x.row)) expect(s.x + s.w <= pool.x + pool.w && s.y + s.h <= pool.y + pool.h).toBe(true);
  });

  it('changes the shape of a row only when its type changes', () => {
    const t = table(['ID', 'Siguiente', 'Tipo'], ['1', '2', 'Proceso'], ['2', '', 'Proceso']);
    let page = buildFromData(t, linkOf(t, 'flow')).page;
    // the user changed one by hand
    page = { ...page, shapes: page.shapes.map((s) => (s.row === '1' ? { ...s, stencil: 'document' } : s)) };
    const r = updateFromData(page, table(['ID', 'Siguiente', 'Tipo'], ['1', '2', 'Proceso'], ['2', '', 'Decisión']));
    expect(r.page.shapes.map((s) => s.stencil)).toEqual(['document', 'decision']);
  });

  it('puts the rows on shapes that are there, by their text, and refreshes them', () => {
    let page = newPage();
    for (const [i, text] of ['Web', 'Base', 'Otro'].entries()) page = addShape(page, 'rect', 100 + i * 200, 100, { text }).page;
    const t = table(['Servidor', 'Estado'], ['web', 'bien'], ['base', 'mal'], ['correo', 'bien']);
    const r = attachData(page, t, { file: 'e.csv', kind: 'attach', key: 'Servidor', updated: '' });
    expect(r.report.changed).toBe(2);
    expect(r.notes[0]!.values).toEqual({ n: 1 });
    expect(r.page.shapes.map((s) => s.data?.[1]?.value)).toEqual(['bien', 'mal', undefined]);
    expect(r.page.shapes.map((s) => s.text)).toEqual(['Web', 'Base', 'Otro']);
    const again = updateFromData(r.page, table(['Servidor', 'Estado'], ['web', 'mal']));
    expect(again.report).toEqual({ changed: 1, added: 0, removed: 0, kept: 1 });
    expect(again.page.shapes.map((s) => s.row)).toEqual(['web', undefined, undefined]);
    const free = unlinkData(again.page);
    expect(free.dataLink).toBeUndefined();
    expect(free.shapes[0]!.row).toBeUndefined();
    expect(free.shapes[0]!.data).toHaveLength(2);
  });

  it('keeps the link, the rows, the graphics and what is left aside in the file', () => {
    const { page } = made();
    const full: Page = { ...page, graphics: [{ id: 'g1', field: 'Sueldo', kind: 'bar', max: 10000 }, { id: 'g2', field: 'Cargo', kind: 'color' }], ignored: ['alone:x'] };
    const back = parseDiagram(serializeDiagram({ ...newDiagram('d'), pages: [full] })).diagram.pages[0]!;
    expect(back.dataLink).toEqual(page.dataLink);
    expect(back.shapes.map((s) => s.row)).toEqual(page.shapes.map((s) => s.row));
    expect(back.connectors.every((c) => c.linked)).toBe(true);
    expect(back.graphics).toEqual(full.graphics);
    expect(back.ignored).toEqual(['alone:x']);
    const broken = parseDiagram(JSON.stringify({ format: 'novadiagram', pages: [{ dataLink: { kind: 'x', file: 1 }, graphics: [{ kind: 'bar' }, 5], ignored: [3] }] })).diagram.pages[0]!;
    expect([broken.dataLink, broken.graphics, broken.ignored]).toEqual([undefined, undefined, undefined]);
  });
});

describe('data graphics', () => {
  const page = (): Page => {
    let p = newPage();
    for (const [i, [value, state]] of [['10', 'bien'], ['50', 'mal'], ['90', 'bien']].entries()) {
      p = addShape(p, 'rect', 150 + i * 300, 100, { text: `S${i}`, data: [{ name: 'Uso', value: value!, type: 'number' }, { name: 'Estado', value: state! }] }).page;
    }
    return addShape(p, 'rect', 150, 400, { text: 'sin datos' }).page;
  };

  it('adds texts, bars and icons beside the shapes that have the field', () => {
    const p: Page = { ...page(), graphics: [{ id: 'a', field: 'estado', kind: 'text' }, { id: 'b', field: 'Uso', kind: 'bar', hideName: true }, { id: 'c', field: 'Uso', kind: 'icons' }] };
    const g = graphicsOf(p);
    expect(g.size).toBe(3);
    const first = g.get(p.shapes[0]!.id)!;
    expect(first.marks.map((m) => m.text).filter(Boolean)).toEqual(['estado: bien', '10', 'Uso: 10']);
    // the bar goes from zero to the greatest value of the page
    const filled = (i: number) => g.get(p.shapes[i]!.id)!.marks.find((m) => m.style.fill === '#2b79c2')!.w;
    expect([filled(0), filled(2)]).toEqual([120 * (10 / 90), 120]);
    const icon = (i: number) => g.get(p.shapes[i]!.id)!.marks.find((m) => m.stencil === 'ellipse')!.style.fill;
    expect([icon(0), icon(1), icon(2)]).toEqual(['#d13438', '#f7a30b', '#107c10']);
    for (const m of first.marks) expect(m.x).toBeGreaterThanOrEqual(p.shapes[0]!.x + p.shapes[0]!.w - 8);
    expect(contentBounds(p)!.x + contentBounds(p)!.w).toBeGreaterThan(p.shapes[2]!.x + p.shapes[2]!.w + 100);
    const svg = pageToSvg(p);
    expect(svg).toContain('estado: bien');
  });

  it('are given room when a linked drawing is arranged again', () => {
    const data = org();
    const page: Page = { ...buildFromData(data, linkOf(data, 'org')).page, graphics: [{ id: 'a', field: 'Cargo', kind: 'text' }] };
    const hidden = (p: Page) => {
      const marks = [...graphicsOf(p)].flatMap(([id, g]) => g.marks.map((m) => ({ id, m })));
      return marks.filter(({ id, m }) => p.shapes.some((s) => s.id !== id && s.x < m.x + m.w && m.x < s.x + s.w && s.y < m.y + m.h && m.y < s.y + s.h)).length;
    };
    expect(hidden(page)).toBeGreaterThan(0);
    expect(canArrange(page)).toBe(true);
    const next = arrangeData(page);
    expect(hidden(next)).toBe(0);
    expect(overlaps(next)).toBe(0);
    expect(canArrange(newPage())).toBe(false);
  });

  it('keeps each text in one line, however long', () => {
    const long = 'Responsable de la atención a los clientes de toda la zona norte';
    const p = addShape(newPage(), 'rect', 100, 100, { data: [{ name: 'Cargo', value: long }] }).page;
    const g = graphicsOf({ ...p, graphics: [{ id: 'a', field: 'Cargo', kind: 'text' }] }).get(p.shapes[0]!.id)!;
    expect(g.marks[0]!.text).toHaveLength(40);
    expect(g.marks[0]!.text.endsWith('…')).toBe(true);
    expect(shapeRender(g.marks[0]!).texts[0]!.lines).toHaveLength(1);
  });

  it('paints by value, texts each with a colour and numbers in three bands', () => {
    const base = page();
    const byText: Page = { ...base, graphics: [{ id: 'a', field: 'Estado', kind: 'color' }] };
    const g = graphicsOf(byText);
    const fills = base.shapes.map((s) => g.get(s.id)?.fill);
    expect(fills[0]).toBe(fills[2]);
    expect(fills[0]).not.toBe(fills[1]);
    expect(fills[3]).toBeUndefined();
    // the shapes themselves are not changed
    expect(byText.shapes[0]!.style.fill).toBe(base.shapes[0]!.style.fill);
    expect(pageToSvg(byText)).toContain(`fill="${fills[1]}"`);
    const byNumber = { id: 'n', field: 'Uso', kind: 'color' as const, low: 40, high: 80, reverse: true };
    const key = colorKey(base, byNumber);
    expect(key.map((k) => k.label)).toEqual(['< 40', '40 – 80', '≥ 80']);
    expect(graphicsOf({ ...base, graphics: [byNumber] }).get(base.shapes[0]!.id)!.fill).toBe(key[0]!.color);
    expect(key[0]!.color).toBe('#d9ead3');
    const legend = legendShapes(base, byNumber, 10, 10, 'lg');
    expect(legend.map((s) => s.text).filter(Boolean)).toEqual(['Uso', '< 40', '40 – 80', '≥ 80']);
    expect(legend.every((s) => s.group === 'lg' && s.deco === 'legend')).toBe(true);
  });
});

describe('reports', () => {
  const drawing = () => {
    const t = org();
    return { ...newDiagram('d'), pages: [buildFromData(t, linkOf(t, 'org')).page] };
  };

  it('lists the shapes with their data, grouped and added up', () => {
    const d = drawing();
    expect(dataFieldNames(d)).toEqual(['Nombre', 'Cargo', 'Depende de', 'Sueldo']);
    const r = shapeReport(d, { columns: ['Nombre', 'Sueldo'], groupBy: '@shape', sum: ['Sueldo'] });
    expect(r.groups.map((g) => [g.value, g.count, g.sums[0]])).toEqual([['Directivo', 1, 9000], ['Jefatura', 1, 6000], ['Puesto', 3, 11000]]);
    expect([r.count, r.sums[0]]).toEqual([5, 26000]);
    const out = reportTable(r);
    expect(out.columns).toEqual(['Nombre', 'Sueldo']);
    expect(out.rows[0]).toEqual(['Directivo', '']);
    expect(out.rows.at(-1)).toEqual(['Total: 5', 'Σ 26000']);
    expect(out.strong).toContain(out.rows.length - 1);
  });

  it('counts the shapes, and puts a report on the page as a group of cells', () => {
    const d = drawing();
    const count = reportTable(shapeReport(d, { columns: [], groupBy: '@shape' }));
    expect(count.columns).toEqual(['Texto']);
    expect(count.rows.map((r) => r[0])).toEqual(['Directivo', 'Subtotal: 1', 'Jefatura', 'Subtotal: 1', 'Puesto', 'Subtotal: 3', 'Total: 5']);
    const page = d.pages[0]!;
    const r = insertTable(page, count, 'Recuento', 100, 900);
    expect(r.shapes).toHaveLength(1 + 1 + 7);
    expect(r.page.groups!.length).toBe(1);
    // the table is not a shape of the diagram: it is not counted
    expect(shapeReport({ ...d, pages: [r.page] }, { columns: [] }).count).toBe(5);
    expect(r.page.shapes.find((s) => s.id === r.shapes[0])).toMatchObject({ text: 'Recuento', x: 100, y: 900 });
  });
});

describe('checking a drawing', () => {
  it('finds nothing wrong in the drawings of the templates', () => {
    for (const tpl of TEMPLATES) expect([tpl.id, checkDiagram(tpl.build()).map((i) => i.rule)]).toEqual([tpl.id, []]);
  });

  const chart = (build: (put: (stencil: string, text?: string) => string, join: (a: string, b: string | null, text?: string, dash?: 'dash') => string) => void): Page => {
    let p = newPage();
    let n = 0;
    build(
      (stencil, text = 'x') => {
        const r = addShape(p, stencil, 100 + (n % 5) * 200, 100 + Math.floor(n++ / 5) * 150, { text });
        p = r.page;
        return r.shape.id;
      },
      (a, b, text = '', dash) => {
        const id = `c${p.connectors.length}`;
        p = { ...p, connectors: [...p.connectors, { id, from: { shape: a, port: 'auto' }, to: b ? { shape: b, port: 'auto' } : { x: 5, y: 5 }, routing: 'elbow', stroke: '#000', strokeWidth: 1, dash: dash ?? 'solid', startArrow: 'none', endArrow: 'arrow', text, font: p.shapes[0]!.font }] };
        return id;
      },
    );
    return p;
  };

  it('applies the rules of flowcharts', () => {
    const p = chart((put, join) => {
      const a = put('terminator');
      const d = put('decision');
      const b = put('process', '');
      put('process');
      const e = put('terminator');
      join(a, d);
      join(d, b);
      join(b, e);
      join(e, b);
      join(b, null);
      join(a, d);
    });
    expect(checkPage(p).map((i) => i.rule).sort()).toEqual(['alone', 'double', 'flow-decision', 'flow-end', 'flow-label', 'flow-text', 'loose'].sort());
  });

  it('applies the rules of BPMN, without counting messages and data', () => {
    const p = chart((put, join) => {
      const start = put('bpmnStart');
      const task = put('bpmnTask');
      const gate = put('bpmnXor');
      const data = put('bpmnData');
      const end = put('bpmnEnd');
      const other = put('bpmnTask');
      join(task, start);
      join(task, gate);
      join(gate, end);
      join(end, other);
      join(task, data);
      join(other, task, '', 'dash');
    });
    expect(checkPage(p).map((i) => i.rule).sort()).toEqual(['bpmn-activity', 'bpmn-activity', 'bpmn-gateway', 'bpmn-start', 'bpmn-end'].sort());
    const none = chart((put, join) => join(put('bpmnTask'), put('bpmnTask')));
    expect(checkPage(none).map((i) => i.rule).filter((r) => r.startsWith('bpmn-no'))).toEqual(['bpmn-nostart', 'bpmn-noend']);
  });

  it('says which steps are outside the lanes, and leaves aside what it is told to', () => {
    const t = table(['ID', 'Siguiente', 'Función'], ['1', '2', 'A'], ['2', '', 'B']);
    let page = buildFromData(t, linkOf(t, 'flow')).page;
    const out = addShape(page, 'process', 2000, 2000, { text: 'fuera' });
    page = { ...out.page, connectors: [...out.page.connectors, { ...out.page.connectors[0]!, id: 'x', from: { shape: named(page, '2').id, port: 'auto' }, to: { shape: out.shape.id, port: 'auto' } }] };
    const issues = checkPage(page);
    expect(issues.map((i) => i.rule)).toEqual(['flow-in', 'flow-out', 'cross-lane']);
    expect(isIgnored({ ignored: ['cross-lane:*'] }, issues[2]!)).toBe(true);
    expect(isIgnored({ ignored: [issues[0]!.id] }, issues[0]!)).toBe(true);
    expect(isIgnored({}, issues[0]!)).toBe(false);
  });

  it('has nothing to say of a drawing without connections or of other kinds', () => {
    let p = addShape(newPage(), 'process', 100, 100).page;
    p = addShape(p, 'rect', 300, 100).page;
    expect(checkPage(p)).toEqual([]);
  });
});

describe('data, graphics and the check, to Visio and back', () => {
  it('keeps the rows, the link, the graphics and what was left aside; Visio gets what is seen', async () => {
    const data = org();
    let page = buildFromData(data, linkOf(data, 'org')).page;
    const luis = named(page, 'Luis').id;
    page = applyQuickStyle(page, [luis], { color: 'accent2', kind: 'filled' });
    const own = named(page, 'Luis').style;
    page = {
      ...page,
      graphics: [{ id: 'a', field: 'Sueldo', kind: 'color', low: 4000, high: 7000 }, { id: 'b', field: 'Sueldo', kind: 'bar' }, { id: 'c', field: 'Cargo', kind: 'text' }],
      ignored: ['flow-in:*', `alone:${luis}`, `double:${page.connectors[0]!.id}`],
    };
    const bytes = await exportVsdx({ ...newDiagram('d'), pages: [page] });
    const back = (await importVsdx(bytes)).diagram.pages[0]!;
    expect(back.shapes.map((s) => s.row).sort()).toEqual(['Ana', 'Luis', 'Marta', 'Pedro', 'Rosa']);
    expect(back.dataLink).toEqual(page.dataLink);
    expect(back.graphics).toEqual(page.graphics);
    expect(back.connectors.every((c) => c.linked)).toBe(true);
    const there = named(back, 'Luis');
    expect([there.style.fill, there.quick]).toEqual([own.fill, { color: 'accent2', kind: 'filled' }]);
    expect(back.ignored!.sort()).toEqual([`alone:${there.id}`, `double:${back.connectors[0]!.id}`, 'flow-in:*'].sort());
    expect(graphicsOf(back).size).toBe(5);
    // nothing to change after coming back
    expect(updateFromData(back, data).report).toEqual({ changed: 0, added: 0, removed: 0, kept: 0 });
    // Visio has the colours and the marks as shapes of its own
    const JSZip = (await import('jszip')).default;
    const xml = await (await JSZip.loadAsync(bytes)).file('visio/pages/page1.xml')!.async('string');
    expect((xml.match(/N="NovaMark"/g) ?? []).length).toBe([...graphicsOf(page).values()].reduce((n, g) => n + g.marks.length, 0));
    expect(xml).toContain(graphicsOf(page).get(luis)!.fill!.toUpperCase());
    expect(xml).toContain('Sueldo: 6000');
  });
});
