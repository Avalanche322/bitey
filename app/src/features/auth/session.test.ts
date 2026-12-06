/** @jest-environment node */
import type { Api, AuthResponse } from '@/shared/api/client';
import { countDirty, getById, getMeta, list, save, setMeta } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';
import { CURSOR_KEY } from '@/shared/sync/engine';

import { loadAccount } from './account';
import { dropToken, endSession, isLocal, isOtherUser, startLocal, startSession } from './session';
import type { TokenStore } from './storage';

function memoryTokens(): TokenStore & { value: string | null } {
  const store = {
    value: null as string | null,
    get: async () => store.value,
    set: async (token: string) => void (store.value = token),
    clear: async () => void (store.value = null),
  };
  return store;
}

const olena: AuthResponse = { token: 't-olena', user: { id: 'u-1', username: 'olena', created_at: '2026-01-01T00:00:00Z' } };
const taras: AuthResponse = { token: 't-taras', user: { id: 'u-2', username: 'taras', created_at: '2026-01-01T00:00:00Z' } };

async function addProduct(db: Awaited<ReturnType<typeof openTestDb>>) {
  return save(db, 'products', {
    name: 'Вівсянка',
    original_name: null,
    kcal_100g: 370,
    protein_100g: 13,
    fat_100g: 7,
    carbs_100g: 60,
    fiber_100g: null,
    source: 'manual',
    barcode: null,
    off_code: null, source_url: null,
  });
}

it('signing in again as the same user keeps local data and unsynced changes', async () => {
  const db = await openTestDb();
  const tokens = memoryTokens();
  await startSession(db, tokens, olena);
  const p = await addProduct(db);
  await dropToken(tokens); // the server refused the session

  expect(tokens.value).toBeNull();
  expect(await loadAccount(db)).toEqual({ id: 'u-1', username: 'olena' }); // still knows whose data this is
  await startSession(db, tokens, { ...olena, token: 't-olena-2' });

  expect(tokens.value).toBe('t-olena-2');
  expect(await getById(db, 'products', p.id)).not.toBeNull();
  expect(await countDirty(db)).toBe(1);
});

it('another user starts from an empty phone', async () => {
  const db = await openTestDb();
  const tokens = memoryTokens();
  await startSession(db, tokens, olena);
  await addProduct(db);
  await setMeta(db, CURSOR_KEY, '42');

  await startSession(db, tokens, taras);

  expect(await list(db, 'products', { includeDeleted: true })).toEqual([]);
  expect(await getMeta(db, CURSOR_KEY)).toBeNull();
  expect(await loadAccount(db)).toEqual({ id: 'u-2', username: 'taras' });
  expect(tokens.value).toBe('t-taras');
});

it('logout tells the server, forgets the token and wipes the phone, even offline', async () => {
  const db = await openTestDb();
  const tokens = memoryTokens();
  await startSession(db, tokens, olena);
  await addProduct(db);
  await setMeta(db, CURSOR_KEY, '7');
  const logout = jest.fn().mockRejectedValue(new Error('offline'));

  await endSession(db, tokens, { logout } as unknown as Api);

  expect(logout).toHaveBeenCalled();
  expect(tokens.value).toBeNull();
  expect(await loadAccount(db)).toBeNull();
  expect(await countDirty(db)).toBe(0);
  expect(await getMeta(db, CURSOR_KEY)).toBeNull();
});

it('tells when a different account is about to sign in', () => {
  expect(isOtherUser(null, 'olena')).toBe(false);
  expect(isOtherUser('olena', ' Olena ')).toBe(false);
  expect(isOtherUser('olena', 'taras')).toBe(true);
});

it('without a server nothing is wiped, and connecting one later keeps what was logged', async () => {
  const db = await openTestDb();
  const tokens = memoryTokens();
  await startLocal(db);
  const p = await addProduct(db);
  expect(await isLocal(db)).toBe(true);

  await startSession(db, tokens, olena);

  expect(await isLocal(db)).toBe(false);
  expect(await getById(db, 'products', p.id)).not.toBeNull();
  expect(await countDirty(db)).toBe(1); // goes to the server with the first sync
});

it('theme and language survive logout', async () => {
  const db = await openTestDb();
  const tokens = memoryTokens();
  await startSession(db, tokens, olena);
  await setMeta(db, 'theme', 'dark');
  await setMeta(db, 'lang', 'en');

  await endSession(db, tokens, null);

  expect(await getMeta(db, 'theme')).toBe('dark');
  expect(await getMeta(db, 'lang')).toBe('en');
});
