import { afterAll, describe, expect, it } from 'vitest';
import { getLocale, registerMessages, setLocale, setMessageScope, t } from './i18n';

describe('texts of one program', () => {
  const before = getLocale();
  afterAll(() => {
    setLocale(before);
    setMessageScope(null);
  });

  it('wins in its own window and leaves the others as they were, whatever the order', () => {
    setLocale('en');
    registerMessages('en', { 'zz Fin': 'End' });
    registerMessages('en', { 'zz Fin': 'Finish', 'zz Hito': 'Milestone', 'zz Otro': 'Own' }, 'zz-plan');
    registerMessages('en', { 'zz Otro': 'Shared' });
    expect([t('zz Fin'), t('zz Hito'), t('zz Otro')]).toEqual(['End', 'Milestone', 'Shared']);
    setMessageScope('zz-plan');
    expect([t('zz Fin'), t('zz Hito'), t('zz Otro')]).toEqual(['Finish', 'Milestone', 'Own']);
    setMessageScope('otro');
    expect(t('zz Fin')).toBe('End');
    setLocale('es');
    setMessageScope('zz-plan');
    expect(t('zz Fin')).toBe('zz Fin');
  });
});
