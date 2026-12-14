import { AppFrame, CommandRegistry, clampZoom, coreCommands, t, useLocale, useSetting, useThemeMode, type BackstageEntry } from '@suitenova/core-ui';
import type { IconPick } from '../icons/raster';
import { useImageSources } from '../images/useSources';
import { readDoc, readOdt, readRtf, writeOdt, writeRtf, WrongPasswordError, decryptPackage, encryptPackage, isEncryptedPackage, nodeTypes, ptToPx, readDocx, styleCss, writeDocx } from '@suitenova/writer-core';
import { isInTable } from 'prosemirror-tables';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { helpTab, zoomCommands } from '../common';
import { pickAndRead, readPath, saveBytes } from '../fileio';
import { addRecent } from '../recents';
import type { ModuleInfo } from '../modules';
import { backstageEntries, fileCommands } from '../options';
import { useCloseGuard } from '../close-guard';
import { closeThisWindow, isTauri, openModuleWindow } from '../platform';
import { shortcutScheme, subscribeShortcutScheme } from './shortcuts';
import { writerCommands, type WriterDialog, type WriterUI } from './commands';
import { reviewerCss } from './review';
import { makeSerializable } from './serializable';
import { PageGrid, ReadingView } from './views';
import { followTwin, hostTwins } from './twin';
import { joinSide, openSide, takeHalf } from './side';
import { finishPdf, pdfOutline, printWindowToPdf } from './pdf-export';
import { DialogHost } from './dialogs';
import { ControlPopup } from './ControlPopup';
import { EditorPane, ReviewMenu, ThesaurusPane, WordMenu } from '../spell';
import { writerHost, writerThesaurusHost } from './review-host';
import { OpenPasswordDialog } from './dlg-security';
import { PAGE_GAP, WriterCtl } from './doc';
import { FindPanel } from '../find';
import { writerFindHost } from './find-host';
import { ReadAloudBar } from '../voice/ReadAloudBar';
import './icons';
import './icons-more';
import './messages';
import './messages-more';
import './messages-objects';
import '../wordart/messages';
import { smartArtTarget } from './commands-smartart';
import { chartTarget } from './commands-chart';
import { mathTarget } from './commands-math';
import './messages-format';
import './messages-review';
import './messages-image';
import { selectedImage } from './commands-image';
import { selectedShapePositions } from './shape-selection';
import { PageOverlay } from './PageOverlay';
import { placeCursorFromPage } from './page-click';
import { startShapeMarquee } from './shape-marquee';
import { LineNumbersLayer } from './LineNumbers';
import { ZonesLayer } from './ZonesLayer';
import { NavPane } from './NavPane';
import { ReviewPane } from './ReviewPane';
import { StyleInspector } from './StyleInspector';
import { NotePopup } from './NotePopup';
import { HRuler, TabKindButton, VRuler } from './Ruler';
import { SETTING_LIGHT_PAGE } from './commands-layout';
import { writerTabs } from './ribbonDef';
import { RecordingStatus } from '../macros/RecordDialogs';
// metric-compatible stand-ins for Calibri and Cambria, for computers without them
import '@fontsource/carlito/400.css';
import '@fontsource/carlito/700.css';
import '@fontsource/carlito/400-italic.css';
import '@fontsource/carlito/700-italic.css';
import '@fontsource/caladea/400.css';
import '@fontsource/caladea/700.css';
import '@fontsource/caladea/400-italic.css';
import '@fontsource/caladea/700-italic.css';
import './writer.css';

const DOCX_FILTERS = [{ name: 'Documento de Word', extensions: ['docx'] }];
const DOTX_FILTERS = [{ name: 'Plantilla de Word', extensions: ['dotx'] }];
const OPEN_FILTERS = [
  { name: 'Documentos', extensions: ['docx', 'dotx', 'doc', 'rtf', 'odt', 'txt', 'html', 'htm'] },
  { name: 'Word 97-2003', extensions: ['doc'] },
  { name: 'Formato de texto enriquecido', extensions: ['rtf'] },
  { name: 'Texto de OpenDocument', extensions: ['odt'] },
  { name: 'Documento de Word', extensions: ['docx'] },
  { name: 'Plantilla de Word', extensions: ['dotx'] },
  { name: 'Texto', extensions: ['txt'] },
  { name: 'Página web', extensions: ['html', 'htm'] },
];

const hiddenCss = (ctl: WriterCtl): string => reviewerCss(ctl.hiddenReviewers, ctl.comments.filter((c) => ctl.hiddenReviewers.has(c.author)).map((c) => c.id));

/** The full HTML of the paginated document, ready to be printed from a clean page (no scaling, no gaps between pages). */
/**
 * A copy of the sheet without scaling or gaps between pages, and the sizes of paper. With sections of different size or
 * orientation, each run of equal pages is a window onto its own copy, printed on a page of its size (a named CSS page).
 */
function printSheet(ctl: WriterCtl, sheet: HTMLElement): { node: HTMLElement; w: string; h: string; pages: string } {
  const copy = (height: number) => {
    const clone = sheet.cloneNode(true) as HTMLElement;
    clone.style.transform = 'none';
    clone.style.setProperty('--nw-gap', '0px');
    clone.style.height = `${height}px`;
    clone.classList.add('nw-printing');
    return clone;
  };
  const inch = (pt: number) => (pt / 72).toFixed(4);
  const first = ctl.sections()[0]?.props.page ?? ctl.page;
  const rects = ctl.pageRects();
  const total = rects.reduce((a, r) => a + r.height, 0);
  const runs: { top: number; left: number; width: number; height: number }[] = [];
  let top = 0;
  for (const r of rects) {
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.width - r.width) < 1 && Math.abs(last.height / Math.round(last.height / r.height) - r.height) < 1) last.height += r.height;
    else runs.push({ top, left: r.left, width: r.width, height: r.height });
    top += r.height;
  }
  const size = { w: inch(first.width), h: inch(first.height) };
  if (runs.length < 2) return { node: copy(total - 1), ...size, pages: '' };
  const node = document.createElement('div');
  let pages = '';
  runs.forEach((run, i) => {
    pages += `@page nwrun${i}{size:${(run.width / 96).toFixed(4)}in ${(run.height / Math.round(run.height / rects.find((r) => Math.abs(r.width - run.width) < 1)!.height) / 96).toFixed(4)}in;margin:0}\n`;
    const box = document.createElement('div');
    box.style.cssText = `page:nwrun${i};position:relative;overflow:hidden;width:${run.width}px;height:${run.height - 1}px`;
    const clone = copy(total);
    clone.style.position = 'absolute';
    clone.style.top = `${-run.top}px`;
    clone.style.left = `${-run.left}px`;
    box.appendChild(clone);
    node.appendChild(box);
  });
  return { node, ...size, pages };
}

const printRules = (ctl: WriterCtl, w: string, h: string, pages: string): string => `@page{size:${w}in ${h}in;margin:0}
${pages}html,body{margin:0;padding:0;background:#fff!important;height:auto!important;overflow:visible!important}
.nw-sheet{box-shadow:none!important;margin:0!important}
.nw-page{box-shadow:none!important}
${hiddenCss(ctl)}`;

/** Put the pages in the window itself, to be what it prints; returns how to take them away. */
export function mountPrintCopy(ctl: WriterCtl, sheet: HTMLElement): () => void {
  const { node, w, h, pages } = printSheet(ctl, sheet);
  const root = document.createElement('div');
  root.id = 'nw-print-root';
  root.appendChild(node);
  const style = document.createElement('style');
  style.textContent = `@media screen{#nw-print-root{position:absolute;left:-100000px;top:0}}
@media print{${printRules(ctl, w, h, pages)}
body>*:not(#nw-print-root){display:none!important}}`;
  document.body.append(style, root);
  return () => {
    style.remove();
    root.remove();
  };
}

export function buildPrintHtml(ctl: WriterCtl, sheet: HTMLElement): string {
  const { node, w, h, pages } = printSheet(ctl, sheet);
  makeSerializable(node);
  const heads = [...document.head.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${(ctl.fileName ?? 'Documento').replace(/</g, '&lt;')}</title>${heads}<style>${styleCss(ctl.styles, ctl.defaults, ctl.theme)}
${printRules(ctl, w, h, pages)}
</style></head><body>${node.outerHTML}</body></html>`;
}

function Status({ ctl, second }: { ctl: WriterCtl; second: boolean }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const w = ctl.words();
  return (
    <>
      <span>{t('Página {n} de {total}', { n: ctl.currentPage(), total: ctl.pages })}</span>
      {ctl.signature && (
        <span role="status" style={{ color: ctl.signatureStatus === 'valid' ? '#9be7b0' : ctl.signatureStatus ? '#ffb4b4' : undefined }}>
          {ctl.signatureStatus === 'valid' ? t('Firmado por {s}', { s: ctl.signature.signer }) : ctl.signatureStatus === 'modified' ? t('Firma no válida: el documento cambió') : ctl.signatureStatus === 'invalid' ? t('Firma alterada') : t('Firmado por {s}', { s: ctl.signature.signer })}
        </span>
      )}
      {ctl.recording && <RecordingStatus name={ctl.recording.name} paused={ctl.recording.paused} onPause={() => ctl.pauseRecording()} onStop={() => ctl.stopRecordingWithNote()} />}
      {ctl.recordNote && <span role="status">{ctl.recordNote}</span>}
      {second && <span role="status">{t('Segunda ventana del documento')}</span>}
      {ctl.password && <span>{t('Cifrado con contraseña')}</span>}
      <span>{w.selection !== null ? t('{n} de {total} palabras', { n: w.selection, total: w.total }) : t('{n} palabras', { n: w.total })}</span>
    </>
  );
}

export function WriterApp({ module }: { module: ModuleInfo }) {
  const registry = useMemo(() => new CommandRegistry(), []);
  const ctl = useMemo(() => new WriterCtl(), []);
  const [zoom, setZoom] = useState(100);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [dialog, setDialog] = useState<WriterDialog | null>(null);
  const [dialogArg, setDialogArg] = useState<unknown>(undefined);
  const [spellTarget, setSpellTarget] = useState<{ issue: import('../spell').Issue | null; word: import('../spell').WordTarget | null; x: number; y: number } | null>(null);
  const [pwPrompt, setPwPrompt] = useState<{ name: string; path: string | null; data: Uint8Array } | null>(null);
  const [controlPos, setControlPos] = useState<number | null>(null);
  const [find, setFind] = useState<{ replace: boolean; goTo: boolean } | null>(null);
  const findHost = useMemo(() => writerFindHost(ctl), [ctl]);
  useLocale();
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textFileRef = useRef<HTMLInputElement>(null);
  const insertImageFile = (f: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onload = () => {
        const cur = ctl.page;
        const max = ptToPx(cur.width - cur.marginLeft - cur.marginRight);
        const k = Math.min(1, max / img.naturalWidth);
        const v = ctl.view;
        if (!v) return;
        v.dispatch(v.state.tr.replaceSelectionWith(nodeTypes.image!.create({ src, alt: f.name.replace(/\.[^.]+$/, ''), width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) })).scrollIntoView());
        v.focus();
      };
      img.onerror = () => window.alert(t('No se pudo leer la imagen.'));
      img.src = src;
    };
    reader.readAsDataURL(f);
  };
  // an icon goes in as an icon: the SVG is what the page shows and its PNG goes in the file as the fallback
  const insertIcons = (picks: IconPick[]) => {
    const v = ctl.view;
    if (!v || !picks.length) return;
    const nodes = picks.map((p) => nodeTypes.image!.create({ src: p.svg, png: p.png, alt: p.name, width: p.size, height: p.size }));
    v.dispatch(v.state.tr.replaceSelectionWith(nodes[0]!).scrollIntoView());
    for (const n of nodes.slice(1)) v.dispatch(v.state.tr.insert(v.state.selection.to, n));
    v.focus();
  };
  const sources = useImageSources(insertImageFile, insertIcons);

  // Esc sale del modo «Seleccionar objetos» aunque el foco no esté en el documento
  const selecting = ctl.selectObjects;
  useEffect(() => {
    if (!selecting) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      ctl.selectObjects = false;
      ctl.touch();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [selecting, ctl]);

  useEffect(() => {
    ctl.onDialog = (k, arg) => {
      setDialogArg(arg);
      setDialog(k as WriterDialog);
    };
    ctl.onControl = (pos) => setControlPos(pos);
    ctl.onSpellMenu = (m) => setSpellTarget(m);
    ctl.attach(mountRef.current!, sheetRef.current!);
    // como en Word: al abrir, el cursor ya está en el documento y se puede escribir
    ctl.focus();
    return () => ctl.detach();
  }, [ctl]);

  const loadFile = useCallback(
    async (file: { name: string; path: string | null; data: Uint8Array }, password: string | null = null) => {
      const lower = file.name.toLowerCase();
      try {
        if (isEncryptedPackage(file.data)) {
          setPwPrompt(file);
          return;
        }
        if (lower.endsWith('.docx') || lower.endsWith('.dotx')) {
          const { doc, warnings } = await readDocx(file.data);
          ctl.load(doc, file.name, file.path);
          ctl.password = password;
          addRecent({ path: file.path, name: file.name, app: 'writer' });
          if (warnings.length) window.alert(t('El archivo se abrió, pero:') + '\n\n' + [...new Set(warnings)].slice(0, 12).join('\n'));
        } else if (lower.endsWith('.rtf') || lower.endsWith('.odt') || lower.endsWith('.doc')) {
          const r = lower.endsWith('.rtf') ? readRtf(file.data) : lower.endsWith('.odt') ? await readOdt(file.data) : readDoc(file.data);
          const base = file.name.replace(/\.[^.]+$/, '');
          ctl.load(r.doc, base + '.docx', null);
          ctl.dirty = true;
          ctl.touch();
          if (r.warnings.length) window.alert(t('El archivo se abrió, pero:') + '\n\n' + r.warnings.slice(0, 12).join('\n'));
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          ctl.loadHtml(new TextDecoder('utf-8').decode(file.data), file.name);
        } else {
          ctl.loadText(new TextDecoder('utf-8').decode(file.data), file.name);
        }
      } catch (e) {
        window.alert(t('No se pudo abrir "{name}": {error}', { name: file.name, error: (e as Error).message }));
      }
    },
    [ctl],
  );

  const insertTextFile = useCallback(
    async (file: File) => {
      try {
        const data = new Uint8Array(await file.arrayBuffer());
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.txt')) {
          ctl.view?.pasteText(new TextDecoder('utf-8').decode(data));
          return;
        }
        const r = lower.endsWith('.rtf') ? readRtf(data) : lower.endsWith('.odt') ? await readOdt(data) : lower.endsWith('.doc') ? readDoc(data) : await readDocx(data);
        ctl.insertDocument(r.doc);
        if (r.warnings.length) window.alert(t('El texto se insertó, pero:') + '\n\n' + [...new Set(r.warnings)].slice(0, 12).join('\n'));
      } catch (e) {
        window.alert(t('No se pudo abrir "{name}": {error}', { name: file.name, error: (e as Error).message }));
      }
    },
    [ctl],
  );

  const twinHost = useRef<string | null>(null);
  const [hosting, setHosting] = useState(false);
  const follower = useRef<ReturnType<typeof followTwin> | null>(null);
  const [second, setSecond] = useState(false);
  const startSide = useCallback(async (f: { name: string; path: string | null; data: Uint8Array }) => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const id = Math.random().toString(36).slice(2, 10);
    ctl.side = joinSide(id, scroller, {
      // on the desktop the other window opens the file itself, and can save over it
      file: f.path ? undefined : { name: f.name, data: f.data },
      changed: () => ctl.touch(),
      closed: () => {
        ctl.side?.close();
        ctl.side = null;
        ctl.touch();
      },
    });
    ctl.touch();
    await openSide(id, f.name, f.path).catch((e) => window.alert(t('No se pudo abrir "{name}": {error}', { name: f.name, error: String(e) })));
  }, [ctl]);
  const ui: WriterUI = useMemo(
    () => ({
      ctl,
      openDialog: (k, arg) => {
        setDialogArg(arg);
        setDialog(k);
      },
      openFind: (replace, goTo = false) => setFind({ replace, goTo }),
      getZoom: () => zoomRef.current,
      setZoom: (z) => setZoom(clampZoom(z)),
      fitWidth: () => {
        const w = scrollRef.current?.clientWidth ?? 0;
        if (w) setZoom(clampZoom(Math.floor(((w - 48) / ctl.sheetWidth()) * 100)));
      },
      newWindow: () => void openModuleWindow('writer', module.name),
      mirrorWindow: () => {
        twinHost.current ??= Math.random().toString(36).slice(2, 10);
        setHosting(true);
        void openModuleWindow('writer', ctl.docTitle, undefined, { twin: twinHost.current });
      },
      sideBySide: async () => {
        const f = await pickAndRead(OPEN_FILTERS).catch(() => null);
        if (f) await startSide(f);
      },
      open: async () => {
        if (ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
        const f = await pickAndRead(OPEN_FILTERS).catch((e) => {
          window.alert(String(e));
          return null;
        });
        if (f) await loadFile(f);
      },
      save: async (saveAs) => {
        // a second window has no file of its own: the first one saves
        if (follower.current) return follower.current.save(saveAs);
        try {
          const written = await writeDocx(ctl.toWriterDoc());
          const warnings = written.warnings;
          const data = ctl.password ? await encryptPackage(written.data, ctl.password) : written.data;
          const base = (ctl.fileName ?? 'Documento1').replace(/\.[^.]+$/, '');
          const keepPath = !saveAs && ctl.filePath?.toLowerCase().endsWith('.docx') ? ctl.filePath : null;
          const saved = await saveBytes(`${base}.docx`, data, DOCX_FILTERS, keepPath);
          if (saved) {
            ctl.markSaved(saved.name, saved.path);
            addRecent({ path: saved.path, name: saved.name, app: 'writer' });
            if (warnings.length) window.alert(t('Se guardó, pero:') + '\n\n' + warnings.join('\n'));
          }
        } catch (e) {
          window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        }
      },
      saveTemplate: async () => {
        try {
          const { data } = await writeDocx({ ...ctl.toWriterDoc(), isTemplate: true, signature: null });
          const base = (ctl.fileName ?? 'Documento1').replace(/.[^.]+$/, '');
          await saveBytes(`${base}.dotx`, data, DOTX_FILTERS);
        } catch (e) {
          window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        }
      },
      applyTemplate: (doc) => {
        if (ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Reemplazar el documento y descartarlos?'))) return;
        ctl.load(doc, null, null);
        ctl.focus();
      },
      openTemplateFile: async () => {
        const f = await pickAndRead(DOTX_FILTERS).catch(() => null);
        if (!f) return;
        try {
          const { doc } = await readDocx(f.data);
          if (ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Reemplazar el documento y descartarlos?'))) return;
          ctl.load({ ...doc, isTemplate: false }, null, null);
        } catch (e) {
          window.alert(t('No se pudo abrir "{name}": {error}', { name: f.name, error: (e as Error).message }));
        }
      },
      exportRtf: async () => {
        try {
          const { data, warnings } = writeRtf(ctl.toWriterDoc());
          await saveBytes(`${(ctl.fileName ?? 'Documento1').replace(/\.[^.]+$/, '')}.rtf`, data, [{ name: 'Formato de texto enriquecido', extensions: ['rtf'] }]);
          if (warnings.length) window.alert(t('Se guardó, pero:') + '\n\n' + warnings.join('\n'));
        } catch (e) {
          window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        }
      },
      exportOdt: async () => {
        try {
          const { data, warnings } = await writeOdt(ctl.toWriterDoc());
          await saveBytes(`${(ctl.fileName ?? 'Documento1').replace(/\.[^.]+$/, '')}.odt`, data, [{ name: 'Texto de OpenDocument', extensions: ['odt'] }]);
          if (warnings.length) window.alert(t('Se guardó, pero:') + '\n\n' + warnings.join('\n'));
        } catch (e) {
          window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        }
      },
      exportTxt: async () => {
        await saveBytes(`${(ctl.fileName ?? 'Documento1').replace(/\.[^.]+$/, '')}.txt`, new TextEncoder().encode(ctl.text()), [{ name: 'Texto', extensions: ['txt'] }]);
      },
      exportHtml: async () => {
        const html = `<!doctype html><html><head><meta charset="utf-8"><title>${(ctl.fileName ?? 'Documento').replace(/</g, '&lt;')}</title><style>body{max-width:42em;margin:2em auto;padding:0 1em}${styleCss(ctl.styles, ctl.defaults, ctl.theme)}.nw-table{border-collapse:collapse}.nw-borders td,.nw-borders th{border:1px solid #000}</style></head><body class="nw-doc">${ctl.html()}</body></html>`;
        await saveBytes(`${(ctl.fileName ?? 'Documento1').replace(/\.[^.]+$/, '')}.html`, new TextEncoder().encode(html), [{ name: 'Página web', extensions: ['html'] }]);
      },
      print: () => {
        const sheet = sheetRef.current;
        if (!sheet) return;
        // dates, counts and references are brought up to date before printing
        ctl.updateFieldsNow();
        const frame = document.createElement('iframe');
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
        document.body.appendChild(frame);
        const doc = frame.contentDocument!;
        doc.open();
        doc.write(buildPrintHtml(ctl, sheet));
        doc.close();
        setTimeout(() => {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
          setTimeout(() => frame.remove(), 60_000);
        }, 400);
      },
      exportPdf: async () => {
        const sheet = sheetRef.current;
        if (!sheet) return;
        if (!isTauri()) {
          window.alert(t('La exportación directa a PDF está en la aplicación de Windows. Aquí use Imprimir y elija «Guardar como PDF».'));
          return;
        }
        ctl.updateFieldsNow();
        const name = (ctl.fileName ?? 'Documento1').replace(/\.[^.]+$/, '');
        const info = { title: ctl.title || name, author: ctl.author ?? '', subject: ctl.subject ?? '', keywords: ctl.keywords ?? '', outline: pdfOutline(ctl) };
        const unmount = mountPrintCopy(ctl, sheet);
        try {
          const raw = await printWindowToPdf().finally(unmount);
          await saveBytes(`${name}.pdf`, await finishPdf(raw, info), [{ name: 'PDF', extensions: ['pdf'] }]);
        } catch (e) {
          window.alert(t('No se pudo exportar a PDF: {error}', { error: (e as Error).message ?? String(e) }));
        }
      },
      insertImage: () => fileRef.current?.click(),
      insertFile: () => textFileRef.current?.click(),
      pictureFromClipboard: () => void sources.fromClipboard(),
      pictureFromScreen: () => void sources.fromScreen(),
      pictureIcons: () => sources.openIcons(),
      // the close guard asks about unsaved changes, here and from the title bar
      close: () => void closeThisWindow(),
    }),
    [ctl, loadFile, module.name],
  );

  const scheme = useSyncExternalStore(subscribeShortcutScheme, shortcutScheme);
  useEffect(() => {
    const offs = [
      registry.registerAll(coreCommands),
      registry.registerAll(zoomCommands(() => zoomRef.current, (z) => setZoom(clampZoom(z)), clampZoom).map((c) => ({ ...c, shortcut: c.id === 'zoom.reset' ? undefined : c.shortcut }))),
      registry.registerAll(writerCommands(ui)),
    ];
    fileCommands(registry);
    const unsub = ctl.subscribe(() => registry.invalidate());
    return () => {
      offs.forEach((o) => o());
      unsub();
    };
  }, [registry, ui, ctl, scheme]);
  // en Word en español Ctrl+A abre un documento; el editor, si no, seleccionaría todo
  useEffect(() => {
    if (scheme !== 'es') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'a') return;
      if (!(e.target as HTMLElement | null)?.closest?.('.ProseMirror')) return;
      e.preventDefault();
      e.stopPropagation();
      registry.run('writer.open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [registry, scheme]);
  useEffect(() => registry.invalidate(), [registry, zoom]);

  useEffect(() => {
    const path = new URLSearchParams(location.search).get('open');
    if (!path || !isTauri()) return;
    readPath(path).then(loadFile, (e) => window.alert(t('No se pudo abrir "{name}": {error}', { name: path, error: String(e) })));
  }, [loadFile]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __novaWriter: unknown }).__novaWriter = {
      ctl,
      registry,
      docx: { writeDocx, readDocx },
      formats: { readRtf, writeRtf, readOdt, writeOdt, readDoc },
      printHtml: () => buildPrintHtml(ctl, sheetRef.current!),
      sideWith: startSide,
      pdf: { mount: () => mountPrintCopy(ctl, sheetRef.current!), outline: () => pdfOutline(ctl), finish: finishPdf },
      load: async (b64: string, name: string) => {
        const bin = atob(b64);
        const data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
        await loadFile({ name, path: null, data });
      },
    };
  }, [ctl, loadFile, registry]);

  // a second window loses nothing when it closes: all it did is in the first one
  useCloseGuard(() => !follower.current && ctl.dirty);

  useEffect(() => {
    if (!hosting || !twinHost.current) return;
    return hostTwins(ctl, twinHost.current, (saveAs) => void ui.save(saveAs));
  }, [hosting, ctl, ui]);

  // this window is the second one of a document
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('twin');
    if (!id) return;
    const link = followTwin(
      ctl,
      id,
      () => setSecond(true),
      () => {
        follower.current = null;
        setSecond(false);
        link.dispose();
      },
    );
    follower.current = link;
    return () => {
      follower.current = null;
      link.dispose();
    };
  }, [ctl]);

  // this window holds the other document of «View side by side»
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('side');
    const scroller = scrollRef.current;
    if (!id || !scroller) return;
    const link = joinSide(id, scroller, {
      receive: new URLSearchParams(location.search).get('open') ? undefined : (name, data) => void loadFile({ name, path: null, data }),
      changed: () => ctl.touch(),
      closed: () => {
        link.close();
        ctl.side = null;
        ctl.touch();
      },
    });
    ctl.side = link;
    ctl.touch();
    void takeHalf('right');
    return () => {
      link.close();
      ctl.side = null;
    };
  }, [ctl, loadFile]);

  const splitRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ctl.split || !splitRef.current) return;
    ctl.attachSplit(splitRef.current);
    return () => ctl.detachSplit();
  }, [ctl, ctl.split]);
  const closeOverlay = () => {
    ctl.overlay = null;
    ctl.touch();
    setTimeout(() => ctl.focus(), 0);
  };

  // Ctrl+wheel zoom
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 10 : -10)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const inTable = !!ctl.state && isInTable(ctl.state);
  const hfEditing = !!ctl.hfEdit;
  const outlineOn = ctl.viewMode === 'outline';
  const imageOn = !!selectedImage(ctl.mainState);
  const shapeOn = selectedShapePositions(ctl.mainState).length > 0;
  const smartOn = !!smartArtTarget(ctl.mainState);
  const chartOn = !!chartTarget(ctl.mainState);
  const mathOn = !!mathTarget(ctl.mainState);
  const darkTheme = useThemeMode() === 'black';
  const [lightPage] = useSetting(SETTING_LIGHT_PAGE, false);
  const tabs = useMemo(() => writerTabs(ui, { darkTheme, inTable, hf: hfEditing, outline: outlineOn, image: imageOn, shape: shapeOn, smartart: smartOn, chart: chartOn, math: mathOn }), [ui, darkTheme, inTable, hfEditing, outlineOn, imageOn, shapeOn, smartOn, chartOn, mathOn]);
  const backstage: BackstageEntry[] = useMemo(() => {
    const pages = backstageEntries(module.name).filter((e) => e.kind === 'page');
    return [
      { kind: 'command', command: 'writer.new' },
      { kind: 'command', command: 'writer.newFromTemplate' },
      { kind: 'command', command: 'writer.open' },
      { kind: 'separator' },
      { kind: 'command', command: 'writer.save' },
      { kind: 'command', command: 'writer.saveAs' },
      { kind: 'command', command: 'writer.saveTemplate' },
      { kind: 'command', command: 'writer.password.set' },
      { kind: 'command', command: 'writer.password.remove' },
      { kind: 'command', command: 'writer.exportRtf' },
      { kind: 'command', command: 'writer.exportOdt' },
      { kind: 'command', command: 'writer.exportTxt' },
      { kind: 'command', command: 'writer.exportHtml' },
      { kind: 'command', command: 'writer.exportPdf' },
      { kind: 'command', command: 'writer.print' },
      { kind: 'separator' },
      ...pages,
      { kind: 'command', command: 'writer.about' },
      { kind: 'command', command: 'file.close' },
    ] as BackstageEntry[];
  }, [module.name]);

  const sheetW = ctl.sheetWidth();
  const total = ctl.sheetHeight();
  const firstPage = ctl.sections()[0]?.props.page ?? ctl.page;
  const web = ctl.viewMode !== 'print';
  const z = zoom / 100;

  return (
    <AppFrame
      appId={module.id}
      appName={module.name}
      registry={registry}
      tabs={tabs}
      qat={['writer.save', 'writer.undo', 'writer.redo']}
      docTitle={ctl.docTitle}
      backstage={backstage}
      zoom={{ value: zoom, onChange: (v) => setZoom(clampZoom(v)), min: 10, max: 400 }}
      statusLeft={<Status ctl={ctl} second={second} />}
      contentFill
    >
      {/* the page itself turns dark in Black, unless View > Switch modes says otherwise or the document colours its page */}
      <div className="nw-app" data-dark-page={darkTheme && !lightPage && !ctl.pageColor ? '' : undefined}>
        <style>{styleCss(ctl.styles, ctl.defaults, ctl.theme)}</style>
        {ctl.hiddenReviewers.size > 0 && <style data-reviewers="">{hiddenCss(ctl)}</style>}
        {ctl.readAloud.visible && <ReadAloudBar ctrl={ctl.readAloud.voice} onClose={() => ctl.readAloud.stop()} />}
        {find && <FindPanel host={findHost} replace={find.replace} goTo={find.goTo} key={String(find.replace) + String(find.goTo)} className="nw-find-bar" onClose={() => { setFind(null); ctl.clearFind(); ctl.focus(); }} />}
        <div className="nw-body">
        {ctl.showNav && <NavPane ctl={ctl} onClose={() => { ctl.showNav = false; ctl.touch(); }} />}
        <div className="nw-panes">
        {ctl.overlay && ctl.overlay !== 'read' && !web && sheetRef.current && (
          <PageGrid
            ctl={ctl}
            sheet={sheetRef.current}
            columns={ctl.overlay.columns}
            onClose={closeOverlay}
            onPick={(top) => {
              closeOverlay();
              setTimeout(() => scrollRef.current?.scrollTo({ top: top * z }), 0);
            }}
          />
        )}
        <div className="nw-scroll" ref={scrollRef}>
          {!web && ctl.showRuler && (
            <div className="nw-rulerwrap" style={{ width: sheetW * z }}>
              <TabKindButton ctl={ctl} />
              <HRuler ctl={ctl} zoom={zoom} />
            </div>
          )}
          <div className="nw-zoomwrap" style={web ? { width: '100%', maxWidth: 1000 } : { width: sheetW * z, height: total * z }}>
            {!web && ctl.showRuler && <VRuler ctl={ctl} zoom={zoom} />}
            <div className="nw-slot">
            <div
              ref={sheetRef}
              // en captura, para que el editor no mueva el cursor (y se pierda la selección) cuando el recuadro empieza dentro del texto
              onMouseDownCapture={(e) => {
                if (ctl.selectObjects && ctl.mainView && startShapeMarquee(ctl.mainView, e.nativeEvent)) e.stopPropagation();
              }}
              onMouseDown={(e) => {
                if (ctl.mainView && !ctl.hfEdit && !ctl.selectObjects) placeCursorFromPage(ctl.mainView, e.nativeEvent);
              }}
              className={`nw-sheet nw-view-${ctl.viewMode} nw-mk-${ctl.markup}${ctl.showMarks ? ' nw-marks' : ''}${ctl.fieldCodes ? ' nw-codes' : ''}${ctl.selectObjects ? ' nw-selecting' : ''}${ctl.hfEdit ? ' nw-hf-editing' : ''}`}
              style={{ width: web ? undefined : sheetW, height: web ? undefined : total, ...(web ? { zoom: z } : { transform: `scale(${z})` }), ['--nw-gap' as string]: `${PAGE_GAP}px`, ['--nw-sheet-w' as string]: `${sheetW}px` }}
            >
              {!web && <PageOverlay ctl={ctl} />}
              {!web && <LineNumbersLayer ctl={ctl} />}
              <div ref={mountRef} className="nw-editor" style={{ left: 0, top: web ? 0 : ptToPx(firstPage.marginTop), width: sheetW }} />
              {!web && <ZonesLayer ctl={ctl} />}
            </div>
            </div>
          </div>
        </div>
        {ctl.split && (
          <div className="nw-split" style={{ zoom: z }}>
            <div ref={splitRef} className="nw-split-mount" style={{ width: sheetW }} />
          </div>
        )}
        </div>
        {ctl.showReview && <ReviewPane ctl={ctl} />}
        <StyleInspector ctl={ctl} />
        {ctl.showThesaurus && <ThesaurusPane host={writerThesaurusHost(ctl)} onClose={() => { ctl.showThesaurus = false; ctl.touch(); }} />}
        {ctl.showEditor && <EditorPane host={writerHost(ctl)} onClose={() => { ctl.showEditor = false; ctl.touch(); }} onOptions={() => { setDialogArg(undefined); setDialog('reviewOptions'); }} />}
        </div>
        {spellTarget && !spellTarget.issue && spellTarget.word && ctl.mainView && <WordMenu host={writerHost(ctl)} view={ctl.mainView} target={spellTarget.word} x={spellTarget.x} y={spellTarget.y} onClose={() => setSpellTarget(null)} onThesaurus={() => { ctl.showThesaurus = true; ctl.touch(); }} />}
        {ctl.noteEdit && <NotePopup ctl={ctl} />}
        {ctl.overlay === 'read' && <ReadingView ctl={ctl} onClose={closeOverlay} />}
        {!ctl.contentEnabled && ctl.macros.length > 0 && (
          <div className="nw-secbar" role="alert">
            <span>{t('ADVERTENCIA DE SEGURIDAD: se ha deshabilitado el contenido activo (macros) de este documento.')}</span>
            <button className="nw-btn" onClick={() => ctl.enableContent()}>
              {t('Habilitar contenido')}
            </button>
          </div>
        )}
        {pwPrompt && (
          <OpenPasswordDialog
            name={pwPrompt.name}
            onCancel={() => setPwPrompt(null)}
            onSubmit={async (pw) => {
              try {
                const plain = await decryptPackage(pwPrompt.data, pw);
                const f = pwPrompt;
                setPwPrompt(null);
                await loadFile({ ...f, data: plain }, pw);
                return null;
              } catch (e) {
                return e instanceof WrongPasswordError ? t('La contraseña no es correcta.') : (e as Error).message;
              }
            }}
          />
        )}
        {spellTarget?.issue && <ReviewMenu host={writerHost(ctl)} viewId="main" issue={spellTarget.issue} x={spellTarget.x} y={spellTarget.y} onClose={() => setSpellTarget(null)} onThesaurus={() => { ctl.showThesaurus = true; ctl.touch(); }} onOptions={() => { setDialogArg(undefined); setDialog('reviewOptions'); }} />}
        {controlPos !== null && <ControlPopup ctl={ctl} pos={controlPos} onClose={() => setControlPos(null)} />}
        <input
          ref={textFileRef}
          type="file"
          data-testid="insert-file"
          accept=".docx,.dotx,.rtf,.odt,.doc,.txt"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void insertTextFile(f);
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/bmp,image/webp"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) insertImageFile(f);
          }}
        />
        {sources.dialog}
        <DialogHost ui={ui} kind={dialog} arg={dialogArg} onClose={() => setDialog(null)} />
      </div>
    </AppFrame>
  );
}

void helpTab;
