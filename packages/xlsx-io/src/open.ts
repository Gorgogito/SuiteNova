import JSZip from 'jszip';
import { readOds } from './ods';
import { readXlsx, type ReadResult } from './reader';
import { readXls } from './xls';
import { readXlsb } from './xlsb';

export type WorkbookKind = 'xlsx' | 'xlsb' | 'xls' | 'ods';

/** What kind of workbook these bytes are, by their content and not by the name of the file. */
export async function sniffWorkbook(data: Uint8Array): Promise<WorkbookKind> {
  if (data.length >= 8 && data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0) return 'xls';
  if (data.length >= 2 && data[0] === 0x50 && data[1] === 0x4b) {
    const zip = await JSZip.loadAsync(data);
    if (zip.file('xl/workbook.bin')) return 'xlsb';
    if (zip.file('content.xml') && !zip.file('xl/workbook.xml')) return 'ods';
    return 'xlsx';
  }
  throw new Error('El archivo no es un libro de Excel ni de OpenDocument.');
}

/** Opens a workbook of any format SuiteNova reads: .xlsx/.xlsm/.xltx, .xlsb, .xls and .ods. */
export async function readWorkbook(data: Uint8Array, password?: string): Promise<ReadResult & { kind: WorkbookKind; vba?: Uint8Array }> {
  const kind = await sniffWorkbook(data);
  const r = kind === 'xlsx' ? await readXlsx(data) : kind === 'xlsb' ? await readXlsb(data) : kind === 'xls' ? await readXls(data, password) : await readOds(data);
  let vba: Uint8Array | undefined;
  if (kind === 'xlsx') {
    const f = (await JSZip.loadAsync(data)).file('xl/vbaProject.bin');
    if (f) {
      vba = await f.async('uint8array');
      r.warnings.push('El libro trae macros de VBA: Nova no las ejecuta. No se guardan en .xlsx; para conservarlas use Exportar como libro con macros (.xlsm).');
    }
  }
  return { ...r, kind, vba };
}

/** Saves the book as .xlsm: an .xlsx with the macro project (vbaProject.bin) of the file it came from, which Nova keeps as it is and does not run. */
export async function writeXlsm(wb: import('@suitenova/calc-engine').Workbook, vba: Uint8Array): Promise<Uint8Array> {
  const { writeXlsx } = await import('./writer');
  const zip = await JSZip.loadAsync(await writeXlsx(wb));
  const ct = (await zip.file('[Content_Types].xml')!.async('string'))
    .replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml')
    .replace(/<Default Extension="bin"[^>]*\/>/, '')
    .replace('</Types>', '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>');
  zip.file('[Content_Types].xml', ct);
  const rels = (await zip.file('xl/_rels/workbook.xml.rels')!.async('string')).replace('</Relationships>', '<Relationship Id="rIdVba1" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>');
  zip.file('xl/_rels/workbook.xml.rels', rels);
  zip.file('xl/vbaProject.bin', vba);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
