import { AppFrame, CommandRegistry, clampZoom, coreCommands, t, useCommandState, useCore, useLocale, useThemeMode, useSystemDark, useSetting, SETTING_LOCALE, type BackstageEntry, type Locale } from '@suitenova/core-ui';
import { svgFromUri } from '@suitenova/icon-core';
import { uriBytes } from '../icons/raster';
import { useImageSources } from '../images/useSources';
import { ReadAloudBar } from '../voice/ReadAloudBar';
import { Workbook, filterCounts, formatA1, formatRect, parseA1, type Scalar } from '@suitenova/calc-engine';
import { PasswordError, readWorkbook, writeXlsx } from '@suitenova/xlsx-io';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { helpTab, zoomCommands } from '../common';
import { pickAndRead, readPath, saveBytes } from '../fileio';
import { addRecent } from '../recents';
import type { ModuleInfo } from '../modules';
import { backstageEntries, fileCommands } from '../options';
import { useCloseGuard } from '../close-guard';
import { closeThisWindow, isTauri, openModuleWindow } from '../platform';
import { calcCommands, type CalcUI, type DialogKind } from './commands';
import { parseCsv, toCsv } from './csv';
import { DialogHost } from './dialogs';
import { CalcDoc } from './doc';
import { FilterMenu } from './FilterMenu';
import { FormulaBar } from './FormulaBar';
import { calcPalette, readSystemColors } from './render';
import { GridView } from './GridView';
import { PageLayoutView } from './PageLayoutView';
import './icons';
import './messages';
import './messages-cf';
import './messages-objects';
import './messages-protect';
import './messages-chartfit';
import './messages-cf2';
import './messages-filter2';
import './messages-stat';
import './messages-edit';
import './messages-formulas';
import './messages-data';
import './messages-view';
import './messages-shape';
import '../wordart/messages';
import '../math/messages';
import { calcTabs } from './ribbonDef';
import { SheetTabs } from './SheetTabs';
import { ListMenu } from './ObjectLayer';
import { PivotPane } from './dlg-pivot';
import { CommentsPanel } from './CommentsPanel';
import { WatchPanel } from './dlg-formulas';
import { imageSize, pickImage, readImageFile } from './imagePick';
import './calc.css';
import './calc-objects.css';
import { RecordingStatus } from '../macros/RecordDialogs';

const XLSX_FILTERS = [{ name: 'Libro de Excel', extensions: ['xlsx'] }];
const OPEN_FILTERS = [
  { name: 'Hojas de cálculo', extensions: ['xlsx', 'xlsm', 'xltx', 'xltm', 'xlsb', 'xls', 'ods', 'csv', 'tsv', 'txt'] },
  { name: 'Libro de Excel', extensions: ['xlsx', 'xlsm', 'xltx', 'xltm', 'xlsb', 'xls'] },
  { name: 'Hoja de cálculo de OpenDocument', extensions: ['ods'] },
  { name: 'Texto separado por comas', extensions: ['csv', 'tsv', 'txt'] },
];
const CSV_FILTERS = [{ name: 'CSV (delimitado por comas)', extensions: ['csv'] }];

type MenuTarget = 'cell' | 'col' | 'row';
const MENUS: Record<MenuTarget, (string | '-')[]> = {
  cell: ['calc.cut', 'calc.copy', 'calc.paste', 'calc.pasteValues', 'calc.pasteFormulas', 'calc.pasteFormats', 'calc.pasteTranspose', '-', 'calc.insertCells', 'calc.deleteCells', 'calc.clearContents', 'calc.clearFormats', '-', 'calc.filter', 'calc.sortAsc', 'calc.sortDesc', '-', 'calc.comment.new', 'calc.note.new', 'calc.link', '-', 'calc.formatCells'],
  col: ['calc.cut', 'calc.copy', 'calc.paste', '-', 'calc.insertCols', 'calc.deleteCols', 'calc.clearContents', '-', 'calc.hideCols', 'calc.showCols', 'calc.colWidth', 'calc.autoFitCols'],
  row: ['calc.cut', 'calc.copy', 'calc.paste', '-', 'calc.insertRows', 'calc.deleteRows', 'calc.clearContents', '-', 'calc.hideRows', 'calc.showRows', 'calc.rowHeight', 'calc.autoFitRows'],
};

/** The quick formatting row Excel shows above the cell menu. */
const MINI: [string, string, string][] = [
  ['calc.bold', '*', 'font-weight:700'],
  ['calc.italic', '*', 'font-style:italic'],
  ['calc.currency', '€', ''],
  ['calc.percent', '%', ''],
  ['calc.thousands', '000', ''],
];

function MiniButton({ id, glyph, css, onDone }: { id: string; glyph: string; css: string; onDone: () => void }) {
  const { registry } = useCore();
  const { def, enabled } = useCommandState(id);
  if (!def) return null;
  return (
    <button
      type="button"
      className="calc-menu__mini-btn"
      title={t(def.label)}
      aria-label={t(def.label)}
      disabled={!enabled}
      style={css === 'font-weight:700' ? { fontWeight: 700 } : css === 'font-style:italic' ? { fontStyle: 'italic' } : undefined}
      onClick={() => {
        onDone();
        registry.run(id);
      }}
    >
      {glyph === '*' ? t(def.label).charAt(0).toUpperCase() : glyph}
    </button>
  );
}

function MenuEntry({ id, onDone }: { id: string; onDone: () => void }) {
  const { registry } = useCore();
  const { def, enabled, shortcut } = useCommandState(id);
  if (!def) return null;
  return (
    <li
      role="menuitem"
      aria-disabled={!enabled}
      className={enabled ? '' : 'is-disabled'}
      onClick={() => {
        if (!enabled) return;
        onDone();
        registry.run(id);
      }}
    >
      <span>{t(def.label)}</span>
      {shortcut && <kbd>{shortcut}</kbd>}
    </li>
  );
}

function Status({ doc }: { doc: CalcDoc }) {
  useSyncExternalStore(doc.subscribe, doc.getVersion);
  const stats = doc.selectionStats();
  const counts = doc.hasColumnFilters ? filterCounts(doc.sheet) : null;
  const fmt = (n: number) => new Intl.NumberFormat(doc.locale === 'es' ? 'es-ES' : 'en-US', { maximumFractionDigits: 6 }).format(n);
  return (
    <>
      {doc.recording && <RecordingStatus name={doc.recording.name} paused={doc.recording.paused} onPause={() => doc.pauseRecording()} onStop={() => doc.stopRecording()} />}
      <span>{doc.notice ?? (doc.edit ? (doc.edit.mode === 'edit' ? t('Modificar') : t('Introducir')) : counts ? t('{shown} de {total} registros encontrados', counts) : t('Listo'))}</span>
      {doc.wb.needsCalculation && <span>{t('Calcular')}</span>}
      {doc.wb.circularRefs.length > 0 && !doc.wb.calc.iterate && <span>{t('Circular')}: {formatA1(doc.wb.circularRefs[0]!.row, doc.wb.circularRefs[0]!.col)}</span>}
      {stats && (
        <>
          {stats.numeric > 0 && <span>{t('Promedio')}: {fmt(stats.avg)}</span>}
          <span>{t('Recuento')}: {stats.count}</span>
          {stats.numeric > 0 && <span>{t('Suma')}: {fmt(stats.sum)}</span>}
        </>
      )}
    </>
  );
}

export function CalcApp({ module }: { module: ModuleInfo }) {
  const registry = useMemo(() => new CommandRegistry(), []);
  const doc = useMemo(() => new CalcDoc(), []);
  const [zoom, setZoom] = useState(100);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [dialogArg, setDialogArg] = useState<unknown>(undefined);
  const [filterMenu, setFilterMenu] = useState<{ col: number; x: number; y: number } | null>(null);
  const [listMenu, setListMenu] = useState<{ row: number; col: number; x: number; y: number; width: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; target: MenuTarget } | null>(null);
  const [localeSetting] = useSetting<Locale>(SETTING_LOCALE, 'es');
  useLocale();
  const mode = useThemeMode();
  const systemDark = useSystemDark();
  // the sheet, its editor and its charts are dark only with a dark contrast theme of Windows
  const dark = mode === 'contrast' && systemDark;
  // a change between a dark and a light contrast theme reads the system colours again
  const palette = useMemo(() => calcPalette(mode, mode === 'contrast' ? readSystemColors() : null), [mode, systemDark]);
  useSyncExternalStore(doc.subscribe, doc.getVersion);

  // the formula language follows the interface language
  useEffect(() => {
    doc.locale = localeSetting === 'en' ? 'en' : 'es';
    doc.touch();
  }, [doc, localeSetting]);

  const loadFile = useCallback(
    async (file: { name: string; path: string | null; data: Uint8Array }) => {
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
          const text = new TextDecoder('utf-8').decode(file.data);
          const rows = parseCsv(text, lower.endsWith('.tsv') ? '\t' : undefined);
          const wb = new Workbook();
          const sheetId = wb.sheets[0]!.id;
          wb.renameSheet(sheetId, file.name.replace(/\.[^.]+$/, '').slice(0, 31) || 'Hoja1');
          wb.transact(() => {
            rows.forEach((row, r) => {
              row.forEach((v, c) => {
                if (v === '') return;
                wb.setInput(sheetId, r, c, v.startsWith('=') ? `'${v}` : v);
              });
            });
          });
          doc.load(wb, file.name.replace(/\.[^.]+$/, '') + '.xlsx', null);
          return;
        }
        let opened: Awaited<ReturnType<typeof readWorkbook>> | null = null;
        let password: string | undefined;
        for (let attempt = 0; !opened; attempt++) {
          try {
            opened = await readWorkbook(file.data, password);
          } catch (e) {
            if (!(e instanceof PasswordError) || attempt >= 3) throw e;
            const asked = window.prompt(t(e.wrong ? 'La contraseña no es correcta. Escriba la contraseña de "{name}":' : 'El libro "{name}" tiene contraseña. Escríbala:', { name: file.name }), '');
            if (asked === null) return;
            password = asked;
          }
        }
        const { workbook, warnings, kind, vba } = opened;
        const asXlsx = kind === 'xlsx' && !/\.(xlsm|xltx|xltm)$/.test(lower);
        // other formats are saved as .xlsx, in a new file: the original is never overwritten
        doc.load(workbook, asXlsx ? file.name : file.name.replace(/\.[^.]+$/, '') + '.xlsx', asXlsx ? file.path : null);
        doc.vbaProject = vba ?? null;
        if (asXlsx) addRecent({ path: file.path, name: file.name, app: 'calc' });
        if (warnings.length) window.alert(t('El archivo se abrió, pero:') + '\n\n' + [...new Set(warnings)].slice(0, 12).join('\n'));
      } catch (e) {
        window.alert(t('No se pudo abrir "{name}": {error}', { name: file.name, error: (e as Error).message }));
      }
    },
    [doc],
  );

  // doble clic en un SmartArt (lo dibuja ObjectLayer, que no conoce los cuadros): abre su edición
  useEffect(() => {
    const open = () => {
      if (doc.x.selectedSmartArt) {
        setDialogArg(undefined);
        setDialog('smartart');
      }
    };
    window.addEventListener('nova-calc-smartart-edit', open);
    return () => window.removeEventListener('nova-calc-smartart-edit', open);
  }, [doc]);

  // doble clic en una ecuación (la dibuja ObjectLayer): abre su edición
  useEffect(() => {
    const open = () => {
      if (doc.sheet.shapes.find((o) => o.id === doc.x.selectedShape)?.math) {
        setDialogArg(undefined);
        setDialog('equation');
      }
    };
    window.addEventListener('nova-calc-equation-edit', open);
    return () => window.removeEventListener('nova-calc-equation-edit', open);
  }, [doc]);

  const sources = useImageSources(
    async (f) => {
      const img = await readImageFile(f);
      doc.x.insertImage(img.mime, img.data, img.width, img.height, img.name);
    },
    // an icon goes in as an icon: the PNG is the picture and its SVG hangs from it
    (picks) => {
      for (const p of picks) doc.x.insertIcon(uriBytes(p.png), new TextEncoder().encode(svgFromUri(p.svg) ?? ''), p.size, p.name);
    },
  );
  const ui: CalcUI = useMemo(
    () => ({
      doc,
      openDialog: (k, arg) => {
        setDialogArg(arg);
        setDialog(k);
      },
      getZoom: () => zoomRef.current,
      setZoom: (z) => setZoom(clampZoom(z)),
      newWindow: () => void openModuleWindow('calc', module.name),
      open: async () => {
        if (doc.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
        const f = await pickAndRead(OPEN_FILTERS).catch((e) => {
          window.alert(String(e));
          return null;
        });
        if (f) await loadFile(f);
      },
      save: async (saveAs) => {
        doc.commitIfEditing();
        try {
          const bytes = await writeXlsx(doc.wb);
          const base = (doc.fileName ?? 'Libro1').replace(/\.[^.]+$/, '');
          const keepPath = !saveAs && doc.filePath?.toLowerCase().endsWith('.xlsx') ? doc.filePath : null;
          const saved = await saveBytes(`${base}.xlsx`, bytes, XLSX_FILTERS, keepPath);
          if (saved) {
            doc.markSaved(saved.name, saved.path);
            addRecent({ path: saved.path, name: saved.name, app: 'calc' });
          }
        } catch (e) {
          window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        }
      },
      exportCsv: async () => {
        doc.commitIfEditing();
        const text = toCsv(doc.wb, doc.activeSheetId, { locale: doc.locale, rawValues: false });
        const bytes = new TextEncoder().encode('﻿' + text);
        await saveBytes(`${doc.sheet.name}.csv`, bytes, CSV_FILTERS);
      },
      exportAs: async (kind) => {
        doc.commitIfEditing();
        const io = await import('@suitenova/xlsx-io');
        if (kind === 'xlsm') {
          if (!doc.vbaProject) return;
          const base = (doc.fileName ?? 'Libro1').replace(/\.[^.\\/]+$/, '');
          await saveBytes(`${base}.xlsm`, await io.writeXlsm(doc.wb, doc.vbaProject), [{ name: 'Libro de Excel habilitado para macros', extensions: ['xlsm'] }]);
          return;
        }
        const out = kind === 'ods' ? { bytes: await io.writeOds(doc.wb), warnings: [] as string[] } : kind === 'xlsb' ? await io.writeXlsb(doc.wb) : io.writeXls(doc.wb);
        const filters = kind === 'ods' ? [{ name: 'Hoja de cálculo de OpenDocument', extensions: ['ods'] }] : kind === 'xlsb' ? [{ name: 'Libro binario de Excel', extensions: ['xlsb'] }] : [{ name: 'Libro de Excel 97-2003', extensions: ['xls'] }];
        const base = (doc.fileName ?? 'Libro1').replace(/\.[^.\\/]+$/, '');
        const saved = await saveBytes(`${base}.${kind}`, out.bytes, filters);
        if (saved && out.warnings.length) window.alert(out.warnings.join('\n'));
      },
      // the close guard asks about unsaved changes, here and from the title bar
      close: () => void closeThisWindow(),
      openUrl: (url) => {
        window.open(url, '_blank', 'noopener,noreferrer');
      },
      insertPicture: async () => {
        try {
          const img = await pickImage();
          if (img) doc.x.insertImage(img.mime, img.data, img.width, img.height, img.name);
        } catch (e) {
          window.alert((e as Error).message);
        }
      },
      pictureFromClipboard: () => void sources.fromClipboard(),
      pictureFromScreen: () => void sources.fromScreen(),
      pictureIcons: () => sources.openIcons(),
      restorePictureSize: async () => {
        const im = doc.sheet.images.find((i) => i.id === doc.x.selectedImage);
        const media = im ? doc.wb.media.get(im.media) : undefined;
        if (!im || !media) return;
        try {
          const size = await imageSize(media.data, media.mime);
          doc.x.updateImage(im.id, { width: size.width, height: size.height }, 'Tamaño original de la imagen');
        } catch (e) {
          window.alert((e as Error).message);
        }
      },
    }),
    [doc, loadFile, module.name],
  );

  // commands
  useEffect(() => {
    const offs = [
      registry.registerAll(coreCommands),
      registry.registerAll(zoomCommands(() => zoomRef.current, (z) => setZoom(clampZoom(z)), clampZoom).map((c) => ({ ...c, shortcut: undefined, hint: c.id === 'zoom.in' ? 'Ctrl+rueda' : undefined }))),
      registry.registerAll(calcCommands(ui)),
    ];
    fileCommands(registry);
    const unsub = doc.subscribe(() => registry.invalidate());
    return () => {
      offs.forEach((o) => o());
      unsub();
    };
  }, [registry, ui, doc]);
  useEffect(() => registry.invalidate(), [registry, zoom]);

  // opened from the hub's recent list
  useEffect(() => {
    const path = new URLSearchParams(location.search).get('open');
    if (!path || !isTauri()) return;
    readPath(path).then(loadFile, (e) => window.alert(t('No se pudo abrir "{name}": {error}', { name: path, error: String(e) })));
  }, [loadFile]);

  // test hook used by scripts/e2e-calc.mjs (development only)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __novaCalc: unknown }).__novaCalc = {
      text: (addr: string) => {
        const p = parseA1(addr)!;
        return doc.display(doc.activeSheetId, p.row, p.col).text;
      },
      colWidth: (c: number) => doc.wb.colWidth(doc.activeSheetId, c),
      /** Guarda el libro como .xlsx y lo vuelve a leer; devuelve las formas de la primera hoja y el XML del dibujo. */
      xlsxRoundTrip: async () => {
        const { readXlsx, writeXlsx } = await import('@suitenova/xlsx-io');
        const bytes = await writeXlsx(doc.wb);
        const back = await readXlsx(bytes);
        const JSZip = (await import('jszip')).default;
        const zip = await JSZip.loadAsync(bytes);
        const drawing = await zip.file(/^xl\/drawings\/drawing\d+\.xml$/)[0]?.async('string');
        return { charts: back.workbook.sheets[0]!.charts.map((c) => ({ ...c })), shapes: back.workbook.sheets[0]!.shapes, images: back.workbook.sheets[0]!.images.map((i) => ({ ...i })), drawing: drawing ?? '' };
      },
      /** Opens a file as the Open command does (for the checks of the tests). */
      open: (name: string, data: number[]) => loadFile({ name, path: null, data: new Uint8Array(data) }),
      /** The reader and writer of .xlsx (for the checks of the tests). */
      io: () => import('@suitenova/xlsx-io'),
      doc,
    };
  }, [doc]);

  // global events from child widgets
  useEffect(() => {
    const openFn = () => setDialog('function');
    const openKind = (e: Event) => setDialog((e as CustomEvent<DialogKind>).detail);
    window.addEventListener('nova:insert-function', openFn);
    window.addEventListener('nova:calc-dialog', openKind);
    return () => {
      window.removeEventListener('nova:insert-function', openFn);
      window.removeEventListener('nova:calc-dialog', openKind);
    };
  }, []);

  // warn about unsaved changes when the window is closed
  useCloseGuard(() => doc.dirty);

  // close menus on outside click
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  const chartSelected = !!doc.selectedChart && !!doc.chartById(doc.selectedChart);
  const active = doc.sel.active;
  const flags = {
    chart: chartSelected,
    table: !!doc.sheet.tables.some((tb) => active.row >= tb.ref.r1 && active.row <= tb.ref.r2 && active.col >= tb.ref.c1 && active.col <= tb.ref.c2) && !doc.x.selectedImage && !doc.x.selectedSlicer && !doc.x.selectedShape && !chartSelected,
    pivot: !!doc.wb.pivotAt(doc.activeSheetId, active.row, active.col) && !chartSelected,
    sparkline: doc.sheet.sparklines.some((g) => g.items.some((i) => i.row === active.row && i.col === active.col)),
    picture: !!doc.x.selectedImage && !doc.x.selectedSmartArt,
    smartart: !!doc.x.selectedSmartArt,
    shape: !!doc.x.selectedShape,
    slicer: !!doc.x.selectedSlicer,
  };
  const flagKey = Object.values(flags).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tabs = useMemo(() => calcTabs(ui, flags), [ui, flagKey]);
  const backstage: BackstageEntry[] = useMemo(() => {
    const base = backstageEntries(module.name);
    const pages = base.filter((e) => e.kind === 'page');
    return [
      { kind: 'command', command: 'calc.new' },
      { kind: 'command', command: 'calc.open' },
      { kind: 'separator' },
      { kind: 'command', command: 'calc.save' },
      { kind: 'command', command: 'calc.saveAs' },
      { kind: 'command', command: 'calc.exportCsv' },
      { kind: 'command', command: 'calc.exportOds' },
      { kind: 'command', command: 'calc.exportXls' },
      { kind: 'command', command: 'calc.exportXlsb' },
      { kind: 'command', command: 'calc.exportXlsm' },
      { kind: 'separator' },
      ...pages,
      { kind: 'command', command: 'calc.about' },
      { kind: 'command', command: 'file.close' },
    ] as BackstageEntry[];
  }, [module.name]);

  return (
    <AppFrame
      appId={module.id}
      appName={module.name}
      registry={registry}
      tabs={tabs}
      qat={['calc.save', 'calc.undo', 'calc.redo']}
      docTitle={doc.title}
      backstage={backstage}
      zoom={{ value: zoom, onChange: (z) => setZoom(clampZoom(z)), min: 10, max: 400 }}
      statusLeft={<Status doc={doc} />}
      contentFill
    >
      <div className="calc">
        {!doc.contentEnabled && doc.wb.macros.length > 0 && (
          <div className="calc-secbar" role="alert">
            <span>
              <strong>{t('ADVERTENCIA DE SEGURIDAD:')}</strong> {t('se deshabilitó el contenido activo (macros y funciones de código) de este archivo.')}
            </span>
            <button type="button" onClick={() => doc.enableContent()}>
              {t('Habilitar contenido')}
            </button>
          </div>
        )}
        {doc.showFormulaBar && <FormulaBar doc={doc} />}
        {doc.reader.visible && <ReadAloudBar ctrl={doc.reader.voice} onClose={() => doc.reader.stop()} showText prefix={(b) => doc.reader.label(b)} />}
        <div className="calc-body">
          <div className="calc-main">
            {doc.viewMode === 'pageLayout' ? <PageLayoutView doc={doc} ui={ui} /> : <GridView
              doc={doc}
              zoom={zoom / 100}
              dark={dark}
              palette={palette}
              onZoomChange={(z) => setZoom(clampZoom(z))}
              onContextMenu={(x, y, target) => setMenu({ x, y, target })}
              onFilterButton={(col, x, y) => setFilterMenu({ col, x, y })}
              onListButton={(row, col, x, y, width) => setListMenu({ row, col, x, y, width })}
              onFollowLink={(link) => {
                const err = doc.x.followHyperlink(link, ui.openUrl);
                if (err) window.alert(err);
              }}
            />}
          </div>
          {doc.x.pivotPane && <PivotPane ui={ui} onDialog={(kind, arg) => ui.openDialog(kind, arg)} />}
          {doc.x.commentsPane && <CommentsPanel ui={ui} />}
          {doc.watchOpen && <WatchPanel ui={ui} />}
        </div>
        <SheetTabs doc={doc} ui={ui} />
      </div>
      {menu && (
        <ul className="calc-menu" style={{ left: Math.min(menu.x, window.innerWidth - 260), top: Math.min(menu.y, window.innerHeight - 380) }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
          {menu.target === 'cell' && (
            <li role="presentation" className="calc-menu__mini">
              {MINI.map(([id, glyph, css]) => (
                <MiniButton key={id} id={id} glyph={glyph} css={css} onDone={() => setMenu(null)} />
              ))}
            </li>
          )}
          {MENUS[menu.target].map((id, i) => (id === '-' ? <li key={i} role="separator" /> : <MenuEntry key={id} id={id} onDone={() => setMenu(null)} />))}
        </ul>
      )}
      {listMenu && <ListMenu doc={doc} row={listMenu.row} col={listMenu.col} x={listMenu.x} y={listMenu.y} width={listMenu.width} onClose={() => setListMenu(null)} />}
      {filterMenu && (
        <FilterMenu doc={doc} col={filterMenu.col} x={filterMenu.x} y={filterMenu.y} onClose={() => setFilterMenu(null)} onCustom={() => ui.openDialog('customFilter', filterMenu.col)} />
      )}
      {sources.dialog}
      <DialogHost ui={ui} registry={registry} kind={dialog} arg={dialogArg} onClose={() => setDialog(null)} />
    </AppFrame>
  );
}

void formatRect;
void helpTab;
export type { Scalar };
