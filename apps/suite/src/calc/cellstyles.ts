/** The built-in cell styles of Excel (Home > Cell Styles): a look applied to the selection. */
import type { Style } from '@suitenova/calc-engine';

export type StylePatch = Partial<Record<keyof Style, unknown>>;
export interface CellStyleDef {
  id: string;
  label: string;
  group: 'Bueno, malo y neutral' | 'Datos y modelo' | 'Títulos y encabezados' | 'Estilos de celdas temáticos' | 'Formato de número';
  patch: StylePatch;
}

const line = (color: string, style: 'thin' | 'medium' | 'thick' | 'double' = 'thin') => ({ style, color });
const box = (color: string) => ({ top: line(color), right: line(color), bottom: line(color), left: line(color) });

/** Everything a style can set, cleared: «Normal» starts from here. */
const CLEAR: StylePatch = { numFmt: undefined, bold: undefined, italic: undefined, underline: undefined, strike: undefined, color: undefined, bg: undefined, fontSize: undefined, top: undefined, right: undefined, bottom: undefined, left: undefined };

const ACCENTS: [string, string][] = [['1', '#4472C4'], ['2', '#ED7D31'], ['3', '#A5A5A5'], ['4', '#FFC000'], ['5', '#5B9BD5'], ['6', '#70AD47']];
const mix = (hex: string, t: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v + (255 - v) * t);
  return '#' + [c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
};

export const CELL_STYLES: CellStyleDef[] = [
  { id: 'normal', label: 'Normal', group: 'Bueno, malo y neutral', patch: { ...CLEAR } },
  { id: 'good', label: 'Bueno', group: 'Bueno, malo y neutral', patch: { ...CLEAR, bg: '#c6efce', color: '#006100' } },
  { id: 'bad', label: 'Incorrecto', group: 'Bueno, malo y neutral', patch: { ...CLEAR, bg: '#ffc7ce', color: '#9c0006' } },
  { id: 'neutral', label: 'Neutral', group: 'Bueno, malo y neutral', patch: { ...CLEAR, bg: '#ffeb9c', color: '#9c5700' } },
  { id: 'calc', label: 'Cálculo', group: 'Datos y modelo', patch: { ...CLEAR, bg: '#f2f2f2', color: '#fa7d00', bold: true, ...box('#7f7f7f') } },
  { id: 'check', label: 'Celda de comprobación', group: 'Datos y modelo', patch: { ...CLEAR, bg: '#a5a5a5', color: '#ffffff', bold: true, top: line('#3f3f3f', 'double'), right: line('#3f3f3f', 'double'), bottom: line('#3f3f3f', 'double'), left: line('#3f3f3f', 'double') } },
  { id: 'explain', label: 'Texto explicativo', group: 'Datos y modelo', patch: { ...CLEAR, color: '#7f7f7f', italic: true } },
  { id: 'input', label: 'Entrada', group: 'Datos y modelo', patch: { ...CLEAR, bg: '#ffcc99', color: '#3f3f76', ...box('#7f7f7f') } },
  { id: 'linked', label: 'Celda vinculada', group: 'Datos y modelo', patch: { ...CLEAR, color: '#fa7d00', bottom: line('#ff8001', 'double') } },
  { id: 'note', label: 'Nota', group: 'Datos y modelo', patch: { ...CLEAR, bg: '#ffffcc', ...box('#b2b2b2') } },
  { id: 'output', label: 'Salida', group: 'Datos y modelo', patch: { ...CLEAR, bg: '#f2f2f2', color: '#3f3f3f', bold: true, ...box('#3f3f3f') } },
  { id: 'warning', label: 'Texto de advertencia', group: 'Datos y modelo', patch: { ...CLEAR, color: '#ff0000' } },
  { id: 'title', label: 'Título', group: 'Títulos y encabezados', patch: { ...CLEAR, bold: true, fontSize: 18, color: '#44546a' } },
  { id: 'h1', label: 'Título 1', group: 'Títulos y encabezados', patch: { ...CLEAR, bold: true, fontSize: 15, color: '#44546a', bottom: line('#4472c4', 'thick') } },
  { id: 'h2', label: 'Título 2', group: 'Títulos y encabezados', patch: { ...CLEAR, bold: true, fontSize: 13, color: '#44546a', bottom: line('#acccf9', 'thick') } },
  { id: 'h3', label: 'Título 3', group: 'Títulos y encabezados', patch: { ...CLEAR, bold: true, color: '#44546a', bottom: line('#8eaadb', 'medium') } },
  { id: 'h4', label: 'Título 4', group: 'Títulos y encabezados', patch: { ...CLEAR, bold: true, color: '#44546a' } },
  { id: 'total', label: 'Total', group: 'Títulos y encabezados', patch: { ...CLEAR, bold: true, top: line('#4472c4'), bottom: line('#4472c4', 'double') } },
  ...[20, 40, 60].flatMap((pct) =>
    ACCENTS.map(([n, hex]): CellStyleDef => ({ id: `accent${n}-${pct}`, label: `${pct}% - Énfasis${n}`, group: 'Estilos de celdas temáticos', patch: { ...CLEAR, bg: mix(hex, 1 - pct / 100), ...(pct === 60 ? { color: '#ffffff' } : {}) } })),
  ),
  ...ACCENTS.map(([n, hex]): CellStyleDef => ({ id: `accent${n}`, label: `Énfasis${n}`, group: 'Estilos de celdas temáticos', patch: { ...CLEAR, bg: hex, color: '#ffffff' } })),
  { id: 'thousands', label: 'Millares', group: 'Formato de número', patch: { numFmt: '#,##0.00' } },
  { id: 'thousands0', label: 'Millares [0]', group: 'Formato de número', patch: { numFmt: '#,##0' } },
  { id: 'currency', label: 'Moneda', group: 'Formato de número', patch: { numFmt: '#,##0.00 "€"' } },
  { id: 'currency0', label: 'Moneda [0]', group: 'Formato de número', patch: { numFmt: '#,##0 "€"' } },
  { id: 'percent', label: 'Porcentual', group: 'Formato de número', patch: { numFmt: '0%' } },
];
