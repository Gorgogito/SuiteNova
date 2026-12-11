/** Formula auditing parts of a sheet: the watch window (cellWatches) and the errors the user chose to ignore (ignoredErrors). */
import { formatA1, parseA1, type Sheet } from '@suitenova/calc-engine';
import { asArray, attr, type XNode } from './xml';

const KIND_ATTR: Record<string, string> = {
  error: 'evalError',
  textNumber: 'numberStoredAsText',
  inconsistent: 'formula',
  omitsAdjacent: 'formulaRange',
  unlocked: 'unlockedFormula',
};

const cellText = (key: string): string => {
  const [r, c] = key.split(':');
  return formatA1(Number(r), Number(c));
};

export function auditXml(sheet: Sheet): string {
  const a = sheet.audit;
  if (!a) return '';
  let out = '';
  if (a.watches.size) out += `<cellWatches>${[...a.watches].map((k) => `<cellWatch r="${cellText(k)}"/>`).join('')}</cellWatches>`;
  if (a.ignored.size) {
    const byKind = new Map<string, string[]>();
    for (const k of a.ignored) {
      const [r, c, kind] = k.split(':');
      (byKind.get(kind!) ?? byKind.set(kind!, []).get(kind!)!).push(formatA1(Number(r), Number(c)));
    }
    const rows = [...byKind].filter(([kind]) => KIND_ATTR[kind]).map(([kind, cells]) => `<ignoredError sqref="${cells.join(' ')}" ${KIND_ATTR[kind]}="1"/>`);
    if (rows.length) out += `<ignoredErrors>${rows.join('')}</ignoredErrors>`;
  }
  return out;
}

export function parseAudit(ws: XNode, sheet: Sheet): void {
  const watches = asArray(ws.cellWatches?.cellWatch);
  const ignored = asArray(ws.ignoredErrors?.ignoredError);
  if (!watches.length && !ignored.length) return;
  const audit = (sheet.audit ??= { ignored: new Set(), watches: new Set() });
  for (const w of watches) {
    const p = parseA1(attr(w, 'r') ?? '');
    if (p) audit.watches.add(`${p.row}:${p.col}`);
  }
  for (const e of ignored) {
    for (const [kind, name] of Object.entries(KIND_ATTR)) {
      const v = attr(e, name);
      if (v !== '1' && v !== 'true') continue;
      for (const ref of (attr(e, 'sqref') ?? '').split(/\s+/)) {
        const [a, b] = ref.split(':');
        const p1 = parseA1(a ?? '');
        const p2 = parseA1(b ?? a ?? '');
        if (!p1 || !p2) continue;
        for (let r = p1.row; r <= Math.min(p2.row, p1.row + 2000); r++) for (let c = p1.col; c <= Math.min(p2.col, p1.col + 200); c++) audit.ignored.add(`${r}:${c}:${kind}`);
      }
    }
  }
}
