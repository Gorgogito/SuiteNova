/** What-if parts of a sheet: data tables (`<f t="dataTable">`) and scenarios (`<scenarios>`). */
import { formatA1, parseA1, type CellRef, type DataTableDef, type Scenario, type Sheet } from '@suitenova/calc-engine';
import { asArray, attr, escapeXml, type XNode } from './xml';

const flag = (v: string | undefined): boolean => v === '1' || v === 'true';
const ref = (c: CellRef): string => formatA1(c.row, c.col);
const cellOf = (s: string | undefined): CellRef | undefined => {
  const a = s ? parseA1(s.toUpperCase()) : null;
  return a ? { row: a.row, col: a.col } : undefined;
};

/** The `<f>` of the top-left cell of a block of results. */
export function dataTableFormula(d: DataTableDef): string {
  const r = d.ref;
  const range = `${formatA1(r.r1, r.c1)}:${formatA1(r.r2, r.c2)}`;
  if (d.dt2D) return `<f t="dataTable" ref="${range}" dt2D="1" dtr="1" r1="${d.rowInput ? ref(d.rowInput) : ''}" r2="${d.colInput ? ref(d.colInput) : ''}"/>`;
  const input = d.dtr ? d.rowInput : d.colInput;
  return `<f t="dataTable" ref="${range}" dt2D="0" dtr="${d.dtr ? 1 : 0}" r1="${input ? ref(input) : ''}" ca="1"/>`;
}

export function parseDataTable(f: XNode, rect: { r1: number; c1: number; r2: number; c2: number }): DataTableDef {
  const dt2D = flag(attr(f, 'dt2D'));
  const dtr = flag(attr(f, 'dtr'));
  const r1 = cellOf(attr(f, 'r1'));
  const r2 = cellOf(attr(f, 'r2'));
  if (dt2D) return { ref: rect, dt2D, dtr: true, rowInput: r1, colInput: r2 };
  return dtr ? { ref: rect, dt2D, dtr, rowInput: r1 } : { ref: rect, dt2D, dtr, colInput: r1 };
}

export function scenariosXml(sheet: Sheet): string {
  const list = sheet.scenarios;
  if (!list?.length) return '';
  const all = list.flatMap((s) => s.cells);
  const sq = all.length ? ` sqref="${[...new Set(all.map((c) => formatA1(c.row, c.col)))].join(' ')}"` : '';
  return (
    `<scenarios current="0" show="0"${sq}>` +
    list
      .map((s) => `<scenario name="${escapeXml(s.name)}" count="${s.cells.length}"${s.comment ? ` comment="${escapeXml(s.comment)}"` : ''}>${s.cells.map((c) => `<inputCells r="${formatA1(c.row, c.col)}" val="${escapeXml(c.value)}"/>`).join('')}</scenario>`)
      .join('') +
    '</scenarios>'
  );
}

export function parseScenarios(node: XNode | undefined): Scenario[] {
  if (node === undefined) return [];
  const out: Scenario[] = [];
  for (const sc of asArray(node.scenario)) {
    const cells = asArray(sc.inputCells).flatMap((ic) => {
      const c = cellOf(attr(ic, 'r'));
      return c ? [{ ...c, value: attr(ic, 'val') ?? '' }] : [];
    });
    out.push({ name: attr(sc, 'name') ?? '', comment: attr(sc, 'comment') ?? '', cells });
  }
  return out;
}
