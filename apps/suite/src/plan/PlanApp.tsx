import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from '@fluentui/react-components';
import { AppFrame, CommandRegistry, clampZoom, coreCommands, setMessageScope, t, useLocale, type BackstageEntry } from '@suitenova/core-ui';
import { reportById, exportCsv, exportMspdi, fingerprint, formatDate, formatDuration, importMspdi, liveSubprojects, parseProject, refreshSubproject, reportToCsv, reportToHtml, serializeProject, dayOfTime, dayOfIso, isoOf, nowIn, projectTemplate, type Day, type PageSetup, type Project } from '@suitenova/plan-core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { zoomCommands } from '../common';
import { pickAndRead, readPath, saveBytes } from '../fileio';
import type { ModuleInfo } from '../modules';
import { backstageEntries, fileCommands } from '../options';
import { useCloseGuard } from '../close-guard';
import { closeThisWindow, isTauri, openModuleWindow } from '../platform';
import { addRecent } from '../recents';
import { planCommands, type PlanDialog, type PlanUI } from './commands';
import { PlanCtl, fmtDate } from './ctl';
import { cellText } from './columns';
import { RecordMacroDialog, RecordingStatus } from '../macros/RecordDialogs';
import { MacroEditorDialog, MacroListDialog, MacroSecurity } from './dlg-macros';
import { BaselinesDialog, CalendarDialog, ColumnsDialog, CustomFieldsDialog, FiltersDialog, GroupsDialog, LevelDialog, ProjectDialog, SplitDialog, TaskDialog } from './Dialogs';
import { NetworkView, ReportsView, ResourceGraph, ResourceSheet, UsageView } from './Views';
import { Gantt, type GanttHandle } from './Gantt';
import './icons';
import './messages';
import { ganttPrintHtml, type PrintChart, type PrintInput, type PrintRow } from './print';
import { ImportDialog, type ImportRequest } from './dlg-excel';
import { PageSetupDialog, PictureDialog, type Capture, type PictureRequest, type Range } from './dlg-print';
import { ReportDialog } from './dlg-report';
import { StartingDialog, TemplatesDialog, Welcome, defaultDate, welcomeWanted, type StartingRequest } from './dlg-templates';
import { exportProjectXlsx, readSource, reportWorkbook, type ImportMode, type ImportResult } from './excel';
import { ganttLegend, lineInView } from './legend';
import { svgToPng } from './picture';
import { ProgramDialog } from './dlg-program';
import { hasTypedChange } from './typing';
import { ContextMenu, type MenuAt } from '../mail/ContextMenu';
import { FindPanel } from '../find';
import { PlacesSpellDialog } from '../spell/PlacesSpellDialog';
import { planFindHost } from './find-host';
import { fittedWidth, screenMeasure } from './fit';
import { headerMenu, taskMenu } from './menu';
import { GanttDialog } from './dlg-gantt';
import { CalendarView } from './CalendarView';
import { Inspector } from './Inspector';
import { TaskDetails } from './TaskDetails';
import { TeamPlanner } from './TeamPlanner';
import { TimelineView, timelinePng } from './Timeline';
import { correct, misspelled } from './spelling';
import { planTabs } from './ribbonDef';
import './plan.css';
import { VERSION } from '../version';

const PLAN_FILTERS = [{ name: 'Proyecto de Nova Plan', extensions: ['novaplan'] }];
// .mpp is listed so that choosing one explains why it cannot be read instead of hiding the file
const OPEN_FILTERS = [{ name: 'Proyectos', extensions: ['novaplan', 'xml', 'mpp'] }];
const AUTOSAVE_MS = 1500;
/** Copied tasks travel whole between windows of Nova Plan in a type of their own; other programs get the text. */
const CLIP_TYPE = 'application/x-nova-plan';
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Proyecto';

const SHORTCUTS: [string, string][] = [
  ['Ctrl+N / O / S', 'Nuevo / Abrir / Guardar'],
  ['Ctrl+Z / Y', 'Deshacer / Rehacer'],
  ['Ctrl+Alt+N', 'Tarea nueva'],
  ['Flechas / Mayús+flechas', 'Moverse por la tabla / seleccionar varias filas'],
  ['F2 o escribir', 'Editar la celda activa (Esc cancela)'],
  ['Enter / Mayús+Enter', 'Terminar la celda y bajar o subir'],
  ['Tab / Mayús+Tab', 'Pasar a la celda siguiente o a la anterior'],
  ['Insert / Supr', 'Insertar una tarea / borrar las celdas (o las tareas enteras seleccionadas)'],
  ['Ctrl+C / X / V', 'Copiar, cortar y pegar tareas o celdas'],
  ['Ctrl+D', 'Rellenar hacia abajo'],
  ['Mayús+Espacio / Ctrl+A', 'Seleccionar la tarea entera / todas'],
  ['Mayús+F10', 'Menú de la tarea'],
  ['Ctrl+F / Ctrl+H', 'Buscar / reemplazar'],
  ['F7', 'Ortografía'],
  ['Ctrl+B / Ctrl+I', 'Negrita / cursiva en las tareas seleccionadas'],
  ['Ctrl+rueda', 'Acercar o alejar el diagrama'],
  ['Flechas en el divisor', 'Cambiar el ancho de la tabla'],
  ['Mayús+F2', 'Información de la tarea'],
  ['Ctrl+F2 / Ctrl+Mayús+F2', 'Vincular / desvincular tareas seleccionadas'],
  ['Alt+Mayús+flechas', 'Sangrar, anular sangría y mover la tarea'],
  ['Ctrl+Supr', 'Eliminar tarea'],
  ['Alt', 'Atajos de la cinta (KeyTips)'],
];

/** The Gantt chart and its table to be printed, as they are on screen (columns, filter, groups and collapsed rows). */
function buildPrintInput(ctl: PlanCtl, chart: PrintChart | null): PrintInput {
  const ctx = ctl.ctx;
  const columns = ctl.columnDefs();
  const rows: PrintRow[] = ctx
    ? ctl.display().map((row) => {
        if (row.kind === 'group') {
          const n = row.node.totals.count;
          return { kind: 'group', depth: row.depth, label: `${row.label} — ${n === 1 ? t('1 tarea') : t('{n} tareas', { n })}` };
        }
        const task = ctl.project.tasks[row.index]!;
        const s = ctl.textStyle(row.index);
        const style = [s.color && `color:${s.color}`, s.fill && `background:${s.fill}`, s.italic && 'font-style:italic', s.bold !== undefined && `font-weight:${s.bold ? 700 : 400}`, ctx!.s.tasks[row.index]?.inactive && 'color:#8a8a8a;text-decoration:line-through'].filter(Boolean).join(';');
        return { kind: 'task', number: row.index + 1, cells: columns.map((c) => cellText(ctx, row.index, c.id)), indent: ctl.grouped ? 0 : task.outline - 1, summary: !!ctx.s.tasks[row.index]?.summary, ...(style ? { style } : {}) };
      })
    : [];
  const s = ctl.sched;
  const day = (time: number) => formatDate(dayOfTime(time));
  const now = nowIn(ctl.project.timeZone);
  const display = ctl.display();
  const tasksAt = (positions: number[]) => positions.flatMap((i) => (display[i]?.kind === 'task' ? [(display[i] as { index: number }).index] : []));
  const lines = { today: lineInView(chart, 'pl-today'), status: lineInView(chart, 'pl-status') };
  const legendOf = (positions: number[]) => (ctx ? ganttLegend(ctx, ctl.gantt, { rows: tasksAt(positions), critical: ctl.showCritical, baseline: ctl.baselineShown, lines, tr: t }) : []);
  return {
    title: ctl.project.name,
    columns: columns.map((c) => ({ ...c, label: t(c.label) })),
    rows,
    chart,
    pageLabel: (page, pages) => t('Página {page} de {pages}', { page, pages }),
    ...(ctl.project.page ? { page: ctl.project.page } : {}),
    fields: { date: day(now), time: `${String(Math.floor((now % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(now % 60)).padStart(2, '0')}`, start: s ? day(s.start) : '', finish: s ? day(s.finish) : '', statusDate: ctl.project.statusDate === null ? '' : day(ctl.project.statusDate) },
    legend: legendOf(display.map((_, i) => i)),
    legendOf,
  };
}

const MPP_MESSAGE = 'Los archivos .mpp de Microsoft Project (formato binario propio) no se pueden abrir. En Project usa Archivo > Guardar como > "XML de Project (*.xml)" y abre ese archivo aquí.';

/** Read a project file: Nova Plan JSON or Microsoft Project XML. */
function parseAny(file: { name: string; data: Uint8Array }): { project: Project; warnings: string[]; xml: boolean } {
  // the .mpp container starts with the OLE signature D0 CF 11 E0
  const d = file.data;
  if (file.name.toLowerCase().endsWith('.mpp') || (d[0] === 0xd0 && d[1] === 0xcf && d[2] === 0x11 && d[3] === 0xe0)) throw new Error(t(MPP_MESSAGE));
  const text = new TextDecoder('utf-8').decode(d);
  if (/^\s*</.test(text)) {
    const r = importMspdi(text);
    return { project: r.project, warnings: r.warnings, xml: true };
  }
  return { project: parseProject(text), warnings: [], xml: false };
}

export function PlanApp({ module }: { module: ModuleInfo }) {
  const registry = useMemo(() => new CommandRegistry(), []);
  const ctl = useMemo(() => new PlanCtl(), []);
  const [zoom, setZoom] = useState(100);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [dialog, setDialog] = useState<PlanDialog | null>(null);
  const [importing, setImporting] = useState<ImportRequest | null>(null);
  const [starting, setStarting] = useState<StartingRequest | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const gantt = useRef<GanttHandle>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  /** The search bar: closed, or open to find or to replace. */
  const [finding, setFinding] = useState<'find' | 'replace' | null>(null);
  const findHost = useMemo(() => planFindHost(ctl), [ctl]);
  const closeFind = () => {
    findHost.clear();
    setFinding(null);
    document.querySelector<HTMLElement>('.pl-table')?.focus();
  };
  /** Set while a button asks the system to copy: then the selection goes, whatever has the focus. */
  const asked = useRef(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // in this window the words of a plan come first
  useLayoutEffect(() => {
    setMessageScope('plan');
    return () => setMessageScope(null);
  }, []);
  useLocale();
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);

  const saveNow = useCallback(
    async (saveAs: boolean, silent = false) => {
      try {
        const written = ctl.project;
        const data = new TextEncoder().encode(serializeProject(ctl.saved));
        const base = (ctl.fileName ?? ctl.project.name).replace(/\.[^.]+$/, '');
        const keep = !saveAs && ctl.filePath?.toLowerCase().endsWith('.novaplan') ? ctl.filePath : null;
        const saved = await saveBytes(`${safeName(base)}.novaplan`, data, PLAN_FILTERS, keep);
        if (saved) {
          ctl.markSaved(saved.name, saved.path, written);
          if (!silent) addRecent({ path: saved.path, name: saved.name, app: 'plan' });
          setSaveFailed(false);
        }
      } catch (e) {
        if (!silent) window.alert(t('No se pudo guardar: {error}', { error: (e as Error).message }));
        else setSaveFailed(true);
      }
    },
    [ctl],
  );

  useEffect(() => {
    if (!isTauri() || !ctl.filePath || !ctl.dirty) return;
    const id = setTimeout(() => void saveNow(false, true), AUTOSAVE_MS);
    return () => clearTimeout(id);
  });

  // subprojects with a live link are read again when their file has changed
  const syncing = useRef(false);
  const syncLive = useCallback(async () => {
    if (syncing.current || !isTauri()) return;
    const live = liveSubprojects(ctl.project);
    if (!live.length) return;
    syncing.current = true;
    try {
      const found: { id: string; name: string; project: Project; stamp: string }[] = [];
      for (const task of live) {
        try {
          const file = await readPath(task.subproject!.path!);
          const stamp = fingerprint(file.data);
          if (stamp !== task.subproject!.stamp) found.push({ id: task.id, name: task.subproject!.name, project: parseAny(file).project, stamp });
        } catch {
          // the file is not there (or not readable) right now: the copy stays as it is
        }
      }
      if (!found.length) return;
      let project = ctl.project;
      for (const f of found) if (project.tasks.some((x) => x.id === f.id)) project = refreshSubproject(project, f.id, f.project, f.stamp).project;
      if (project !== ctl.project) {
        ctl.commit(project);
        ctl.say(t('Subproyecto actualizado desde su archivo: {name}', { name: found.map((f) => f.name).join(', ') }));
      }
    } finally {
      syncing.current = false;
    }
  }, [ctl]);
  const syncRef = useRef(syncLive);
  syncRef.current = syncLive;

  const loadFile = useCallback(
    async (file: { name: string; path: string | null; data: Uint8Array }) => {
      try {
        const parsed = parseAny(file);
        if (parsed.xml) {
          ctl.load(parsed.project, null, null);
          ctl.dirty = true;
          ctl.touch();
          if (parsed.warnings.length) window.alert(t('El proyecto se importó, pero:') + '\n\n' + [...new Set(parsed.warnings)].slice(0, 12).join('\n'));
        } else {
          ctl.load(parsed.project, file.name, file.path);
          addRecent({ path: file.path, name: file.name, app: 'plan' });
          void syncRef.current();
        }
      } catch (e) {
        window.alert(t('No se pudo abrir "{name}": {error}', { name: file.name, error: (e as Error).message }));
      }
    },
    [ctl],
  );

  /** Print a page through a hidden frame. The frame is not given the focus: the keyboard stays in the program. */
  const printPage = useCallback((page: string) => {
    frameRef.current?.remove();
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.srcdoc = page;
    frame.onload = () => frame.contentWindow?.print();
    document.body.appendChild(frame);
    frameRef.current = frame;
  }, []);

  /** The report on screen as a page (and the data behind it). */
  const reportHtml = (setup: PageSetup | undefined = ctl.project.page, preview?: number) => {
    const sched = ctl.sched;
    if (!sched || !sched.tasks.length) {
      ctl.say(t('No hay tareas que mostrar en el informe.'));
      return null;
    }
    const report = reportById(ctl.reportId, ctl.project, sched, { baseline: ctl.baselineShown, now: nowIn(ctl.project.timeZone) });
    const page = reportToHtml(report, { project: ctl.project.name, lang: document.documentElement.lang || 'es', date: new Date().toLocaleDateString(), autoPrint: false, ...(setup ? { page: setup } : {}), ...(preview ? { preview } : {}) }, t);
    return { report, page, title: report.title };
  };

  /** Draw the whole chart (not just what is on screen), copy it, then go back to the windowed view. */
  const capture = useCallback<Capture>(
    (range?: Range) =>
      new Promise((resolve) => {
        ctl.fullRender = true;
        ctl.touch();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const input = buildPrintInput(ctl, gantt.current?.chart(range) ?? null);
            ctl.fullRender = false;
            ctl.touch();
            resolve(input);
          }),
        );
      }),
    [ctl],
  );

  const takePicture = (to: 'clipboard' | 'file', picture: PictureRequest) => {
    const failed = (e: unknown) => window.alert(t('No se pudo crear la imagen: {error}', { error: (e as Error).message }));
    const png = () => svgToPng(picture.svg, picture.width, picture.height);
    if (to === 'clipboard') {
      if (!navigator.clipboard?.write) return failed(new Error(t('El sistema no permite copiar imágenes desde aquí: guárdala como imagen.')));
      navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]).then(() => ctl.say('La imagen se copió al portapapeles.'), failed);
      return;
    }
    png()
      .then(async (blob) => saveBytes(`${safeName(ctl.project.name)} - Gantt.png`, new Uint8Array(await blob.arrayBuffer()), [{ name: 'PNG', extensions: ['png'] }]))
      .catch(failed);
  };

  const imported = (r: ImportResult, mode: ImportMode) => {
    if (mode === 'new' && ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
    ctl.applyImport(r.project, mode === 'new');
    ctl.say(r.warnings.length ? t('Importado, con {n} avisos.', { n: r.warnings.length }) : t('Importación terminada.'));
  };

  const ui: PlanUI = useMemo(
    () => ({
      ctl,
      openDialog: (k) => setDialog(k),
      fromProject: async () => {
        const f = await pickAndRead(OPEN_FILTERS).catch((e) => {
          window.alert(String(e));
          return null;
        });
        if (!f) return;
        try {
          const read = parseAny(f);
          // what an XML of Project could not bring is said here too
          if (read.xml && read.warnings.length) window.alert(t('El proyecto se importó, pero:') + '\n\n' + [...new Set(read.warnings)].slice(0, 12).join('\n'));
          setStarting({ project: read.project, fileName: f.name });
        } catch (e) {
          window.alert(t('No se pudo abrir "{name}": {error}', { name: f.name, error: (e as Error).message }));
        }
      },
      openFind: (replace) => setFinding(replace ? 'replace' : 'find'),
      fitColumn: (id) => ctl.setWidth(id, fittedWidth(ctl, id, screenMeasure(), t)),
      timelineImage: (kind) => {
        const failed = (e: unknown) => window.alert(t('No se pudo crear la imagen: {error}', { error: (e as Error).message }));
        if (kind === 'copy') {
          if (!navigator.clipboard?.write) return failed(new Error(t('El sistema no permite copiar imágenes desde aquí: guárdala como imagen.')));
          navigator.clipboard.write([new ClipboardItem({ 'image/png': timelinePng() })]).then(() => ctl.say('La imagen se copió al portapapeles.'), failed);
          return;
        }
        timelinePng()
          .then(async (png) => saveBytes(`${safeName(ctl.project.name)} - ${t('Línea de tiempo')}.png`, new Uint8Array(await png.arrayBuffer()), [{ name: 'PNG', extensions: ['png'] }]))
          .catch(failed);
      },
      zoomChart: (what) => {
        if (what === 'in' || what === 'out') {
          const factor = what === 'in' ? 1.35 : 1 / 1.35;
          return ctl.view === 'gantt' ? gantt.current?.zoomBy(factor) : ctl.zoomChart(factor);
        }
        const s = ctl.sched;
        if (!s) return;
        const picked = what === 'selection' ? ctl.selected.flatMap((i) => s.tasks[i] ?? []) : s.tasks;
        if (picked.length) gantt.current?.zoomToSpan(Math.min(...picked.map((x) => x.start)), Math.max(...picked.map((x) => x.finish)));
      },
      newWindow: () => void openModuleWindow('plan', module.name),
      open: async () => {
        if (ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
        const f = await pickAndRead(OPEN_FILTERS).catch((e) => {
          window.alert(String(e));
          return null;
        });
        if (f) await loadFile(f);
      },
      save: (saveAs) => saveNow(saveAs),
      importMspdi: async () => {
        if (ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
        const f = await pickAndRead([{ name: 'Project XML', extensions: ['xml'] }]).catch(() => null);
        if (f) await loadFile(f);
      },
      exportMspdi: async () => {
        await saveBytes(`${safeName(ctl.project.name)}.xml`, new TextEncoder().encode(exportMspdi(ctl.project)), [{ name: 'Project XML', extensions: ['xml'] }]);
      },
      exportMspdiExtended: async () => {
        await saveBytes(`${safeName(ctl.project.name)}.xml`, new TextEncoder().encode(exportMspdi(ctl.project, { extendedFields: true })), [{ name: 'Project XML', extensions: ['xml'] }]);
      },
      exportXlsx: async () => {
        await saveBytes(`${safeName(ctl.project.name)}.xlsx`, await exportProjectXlsx(ctl.project, t), [{ name: 'Excel', extensions: ['xlsx'] }]);
      },
      importSheet: async () => {
        const f = await pickAndRead([{ name: 'Excel o CSV', extensions: ['xlsx', 'xlsm', 'csv', 'txt'] }]).catch(() => null);
        if (!f) return;
        try {
          const source = await readSource(f.data, f.name);
          if (!source.sheets.some((s) => s.rows.length)) throw new Error(t('El archivo no tiene filas que importar.'));
          setImporting({ source, fileName: f.name });
        } catch (e) {
          window.alert(t('No se pudo leer "{name}": {error}', { name: f.name, error: (e as Error).message }));
        }
      },
      exportReport: async (kind) => {
        const html = reportHtml();
        if (!html) return;
        const base = `${safeName(ctl.project.name)} - ${t(html.title)}`;
        if (kind === 'xlsx') await saveBytes(`${base}.xlsx`, await reportWorkbook(html.report, t), [{ name: 'Excel', extensions: ['xlsx'] }]);
        else if (kind === 'html') await saveBytes(`${base}.html`, new TextEncoder().encode(html.page), [{ name: 'HTML', extensions: ['html'] }]);
        else await saveBytes(`${base}.csv`, new TextEncoder().encode('\uFEFF' + reportToCsv(html.report, t)), [{ name: 'CSV', extensions: ['csv'] }]);
      },
      printReport: () => {
        const html = reportHtml();
        if (!html) return;
        printPage(html.page);
      },
      exportCsv: async () => {
        await saveBytes(`${safeName(ctl.project.name)}.csv`, new TextEncoder().encode(exportCsv(ctl.project)), [{ name: 'CSV', extensions: ['csv'] }]);
      },
      print: () => void capture().then((input) => input && printPage(ganttPrintHtml(input))),
      insertSubproject: async () => {
        const f = await pickAndRead([{ name: 'Proyectos', extensions: ['novaplan', 'xml'] }]).catch(() => null);
        if (!f) return;
        try {
          const parsed = parseAny(f);
          const warnings = [...parsed.warnings, ...ctl.insertSubproject(parsed.project, f.path, f.path ? fingerprint(f.data) : undefined)];
          ctl.say(warnings.length ? [...new Set(warnings)].slice(0, 3).join(' · ') : '');
        } catch (e) {
          ctl.say(t('No se pudo insertar "{name}": {error}', { name: f.name, error: (e as Error).message }));
        }
      },
      refreshSubproject: async () => {
        const task = ctl.activeTask;
        if (!task?.subproject?.path) return;
        try {
          const file = await readPath(task.subproject.path);
          const parsed = parseAny(file);
          const r = refreshSubproject(ctl.project, task.id, parsed.project, fingerprint(file.data));
          ctl.commit(r.project);
          ctl.say(r.warnings.length ? [...new Set(r.warnings)].slice(0, 3).join(' · ') : t('Subproyecto actualizado.'));
        } catch (e) {
          ctl.say(t('No se pudo actualizar el subproyecto: {error}', { error: (e as Error).message }));
        }
      },
      scrollToToday: () => gantt.current?.scrollToDay(dayOfTime(nowIn(ctl.project.timeZone))),
      scrollToSelection: () => gantt.current?.scrollToSelection(),
      clipboard: (kind) => {
        if (kind !== 'paste') {
          asked.current = true;
          const answered = document.execCommand(kind);
          asked.current = false;
          if (!answered) void (kind === 'copy' ? ctl.copy() : ctl.cut());
          return;
        }
        // a button has no paste event: the clipboard is read, if the system allows it
        const own = () => {
          ctl.paste();
          ctl.say(t('No se pudo leer el portapapeles del sistema: se pegó lo copiado en esta ventana. Usa Ctrl+V para lo copiado en otros programas.'));
        };
        if (!navigator.clipboard?.readText) return own();
        navigator.clipboard.readText().then((text) => void ctl.paste({ text, payload: null }), own);
      },
      // the close guard asks about unsaved changes, here and from the title bar
      close: () => void closeThisWindow(),
    }),
    [ctl, loadFile, saveNow, printPage, capture, module.name],
  );

  useEffect(() => {
    const offs = [
      registry.registerAll(coreCommands),
      registry.registerAll(zoomCommands(() => zoomRef.current, (z) => setZoom(clampZoom(z)), clampZoom).map((c) => ({ ...c, shortcut: c.id === 'zoom.reset' ? undefined : c.shortcut }))),
      registry.registerAll(planCommands(ui)),
    ];
    fileCommands(registry);
    const unsub = ctl.subscribe(() => registry.invalidate());
    return () => {
      offs.forEach((o) => o());
      unsub();
    };
  }, [registry, ui, ctl]);
  useEffect(() => registry.invalidate(), [registry, zoom]);

  // copy, cut and paste of tasks and cells: the keys and the buttons both end here
  useEffect(() => {
    // text in a box, in a dialog or chosen on screen keeps the clipboard of the system
    const elsewhere = (e: ClipboardEvent) => {
      if (ctl.view !== 'gantt') return true;
      if (asked.current) return false;
      const el = e.target instanceof Element ? e.target : null;
      return !!el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]') || !!window.getSelection()?.toString();
    };
    const copy = (e: ClipboardEvent) => {
      if (elsewhere(e) || !e.clipboardData) return;
      const data = ctl.copy(e.type === 'cut');
      if (!data) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', data.text);
      if (data.payload) e.clipboardData.setData(CLIP_TYPE, data.payload);
      if (e.type === 'cut') ctl.clearSelection();
    };
    const paste = (e: ClipboardEvent) => {
      if (elsewhere(e) || !e.clipboardData) return;
      const text = e.clipboardData.getData('text/plain');
      const payload = e.clipboardData.getData(CLIP_TYPE) || null;
      if (!text && !payload) return;
      e.preventDefault();
      ctl.paste({ text, payload });
    };
    document.addEventListener('copy', copy);
    document.addEventListener('cut', copy);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', copy);
      document.removeEventListener('paste', paste);
    };
  }, [ctl]);

  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== 'hidden') void syncRef.current();
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);

  /** A template takes this window while nothing is in it; otherwise it opens another. */
  const createFrom = useCallback(
    (id: string, date: Day, name: string) => {
      const tpl = projectTemplate(id);
      if (!tpl) return;
      if (ctl.welcome || ctl.pristine) ctl.load(tpl.build({ date, name, say: t }), null, null);
      else void openModuleWindow('plan', module.name, undefined, { template: id, date: isoOf(date), name });
    },
    [ctl, module.name],
  );
  /** A project made from another one replaces what is here. */
  const startWith = (project: Project) => {
    if (ctl.dirty && !window.confirm(t('Hay cambios sin guardar. ¿Abrir otro archivo y descartarlos?'))) return;
    setStarting(null);
    ctl.load(project, null, null);
  };

  // a new window offers the templates, unless it was asked to open something
  useEffect(() => {
    const asked = new URLSearchParams(location.search);
    const tpl = projectTemplate(asked.get('template') ?? '');
    if (tpl) ctl.load(tpl.build({ date: dayOfIso(asked.get('date') ?? '') ?? defaultDate(tpl), name: asked.get('name') ?? '', say: t }), null, null);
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
    (window as unknown as { __novaPlan: unknown }).__novaPlan = {
      text: (i: number, col: string) => (ctl.ctx ? cellText(ctl.ctx, i, col) : ''),
      ctl,
      load: (text: string, name: string) => loadFile({ name, path: null, data: new TextEncoder().encode(text) }),
    };
  }, [ctl, loadFile]);

  useCloseGuard(() => ctl.dirty || hasTypedChange());

  const tabs = useMemo(() => planTabs(), []);
  const backstage: BackstageEntry[] = useMemo(() => {
    const pages = backstageEntries(module.name).filter((e) => e.kind === 'page');
    return [
      { kind: 'command', command: 'plan.new' },
      { kind: 'command', command: 'plan.template' },
      { kind: 'command', command: 'plan.fromProject' },
      { kind: 'command', command: 'plan.open' },
      { kind: 'separator' },
      { kind: 'command', command: 'plan.save' },
      { kind: 'command', command: 'plan.saveAs' },
      { kind: 'command', command: 'plan.import.mspdi' },
      { kind: 'command', command: 'plan.import.sheet' },
      { kind: 'command', command: 'plan.export.mspdi' },
      { kind: 'command', command: 'plan.export.xlsx' },
      { kind: 'command', command: 'plan.export.csv' },
      { kind: 'command', command: 'plan.print' },
      { kind: 'command', command: 'plan.pageSetup' },
      { kind: 'command', command: 'plan.copyPicture' },
      { kind: 'separator' },
      ...pages,
      { kind: 'command', command: 'plan.about' },
      { kind: 'command', command: 'file.close' },
    ] as BackstageEntry[];
  }, [module.name]);

  const s = ctl.sched;
  const closeDialog = () => setDialog(null);
  const nTasks = ctl.project.tasks.length;

  return (
    <AppFrame
      appId={module.id}
      appName={module.name}
      registry={registry}
      tabs={tabs}
      qat={['plan.save', 'plan.undo', 'plan.redo']}
      docTitle={ctl.docTitle}
      backstage={backstage}
      zoom={{ value: zoom, onChange: (v) => setZoom(clampZoom(v)), min: 50, max: 300 }}
      statusLeft={
        <>
          <span>{nTasks === 1 ? t('1 tarea') : t('{n} tareas', { n: nTasks })}</span>
          {s && nTasks > 0 && (
            <span>
              {fmtDate(Math.floor(s.start / 1440))} – {fmtDate(Math.floor(s.finish / 1440))} · {formatDuration(s.duration, false, ctl.project)}
            </span>
          )}
          {ctl.project.fromFinish && ctl.project.finish !== undefined && <span>{t('Programado desde el fin: {date}', { date: fmtDate(Math.floor(ctl.project.finish / 1440)) })}</span>}
          {s && s.overallocations.length > 0 && <span role="status">⚠ {t('Recursos sobreasignados')}: {new Set(s.overallocations.map((o) => o.resource)).size}</span>}
          {ctl.recording && <RecordingStatus name={ctl.recording.name} paused={ctl.recording.paused} onPause={() => ctl.pauseRecording()} onStop={() => ctl.stopRecording()} />}
          {ctl.message && <span role="alert" className="pl-msg">{t(ctl.message)}</span>}
          <span aria-live="polite">{saveFailed && ctl.dirty ? t('No se pudo guardar automáticamente') : ctl.upToDate ? t('Guardado') : ''}</span>
        </>
      }
      contentFill
    >
      <div className="pl-app nv-work">
        {!ctl.contentEnabled && ctl.macros.length > 0 && (
          <div className="pl-secbar" role="alert">
            <span>
              <strong>{t('ADVERTENCIA DE SEGURIDAD:')}</strong> {t('se deshabilitó el contenido activo (macros) de este proyecto.')}
            </span>
            <button type="button" onClick={() => ctl.enableContent()}>
              {t('Habilitar contenido')}
            </button>
          </div>
        )}
        {finding && (ctl.view === 'gantt' || ctl.view === 'resourceSheet') && <FindPanel key={`${finding}-${ctl.view}`} className="pl-findbar" host={findHost} replace={finding === 'replace'} onClose={closeFind} />}
        <div className="pl-main">
        <div className="pl-col">
        {ctl.view === 'calendar' && <CalendarView ctl={ctl} onOpen={() => setDialog('task')} />}
        {ctl.view === 'timeline' && <TimelineView ctl={ctl} onOpen={() => setDialog('task')} />}
        {ctl.view === 'teamPlanner' && <TeamPlanner ctl={ctl} zoom={zoom} onOpen={() => setDialog('task')} />}
        {ctl.view === 'gantt' && (
          <Gantt
            ref={gantt}
            ctl={ctl}
            zoom={zoom}
            onMenu={(x, y) => setMenu({ x, y, label: t('Tarea'), items: taskMenu(registry) })}
            onHeaderMenu={(column, x, y) => setMenu({ x, y, label: t('Columna'), items: headerMenu(ctl, column, ui, () => setDialog('columns')) })}
          />
        )}
        {ctl.view === 'network' && <NetworkView ctl={ctl} />}
        {ctl.view === 'taskUsage' && <UsageView ctl={ctl} mode="task" />}
        {ctl.view === 'resourceUsage' && <UsageView ctl={ctl} mode="resource" />}
        {ctl.view === 'resourceSheet' && <ResourceSheet ctl={ctl} onInfo={(id) => { ctl.foundResource = id; setDialog('resource'); }} />}
        {ctl.view === 'resourceGraph' && <ResourceGraph ctl={ctl} />}
        {ctl.view === 'reports' && <ReportsView ctl={ctl} onEdit={(existing) => setDialog(existing ? 'reportEdit' : 'reportNew')} />}
        {ctl.details && ctl.view !== 'reports' && <TaskDetails ctl={ctl} />}
        </div>
        {ctl.inspector && <Inspector ctl={ctl} onLevel={() => setDialog('level')} onClose={() => ctl.toggleInspector()} />}
        </div>
        {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
        {ctl.welcome && <Welcome onCreate={createFrom} onFromProject={() => void ui.fromProject()} onClose={() => ctl.closeWelcome()} />}
        <TemplatesDialog open={dialog === 'templates'} onCreate={createFrom} onFromProject={() => void ui.fromProject()} onClose={closeDialog} />
        <StartingDialog request={starting} onCreate={startWith} onClose={() => setStarting(null)} />
        {(dialog === 'barStyles' || dialog === 'textStyles' || dialog === 'grid' || dialog === 'timescale' || dialog === 'taskFormat') && <GanttDialog ctl={ctl} id={dialog} onClose={closeDialog} />}
        {(dialog === 'recurring' || dialog === 'update' || dialog === 'resource') && <ProgramDialog ctl={ctl} id={dialog} onClose={closeDialog} />}
        {dialog === 'pageSetup' && (
          <PageSetupDialog
            ctl={ctl}
            capture={capture}
            report={ctl.view === 'reports' ? (setup, width) => reportHtml(setup, width)?.page ?? null : null}
            onPrint={(setup, input) => printPage(ctl.view === 'reports' ? (reportHtml(setup)?.page ?? '') : input ? ganttPrintHtml({ ...input, page: setup }) : '')}
            onClose={closeDialog}
          />
        )}
        {dialog === 'picture' && <PictureDialog ctl={ctl} capture={capture} screen={gantt.current?.visibleSpan() ?? null} selected={ctl.display().flatMap((row, i) => (row.kind === 'task' && ctl.selected.includes(row.index) ? [i] : []))} onTake={takePicture} onClose={closeDialog} />}
        {(dialog === 'reportNew' || dialog === 'reportEdit') && <ReportDialog ctl={ctl} edit={dialog === 'reportEdit'} onClose={closeDialog} />}
        <ImportDialog ctl={ctl} request={importing} onDone={imported} onClose={() => setImporting(null)} />
        {dialog === 'spelling' && (
          <PlacesSpellDialog
            id="pl-sp"
            version={ctl.project}
            find={(ctx) => misspelled(ctl.project, ctx)}
            show={(m) => ctl.reveal(m.row, m.field)}
            change={(places, text) => ctl.commit(correct(ctl.project, places, text))}
            onClose={closeDialog}
          />
        )}
        {dialog === 'macros' && <MacroListDialog ctl={ctl} onClose={closeDialog} onEdit={() => setDialog('macroEditor')} />}
        {dialog === 'recordMacro' && <RecordMacroDialog taken={ctl.macroRt.procedures().map((p) => p.name)} onStart={(n, d) => ctl.startRecording(n, d)} onClose={closeDialog} />}
        {dialog === 'macroEditor' && <MacroEditorDialog ctl={ctl} onClose={closeDialog} />}
        {dialog === 'macroSecurity' && <MacroSecurity ctl={ctl} onClose={closeDialog} />}
        <TaskDialog ctl={ctl} open={dialog === 'task'} onClose={closeDialog} />
        <ProjectDialog ctl={ctl} open={dialog === 'project'} onClose={closeDialog} />
        <LevelDialog ctl={ctl} open={dialog === 'level'} onClose={closeDialog} />
        <CalendarDialog ctl={ctl} open={dialog === 'calendars'} onClose={closeDialog} />
        <BaselinesDialog ctl={ctl} open={dialog === 'baselines'} onClose={closeDialog} />
        <SplitDialog ctl={ctl} open={dialog === 'split'} onClose={closeDialog} />
        <CustomFieldsDialog ctl={ctl} open={dialog === 'customFields'} onClose={closeDialog} />
        <FiltersDialog ctl={ctl} open={dialog === 'filters'} onClose={closeDialog} />
        <GroupsDialog ctl={ctl} open={dialog === 'groups'} onClose={closeDialog} />
        <ColumnsDialog ctl={ctl} open={dialog === 'columns'} onClose={closeDialog} />
        <Dialog open={dialog === 'about'} modalType="modal" onOpenChange={(_e, d) => !d.open && closeDialog()}>
          <DialogSurface style={{ maxWidth: 520, width: '92vw' }}>
            <DialogBody>
              <DialogTitle>{t('Acerca de Nova Plan')}</DialogTitle>
              <DialogContent>
                <p>Nova Plan {VERSION}</p>
                <p>{t('Planificador de proyectos libre (MPL-2.0) de SuiteNova. Guarda en .novaplan e importa y exporta el XML de Microsoft Project (no abre .mpp); consulta docs/LIMITACIONES.md para saber qué se conserva.')}</p>
              </DialogContent>
              <DialogActions>
                <Button appearance="primary" onClick={closeDialog}>
                  {t('Cerrar')}
                </Button>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
        <Dialog open={dialog === 'shortcuts'} modalType="modal" onOpenChange={(_e, d) => !d.open && closeDialog()}>
          <DialogSurface style={{ maxWidth: 560, width: '92vw' }}>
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
                <Button appearance="primary" onClick={closeDialog}>
                  {t('Cerrar')}
                </Button>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      </div>
    </AppFrame>
  );
}

