import { CT_CHARTEX, chartParts as coreParts, readChartPart, type ChartGrid, type ChartReadOptions, type ChartSpec } from '@suitenova/chart-core';
import type { Theme } from '../types';

/* Los gráficos de PowerPoint son los del motor compartido (chart-core): ver `chart-core/src/dml/part.ts`. */

export { CT_CHARTEX, readChartPart };
export const CT_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const SLOTS = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'] as const;

/** Cómo leer los gráficos de una diapositiva que usa `theme`. */
export const chartOptions = (theme: Theme | undefined): ChartReadOptions => ({ auto: true, ...(theme ? { theme: SLOTS.map((k) => theme.colors[k].replace('#', '')) } : {}) });

/** Las partes de un gráfico nuevo o editado, en la forma que entiende `copyRaw` (ruta → bytes). */
export const chartParts = (spec: ChartSpec, grid: ChartGrid, book: Uint8Array): Record<string, Uint8Array> => coreParts(spec, grid, book, 'ppt');
