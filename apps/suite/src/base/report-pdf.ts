// «Exportar a PDF» de un informe: las páginas del informe se ponen aparte en la ventana (solo se ven al imprimir) y WebView2 las
// convierte en PDF, sin pasar por el cuadro de impresión (igual que Nova Writer).
import { invoke } from '@tauri-apps/api/core';

const ROOT = 'nb-print-root';

/** Puts the pages of a report (the HTML that `renderReportLayout` makes) in the window as the only thing that prints. Returns the function that takes them away. */
export function mountReportPrintCopy(html: string): () => void {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = document.createElement('div');
  root.id = ROOT;
  for (const n of Array.from(doc.body.childNodes)) root.appendChild(document.importNode(n, true));
  const style = document.createElement('style');
  const css = Array.from(doc.head.querySelectorAll('style')).map((s) => s.textContent ?? '').join('\n');
  // the report's own rules, kept to its pages; on screen the copy is out of sight
  const scoped = css.replace(/(^|\})\s*body\{[^}]*\}/g, '$1').replace(/@media screen\{[^]*?\}\}/g, '');
  style.id = `${ROOT}-style`;
  style.textContent = `${scoped}\n@media screen{#${ROOT}{position:absolute;left:-100000px;top:0}}\n@media print{body>*:not(#${ROOT}){display:none!important}body{margin:0;background:#fff}#${ROOT}{position:static}}`;
  document.body.append(style, root);
  return () => {
    style.remove();
    root.remove();
  };
}

/** The PDF of what the window prints, as WebView2 makes it (only in the Windows application). */
export async function printWindowToPdf(): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('print_to_pdf'));
}
