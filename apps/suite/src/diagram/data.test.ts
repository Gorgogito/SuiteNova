import { Workbook } from '@suitenova/calc-engine';
import { getLocale, setLocale, t } from '@suitenova/core-ui';
import { RULES, buildFromData, checkDiagram, cleanTable, guessColumns, newDiagram, newPage, reportTable, shapeReport, setPageTheme, diagramThemes, type Page } from '@suitenova/diagram-core';
import { readXlsx, writeXlsx } from '@suitenova/xlsx-io';
import { describe, expect, it } from 'vitest';
import { DiagramCtl } from './ctl';
import { decodeText, readDataFile, workbookRows } from './data-read';
import { reportWorkbook } from './dlg-report';
import './messages';
import './messages-more';
import './messages-more2';
import './messages-image';
import './messages-comments';
import './messages-draw';
import './messages-text';
import './messages-look';
import './messages-templates';
import './messages-data';

const bytes = (s: string) => new TextEncoder().encode(s);
const org = () => cleanTable([['Nombre', 'Depende de', 'Sueldo'], ['Ana', '', '9000'], ['Luis', 'Ana', '6000']]).table;
const made = () => {
  const table = org();
  return buildFromData(table, { file: 'Equipo.csv', kind: 'org', key: 'Nombre', ...guessColumns(table, 'org'), updated: '2026-11-29T10:00:00Z' }).page;
};

describe('files of data', () => {
  it('reads text with commas, semicolons or tabs, in UTF-8 or in the encoding of Windows', async () => {
    expect((await readDataFile('a.csv', bytes('﻿Id;Año\r\n1;"dos; tres"\r\n'))).sheets[0]!.rows).toEqual([['Id', 'Año'], ['1', 'dos; tres']]);
    expect((await readDataFile('a.tsv', bytes('Id\tx,y\n1\t2'))).sheets[0]!.rows).toEqual([['Id', 'x,y'], ['1', '2']]);
    expect(decodeText(new Uint8Array([0x41, 0xf1, 0x6f]))).toBe('Año');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe('A');
  });

  it('says why a file cannot be read', async () => {
    await expect(readDataFile('a.xls', bytes('x'))).rejects.toThrow('.xlsx');
    await expect(readDataFile('a.xlsx', bytes('no'))).rejects.toThrow('válido');
    await expect(readDataFile('a.csv', bytes('\n\n'))).rejects.toThrow('vacío');
    await expect(readDataFile('a.csv', new Uint8Array([1, 0, 2, 0]))).rejects.toThrow('separadores');
  });

  it('reads the sheets of a workbook with dates, numbers and booleans as texts', async () => {
    const wb = new Workbook();
    const first = wb.sheets[0]!;
    wb.setInput(first.id, 0, 0, 'Nombre');
    wb.setInput(first.id, 0, 1, 'Alta');
    wb.setInput(first.id, 1, 0, 'Ana');
    wb.setCell(first.id, 1, 1, { value: 46355, style: wb.styles.intern({ numFmt: 'dd/mm/yyyy' }) });
    wb.setCell(first.id, 1, 2, { value: 0.1 + 0.2, style: 0 });
    wb.setCell(first.id, 1, 3, { value: true, style: 0 });
    wb.addSheet('Vacía');
    const other = wb.addSheet('Otra');
    wb.setInput(other.id, 0, 0, 'x');
    const file = await readDataFile('libro.xlsx', await writeXlsx(wb));
    expect(file.sheets.map((s) => s.name)).toEqual(['Hoja1', 'Otra']);
    expect(file.sheets[0]!.rows[1]).toEqual(['Ana', '2026-11-29', '0.3', 'Sí']);
    expect(workbookRows(wb)).toHaveLength(2);
  });

  it('writes a report as a workbook that opens again', async () => {
    const d = { ...newDiagram('d'), pages: [made()] };
    const table = reportTable(shapeReport(d, { columns: ['Nombre', 'Sueldo'], sum: ['Sueldo'] }));
    const { workbook } = await readXlsx(await reportWorkbook(table, 'Informe: de [formas]'));
    expect(workbook.sheets[0]!.name).toBe('Informe  de  formas ');
    expect(workbookRows(workbook)[0]!.rows).toEqual([['Nombre', 'Sueldo'], ['Ana', '9000'], ['Luis', '6000'], ['Total: 2', 'Σ 15000']]);
    expect(workbook.sheets[0]!.cells.get(16384 + 1)!.value).toBe(9000);
  });
});

describe('data in the application', () => {
  it('takes an empty page for the drawing, and another page when there is something', () => {
    const ctl = new DiagramCtl();
    const first = ctl.pageId;
    ctl.addDataPage(made());
    expect([ctl.diagram.pages.length, ctl.pageId, ctl.basePage.name, ctl.diagram.name]).toEqual([1, first, 'Equipo', 'Equipo']);
    ctl.addDataPage(made());
    expect(ctl.diagram.pages.map((p) => p.name)).toEqual(['Equipo', 'Equipo (2)']);
    expect(ctl.basePage.name).toBe('Equipo (2)');
    ctl.undo();
    expect(ctl.diagram.pages).toHaveLength(1);
  });

  it('does not give the row of a shape to its copies, but keeps it for what is cut and pasted back', () => {
    const ctl = new DiagramCtl();
    ctl.addDataPage(made());
    const rows = () => ctl.basePage.shapes.map((s) => s.row ?? '-');
    ctl.setSelection(ctl.basePage.shapes.map((s) => s.id), ctl.basePage.connectors.map((c) => c.id));
    ctl.duplicate();
    expect(rows()).toEqual(['Ana', 'Luis', '-', '-']);
    expect(ctl.basePage.connectors.map((c) => !!c.linked)).toEqual([true, false]);
    ctl.undo();
    ctl.setSelection(ctl.basePage.shapes.map((s) => s.id), ctl.basePage.connectors.map((c) => c.id));
    ctl.copy();
    ctl.paste();
    expect(rows()).toEqual(['Ana', 'Luis', '-', '-']);
    ctl.undo();
    ctl.setSelection(ctl.basePage.shapes.map((s) => s.id), ctl.basePage.connectors.map((c) => c.id));
    ctl.cut();
    ctl.paste();
    expect(rows()).toEqual(['Ana', 'Luis']);
    expect(ctl.basePage.connectors[0]!.linked).toBe(true);
    // pasted a second time they are copies; on another page too
    ctl.paste();
    expect(rows()).toEqual(['Ana', 'Luis', '-', '-']);
    ctl.newPage();
    ctl.paste();
    expect(rows()).toEqual(['-', '-']);
  });

  it('keeps the theme of the page it follows', () => {
    const ctl = new DiagramCtl();
    ctl.addStencil('rect');
    ctl.edit((p: Page) => setPageTheme(p, diagramThemes()[1]!));
    ctl.addDataPage(made());
    expect(ctl.basePage.theme).toBeDefined();
    expect(ctl.basePage.theme).toEqual(ctl.diagram.pages[0]!.theme);
  });

  it('sets graphics, puts a legend and a report, each in one step', () => {
    const ctl = new DiagramCtl();
    ctl.addDataPage(made());
    ctl.setGraphics([{ id: 'g', field: 'Sueldo', kind: 'color' }]);
    const shapes = ctl.basePage.shapes.length;
    ctl.insertLegend('g');
    expect(ctl.basePage.shapes.length).toBeGreaterThan(shapes);
    expect(ctl.selShapes.length).toBe(ctl.basePage.shapes.length - shapes);
    const width = ctl.basePage.width;
    ctl.undo();
    expect(ctl.basePage.shapes.length).toBe(shapes);
    const left = ctl.insertReport(reportTable(shapeReport(ctl.diagram, { columns: ['@text'] })), 'Informe');
    expect(left).toBe(0);
    const bottom = Math.max(...ctl.basePage.shapes.map((s) => s.y + s.h));
    expect(ctl.basePage.height).toBeGreaterThanOrEqual(bottom);
    expect(ctl.basePage.width).toBeGreaterThanOrEqual(Math.min(width, 100));
    ctl.setGraphics([]);
    expect(ctl.basePage.graphics).toBeUndefined();
    const dirtyBefore = ctl.diagram;
    ctl.setGraphics([]);
    expect(ctl.diagram).toBe(dirtyBefore);
  });

  it('shows an issue, leaves it aside and brings it back', () => {
    const ctl = new DiagramCtl();
    ctl.addDataPage(made());
    ctl.addStencil('process');
    ctl.newPage();
    const issue = checkDiagram(ctl.diagram)[0]!;
    expect(issue.rule).toBe('alone');
    ctl.showIssue(issue);
    expect([ctl.pageId, ctl.selShapes, ctl.reveal?.id]).toEqual([issue.page, [issue.shape], issue.shape]);
    ctl.ignoreIssue(issue, false);
    expect(ctl.basePage.ignored).toEqual([issue.id]);
    ctl.ignoreIssue(issue, true);
    ctl.restoreIssue(issue);
    expect(ctl.basePage.ignored).toBeUndefined();
    ctl.togglePane('check');
    expect(ctl.pane).toBe('check');
  });

  it('has the messages of the rules and the notes in English', () => {
    const before = getLocale();
    setLocale('en');
    try {
      const missing = RULES.map((r) => r.message).filter((m) => t(m) === m);
      for (const text of ['Esta página no está vinculada a datos.', 'Depende de', 'Sin función', '(sin valor)']) if (t(text) === text) missing.push(text);
      expect(missing).toEqual([]);
      expect(newPage().name).toBeTruthy();
    } finally {
      setLocale(before);
    }
  });
});
