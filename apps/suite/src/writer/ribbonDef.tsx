import { PAGE_POSITIONS } from './object-layout';
import { BULLET_CHOICES, MULTILEVEL, NUMBER_CHOICES } from './list-presets';
import { applyListStyle } from './commands-list';
import { BordersMenu, GridPicker, ShadingMenu, StyleGallery } from '../tables';
import { writerTableHost } from './tables-host';
import { COVERS } from './cover';
import { Popover, PopoverSurface, PopoverTrigger } from '@fluentui/react-components';
import { Icon, RibbonItemView, t, type RibbonItem, type RibbonTab, type MenuEntry } from '@suitenova/core-ui';
import { MARGIN_PRESETS, PAGE_SIZES, markTypes } from '@suitenova/writer-core';
import { ChevronDown } from 'lucide-react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Command } from 'prosemirror-state';
import { helpTab, viewTab } from '../common';
import { ShapeGallery } from '../shapes/ShapeGallery';
import { WarpGallery, WordArtStyleGallery } from '../wordart/WordArtUi';
import { QuickPartsMenu } from './dlg-fields';
import { ReviewersMenu } from './ReviewersMenu';
import { COLORS_CATALOG, LAYOUT_CATALOG, STYLE_CATALOG } from '@suitenova/smartart-core';
import { chartFormatRibbon } from '../chart/commands';
import { STRUCTURES, STRUCTURE_GROUPS, SYMBOL_GROUPS } from '@suitenova/math-core';
import { SYMBOL_COMMANDS } from './commands-math';
import { applyWordArtStyle, applyWordArtWarp, insertWordArt, wordArtTarget } from './commands-wordart';
import { insertShapeKind } from './commands-objects';
import { ArtisticItems, AspectItems } from '../images/galleries';
import { PicPopover } from '../images/PicPopover';
import { GraphicEffectsItems, GraphicFillItems, GraphicOutlineItems, GraphicStyleItems } from '../icons/GraphicsMenus';
import { writerGraphicsHost } from './graphics-host';
import { writerPictureHost } from './pichost';
import { FONT_NAMES, FONT_SIZES, type WriterUI } from './commands';
import { markAttr, selectionParagraph, setMark, applyStyle } from './editing';
import { TEXT_FX_PRESETS } from './commands-textformat';
import { STYLE_SETS } from './style-sets';
import { ThemeColorsMenu, ThemeEffectsMenu, ThemeFontsMenu, ThemeSwatches, ThemesMenu } from '../themes';
import type { ColorRef } from '@suitenova/theme-core';
import { writerThemeHost } from './theme-host';

type Leaf = Exclude<RibbonItem, { kind: 'separator' }>;
const btn = (command: string, extra: Partial<Extract<Leaf, { kind: 'button' }>> = {}): Leaf => ({ kind: 'button', command, size: 'small', iconOnly: true, ...extra });
const Item = ({ item }: { item: Leaf }) => <RibbonItemView item={item} />;
const Row = ({ children }: { children: ReactNode }) => <div className="nv-row">{children}</div>;
const Rows = ({ children }: { children: ReactNode }) => <div className="nv-rows">{children}</div>;
const Sep = () => <span className="nv-sep" role="separator" />;

const PALETTE = [
  ['#000000', '#7f7f7f', '#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0'],
  ['#ffffff', '#d9d9d9', '#f4cccc', '#fce5cd', '#fff2cc', '#ffffcc', '#d9ead3', '#d0e0e3', '#cfe2f3', '#c9daf8', '#d9d2e9', '#ead1dc'],
  ['#f2f2f2', '#bfbfbf', '#ea9999', '#f9cb9c', '#ffe599', '#ffff99', '#b6d7a8', '#a2c4c9', '#9fc5e8', '#a4c2f4', '#b4a7d6', '#d5a6bd'],
];

function useCtl(ui: WriterUI) {
  useSyncExternalStore(ui.ctl.subscribe, ui.ctl.getVersion);
  return ui.ctl;
}

function run(ui: WriterUI, cmd: Command) {
  const v = ui.ctl.view;
  if (!v) return;
  cmd(v.state, v.dispatch, v);
  v.focus();
}

function StyleSelect({ ui }: { ui: WriterUI }) {
  const c = useCtl(ui);
  const cur = (c.state && selectionParagraph(c.state)?.attrs.style) || 'Normal';
  return (
    <select className="nv-select" style={{ width: 120 }} aria-label={t('Estilo de párrafo')} title={t('Estilo de párrafo')} value={cur} onChange={(e) => run(ui, applyStyle(c.styles, e.target.value))}>
      {(['paragraph', 'character'] as const).map((kind) => (
        <optgroup key={kind} label={t(kind === 'paragraph' ? 'Estilos de párrafo' : 'Estilos de carácter')}>
          {c.styles.filter((x) => !x.hidden && (x.type === 'character') === (kind === 'character')).map((s) => (
            <option key={s.id} value={s.id}>
              {t(s.name)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function FontNameSelect({ ui }: { ui: WriterUI }) {
  const c = useCtl(ui);
  const cur = (c.state && (markAttr(c.state, markTypes.fontFamily!, 'value') as string | undefined)) || c.defaults.fontFamily;
  const names = FONT_NAMES.includes(cur) ? FONT_NAMES : [cur, ...FONT_NAMES];
  return (
    <select className="nv-select" style={{ width: 128 }} aria-label={t('Fuente')} title={t('Fuente')} value={cur} onChange={(e) => run(ui, setMark(markTypes.fontFamily!, e.target.value === c.defaults.fontFamily ? null : { value: e.target.value }))}>
      {names.map((n) => (
        <option key={n} value={n} style={{ fontFamily: n }}>
          {n}
        </option>
      ))}
    </select>
  );
}

function FontSizeSelect({ ui }: { ui: WriterUI }) {
  const c = useCtl(ui);
  const cur = (c.state && (markAttr(c.state, markTypes.fontSize!, 'value') as number | undefined)) ?? c.defaults.fontSize;
  const sizes = FONT_SIZES.includes(cur) ? FONT_SIZES : [...FONT_SIZES, cur].sort((a, b) => a - b);
  return (
    <select className="nv-select" style={{ width: 56 }} aria-label={t('Tamaño de fuente')} title={t('Tamaño de fuente')} value={cur} onChange={(e) => run(ui, setMark(markTypes.fontSize!, Number(e.target.value) === c.defaults.fontSize ? null : { value: Number(e.target.value) }))}>
      {sizes.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}

function ColorMenu({ ui, kind }: { ui: WriterUI; kind: 'color' | 'highlight' }) {
  const [last, setLast] = useState(kind === 'color' ? '#c00000' : '#ffff00');
  const [open, setOpen] = useState(false);
  const label = kind === 'color' ? t('Color de fuente') : t('Resaltado');
  const mark = markTypes[kind]!;
  const [lastRef, setLastRef] = useState<ColorRef | undefined>(undefined);
  const apply = (col: string | undefined, ref?: ColorRef) => {
    if (col) {
      setLast(col);
      setLastRef(ref);
    }
    // the colour of the text can point at the theme (and follows it); the highlight is always a fixed colour
    run(ui, setMark(mark, col ? (kind === 'color' && ref ? { value: col, ref } : { value: col }) : null));
    setOpen(false);
  };
  return (
    <div className="nv-split">
      <button type="button" className="nv-btn nv-btn--small nv-colorbtn" title={label} aria-label={label} onClick={() => apply(last, lastRef)}>
        <Icon name={kind === 'color' ? 'fontColor' : 'highlighter'} />
        <span className="nv-colorbar" style={{ background: last }} />
      </button>
      <Popover open={open} onOpenChange={(_e, d) => setOpen(d.open)} positioning="below-start">
        <PopoverTrigger disableButtonEnhancement>
          <button type="button" className="nv-btn nv-btn--small nv-btn--menu" aria-label={`${label} (${t('más')})`} aria-haspopup="dialog">
            <ChevronDown size={12} />
          </button>
        </PopoverTrigger>
        <PopoverSurface>
          {kind === 'color' ? (
            <ThemeSwatches
              theme={ui.ctl.theme}
              label={label}
              onPick={apply}
              extra={
                <button type="button" className="nv-btn nv-btn--small" style={{ width: 'auto', height: 'auto', marginTop: 6 }} onClick={() => apply(undefined)}>
                  {t('Automático')}
                </button>
              }
            />
          ) : (
            <>
              <div className="nv-swatches" role="group" aria-label={label}>
                {PALETTE.flat().map((col) => (
                  <button key={col} type="button" style={{ background: col }} aria-label={col} title={col} onClick={() => apply(col)} />
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 8px 8px' }}>
                <button type="button" className="nv-btn nv-btn--small" onClick={() => apply(undefined)}>
                  {t('Sin color')}
                </button>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12 }}>
                  {t('Más colores')}
                  <input type="color" value={last} onChange={(e) => apply(e.target.value)} aria-label={t('Más colores')} />
                </label>
              </div>
            </>
          )}
        </PopoverSurface>
      </Popover>
    </div>
  );
}

/** Page colour: a palette in a pop-over, plus «sin color». */
function PageColor({ ui }: { ui: WriterUI }) {
  const c = useCtl(ui);
  const [open, setOpen] = useState(false);
  const apply = (col: string | null) => {
    c.setPageColor(col);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={(_e, d) => setOpen(d.open)} positioning="below-start">
      <PopoverTrigger disableButtonEnhancement>
        <button type="button" className="nv-btn nv-btn--large" title={t('Color de página')} aria-label={t('Color de página')}>
          <Icon name="fillColor" />
          <span className="nv-btn-label">{t('Color de página')}</span>
          <ChevronDown size={12} />
        </button>
      </PopoverTrigger>
      <PopoverSurface>
        <div className="nv-swatches" role="group" aria-label={t('Color de página')}>
          {PALETTE.flat().map((col) => (
            <button key={col} type="button" style={{ background: col }} aria-label={col} title={col} onClick={() => apply(col)} />
          ))}
        </div>
        <div style={{ padding: '4px 8px 8px' }}>
          <button type="button" className="nv-btn nv-btn--small" onClick={() => apply(null)}>
            {t('Sin color de página')}
          </button>
        </div>
      </PopoverSurface>
    </Popover>
  );
}


function FontGroup({ ui }: { ui: WriterUI }) {
  return (
    <Rows>
      <Row>
        <FontNameSelect ui={ui} />
        <FontSizeSelect ui={ui} />
        <Item item={btn('writer.fontGrow')} />
        <Item item={btn('writer.fontShrink')} />
        <Item item={btn('writer.clearFormat')} />
        <Item
          item={{
            kind: 'dropdown',
            id: 'caseMenu',
            label: 'Mayús./minús.',
            icon: 'caseSensitive',
            size: 'small',
            entries: ['sentence', 'lower', 'upper', 'title', 'toggle'].map((k) => ({ kind: 'command' as const, command: `writer.case.${k}` })),
          }}
        />
      </Row>
      <Row>
        <Item item={btn('writer.bold')} />
        <Item item={btn('writer.italic')} />
        <Item item={btn('writer.underline')} />
        <Item item={btn('writer.strike')} />
        <Item item={btn('writer.subscript')} />
        <Item item={btn('writer.superscript')} />
        <Sep />
        <ColorMenu ui={ui} kind="highlight" />
        <ColorMenu ui={ui} kind="color" />
        <Sep />
        <Item
          item={{
            kind: 'dropdown',
            id: 'textFxMenu',
            label: 'Efectos de texto',
            icon: 'sparkles',
            size: 'small',
            iconOnly: true,
            entries: [...TEXT_FX_PRESETS.map((p) => ({ kind: 'command' as const, command: `writer.textfx.${p.id}` })), { kind: 'separator' as const }, { kind: 'command' as const, command: 'writer.textfx.clear' }],
          }}
        />
        <Item item={btn('writer.fontDialog')} />
      </Row>
    </Rows>
  );
}

const LIST_LEVELS: MenuEntry = { kind: 'submenu', label: 'Cambiar nivel de lista', entries: Array.from({ length: 9 }, (_, i) => ({ kind: 'command' as const, command: `writer.list.level.${i + 1}` })) };

function ParagraphGroup({ ui }: { ui: WriterUI }) {
  const c = useCtl(ui);
  const own: MenuEntry[] = c.listStyles.length
    ? [{ kind: 'header', label: 'Estilos de lista del documento' }, ...c.listStyles.map((s): MenuEntry => ({ kind: 'action', id: `listStyle:${s.name}`, label: s.name, run: () => applyListStyle(ui, s) }))]
    : [];
  return (
    <Rows>
      <Row>
        <Item
          item={{
            kind: 'dropdown',
            id: 'bulletsMenu',
            label: 'Viñetas',
            icon: 'list',
            size: 'small',
            primaryCommand: 'writer.bullets',
            entries: [...[...BULLET_CHOICES.map((b) => b.id), 'define'].map((k) => ({ kind: 'command' as const, command: `writer.bullets.${k}` })), LIST_LEVELS],
          }}
        />
        <Item
          item={{
            kind: 'dropdown',
            id: 'numberingMenu',
            label: 'Numeración',
            icon: 'listOrdered',
            size: 'small',
            primaryCommand: 'writer.numbering',
            entries: [
              ...['decimal', 'lowerLetter', 'upperLetter', 'lowerRoman', 'upperRoman', ...NUMBER_CHOICES.map((n) => n.id), 'define'].map((k) => ({ kind: 'command' as const, command: `writer.numbering.${k}` })),
              ...['restart', 'continue', 'value'].map((k) => ({ kind: 'command' as const, command: `writer.list.${k}` })),
              LIST_LEVELS,
            ],
          }}
        />
        <Item
          item={{
            kind: 'dropdown',
            id: 'multilevelMenu',
            label: 'Lista multinivel',
            icon: 'listTree',
            size: 'small',
            iconOnly: true,
            entries: [...[...MULTILEVEL.map((m) => m.id), 'define'].map((k) => ({ kind: 'command' as const, command: `writer.multilevel.${k}` })), ...own],
          }}
        />
        <Sep />
        <Item item={btn('writer.indentLess')} />
        <Item item={btn('writer.indentMore')} />
        <Sep />
        <Item
          item={{
            kind: 'dropdown',
            id: 'lineHeightMenu',
            label: 'Interlineado',
            icon: 'lineHeight',
            size: 'small',
            iconOnly: true,
            entries: [
              ...[1, 1.08, 1.15, 1.5, 2, 2.5, 3].map((v) => ({ kind: 'command' as const, command: `writer.lineHeight.${v}` })),
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.spaceBefore' },
              { kind: 'command' as const, command: 'writer.spaceAfter' },
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.keepNext' },
              { kind: 'command' as const, command: 'writer.pageBreakBefore' },
            ],
          }}
        />
        <Item item={btn('writer.showMarks')} />
      </Row>
      <Row>
        <Item item={btn('writer.alignLeft')} />
        <Item item={btn('writer.alignCenter')} />
        <Item item={btn('writer.alignRight')} />
        <Item item={btn('writer.alignJustify')} />
        <Sep />
        <Item
          item={{
            kind: 'dropdown',
            id: 'bordersMenu',
            label: 'Bordes',
            icon: 'borders',
            size: 'small',
            iconOnly: true,
            entries: [
              ...['bottom', 'top', 'left', 'right', 'outside', 'all', 'none'].map((k) => ({ kind: 'command' as const, command: `writer.borders.${k}` })),
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.bordersDialog' },
              { kind: 'command' as const, command: 'writer.tabsDialog' },
            ],
          }}
        />
        <Item item={{ kind: 'dropdown', id: 'shadeMenu', label: 'Sombreado', icon: 'fillColor', size: 'small', iconOnly: true, entries: ['yellow', 'green', 'blue', 'orange', 'gray', 'none'].map((k) => ({ kind: 'command' as const, command: `writer.shade.${k}` })) }} />
        <Item item={{ kind: 'dropdown', id: 'sortMenu', label: 'Ordenar', icon: 'arrowDownAZ', size: 'small', iconOnly: true, entries: ['asc', 'desc'].map((k) => ({ kind: 'command' as const, command: `writer.para.sort.${k}` })) }} />
        <Item item={btn('writer.paragraphDialog')} />
      </Row>
    </Rows>
  );
}

/** The ribbon of Nova Writer. */
export interface RibbonFlags {
  inTable: boolean;
  hf: boolean;
  outline: boolean;
  image: boolean;
  shape: boolean;
  /** The Black theme is on: View offers to switch the page between dark and white, as Word does. */
  darkTheme: boolean;
  smartart: boolean;
  chart: boolean;
  math: boolean;
}

export function writerTabs(ui: WriterUI, flagsIn: boolean | Partial<RibbonFlags>): RibbonTab[] {
  const flags: RibbonFlags = { darkTheme: false, inTable: false, hf: false, outline: false, image: false, shape: false, smartart: false, chart: false, math: false, ...(typeof flagsIn === 'boolean' ? { inTable: flagsIn } : flagsIn) };
  const inTable = flags.inTable;
  const tableHost = writerTableHost(ui);
  const home: RibbonTab = {
    id: 'home',
    label: 'tab.home',
    keytip: 'I',
    groups: [
      {
        id: 'clipboard',
        label: 'Portapapeles',
        icon: 'paste',
        items: [
          {
            kind: 'dropdown',
            id: 'pasteMenu',
            label: 'Pegar',
            icon: 'paste',
            size: 'large',
            primaryCommand: 'writer.paste',
            keytip: 'V',
            entries: [
              { kind: 'command', command: 'writer.paste' },
              { kind: 'command', command: 'writer.pasteText' },
            ],
          },
          { kind: 'button', command: 'writer.cut', keytip: 'X' },
          { kind: 'button', command: 'writer.copy', keytip: 'C' },
          { kind: 'button', command: 'writer.formatPainter', keytip: 'FP' },
        ],
      },
      { id: 'font', label: 'Fuente', icon: 'bold', items: [{ kind: 'custom', id: 'fontGroup', label: 'Fuente', keytip: 'FN', render: () => <FontGroup ui={ui} /> }] },
      { id: 'paragraph', label: 'Párrafo', icon: 'alignLeft', items: [{ kind: 'custom', id: 'paraGroup', label: 'Párrafo', keytip: 'P', render: () => <ParagraphGroup ui={ui} /> }] },
      {
        id: 'styles',
        label: 'Estilos',
        icon: 'document',
        items: [
          { kind: 'custom', id: 'styleGroup', label: 'Estilos', keytip: 'L', render: () => <StyleSelect ui={ui} /> },
          {
            kind: 'dropdown',
            id: 'styleActionsMenu',
            label: 'Gestionar',
            icon: 'paintbrush',
            size: 'small',
            keytip: 'EA',
            entries: [
              { kind: 'command' as const, command: 'writer.styles' },
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.style.new' },
              { kind: 'command' as const, command: 'writer.style.modify' },
              { kind: 'command' as const, command: 'writer.style.update' },
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.styleInspector' },
            ],
          },
        ],
      },
      {
        id: 'editing',
        label: 'Edición',
        icon: 'search',
        items: [
          { kind: 'button', command: 'writer.find', size: 'large', keytip: 'FD' },
          { kind: 'button', command: 'writer.replace', size: 'large', keytip: 'R' },
          { kind: 'button', command: 'writer.goTo', size: 'small', keytip: 'G' },
          { kind: 'button', command: 'writer.selectObjects', size: 'small', keytip: 'SO' },
        ],
      },
    ],
  };

  const insert: RibbonTab = {
    id: 'insert',
    label: 'Insertar',
    keytip: 'N',
    groups: [
      {
        id: 'pages',
        label: 'Páginas',
        icon: 'pageBreak',
        items: [
          {
            kind: 'dropdown',
            id: 'coverMenu',
            label: 'Portada',
            icon: 'file',
            size: 'large',
            keytip: 'PT',
            entries: [
              ...COVERS.map((cv) => ({ kind: 'command' as const, command: `writer.cover.${cv.id}` })),
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.cover.remove' },
            ],
          },
          { kind: 'button', command: 'writer.blankPage', size: 'small', keytip: 'BL' },
          { kind: 'button', command: 'writer.pageBreak', size: 'small', keytip: 'PB' },
          {
            kind: 'dropdown',
            id: 'breaksInsertMenu',
            label: 'Saltos',
            icon: 'pageBreak',
            size: 'large',
            keytip: 'SB',
            entries: [
              { kind: 'command', command: 'writer.break.page' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.break.nextPage' },
              { kind: 'command', command: 'writer.break.continuous' },
              { kind: 'command', command: 'writer.break.evenPage' },
              { kind: 'command', command: 'writer.break.oddPage' },
            ],
          },
        ],
      },
      { id: 'tables', label: 'Tablas', icon: 'tableGrid', items: [{ kind: 'custom', id: 'tablePicker', label: 'Tabla', keytip: 'T', render: () => <GridPicker host={tableHost} onMore={() => ui.openDialog('tableSize')} /> }, { kind: 'button', command: 'writer.table.fromText', size: 'small', keytip: 'XT' }, { kind: 'button', command: 'writer.insert.smartart', size: 'small', keytip: 'SA' }, { kind: 'button', command: 'writer.insert.chart', size: 'small', keytip: 'GR' }] },
      {
        id: 'illustrations',
        label: 'Ilustraciones',
        icon: 'image',
        items: [
          { kind: 'button', command: 'writer.image', size: 'large', keytip: 'IM' },
          { kind: 'button', command: 'writer.image.clipboard', size: 'small', iconOnly: true, keytip: 'IP' },
          { kind: 'button', command: 'writer.image.screenshot', size: 'small', iconOnly: true, keytip: 'CP' },
          { kind: 'button', command: 'writer.image.icons', size: 'small', iconOnly: true, keytip: 'IC' },
          { kind: 'custom', id: 'shapesGallery', label: 'Formas', keytip: 'SH', render: () => <ShapeGallery onPick={(k) => insertShapeKind(ui, k)} /> },
          { kind: 'button', command: 'writer.shape.textbox', size: 'small', iconOnly: true, keytip: 'CX' },
          { kind: 'button', command: 'writer.shape.group', size: 'small', iconOnly: true, keytip: 'AG' },
          { kind: 'button', command: 'writer.shape.ungroup', size: 'small', iconOnly: true, keytip: 'DG' },
          {
            kind: 'dropdown',
            id: 'equationMenu',
            label: 'Ecuación',
            icon: 'sigma',
            size: 'large',
            primaryCommand: 'writer.equation.new',
            keytip: 'EQ',
            entries: [
              { kind: 'command', command: 'writer.equation.new' },
              { kind: 'command', command: 'writer.equation.insert' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.equation.sample.0' },
              { kind: 'command', command: 'writer.equation.sample.1' },
              { kind: 'command', command: 'writer.equation.sample.2' },
              { kind: 'command', command: 'writer.equation.sample.3' },
              { kind: 'command', command: 'writer.equation.sample.4' },
              { kind: 'command', command: 'writer.equation.sample.5' },
              { kind: 'command', command: 'writer.equation.sample.6' },
              { kind: 'command', command: 'writer.equation.sample.7' },
            ],
          },
        ],
      },
      { id: 'links', label: 'Vínculos', icon: 'link', items: [{ kind: 'button', command: 'writer.link', size: 'large', keytip: 'K' }, { kind: 'button', command: 'writer.unlink', size: 'small', keytip: 'U' }, { kind: 'button', command: 'writer.bookmark.insert', size: 'small', keytip: 'BM' }, { kind: 'button', command: 'writer.xref.insert', size: 'small', keytip: 'XF' }] },
      {
        id: 'headfoot',
        label: 'Encabezado y pie',
        icon: 'panelTop',
        items: [
          { kind: 'button', command: 'writer.headerFooter', size: 'large', keytip: 'H' },
          { kind: 'button', command: 'writer.footerEdit', size: 'large', keytip: 'FE' },
          {
            kind: 'dropdown',
            id: 'pageNumMenu',
            label: 'Número de página',
            icon: 'hash',
            size: 'large',
            keytip: 'NP',
            entries: [
              { kind: 'command', command: 'writer.pageNumberBottom' },
              { kind: 'command', command: 'writer.pageNumberTop' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.removeHeaderFooter' },
            ],
          },
        ],
      },
      {
        id: 'fields',
        label: 'Texto',
        icon: 'hash',
        items: [
          { kind: 'custom', id: 'wordartGallery', label: 'WordArt', keytip: 'WA', render: () => <WordArtStyleGallery label="WordArt" size="small" onPick={(id) => insertWordArt(ui, id)} /> },
          { kind: 'button', command: 'writer.symbol', size: 'small', keytip: 'SY' },
          { kind: 'button', command: 'writer.field.date', size: 'small', keytip: 'FD2' },
          { kind: 'dropdown', id: 'fieldMenu', label: 'Campo', icon: 'code', size: 'small', iconOnly: true, keytip: 'FP', entries: ['page', 'pages', 'insert', 'edit', 'codes'].map((k) => ({ kind: 'command' as const, command: `writer.field.${k}` })) },
          { kind: 'dropdown', id: 'dropCapMenu', label: 'Letra capital', icon: 'dropCap', size: 'small', iconOnly: true, keytip: 'LC', entries: ['none', 'drop', 'margin', 'options'].map((k) => ({ kind: 'command' as const, command: `writer.dropCap.${k}` })) },
          { kind: 'button', command: 'writer.insert.file', size: 'small', iconOnly: true, keytip: 'IF' },
          { kind: 'custom', id: 'quickParts', label: 'Elementos rápidos', keytip: 'QP', render: () => <QuickPartsMenu ui={ui} /> },
        ],
      },
    ],
  };

  const layout: RibbonTab = {
    id: 'layout',
    label: 'Diseño',
    keytip: 'D',
    groups: [
      {
        id: 'docformat',
        label: 'Formato del documento',
        icon: 'palette',
        items: [
          { kind: 'custom', id: 'themeGallery', label: 'Temas', keytip: 'TM', render: () => <ThemesMenu host={writerThemeHost(ui)} size="large" /> },
          { kind: 'dropdown', id: 'styleSetMenu', label: 'Conjuntos de estilos', icon: 'paintbrush', size: 'large', keytip: 'Q', entries: STYLE_SETS.map((s) => ({ kind: 'command' as const, command: `writer.styleSet.${s.id}` })) },
          { kind: 'custom', id: 'themeColors', label: 'Colores', keytip: 'TC', render: () => <ThemeColorsMenu host={writerThemeHost(ui)} /> },
          { kind: 'custom', id: 'themeFonts', label: 'Fuentes', keytip: 'TF', render: () => <ThemeFontsMenu host={writerThemeHost(ui)} /> },
          { kind: 'custom', id: 'themeEffects', label: 'Efectos', keytip: 'TE', render: () => <ThemeEffectsMenu host={writerThemeHost(ui)} /> },
        ],
      },
      {
        id: 'pagesetup',
        label: 'Configurar página',
        icon: 'ruler',
        items: [
          {
            kind: 'dropdown',
            id: 'marginsMenu',
            label: 'Márgenes',
            icon: 'ruler',
            size: 'large',
            keytip: 'M',
            entries: Object.keys(MARGIN_PRESETS).map((k) => ({ kind: 'command' as const, command: `writer.margins.${k}` })),
          },
          {
            kind: 'dropdown',
            id: 'orientMenu',
            label: 'Orientación',
            icon: 'portrait',
            size: 'large',
            keytip: 'O',
            entries: [
              { kind: 'command', command: 'writer.orient.portrait' },
              { kind: 'command', command: 'writer.orient.landscape' },
            ],
          },
          {
            kind: 'dropdown',
            id: 'sizeMenu',
            label: 'Tamaño',
            icon: 'document',
            size: 'large',
            keytip: 'Z',
            entries: Object.keys(PAGE_SIZES).map((k) => ({ kind: 'command' as const, command: `writer.size.${k}` })),
          },
          { kind: 'button', command: 'writer.pageSetup', size: 'large', keytip: 'C' },
          {
            kind: 'dropdown',
            id: 'columnsMenu',
            label: 'Columnas',
            icon: 'columns2',
            size: 'large',
            keytip: 'KO',
            entries: [
              { kind: 'command', command: 'writer.columns.1' },
              { kind: 'command', command: 'writer.columns.2' },
              { kind: 'command', command: 'writer.columns.3' },
              { kind: 'command', command: 'writer.columns.left' },
              { kind: 'command', command: 'writer.columns.right' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.columns.more' },
            ],
          },
          {
            kind: 'dropdown',
            id: 'breaksMenu',
            label: 'Saltos',
            icon: 'pageBreak',
            size: 'large',
            keytip: 'SA',
            entries: [
              { kind: 'command', command: 'writer.break.page' },
              { kind: 'command', command: 'writer.break.column' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.break.nextPage' },
              { kind: 'command', command: 'writer.break.continuous' },
              { kind: 'command', command: 'writer.break.evenPage' },
              { kind: 'command', command: 'writer.break.oddPage' },
            ],
          },
          {
            kind: 'dropdown',
            id: 'lineNumbersMenu',
            label: 'Números de línea',
            icon: 'listOrdered',
            size: 'large',
            keytip: 'LN',
            entries: [
              { kind: 'command', command: 'writer.lineNumbers.none' },
              { kind: 'command', command: 'writer.lineNumbers.continuous' },
              { kind: 'command', command: 'writer.lineNumbers.page' },
              { kind: 'command', command: 'writer.lineNumbers.section' },
              { kind: 'command', command: 'writer.lineNumbers.suppress' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.lineNumbers.options' },
            ],
          },
          {
            kind: 'dropdown',
            id: 'hyphenationMenu',
            label: 'Guiones',
            icon: 'caseSensitive',
            size: 'large',
            keytip: 'GU',
            entries: [
              { kind: 'command', command: 'writer.hyphenation.none' },
              { kind: 'command', command: 'writer.hyphenation.auto' },
              { kind: 'command', command: 'writer.hyphenation.fill' },
              { kind: 'command', command: 'writer.hyphenation.clear' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.hyphenation.soft' },
            ],
          },
        ],
      },
      {
        id: 'pagebg',
        label: 'Fondo de página',
        icon: 'droplet',
        items: [
          {
            kind: 'dropdown',
            id: 'watermarkMenu',
            label: 'Marca de agua',
            icon: 'droplet',
            size: 'large',
            keytip: 'WM',
            entries: [
              ...['confidential', 'draft', 'noCopy', 'urgent', 'sample'].map((k) => ({ kind: 'command' as const, command: `writer.watermark.${k}` })),
              { kind: 'separator' as const },
              { kind: 'command' as const, command: 'writer.watermark.custom' },
              { kind: 'command' as const, command: 'writer.watermark.remove' },
            ],
          },
          { kind: 'custom', id: 'pageColor', label: 'Color de página', keytip: 'PC', render: () => <PageColor ui={ui} /> },
          { kind: 'button', command: 'writer.pageBorders', size: 'large', keytip: 'PD' },
        ],
      },
    ],
  };

  const view = viewTab();
  view.groups.splice(0, 0, {
    id: 'views',
    label: 'Vistas',
    icon: 'file',
    items: [
      { kind: 'button', command: 'writer.view.read', size: 'large', keytip: 'YL' },
      { kind: 'button', command: 'writer.view.print', size: 'large', keytip: 'YP' },
      { kind: 'button', command: 'writer.view.web', size: 'large', keytip: 'YW' },
      { kind: 'button', command: 'writer.view.outline', size: 'large', keytip: 'YO' },
      { kind: 'button', command: 'writer.view.draft', size: 'large', keytip: 'YD' },
    ],
  });
  view.groups.splice(1, 0, {
    id: 'show',
    label: 'Mostrar',
    icon: 'pilcrow',
    items: [
      { kind: 'button', command: 'writer.showMarks', size: 'large', keytip: 'S' },
      { kind: 'button', command: 'writer.view.ruler', size: 'large', keytip: 'YR' },
      { kind: 'button', command: 'writer.view.nav', size: 'large', keytip: 'YN' },
      { kind: 'button', command: 'writer.zoomFit', size: 'large', keytip: 'A' },
      { kind: 'button', command: 'writer.view.onePage', size: 'small', keytip: 'Y1' },
      { kind: 'button', command: 'writer.view.pages', size: 'small', keytip: 'YV' },
    ],
  });
  view.groups.push({
    id: 'window',
    label: 'Ventana',
    icon: 'copy',
    items: [
      { kind: 'button', command: 'writer.view.newWindow', size: 'small', keytip: 'YI' },
      { kind: 'button', command: 'writer.view.split', size: 'small', keytip: 'YS' },
      { kind: 'button', command: 'writer.view.sideBySide', size: 'small', keytip: 'YB' },
      { kind: 'button', command: 'writer.view.syncScroll', size: 'small', keytip: 'YC' },
    ],
  });
  if (flags.darkTheme) {
    view.groups.splice(2, 0, { id: 'darkmode', label: 'Modo oscuro', icon: 'moon', items: [{ kind: 'button', command: 'writer.view.pageMode', size: 'large', keytip: 'CM' }] });
  }

  const refs: RibbonTab = {
    id: 'references',
    label: 'Referencias',
    keytip: 'F',
    groups: [
      {
        id: 'toc',
        label: 'Tabla de contenido',
        icon: 'toc',
        items: [
          {
            kind: 'dropdown',
            id: 'tocMenu',
            label: 'Tabla de contenido',
            icon: 'toc',
            size: 'large',
            keytip: 'TC',
            entries: [
              { kind: 'command', command: 'writer.toc.auto' },
              { kind: 'command', command: 'writer.toc.custom' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.toc.remove' },
            ],
          },
          { kind: 'button', command: 'writer.toc.update', size: 'large', keytip: 'TU' },
        ],
      },
      {
        id: 'notes',
        label: 'Notas al pie',
        icon: 'footnote',
        items: [
          { kind: 'button', command: 'writer.note.footnote', size: 'large', keytip: 'NF' },
          { kind: 'button', command: 'writer.note.endnote', size: 'small', keytip: 'NE' },
          { kind: 'button', command: 'writer.note.next', size: 'small', keytip: 'NX' },
          { kind: 'button', command: 'writer.note.options', size: 'small', keytip: 'NO' },
        ],
      },
      {
        id: 'citations',
        label: 'Citas y bibliografía',
        icon: 'quote',
        items: [
          { kind: 'button', command: 'writer.cite.insert', size: 'large', keytip: 'CI' },
          { kind: 'button', command: 'writer.cite.manage', size: 'small', keytip: 'CM' },
          {
            kind: 'dropdown',
            id: 'citeStyleMenu',
            label: 'Estilo de citas',
            icon: 'quote',
            size: 'small',
            keytip: 'CS',
            entries: ['apa', 'mla', 'chicago', 'ieee', 'iso690'].map((k) => ({ kind: 'command' as const, command: `writer.cite.style.${k}` })),
          },
          { kind: 'button', command: 'writer.bib.insert', size: 'large', keytip: 'BI' },
        ],
      },
      {
        id: 'captions',
        label: 'Títulos',
        icon: 'tag',
        items: [
          { kind: 'button', command: 'writer.caption.insert', size: 'large', keytip: 'CP' },
          { kind: 'button', command: 'writer.tof.insert', size: 'small', keytip: 'TF' },
          { kind: 'button', command: 'writer.xref.insert', size: 'small', keytip: 'XR' },
          { kind: 'button', command: 'writer.fields.update', size: 'small', keytip: 'FU' },
        ],
      },
      {
        id: 'index',
        label: 'Índice',
        icon: 'bookIndex',
        items: [
          { kind: 'button', command: 'writer.index.mark', size: 'large', keytip: 'IM' },
          { kind: 'button', command: 'writer.index.insert', size: 'large', keytip: 'II' },
        ],
      },
    ],
  };

  const review: RibbonTab = {
    id: 'review',
    label: 'Revisar',
    keytip: 'R',
    groups: [
      {
        id: 'proofing',
        label: 'Revisión',
        icon: 'spell',
        items: [
          {
            kind: 'dropdown',
            id: 'spellMenu',
            label: 'Ortografía y gramática',
            icon: 'spell',
            size: 'large',
            primaryCommand: 'writer.spell.check',
            keytip: 'SP',
            entries: [
              { kind: 'command', command: 'writer.spell.check' },
              { kind: 'command', command: 'writer.spell.pane' },
              { kind: 'command', command: 'writer.spell.toggle' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.spell.lang.es' },
              { kind: 'command', command: 'writer.spell.lang.es-MX' },
              { kind: 'command', command: 'writer.spell.lang.es-PE' },
              { kind: 'command', command: 'writer.spell.lang.en' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.spell.noProof' },
              { kind: 'command', command: 'writer.spell.dictionary' },
              { kind: 'command', command: 'writer.spell.options' },
              { kind: 'command', command: 'writer.autocorrect' },
            ],
          },
          { kind: 'button', command: 'writer.spell.thesaurus', size: 'large', keytip: 'SN' },
          {
            kind: 'dropdown',
            id: 'selLangMenu',
            label: 'Idioma del texto',
            icon: 'globe',
            size: 'large',
            keytip: 'IL',
            entries: [
              { kind: 'command', command: 'writer.spell.selLang.default' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.spell.selLang.es' },
              { kind: 'command', command: 'writer.spell.selLang.es-MX' },
              { kind: 'command', command: 'writer.spell.selLang.es-PE' },
              { kind: 'command', command: 'writer.spell.selLang.en' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.spell.noProof' },
            ],
          },
        ],
      },
      {
        id: 'docReview',
        label: 'Documento',
        icon: 'document',
        items: [
          { kind: 'button', command: 'writer.review.wordCount', size: 'large', keytip: 'WC' },
          { kind: 'button', command: 'writer.review.accessibility', size: 'large', keytip: 'AY' },
          { kind: 'dropdown', id: 'compareMenu', label: 'Comparar', icon: 'trackChanges', size: 'large', keytip: 'CM', entries: ['compare', 'combine'].map((k) => ({ kind: 'command' as const, command: `writer.review.${k}` })) },
          { kind: 'button', command: 'writer.doc.properties', size: 'large', keytip: 'DQ' },
        ],
      },
      {
        id: 'imgOcr',
        label: 'Texto de imágenes',
        icon: 'sparkles',
        items: [
          { kind: 'button', command: 'writer.ocr.run', size: 'large', keytip: 'OI' },
          { kind: 'button', command: 'writer.ocr.stop', size: 'small', keytip: 'OS' },
          { kind: 'button', command: 'writer.ocr.auto', size: 'small', keytip: 'OA' },
        ],
      },
      {
        id: 'comments',
        label: 'Comentarios',
        icon: 'comment',
        items: [
          { kind: 'button', command: 'writer.comment.new', size: 'large', keytip: 'CN' },
          { kind: 'dropdown', id: 'commentDelete', label: 'Eliminar', icon: 'trash', size: 'small', keytip: 'CD', entries: ['writer.comment.delete', 'writer.comment.deleteResolved', 'writer.comment.deleteAll'].map((command) => ({ kind: 'command' as const, command })) },
          { kind: 'button', command: 'writer.comment.prev', size: 'small', keytip: 'CP' },
          { kind: 'button', command: 'writer.comment.next', size: 'small', keytip: 'CX' },
          { kind: 'button', command: 'writer.comment.pane', size: 'large', keytip: 'CS' },
        ],
      },
      {
        id: 'tracking',
        label: 'Seguimiento',
        icon: 'trackChanges',
        items: [
          { kind: 'button', command: 'writer.track.toggle', size: 'large', keytip: 'TC' },
          {
            kind: 'dropdown',
            id: 'markupMenu',
            label: 'Marcas',
            icon: 'eye',
            size: 'large',
            keytip: 'TM',
            entries: ['all', 'simple', 'none', 'original'].map((k) => ({ kind: 'command' as const, command: `writer.track.markup.${k}` })),
          },
          { kind: 'custom', id: 'reviewers', label: 'Revisores', keytip: 'TR', render: () => <ReviewersMenu ui={ui} /> },
          { kind: 'button', command: 'writer.track.pane', size: 'large', keytip: 'TP' },
        ],
      },
      {
        id: 'changes',
        label: 'Cambios',
        icon: 'check',
        items: [
          { kind: 'button', command: 'writer.change.accept', size: 'large', keytip: 'CA' },
          { kind: 'button', command: 'writer.change.reject', size: 'large', keytip: 'CR' },
          { kind: 'button', command: 'writer.change.prev', size: 'small', keytip: 'CB' },
          { kind: 'button', command: 'writer.change.next', size: 'small', keytip: 'CF' },
          { kind: 'button', command: 'writer.change.acceptAll', size: 'small', keytip: 'CY' },
          { kind: 'button', command: 'writer.change.rejectAll', size: 'small', keytip: 'CZ' },
        ],
      },
      {
        id: 'protect',
        label: 'Proteger',
        icon: 'lock',
        items: [
          { kind: 'button', command: 'writer.protect.restrict', size: 'large', keytip: 'PR' },
          { kind: 'button', command: 'writer.protect.stop', size: 'large', keytip: 'PS' },
          { kind: 'button', command: 'writer.user.name', size: 'large', keytip: 'PU' },
        ],
      },
      {
        id: 'voice',
        label: 'Voz',
        icon: 'volume',
        items: [
          { kind: 'button', command: 'writer.read.start', size: 'large', keytip: 'LV' },
          { kind: 'button', command: 'writer.read.stop', size: 'small', keytip: 'LD' },
        ],
      },
    ],
  };

  const outlineTab: RibbonTab = {
    id: 'outlineTools',
    label: 'Esquema',
    keytip: 'JQ',
    contextual: { label: 'Herramientas de esquema', color: '#2f7d6d', visible: flags.outline },
    groups: [
      {
        id: 'olTools',
        label: 'Herramientas de esquema',
        icon: 'list',
        items: [
          { kind: 'button', command: 'writer.outline.promote', size: 'small', keytip: 'JU' },
          { kind: 'button', command: 'writer.outline.demote', size: 'small', keytip: 'JB' },
          { kind: 'button', command: 'writer.outline.body', size: 'small', keytip: 'JO' },
          { kind: 'button', command: 'writer.outline.up', size: 'small', keytip: 'JV' },
          { kind: 'button', command: 'writer.outline.down', size: 'small', keytip: 'JW' },
        ],
      },
      {
        id: 'olData',
        label: 'Datos del esquema',
        icon: 'list',
        items: [
          { kind: 'button', command: 'writer.outline.toggle', size: 'small', keytip: 'JG' },
          { kind: 'button', command: 'writer.outline.expandAll', size: 'small', keytip: 'JK' },
          {
            kind: 'dropdown',
            id: 'olLevelMenu',
            label: 'Mostrar nivel',
            icon: 'list',
            size: 'large',
            keytip: 'JZ',
            entries: [1, 2, 3, 4, 5, 6].map((n) => ({ kind: 'command' as const, command: `writer.outline.level.${n}` })),
          },
        ],
      },
      { id: 'olClose', label: 'Cerrar', icon: 'x', items: [{ kind: 'button', command: 'writer.outline.close', size: 'large', keytip: 'JY' }] },
    ],
  };

  const imageTab: RibbonTab = {
    id: 'imageTools',
    label: 'Formato de imagen',
    keytip: 'JP',
    contextual: { label: 'Herramientas de imagen', color: '#b5651d', visible: flags.image },
    groups: [
      {
        id: 'imgFormat',
        label: 'Imagen',
        icon: 'image',
        items: [
          { kind: 'button', command: 'writer.image.format', size: 'large', keytip: 'KF' },
          { kind: 'button', command: 'writer.image.reset', size: 'large', keytip: 'KX' },
        ],
      },
      {
        id: 'imgAdjust',
        label: 'Ajustar',
        icon: 'contrast',
        items: [
          { kind: 'button', command: 'writer.image.removeBg', size: 'large', keytip: 'KB' },
          { kind: 'dropdown', id: 'imgCorrections', label: 'Correcciones', icon: 'contrast', size: 'small', keytip: 'KC', entries: [{ kind: 'command', command: 'writer.image.corrections' }, { kind: 'command', command: 'writer.image.color' }] },
          { kind: 'custom', id: 'imgArtistic', label: 'Efectos artísticos', keytip: 'KA', render: () => <PicPopover label="Efectos artísticos" icon="sparkles" size="small">{(close) => <ArtisticItems host={writerPictureHost(ui)} close={close} onOptions={() => ui.openDialog('pictureArtistic')} />}</PicPopover> },
          { kind: 'custom', id: 'imgAspect', label: 'Relación de aspecto', keytip: 'KS', render: () => <PicPopover label="Relación de aspecto" icon="crop" size="small">{(close) => <AspectItems host={writerPictureHost(ui)} close={close} />}</PicPopover> },
        ],
      },
      {
        id: 'imgGraphics',
        label: 'Gráficos',
        icon: 'sparkles',
        items: [
          { kind: 'custom', id: 'gfxStyles', label: 'Estilos de gráfico', keytip: 'GS', render: () => <PicPopover label="Estilos de gráfico" icon="sparkles" size="small" disabled={!writerGraphicsHost(ui).look()}>{(close) => <GraphicStyleItems host={writerGraphicsHost(ui)} close={close} />}</PicPopover> },
          { kind: 'custom', id: 'gfxFill', label: 'Relleno de gráfico', keytip: 'GF', render: () => <PicPopover label="Relleno de gráfico" icon="palette" size="small" iconOnly disabled={!writerGraphicsHost(ui).look()}>{(close) => <GraphicFillItems host={writerGraphicsHost(ui)} close={close} />}</PicPopover> },
          { kind: 'custom', id: 'gfxOutline', label: 'Contorno de gráfico', keytip: 'GO', render: () => <PicPopover label="Contorno de gráfico" icon="pen" size="small" iconOnly disabled={!writerGraphicsHost(ui).look()}>{(close) => <GraphicOutlineItems host={writerGraphicsHost(ui)} close={close} />}</PicPopover> },
          { kind: 'button', command: 'writer.image.toShape', size: 'small', iconOnly: true, keytip: 'GC' },
          { kind: 'custom', id: 'gfxEffects', label: 'Efectos de gráfico', keytip: 'GE', render: () => <PicPopover label="Efectos de gráfico" icon="sparkles" size="small" iconOnly>{(close) => <GraphicEffectsItems host={writerGraphicsHost(ui)} close={close} />}</PicPopover> },
        ],
      },
      {
        id: 'imgRotate',
        label: 'Girar',
        icon: 'arrowRight',
        items: [
          { kind: 'button', command: 'writer.image.rotateRight', size: 'small', keytip: 'KR' },
          { kind: 'button', command: 'writer.image.rotateLeft', size: 'small', keytip: 'KL' },
          { kind: 'button', command: 'writer.image.flipH', size: 'small', keytip: 'KH' },
          { kind: 'button', command: 'writer.image.flipV', size: 'small', keytip: 'KV' },
        ],
      },
      {
        id: 'imgWrap',
        label: 'Organizar',
        icon: 'alignLeft',
        items: [
          {
            kind: 'dropdown',
            id: 'imgWrapMenu',
            label: 'Ajuste del texto',
            icon: 'alignLeft',
            size: 'large',
            keytip: 'KW',
            entries: ['inline', 'left', 'right', 'top', 'front', 'behind'].map((k) => ({ kind: 'command' as const, command: `writer.image.wrap.${k}` })),
          },
          { kind: 'dropdown', id: 'imgPosition', label: 'Posición', icon: 'picture', size: 'small', keytip: 'KP', entries: ['inline', ...PAGE_POSITIONS.map((p) => p.id)].map((k) => ({ kind: 'command' as const, command: `writer.object.position.${k}` })) }, { kind: 'button', command: 'writer.object.layout', size: 'small', keytip: 'KD' },
          { kind: 'button', command: 'writer.shape.group', size: 'small', keytip: 'KG' },
          { kind: 'button', command: 'writer.shape.ungroup', size: 'small', keytip: 'KU' },
        ],
      },
      {
        id: 'imgText',
        label: 'Texto',
        icon: 'textbox',
        items: [
          { kind: 'button', command: 'writer.ocr.dialog', size: 'large', keytip: 'KT' },
          { kind: 'button', command: 'writer.ocr.copyText', size: 'small', keytip: 'KO' },
        ],
      },
    ],
  };

  const shapeTab: RibbonTab = {
    id: 'shapeTools',
    label: 'Formato de forma',
    keytip: 'JF',
    contextual: { label: 'Herramientas de dibujo', color: '#0f766e', visible: flags.shape },
    groups: [
      { id: 'shapeFormat', label: 'Estilos de forma', icon: 'settings', items: [{ kind: 'button', command: 'writer.shape.format', size: 'large', keytip: 'FO' }] },
      {
        id: 'wordartStyles',
        label: 'Estilos de WordArt',
        icon: 'wordart',
        items: [
          { kind: 'custom', id: 'wordartStyleGallery', label: 'Estilos', keytip: 'EW', render: () => <WordArtStyleGallery label="Estilos" onPick={(id) => applyWordArtStyle(ui, id)} /> },
          { kind: 'custom', id: 'wordartWarpGallery', label: 'Transformar', keytip: 'TF', render: () => <WarpGallery label="Transformar" current={(wordArtTarget(ui.ctl.mainState)?.node.attrs.wordart as { warp?: { prst: string } | null } | null)?.warp?.prst ?? null} onPick={(prst) => applyWordArtWarp(ui, prst)} /> },
          { kind: 'button', command: 'writer.wordart.format', size: 'small', keytip: 'WF' },
          { kind: 'button', command: 'writer.wordart.clear', size: 'small', keytip: 'WQ' },
        ],
      },
      { id: 'shapeArrange', label: 'Organizar', icon: 'shapes', items: [{ kind: 'dropdown', id: 'shapePosition', label: 'Posición', icon: 'picture', size: 'small', keytip: 'PO', entries: ['inline', ...PAGE_POSITIONS.map((p) => p.id)].map((k) => ({ kind: 'command' as const, command: `writer.object.position.${k}` })) }, { kind: 'button', command: 'writer.object.layout', size: 'small', keytip: 'OD' }, { kind: 'button', command: 'writer.shape.group', size: 'small', keytip: 'AG' }, { kind: 'button', command: 'writer.shape.ungroup', size: 'small', keytip: 'DG' }] },
    ],
  };

  const dd = (id: string, label: string, icon: string, keytip: string, cmds: string[]): RibbonItem => ({ kind: 'dropdown', id, label, icon, size: 'small', iconOnly: true, keytip, entries: cmds.map((c) => ({ kind: 'command' as const, command: c })) });
  const smartTab: RibbonTab = {
    id: 'smartTools',
    label: 'Diseño de SmartArt',
    keytip: 'DS',
    contextual: { label: 'Herramientas de SmartArt', color: '#0e7c86', visible: flags.smartart },
    groups: [
      { id: 'saText', label: 'Texto', icon: 'smartart', items: [{ kind: 'button', command: 'writer.smartart.edit', size: 'large', keytip: 'ES' }] },
      { id: 'saLayout', label: 'Diseño', icon: 'smartart', items: [dd('saLayouts', 'Cambiar diseño', 'smartart', 'CD', LAYOUT_CATALOG.map((l) => `writer.smartart.layout.${l.id.split('/').pop()}`))] },
      {
        id: 'saStyle',
        label: 'Estilos de SmartArt',
        icon: 'palette',
        items: [
          dd('saColors', 'Cambiar colores', 'palette', 'CC', COLORS_CATALOG.map((k) => `writer.smartart.colors.${k.id.split('/').pop()}`)),
          dd('saStyles', 'Estilos rápidos', 'smartart', 'ER', STYLE_CATALOG.map((k) => `writer.smartart.style.${k.id.split('/').pop()}`)),
        ],
      },
      { id: 'saArrange', label: 'Organizar', icon: 'shapes', items: [{ kind: 'dropdown', id: 'saPosition', label: 'Posición', icon: 'picture', size: 'small', keytip: 'PO', entries: ['inline', ...PAGE_POSITIONS.map((p) => p.id)].map((k) => ({ kind: 'command' as const, command: `writer.object.position.${k}` })) }, { kind: 'button', command: 'writer.object.layout', size: 'small', keytip: 'OD' }] },
      { id: 'saReset', label: 'Restablecer', icon: 'smartart', items: [{ kind: 'button', command: 'writer.smartart.reflow', size: 'small', keytip: 'AJ' }] },
    ],
  };

  const chartMenus = chartFormatRibbon({ element: 'writer.chart.el', colors: 'writer.chart.colors', style: 'writer.chart.style' });
  const chartTab: RibbonTab = {
    id: 'chartTools',
    label: 'Diseño de gráfico',
    keytip: 'DG',
    contextual: { label: 'Herramientas de gráfico', color: '#2e7d32', visible: flags.chart },
    groups: [
      { id: 'chartData', label: 'Datos', icon: 'chart', items: [{ kind: 'button', command: 'writer.chart.edit', size: 'large', keytip: 'ED' }] },
      { id: 'chartArrange', label: 'Organizar', icon: 'shapes', items: [{ kind: 'dropdown', id: 'chartPosition', label: 'Posición', icon: 'picture', size: 'small', keytip: 'PO', entries: ['inline', ...PAGE_POSITIONS.map((p) => p.id)].map((k) => ({ kind: 'command' as const, command: `writer.object.position.${k}` })) }, { kind: 'button', command: 'writer.object.layout', size: 'small', keytip: 'OD' }] },
      { id: 'chartElements', label: 'Diseños de gráfico', icon: 'chart', items: [chartMenus.element] },
      { id: 'chartStyles', label: 'Estilos de gráfico', icon: 'palette', items: [chartMenus.colors, chartMenus.styles] },
    ],
  };

  // «Ecuación»: estructuras y símbolos como la cinta de Word; las órdenes actúan sobre la ecuación que se edita en el documento
  const mathDd = (id: string, label: string, keytip: string, cmds: string[]): RibbonItem => ({ kind: 'dropdown', id, label, icon: 'sigma', size: 'small', keytip, entries: cmds.map((c) => ({ kind: 'command' as const, command: c })) });
  const mathTab: RibbonTab = {
    id: 'mathTools',
    label: 'Ecuación',
    keytip: 'EC',
    contextual: { label: 'Herramientas de ecuación', color: '#8e44ad', visible: flags.math },
    groups: [
      {
        id: 'mathTools',
        label: 'Herramientas',
        icon: 'sigma',
        items: [
          { kind: 'button', command: 'writer.equation.new', size: 'large', keytip: 'NE' },
          { kind: 'button', command: 'writer.equation.editInline', size: 'small', keytip: 'EE' },
          { kind: 'button', command: 'writer.equation.edit', size: 'small', keytip: 'EC' },
          { kind: 'button', command: 'writer.equation.display', size: 'small', keytip: 'EL' },
        ],
      },
      {
        id: 'mathStructures',
        label: 'Estructuras',
        icon: 'sigma',
        items: STRUCTURE_GROUPS.map((g, i) =>
          mathDd(`mathStruct${i}`, g, `E${i}`, STRUCTURES.filter((d) => d.group === g).map((d) => `writer.math.struct.${d.id}`)),
        ),
      },
      {
        id: 'mathSymbols',
        label: 'Símbolos',
        icon: 'sigma',
        items: SYMBOL_GROUPS.map((g, gi) => mathDd(`mathSym${gi}`, g.name, `S${gi}`, SYMBOL_COMMANDS.filter((s) => s.id.startsWith(`writer.math.sym.${gi}.`)).map((s) => s.id))),
      },
    ],
  };

  const hf: RibbonTab = {
    id: 'hfTools',
    label: 'Encabezado y pie',
    keytip: 'JH',
    contextual: { label: 'Herramientas de encabezado y pie', color: '#7a5195', visible: flags.hf },
    groups: [
      {
        id: 'hfInsert',
        label: 'Insertar',
        icon: 'hash',
        items: [
          { kind: 'button', command: 'writer.hf.pageNumber', size: 'large', keytip: 'JN' },
          { kind: 'button', command: 'writer.hf.pages', size: 'small', keytip: 'JT' },
          { kind: 'button', command: 'writer.hf.section', size: 'small', keytip: 'JS' },
          { kind: 'button', command: 'writer.hf.date', size: 'small', keytip: 'JD' },
          { kind: 'button', command: 'writer.hf.time', size: 'small', keytip: 'JM' },
        ],
      },
      {
        id: 'hfNav',
        label: 'Navegación',
        icon: 'chevronDown',
        items: [
          { kind: 'button', command: 'writer.hf.goHeader', size: 'small', keytip: 'JE' },
          { kind: 'button', command: 'writer.hf.goFooter', size: 'small', keytip: 'JF' },
          { kind: 'button', command: 'writer.hf.prev', size: 'small', keytip: 'JA' },
          { kind: 'button', command: 'writer.hf.next', size: 'small', keytip: 'JX' },
          { kind: 'button', command: 'writer.hf.linkPrev', size: 'large', keytip: 'JL' },
        ],
      },
      {
        id: 'hfOptions',
        label: 'Opciones',
        icon: 'file',
        items: [
          { kind: 'button', command: 'writer.hf.firstPage', size: 'large', keytip: 'JP' },
          { kind: 'button', command: 'writer.hf.evenOdd', size: 'large', keytip: 'JI' },
        ],
      },
      { id: 'hfClose', label: 'Cerrar', icon: 'x', items: [{ kind: 'button', command: 'writer.hf.close', size: 'large', keytip: 'JC' }] },
    ],
  };

  const table: RibbonTab = {
    id: 'tableTools',
    label: 'Tabla',
    keytip: 'TB',
    contextual: { label: 'Herramientas de tabla', color: '#2b6cb0', visible: inTable },
    groups: [
      {
        id: 'rowscols',
        label: 'Filas y columnas',
        icon: 'tableGrid',
        items: [
          { kind: 'button', command: 'writer.table.rowBefore', size: 'small', keytip: 'RA' },
          { kind: 'button', command: 'writer.table.rowAfter', size: 'small', keytip: 'RB' },
          { kind: 'button', command: 'writer.table.deleteRow', size: 'small', keytip: 'RD' },
          { kind: 'button', command: 'writer.table.colBefore', size: 'small', keytip: 'CL' },
          { kind: 'button', command: 'writer.table.colAfter', size: 'small', keytip: 'CR' },
          { kind: 'button', command: 'writer.table.deleteCol', size: 'small', keytip: 'CD' },
        ],
      },
      {
        id: 'merge',
        label: 'Combinar',
        icon: 'mergeCells',
        items: [
          { kind: 'button', command: 'writer.table.merge', size: 'large', keytip: 'MC' },
          { kind: 'button', command: 'writer.table.split', size: 'large', keytip: 'SC' },
        ],
      },
      {
        id: 'cellstyle',
        label: 'Celda',
        icon: 'fillColor',
        items: [
          { kind: 'custom', id: 'shade', label: 'Sombreado', keytip: 'SH', render: () => <ShadingMenu host={tableHost} /> },
          { kind: 'custom', id: 'borders', label: 'Bordes', keytip: 'BD', render: () => <BordersMenu host={tableHost} /> },
          { kind: 'button', command: 'writer.table.valign.top', size: 'small', keytip: 'VT' },
          { kind: 'button', command: 'writer.table.valign.middle', size: 'small', keytip: 'VM' },
          { kind: 'button', command: 'writer.table.valign.bottom', size: 'small', keytip: 'VB' },
        ],
      },
      {
        id: 'tablestyle',
        label: 'Estilos de tabla',
        icon: 'gridlines',
        items: [
          { kind: 'custom', id: 'tableStylesMenu', label: 'Estilos de tabla', keytip: 'TS', render: () => <StyleGallery host={tableHost} /> },
          { kind: 'button', command: 'writer.table.props', size: 'large', keytip: 'TP' },
        ],
      },
      {
        id: 'tabledata',
        label: 'Datos',
        icon: 'arrowDownAZ',
        items: [
          { kind: 'button', command: 'writer.table.sort', size: 'small', keytip: 'SO' },
          { kind: 'button', command: 'writer.table.formula', size: 'small', keytip: 'FX' },
          { kind: 'button', command: 'writer.table.distribute', size: 'small', keytip: 'DC' },
          { kind: 'button', command: 'writer.table.fit', size: 'small', keytip: 'AF' },
          { kind: 'button', command: 'writer.table.toText', size: 'small', keytip: 'TT' },
        ],
      },
      { id: 'tabledel', label: 'Tabla', icon: 'trash', items: [{ kind: 'button', command: 'writer.table.delete', size: 'large', keytip: 'TD' }] },
    ],
  };

  const developer: RibbonTab = {
    id: 'developer',
    label: 'Programador',
    keytip: 'PR',
    groups: [
      {
        id: 'controls',
        label: 'Controles',
        icon: 'formInput',
        items: [
          { kind: 'button', command: 'writer.control.text', size: 'small', keytip: 'CTe' },
          { kind: 'button', command: 'writer.control.richText', size: 'small', keytip: 'CRi' },
          { kind: 'button', command: 'writer.control.checkbox', size: 'small', keytip: 'CCh' },
          { kind: 'button', command: 'writer.control.dropdown', size: 'small', keytip: 'CDr' },
          { kind: 'button', command: 'writer.control.combo', size: 'small', keytip: 'CCo' },
          { kind: 'button', command: 'writer.control.date', size: 'small', keytip: 'CDa' },
          { kind: 'dropdown', id: 'repeatMenu', label: 'Sección repetida', icon: 'formInput', size: 'small', keytip: 'CRe', entries: ['wrap', 'add', 'remove'].map((k) => ({ kind: 'command' as const, command: `writer.repeat.${k}` })) },
          { kind: 'button', command: 'writer.control.properties', size: 'small', keytip: 'CP' },
          { kind: 'button', command: 'writer.control.remove', size: 'small', keytip: 'CQ' },
        ],
      },
      {
        id: 'code',
        label: 'Código',
        icon: 'script',
        items: [
          { kind: 'button', command: 'writer.macros.edit', size: 'large', keytip: 'VB' },
          { kind: 'button', command: 'writer.macros.run', size: 'large', keytip: 'MC' },
          { kind: 'button', command: 'writer.macros.record', size: 'small', keytip: 'GM' },
          { kind: 'button', command: 'writer.macros.stop', size: 'small', keytip: 'DG' },
          { kind: 'button', command: 'writer.macros.pause', size: 'small', keytip: 'PG' },
          { kind: 'button', command: 'writer.macros.enable', size: 'small', keytip: 'HC' },
          { kind: 'button', command: 'writer.macros.security', size: 'small', keytip: 'SE' },
        ],
      },
      {
        id: 'security',
        label: 'Seguridad',
        icon: 'shield',
        items: [
          { kind: 'button', command: 'writer.sign', size: 'large', keytip: 'FD' },
          { kind: 'button', command: 'writer.sign.view', size: 'small', keytip: 'VF' },
          { kind: 'button', command: 'writer.password.set', size: 'small', keytip: 'PW' },
          { kind: 'button', command: 'writer.password.remove', size: 'small', keytip: 'PQ' },
        ],
      },
      { id: 'protect', label: 'Proteger', icon: 'lock', items: [{ kind: 'button', command: 'writer.protect.restrict', size: 'large', keytip: 'RE' }, { kind: 'button', command: 'writer.protect.stop', size: 'large', keytip: 'DP' }] },
    ],
  };

  const mailings: RibbonTab = {
    id: 'mailings',
    label: 'Correspondencia',
    keytip: 'M',
    groups: [
      { id: 'create', label: 'Crear', icon: 'mail', items: [{ kind: 'button', command: 'writer.mail.envelope', size: 'large', keytip: 'SO' }, { kind: 'button', command: 'writer.mail.labels', size: 'large', keytip: 'ET' }] },
      {
        id: 'start',
        label: 'Iniciar combinación',
        icon: 'users',
        items: [
          {
            kind: 'dropdown',
            id: 'recipientsMenu',
            label: 'Destinatarios',
            icon: 'users',
            size: 'large',
            keytip: 'DE',
            entries: [
              { kind: 'command', command: 'writer.mail.import' },
              { kind: 'command', command: 'writer.mail.type' },
              { kind: 'separator' },
              { kind: 'command', command: 'writer.mail.edit' },
              { kind: 'command', command: 'writer.mail.unlink' },
            ],
          },
        ],
      },
      {
        id: 'fields',
        label: 'Escribir e insertar campos',
        icon: 'formInput',
        items: [
          { kind: 'button', command: 'writer.mail.field', size: 'large', keytip: 'CC' },
          { kind: 'button', command: 'writer.mail.address', size: 'small', keytip: 'BD' },
          { kind: 'button', command: 'writer.mail.greeting', size: 'small', keytip: 'LS' },
          {
            kind: 'dropdown',
            id: 'rulesMenu',
            label: 'Reglas',
            icon: 'script',
            size: 'large',
            keytip: 'RG',
            entries: [
              { kind: 'command', command: 'writer.mail.rule.IF' },
              { kind: 'command', command: 'writer.mail.rule.SKIPIF' },
              { kind: 'command', command: 'writer.mail.rule.NEXTIF' },
              { kind: 'command', command: 'writer.mail.rule.NEXT' },
            ],
          },
        ],
      },
      {
        id: 'preview',
        label: 'Vista previa de resultados',
        icon: 'eye',
        items: [
          { kind: 'button', command: 'writer.mail.preview', size: 'large', keytip: 'VP' },
          { kind: 'button', command: 'writer.mail.first', size: 'small', keytip: 'P1' },
          { kind: 'button', command: 'writer.mail.prev', size: 'small', keytip: 'PA' },
          { kind: 'button', command: 'writer.mail.next', size: 'small', keytip: 'PS' },
          { kind: 'button', command: 'writer.mail.last', size: 'small', keytip: 'PU' },
        ],
      },
      { id: 'finish', label: 'Finalizar', icon: 'mailOpen', items: [{ kind: 'button', command: 'writer.mail.finish', size: 'large', keytip: 'FC' }] },
    ],
  };

  return [home, insert, layout, refs, mailings, review, view, developer, table, imageTab, shapeTab, smartTab, chartTab, mathTab, hf, outlineTab, helpTab()];
}
