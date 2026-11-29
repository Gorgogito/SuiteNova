import { parseCsv } from '@suitenova/base-core';
import { formatValue, isDateFormat, type Scalar, type Workbook } from '@suitenova/calc-engine';

/*
 * The files a diagram can take its data from, read as rows of text: the sheets of an Excel workbook, or a text file of
 * values apart by commas, semicolons or tabs.
 */

export interface DataFile {
  name: string;
  sheets: { name: string; rows: string[][] }[];
}

export const DATA_FILTERS = [{ name: 'Excel o texto con separadores', extensions: ['xlsx', 'xlsm', 'csv', 'tsv', 'txt'] }];
const MAX_BYTES = 20 * 1024 * 1024;
/** Rows read of a sheet; the table of a diagram takes fewer. */
const MAX_READ = 5000;

function cellText(wb: Workbook, v: Scalar, style: number): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    const format = wb.styles.get(style).numFmt;
    if (isDateFormat(format)) return formatValue(v, Number.isInteger(v) ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm', 'en').text;
    // without the tails of the binary numbers
    return String(Number(v.toPrecision(12)));
  }
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'object') return String((v as { code?: string }).code ?? '');
  return String(v);
}

/** The sheets of a workbook that hold something. */
export function workbookRows(wb: Workbook): DataFile['sheets'] {
  const out: DataFile['sheets'] = [];
  for (const s of wb.sheets) {
    if (s.maxRow < 0) continue;
    const rows: string[][] = [];
    const last = Math.min(s.maxRow, MAX_READ);
    const width = Math.min(s.maxCol, 200);
    for (let r = 0; r <= last; r++) {
      const line: string[] = [];
      for (let c = 0; c <= width; c++) {
        const cell = s.cells.get(r * 16384 + c);
        line.push(cell ? cellText(wb, cell.value, cell.style ?? 0) : '');
      }
      rows.push(line);
    }
    if (rows.some((r) => r.some((c) => c !== ''))) out.push({ name: s.name, rows });
  }
  return out;
}

/** A text file in UTF-8, in UTF-16 with its mark, or else in the old encoding of Windows (what Excel writes as CSV). */
export function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

export async function readDataFile(name: string, data: Uint8Array): Promise<DataFile> {
  if (data.length > MAX_BYTES) throw new Error('El archivo es demasiado grande (más de 20 MB).');
  const lower = name.toLowerCase();
  if (/\.xls[xm]$/.test(lower)) {
    const { readXlsx } = await import('@suitenova/xlsx-io');
    let workbook: Workbook;
    try {
      ({ workbook } = await readXlsx(data));
    } catch {
      throw new Error('El archivo no es un libro de Excel válido.');
    }
    const sheets = workbookRows(workbook);
    if (!sheets.length) throw new Error('El libro está vacío.');
    return { name, sheets };
  }
  if (/\.xls$/.test(lower)) throw new Error('Los libros .xls antiguos no se pueden leer: guárdalos como .xlsx.');
  const text = decodeText(data);
  if (text.slice(0, 2000).includes('\u0000')) throw new Error('El archivo no es un texto con separadores.');
  const rows = parseCsv(text, lower.endsWith('.tsv') ? '\t' : undefined).slice(0, MAX_READ);
  if (!rows.some((r) => r.some((c) => c.trim() !== ''))) throw new Error('El archivo está vacío.');
  return { name, sheets: [{ name: '', rows }] };
}
