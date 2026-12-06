/**
 * Sign-in, sign-out and an expired session, independent of React so they can be unit-tested
 * (docs/adr/0007-accounts-and-auth.md).
 */
import type { Api, AuthResponse } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { notifyChange } from '@/shared/db/events';
import { getMeta, setMeta, wipeLocalData } from '@/shared/db/repo';
import { syncNow } from '@/shared/sync/engine';

import { loadAccount, saveAccount } from './account';
import type { TokenStore } from './storage';

export type SignInMode = 'login' | 'register';

/**
 * Without a server: the phone is the only place the data lives. No account, no sync; phrases
 * are parsed on the phone and Open Food Facts is asked directly. A server can be connected
 * later: signing in then uploads everything logged so far to that account.
 */
export const LOCAL_KEY = 'local_mode';

export async function startLocal(db: Db): Promise<void> {
  await setMeta(db, LOCAL_KEY, '1');
  notifyChange();
}

export async function isLocal(db: Db): Promise<boolean> {
  return (await getMeta(db, LOCAL_KEY)) === '1';
}

/**
 * Stores a fresh session. The local DB holds one user's data: if someone else signed in on
 * this phone before, their data is removed first (the caller warns about unsynced changes).
 * Data logged without a server stays and is pushed by the first sync.
 */
export async function startSession(db: Db, tokens: TokenStore, resp: AuthResponse): Promise<void> {
  const previous = await loadAccount(db);
  if (previous && previous.id !== resp.user.id) await wipeLocalData(db);
  await setMeta(db, LOCAL_KEY, ''); // data logged without a server now syncs to this account
  await saveAccount(db, resp.user);
  await tokens.set(resp.token);
  notifyChange();
}

/**
 * First sync right after sign-in, so an existing account sees its data on the main screen
 * at once. Never throws: being offline here is fine, sync retries later.
 */
export async function firstSync(db: Db, api: Api): Promise<void> {
  try {
    await syncNow(db, api);
  } catch {
    return;
  }
  notifyChange();
}

/** Logout: the server forgets the session (best effort), the phone forgets everything. */
export async function endSession(db: Db, tokens: TokenStore, api: Api | null): Promise<void> {
  await api?.logout().catch(() => undefined); // offline: the session just expires on the server
  await tokens.clear();
  await wipeLocalData(db);
  notifyChange();
}

/** The server refused the token: keep the data and unsynced changes, ask to sign in again. */
export async function dropToken(tokens: TokenStore): Promise<void> {
  await tokens.clear();
}

/** A different username than the one whose data is on the phone. */
export function isOtherUser(signedInAs: string | null | undefined, username: string): boolean {
  return !!signedInAs && signedInAs !== username.trim().toLowerCase();
}
