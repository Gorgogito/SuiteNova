// Starting projects in the window: the English of every text, the dates offered and the words that other programs say differently.
import { getLocale, setLocale, setMessageScope, t } from '@suitenova/core-ui';
import { PROJECT_TEMPLATES, dayOf, dowOf, newProject, timeOf } from '@suitenova/plan-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import './messages';
// other programs of the suite, loaded after Plan as they may be in the same window
import '../diagram/messages-templates';
import '../forms/messages';
import '../mail/messages';
import { PlanCtl } from './ctl';
import { defaultDate, nextMonday, startingDate } from './dlg-templates';

const before = getLocale();
beforeAll(() => setLocale('en'));
afterAll(() => {
  setLocale(before);
  setMessageScope(null);
});

describe('starting projects in Nova Plan', () => {
  it('says every text of the templates in English', () => {
    setMessageScope('plan');
    // the same word in both languages
    const same = new Set(['Audio', 'Video']);
    const missing = new Set<string>();
    const say = (s: string) => {
      if (t(s) === s && !same.has(s)) missing.add(s);
      return t(s);
    };
    for (const tpl of PROJECT_TEMPLATES) {
      say(tpl.name);
      say(tpl.description);
      tpl.build({ date: dayOf(2027, 1, 4), say });
    }
    expect([...missing]).toEqual([]);
    expect(PROJECT_TEMPLATES.find((x) => x.id === 'move')!.build({ date: dayOf(2027, 1, 4), say: t }).name).toBe('Office move');
  });

  it('uses the words of a plan in its window and not elsewhere', () => {
    setMessageScope('plan');
    expect(['Duración', 'Fin', 'Comienzo'].map((s) => t(s))).toEqual(['Duration', 'Finish', 'Start']);
    setMessageScope(null);
    expect(t('Fin')).toBe('End');
  });

  it('offers next Monday to start and a Friday later to end', () => {
    const wednesday = dayOf(2027, 1, 6);
    expect([nextMonday(wednesday), nextMonday(dayOf(2027, 1, 4))]).toEqual([dayOf(2027, 1, 11), dayOf(2027, 1, 4)]);
    expect(defaultDate({}, wednesday)).toBe(dayOf(2027, 1, 11));
    expect(dowOf(defaultDate({ fromFinish: true }, wednesday))).toBe(5);
  });

  it('offers a project used as a start on the weekday it had', () => {
    const today = dayOf(2027, 1, 6);
    const thursday = newProject('x', timeOf(dayOf(2025, 3, 6), 480));
    expect(startingDate(thursday, today)).toBe(dayOf(2027, 1, 7));
    const event = PROJECT_TEMPLATES.find((x) => x.id === 'event')!.build({ date: dayOf(2025, 5, 16) });
    const end = startingDate(event, today);
    expect(dowOf(end)).toBe(5);
    expect(end - today).toBeGreaterThan(60);
  });

  it('takes a window only while nothing is in it, and closes the offer on the first change', () => {
    const ctl = new PlanCtl();
    ctl.welcome = true;
    expect(ctl.pristine).toBe(true);
    ctl.commit({ ...ctl.project, name: 'Otro' });
    expect([ctl.welcome, ctl.pristine]).toEqual([false, false]);
    ctl.welcome = true;
    ctl.load(PROJECT_TEMPLATES[1]!.build({ date: dayOf(2027, 1, 4) }), null, null);
    expect([ctl.welcome, ctl.pristine, ctl.dirty, ctl.fileName]).toEqual([false, false, false, null]);
  });
});
