import type { RibbonItem, RibbonTab } from '@suitenova/core-ui';
import { REPORTS } from '@suitenova/plan-core';
import { helpTab, viewTab } from '../common';
import { PERCENTS, QUICK_FILTERS, SCALES, VIEWS } from './commands';

const cmd = (command: string) => ({ kind: 'command' as const, command });

/** The ribbon of Nova Plan. Every item is bound to a registered command. */
export function planTabs(): RibbonTab[] {
  const task: RibbonTab = {
    id: 'task',
    label: 'Tarea',
    keytip: 'T',
    groups: [
      {
        id: 'views',
        label: 'Vista',
        icon: 'chart',
        items: [
          { kind: 'button', command: 'plan.view.gantt', size: 'large', keytip: 'GA' },
          { kind: 'button', command: 'plan.view.network', size: 'large', keytip: 'RD' },
        ],
      },
      {
        id: 'clipboard',
        label: 'Portapapeles',
        icon: 'paste',
        items: [
          { kind: 'button', command: 'plan.paste', size: 'large', keytip: 'PG' },
          { kind: 'button', command: 'plan.cut', size: 'small', iconOnly: true, keytip: 'CO' },
          { kind: 'button', command: 'plan.copy', size: 'small', iconOnly: true, keytip: 'CP' },
          { kind: 'button', command: 'plan.fillDown', size: 'small', iconOnly: true, keytip: 'RA' },
          { kind: 'button', command: 'plan.clear', size: 'small', iconOnly: true, keytip: 'BC' },
        ],
      },
      {
        id: 'insert',
        label: 'Insertar',
        icon: 'plus',
        items: [
          { kind: 'button', command: 'plan.task.add', size: 'large', keytip: 'TN' },
          { kind: 'button', command: 'plan.task.insert', size: 'large', keytip: 'IT' },
          { kind: 'button', command: 'plan.task.milestone', size: 'large', keytip: 'HI' },
          { kind: 'button', command: 'plan.task.delete', size: 'large', keytip: 'EL' },
        ],
      },
      {
        id: 'structure',
        label: 'Esquema',
        icon: 'indentMore',
        items: [
          { kind: 'button', command: 'plan.task.indent', size: 'small', keytip: 'SA' },
          { kind: 'button', command: 'plan.task.outdent', size: 'small', keytip: 'SD' },
          { kind: 'button', command: 'plan.task.up', size: 'small', keytip: 'MA' },
          { kind: 'button', command: 'plan.task.down', size: 'small', keytip: 'MB' },
          { kind: 'button', command: 'plan.task.active', size: 'small', keytip: 'AC' },
          { kind: 'button', command: 'plan.task.recurring', size: 'small', keytip: 'TP' },
        ],
      },
      {
        id: 'links',
        label: 'Programación',
        icon: 'link',
        items: [
          { kind: 'button', command: 'plan.task.link', size: 'small', keytip: 'VI' },
          { kind: 'button', command: 'plan.task.unlink', size: 'small', keytip: 'DV' },
          { kind: 'button', command: 'plan.task.manual', size: 'small', keytip: 'PM' },
          { kind: 'button', command: 'plan.task.auto', size: 'small', keytip: 'PA' },
          { kind: 'button', command: 'plan.task.split', size: 'small', keytip: 'DT' },
          { kind: 'button', command: 'plan.task.unsplit', size: 'small', keytip: 'QD' },
        ],
      },
      {
        id: 'progress',
        label: 'Avance',
        icon: 'checkSquare',
        items: [
          {
            kind: 'dropdown',
            id: 'percentMenu',
            label: '% completado',
            icon: 'checkSquare',
            size: 'large',
            keytip: 'PC',
            entries: [...PERCENTS.map((p) => cmd(`plan.percent.${p}`)), cmd('plan.task.onTrack')],
          },
        ],
      },
      {
        id: 'editing',
        label: 'Edición',
        icon: 'search',
        items: [
          { kind: 'button', command: 'plan.find', size: 'small', keytip: 'BU' },
          { kind: 'button', command: 'plan.replace', size: 'small', keytip: 'RE' },
        ],
      },
      {
        id: 'props',
        label: 'Propiedades',
        icon: 'info',
        items: [
          { kind: 'button', command: 'plan.task.info', size: 'large', keytip: 'IN' },
          { kind: 'button', command: 'plan.task.goto', size: 'large', keytip: 'IR' },
        ],
      },
    ],
  };

  const resource: RibbonTab = {
    id: 'resource',
    label: 'Recurso',
    keytip: 'R',
    groups: [
      {
        id: 'resviews',
        label: 'Vistas de recursos',
        icon: 'table',
        items: [
          { kind: 'button', command: 'plan.view.resourceSheet', size: 'large', keytip: 'HR' },
          { kind: 'button', command: 'plan.view.resourceUsage', size: 'large', keytip: 'UR' },
          { kind: 'button', command: 'plan.view.resourceGraph', size: 'large', keytip: 'GR' },
          { kind: 'button', command: 'plan.view.taskUsage', size: 'large', keytip: 'UT' },
        ],
      },
      { id: 'resnew', label: 'Insertar', icon: 'plus', items: [{ kind: 'button', command: 'plan.resource.add', size: 'large', keytip: 'RN' }, { kind: 'button', command: 'plan.resource.info', size: 'large', keytip: 'IF' }] },
      {
        id: 'reslevel',
        label: 'Nivelación',
        icon: 'settings',
        items: [
          { kind: 'button', command: 'plan.level', size: 'small', keytip: 'NV' },
          { kind: 'button', command: 'plan.level.clear', size: 'small', keytip: 'NB' },
        ],
      },
      {
        id: 'resstep',
        label: 'Escala de las tablas',
        icon: 'calendar',
        items: ['day', 'week', 'month'].map((s, i) => ({ kind: 'button' as const, command: `plan.step.${s}`, size: 'small' as const, keytip: ['TD', 'TS', 'TM'][i]! })),
      },
    ],
  };

  const project: RibbonTab = {
    id: 'project',
    label: 'Proyecto',
    keytip: 'P',
    groups: [
      {
        id: 'setup',
        label: 'Propiedades',
        icon: 'info',
        items: [
          { kind: 'button', command: 'plan.project.info', size: 'large', keytip: 'IP' },
          { kind: 'button', command: 'plan.calendar', size: 'large', keytip: 'CL' },
          { kind: 'button', command: 'plan.customFields', size: 'large', keytip: 'CP' },
        ],
      },
      {
        id: 'baseline',
        label: 'Seguimiento',
        icon: 'save',
        items: [
          { kind: 'button', command: 'plan.baselines', size: 'large', keytip: 'LB' },
          { kind: 'button', command: 'plan.status', size: 'large', keytip: 'FE' },
          { kind: 'button', command: 'plan.project.update', size: 'large', keytip: 'AP' },
        ],
      },
      { id: 'review', label: 'Revisión', icon: 'checkSquare', items: [{ kind: 'button', command: 'plan.spelling', size: 'large', keytip: 'OR' }] },
      {
        id: 'sub',
        label: 'Subproyectos',
        icon: 'open',
        items: [
          { kind: 'button', command: 'plan.subproject.insert', size: 'small', keytip: 'SI' },
          { kind: 'button', command: 'plan.subproject.refresh', size: 'small', keytip: 'SU' },
          { kind: 'button', command: 'plan.subproject.live', size: 'small', keytip: 'SV' },
        ],
      },
      {
        id: 'reports',
        label: 'Informes',
        icon: 'list',
        items: [
          {
            kind: 'dropdown',
            id: 'reportMenu',
            label: 'Informes visuales',
            icon: 'list',
            size: 'large',
            keytip: 'RS',
            entries: [...REPORTS.map((r) => cmd(`plan.report.${r.id}`)), cmd('plan.report.new'), cmd('plan.report.edit')],
          },
        ],
      },
      {
        id: 'data',
        label: 'Datos',
        icon: 'exportFile',
        items: [
          { kind: 'button', command: 'plan.import.mspdi', size: 'large', keytip: 'IM' },
          { kind: 'button', command: 'plan.import.sheet', size: 'large', keytip: 'IX' },
          {
            kind: 'dropdown',
            id: 'exportMenu',
            label: 'Exportar',
            icon: 'exportFile',
            size: 'large',
            keytip: 'EX',
            entries: [cmd('plan.export.xlsx'), cmd('plan.export.mspdi'), cmd('plan.export.mspdi.ext'), cmd('plan.export.csv'), cmd('plan.print'), cmd('plan.pageSetup'), cmd('plan.export.report.xlsx'), cmd('plan.export.report.csv'), cmd('plan.export.report.html'), cmd('plan.print.report')],
          },
        ],
      },
    ],
  };

  // the shared view tab, with the planner's own options in front
  const view = viewTab();
  const views: RibbonItem[] = VIEWS.map(([v], i) => ({ kind: 'button' as const, command: `plan.view.${v}`, size: 'small' as const, keytip: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'VX'][i]! }));
  view.groups.unshift(
    { id: 'planviews', label: 'Vistas', icon: 'chart', items: views },
    {
      id: 'scale',
      label: 'Escala de tiempo',
      icon: 'calendar',
      items: SCALES.map(([s], i) => ({ kind: 'button' as const, command: `plan.scale.${s}`, size: 'small' as const, keytip: ['EH', 'ED', 'ES', 'EM'][i]! })),
    },
    {
      id: 'data',
      label: 'Datos',
      icon: 'filter',
      items: [
        {
          kind: 'dropdown',
          id: 'filterMenu',
          label: 'Filtro',
          icon: 'filter',
          size: 'large',
          keytip: 'FI',
          entries: [...QUICK_FILTERS.map((id) => cmd(`plan.filter.${id}`)), cmd('plan.filters')],
        },
        { kind: 'dropdown', id: 'groupMenu', label: 'Agrupar', icon: 'list', size: 'large', keytip: 'AG', entries: [cmd('plan.group.none'), cmd('plan.groups')] },
        { kind: 'button', command: 'plan.columns', size: 'large', keytip: 'KO' },
        { kind: 'button', command: 'plan.column.fit', size: 'small', keytip: 'AJ' },
        { kind: 'button', command: 'plan.column.hide', size: 'small', keytip: 'QC' },
      ],
    },
    {
      id: 'show',
      label: 'Mostrar',
      icon: 'star',
      items: [
        { kind: 'button', command: 'plan.critical', size: 'large', keytip: 'UC' },
        { kind: 'button', command: 'plan.today', size: 'large', keytip: 'HO' },
      ],
    },
    {
      id: 'outline',
      label: 'Esquema',
      icon: 'list',
      items: [
        { kind: 'button', command: 'plan.expandAll', size: 'small', keytip: 'XA' },
        { kind: 'button', command: 'plan.collapseAll', size: 'small', keytip: 'XC' },
      ],
    },
    {
      id: 'window',
      label: 'Ventana',
      icon: 'splitH',
      items: [
        { kind: 'button', command: 'plan.details', size: 'small', keytip: 'VD' },
        { kind: 'button', command: 'plan.inspector', size: 'small', keytip: 'VI' },
      ],
    },
    {
      id: 'timelinegroup',
      label: 'Línea de tiempo',
      icon: 'chart',
      items: [
        { kind: 'button', command: 'plan.timeline.add', size: 'small', keytip: 'NA' },
        { kind: 'button', command: 'plan.timeline.callout', size: 'small', keytip: 'NL' },
        { kind: 'button', command: 'plan.timeline.remove', size: 'small', keytip: 'NQ' },
        { kind: 'button', command: 'plan.timeline.copy', size: 'small', keytip: 'NC' },
        { kind: 'button', command: 'plan.timeline.save', size: 'small', keytip: 'NG' },
      ],
    },
  );
  const developer: RibbonTab = {
    id: 'developer',
    label: 'Programador',
    keytip: 'PR',
    groups: [
      {
        id: 'code',
        label: 'Código',
        icon: 'code',
        items: [
          { kind: 'button', command: 'plan.macroEditor', size: 'large', keytip: 'ED' },
          { kind: 'button', command: 'plan.macroRecord', size: 'small', keytip: 'GR' },
          { kind: 'button', command: 'plan.macroPause', size: 'small', keytip: 'PA' },
          { kind: 'button', command: 'plan.macroStop', size: 'small', keytip: 'DE' },
          { kind: 'button', command: 'plan.macros', size: 'large', keytip: 'MA' },
          { kind: 'button', command: 'plan.macroEnable', size: 'small', keytip: 'HC' },
          { kind: 'button', command: 'plan.macroSecurity', size: 'small', keytip: 'SE' },
        ],
      },
    ],
  };
  const btn = (command: string, keytip: string, size: 'large' | 'small' = 'small'): RibbonItem => ({ kind: 'button', command, size, keytip });
  const format: RibbonTab = {
    id: 'format',
    label: 'Formato',
    keytip: 'O',
    groups: [
      { id: 'tasktext', label: 'Tareas seleccionadas', icon: 'bold', items: [btn('plan.format.bold', 'NE'), btn('plan.format.italic', 'CU'), btn('plan.format.clear', 'QF'), btn('plan.format.task', 'FT', 'large')] },
      { id: 'styles', label: 'Estilos', icon: 'palette', items: [btn('plan.gantt.bars', 'EB', 'large'), btn('plan.gantt.text', 'ET', 'large'), btn('plan.gantt.grid', 'CD', 'large')] },
      {
        id: 'chartview',
        label: 'Diagrama',
        icon: 'chart',
        items: [
          btn('plan.gantt.tracking', 'GS', 'large'),
          { kind: 'dropdown', id: 'progressMenu', label: 'Línea de progreso', icon: 'link', size: 'large', keytip: 'LP', entries: [cmd('plan.gantt.progress.none'), cmd('plan.gantt.progress.status'), cmd('plan.gantt.progress.today')] },
          btn('plan.gantt.slack', 'HO'),
        ],
      },
      { id: 'zoomchart', label: 'Escala', icon: 'calendar', items: [btn('plan.gantt.timescale', 'ES', 'large'), btn('plan.zoom.in', 'AC'), btn('plan.zoom.out', 'AL'), btn('plan.zoom.project', 'PE'), btn('plan.zoom.selection', 'TS')] },
      { id: 'paper', label: 'Imprimir', icon: 'print', items: [btn('plan.pageSetup', 'CG', 'large'), btn('plan.copyPicture', 'IG', 'large')] },
    ],
  };
  return [task, resource, project, view, format, developer, helpTab()];
}
