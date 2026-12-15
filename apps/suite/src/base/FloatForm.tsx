import { t } from '@suitenova/core-ui';
import { useEffect, useRef } from 'react';
import type { BaseCtl, FormDef, Tab } from './ctl';
import { FormView } from './Views';

/** A popup or modal form: it opens in a window over the workspace, with no tab. A modal one blocks the rest until it is closed. */
export function FloatForm({ ctl, tab }: { ctl: BaseCtl; tab: Tab }) {
  const def = ctl.forms.get(tab.id) as (FormDef & { layout?: { caption?: string; width: number; height: number; closeButton?: boolean } }) | undefined;
  const modal = tab.float === 'modal';
  const ref = useRef<HTMLDivElement>(null);
  const closable = def?.layout?.closeButton !== false;
  useEffect(() => {
    // a modal window takes the focus, and gives it back to nothing in particular when it closes
    if (modal) ref.current?.focus();
  }, [modal]);
  const title = def?.layout?.caption || tab.name;
  return (
    <div className={`bs-floatback${modal ? ' is-modal' : ''}`} data-testid={`float-${modal ? 'modal' : 'popup'}`}>
      <div
        ref={ref}
        className="bs-floatwin"
        role="dialog"
        aria-modal={modal}
        aria-label={title}
        tabIndex={-1}
        style={!modal ? { marginLeft: 48, marginTop: 40 } : undefined}
        onKeyDown={(e) => e.key === 'Escape' && closable && ctl.close(tab.id)}
      >
        <header>
          <strong>{title}</strong>
          {closable && (
            <button type="button" aria-label={t('Cerrar {name}', { name: tab.name })} onClick={() => ctl.close(tab.id)}>
              ✕
            </button>
          )}
        </header>
        <FormView ctl={ctl} tab={tab} />
      </div>
    </div>
  );
}
