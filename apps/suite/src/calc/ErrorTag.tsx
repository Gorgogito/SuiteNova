import { Menu, MenuDivider, MenuItem, MenuList, MenuPopover, MenuTrigger } from '@fluentui/react-components';
import { cellKey, formatA1 } from '@suitenova/calc-engine';
import { t } from '@suitenova/core-ui';
import { TriangleAlert } from 'lucide-react';
import type { CalcDoc } from './doc';
import { CHECK_TEXT, fixIssue, fixLabelOf } from './dlg-formulas';
import { screenX, screenY, type Layout, type Viewport } from './render';

/** The smart tag of the active cell when it breaks an error-checking rule: a button at its left with what can be done. */
export function ErrorTag({ doc, layout, viewport }: { doc: CalcDoc; layout: Layout; viewport: Viewport }) {
  const a = doc.sel.active;
  if (doc.edit) return null;
  const kind = doc.checkOf(a.row, a.col);
  if (!kind) return null;
  const x = screenX(layout, viewport, a.col);
  const y = screenY(layout, viewport, a.row);
  if (x < layout.headerW || y < layout.headerH) return null;
  const issue = { sheetId: doc.activeSheetId, row: a.row, col: a.col, kind };
  const fix = fixLabelOf(kind);
  const open = (dlg: string) => window.dispatchEvent(new CustomEvent('nova:calc-dialog', { detail: dlg }));
  return (
    <Menu positioning="below-start">
      <MenuTrigger disableButtonEnhancement>
        <button type="button" data-testid="error-tag" aria-label={t('Comprobación de errores')} title={t(CHECK_TEXT[kind].title, { cell: formatA1(a.row, a.col) })} style={{ position: 'absolute', left: Math.max(layout.headerW, x - 22), top: y + 1, width: 20, height: 20, padding: 0, border: '1px solid #b58900', borderRadius: 3, background: '#fff7d6', color: '#8a6d00', cursor: 'pointer', zIndex: 6 }}>
          <TriangleAlert size={12} />
        </button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <MenuItem disabled>{t(CHECK_TEXT[kind].title, { cell: formatA1(a.row, a.col) })}</MenuItem>
          {doc.sheet.cells.get(cellKey(a.row, a.col))?.formula && <MenuItem onClick={() => open('evaluate')}>{t('Mostrar pasos de cálculo')}</MenuItem>}
          {fix && <MenuItem onClick={() => fixIssue(doc, issue)}>{t(fix)}</MenuItem>}
          <MenuItem onClick={() => doc.ignoreCheck(issue.sheetId, issue.row, issue.col, kind)}>{t('Omitir error')}</MenuItem>
          <MenuDivider />
          <MenuItem onClick={() => open('errorOptions')}>{t('Opciones de comprobación de errores…')}</MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
