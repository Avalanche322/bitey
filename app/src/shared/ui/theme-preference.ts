/**
 * Light / dark / system. The choice is stored on the phone (kept on logout) and applied with
 * Appearance, so native parts (menus, sheets, keyboard) follow it too.
 */
import { useCallback, useEffect, useState } from 'react';
import { Appearance } from 'react-native';

import type { Db } from '@/shared/db/db';
import { getMeta, setMeta } from '@/shared/db/repo';
import { useDb } from '@/shared/db/hooks';

export type ThemePreference = 'system' | 'light' | 'dark';
export const THEME_KEY = 'theme';

export const THEME_LABEL: Record<ThemePreference, string> = {
  system: 'Як у системі',
  light: 'Світла',
  dark: 'Темна',
};

function apply(pref: ThemePreference) {
  // react-native-web has no setColorScheme: the web preview follows the system theme.
  Appearance.setColorScheme?.(pref === 'system' ? 'unspecified' : pref);
}

export async function loadThemePreference(db: Db): Promise<ThemePreference> {
  const value = await getMeta(db, THEME_KEY);
  return value === 'light' || value === 'dark' ? value : 'system';
}

/** Applies the saved choice once at start. */
export async function restoreTheme(db: Db): Promise<void> {
  apply(await loadThemePreference(db));
}

export function useThemePreference(): [ThemePreference, (pref: ThemePreference) => void] {
  const db = useDb();
  const [pref, setPref] = useState<ThemePreference>('system');
  useEffect(() => {
    loadThemePreference(db).then(setPref);
  }, [db]);
  const choose = useCallback(
    (next: ThemePreference) => {
      setPref(next);
      apply(next);
      setMeta(db, THEME_KEY, next);
    },
    [db],
  );
  return [pref, choose];
}
