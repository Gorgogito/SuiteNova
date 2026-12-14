import { BlocksDialog, DateTimeDialog, FieldDialog, SaveBlockDialog } from './dlg-fields';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Input } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { isSafeHref, markTypes, ptToPx, type PageSetup } from '@suitenova/writer-core';
import { useEffect, useState, type ReactNode } from 'react';
import { writerCommands, type WriterDialog, type WriterUI } from './commands';
import { applyShortcuts, setShortcutScheme, shortcutScheme } from './shortcuts';
import { ColumnsDialog, WatermarkDialog } from './dlg-layout';
import { ProtectDialog, UnprotectDialog, UserDialog } from './dlg-review';
import { BookmarkDialog, CaptionDialog, CiteDialog, IndexMarkDialog, NoteOptionsDialog, SourcesDialog, TocDialog, XRefDialog } from './dlg-refs';
import { ControlDialog, EquationDialog, ShapeDialog } from './dlg-objects';
import { WordArtDialog } from './dlg-wordart';
import { SmartArtDialog } from './dlg-smartart';
import { ChartDialog } from './dlg-chart';
import { ObjectLayoutDialog } from './dlg-object-layout';
import { ListDialog, type ListDialogMode } from './dlg-list';
import { FontDialog, ParagraphDialog, SymbolDialog } from './dlg-format';
import { BordersDialog, DropCapDialog, TabsDialog } from './dlg-textformat';
import { AutoCorrectDialog } from './dlg-autocorrect';
import { LineNumbersDialog, PageBordersDialog } from './dlg-page';
import { ImageFormatDialog } from './dlg-image';
import { ImageTextDialog } from './dlg-ocr';
import { FormatPictureDialog } from '../images/FormatPictureDialog';
import { RemoveBackgroundDialog } from '../images/RemoveBackgroundDialog';
import { writerPictureHost } from './pichost';
import { AccessibilityDialog, CombineDialog, CompareDialog, DocPropsDialog, WordCountDialog } from './dlg-docreview';
import { TableConvertDialog, TablePropsDialog, TableFormulaDialog, TableSortDialog } from './dlg-table';
import { StyleEditDialog, StylesDialog } from './dlg-styles';
import { TemplatesDialog } from './dlg-templates';
import { MacroEditorDialog, MacroListDialog, MacroSecurity } from './dlg-macros';
import { RecordMacroDialog } from '../macros/RecordDialogs';
import { EncryptDialog, SignDialog, SignatureInfoDialog } from './dlg-security';
import { DictionaryDialog, ReviewDialog, ReviewOptionsDialog } from '../spell';
import { writerHost } from './review-host';
import { EnvelopeDialog, FinishMergeDialog, LabelsDialog, MergeBlockDialog, MergeFieldDialog, MergeRuleDialog, RecipientsDialog } from './dlg-mail';
import { createTable, insertBlockAfterCursor, markAttr, setLink } from './editing';
import { VERSION } from '../version';

export function Modal({ title, onClose, children, actions, width = 480 }: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode; width?: number }) {
  // The dialog is unmounted by its parent while open, and then the page behind it keeps the aria-hidden the dialog put on it
  // (invisible to screen readers and to automation). Give the page back once no dialog is left.
  useEffect(
    () => () => {
      setTimeout(() => {
        if (document.querySelector('[role=dialog]')) return;
        for (const el of document.querySelectorAll('body > [aria-hidden=true], #root[aria-hidden=true]')) el.removeAttribute('aria-hidden');
        document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
      }, 0);
    },
    [],
  );
  return (
    <Dialog open modalType="modal" onOpenChange={(_e, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: width, width: '92vw' }}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>{children}</DialogContent>
          <DialogActions>{actions}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
export const field: React.CSSProperties = { display: 'grid', gap: 4, marginBottom: 10 };

export function focusDocSoon(ui: WriterUI) {
  setTimeout(() => ui.ctl.focus(), 80);
}

// ------------------------------------------------------------------------------------------------ link
function LinkDialog({ ui, remove, onClose }: { ui: WriterUI; remove: boolean; onClose: () => void }) {
  const st = ui.ctl.state!;
  const existing = (markAttr(st, markTypes.link!, 'href') as string | undefined) ?? '';
  const [href, setHref] = useState(existing || 'https://');
  const [text, setText] = useState('');
  const empty = st.selection.empty;
  const bad = !!href && !isSafeHref(href);
  const apply = () => {
    const v = ui.ctl.view!;
    setLink(href.trim() === 'https://' ? null : href.trim(), text)(v.state, v.dispatch);
    onClose();
    focusDocSoon(ui);
  };
  if (remove) {
    const v = ui.ctl.view!;
    setLink(null)(v.state, v.dispatch);
    onClose();
    focusDocSoon(ui);
    return null;
  }
  return (
    <Modal
      title={t('Hipervínculo')}
      onClose={() => {
        onClose();
        focusDocSoon(ui);
      }}
      actions={
        <>
          {existing && (
            <Button
              onClick={() => {
                const v = ui.ctl.view!;
                setLink(null)(v.state, v.dispatch);
                onClose();
                focusDocSoon(ui);
              }}
            >
              {t('Quitar vínculo')}
            </Button>
          )}
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!href.trim() || bad} onClick={apply}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={field}>
        <label htmlFor="nw-link-href">{t('Dirección')}</label>
        <Input id="nw-link-href" value={href} onChange={(_e, d) => setHref(d.value)} autoFocus />
        {bad && <span role="alert">{t('Solo se admiten direcciones http, https, mailto, tel o anclas (#).')}</span>}
      </div>
      {empty && (
        <div style={field}>
          <label htmlFor="nw-link-text">{t('Texto que mostrar')}</label>
          <Input id="nw-link-text" value={text} onChange={(_e, d) => setText(d.value)} />
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ table size
function TableDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const ok = rows >= 1 && rows <= 100 && cols >= 1 && cols <= 20;
  return (
    <Modal
      title={t('Insertar tabla')}
      onClose={() => {
        onClose();
        focusDocSoon(ui);
      }}
      width={360}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button
            appearance="primary"
            disabled={!ok}
            onClick={() => {
              const v = ui.ctl.view!;
              const width = ptToPx(ui.ctl.page.width - ui.ctl.page.marginLeft - ui.ctl.page.marginRight);
              insertBlockAfterCursor(createTable(rows, cols, width))(v.state, v.dispatch);
              onClose();
              focusDocSoon(ui);
            }}
          >
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={field}>
        <label htmlFor="nw-tbl-cols">{t('Número de columnas')}</label>
        <Input id="nw-tbl-cols" type="number" value={String(cols)} onChange={(_e, d) => setCols(Number(d.value))} autoFocus />
      </div>
      <div style={field}>
        <label htmlFor="nw-tbl-rows">{t('Número de filas')}</label>
        <Input id="nw-tbl-rows" type="number" value={String(rows)} onChange={(_e, d) => setRows(Number(d.value))} />
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ page setup
const PT_PER_CM = 72 / 2.54;
const cm = (pt: number) => Math.round((pt / PT_PER_CM) * 100) / 100;

function PageSetupDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const p = ui.ctl.page;
  const [v, setV] = useState<Record<keyof PageSetup, number>>({ ...p, width: cm(p.width), height: cm(p.height), marginTop: cm(p.marginTop), marginRight: cm(p.marginRight), marginBottom: cm(p.marginBottom), marginLeft: cm(p.marginLeft), headerDistance: cm(p.headerDistance), footerDistance: cm(p.footerDistance) });
  const [scope, setScope] = useState<'document' | 'section'>(ui.ctl.sections().length > 1 ? 'section' : 'document');
  const set = (k: keyof PageSetup) => (_e: unknown, d: { value: string }) => setV((o) => ({ ...o, [k]: Number(d.value.replace(',', '.')) }));
  const valid = v.width >= 5 && v.height >= 5 && v.marginLeft + v.marginRight < v.width - 2 && v.marginTop + v.marginBottom < v.height - 2 && Object.values(v).every((n) => Number.isFinite(n) && n >= 0);
  const f = (k: keyof PageSetup, label: string) => (
    <div style={field} key={k}>
      <label htmlFor={`nw-ps-${k}`}>{label}</label>
      <Input id={`nw-ps-${k}`} type="number" step={0.1} value={String(v[k])} onChange={set(k)} />
    </div>
  );
  return (
    <Modal
      title={t('Configurar página')}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button
            appearance="primary"
            disabled={!valid}
            onClick={() => {
              const n = (k: keyof PageSetup) => v[k] * PT_PER_CM;
              ui.ctl.setPage({ width: n('width'), height: n('height'), marginTop: n('marginTop'), marginRight: n('marginRight'), marginBottom: n('marginBottom'), marginLeft: n('marginLeft'), headerDistance: n('headerDistance'), footerDistance: n('footerDistance') }, scope);
              onClose();
              focusDocSoon(ui);
            }}
          >
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <p style={{ margin: '0 0 8px' }}>{t('Todas las medidas en centímetros.')}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
        {f('width', t('Ancho de página'))}
        {f('height', t('Alto de página'))}
        {f('marginTop', t('Margen superior'))}
        {f('marginBottom', t('Margen inferior'))}
        {f('marginLeft', t('Margen izquierdo'))}
        {f('marginRight', t('Margen derecho'))}
        {f('headerDistance', t('Encabezado desde el borde'))}
        {f('footerDistance', t('Pie desde el borde'))}
      </div>
      {ui.ctl.sections().length > 1 && (
        <div style={{ ...field, marginTop: 8 }}>
          <label htmlFor="nw-ps-scope">{t('Aplicar a')}</label>
          <select id="nw-ps-scope" className="nv-select" value={scope} onChange={(e) => setScope(e.target.value as 'document' | 'section')}>
            <option value="section">{t('Esta sección')}</option>
            <option value="document">{t('Todo el documento')}</option>
          </select>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ about / shortcuts
/** Lo que no es un comando (lo trata el editor) o no cambia con el juego de atajos. */
const FIXED_SHORTCUTS: [string, string][] = [
  ['Tab / Mayús+Tab', 'Sangría de lista o siguiente celda'],
  ['Alt', 'Atajos de la cinta (KeyTips)'],
  ['Alt+Q', 'Decirme qué quiero hacer'],
];

const KEY_NAMES: Record<string, string> = { Space: 'Espacio', Left: '←', Right: '→', Up: '↑', Down: '↓', Shift: 'Mayús' };
const keyLabel = (keys: string) => keys.replace(/Space|Left|Right|Up|Down|Shift/g, (k) => t(KEY_NAMES[k]!));

function ShortcutsDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const [scheme, setScheme] = useState(shortcutScheme());
  const defs = applyShortcuts(writerCommands(ui), scheme);
  const rows: [string, string][] = [
    ...defs.filter((d) => d.shortcut).map((d): [string, string] => [keyLabel((Array.isArray(d.shortcut) ? d.shortcut : [d.shortcut!]).join(', ')), d.label]),
    ...(scheme === 'intl' ? [['Ctrl+A', 'Seleccionar todo'] as [string, string]] : []),
    ...FIXED_SHORTCUTS,
  ];
  return (
    <Modal title={t('Atajos de teclado')} onClose={onClose} actions={<Button appearance="primary" onClick={onClose}>{t('Cerrar')}</Button>}>
      <label className="nw-check">
        <input
          type="checkbox"
          checked={scheme === 'es'}
          onChange={(e) => {
            const next = e.target.checked ? 'es' : 'intl';
            setShortcutScheme(next);
            setScheme(next);
          }}
        />
        {t('Usar los atajos de Word en español (Ctrl+N negrita, Ctrl+G guardar…)')}
      </label>
      <table className="nw-shortcuts">
        <tbody>
          {rows.map(([k, d]) => (
            <tr key={`${k}-${d}`}>
              <th scope="row">
                <kbd>{k}</kbd>
              </th>
              <td>{t(d)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

export function DialogHost({ ui, kind, arg, onClose }: { ui: WriterUI; kind: WriterDialog | null; arg: unknown; onClose: () => void }) {
  if (!kind) return null;
  switch (kind) {
    case 'link':
      return <LinkDialog ui={ui} remove={!!(arg as { remove?: boolean } | undefined)?.remove} onClose={onClose} />;
    case 'styles':
      return <StylesDialog ui={ui} onClose={onClose} />;
    case 'styleEdit':
      return <StyleEditDialog ui={ui} id={(arg as { id: string | null } | undefined)?.id ?? null} onClose={onClose} />;
    case 'autocorrect':
      return <AutoCorrectDialog ui={ui} onClose={onClose} />;
    case 'font':
      return <FontDialog ui={ui} onClose={onClose} />;
    case 'paragraph':
      return <ParagraphDialog ui={ui} onClose={onClose} />;
    case 'borders':
      return <BordersDialog ui={ui} onClose={onClose} />;
    case 'tabs':
      return <TabsDialog ui={ui} onClose={onClose} />;
    case 'dropCap':
      return <DropCapDialog ui={ui} onClose={onClose} />;
    case 'symbol':
      return <SymbolDialog ui={ui} onClose={onClose} />;
    case 'imageText':
      return <ImageTextDialog ui={ui} onClose={onClose} />;
    case 'pictureCorrections':
      return <FormatPictureDialog host={writerPictureHost(ui)} tab="corrections" onClose={onClose} />;
    case 'pictureColor':
      return <FormatPictureDialog host={writerPictureHost(ui)} tab="color" onClose={onClose} />;
    case 'pictureArtistic':
      return <FormatPictureDialog host={writerPictureHost(ui)} tab="artistic" onClose={onClose} />;
    case 'removeBg':
      return <RemoveBackgroundDialog host={writerPictureHost(ui)} onClose={onClose} />;
    case 'imageFormat':
      return <ImageFormatDialog ui={ui} onClose={onClose} />;
    case 'wordCount':
      return <WordCountDialog ui={ui} onClose={onClose} />;
    case 'docProps':
      return <DocPropsDialog ui={ui} onClose={onClose} />;
    case 'accessibility':
      return <AccessibilityDialog ui={ui} onClose={onClose} />;
    case 'compare':
      return <CompareDialog ui={ui} onClose={onClose} />;
    case 'combine':
      return <CombineDialog ui={ui} onClose={onClose} />;
    case 'pageBorders':
      return <PageBordersDialog ui={ui} onClose={onClose} />;
    case 'lineNumbers':
      return <LineNumbersDialog ui={ui} onClose={onClose} />;
    case 'tableProps':
      return <TablePropsDialog ui={ui} onClose={onClose} />;
    case 'tableFormula':
      return <TableFormulaDialog ui={ui} onClose={onClose} />;
    case 'tableSort':
      return <TableSortDialog ui={ui} onClose={onClose} />;
    case 'tableToText':
      return <TableConvertDialog ui={ui} toText onClose={onClose} />;
    case 'textToTable':
      return <TableConvertDialog ui={ui} toText={false} onClose={onClose} />;
    case 'tableSize':
      return <TableDialog ui={ui} onClose={onClose} />;
    case 'toc':
      return <TocDialog ui={ui} kind="toc" onClose={onClose} />;
    case 'tof':
      return <TocDialog ui={ui} kind="tof" onClose={onClose} />;
    case 'caption':
      return <CaptionDialog ui={ui} onClose={onClose} />;
    case 'xref':
      return <XRefDialog ui={ui} onClose={onClose} />;
    case 'bookmark':
      return <BookmarkDialog ui={ui} onClose={onClose} />;
    case 'indexMark':
      return <IndexMarkDialog ui={ui} onClose={onClose} />;
    case 'cite':
      return <CiteDialog ui={ui} onClose={onClose} />;
    case 'sources':
      return <SourcesDialog ui={ui} onClose={onClose} />;
    case 'noteOptions':
      return <NoteOptionsDialog ui={ui} onClose={onClose} />;
    case 'protect':
      return <ProtectDialog ui={ui} onClose={onClose} />;
    case 'unprotect':
      return <UnprotectDialog ui={ui} onClose={onClose} />;
    case 'field':
      return <FieldDialog ui={ui} arg={arg} onClose={onClose} />;
    case 'dateTime':
      return <DateTimeDialog ui={ui} onClose={onClose} />;
    case 'saveBlock':
      return <SaveBlockDialog ui={ui} onClose={onClose} />;
    case 'blocks':
      return <BlocksDialog ui={ui} onClose={onClose} />;
    case 'user':
      return <UserDialog ui={ui} onClose={onClose} />;
    case 'equation':
      return <EquationDialog ui={ui} pos={(arg as { pos?: number } | undefined)?.pos} onClose={onClose} />;
    case 'shape':
      return <ShapeDialog ui={ui} pos={(arg as { pos: number }).pos} onClose={onClose} />;
    case 'smartart':
      return <SmartArtDialog ui={ui} pos={(arg as { pos?: number } | undefined)?.pos} onClose={onClose} />;
    case 'list':
      return <ListDialog ui={ui} mode={(arg as { mode: ListDialogMode }).mode} onClose={onClose} />;
    case 'objectLayout':
      return <ObjectLayoutDialog ui={ui} pos={(arg as { pos: number }).pos} onClose={onClose} />;
    case 'chart':
      return <ChartDialog ui={ui} pos={(arg as { pos?: number } | undefined)?.pos} onClose={onClose} />;
    case 'wordart':
      return <WordArtDialog ui={ui} pos={(arg as { pos: number }).pos} onClose={onClose} />;
    case 'control':
      return <ControlDialog ui={ui} pos={(arg as { pos: number }).pos} onClose={onClose} />;
    case 'macros':
      return <MacroListDialog ui={ui} onClose={onClose} onEdit={() => (ui.openDialog('macroEditor'))} />;
    case 'macroEditor':
      return <MacroEditorDialog ui={ui} onClose={onClose} />;
    case 'macroSecurity':
      return <MacroSecurity ui={ui} onClose={onClose} />;
    case 'recordMacro':
      return <RecordMacroDialog taken={ui.ctl.macroRt.procedures().map((p) => p.name)} onStart={(n, d) => ui.ctl.startRecording(n, d)} onClose={() => { onClose(); focusDocSoon(ui); }} />;
    case 'encrypt':
      return <EncryptDialog ui={ui} onClose={onClose} />;
    case 'sign':
      return <SignDialog ui={ui} onClose={onClose} />;
    case 'signInfo':
      return <SignatureInfoDialog ui={ui} onClose={onClose} />;
    case 'spell':
      return <ReviewDialog host={writerHost(ui.ctl)} onClose={onClose} />;
    case 'userDict':
      return <DictionaryDialog onClose={() => { onClose(); focusDocSoon(ui); }} />;
    case 'reviewOptions':
      return <ReviewOptionsDialog lang={ui.ctl.spellLang} onClose={() => { onClose(); focusDocSoon(ui); }} onDictionary={() => ui.openDialog('userDict')} />;
    case 'templates':
      return <TemplatesDialog ui={ui} onClose={onClose} />;
    case 'envelope':
      return <EnvelopeDialog ui={ui} onClose={onClose} />;
    case 'labels':
      return <LabelsDialog ui={ui} onClose={onClose} />;
    case 'recipients':
      return ui.ctl.mailMerge ? <RecipientsDialog ui={ui} onClose={onClose} /> : null;
    case 'mergeField':
      return ui.ctl.mailMerge ? <MergeFieldDialog ui={ui} onClose={onClose} /> : null;
    case 'mergeBlock':
      return ui.ctl.mailMerge ? <MergeBlockDialog ui={ui} kind={(arg as { kind: 'address' | 'greeting' }).kind} onClose={onClose} /> : null;
    case 'mergeRule':
      return ui.ctl.mailMerge ? <MergeRuleDialog ui={ui} rule={(arg as { rule: 'IF' | 'SKIPIF' | 'NEXTIF' }).rule} onClose={onClose} /> : null;
    case 'finishMerge':
      return ui.ctl.mailMerge ? <FinishMergeDialog ui={ui} onClose={onClose} /> : null;
    case 'columns':
      return <ColumnsDialog ui={ui} onClose={onClose} />;
    case 'watermark':
      return <WatermarkDialog ui={ui} onClose={onClose} />;
    case 'pageSetup':
      return <PageSetupDialog ui={ui} onClose={onClose} />;
    case 'about':
      return (
        <Modal title={t('Acerca de Nova Writer')} onClose={onClose} actions={<Button appearance="primary" onClick={onClose}>{t('Cerrar')}</Button>}>
          <p>Nova Writer {VERSION}</p>
          <p>{t('Procesador de textos libre (MPL-2.0) de SuiteNova. Abre documentos .docx, .doc, .rtf y .odt y guarda .docx, .rtf y .odt; consulta docs/LIMITACIONES.md para saber qué se conserva.')}</p>
        </Modal>
      );
    case 'shortcuts':
      return <ShortcutsDialog ui={ui} onClose={onClose} />;
  }
}
