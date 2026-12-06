/**
 * Who is signed in. `expired` means the server refused the saved session: the app keeps
 * working offline with the local data and asks to sign in again (docs/adr/0007).
 * `local` means the user chose to use the app without a server (session.ts, LOCAL_KEY).
 */
import Constants from 'expo-constants';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { createApi, type Account, type Api } from '@/shared/api/client';
import { useDb } from '@/shared/db/hooks';

import { loadAccount } from './account';
import { dropToken, endSession, firstSync, isLocal, startLocal, startSession, type SignInMode } from './session';
import { deviceTokenStore, SERVER_URL } from './storage';
import { strings } from '@/shared/i18n';

export type AuthStatus = 'loading' | 'signed_out' | 'signed_in' | 'expired' | 'local';

interface AuthState {
  status: AuthStatus;
  account: Account | null;
  /** Client with the session token; null when there is no valid session. */
  api: Api | null;
  signIn(mode: SignInMode, username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Use the app without a server: no account, no sync, everything stays on the phone. */
  goWithoutServer(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const tokens = deviceTokenStore();

export function AuthProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [account, setAccount] = useState<Account | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [saved, savedToken, local] = await Promise.all([loadAccount(db), tokens.get(), isLocal(db)]);
      setAccount(saved);
      setToken(savedToken);
      setStatus(saved ? (savedToken ? 'signed_in' : 'expired') : local ? 'local' : 'signed_out');
    })();
  }, [db]);

  /** The server refused `refused`. A late 401 for an older session must not end a newer one. */
  const expire = useCallback(async (refused: string) => {
    if ((await tokens.get()) !== refused) return;
    await dropToken(tokens);
    setToken(null);
    setStatus('expired');
  }, []);

  const api = useMemo(
    () => (token ? createApi({ baseUrl: SERVER_URL, token, onUnauthorized: () => expire(token) }) : null),
    [token, expire],
  );

  const signIn = useCallback(
    async (mode: SignInMode, username: string, password: string) => {
      if (!SERVER_URL) throw new Error(strings().login.noServerUrl);
      const open = createApi({ baseUrl: SERVER_URL, token: null });
      const device = Constants.deviceName ?? undefined; // shown in the server's session list
      const resp = await (mode === 'login' ? open.login : open.register)(username, password, device);
      await startSession(db, tokens, resp);
      await firstSync(db, createApi({ baseUrl: SERVER_URL, token: resp.token }));
      setToken(resp.token);
      setAccount(resp.user);
      setStatus('signed_in');
    },
    [db],
  );

  const signOut = useCallback(async () => {
    await endSession(db, tokens, api);
    setToken(null);
    setAccount(null);
    setStatus('signed_out');
  }, [db, api]);

  const goWithoutServer = useCallback(async () => {
    await startLocal(db);
    setStatus('local');
  }, [db]);

  const value = useMemo(
    () => ({ status, account, api, signIn, signOut, goWithoutServer }),
    [status, account, api, signIn, signOut, goWithoutServer],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
