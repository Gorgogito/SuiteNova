import { PX_PER } from './units';
import type { PrintSetup, Unit } from './model';

/*
 * The cells of the sheet of a page that say its units, its scale and how it prints; shared by writing and reading.
 */

/** Visio measures in inches of drawing; these are the units of its `U` attribute. */
const VISIO_UNIT: Partial<Record<Unit, string>> = { mm: 'MM', cm: 'CM', in: 'IN', m: 'M', ft: 'FT' };
const NOVA_UNIT: Record<string, Unit> = { MM: 'mm', CM: 'cm', IN: 'in', IN_F: 'in', M: 'm', FT: 'ft', F: 'ft', F_I: 'ft' };
export const unitFromVisio = (u: string | undefined): Unit | undefined => (u ? NOVA_UNIT[u.toUpperCase()] : undefined);

/** One unit of paper and what it stands for, as `PageScale` and `DrawingScale` say it. */
export function scaleCells(units: Unit | undefined, scale: number): { page: [number, string?]; drawing: [number, string?] } {
  const unit = units && units !== 'px' ? units : undefined;
  if (!unit) return { page: [1], drawing: [scale] };
  // plans in metres are drawn on paper measured in centimetres, in feet on inches
  const paper: Unit = unit === 'm' ? 'cm' : unit === 'ft' ? 'in' : unit;
  const one = PX_PER[paper] / 96;
  return { page: [one, VISIO_UNIT[paper]], drawing: [one * scale, VISIO_UNIT[unit]] };
}

/** Windows paper codes. */
const PAPER_CODE: Record<string, number> = { Letter: 1, Legal: 5, A3: 8, A4: 9, A5: 11 };
const PAPER_NAME: Record<number, string> = { 1: 'Letter', 5: 'Legal', 8: 'A3', 9: 'A4', 11: 'A5' };

/** The print cells of a page: name, value and unit. */
export function printCells(p: PrintSetup): [string, number, string?][] {
  const margin = Math.round((p.margin / 96) * 1e6) / 1e6;
  return [
    ...(p.paper !== 'page' ? ([['PaperKind', PAPER_CODE[p.paper] ?? 9], ['PrintPageOrientation', p.landscape ? 2 : 1]] as [string, number][]) : []),
    ['OnPage', p.mode === 'fit' ? 1 : 0],
    ['PagesX', p.across],
    ['PagesY', p.down],
    ['ScaleX', p.scale / 100],
    ['ScaleY', p.scale / 100],
    ...(['PageLeftMargin', 'PageRightMargin', 'PageTopMargin', 'PageBottomMargin'].map((n) => [n, margin, 'IN']) as [string, number, string][]),
  ];
}

/** The print setup the cells of a sheet ask for; none when they only repeat what Visio does anyway. */
export function printFrom(get: (name: string) => number | undefined): PrintSetup | undefined {
  const kind = get('PaperKind');
  const fit = get('OnPage') === 1;
  const scale = get('ScaleX') ?? 1;
  const across = get('PagesX') ?? 1;
  const down = get('PagesY') ?? 1;
  if (kind === undefined && !fit && scale === 1) return undefined;
  const paper = kind !== undefined ? (PAPER_NAME[kind] ?? 'A4') : 'page';
  return {
    paper,
    landscape: get('PrintPageOrientation') === 2,
    mode: fit ? 'fit' : 'scale',
    scale: Math.min(1000, Math.max(5, Math.round(scale * 10000) / 100)),
    across: Math.min(10, Math.max(1, Math.round(across))),
    down: Math.min(10, Math.max(1, Math.round(down))),
    margin: Math.min(400, Math.max(0, Math.round((get('PageLeftMargin') ?? 0.25) * 96))),
  };
}
