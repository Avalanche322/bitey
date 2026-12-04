/**
 * Sign-in, sign-out and an expired session, independent of React so they can be unit-tested
 * (docs/adr/0007-accounts-and-auth.md).
 */
import type { Api, AuthResponse } from '@/api/client';
import type { Db } from '@/db/db';
import { notifyChange } from '@/db/events';
import { setMeta, wipeLocalData } from '@/db/repo';
import { profile } from '@/db/queries';
import { ONBOARDED_KEY } from '@/features/onboarding';
import { syncNow } from '@/sync/engine';

import { loadAccount, saveAccount } from './account';
import type { TokenStore } from './storage';

export type SignInMode = 'login' | 'register';

/**
 * Stores a fresh session. The local DB holds one user's data: if someone else signed in on
 * this phone before, their data is removed first (the caller warns about unsynced changes).
 */
export async function startSession(db: Db, tokens: TokenStore, resp: AuthResponse): Promise<void> {
  const previous = await loadAccount(db);
  if (previous && previous.id !== resp.user.id) await wipeLocalData(db);
  await saveAccount(db, resp.user);
  await tokens.set(resp.token);
  notifyChange();
}

/**
 * First sync right after sign-in, so an existing account gets its data back before the
 * profile step. If a profile came from the server, the onboarding is not shown again.
 * Never throws: being offline here is fine, sync retries later.
 */
export async function firstSync(db: Db, api: Api): Promise<void> {
  try {
    await syncNow(db, api);
  } catch {
    return;
  }
  if (await profile(db)) await setMeta(db, ONBOARDED_KEY, new Date().toISOString());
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
