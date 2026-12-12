import { readRangeValues, type ChartDef } from '@suitenova/calc-engine';
import type { CalcDoc } from './doc';

export interface Recommendation {
  /** The chart type (preset id). */
  id: string;
  /** Why it suits the data, for the person to read. */
  reason: string;
  chart: ChartDef;
}

/**
 * Insert > Recommended Charts: the kinds that suit the selected data, each with the chart it would make. The choice follows the shape
 * of the data (how many series and categories, whether the categories are dates, text or numbers, whether the values are all positive).
 */
export function recommendCharts(doc: CalcDoc): Recommendation[] {
  const base = doc.draftChart('column');
  if (typeof base === 'string') return [];
  const first = base.series[0]!;
  const cats = readRangeValues(doc.wb, first.categories, doc.activeSheetId);
  const vals = base.series.map((s) => readRangeValues(doc.wb, s.values, doc.activeSheetId).filter((v): v is number => typeof v === 'number'));
  const n = base.series.length;
  const m = Math.max(...vals.map((v) => v.length), 0);
  const allPositive = vals.every((v) => v.every((x) => x > 0));
  const textCats = cats.filter((c) => typeof c === 'string' && c !== '').length;
  const dateLike = !!first.categories && /[dmy]/i.test(doc.wb.styles.get(doc.wb.getCell(doc.activeSheetId, doc.activeRange.r1 + 1, doc.activeRange.c1)?.style ?? 0).numFmt ?? '');
  const numericCats = !!first.categories && cats.length > 0 && textCats === 0;
  const longLabels = cats.some((c) => typeof c === 'string' && c.length > 12);

  const want: [string, string][] = [];
  // dates along the first column: the evolution comes first, and parts of a whole make no sense
  if (dateLike) want.push(['line', 'Muestra cómo cambian los valores a lo largo de una secuencia.']);
  if (!dateLike && n === 1 && m >= 2 && m <= 8 && allPositive) want.push(['pie', 'Un solo grupo de valores positivos: muestra qué parte del total es cada categoría.']);
  want.push(['column', 'Compara los valores entre categorías.']);
  if (dateLike || m >= 10) want.push(['line', 'Muestra cómo cambian los valores a lo largo de una secuencia.']);
  if (longLabels || m >= 8) want.push(['bar', 'Las barras horizontales dejan sitio a los nombres largos.']);
  if (n >= 2) want.push(['columnStacked', 'Muestra el total de cada categoría y lo que aporta cada serie.']);
  if (n >= 2) want.push(['line', 'Compara cómo evoluciona cada serie.']);
  if (dateLike || (n >= 2 && m >= 6)) want.push(['area', 'Destaca el volumen acumulado en el tiempo.']);
  if (numericCats && m >= 3) want.push(['scatter', 'Los valores de la primera columna son números: muestra la relación entre dos variables.']);
  if (!dateLike && n === 1 && m >= 2 && m <= 12 && allPositive) want.push(['doughnut', 'Como el circular, con un hueco en el centro.']);
  if (n >= 2) want.push(['combo', 'Combina columnas y líneas: útil si las series tienen escalas distintas.']);

  const seen = new Set<string>();
  const out: Recommendation[] = [];
  for (const [id, reason] of want) {
    if (seen.has(id)) continue;
    const chart = doc.draftChart(id);
    if (typeof chart === 'string') continue;
    seen.add(id);
    out.push({ id, reason, chart });
    if (out.length >= 8) break;
  }
  return out;
}
