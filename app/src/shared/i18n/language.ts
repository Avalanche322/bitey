/** The chosen language, kept on the phone (also after logout), like the theme. */
import { useCallback } from 'react';

import type { Db } from '@/shared/db/db';
import { useDb } from '@/shared/db/hooks';
import { getMeta, setMeta } from '@/shared/db/repo';

import { setLanguage, useLanguage, type Lang } from './index';

export const LANG_KEY = 'lang';

/** Applies the saved choice once at start; Ukrainian until one is chosen. */
export async function restoreLanguage(db: Db): Promise<void> {
  setLanguage((await getMeta(db, LANG_KEY)) === 'en' ? 'en' : 'uk');
}

export function useLanguagePreference(): [Lang, (lang: Lang) => void] {
  const db = useDb();
  const lang = useLanguage();
  const choose = useCallback(
    (next: Lang) => {
      setLanguage(next);
      void setMeta(db, LANG_KEY, next);
    },
    [db],
  );
  return [lang, choose];
}
