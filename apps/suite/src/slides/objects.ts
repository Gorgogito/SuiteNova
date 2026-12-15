import { t } from '@suitenova/core-ui';
import { addElements, newId, type OleEl } from '@suitenova/slides-core';
import { pickAndRead, saveBytes } from '../fileio';
import type { SlidesCtl } from './ctl';

/* Insert > Object: the file of another program kept inside the presentation, shown as an icon. */

const KINDS: Record<string, { progId: string; name: string; color: string; letter: string }> = {
  xlsx: { progId: 'Excel.Sheet.12', name: 'Worksheet', color: '#107c41', letter: 'X' },
  xlsm: { progId: 'Excel.SheetMacroEnabled.12', name: 'Macro-Enabled Worksheet', color: '#107c41', letter: 'X' },
  docx: { progId: 'Word.Document.12', name: 'Document', color: '#185abd', letter: 'W' },
  docm: { progId: 'Word.DocumentMacroEnabled.12', name: 'Macro-Enabled Document', color: '#185abd', letter: 'W' },
  pptx: { progId: 'PowerPoint.Show.12', name: 'Presentation', color: '#c43e1c', letter: 'P' },
};
export const OBJECT_EXTENSIONS = Object.keys(KINDS);
/** size of the icon on the slide, points */
const W = 108;
const H = 90;

/** The picture that stands for the object: a sheet of paper with the letter of its program and the file name. */
async function iconPng(kind: (typeof KINDS)[string], fileName: string): Promise<Uint8Array> {
  const k = 4;
  const canvas = document.createElement('canvas');
  canvas.width = W * k;
  canvas.height = H * k;
  const g = canvas.getContext('2d')!;
  g.scale(k, k);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#8a8a8a';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(34, 4);
  g.lineTo(62, 4);
  g.lineTo(74, 16);
  g.lineTo(74, 58);
  g.lineTo(34, 58);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = kind.color;
  g.fillRect(27, 20, 28, 24);
  g.fillStyle = '#ffffff';
  g.font = 'bold 17px Segoe UI, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(kind.letter, 41, 32);
  g.fillStyle = '#000000';
  g.font = '10px Segoe UI, sans-serif';
  let label = fileName;
  while (g.measureText(label).width > W - 4 && label.length > 4) label = `${label.slice(0, -5)}…${label.slice(-3)}`;
  g.fillText(label, W / 2, 74);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  return new Uint8Array(await blob!.arrayBuffer());
}

/** Asks for an Office file and puts it on the slide as an embedded object. */
export async function insertObject(c: SlidesCtl): Promise<void> {
  const f = await pickAndRead([{ name: t('Archivos de Office'), extensions: OBJECT_EXTENSIONS }]);
  if (!f) return;
  const ext = f.name.split('.').pop()!.toLowerCase();
  const kind = KINDS[ext];
  // an Office file of these kinds is a zip package
  if (!kind || f.data[0] !== 0x50 || f.data[1] !== 0x4b) {
    window.alert(t('Solo se pueden insertar libros, documentos y presentaciones de Office (.xlsx, .docx, .pptx).'));
    return;
  }
  const poster = newId('a');
  const png = await iconPng(kind, f.name);
  const el: OleEl = { kind: 'ole', id: newId(), name: `${t('Objeto')} ${f.name}`, descr: f.name, progId: kind.progId, objName: kind.name, asIcon: true, poster, file: { data: f.data, ext, rel: 'package' }, xfrm: { x: (c.deck.size.w - W) / 2, y: (c.deck.size.h - H) / 2, w: W, h: H } };
  const slideId = c.slide.id;
  c.apply('Insertar objeto', (d) => addElements({ ...d, assets: { ...d.assets, [poster]: { id: poster, mime: 'image/png', data: png, name: 'objeto.png' } } }, slideId, [el]));
  c.select([el.id]);
}

/** Saves a copy of the file an object holds, to open it with its program. */
export async function saveObject(c: SlidesCtl): Promise<void> {
  const el = c.selected[0];
  if (el?.kind !== 'ole' || !el.file) return;
  const ext = el.file.ext;
  const base = (el.descr ?? el.objName ?? 'objeto').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
  await saveBytes(`${base}.${ext}`, el.file.data, [{ name: ext.toUpperCase(), extensions: [ext] }]);
}
