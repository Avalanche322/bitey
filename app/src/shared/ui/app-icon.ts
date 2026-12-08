/**
 * Which app icon is on the home screen, shared by the picker in Settings and the logo in the
 * header, so the logo wears the same hat. iOS keeps the choice; this only mirrors it.
 */
import { getAppIconName, setAlternateAppIcon, supportsAlternateIcons } from 'expo-alternate-app-icons';
import { useSyncExternalStore } from 'react';

export type AppIconName = 'NewYear' | null;

export const canChangeIcon = supportsAlternateIcons;

const read = (): AppIconName => (supportsAlternateIcons ? (getAppIconName() as AppIconName) : null);

let current: AppIconName = read();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppIcon(): AppIconName {
  return useSyncExternalStore(subscribe, () => current);
}

export async function chooseAppIcon(name: AppIconName): Promise<void> {
  if (name === current) return;
  try {
    await setAlternateAppIcon(name);
  } finally {
    current = read();
    listeners.forEach((l) => l());
  }
}
