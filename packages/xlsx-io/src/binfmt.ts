// Conditional formatting of binary workbooks: the differential formats (DXF) and the rule records
// that .xls and .xlsb share in meaning.
import type { CFFormat, CFOperator, CFRule, CFValue, IconSetName, Rect, RelPeriod } from '@suitenova/calc-engine';
import { borderOf, brtColor, indexedColor } from './binstyle';
import { ICON_FROM_FILE } from './filter-cf-io';

const BORDER_STYLES = [undefined, 'thin', 'medium', 'dashed', 'dotted', 'thick', 'double', 'hair'] as const;
const DEFAULT_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];

/** A BrtDXF: a count of properties, each with its type and total size. */
export function parseBinDxf(d: DataView, theme: string[] = DEFAULT_THEME): CFFormat {
  const f: CFFormat = {};
  const n = d.getUint16(4, true);
  let p = 6;
  let bold = false;
  const border = (key: 'top' | 'bottom' | 'left' | 'right', at: number, size: number) => {
    const style = size >= 14 ? BORDER_STYLES[d.getUint16(at + 8, true)] : undefined;
    if (!style) return;
    const c = brtColor(d, at, theme);
    f[key] = { style, ...(c ? { color: c } : {}) };
  };
  for (let k = 0; k < n && p + 4 <= d.byteLength; k++) {
    const type = d.getUint16(p, true);
    const size = d.getUint16(p + 2, true);
    const at = p + 4;
    switch (type) {
      case 2: {
        const c = brtColor(d, at, theme);
        if (c) f.bg = c;
        break;
      }
      case 1: {
        const c = brtColor(d, at, theme);
        if (c && !f.bg) f.bg = c;
        break;
      }
      case 5: {
        const c = brtColor(d, at, theme);
        if (c) f.color = c;
        break;
      }
      case 6: border('top', at, size); break;
      case 7: border('bottom', at, size); break;
      case 8: border('left', at, size); break;
      case 9: border('right', at, size); break;
      case 25: bold = d.getUint16(at, true) >= 700; break;
      case 26: if (d.getUint16(at, true)) f.underline = true; break;
      case 28: if (d.getUint8(at)) f.italic = true; break;
      case 29: if (d.getUint8(at)) f.strike = true; break;
      case 38: {
        const cch = d.getUint16(at, true);
        let s = '';
        for (let i = 0; i < cch; i++) s += String.fromCharCode(d.getUint16(at + 2 + i * 2, true));
        if (s) f.numFmt = s;
        break;
      }
    }
    if (size < 4) break;
    p += size;
  }
  if (bold) f.bold = true;
  return f;
}

const OPERATORS: (CFOperator | undefined)[] = [undefined, 'between', 'notBetween', 'equal', 'notEqual', 'greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual'];
const PERIODS: Record<number, RelPeriod> = { 15: 'today', 16: 'tomorrow', 17: 'yesterday', 18: 'last7Days', 19: 'lastMonth', 20: 'nextMonth', 21: 'thisWeek', 22: 'nextWeek', 23: 'lastWeek', 24: 'thisMonth' };
const ICON_IDS = ['3Arrows', '3ArrowsGray', '3Flags', '3TrafficLights1', '3TrafficLights2', '3Signs', '3Symbols', '3Symbols2', '4Arrows', '4ArrowsGray', '4RedToBlack', '4Rating', '4TrafficLights', '5Arrows', '5ArrowsGray', '5Rating', '5Quarters'];
const VALUE_TYPES: (CFValue['type'] | undefined)[] = [undefined, 'num', 'min', 'max', 'percent', 'percentile', 'formula'];

export const iconSetOf = (id: number): IconSetName | undefined => {
  const file = ICON_IDS[id];
  return file ? ICON_FROM_FILE.get(file) : undefined;
};

/** A BrtCFVO: the type and its value. */
export function binCfvo(d: DataView): CFValue {
  const type = VALUE_TYPES[d.getUint32(0, true)] ?? 'num';
  if (type === 'min' || type === 'max') return { type };
  return { type, value: d.getFloat64(4, true) };
}

export interface RawRule {
  iType: number;
  iTemplate: number;
  dxfId: number;
  priority: number;
  param: number;
  stopIfTrue: boolean;
  flags: number;
  /** Formulas already translated to text. */
  formulas: string[];
  ranges: Rect[];
  format?: CFFormat;
  values: CFValue[];
  colors: string[];
  barShowValue?: boolean;
  icon?: { id: number; reverse: boolean; iconOnly: boolean };
}

let counter = 0;
/** Builds the rule of Nova out of the fields of a binary rule; null when the kind is not supported. */
export function toCondFormat(r: RawRule): CFRule | null {
  const common = {
    id: `cf-bin-${++counter}`,
    ranges: r.ranges,
    priority: r.priority,
    ...(r.stopIfTrue ? { stopIfTrue: true } : {}),
    ...(r.format && Object.keys(r.format).length ? { format: r.format } : {}),
  };
  const fs = r.formulas.map((x) => x.replace(/^=/, ''));
  const f1 = fs[0];
  switch (r.iType) {
    case 1: {
      const operator = OPERATORS[r.param];
      if (!operator || !f1) return null;
      return { ...common, type: 'cellIs', operator, formula1: f1, ...(fs[1] ? { formula2: fs[1] } : {}) };
    }
    case 3:
      return r.values.length >= 2 && r.colors.length >= r.values.length ? { ...common, type: 'colorScale', stops: r.values.map((cfvo, i) => ({ cfvo, color: r.colors[i]! })) } : null;
    case 4:
      return {
        ...common,
        type: 'dataBar',
        color: r.colors[0] ?? '#638ec6',
        min: r.values[0] ?? { type: 'min' },
        max: r.values[1] ?? { type: 'max' },
        ...(r.barShowValue === false ? { showValue: false } : {}),
      };
    case 5:
      return { ...common, type: 'top', rank: r.param, ...(r.flags & 0x10 ? { percent: true } : {}), ...(r.flags & 0x08 ? { bottom: true } : {}) };
    case 6: {
      const set = r.icon ? iconSetOf(r.icon.id) : undefined;
      if (!set || !r.icon) return null;
      return { ...common, type: 'iconSet', set, thresholds: r.values, ...(r.icon.reverse ? { reverse: true } : {}), ...(r.icon.iconOnly ? { showValue: false } : {}) };
    }
    case 2:
      break;
    default:
      return null;
  }
  const t = r.iTemplate;
  if (t === 1) return f1 ? { ...common, type: 'expression', formula: f1 } : null;
  if (t === 7) return { ...common, type: 'duplicates', unique: true };
  if (t === 27) return { ...common, type: 'duplicates' };
  if (t === 8) {
    const m = /"((?:[^"]|"")*)"/.exec(f1 ?? '');
    const mode = (['contains', 'notContains', 'beginsWith', 'endsWith'] as const)[r.param];
    return m && mode ? { ...common, type: 'text', mode, text: m[1]!.replace(/""/g, '"') } : null;
  }
  if (t === 9 || t === 10) return { ...common, type: 'blanks', ...(t === 10 ? { not: true } : {}) };
  if (t === 11 || t === 12) return { ...common, type: 'errors', ...(t === 12 ? { not: true } : {}) };
  if (t === 25 || t === 26 || t === 29 || t === 30) {
    return { ...common, type: 'average', above: t === 25 || t === 29, ...(t >= 29 ? { equal: true } : {}), ...(r.param > 0 ? { stdDev: Math.min(3, r.param) } : {}) };
  }
  const period = PERIODS[t];
  return period ? { ...common, type: 'timePeriod', period } : null;
}

/** The format of a rule of a .xls file (DXFN): which blocks it holds is told by the flags. Colours come from the palette. */
export function parseXlsDxfn(d: DataView, at: number, size: number, palette: Map<number, string>): CFFormat {
  const f: CFFormat = {};
  if (size < 6) return f;
  const flags = d.getUint32(at, true);
  let p = at + 6;
  const color = (i: number) => indexedColor(i, palette);
  if (flags & 0x04000000 && p + 118 <= at + size) {
    const style = d.getUint32(p + 68, true);
    const weight = d.getUint16(p + 72, true);
    const ul = d.getUint8(p + 76);
    const icv = d.getUint32(p + 80, true);
    if (weight >= 700 && weight <= 1000) f.bold = true;
    if (style & 2) f.italic = true;
    if (style & 0x80) f.strike = true;
    if (ul === 1 || ul === 2 || ul === 0x21 || ul === 0x22) f.underline = true;
    const c = icv < 0x7fff ? color(icv) : undefined;
    if (c) f.color = c;
    p += 118;
  }
  if (flags & 0x10000000 && p + 8 <= at + size) {
    const dg = d.getUint16(p, true);
    const c1 = d.getUint16(p + 2, true);
    const c2 = d.getUint32(p + 4, true);
    const sides = [
      ['left', dg & 15, c1 & 127],
      ['right', (dg >> 4) & 15, (c1 >> 7) & 127],
      ['top', (dg >> 8) & 15, c2 & 127],
      ['bottom', (dg >> 12) & 15, (c2 >> 7) & 127],
    ] as const;
    for (const [key, code, icv] of sides) {
      const b = borderOf(code, color(icv));
      if (b) f[key] = b;
    }
    p += 8;
  }
  if (flags & 0x20000000 && p + 4 <= at + size) {
    const fill = d.getUint16(p, true) >> 10;
    const bg = color((d.getUint16(p + 2, true) >> 7) & 127);
    const fg = color(d.getUint16(p + 2, true) & 127);
    const c = fill === 1 || fill === 0 ? (fill === 0 ? bg : fg) : bg;
    if (c) f.bg = c;
  }
  return f;
}
