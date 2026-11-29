import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, DialogTrigger, Input } from '@fluentui/react-components';
import { useImageSources } from '../images/useSources';
import { AppFrame, CommandRegistry, clampZoom, coreCommands, t, useLocale, type BackstageEntry } from '@suitenova/core-ui';
import { dataToCsv, exportArea, exportVsdx, importVsdx, setShapeImage, vsdxPicturesLost, pageToSvg, parseDiagram, printDocument, serializeDiagram, type Page, type Point } from '@suitenova/diagram-core';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { zoomCommands } from '../common';
import { pickAndRead, readPath, saveBytes } from '../fileio';
import { StickyDialog } from '../mail/StickyDialog';
import { ImageTextForm } from './dlg-ocr';
import { FindPanel } from '../find';
import { ContextMenu, type MenuAt } from '../mail/ContextMenu';
import { CLIP_TYPE, copySelection, pasteIncoming, readSystem } from './clipboard';
import { diagramFindHost } from './find-host';
import { contextMenu } from './menu';
import { SizePane } from './SizePane';
import './messages-draw';
import './messages-text';
import './messages-look';
import './messages-templates';
import { openGallery } from './galleries';
import { TemplatesDialog, Welcome, say, welcomeWanted } from './Templates';
import { CheckPane } from './CheckPane';
import { DataDialog } from './dlg-data';
import { GraphicsDialog } from './dlg-graphics';
import { ReportDialog } from './dlg-report';
import './messages-data';
import { templateOf } from '@suitenova/diagram-core';
import { PageSetup, PrintForm } from './dlg-page';
import { DiagramSpellDialog } from './dlg-spell';
import type { ModuleInfo } from '../modules';
import { backstageEntries, fileCommands } from '../options';
import { useCloseGuard } from '../close-guard';
import { closeThisWindow, isTauri, openModuleWindow } from '../platform';
import { addRecent } from '../recents';
import { RecordMacroDialog, RecordingStatus } from '../macros/RecordDialogs';
import { MacroEditorDialog, MacroListDialog, MacroSecurity } from './dlg-macros';
import { FormatPictureDialog } from '../images/FormatPictureDialog';
import { RemoveBackgroundDialog } from '../images/RemoveBackgroundDialog';
import { diagramPictureHost } from './pichost';
import { diagramCommands, type DiagramDialog, type DiagramUI } from './commands';
import { DiagramCtl } from './ctl';
import './icons';
import './messages';
import './messages-more';
import './messages-more2';
import './messages-image';
import { diagramTabs } from './ribbonDef';
import { DataPane, LayersPane, LayoutForm, LinkForm } from './Panes';
import { CommentsPanel } from './CommentsPanel';
import './messages-comments';
import { Stage } from './Stage';
import { StencilPanel } from './StencilPanel';
import './diagram.css';
import { VERSION } from '../version';

const DG_FILTERS = [{ name: 'Diagrama de Nova Diagram', extensions: ['novadiagram'] }];
const OPEN_FILTERS = [{ name: 'Diagramas', extensions: ['novadiagram', 'vsdx'] }];
const AUTOSAVE_MS = 1500;
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Diagrama';

const SHORTCUTS: [string, string][] = [
  ['Ctrl+N / O / S', 'Nuevo / Abrir / Guardar'],
  ['Ctrl+Z / Y', 'Deshacer / Rehacer'],
  ['Ctrl+C / X / V / D', 'Copiar / Cortar / Pegar / Duplicar'],
  ['Ctrl+F / Ctrl+H', 'Buscar / Reemplazar'],
  ['Ctrl+Shift+C / V', 'Copiar el formato / Pegarlo'],
  ['Escribir con una forma seleccionada', 'Reemplazar su texto'],
  ['Espacio o botón central al arrastrar', 'Desplazar el dibujo'],
  ['Botón secundario, tecla Menú o Mayús+F10', 'Menú de lo que está debajo o seleccionado'],
  ['Arrastrar desde una regla', 'Poner una guía (devuélvela a la regla o pulsa Supr para quitarla)'],
  ['Ctrl+A', 'Seleccionar todo'],
  ['Supr', 'Eliminar la selección'],
  ['Flechas (Mayús = 1 px)', 'Mover la selección'],
  ['Doble clic, Intro o F2', 'Editar el texto de una forma o de un conector'],
  ['Ctrl+Intro o Mayús+Tab', 'Terminar la edición del texto'],
  ['Ctrl+B / I / U al escribir', 'Negrita, cursiva o subrayado de las letras seleccionadas'],
  ['F7', 'Revisar la ortografía de todo el diagrama'],
  ['Arrastrar un rombo de un conector', 'Mover ese tramo'],
  ['Arrastrar el rótulo de un conector', 'Cambiarlo de sitio'],
  ['Soltar una forma sobre un conector', 'Meterla en medio'],
  ['Mayús al cambiar tamaño o girar', 'Mantener proporción / girar de 15 en 15°'],
  ['Alt al arrastrar', 'Ignorar la cuadrícula y las guías'],
  ['Ctrl+rueda', 'Acercar o alejar'],
  ['Ctrl+G / Ctrl+Mayús+G', 'Agrupar / Desagrupar'],
  ['Ctrl+K', 'Poner un vínculo a la forma'],
  ['Ctrl+clic en una forma con vínculo', 'Abrir el vínculo'],
  ['Clic en un miembro de un grupo ya seleccionado', 'Seleccionar solo esa forma'],
  ['Doble clic en el título de un carril', 'Cambiar el nombre del carril'],
  ['Esc', 'Cancelar el gesto, volver al puntero o deseleccionar'],
];

/** Draw the SVG of a page onto a canvas and return the PNG bytes. */
async function svgToPng(svg: string, w: number, h: number, scale: number): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fail) => {
      img.onload = () => ok();
      img.onerror = () => fail(new Error('No se pudo dibujar la imagen.'));
      img.src = url;
    });
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    if (cw * ch > 80_000_000) throw new Error('La imagen sería demasiado grande; elige una escala menor.');
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    canvas.getContext('2d')!.drawImage(img, 0, 0, cw, ch);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('No se pudo crear el PNG.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

function RenameForm({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  const [name, setName] = useState(ctl.basePage.name);
  const ok = () => {
    ctl.renamePage(ctl.pageId, name);
    onClose();
  };
  return (
    <>
      <DialogTitle>{t('Cambiar nombre de la página')}</DialogTitle>
      <DialogContent>
        <div className="dg-form">
          <label htmlFor="dg-rename">{t('Nombre')}</label>
          <Input id="dg-rename" value={name} autoFocus onChange={(_e, d) => setName(d.value)} onKeyDown={(e) => e.key === 'Enter' && ok()} />
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button appearance="primary" disabled={!name.trim()} onClick={ok}>
          {t('Aceptar')}
        </Button>
      </DialogActions>
    </>
  );
}

function AltForm({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  const shapes = ctl.selectedShapes().filter((s) => s.image && !s.locked);
  const [alt, setAlt] = useState(shapes[0]?.image?.alt ?? '');
  const ok = () => {
    const ids = shapes.map((s) => s.id);
    ctl.edit((p) => {
      let q = p;
      for (const s of p.shapes) if (ids.includes(s.id) && s.image) q = setShapeImage(q, [s.id], { ...s.image, alt: alt.trim() || undefined });
      return q;
    });
    onClose();
  };
  return (
    <>
      <DialogTitle>{t('Texto alternativo de la imagen')}</DialogTitle>
      <DialogContent>
        <div className="dg-form">
          <label htmlFor="dg-alt">{t('Descripción (la leen los lectores de pantalla)')}</label>
          <Input id="dg-alt" value={alt} autoFocus onChange={(_e, d) => setAlt(d.value)} onKeyDown={(e) => e.key === 'Enter' && ok()} />
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button appearance="primary" onClick={ok}>
          {t('Aceptar')}
        </Button>
      </DialogActions>
    </>
  );
}

function PngForm({ ctl, onClose }: { ctl: DiagramCtl; onClose: () => void }) {
  const [scale, setScale] = useState('2');
  const [area, setArea] = useState<'page' | 'content'>('content');
  const [transparent, setTransparent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const page: Page = ctl.basePage;
      const opts = { area, transparent, ...ctl.svgOptions(page) };
      const a = exportArea(page, opts);
      const png = await svgToPng(pageToSvg(page, opts), a.w, a.h, Number(scale));
      await saveBytes(`${safeName(page.name)}.png`, png, [{ name: 'PNG', extensions: ['png'] }]);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DialogTitle>{t('Exportar como imagen PNG')}</DialogTitle>
      <DialogContent>
        <div className="dg-form">
          <label htmlFor="dg-png-area">{t('Zona')}</label>
          <select id="dg-png-area" className="nv-select" value={area} onChange={(e) => setArea(e.target.value as 'page' | 'content')}>
            <option value="content">{t('Solo el dibujo')}</option>
            <option value="page">{t('Toda la página')}</option>
          </select>
          <label htmlFor="dg-png-scale">{t('Escala')}</label>
          <select id="dg-png-scale" className="nv-select" value={scale} onChange={(e) => setScale(e.target.value)}>
            <option value="1">1× (96 ppp)</option>
            <option value="2">2×</option>
            <option value="3">3×</option>
            <option value="4">4×</option>
          </select>
          <span />
          <label>
            <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> {t('Fondo transparente')}
          </label>
        </div>
        {err && <p role="alert" className="dg-error">{t(err)}</p>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancelar')}</Button>
        <Button appearance="primary" disabled={busy} onClick={() => void go()}>
          {t('Exportar')}
        </Button>
      </DialogActions>
    </>
  );
}

export function DiagramApp({ module }: { module: ModuleInfo }) {
  const registry = useMemo(() => new CommandRegistry(), []);
  const ctl = useMemo(() => new DiagramCtl(), []);
  const [dialog, setDialog] = useState<DiagramDialog | null>(null);
  const [saveError, setSaveError] = useState('');
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const zoomRef = useRef(ctl.zoom);
  useLocale();
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  zoomRef.current = ctl.zoom;

  const saveNow = useCallback(
    async (saveAs: boolean, silent = false) => {
      try {
        // what is being typed is part of what the user asks to save (the autosave leaves the editor alone)
        if (!silent) ctl.flushTyping();
        const data = new TextEncoder().encode(serializeDiagram(ctl.saved));
        const base = (ctl.fileName ?? ctl.diagram.name).replace(/\.[^.]+$/, '');
        const keep = !saveAs && ctl.filePath?.toLowerCase().endsWith('.novadiagram') ? ctl.filePath : null;
        const saved = await saveBytes(`${safeName(base)}.novadiagram`, data, DG_FILTERS, keep);
        if (saved) {
          ctl.markSaved(saved.name, saved.path);
          if (!silent) addRecent({ path: saved.path, name: saved.name, app: 'diagram' });
          setSaveError('');
        }
      } catch (e) {
        if (!silent) window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        else setSaveError(t('No se pudo guardar automáticamente'));
      }
    },
    [ctl],
  );

  useEffect(() => {
    if (!isTauri() || !ctl.filePath || !ctl.dirty) return;
    const id = setTimeout(() => void saveNow(false, true), AUTOSAVE_MS);
    return () => clearTimeout(id);
  });

  const loadFile = useCallback(
    async (file: { name: string; path: string | null; data: Uint8Array }) => {
      setSaveError('');
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.vsd')) throw new Error(t('Los .vsd antiguos de Visio no se pueden abrir. En Visio usa Archivo > Guardar como > .vsdx.'));
        if (lower.endsWith('.vsdx')) {
          const r = await importVsdx(file.data);
          r.diagram.name = file.name.replace(/\.[^.]+$/, '');
          ctl.load(r.diagram, null, null);
          ctl.dirty = true;
          ctl.touch();
          if (r.warnings.length) window.alert(t('El dibujo se importó, pero:') + '\n\n' + r.warnings.join('\n'));
        } else {
          const r = parseDiagram(new TextDecoder('utf-8').decode(file.data));
          ctl.load(r.diagram, file.name, file.path);
          addRecent({ path: file.path, name: file.name, app: 'diagram' });
          if (r.warnings.length) window.alert(t('El diagrama se abrió, pero:') + '\n\n' + [...new Set(r.warnings)].slice(0, 10).join('\n'));
        }
      } catch (e) {
        window.alert(t('No se pudo abrir "{name}": {error}', { name: file.name, error: (e as Error).message }));
      }
    },
    [ctl],
  );

  /** The middle of what is on screen, in page coordinates: where what comes from outside is put. */
  const viewCentre = (): Point => {
    const sc = document.querySelector('.dg-scroller')?.getBoundingClientRect();
    const svg = document.querySelector('svg.dg-svg') as SVGSVGElement | null;
    const m = svg?.getScreenCTM();
    if (!sc || !m) return { x: ctl.basePage.width / 2, y: ctl.basePage.height / 2 };
    const p = new DOMPoint(sc.left + sc.width / 2, sc.top + sc.height / 2).matrixTransform(m.inverse());
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };
  /** Set while a button asks the system to copy: then the shapes go, whatever has the focus. */
  const asked = useRef(false);
  const byEvent = (kind: 'copy' | 'cut') => {
    asked.current = true;
    const answered = document.execCommand(kind);
    asked.current = false;
    if (!answered) {
      if (kind === 'copy') ctl.copy();
      else ctl.cut();
    }
  };
  const insertImages = useRef<(files: File[], at: Point) => void>(() => undefined);
  const insertAt = (files: File[], at: Point) => insertImages.current(files, at);

  // copy, cut and paste with the system: the keys and the buttons both end here
  useEffect(() => {
    // text in a box or in a dialog, or chosen on screen, keeps the clipboard of the system
    const forText = (e: ClipboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (asked.current) return false;
      return !!ctl.editing || !!el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]') || !!window.getSelection()?.toString();
    };
    const copy = (e: ClipboardEvent) => {
      if (forText(e) || !e.clipboardData) return;
      const data = copySelection(ctl);
      if (!data) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', data.text);
      e.clipboardData.setData('text/html', data.html);
      e.clipboardData.setData(CLIP_TYPE, data.payload);
      if (e.type === 'cut') ctl.deleteSelection();
      else ctl.touch();
    };
    const paste = (e: ClipboardEvent) => {
      if (forText(e) || !e.clipboardData) return;
      e.preventDefault();
      const d = e.clipboardData;
      const incoming = { custom: d.getData(CLIP_TYPE), html: d.getData('text/html'), text: d.getData('text/plain'), images: [...d.files].filter((f) => f.type.startsWith('image/')) };
      if (!pasteIncoming(ctl, incoming, undefined, viewCentre(), insertAt)) ctl.paste();
    };
    document.addEventListener('copy', copy);
    document.addEventListener('cut', copy);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', copy);
      document.removeEventListener('paste', paste);
    };
  }, [ctl]); // eslint-disable-line react-hooks/exhaustive-deps

  const [menu, setMenu] = useState<MenuAt | null>(null);
  const findHost = useMemo(() => diagramFindHost(ctl), [ctl]);

  const ui: DiagramUI = useMemo(
    () => ({
      ctl,
      openDialog: (k) => setDialog(k),
      newWindow: () => void openModuleWindow('diagram', module.name),
      openGallery: async () => {
        const f = await pickAndRead([{ name: 'Galería de Visio', extensions: ['vssx', 'vssm', 'vss'] }]).catch(() => null);
        if (!f) return;
        try {
          const r = await openGallery(f.name, f.data);
          ctl.stencilsAsked = { open: [r.gallery.id], n: ctl.stencilsAsked.n + 1 };
          ctl.say(t('Galería «{name}»: {n} formas.', { name: r.gallery.name, n: r.gallery.masters.length }));
          const notes = [...r.warnings, ...(r.kept ? [] : [t('No se pudo guardar en este equipo: estará hasta que cierres la ventana.')])];
          if (notes.length) window.alert(t('La galería se abrió, pero:') + '\n\n' + notes.join('\n'));
        } catch (e) {
          window.alert(t('No se pudo abrir "{name}": {error}', { name: f.name, error: t((e as Error).message) }));
        }
      },
      open: async () => {
        if (ctl.unsaved && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
        const f = await pickAndRead(OPEN_FILTERS).catch((e) => {
          window.alert(String(e));
          return null;
        });
        if (f) await loadFile(f);
      },
      save: (saveAs) => saveNow(saveAs),
      importVsdx: async () => {
        if (ctl.unsaved && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
        const f = await pickAndRead([{ name: 'Visio', extensions: ['vsdx'] }]).catch(() => null);
        if (f) await loadFile(f);
      },
      exportSvg: async () => {
        ctl.flushTyping();
        const page = ctl.basePage;
        await saveBytes(`${safeName(page.name)}.svg`, new TextEncoder().encode(pageToSvg(page, ctl.svgOptions(page))), [{ name: 'SVG', extensions: ['svg'] }]);
      },
      exportVsdx: async () => {
        try {
          ctl.flushTyping();
          const data = await exportVsdx(ctl.diagram);
          await saveBytes(`${safeName(ctl.diagram.name)}.vsdx`, data, [{ name: 'Visio', extensions: ['vsdx'] }]);
          const lost = vsdxPicturesLost(ctl.diagram);
          if (lost) window.alert(t('{n} imagen(es) no se exportaron a Visio (solo admite PNG, JPEG y GIF); sus formas salieron sin la imagen.', { n: lost }));
        } catch (e) {
          window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        }
      },
      print: () => {
        frameRef.current?.remove();
        const frame = document.createElement('iframe');
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
        ctl.flushTyping();
        frame.srcdoc = printDocument(ctl.diagram);
        frame.onload = () => {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        };
        document.body.appendChild(frame);
        frameRef.current = frame;
      },
      insertImage: () => imageInput.current?.click(),
      pictureFromClipboard: () => void sources.fromClipboard(),
      pictureFromScreen: () => void sources.fromScreen(),
      pictureIcons: () => sources.openIcons(),
      openLink: (shape) => {
        const l = shape.link;
        if (!l) return;
        if (l.page) ctl.goToPage(l.page);
        else if (l.url) window.open(l.url, '_blank', 'noopener,noreferrer');
      },
      exportData: async () => {
        ctl.flushTyping();
        const page = ctl.basePage;
        if (!page.shapes.some((x) => x.data?.length)) return ctl.say('Ninguna forma tiene datos todavía.');
        await saveBytes(`${safeName(page.name)}-datos.csv`, new TextEncoder().encode('\ufeff' + dataToCsv(page)), [{ name: 'CSV', extensions: ['csv'] }]);
      },
      fitPage: () => {
        const el = document.querySelector<HTMLElement>('.dg-scroller');
        if (!el) return;
        const p = ctl.basePage;
        ctl.setZoom(Math.min((el.clientWidth - 40) / p.width, (el.clientHeight - 40) / p.height) * 100);
      },
      // the buttons ask the system to copy, which answers with the same event as Ctrl+C
      copy: () => byEvent('copy'),
      cut: () => byEvent('cut'),
      paste: async (at) => {
        const incoming = await readSystem();
        // without leave to read the clipboard, what this window copied is pasted
        if (!incoming || !pasteIncoming(ctl, incoming, at, viewCentre(), insertAt)) ctl.paste(at);
      },
      copyPicture: async () => {
        try {
          ctl.flushTyping();
          const page = ctl.basePage;
          const some = ctl.hasSelection;
          const shown: Page = some ? { ...page, layers: undefined, shapes: page.shapes.filter((s) => ctl.selShapes.includes(s.id)), connectors: page.connectors.filter((c) => ctl.selConnectors.includes(c.id)) } : page;
          // a selection goes alone; the whole page, with what is behind it
          const opts = { area: 'content' as const, margin: 8, transparent: false, fields: ctl.fields(), ...(some ? {} : { backgrounds: ctl.svgOptions(page).backgrounds }) };
          const a = exportArea(shown, opts);
          const png = svgToPng(pageToSvg(shown, opts), a.w, a.h, 2).then((b) => new Blob([b.buffer as ArrayBuffer], { type: 'image/png' }));
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
          ctl.say('La imagen se copió al portapapeles.');
        } catch (e) {
          window.alert(t('No se pudo copiar la imagen: {error}', { error: (e as Error).message }));
        }
      },
      // the close guard asks about unsaved changes, here and from the title bar
      close: () => void closeThisWindow(),
    }),
    [ctl, loadFile, saveNow, module.name],
  );

  useEffect(() => {
    const offs = [
      registry.registerAll(coreCommands),
      registry.registerAll(zoomCommands(() => zoomRef.current, (z) => ctl.setZoom(clampZoom(z)), clampZoom).map((c) => ({ ...c, shortcut: c.id === 'zoom.reset' ? undefined : c.shortcut }))),
      registry.registerAll(diagramCommands(ui)),
    ];
    fileCommands(registry);
    const unsub = ctl.subscribe(() => registry.invalidate());
    return () => {
      offs.forEach((o) => o());
      unsub();
    };
  }, [registry, ui, ctl]);

  /** A template takes this window while nothing is in it; otherwise it opens another. */
  const startFrom = useCallback(
    (id: string) => {
      const tpl = templateOf(id);
      if (!tpl) return;
      if (ctl.welcome || ctl.pristine) ctl.useTemplate(tpl, say);
      else void openModuleWindow('diagram', module.name, undefined, { template: id });
    },
    [ctl, module.name],
  );

  // a new window offers the templates, unless it was asked to open something
  useEffect(() => {
    const asked = new URLSearchParams(location.search);
    const tpl = templateOf(asked.get('template') ?? '');
    if (tpl) ctl.useTemplate(tpl, say);
    else if (!asked.get('open') && welcomeWanted() && ctl.pristine) {
      ctl.welcome = true;
      ctl.touch();
    }
  }, [ctl]);

  useEffect(() => {
    const path = new URLSearchParams(location.search).get('open');
    if (!path || !isTauri()) return;
    readPath(path).then(loadFile, (e) => window.alert(t('No se pudo abrir "{name}": {error}', { name: path, error: String(e) })));
  }, [loadFile]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __novaDiagram: unknown }).__novaDiagram = { ctl, load: (text: string, name: string) => loadFile({ name, path: null, data: new TextEncoder().encode(text) }) };
  }, [ctl, loadFile]);

  useCloseGuard(() => ctl.unsaved);

  // Ctrl+click on a shape with a link follows it
  useEffect(() => {
    ctl.openLinkHandler = (sh) => ui.openLink(sh);
    return () => {
      ctl.openLinkHandler = undefined;
    };
  }, [ctl, ui]);

  const sources = useImageSources((f) => onImageFiles([f]));
  const onImageFiles = async (files: File[]) => {
    for (const f of files) {
      if (!/^image\/(png|jpeg|gif|webp|svg\+xml|bmp)$/.test(f.type)) {
        ctl.say('Solo se pueden insertar imágenes PNG, JPEG, GIF, WebP, SVG o BMP.');
        continue;
      }
      if (f.size > 8_000_000) {
        ctl.say('La imagen pesa más de 8 MB; usa una más pequeña.');
        continue;
      }
      const src: string = await new Promise((ok, bad) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => bad(r.error);
        r.readAsDataURL(f);
      });
      const dim = await new Promise<{ w: number; h: number }>((ok) => {
        const im = new Image();
        im.onload = () => ok({ w: im.naturalWidth || 160, h: im.naturalHeight || 120 });
        im.onerror = () => ok({ w: 160, h: 120 });
        im.src = src;
      });
      ctl.insertImage(src, dim.w, dim.h);
    }
  };
  useEffect(() => {
    insertImages.current = (files, at) => ctl.onImageFiles?.(files, at);
    ctl.onImageFiles = (files, at) => {
      void (async () => {
        for (const f of files) {
          if (!/^image\//.test(f.type)) continue;
          const src: string = await new Promise((ok, bad) => {
            const r = new FileReader();
            r.onload = () => ok(String(r.result));
            r.onerror = () => bad(r.error);
            r.readAsDataURL(f);
          });
          const dim = await new Promise<{ w: number; h: number }>((ok) => {
            const im = new Image();
            im.onload = () => ok({ w: im.naturalWidth || 160, h: im.naturalHeight || 120 });
            im.onerror = () => ok({ w: 160, h: 120 });
            im.src = src;
          });
          ctl.insertImage(src, dim.w, dim.h, at);
        }
      })();
    };
    return () => {
      ctl.onImageFiles = undefined;
    };
  }, [ctl]);

  const tabs = useMemo(() => diagramTabs(ui), [ui]);
  const backstage: BackstageEntry[] = useMemo(() => {
    const pages = backstageEntries(module.name).filter((e) => e.kind === 'page');
    return [
      { kind: 'command', command: 'diagram.new' },
      { kind: 'command', command: 'diagram.template' },
      { kind: 'command', command: 'diagram.open' },
      { kind: 'separator' },
      { kind: 'command', command: 'diagram.save' },
      { kind: 'command', command: 'diagram.saveAs' },
      { kind: 'command', command: 'diagram.import.vsdx' },
      { kind: 'command', command: 'diagram.export.vsdx' },
      { kind: 'command', command: 'diagram.export.svg' },
      { kind: 'command', command: 'diagram.export.png' },
      { kind: 'command', command: 'diagram.print' },
      { kind: 'separator' },
      ...pages,
      { kind: 'command', command: 'diagram.about' },
      { kind: 'command', command: 'file.close' },
    ] as BackstageEntry[];
  }, [module.name]);

  const close = () => setDialog(null);
  const p = ctl.basePage;
  const selCount = ctl.selShapes.length + ctl.selConnectors.length;

  return (
    <AppFrame
      appId={module.id}
      appName={module.name}
      registry={registry}
      tabs={tabs}
      qat={['diagram.save', 'diagram.undo', 'diagram.redo']}
      docTitle={ctl.docTitle}
      backstage={backstage}
      zoom={{ value: ctl.zoom, onChange: (v) => ctl.setZoom(clampZoom(v)), min: 10, max: 400 }}
      statusLeft={
        <>
          <span>
            {p.shapes.length === 1 ? t('1 forma') : t('{n} formas', { n: p.shapes.length })} · {p.connectors.length === 1 ? t('1 conector') : t('{n} conectores', { n: p.connectors.length })}
          </span>
          {selCount > 0 && <span>{t('{n} seleccionados', { n: selCount })}</span>}
          {p.scale && <span>{t('Escala 1 : {n}', { n: p.scale })}</span>}
          {p.isBackground && <span role="status">{t('Página de fondo')}</span>}
          {ctl.tool === 'connector' && <span role="status">{t('Herramienta Conector: arrastra de una forma a otra')}</span>}
          {ctl.recording && <RecordingStatus name={ctl.recording.name} paused={ctl.recording.paused} onPause={() => ctl.pauseRecording()} onStop={() => ctl.stopRecording()} />}
          {ctl.message && <span role="alert">{t(ctl.message)}</span>}
          <span aria-live="polite">{saveError || (ctl.justSaved && !ctl.unsaved ? t('Guardado') : '')}</span>
        </>
      }
      contentFill
    >
      <div className="dg-app">
        {!ctl.contentEnabled && ctl.macros.length > 0 && (
          <div className="dg-secbar" role="alert">
            <span>
              <strong>{t('ADVERTENCIA DE SEGURIDAD:')}</strong> {t('se deshabilitó el contenido activo (macros) de este diagrama.')}
            </span>
            <button type="button" onClick={() => ctl.enableContent()}>
              {t('Habilitar contenido')}
            </button>
          </div>
        )}
        <StencilPanel ctl={ctl} onImage={() => ui.insertImage()} onOpenGallery={() => void ui.openGallery()} />
        <div className="dg-main">
          {ctl.welcome && <Welcome onPick={startFrom} onClose={() => ctl.closeWelcome()} />}
          {ctl.finding && (
            <FindPanel key={ctl.finding.replace ? 'replace' : 'find'} className="dg-findbar" host={findHost} replace={ctl.finding.replace} onClose={() => ctl.closeFind()} />
          )}
          <Stage ctl={ctl} onMenu={(at, target) => setMenu({ ...at, label: t('Menú de lo seleccionado'), items: contextMenu(ui, registry, target) })} />
          <div className="dg-pagebar" role="tablist" aria-label={t('Páginas')}>
            {/* the background pages go last, apart */}
            {[...ctl.diagram.pages.filter((x) => !x.isBackground), ...ctl.diagram.pages.filter((x) => x.isBackground)].map((pg) => (
              <button
                key={pg.id}
                type="button"
                role="tab"
                aria-selected={pg.id === ctl.pageId}
                className={`dg-pagetab${pg.id === ctl.pageId ? ' is-active' : ''}${pg.isBackground ? ' is-back' : ''}`}
                title={pg.isBackground ? t('Página de fondo') : undefined}
                onClick={() => ctl.goToPage(pg.id)}
                onDoubleClick={() => setDialog('rename')}
              >
                {pg.name}
              </button>
            ))}
            <button type="button" className="dg-pageadd" aria-label={t('Página nueva')} title={t('Página nueva')} onClick={() => ctl.newPage()}>
              +
            </button>
          </div>
        </div>
        {ctl.pane === 'data' && <DataPane ctl={ctl} />}
        {ctl.pane === 'layers' && <LayersPane ctl={ctl} />}
        {ctl.pane === 'comments' && <CommentsPanel ctl={ctl} />}
        {ctl.pane === 'size' && <SizePane ctl={ctl} />}
        {ctl.pane === 'check' && <CheckPane ctl={ctl} />}
        <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/bmp" multiple hidden aria-hidden="true" tabIndex={-1} data-testid="dg-image-input" onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; void onImageFiles(fs); }} />
      </div>
      {dialog === 'templates' && <TemplatesDialog onPick={startFrom} onClose={close} />}
      {(dialog === 'dataNew' || dialog === 'dataAttach' || dialog === 'dataUpdate') && <DataDialog ctl={ctl} mode={dialog === 'dataNew' ? 'new' : dialog === 'dataAttach' ? 'attach' : 'update'} onClose={close} />}
      {dialog === 'dataGraphics' && <GraphicsDialog ctl={ctl} onClose={close} />}
      {dialog === 'report' && <ReportDialog ctl={ctl} onClose={close} />}
      {dialog === 'spelling' && <DiagramSpellDialog ctl={ctl} onClose={close} />}
      {dialog === 'macros' && <MacroListDialog ctl={ctl} onClose={close} onEdit={() => setDialog('macroEditor')} />}
      {dialog === 'macroEditor' && <MacroEditorDialog ctl={ctl} onClose={close} />}
      {dialog === 'macroSecurity' && <MacroSecurity ctl={ctl} onClose={close} />}
      {dialog === 'recordMacro' && <RecordMacroDialog taken={ctl.macroRt.procedures().map((p) => p.name)} onStart={(n, d) => ctl.startRecording(n, d)} onClose={close} />}
      <StickyDialog open={dialog === 'layout'} onClose={close}>
        {dialog === 'layout' && <LayoutForm ctl={ctl} onClose={close} />}
      </StickyDialog>
      <StickyDialog open={dialog === 'link'} onClose={close}>
        {dialog === 'link' && <LinkForm ctl={ctl} onClose={close} />}
      </StickyDialog>
      <StickyDialog open={dialog === 'page'} onClose={close}>
        {dialog === 'page' && <PageSetup ctl={ctl} onClose={close} />}
      </StickyDialog>
      <StickyDialog open={dialog === 'printSetup'} onClose={close}>
        {dialog === 'printSetup' && <PrintForm ctl={ctl} onClose={close} onPrint={() => ui.print()} />}
      </StickyDialog>
      {dialog === 'pictureCorrections' && <FormatPictureDialog host={diagramPictureHost(ctl)} tab="corrections" onClose={close} />}
      {dialog === 'pictureColor' && <FormatPictureDialog host={diagramPictureHost(ctl)} tab="color" onClose={close} />}
      {dialog === 'pictureArtistic' && <FormatPictureDialog host={diagramPictureHost(ctl)} tab="artistic" onClose={close} />}
      {sources.dialog}
      {dialog === 'removeBg' && <RemoveBackgroundDialog host={diagramPictureHost(ctl)} onClose={close} />}
      <StickyDialog open={dialog === 'imageText'} onClose={close} width={640}>
        {dialog === 'imageText' && <ImageTextForm ctl={ctl} onClose={close} />}
      </StickyDialog>
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
      <StickyDialog open={dialog === 'imageAlt'} onClose={close}>
        {dialog === 'imageAlt' && <AltForm ctl={ctl} onClose={close} />}
      </StickyDialog>
      <StickyDialog open={dialog === 'rename'} onClose={close}>
        {dialog === 'rename' && <RenameForm ctl={ctl} onClose={close} />}
      </StickyDialog>
      <StickyDialog open={dialog === 'png'} onClose={close}>
        {dialog === 'png' && <PngForm ctl={ctl} onClose={close} />}
      </StickyDialog>
      <Dialog open={dialog === 'about'} modalType="modal" onOpenChange={(_e, d) => !d.open && close()}>
        <DialogSurface style={{ maxWidth: 520, width: '92vw' }}>
          <DialogBody>
            <DialogTitle>{t('Acerca de Nova Diagram')}</DialogTitle>
            <DialogContent>
              <p>Nova Diagram {VERSION}</p>
              <p>{t('Diagramas libres (MPL-2.0) de SuiteNova. Grupos, capas, contenedores y carriles, diseño automático, imágenes, vínculos y datos de forma. Guarda en .novadiagram y exporta SVG, PNG, PDF y Visio (.vsdx); consulta docs/LIMITACIONES.md para saber qué se conserva.')}</p>
            </DialogContent>
            <DialogActions>
              <DialogTrigger disableButtonEnhancement>
                <Button appearance="primary">{t('Cerrar')}</Button>
              </DialogTrigger>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      <Dialog open={dialog === 'shortcuts'} modalType="modal" onOpenChange={(_e, d) => !d.open && close()}>
        <DialogSurface style={{ maxWidth: 600, width: '92vw' }}>
          <DialogBody>
            <DialogTitle>{t('Atajos de teclado')}</DialogTitle>
            <DialogContent>
              <table className="nw-shortcuts">
                <tbody>
                  {SHORTCUTS.map(([k, d]) => (
                    <tr key={k}>
                      <th scope="row">
                        <kbd>{k}</kbd>
                      </th>
                      <td>{t(d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DialogContent>
            <DialogActions>
              <DialogTrigger disableButtonEnhancement>
                <Button appearance="primary">{t('Cerrar')}</Button>
              </DialogTrigger>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </AppFrame>
  );
}
