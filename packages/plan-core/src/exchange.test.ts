// Page setup, the reports made by the user and what the XML for Microsoft Project needs to pass Microsoft's schema.
import { describe, expect, it } from 'vitest';
import {
  addTask, assignResource, buildCustomReport, currencyCode, dayOf, defaultPage, exportMspdi, fillPageText, importMspdi, newCustomReport, newProject, newResource, pageFieldCode, paperSize, parseProject, reportById, reportToCsv, reportToHtml,
  sanitizePage, sanitizeReports, schedule, serializeProject, setBaseline, timeOf, updateTask, type CustomReport, type Project,
} from './index';

function sample(): Project {
  let p = newProject('Obra', timeOf(dayOf(2026, 3, 2), 480));
  for (const [name, days] of [['Fase', 1], ['Corta', 2], ['Larga', 8], ['Hito', 0]] as [string, number][]) p = addTask(p, null, { name, duration: days * 480 }).project;
  const id = (n: string) => p.tasks.find((t) => t.name === n)!.id;
  for (const n of ['Corta', 'Larga']) p = updateTask(p, id(n), { outline: 2 });
  p = { ...p, resources: [{ ...newResource('Ana'), id: 'ana', rate: 10 }, { ...newResource('Beto'), id: 'beto', rate: 30 }, { ...newResource('Cemento'), id: 'cem', type: 'material', rate: 8 }] };
  p = assignResource(p, id('Corta'), 'ana');
  p = assignResource(p, id('Larga'), 'beto');
  p = assignResource(p, id('Larga'), 'cem', 5);
  return updateTask(p, id('Corta'), { percent: 100 });
}

describe('page setup', () => {
  it('knows the size of the sheet and of what its margins leave', () => {
    expect(paperSize(defaultPage())).toEqual({ width: 297, height: 210, innerWidth: 277, innerHeight: 190 });
    expect(paperSize({ ...defaultPage(), paper: 'letter', landscape: false })).toMatchObject({ width: 215.9, height: 279.4 });
  });

  it('fills the fields of headers and footers, in either language', () => {
    expect(fillPageText('&[Proyecto] · &[ page ] de &[PÁGINAS] &[Pages] &[Otra] &[Date]', { project: 'Obra', page: '2', pages: '5' })).toBe('Obra · 2 de 5 5 &[Otra] ');
    expect([pageFieldCode('statusDate'), pageFieldCode('pageOf', true)]).toEqual(['&[FechaDeEstado]', '&[PageOfPages]']);
  });

  it('is kept in the file, replacing what makes no sense', () => {
    const page = { ...defaultPage(), paper: 'a3' as const, fit: { wide: 2, tall: 3 }, header: { left: 'A', center: 'B', right: 'C' } };
    expect(parseProject(serializeProject({ ...sample(), page })).page).toEqual(page);
    const bad = sanitizePage({ paper: 'a9', landscape: 'x', margins: { top: 900, left: -4 }, scale: 4000, fit: { wide: 0, tall: 1000 }, header: { left: 'uno\ndos', center: 7 }, legend: 'no' })!;
    expect(bad).toMatchObject({ paper: 'a4', landscape: true, scale: 200, fit: { wide: 1, tall: 200 }, legend: true, header: { left: 'uno dos', center: '' } });
    expect(bad.margins).toMatchObject({ top: 70, left: 0, bottom: 10 });
    expect(sanitizePage(null)).toBeUndefined();
    expect(parseProject(serializeProject(sample())).page).toBeUndefined();
  });
});

describe('reports made by the user', () => {
  const choice = { filter: null, sort: null, desc: false, limit: null };
  const report: CustomReport = {
    id: 'r1',
    name: 'Mío',
    blocks: [
      { kind: 'text', text: 'Para <el> lunes' },
      { kind: 'table', title: 'Las caras', scope: 'task', columns: ['name', 'cost', 'duration', 'percent'], ...choice, sort: 'cost', desc: true, limit: 2 },
      { kind: 'kpis', metrics: ['tasks', 'done', 'cost', 'work', 'percent'] },
      { kind: 'chart', title: 'Trabajo', chart: 'bar', scope: 'task', fields: ['work'], ...choice },
      { kind: 'chart', title: 'Por recurso', chart: 'pie', scope: 'resource', fields: ['cost', 'work'], ...choice },
    ],
  };

  it('shows each block with the rows chosen, in the order given', () => {
    const p = sample();
    const r = buildCustomReport(report, p, schedule(p));
    expect(r.layout!.map((b) => b.kind)).toEqual(['text', 'table', 'kpis', 'chart', 'chart']);
    expect(r.tables[0]!.columns).toEqual(['Nombre', 'Costo', 'Duración', '% completado']);
    // sorted by cost: the summary holds the other two
    expect(r.tables[0]!.rows.map((x) => x[0])).toEqual(['Fase', 'Larga']);
    expect(r.kpis.map((k) => k.value)).toEqual(['3', '1', '2.120,00 €'.replace('.', ''), '80 h', `${schedule(p).percent} %`]);
    // a chart leaves the summaries out, and shows work in hours
    expect(r.charts[0]).toMatchObject({ categories: ['Corta', 'Larga', 'Hito'], unit: 'h', series: [{ name: 'Trabajo', data: [16, 64, 0] }] });
    // a pie takes one figure
    expect(r.charts[1]!.series.map((s) => s.name)).toEqual(['Costo']);
    expect(r.charts[1]!.categories).toEqual(['Ana', 'Beto', 'Cemento']);
  });

  it('filters tasks with the filters of the program and of the project', () => {
    const p = { ...sample(), filters: [{ id: 'mine', name: 'Sin avance', mode: 'and' as const, criteria: [{ field: 'percent', op: 'eq' as const, value: 0 }] }] };
    const rows = (filter: string) => buildCustomReport({ id: 'x', name: 'x', blocks: [{ kind: 'table', title: 't', scope: 'task', columns: ['name'], ...choice, filter }] }, p, schedule(p)).tables[0]!.rows.map((r) => String(r[0]).trim());
    expect(rows('milestones')).toEqual(['Hito']);
    expect(rows('mine')).toEqual(['Larga', 'Hito']);
    expect(rows('no existe')).toHaveLength(4);
  });

  it('is exported in its order, with its text, and found by its id', () => {
    const p = { ...sample(), reports: [report] };
    const r = reportById('r1', p, schedule(p));
    const html = reportToHtml(r, { project: 'Obra' });
    expect(['Para &lt;el&gt; lunes', 'Las caras', 'class="kpis"', '<figure>'].map((x) => html.indexOf(x))).toEqual([...['Para &lt;el&gt; lunes', 'Las caras', 'class="kpis"', '<figure>'].map((x) => html.indexOf(x))].sort((a, b) => a - b));
    const csv = reportToCsv(r);
    expect(csv.indexOf('Para <el> lunes')).toBeLessThan(csv.indexOf('Las caras'));
    expect(csv.indexOf('Las caras')).toBeLessThan(csv.indexOf('Por recurso'));
    expect(reportById('cost', p, schedule(p)).id).toBe('cost');
    expect(reportById('borrado', p, schedule(p)).id).toBe('overview');
  });

  it('prints on the paper of the page setup, and previews as a sheet', () => {
    const p = sample();
    const r = reportById('cost', p, schedule(p));
    const page = { ...defaultPage(), paper: 'legal' as const, landscape: false };
    expect(reportToHtml(r, { project: 'Obra', page })).toContain('@page{size:215.9mm 355.6mm;margin:10mm 10mm 10mm 10mm}');
    expect(reportToHtml(r, { project: 'Obra', page })).not.toContain('@media screen');
    expect(reportToHtml(r, { project: 'Obra', page, preview: 500 })).toContain('@media screen');
    expect(reportToHtml(r, { project: 'Obra' })).not.toContain('@page');
  });

  it('is kept in the file, leaving out what is not understood', () => {
    const p = { ...sample(), reports: [report, { ...newCustomReport('Otro'), id: 'r2' }] };
    expect(parseProject(serializeProject(p)).reports).toEqual(p.reports);
    const bad = sanitizeReports([{ name: 7, blocks: [{ kind: 'nada' }, { kind: 'kpis', metrics: ['cost', 'x'] }, { kind: 'chart', chart: 'radar', limit: -2 }] }, { name: 'sin bloques' }]);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ name: 'Informe', blocks: [{ kind: 'kpis', metrics: ['cost'] }, { kind: 'chart', chart: 'bar', scope: 'task', limit: null, fields: [] }] });
    expect(parseProject(serializeProject(sample())).reports).toBeUndefined();
  });
});

describe('the XML for Project and the schema of Microsoft', () => {
  const build = () => {
    let p = sample();
    p = { ...p, currency: 'S/', statusDate: timeOf(dayOf(2026, 3, 6), 1020), customFields: [{ id: 'z', name: 'Zona', target: 'task', type: 'text' }], resources: p.resources.map((r) => (r.id === 'cem' ? { ...r, rates: [{ table: 1, from: null, rate: 9, overtimeRate: 0, costPerUse: 0 }] } : r)) };
    p = { ...p, calendars: [{ ...p.calendars[0]!, exceptions: [{ from: dayOf(2026, 3, 19), to: dayOf(2026, 3, 19), name: 'Feriado', periods: [] }] }] };
    p = updateTask(p, p.tasks[2]!.id, { custom: { z: 'N' } });
    return setBaseline(p, schedule(p), 0, timeOf(dayOf(2026, 3, 1), 480));
  };
  /** Where each of these begins inside the first piece of the file that holds them all. */
  const inOrder = (xml: string, from: string, names: string[]) => {
    const start = xml.indexOf(from);
    const at = names.map((n) => xml.indexOf(`<${n}>`, start));
    expect(at.every((x) => x >= 0), names.join()).toBe(true);
    expect(at, names.join(' ')).toEqual([...at].sort((a, b) => a - b));
  };

  it('writes the elements in the order of the schema, with the code of the currency', () => {
    const xml = exportMspdi(build(), { extendedFields: true });
    inOrder(xml, '<Project', ['CurrencySymbol', 'CurrencyCode', 'CalendarUID', 'DefaultStartTime', 'DefaultFinishTime', 'MinutesPerDay', 'MinutesPerWeek', 'DaysPerMonth', 'StatusDate', 'ProjectExternallyEdited']);
    expect(xml).toContain('<CurrencyCode>PEN</CurrencyCode>');
    inOrder(xml, '<Exception>', ['TimePeriod', 'Name', 'DayWorking']);
    inOrder(xml, '<Tasks>', ['Start', 'Finish', 'Summary']);
    inOrder(xml, '<Name>Larga</Name>', ['ExtendedAttribute', 'Baseline']);
  });

  it('writes the rates of materials with the formats the schema allows', () => {
    const xml = exportMspdi(build());
    expect(xml).not.toContain('<StandardRateFormat>0</StandardRateFormat>');
    const material = xml.slice(xml.indexOf('<Name>Cemento</Name>'), xml.indexOf('</Resource>', xml.indexOf('<Name>Cemento</Name>')));
    expect(material).toContain('<StandardRateFormat>8</StandardRateFormat>');
    expect(material.slice(material.indexOf('<Rates>'))).not.toContain('StandardRateFormat');
    const back = importMspdi(xml).project.resources.find((r) => r.name === 'Cemento')!;
    expect([back.type, back.rate, back.rates?.[0]?.rate]).toEqual(['material', 8, 9]);
  });

  it('marks as inserted only a project that Project can open', () => {
    const p = sample();
    const withFile = (path: string | null, name = 'Otro') => exportMspdi(updateTask(p, p.tasks[0]!.id, { subproject: { name, path } }));
    for (const xml of [withFile('C:\\x\\otro.novaplan'), withFile('C:\\x\\otro.xml'), withFile(null)]) {
      expect(xml).not.toContain('IsSubproject');
      expect(xml).not.toContain('SubprojectName');
      expect(importMspdi(xml).project.tasks.map((x) => x.name)).toEqual(p.tasks.map((x) => x.name));
    }
    // one that came from Project keeps its mark both ways
    expect(withFile('C:\\obra\\Cimientos.MPP')).toContain('<SubprojectName>C:\\obra\\Cimientos.MPP</SubprojectName>');
    const back = importMspdi(withFile(null, 'D:\\obra\\a.mpp')).project;
    expect(back.tasks[0]!.subproject?.name).toBe('D:\\obra\\a.mpp');
    expect(exportMspdi(back)).toContain('<IsSubproject>1</IsSubproject>');
  });

  it('tells Project that a task with its own calendar leaves those of its resources aside', () => {
    const p = sample();
    const night = { ...p.calendars[0]!, id: 'night', name: 'Noche' };
    const own = updateTask({ ...p, calendars: [...p.calendars, night] }, p.tasks[2]!.id, { calendar: 'night', notes: 'n' });
    const taskOf = (xml: string, name: string) => xml.slice(xml.indexOf(`<Name>${name}</Name>`, xml.indexOf('<Tasks>')), xml.indexOf('</Task>', xml.indexOf(`<Name>${name}</Name>`, xml.indexOf('<Tasks>'))));
    const xml = exportMspdi(own);
    expect(taskOf(xml, 'Larga')).toContain('<IgnoreResourceCalendar>1</IgnoreResourceCalendar>');
    inOrder(xml, '<Name>Larga</Name>', ['CalendarUID', 'IgnoreResourceCalendar', 'Notes']);
    // only that task: one without a calendar of its own follows its resources in Project
    expect(xml.split('<IgnoreResourceCalendar>')).toHaveLength(2);
    // a project that waits for its resources says nothing
    expect(exportMspdi({ ...own, resourceCalendars: true })).not.toContain('IgnoreResourceCalendar');
  });

  it('gives a currency code for the usual symbols and none in particular for the others', () => {
    expect(['€', '$', 'S/', '£', 'MXN', 'pesos'].map(currencyCode)).toEqual(['EUR', 'USD', 'PEN', 'GBP', 'MXN', 'XXX']);
  });
});
