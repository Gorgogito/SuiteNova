import { useSyncExternalStore } from 'react';

export type Locale = 'es' | 'en';
type Messages = Record<string, string>;

const dictionaries: Record<Locale, Messages> = { es: {}, en: {} };
/** Texts of one program that say the same Spanish word another way ("Fin" is "Finish" in a plan, "End" elsewhere). */
const scoped = new Map<string, Record<Locale, Messages>>();
let scope: string | null = null;
let current: Locale = 'es';
let version = 0;
const listeners = new Set<() => void>();

function notify(): void {
  version++;
  listeners.forEach((l) => l());
}

/**
 * Adds texts for a language. With a `scope` they are those of one program: they win while that program is the one of the
 * window (see `setMessageScope`) and elsewhere they only fill what nobody else has translated.
 */
export function registerMessages(locale: Locale, messages: Messages, of?: string): void {
  if (of === undefined) Object.assign(dictionaries[locale], messages);
  else {
    let own = scoped.get(of);
    if (!own) scoped.set(of, (own = { es: {}, en: {} }));
    Object.assign(own[locale], messages);
    for (const [key, text] of Object.entries(messages)) dictionaries[locale][key] ??= text;
  }
  notify();
}

/** The program of this window, whose own texts come first; null = none. */
export function setMessageScope(next: string | null): void {
  if (next === scope) return;
  scope = next;
  notify();
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  notify();
}

export function getLocale(): Locale {
  return current;
}

/** Translate a key. Unknown keys are returned as-is, so literals work as fallback. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let text = (scope !== null ? scoped.get(scope)?.[current][key] : undefined) ?? dictionaries[current][key] ?? dictionaries.es[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Re-render on locale or dictionary changes. */
export function useLocale(): Locale {
  useSyncExternalStore(subscribe, () => version);
  return current;
}
