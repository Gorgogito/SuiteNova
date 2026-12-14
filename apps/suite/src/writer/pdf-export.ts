// «Exportar a PDF»: el documento paginado se pone aparte en la ventana (solo se ve al imprimir), WebView2 lo convierte en PDF
// y aquí se le añaden las propiedades del documento y los marcadores de sus títulos.
import type { PDFDocument, PDFRef } from 'pdf-lib';
import { invoke } from '@tauri-apps/api/core';
import type { WriterCtl } from './doc';

export interface OutlineEntry {
  title: string;
  level: number;
  /** Page it is on, from 0, and how far down the page it starts, in points. */
  page: number;
  top: number;
}

export interface PdfInfo {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  outline: OutlineEntry[];
}

/** The headings of the document with the place each one has in the pages that are laid out. */
export function pdfOutline(ctl: WriterCtl): OutlineEntry[] {
  const view = ctl.mainView;
  const host = ctl.host;
  if (!view || !host) return [];
  const sheet = host.getBoundingClientRect();
  const scale = host.offsetWidth ? sheet.width / host.offsetWidth : 1;
  const rects = ctl.pageRects();
  const gap = parseFloat(getComputedStyle(host).getPropertyValue('--nw-gap')) || 0;
  const levels = new Map(ctl.styles.filter((s) => s.heading).map((s) => [s.id, s.heading!]));
  const out: OutlineEntry[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'generated') return false;
    if (node.type.name !== 'paragraph') return true;
    const level = node.attrs.outline ?? levels.get(node.attrs.style ?? 'Normal');
    const title = node.textContent.trim();
    const el = view.nodeDOM(pos);
    if (!level || !title || !(el instanceof HTMLElement)) return false;
    const y = (el.getBoundingClientRect().top - sheet.top) / scale;
    // the page it starts on: the last one whose top is above it (the rects carry the gap of the screen)
    let page = 0;
    rects.forEach((r, i) => {
      if (y >= r.top - (gap ? 0 : i * 20) - 1) page = i;
    });
    const from = rects[page] ? rects[page]!.top - (gap ? 0 : page * 20) : 0;
    out.push({ title, level, page, top: Math.max(0, (y - from) * 0.75) });
    return false;
  });
  return out;
}

/** Give a PDF the properties of the document and a bookmark for each heading. */
export async function finishPdf(data: Uint8Array, info: PdfInfo): Promise<Uint8Array> {
  const lib = await import('pdf-lib');
  const pdf = await lib.PDFDocument.load(data, { updateMetadata: false });
  if (info.title) pdf.setTitle(info.title, { showInWindowTitleBar: true });
  if (info.author) pdf.setAuthor(info.author);
  if (info.subject) pdf.setSubject(info.subject);
  if (info.keywords) pdf.setKeywords([info.keywords]);
  pdf.setCreator('Nova Writer');
  addOutline(lib, pdf, info.outline);
  return pdf.save();
}

function addOutline(lib: typeof import('pdf-lib'), pdf: PDFDocument, entries: OutlineEntry[]): void {
  const pages = pdf.getPages();
  const list = entries.filter((e) => pages[e.page]);
  if (!list.length) return;
  const { PDFName, PDFHexString, PDFNumber, PDFNull } = lib;
  interface Item { ref: PDFRef; entry: OutlineEntry; children: Item[] }
  const root: Item[] = [];
  const open: Item[] = [];
  for (const entry of list) {
    const item: Item = { ref: pdf.context.nextRef(), entry, children: [] };
    while (open.length && open[open.length - 1]!.entry.level >= entry.level) open.pop();
    (open.length ? open[open.length - 1]!.children : root).push(item);
    open.push(item);
  }
  const rootRef = pdf.context.nextRef();
  const count = (items: Item[]): number => items.reduce((n, i) => n + 1 + count(i.children), 0);
  const write = (items: Item[], parent: PDFRef) => {
    items.forEach((item, i) => {
      const page = pages[item.entry.page]!;
      const dict = pdf.context.obj({}) as import('pdf-lib').PDFDict;
      dict.set(PDFName.of('Title'), PDFHexString.fromText(item.entry.title));
      dict.set(PDFName.of('Parent'), parent);
      dict.set(PDFName.of('Dest'), pdf.context.obj([page.ref, PDFName.of('XYZ'), PDFNull, PDFNumber.of(Math.round(page.getHeight() - item.entry.top)), PDFNull]));
      if (i > 0) dict.set(PDFName.of('Prev'), items[i - 1]!.ref);
      if (i < items.length - 1) dict.set(PDFName.of('Next'), items[i + 1]!.ref);
      if (item.children.length) {
        dict.set(PDFName.of('First'), item.children[0]!.ref);
        dict.set(PDFName.of('Last'), item.children[item.children.length - 1]!.ref);
        dict.set(PDFName.of('Count'), PDFNumber.of(count(item.children)));
        write(item.children, item.ref);
      }
      pdf.context.assign(item.ref, dict);
    });
  };
  write(root, rootRef);
  const outlines = pdf.context.obj({}) as import('pdf-lib').PDFDict;
  outlines.set(PDFName.of('Type'), PDFName.of('Outlines'));
  outlines.set(PDFName.of('First'), root[0]!.ref);
  outlines.set(PDFName.of('Last'), root[root.length - 1]!.ref);
  outlines.set(PDFName.of('Count'), PDFNumber.of(count(root)));
  pdf.context.assign(rootRef, outlines);
  pdf.catalog.set(PDFName.of('Outlines'), rootRef);
}

/** The PDF of what the window prints, as WebView2 makes it (only in the Windows application). */
export async function printWindowToPdf(): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('print_to_pdf'));
}
