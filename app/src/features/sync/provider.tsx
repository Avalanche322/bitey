/**
 * Runs sync on start, when the app returns to the foreground, a few seconds after local
 * changes, and on demand. Exposes status for the indicator on "Сьогодні" and Settings.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { ApiError, type Api } from '@/shared/api/client';
import { useAuth } from '@/features/auth/provider';
import { subscribe } from '@/shared/db/events';
import { countDirty, getMeta } from '@/shared/db/repo';
import { useDb } from '@/shared/db/hooks';

import { LAST_SYNC_KEY, syncNow, type SyncResult } from '@/shared/sync/engine';
import { strings } from '@/shared/i18n';

/**
 * signed_out: no valid session (never signed in, or it expired): changes wait locally.
 * local: the app is used without a server, there is nothing to sync with.
 */
export type SyncState = 'signed_out' | 'local' | 'idle' | 'syncing' | 'offline' | 'error';

interface SyncStatus {
  state: SyncState;
  lastSyncAt: string | null;
  pending: number;
  message: string | null;
  lastResult: SyncResult | null;
  api: Api | null; // null without a valid session
  syncNow(): Promise<void>;
}

const SyncContext = createContext<SyncStatus | null>(null);
const AFTER_WRITE_DELAY_MS = 3000;

export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const { api, status } = useAuth();
  const local = status === 'local';
  const [state, setState] = useState<SyncState>('signed_out');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SyncResult | null>(null);
  const apiRef = useRef<Api | null>(null);
  const localRef = useRef(false);

  const refreshCounters = useCallback(async () => {
    setPending(await countDirty(db));
    setLastSyncAt(await getMeta(db, LAST_SYNC_KEY));
  }, [db]);

  const run = useCallback(async () => {
    const current = apiRef.current;
    if (!current) {
      setState(localRef.current ? 'local' : 'signed_out');
      await refreshCounters();
      return;
    }
    setState('syncing');
    try {
      const result = await syncNow(db, current);
      setLastResult(result);
      setMessage(result.errors.length ? strings().settings.rejected(result.errors.length) : null);
      setState(result.errors.length ? 'error' : 'idle');
    } catch (e) {
      const status = e instanceof ApiError ? e.status : undefined;
      // 401: the auth provider has already dropped the session; the next render shows it.
      setState(status === null ? 'offline' : status === 401 ? 'signed_out' : 'error');
      setMessage(status === 401 ? null : (e as Error).message);
    } finally {
      await refreshCounters();
    }
  }, [db, refreshCounters]);

  // A new session (sign-in, app start) syncs right away.
  useEffect(() => {
    apiRef.current = api;
    localRef.current = local;
    run();
  }, [api, local, run]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => sub.remove();
  }, [run]);

  // After local writes: wait a little (several quick edits become one sync).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const dirty = await countDirty(db);
        setPending(dirty);
        if (dirty > 0 && apiRef.current) run();
      }, AFTER_WRITE_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [db, run]);

  const value = useMemo(
    () => ({ state, lastSyncAt, pending, message, lastResult, api, syncNow: run }),
    [state, lastSyncAt, pending, message, lastResult, api, run],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncStatus {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync outside SyncProvider');
  return ctx;
}
