import type { Page, Unit } from './model';

/*
 * Measures. Everything is kept in pixels of paper (96 per inch); a page can show them in another unit and, as a plan,
 * at a scale: how many real units one unit of paper stands for.
 */

export const UNITS: Unit[] = ['px', 'mm', 'cm', 'in', 'm', 'ft'];
export const PX_PER: Record<Unit, number> = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, m: 96 / 0.0254, ft: 96 * 12 };
const DECIMALS: Record<Unit, number> = { px: 0, mm: 1, cm: 2, in: 3, m: 3, ft: 3 };

export const unitOf = (p: Pick<Page, 'units'>): Unit => p.units ?? 'px';
export const scaleOf = (p: Pick<Page, 'scale'>): number => p.scale ?? 1;

/** Pixels of paper in the units of the page, at its scale. */
export const toUnit = (p: Pick<Page, 'units' | 'scale'>, px: number): number => (px * scaleOf(p)) / PX_PER[unitOf(p)];
export const fromUnit = (p: Pick<Page, 'units' | 'scale'>, v: number): number => (v * PX_PER[unitOf(p)]) / scaleOf(p);

/** A measure as it is shown: without more decimals than the unit needs. */
export function showUnit(p: Pick<Page, 'units' | 'scale'>, px: number): string {
  const k = 10 ** DECIMALS[unitOf(p)];
  return String(Math.round(toUnit(p, px) * k) / k);
}

/** The first of 1, 2, 5, 10, 20, 50… (also 0.1, 0.2…) that is not under `min`. */
export function niceStep(min: number): number {
  if (!(min > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(min));
  const step = [1, 2, 5, 10].find((k) => k * base >= min * (1 - 1e-9))! * base;
  return Number(step.toPrecision(12));
}
