import { t } from '@suitenova/core-ui';
import { useMemo, useSyncExternalStore } from 'react';
import type { CalcUI } from './commands';
import type { CalcDoc } from './doc';
import { printHtml } from './print';

/**
 * View > Page Layout: the sheet as it will print, page after page with margins, headers and footers (the same pages as the print preview).
 * It is read-only: to edit, go back to Normal.
 */
export function PageLayoutView({ doc, ui }: { doc: CalcDoc; ui: CalcUI }) {
  useSyncExternalStore(doc.subscribe, doc.getVersion);
  const version = doc.getVersion();
  const built = useMemo(() => printHtml(doc, 'sheet'), [doc, version]);
  const empty = built.layout.pages.length === 0;
  return (
    <div className="calc-pagelayout">
      <div className="calc-pagelayout__bar" role="status">
        <span>{t('Vista Diseño de página: solo lectura. Para editar las celdas, vuelve a la vista Normal.')}</span>
        <button type="button" onClick={() => doc.setViewMode('normal')}>{t('Normal')}</button>
        <button type="button" onClick={() => ui.openDialog('pageSetup')}>{t('Configurar página…')}</button>
      </div>
      {empty ? <p className="calc-pagelayout__empty">{t('La hoja no tiene nada que imprimir.')}</p> : <iframe title={t('Vista Diseño de página')} srcDoc={built.html} />}
    </div>
  );
}
