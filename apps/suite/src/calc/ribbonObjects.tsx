import type { RibbonGroup, RibbonItem, RibbonTab } from '@suitenova/core-ui';
import { ShapeGallery } from '../shapes/ShapeGallery';
import { WarpGallery, WordArtStyleGallery } from '../wordart/WordArtUi';
import { wordArtStyle } from '@suitenova/wordart-core';
import { COLORS_CATALOG, LAYOUT_CATALOG, STYLE_CATALOG } from '@suitenova/smartart-core';
import { CHART_PRESETS } from '../chart/presets';
import type { CalcUI } from './commands';
import { ThemeColorsMenu, ThemeEffectsMenu, ThemeFontsMenu, ThemesMenu } from '../themes';
import { calcThemeHost } from './theme-host';
import { ArtisticItems, AspectItems, PictureStyleItems } from '../images/galleries';
import { PicPopover } from '../images/PicPopover';
import { graphicsItems, selectedIcon } from './icons-ui';
import { calcPictureHost } from './pichost';
import { TableNameField } from './dlg-table';

type Entry = Extract<RibbonItem, { kind: 'dropdown' }>['entries'][number];

const cmd = (command: string): Entry => ({ kind: 'command', command });
const header = (label: string): Entry => ({ kind: 'header', label });

/** The gallery of chart kinds, in groups. */
export function chartEntries(prefix: 'calc.chart.' | 'calc.chartType.'): Entry[] {
  const groups: [string, string][] = [
    ['column', 'Columna'],
    ['bar', 'Barra'],
    ['line', 'Línea'],
    ['area', 'Área'],
    ['pie', 'Circular y anillos'],
    ['scatter', 'Dispersión'],
    ['radar', 'Radar'],
    ['stock', 'Cotizaciones'],
    ['surface', 'Superficie'],
    ['combo', 'Combinado'],
    ['stats', 'Estadísticos y financieros'],
  ];
  const out: Entry[] = [];
  for (const [g, label] of groups) {
    out.push(header(label));
    for (const p of CHART_PRESETS.filter((x) => x.group === g)) out.push(cmd(`${prefix}${p.id}`));
  }
  return out;
}

/** Groups added to the Insert tab. */
export function insertGroups(ui: CalcUI): RibbonGroup[] {
  return [
    {
      id: 'tables',
      label: 'Tablas',
      icon: 'tableGrid',
      items: [
        { kind: 'button', command: 'calc.pivot.create', size: 'large', keytip: 'TD' },
        { kind: 'button', command: 'calc.table.create', size: 'large', keytip: 'TB' },
      ],
    },
    {
      id: 'illustrations',
      label: 'Ilustraciones',
      icon: 'picture',
      items: [
        { kind: 'button', command: 'calc.picture', size: 'large', keytip: 'IM' },
        { kind: 'button', command: 'calc.picture.clipboard', size: 'small', iconOnly: true, keytip: 'IG' },
        { kind: 'button', command: 'calc.picture.screenshot', size: 'small', iconOnly: true, keytip: 'IT' },
        { kind: 'button', command: 'calc.picture.icons', size: 'small', iconOnly: true, keytip: 'IO' },
        { kind: 'custom', id: 'shapesGallery', label: 'Formas', keytip: 'OF', render: () => <ShapeGallery onPick={(k) => void ui.doc.x.insertShape(k)} /> },
        { kind: 'button', command: 'calc.textbox', size: 'large', keytip: 'QT' },
        { kind: 'button', command: 'calc.equation.insert', size: 'large', keytip: 'EQ' },
        { kind: 'button', command: 'calc.insert.smartart', size: 'large', keytip: 'SA' },
        { kind: 'custom', id: 'wordartGallery', label: 'WordArt', keytip: 'WA', render: () => <WordArtStyleGallery onPick={(id) => void ui.doc.x.insertWordArt(id)} /> },
      ],
    },
    {
      id: 'sparklines',
      label: 'Minigráficos',
      icon: 'sparkline',
      items: [
        { kind: 'button', command: 'calc.spark.line', size: 'small', keytip: 'ML' },
        { kind: 'button', command: 'calc.spark.column', size: 'small', keytip: 'MC' },
        { kind: 'button', command: 'calc.spark.winloss', size: 'small', keytip: 'MG' },
      ],
    },
    { id: 'filters', label: 'Filtros', icon: 'slicer', items: [{ kind: 'button', command: 'calc.slicer', size: 'large', keytip: 'SG' }] },
    { id: 'links', label: 'Vínculos', icon: 'link', items: [{ kind: 'button', command: 'calc.link', size: 'large', keytip: 'VI' }] },
    { id: 'comments', label: 'Comentarios', icon: 'note', items: [{ kind: 'button', command: 'calc.note.new', size: 'large', keytip: 'NO' }] },
  ];
}

export function reviewTab(): RibbonTab {
  return {
    id: 'review',
    label: 'Revisar',
    keytip: 'R',
    groups: [
      {
        id: 'proofing',
        label: 'Revisión',
        icon: 'spell',
        items: [
          { kind: 'button', command: 'calc.spell', size: 'large', keytip: 'XO' },
          {
            kind: 'dropdown',
            id: 'spellOptionsMenu',
            label: 'Opciones',
            icon: 'check',
            size: 'large',
            keytip: 'XP',
            entries: [cmd('calc.spell.options'), cmd('calc.spell.dictionary'), cmd('calc.autocorrect')],
          },
        ],
      },
      {
        id: 'comments',
        label: 'Comentarios',
        icon: 'comment',
        items: [
          { kind: 'button', command: 'calc.comment.new', size: 'large', keytip: 'CN' },
          { kind: 'button', command: 'calc.comment.delete', size: 'small', iconOnly: true, keytip: 'CE' },
          { kind: 'button', command: 'calc.comment.prev', size: 'small', iconOnly: true, keytip: 'CA' },
          { kind: 'button', command: 'calc.comment.next', size: 'small', iconOnly: true, keytip: 'CS' },
          { kind: 'button', command: 'calc.comment.pane', size: 'large', keytip: 'CM' },
        ],
      },
      {
        id: 'notes',
        label: 'Notas',
        icon: 'note',
        items: [
          { kind: 'button', command: 'calc.note.new', size: 'large', keytip: 'N' },
          { kind: 'button', command: 'calc.note.delete', size: 'small', keytip: 'E' },
          { kind: 'button', command: 'calc.note.prev', size: 'small', keytip: 'A' },
          { kind: 'button', command: 'calc.note.next', size: 'small', keytip: 'S' },
          { kind: 'dropdown', id: 'convertNotes', label: 'Convertir', icon: 'comment', size: 'small', keytip: 'V', entries: [cmd('calc.note.toComment'), cmd('calc.comment.toNote')] },
          {
            kind: 'dropdown',
            id: 'showNotes',
            label: 'Mostrar notas',
            icon: 'note',
            size: 'large',
            keytip: 'M',
            entries: [cmd('calc.note.toggle'), cmd('calc.note.showAll'), cmd('calc.note.hideAll')],
          },
        ],
      },
      {
        id: 'links',
        label: 'Vínculos',
        icon: 'link',
        items: [
          { kind: 'button', command: 'calc.link', size: 'large', keytip: 'V' },
          { kind: 'button', command: 'calc.link.open', size: 'small', keytip: 'O' },
          { kind: 'button', command: 'calc.link.remove', size: 'small', keytip: 'Q' },
        ],
      },
      {
        id: 'protect',
        label: 'Proteger',
        icon: 'lock',
        items: [
          { kind: 'button', command: 'calc.protectSheet', size: 'large', keytip: 'H' },
          { kind: 'button', command: 'calc.unprotectSheet', size: 'large', keytip: 'U' },
          { kind: 'button', command: 'calc.protectBook', size: 'large', keytip: 'L' },
          { kind: 'button', command: 'calc.unprotectBook', size: 'large', keytip: 'D' },
          { kind: 'button', command: 'calc.lockCells', size: 'small', keytip: 'B' },
        ],
      },
      {
        id: 'imgOcr',
        label: 'Texto de imágenes',
        icon: 'sparkles',
        items: [
          { kind: 'button', command: 'calc.ocr.run', size: 'large', keytip: 'TI' },
          { kind: 'button', command: 'calc.ocr.stop', size: 'small', keytip: 'TS' },
          { kind: 'button', command: 'calc.ocr.auto', size: 'small', keytip: 'TA' },
        ],
      },
    ],
  };
}

export function pageTab(ui: CalcUI): RibbonTab {
  return {
    id: 'page',
    label: 'Diseño de página',
    keytip: 'P',
    groups: [
      {
        id: 'themes',
        label: 'Temas',
        icon: 'palette',
        items: [
          { kind: 'custom', id: 'themeGallery', label: 'Temas', keytip: 'ET', render: () => <ThemesMenu host={calcThemeHost(ui)} size="large" /> },
          { kind: 'custom', id: 'themeColors', label: 'Colores', keytip: 'EC', render: () => <ThemeColorsMenu host={calcThemeHost(ui)} /> },
          { kind: 'custom', id: 'themeFonts', label: 'Fuentes', keytip: 'EF', render: () => <ThemeFontsMenu host={calcThemeHost(ui)} /> },
          { kind: 'custom', id: 'themeEffects', label: 'Efectos', keytip: 'EE', render: () => <ThemeEffectsMenu host={calcThemeHost(ui)} /> },
        ],
      },
      {
        id: 'setup',
        label: 'Configurar página',
        icon: 'print',
        items: [
          { kind: 'dropdown', id: 'margins', label: 'Márgenes', icon: 'print', size: 'large', keytip: 'M', entries: ['normal', 'wide', 'narrow'].map((k) => cmd(`calc.page.margins.${k}`)) },
          { kind: 'dropdown', id: 'orientation', label: 'Orientación', icon: 'print', size: 'large', keytip: 'O', entries: [cmd('calc.page.portrait'), cmd('calc.page.landscape')] },
          { kind: 'dropdown', id: 'paper', label: 'Tamaño', icon: 'print', size: 'large', keytip: 'T', entries: ['A4', 'A3', 'A5', 'Letter', 'Legal'].map((k) => cmd(`calc.page.paper.${k}`)) },
          {
            kind: 'dropdown',
            id: 'printArea',
            label: 'Área de impresión',
            icon: 'print',
            size: 'large',
            keytip: 'AR',
            entries: [cmd('calc.page.areaSet'), cmd('calc.page.areaAdd'), cmd('calc.page.areaClear')],
          },
          { kind: 'dropdown', id: 'breaks', label: 'Saltos', icon: 'print', size: 'large', keytip: 'SA', entries: [cmd('calc.page.break'), cmd('calc.page.breakClear')] },
          { kind: 'button', command: 'calc.page.titles', size: 'large', keytip: 'IT' },
        ],
      },
      {
        id: 'fit',
        label: 'Ajustar área de impresión',
        icon: 'print',
        items: [
          { kind: 'dropdown', id: 'fit', label: 'Escala', icon: 'print', size: 'large', keytip: 'AJ', entries: [cmd('calc.page.fitNone'), cmd('calc.page.fitWidth'), cmd('calc.page.fitAll')] },
        ],
      },
      {
        id: 'sheetOptions',
        label: 'Opciones de la hoja',
        icon: 'gridlines',
        items: [
          { kind: 'button', command: 'calc.page.gridlines', size: 'small', keytip: 'CU' },
          { kind: 'button', command: 'calc.page.headings', size: 'small', keytip: 'EN' },
        ],
      },
      {
        id: 'print',
        label: 'Imprimir',
        icon: 'print',
        items: [
          { kind: 'button', command: 'calc.print', size: 'large', keytip: 'IP' },
          { kind: 'button', command: 'calc.page.setup', size: 'small', keytip: 'CP' },
        ],
      },
    ],
  };
}

export function developerTab(): RibbonTab {
  return {
    id: 'developer',
    label: 'Programador',
    keytip: 'L',
    groups: [
      {
        id: 'code',
        label: 'Código',
        icon: 'code',
        items: [
          { kind: 'button', command: 'calc.macroEditor', size: 'large', keytip: 'ED' },
          { kind: 'button', command: 'calc.macros', size: 'large', keytip: 'MA' },
          { kind: 'button', command: 'calc.macroRecord', size: 'small', keytip: 'GM' },
          { kind: 'button', command: 'calc.macroStop', size: 'small', keytip: 'DG' },
          { kind: 'button', command: 'calc.macroPause', size: 'small', keytip: 'PG' },
        ],
      },
      { id: 'security', label: 'Seguridad', icon: 'run', items: [{ kind: 'button', command: 'calc.macroEnable', size: 'large', keytip: 'YC' }, { kind: 'button', command: 'calc.macroSecurity', size: 'large', keytip: 'SE' }] },
    ],
  };
}

export interface ContextFlags {
  chart: boolean;
  table: boolean;
  pivot: boolean;
  sparkline: boolean;
  picture: boolean;
  smartart: boolean;
  shape: boolean;
  slicer: boolean;
}

const styleMenu = (family: 'Light' | 'Medium' | 'Dark', counts: number): Entry[] => Array.from({ length: counts }, (_x, i) => cmd(`calc.table.style.TableStyle${family}${i + 1}`));
const pivotStyleMenu = (family: 'Light' | 'Medium' | 'Dark', from: number, to: number): Entry[] => Array.from({ length: to - from + 1 }, (_x, i) => cmd(`calc.pivot.style.PivotStyle${family}${from + i}`));

export function contextualTabs(ui: CalcUI, f: ContextFlags): RibbonTab[] {
  const tbl = ui.doc.x.tableAtActive()?.table;
  const table: RibbonTab = {
    id: 'tableDesign',
    label: 'Diseño de tabla',
    keytip: 'JT',
    contextual: { label: 'Herramientas de tabla', color: '#2b7a4b', visible: f.table },
    groups: [
      {
        id: 'props',
        label: 'Propiedades',
        icon: 'tableGrid',
        items: [{ kind: 'custom', id: 'tableName', label: 'Nombre de la tabla', keytip: 'NT', render: () => (tbl ? <TableNameField key={tbl.id} ui={ui} table={tbl} /> : null) }, { kind: 'button', command: 'calc.table.resize', size: 'small', keytip: 'CT' }],
      },
      {
        id: 'tools',
        label: 'Herramientas',
        icon: 'pivot',
        items: [
          { kind: 'button', command: 'calc.table.pivot', size: 'large', keytip: 'RD' },
          { kind: 'button', command: 'calc.table.slicer', size: 'large', keytip: 'IS' },
          { kind: 'button', command: 'calc.table.toRange', size: 'large', keytip: 'CR' },
        ],
      },
      {
        id: 'styleOptions',
        label: 'Opciones de estilo de tabla',
        icon: 'tableGrid',
        items: [
          { kind: 'button', command: 'calc.table.totals', size: 'small', keytip: 'FT' },
          { kind: 'button', command: 'calc.table.rowStripes', size: 'small', keytip: 'FB' },
          { kind: 'button', command: 'calc.table.colStripes', size: 'small', keytip: 'CB' },
          { kind: 'button', command: 'calc.table.firstCol', size: 'small', keytip: 'PC' },
          { kind: 'button', command: 'calc.table.lastCol', size: 'small', keytip: 'UC' },
          { kind: 'button', command: 'calc.table.filter', size: 'small', keytip: 'BF' },
        ],
      },
      {
        id: 'styles',
        label: 'Estilos de tabla',
        icon: 'tableGrid',
        items: [
          { kind: 'dropdown', id: 'styleLight', label: 'Claro', icon: 'tableGrid', size: 'large', keytip: 'EC', entries: styleMenu('Light', 21) },
          { kind: 'dropdown', id: 'styleMedium', label: 'Medio', icon: 'tableGrid', size: 'large', keytip: 'EM', entries: styleMenu('Medium', 28) },
          { kind: 'dropdown', id: 'styleDark', label: 'Oscuro', icon: 'tableGrid', size: 'large', keytip: 'EO', entries: styleMenu('Dark', 11) },
        ],
      },
    ],
  };

  const pivot: RibbonTab = {
    id: 'pivot',
    label: 'Tabla dinámica',
    keytip: 'JD',
    contextual: { label: 'Herramientas de tabla dinámica', color: '#7a4e9b', visible: f.pivot },
    groups: [
      {
        id: 'pivotMain',
        label: 'Tabla dinámica',
        icon: 'pivot',
        items: [
          { kind: 'button', command: 'calc.pivot.options', size: 'large', keytip: 'OP' },
          { kind: 'button', command: 'calc.pivot.delete', size: 'small', keytip: 'EL' },
        ],
      },
      {
        id: 'pivotData',
        label: 'Datos',
        icon: 'refresh',
        items: [
          { kind: 'button', command: 'calc.pivot.refresh', size: 'large', keytip: 'AC' },
          { kind: 'button', command: 'calc.pivot.refreshAll', size: 'small', keytip: 'AT' },
        ],
      },
      {
        id: 'pivotCalc',
        label: 'Cálculos',
        icon: 'pivot',
        items: [
          { kind: 'button', command: 'calc.pivot.calcField', size: 'large', keytip: 'CC' },
          { kind: 'button', command: 'calc.pivot.calcItem', size: 'large', keytip: 'CI' },
        ],
      },
      {
        id: 'pivotShow',
        label: 'Mostrar',
        icon: 'panel',
        items: [
          { kind: 'button', command: 'calc.pivot.fieldList', size: 'large', keytip: 'LC' },
          { kind: 'button', command: 'calc.pivot.chart', size: 'large', keytip: 'GD' },
          { kind: 'button', command: 'calc.pivot.slicer', size: 'large', keytip: 'SE' },
          { kind: 'button', command: 'calc.pivot.timeline', size: 'large', keytip: 'ET' },
        ],
      },
      {
        id: 'pivotLayout',
        label: 'Diseño',
        icon: 'pivot',
        items: [
          { kind: 'dropdown', id: 'pivotLayout', label: 'Diseño del informe', icon: 'pivot', size: 'large', keytip: 'DI', entries: ['compact', 'outline', 'tabular'].map((k) => cmd(`calc.pivot.layout.${k}`)) },
          {
            kind: 'dropdown',
            id: 'pivotTotals',
            label: 'Totales y subtotales',
            icon: 'sigma',
            size: 'large',
            keytip: 'TS',
            entries: [cmd('calc.pivot.grandRows'), cmd('calc.pivot.grandCols'), cmd('calc.pivot.subtotals'), cmd('calc.pivot.repeat'), cmd('calc.pivot.blank')],
          },
        ],
      },
      {
        id: 'pivotStyles',
        label: 'Estilos de tabla dinámica',
        icon: 'pivot',
        items: [
          { kind: 'dropdown', id: 'pivotStyleLight', label: 'Claro', icon: 'pivot', size: 'large', keytip: 'PC', entries: pivotStyleMenu('Light', 15, 21) },
          { kind: 'dropdown', id: 'pivotStyleMedium', label: 'Medio', icon: 'pivot', size: 'large', keytip: 'PM', entries: pivotStyleMenu('Medium', 1, 7) },
          { kind: 'dropdown', id: 'pivotStyleDark', label: 'Oscuro', icon: 'pivot', size: 'large', keytip: 'PO', entries: pivotStyleMenu('Dark', 1, 7) },
        ],
      },
    ],
  };

  const spark: RibbonTab = {
    id: 'sparkline',
    label: 'Minigráfico',
    keytip: 'JM',
    contextual: { label: 'Herramientas de minigráfico', color: '#0e7490', visible: f.sparkline },
    groups: [
      {
        id: 'sparkType',
        label: 'Tipo',
        icon: 'sparkline',
        items: ['line', 'column', 'winloss'].map((k) => ({ kind: 'button' as const, command: `calc.sparkType.${k}`, size: 'small' as const, keytip: k === 'line' ? 'TL' : k === 'column' ? 'TC' : 'TW' })),
      },
      {
        id: 'sparkShow',
        label: 'Mostrar',
        icon: 'sparkline',
        items: [
          { kind: 'button', command: 'calc.spark.high', size: 'small', keytip: 'PA' },
          { kind: 'button', command: 'calc.spark.low', size: 'small', keytip: 'PB' },
          { kind: 'button', command: 'calc.spark.negative', size: 'small', keytip: 'PN' },
          { kind: 'button', command: 'calc.spark.first', size: 'small', keytip: 'PP' },
          { kind: 'button', command: 'calc.spark.last', size: 'small', keytip: 'PU' },
          { kind: 'button', command: 'calc.spark.markers', size: 'small', keytip: 'PM' },
        ],
      },
      {
        id: 'sparkStyle',
        label: 'Estilo',
        icon: 'sparkline',
        items: [
          { kind: 'dropdown', id: 'sparkColor', label: 'Color del minigráfico', icon: 'sparkline', size: 'large', keytip: 'CO', entries: ['blue', 'green', 'orange', 'red', 'gray', 'purple'].map((k) => cmd(`calc.spark.color.${k}`)) },
        ],
      },
      {
        id: 'sparkGroup',
        label: 'Agrupar',
        icon: 'sparkline',
        items: [
          { kind: 'button', command: 'calc.spark.axis', size: 'small', keytip: 'EJ' },
          { kind: 'button', command: 'calc.spark.rtl', size: 'small', keytip: 'RL' },
          { kind: 'button', command: 'calc.spark.scale', size: 'small', keytip: 'ES' },
          { kind: 'button', command: 'calc.spark.clear', size: 'small', keytip: 'CL' },
          { kind: 'button', command: 'calc.spark.clearGroup', size: 'small', keytip: 'CG' },
        ],
      },
    ],
  };

  const dd = (id: string, label: string, icon: string, keytip: string, cmds: string[]): RibbonItem => ({ kind: 'dropdown', id, label, icon, size: 'small', iconOnly: true, keytip, entries: cmds.map((c) => ({ kind: 'command' as const, command: c })) });
  const smartart: RibbonTab = {
    id: 'smartart',
    label: 'Diseño de SmartArt',
    keytip: 'DS',
    contextual: { label: 'Herramientas de SmartArt', color: '#0e7c86', visible: f.smartart },
    groups: [
      { id: 'saText', label: 'Texto', icon: 'smartart', items: [{ kind: 'button', command: 'calc.smartart.edit', size: 'large', keytip: 'ES' }] },
      { id: 'saLayout', label: 'Diseño', icon: 'smartart', items: [dd('saLayouts', 'Cambiar diseño', 'smartart', 'CD', LAYOUT_CATALOG.map((l) => `calc.smartart.layout.${l.id.split('/').pop()}`))] },
      {
        id: 'saStyle',
        label: 'Estilos de SmartArt',
        icon: 'palette',
        items: [dd('saColors', 'Cambiar colores', 'palette', 'CC', COLORS_CATALOG.map((k) => `calc.smartart.colors.${k.id.split('/').pop()}`)), dd('saStyles', 'Estilos rápidos', 'smartart', 'ER', STYLE_CATALOG.map((k) => `calc.smartart.style.${k.id.split('/').pop()}`))],
      },
      { id: 'saReset', label: 'Restablecer', icon: 'smartart', items: [{ kind: 'button', command: 'calc.smartart.reflow', size: 'small', keytip: 'AJ' }] },
      { id: 'saActions', label: 'Acciones', icon: 'trash', items: [{ kind: 'button', command: 'calc.picture.delete', size: 'large', keytip: 'EL' }] },
    ],
  };
  const picture: RibbonTab = {
    id: 'picture',
    label: 'Formato de imagen',
    keytip: 'JI',
    contextual: { label: 'Herramientas de imagen', color: '#b45309', visible: f.picture },
    groups: [
      {
        id: 'picAccess',
        label: 'Accesibilidad',
        icon: 'picture',
        items: [{ kind: 'button', command: 'calc.picture.alt', size: 'large', keytip: 'TA' }],
      },
      {
        id: 'picAdjust',
        label: 'Ajustar',
        icon: 'contrast',
        items: [
          { kind: 'button', command: 'calc.picture.removeBg', size: 'large', keytip: 'QF' },
          { kind: 'dropdown', id: 'picCorrections', label: 'Correcciones', icon: 'contrast', size: 'small', keytip: 'CO', entries: [{ kind: 'command', command: 'calc.picture.corrections' }, { kind: 'command', command: 'calc.picture.color' }] },
          { kind: 'custom', id: 'picArtistic', label: 'Efectos artísticos', keytip: 'EA', render: () => <PicPopover label="Efectos artísticos" icon="sparkles">{(close) => <ArtisticItems host={calcPictureHost(ui.doc)} close={close} onOptions={() => ui.openDialog('pictureArtistic')} />}</PicPopover> },
          { kind: 'button', command: 'calc.picture.reset', size: 'small', keytip: 'RI' },
        ],
      },
      {
        id: 'picStyles',
        label: 'Estilos de imagen',
        icon: 'picture',
        items: [{ kind: 'custom', id: 'picStyleGallery', label: 'Estilos de imagen', keytip: 'EI', render: () => <PicPopover label="Estilos de imagen" icon="picture" size="large">{(close) => <PictureStyleItems host={calcPictureHost(ui.doc)} close={close} />}</PicPopover> }],
      },
      {
        id: 'picArrange',
        label: 'Organizar',
        icon: 'picture',
        items: [
          { kind: 'dropdown', id: 'picAnchor', label: 'Propiedades', icon: 'picture', size: 'large', keytip: 'PR', entries: ['twoCell', 'oneCell', 'absolute'].map((k) => ({ kind: 'command' as const, command: `calc.picture.anchor.${k}` })) },
          { kind: 'button', command: 'calc.picture.rotateRight', size: 'small', keytip: 'GD' },
          { kind: 'button', command: 'calc.picture.rotateLeft', size: 'small', keytip: 'GI' },
          { kind: 'button', command: 'calc.picture.flipH', size: 'small', keytip: 'VH' },
          { kind: 'button', command: 'calc.picture.flipV', size: 'small', keytip: 'VV' },
        ],
      },
      {
        id: 'picSize',
        label: 'Tamaño',
        icon: 'picture',
        items: [
          { kind: 'button', command: 'calc.picture.original', size: 'large', keytip: 'TO' },
          { kind: 'custom', id: 'picAspect', label: 'Relación de aspecto', keytip: 'RA', render: () => <PicPopover label="Relación de aspecto" icon="crop">{(close) => <AspectItems host={calcPictureHost(ui.doc)} close={close} />}</PicPopover> },
        ],
      },
      // only for an icon: the group is wide and the ribbon folds the last groups first
      ...(selectedIcon(ui.doc) ? [{ id: 'picGraphics', label: 'Gráficos', icon: 'sparkles', items: graphicsItems(ui.doc) } as RibbonGroup] : []),
      { id: 'picText', label: 'Texto', icon: 'textbox', items: [{ kind: 'button', command: 'calc.ocr.dialog', size: 'large', keytip: 'KT' }, { kind: 'button', command: 'calc.ocr.copyText', size: 'small', keytip: 'KO' }] },
      { id: 'picActions', label: 'Acciones', icon: 'trash', items: [{ kind: 'button', command: 'calc.picture.delete', size: 'large', keytip: 'EL' }] },
    ],
  };

  const shape: RibbonTab = {
    id: 'shape',
    label: 'Formato de forma',
    keytip: 'JF',
    contextual: { label: 'Herramientas de dibujo', color: '#0f766e', visible: f.shape },
    groups: [
      { id: 'shapeFormat', label: 'Estilos de forma', icon: 'settings', items: [{ kind: 'button', command: 'calc.shape.format', size: 'large', keytip: 'FO' }] },
      {
        id: 'wordart',
        label: 'Estilos de WordArt',
        icon: 'wordart',
        items: [
          { kind: 'custom', id: 'wordartStyles', label: 'Estilos de WordArt', keytip: 'WE', render: () => <WordArtStyleGallery label="Estilos de WordArt" onPick={(id) => ui.doc.x.setWordArt({ fx: structuredClone(wordArtStyle(id).fx) }, 'Estilo de WordArt')} /> },
          { kind: 'custom', id: 'wordartWarp', label: 'Transformar', keytip: 'WT', render: () => <WarpGallery size="small" current={ui.doc.sheet.shapes.find((o) => o.id === ui.doc.x.selectedShape)?.wordart?.warp?.prst ?? null} onPick={(prst) => ui.doc.x.setWordArt({ warp: prst ? { prst } : null }, 'Transformar WordArt')} /> },
          { kind: 'button', command: 'calc.wordart.format', size: 'small', keytip: 'WF' },
          { kind: 'button', command: 'calc.wordart.clear', size: 'small', keytip: 'WQ' },
        ],
      },
      { id: 'shapeArrange', label: 'Organizar', icon: 'shapes', items: [{ kind: 'button', command: 'calc.shape.rotateRight', size: 'small', keytip: 'GD' }, { kind: 'button', command: 'calc.shape.rotateLeft', size: 'small', keytip: 'GI' }, { kind: 'button', command: 'calc.shape.group', size: 'small', keytip: 'AG' }, { kind: 'button', command: 'calc.shape.ungroup', size: 'small', keytip: 'DG' }] },
      { id: 'shapeActions', label: 'Acciones', icon: 'trash', items: [{ kind: 'button', command: 'calc.shape.delete', size: 'large', keytip: 'EF' }] },
    ],
  };

  const slicer: RibbonTab = {
    id: 'slicer',
    label: 'Segmentación',
    keytip: 'JS',
    contextual: { label: 'Herramientas de segmentación', color: '#be123c', visible: f.slicer },
    groups: [
      {
        id: 'slSettings',
        label: 'Segmentación',
        icon: 'slicer',
        items: [
          { kind: 'button', command: 'calc.slicer.caption', size: 'small', keytip: 'TI' },
          { kind: 'button', command: 'calc.slicer.columns', size: 'small', keytip: 'CO' },
          { kind: 'button', command: 'calc.slicer.clear', size: 'small', keytip: 'BF' },
        ],
      },
      { id: 'slActions', label: 'Acciones', icon: 'trash', items: [{ kind: 'button', command: 'calc.slicer.delete', size: 'large', keytip: 'EL' }] },
    ],
  };
  return [table, pivot, spark, picture, smartart, shape, slicer];
}
