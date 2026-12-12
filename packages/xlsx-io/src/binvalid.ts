import { newValidation, type DataValidation, type Rect, type ValidationOp, type ValidationType } from '@suitenova/calc-engine';
import { VALIDATION_OPS } from '@suitenova/calc-engine';

const TYPES: ValidationType[] = ['any', 'whole', 'decimal', 'list', 'date', 'time', 'textLength', 'custom'];
const STYLES: DataValidation['errorStyle'][] = ['stop', 'warning', 'information'];

export interface RawValidation {
  /** The flags of the record (the same in .xls and .xlsb). */
  flags: number;
  promptTitle: string;
  prompt: string;
  errorTitle: string;
  error: string;
  /** The formulas as text; null when there is none or it was not understood. */
  f1: string | null;
  f2: string | null;
  ranges: Rect[];
}

const clean = (s: string): string | undefined => {
  const t = s.replace(/\u0000/g, '');
  return t === '' ? undefined : t;
};

/** A data validation of the engine from what a binary file says: type, operator, messages and formulas. */
export function toValidation(n: number, raw: RawValidation, listSeparator: string): DataValidation | null {
  if (!raw.ranges.length) return null;
  const type = TYPES[raw.flags & 15] ?? 'any';
  const v = newValidation(`v${n}`, raw.ranges);
  v.type = type;
  v.op = (VALIDATION_OPS[(raw.flags >> 20) & 15] ?? 'between') as ValidationOp;
  v.errorStyle = STYLES[(raw.flags >> 4) & 7] ?? 'stop';
  v.allowBlank = (raw.flags & 0x100) !== 0;
  // in the file the flag says the arrow is hidden
  v.showDropdown = (raw.flags & 0x200) === 0;
  v.showInput = (raw.flags & 0x40000) !== 0;
  v.showError = (raw.flags & 0x80000) !== 0;
  v.inputTitle = clean(raw.promptTitle);
  v.inputMessage = clean(raw.prompt);
  v.errorTitle = clean(raw.errorTitle);
  v.errorMessage = clean(raw.error);
  const fix = (f0: string | null): string | undefined => {
    if (f0 === null) return undefined;
    const f = f0.replace(/^=/, '');
    return type === 'list' && f.startsWith('"') ? f.replace(/\u0000/g, listSeparator) : f;
  };
  v.formula1 = fix(raw.f1) ?? '';
  v.formula2 = fix(raw.f2);
  if (type !== 'any' && raw.f1 === null) return null;
  return v;
}
