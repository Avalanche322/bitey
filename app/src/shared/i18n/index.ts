/**
 * The app's languages: Ukrainian (the default) and English. The current one lives here, so plain
 * functions (API errors, formatting) read it with `strings()` and components subscribe with
 * `useStrings()`, which re-renders them when it changes. Saving the choice: ./language.ts.
 */
import { useSyncExternalStore } from 'react';

import { en } from './en';
import { uk, type Strings } from './uk';

export type Lang = 'uk' | 'en';
export type { Strings };

export const LANGS: Record<Lang, Strings> = { uk, en };
/** Each language by its own name, the same in every language. */
export const LANG_NAME: Record<Lang, string> = { uk: 'Українська', en: 'English' };

let current: Lang = 'uk';
const listeners = new Set<() => void>();

export const language = (): Lang => current;
export const strings = (): Strings => LANGS[current];
/** For Intl and toLocale…String. */
export const locale = (): string => LANGS[current].locale;

export function setLanguage(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useLanguage(): Lang {
  return useSyncExternalStore(subscribe, language, language);
}

export function useStrings(): Strings {
  return LANGS[useLanguage()];
}
