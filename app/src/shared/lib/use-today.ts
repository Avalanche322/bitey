/**
 * Today's local day that keeps up with the clock. iOS keeps an app in memory for days, so a
 * day read once at start went stale overnight: it is read again when the app comes back to
 * the screen and at midnight while it stays open.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { localDay } from '@/shared/domain/dates';

/** Milliseconds from `now` to just past the next local midnight. */
export function untilMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  return next.getTime() - now.getTime();
}

export function useToday(): string {
  const [today, setToday] = useState(() => localDay());

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setToday(localDay());
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setToday(localDay()), untilMidnight());
    return () => clearTimeout(timer);
  }, [today]);

  return today;
}
