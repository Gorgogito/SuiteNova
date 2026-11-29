import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { RULES, checkDiagram, isIgnored, stencilOf, type Issue } from '@suitenova/diagram-core';
import { useMemo, useState, useSyncExternalStore } from 'react';
import type { DiagramCtl } from './ctl';

/** What an issue is found on, in words. */
function subject(ctl: DiagramCtl, i: Issue): string {
  const page = ctl.diagram.pages.find((p) => p.id === i.page)!;
  const text = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, 40);
  const shape = page.shapes.find((s) => s.id === i.shape);
  if (shape) return text(shape.text) || t(stencilOf(shape.stencil).name);
  const line = page.connectors.find((c) => c.id === i.connector);
  if (!line) return page.name;
  const end = (e: typeof line.from) => ('shape' in e ? text(page.shapes.find((s) => s.id === e.shape)?.text ?? '') || '?' : '—');
  return `${t('Conector')} ${end(line.from)} → ${end(line.to)}`;
}

/** The check of the diagram: what its rules find, kept up to date while the drawing changes. */
export function CheckPane({ ctl }: { ctl: DiagramCtl }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const [showAside, setShowAside] = useState(false);
  const d = ctl.diagram;
  const issues = useMemo(() => checkDiagram(d), [d]);
  const pageOf = (id: string) => d.pages.find((p) => p.id === id)!;
  const open = issues.filter((i) => !isIgnored(pageOf(i.page), i));
  const aside = issues.filter((i) => isIgnored(pageOf(i.page), i));
  const several = d.pages.filter((p) => !p.isBackground).length > 1;
  const errors = open.filter((i) => i.severity === 'error').length;

  const item = (i: Issue, ignored: boolean) => (
    <li key={`${i.page}-${i.id}`} className={`dg-issue dg-issue--${i.severity}`} data-rule={i.rule}>
      <button type="button" className="dg-issue__what" onClick={() => ctl.showIssue(i)}>
        <span className="dg-issue__mark" aria-label={t(i.severity === 'error' ? 'Error' : 'Aviso')}>{i.severity === 'error' ? '✖' : '!'}</span>
        <span>
          <strong>{subject(ctl, i)}</strong>
          {several && <span className="dg-issue__page"> · {pageOf(i.page).name}</span>}
          <br />
          {t(i.message)}
        </span>
      </button>
      <span className="dg-issue__actions">
        {ignored ? (
          <button type="button" onClick={() => ctl.restoreIssue(i)}>{t('Volver a avisar')}</button>
        ) : (
          <>
            <button type="button" onClick={() => ctl.ignoreIssue(i, false)}>{t('Omitir')}</button>
            <button type="button" onClick={() => ctl.ignoreIssue(i, true)} title={t('No avisar más de esto en esta página')}>{t('Omitir la regla')}</button>
          </>
        )}
      </span>
    </li>
  );

  return (
    <aside className="dg-side nv-panel" aria-label={t('Comprobación del diagrama')} data-testid="check-pane">
      <div className="dg-side__head">
        <strong>{t('Comprobación del diagrama')}</strong>
        <button type="button" className="dg-x" aria-label={t('Cerrar el panel')} onClick={() => ctl.togglePane('check')}>×</button>
      </div>
      <p className="dg-side__hint" role="status" data-testid="check-summary">
        {open.length ? t('{e} error(es) y {w} aviso(s).', { e: errors, w: open.length - errors }) : t('No se encontró ningún problema.')}
      </p>
      <ul className="dg-issues">{open.map((i) => item(i, false))}</ul>
      {aside.length > 0 && (
        <>
          <Button size="small" onClick={() => setShowAside((v) => !v)} aria-expanded={showAside}>
            {t('Omitidos ({n})', { n: aside.length })}
          </Button>
          {showAside && <ul className="dg-issues dg-issues--aside">{aside.map((i) => item(i, true))}</ul>}
        </>
      )}
      <p className="dg-side__note">{t('Se comprueban conectores sueltos y {n} reglas de diagramas de flujo, BPMN y carriles. Lo que no usa esas formas no tiene nada que comprobar.', { n: RULES.filter((r) => r.set !== 'general').length })}</p>
    </aside>
  );
}
