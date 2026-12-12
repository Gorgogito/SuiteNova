import { Workbook } from '@suitenova/calc-engine';
import { XMLParser } from 'fast-xml-parser';
import JSZip from 'jszip';
import { OdsStyles } from './odsstyle';
import { loadOdsFrames, type OdsFrame } from './ods-draw';
import type { ReadResult } from './reader';

type ONode = Record<string, unknown>;
const ordered = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', preserveOrder: true, parseTagValue: false, parseAttributeValue: false, trimValues: false, processEntities: true });

const tagOf = (n: ONode): string => Object.keys(n).find((k) => k !== ':@' && k !== '#text') ?? '';
const kids = (n: ONode): ONode[] => (n[tagOf(n)] as ONode[]) ?? [];
const attrs = (n: ONode): Record<string, string> => (n[':@'] as Record<string, string>) ?? {};
const at = (n: ONode, name: string): string | undefined => attrs(n)['@_' + name];

/** Text of a cell: its paragraphs one per line, with spaces and tabs expanded. */
function textOf(n: ONode): string {
  let out = '';
  for (const c of kids(n)) {
    const t = tagOf(c);
    if (c['#text'] !== undefined) out += String(c['#text']);
    else if (t === 'text:s') out += ' '.repeat(Number(at(c, 'text:c') ?? 1));
    else if (t === 'text:tab') out += '\t';
    else if (t === 'text:line-break') out += '\n';
    else if (t === 'text:p') out += (out ? '\n' : '') + textOf(c);
    else out += textOf(c);
  }
  return out;
}

/** ODF formula to the language of the engine: `of:=SUM([.A1:.B2];[$Hoja2.C3])` → `=SUM(A1:B2,Hoja2!C3)`. */
export function odsFormula(f: string): string | null {
  let s = f.replace(/^(of|oooc|ooow):/i, '');
  if (!s.startsWith('=')) return null;
  let bad = false;
  s = s.replace(/\[([^\]]*)\]/g, (_m, ref: string) => {
    const part = (p: string): string => {
      const m = /^\$?(?:'([^']+)'|([^.$']+))?\.(\$?[A-Za-z]+\$?\d+)$/.exec(p);
      if (!m) {
        bad = true;
        return p;
      }
      const sheet = m[1] ?? m[2];
      return (sheet ? (/^[A-Za-z_][\w]*$/.test(sheet) ? sheet : `'${sheet}'`) + '!' : '') + m[3];
    };
    const [a, b] = ref.split(':');
    if (b === undefined) return part(a!);
    const pb = part(b.startsWith('.') || b.startsWith('$.') ? b : b);
    const pa = part(a!);
    // the sheet name is written only once in the range
    return pa + ':' + pb.replace(/^[^!]*!/, '');
  });
  if (bad) return null;
  // separators: `;` between arguments (outside strings)
  let out = '';
  let q = false;
  for (const ch of s) {
    if (ch === '"') q = !q;
    out += ch === ';' && !q ? ',' : ch;
  }
  return out;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?))?$/;
function isoSerial(s: string): { serial: number; hasTime: boolean } | null {
  const m = ISO.exec(s);
  if (!m) return null;
  const days = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 + 25_569;
  const t = m[4] ? (Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6])) / 86_400 : 0;
  return { serial: days + t, hasTime: !!m[4] && t > 0 };
}
/** `PT01H30M00S` → fraction of a day. */
function durationSerial(s: string): number | null {
  const m = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(s);
  if (!m) return null;
  return (Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)) / 86_400;
}

const MAX_REPEAT = 2000;

/** Opens an OpenDocument spreadsheet (.ods): values, formulas, dates, percentages, currencies, merged cells and the names of the sheets. Styles are not read. */
export async function readOds(data: Uint8Array | ArrayBuffer): Promise<ReadResult> {
  const zip = await JSZip.loadAsync(data);
  const f = zip.file('content.xml');
  if (!f) throw new Error('El archivo .ods no tiene content.xml.');
  const doc = ordered.parse(await f.async('string')) as ONode[];
  const styles = new OdsStyles();
  const stylesFile = zip.file('styles.xml');
  if (stylesFile) styles.add(ordered.parse(await stylesFile.async('string')) as ONode[]);
  styles.add(doc);
  const find = (nodes: ONode[], tag: string): ONode | undefined => nodes.find((n) => tagOf(n) === tag);
  const body = find(kids(find(doc, 'office:document-content') ?? {}), 'office:body');
  const sheetsRoot = find(kids(body ?? {}), 'office:spreadsheet');
  if (!sheetsRoot) throw new Error('El archivo .ods no contiene una hoja de cálculo.');

  const warnings: string[] = [];
  const wb = new Workbook();
  let first = true;
  let skippedFormulas = 0;
  // every sheet exists before the first formula: they refer to each other
  const tabs = kids(sheetsRoot).filter((n) => tagOf(n) === 'table:table');
  const made = tabs.map((tab) => {
    const name = (at(tab, 'table:name') ?? 'Hoja').replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Hoja';
    const sheet = first ? wb.sheets[0]! : wb.addSheet(name);
    if (first) wb.renameSheet(sheet.id, name);
    first = false;
    return sheet;
  });
  for (const [ti, tab] of tabs.entries()) {
    const sheet = made[ti]!;
    let row = 0;
    const frames: OdsFrame[] = [];
    for (const sh of kids(tab).filter((n) => tagOf(n) === 'table:shapes')) for (const fr of kids(sh)) if (tagOf(fr) === 'draw:frame') frames.push({ node: fr });
    // columns: widths and the style their empty cells have
    const colStyle: (string | undefined)[] = [];
    {
      let c = 0;
      const scan = (nodes: ONode[]) => {
        for (const cn of nodes) {
          const ct = tagOf(cn);
          if (ct === 'table:table-column-group' || ct === 'table:table-header-columns' || ct === 'table:table-columns') scan(kids(cn));
          else if (ct === 'table:table-column') {
            const rep = Math.min(Number(at(cn, 'table:number-columns-repeated') ?? 1), 1024);
            const w = styles.columnWidth(at(cn, 'table:style-name'));
            for (let k = 0; k < rep && c + k < 1024; k++) {
              colStyle[c + k] = at(cn, 'table:default-cell-style-name');
              if (w && w !== 64 && rep <= 64) sheet.colWidths.set(c + k, w);
              if (at(cn, 'table:visibility') === 'collapse' || at(cn, 'table:visibility') === 'filter') sheet.hiddenCols.add(c + k);
            }
            c += rep;
          }
        }
      };
      scan(kids(tab));
    }
    wb.transact(() => {
      const walk = (nodes: ONode[]) => {
        for (const rn of nodes) {
          const t = tagOf(rn);
          if (t === 'table:table-header-rows' || t === 'table:table-row-group' || t === 'table:table-rows') {
            walk(kids(rn));
            continue;
          }
          if (t !== 'table:table-row') continue;
          const rrep = Math.min(Number(at(rn, 'table:number-rows-repeated') ?? 1), MAX_REPEAT);
          let col = 0;
          const cells: { col: number; text: string; fmt?: string; style?: string }[] = [];
          const rowStyleName = at(rn, 'table:style-name');
          const rh = styles.rowHeight(rowStyleName);
          if (rh && rh > 20 && rrep <= 64) for (let k = 0; k < rrep; k++) sheet.rowHeights.set(row + k, rh);
          if (at(rn, 'table:visibility') === 'collapse' || at(rn, 'table:visibility') === 'filter') for (let k = 0; k < rrep; k++) sheet.hiddenRows.add(row + k);
          for (const cn of kids(rn)) {
            const ct = tagOf(cn);
            if (ct !== 'table:table-cell' && ct !== 'table:covered-table-cell') continue;
            for (const fr of kids(cn)) if (tagOf(fr) === 'draw:frame') frames.push({ node: fr, row, col });
            const crep = Math.min(Number(at(cn, 'table:number-columns-repeated') ?? 1), 1024);
            const vt = at(cn, 'office:value-type');
            if (ct === 'table:table-cell' && vt) {
              let text = '';
              let fmt: string | undefined;
              const formula = at(cn, 'table:formula');
              const raw = at(cn, 'office:value');
              if (formula) {
                const fx = odsFormula(formula);
                if (fx) text = fx;
                else skippedFormulas++;
              }
              if (!text) {
                if (vt === 'float' || vt === 'currency') text = raw ?? '';
                else if (vt === 'percentage') {
                  text = raw ?? '';
                  fmt = '0%';
                } else if (vt === 'boolean') text = (at(cn, 'office:boolean-value') ?? '') === 'true' ? 'TRUE' : 'FALSE';
                else if (vt === 'date') {
                  const d = isoSerial(at(cn, 'office:date-value') ?? '');
                  if (d) {
                    text = String(d.serial);
                    fmt = d.hasTime ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd';
                  }
                } else if (vt === 'time') {
                  const d = durationSerial(at(cn, 'office:time-value') ?? '');
                  if (d !== null) {
                    text = String(d);
                    fmt = 'hh:mm:ss';
                  }
                } else if (vt === 'string') {
                  const s = at(cn, 'office:string-value') ?? textOf(cn);
                  // a text that looks like a number or formula stays text
                  text = /^[=+\-@'\d]/.test(s) || /^(true|false)$/i.test(s) ? `'${s}` : s;
                }
              }
              const sname = at(cn, 'table:style-name') ?? colStyle[col];
              if (text !== '') for (let k = 0; k < Math.min(crep, MAX_REPEAT); k++) cells.push({ col: col + k, text, fmt, style: sname });
              const cs = Number(at(cn, 'table:number-columns-spanned') ?? 1);
              const rs = Number(at(cn, 'table:number-rows-spanned') ?? 1);
              if ((cs > 1 || rs > 1) && crep === 1) sheet.merges.push({ r1: row, c1: col, r2: row + rs - 1, c2: col + cs - 1 });
            }
            else if (crep <= 64) {
              // an empty cell that has a style (a fill, a border)
              const sname = at(cn, 'table:style-name') ?? colStyle[col];
              if (sname && Object.keys(styles.cell(sname)).length) for (let k = 0; k < crep; k++) cells.push({ col: col + k, text: '', style: sname });
            }
            col += crep;
          }
          if (cells.length) {
            for (let k = 0; k < rrep; k++)
              for (const c of cells) {
                if (c.text !== '') wb.setInput(sheet.id, row + k, c.col, c.text);
                const st = { ...styles.cell(c.style) };
                // the format of the style wins; the one of the type of the value is the fallback
                if (!st.numFmt && c.fmt) st.numFmt = c.fmt;
                if (st.fontName === wb.defaultFont.name) delete st.fontName;
                if (st.fontSize === wb.defaultFont.size) delete st.fontSize;
                if (Object.keys(st).length) {
                  const key = (row + k) * 16384 + c.col;
                  const id = wb.styles.intern(st);
                  const cell = sheet.cells.get(key);
                  if (cell) cell.style = id;
                  else sheet.cells.set(key, { value: null, style: id });
                }
              }
          }
          row += rrep;
        }
      };
      walk(kids(tab));
    });
    if (frames.length) await loadOdsFrames(wb, sheet, frames, zip, warnings);
  }
  if (skippedFormulas) warnings.push(`${skippedFormulas} fórmula(s) de OpenDocument no se pudieron traducir; se conservó su valor.`);
  warnings.push('El formato condicional de un archivo .ods no se importa.');
  return { workbook: wb, warnings } as ReadResult;
}
