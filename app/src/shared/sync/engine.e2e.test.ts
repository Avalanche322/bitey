/**
 * @jest-environment node
 *
 * Against a real server with a disposable database (registration must be open):
 *   E2E_SERVER_URL=http://127.0.0.1:8001 npx jest engine.e2e
 */
import { request as httpRequest } from 'node:http';

import { createApi, type Api, type Fetch } from '@/shared/api/client';
import { entriesForDay, logItems, productFood } from '@/shared/db/queries';
import { countDirty, getById, save } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { syncNow } from './engine';

const url = process.env.E2E_SERVER_URL;
const maybe = url ? it : it.skip;

/** jest-expo replaces global fetch with a mock, so talk HTTP directly. */
const nodeFetch = ((input: string, init: RequestInit = {}) =>
  new Promise((resolve, reject) => {
    const req = httpRequest(
      input,
      { method: init.method ?? 'GET', headers: init.headers as Record<string, string> },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () =>
          resolve({
            ok: (res.statusCode ?? 0) < 400,
            status: res.statusCode,
            statusText: res.statusMessage,
            json: async () => JSON.parse(body),
          }),
        );
      },
    );
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  })) as unknown as Fetch;

async function signedIn(): Promise<Api> {
  const open = createApi({ baseUrl: url!, token: null }, nodeFetch);
  const username = `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const { token } = await open.register(username, 'e2e password 123');
  return createApi({ baseUrl: url!, token }, nodeFetch);
}

maybe('two devices of one user converge; another user sees none of it', async () => {
  const api = await signedIn();
  const stranger = await signedIn();
  const phone = await openTestDb();
  const ipad = await openTestDb();

  const p = await save(phone, 'products', {
    name: 'E2E вівсянка',
    original_name: null,
    kcal_100g: 370,
    protein_100g: 13,
    fat_100g: 7,
    carbs_100g: 60,
    fiber_100g: 10,
    source: 'manual',
    barcode: null,
    off_code: null, source_url: null,
    is_favorite: true,
  });
  await save(phone, 'product_aliases', { product_id: p.id, alias: 'геркулес' });
  await logItems(phone, [{ key: 'a', food: productFood(p), grams: 60 }], '2026-12-04', 'breakfast', 'manual');

  expect(await syncNow(phone, api)).toMatchObject({ pushed: 3, errors: [] });
  expect(await countDirty(phone)).toBe(0);

  await syncNow(ipad, api);
  expect((await getById(ipad, 'products', p.id))?.is_favorite).toBe(true);
  expect((await entriesForDay(ipad, '2026-12-04'))[0].kcal).toBe(222);

  // Edit on the second device, sync back.
  await save(ipad, 'products', { ...(await getById(ipad, 'products', p.id))!, name: 'Вівсянка E2E' });
  await syncNow(ipad, api);
  await syncNow(phone, api);
  expect((await getById(phone, 'products', p.id))?.name).toBe('Вівсянка E2E');
  expect(await countDirty(phone)).toBe(0);

  // Someone else's phone: pulls nothing, and cannot overwrite the row by its id.
  const other = await openTestDb();
  expect(await syncNow(other, stranger)).toMatchObject({ pulled: 0 });
  await save(other, 'products', { ...(await getById(phone, 'products', p.id))!, name: 'Чуже' });
  const result = await syncNow(other, stranger);
  expect(result.errors).toEqual([{ table: 'products', id: p.id, detail: 'id is already used by another row' }]);
  await syncNow(phone, api);
  expect((await getById(phone, 'products', p.id))?.name).toBe('Вівсянка E2E');

  other.close();
  phone.close();
  ipad.close();
});
