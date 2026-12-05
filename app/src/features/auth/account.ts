/** Who is signed in, kept in the local DB next to that user's data (wiped with it). */
import type { Account } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { getMeta, setMeta } from '@/shared/db/repo';

export const ACCOUNT_KEY = 'account';

export async function loadAccount(db: Db): Promise<Account | null> {
  const raw = await getMeta(db, ACCOUNT_KEY);
  return raw ? (JSON.parse(raw) as Account) : null;
}

export async function saveAccount(db: Db, account: Account): Promise<void> {
  await setMeta(db, ACCOUNT_KEY, JSON.stringify({ id: account.id, username: account.username }));
}
