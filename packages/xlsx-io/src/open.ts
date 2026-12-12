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
export async function readWorkbook(data: Uint8Array): Promise<ReadResult & { kind: WorkbookKind }> {
  const kind = await sniffWorkbook(data);
  const r = kind === 'xlsx' ? await readXlsx(data) : kind === 'xlsb' ? await readXlsb(data) : kind === 'xls' ? await readXls(data) : await readOds(data);
  if (kind === 'xlsx' && (await JSZip.loadAsync(data)).file('xl/vbaProject.bin')) r.warnings.push('El libro trae macros de VBA: no se ejecutan ni se conservan al guardar como .xlsx.');
  return { ...r, kind };
}
