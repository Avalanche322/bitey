/** @jest-environment node */
import type { Api, PullResponse, PushResponse, SyncChange } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { entriesForDay, logItems, productFood } from '@/shared/db/queries';
import { countDirty, getById, getMeta, list, save, softDelete } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { CURSOR_KEY, syncNow } from './engine';

/** In-memory stand-in for the server's sync rules (server/app/services/sync.py). */
function fakeServer() {
  const rows = new Map<string, { table: string; row: Record<string, unknown> }>();
  let seq = 0;
  const failIds = new Set<string>();
  const api = {
    async push(changes: SyncChange[]): Promise<PushResponse> {
      const resp: PushResponse = { accepted: [], rejected: [], errors: [] };
      for (const { table, row } of changes) {
        const id = row.id as string;
        if (failIds.has(id)) {
          resp.errors.push({ table, id, detail: 'Constraint violation' });
          continue;
        }
        const key = `${table}/${id}`;
        const cur = rows.get(key);
        const t = Date.parse(row.updated_at as string);
        if (cur && t < Date.parse(cur.row.updated_at as string)) {
          resp.rejected.push({ table, row: cur.row });
          continue;
        }
        if (!cur || t > Date.parse(cur.row.updated_at as string)) {
          rows.set(key, { table, row: { ...row, server_seq: ++seq } });
        }
        resp.accepted.push({ table, id, server_seq: rows.get(key)!.row.server_seq as number });
      }
      return resp;
    },
    async pull(since: number, limit = 500): Promise<PullResponse> {
      const all = [...rows.values()]
        .filter((r) => (r.row.server_seq as number) > since)
        .sort((a, b) => (a.row.server_seq as number) - (b.row.server_seq as number));
      const page = all.slice(0, limit);
      return {
        changes: page as SyncChange[],
        cursor: page.length ? (page[page.length - 1].row.server_seq as number) : since,
        has_more: all.length > limit,
      };
    },
  };
  return { api: api as unknown as Api, rows, failIds };
}

const oats = {
  name: 'Вівсянка',
  original_name: null,
  kcal_100g: 370,
  protein_100g: 13,
  fat_100g: 7,
  carbs_100g: 60,
  fiber_100g: null,
  source: 'manual' as const,
  barcode: null,
  off_code: null, source_url: null,
  is_favorite: false,
};

let phone: Db & { close(): void };
let ipad: Db & { close(): void };
beforeEach(async () => {
  phone = await openTestDb();
  ipad = await openTestDb();
});
afterEach(() => {
  phone.close();
  ipad.close();
});

it('pushes local changes and another device pulls them', async () => {
  const server = fakeServer();
  const p = await save(phone, 'products', oats);
  await save(phone, 'portions', { product_id: p.id, recipe_id: null, name: 'Порція', grams: 60 });

  const result = await syncNow(phone, server.api);
  expect(result).toMatchObject({ pushed: 2, rejected: 0, errors: [] });
  expect(await countDirty(phone)).toBe(0);
  expect((await getById(phone, 'products', p.id))?.server_seq).toBe(1);

  await syncNow(ipad, server.api);
  expect((await list(ipad, 'portions'))[0]).toMatchObject({ name: 'Порція', grams: 60 });
  expect(await getMeta(ipad, CURSOR_KEY)).toBe('2');
});

it('repeated sync sends nothing new', async () => {
  const server = fakeServer();
  await save(phone, 'products', oats);
  await syncNow(phone, server.api);
  expect(await syncNow(phone, server.api)).toMatchObject({ pushed: 0, pulled: 0 });
});

it('the later edit wins across devices', async () => {
  const server = fakeServer();
  const p = await save(phone, 'products', oats);
  await syncNow(phone, server.api);
  await syncNow(ipad, server.api);

  await save(ipad, 'products', { ...oats, id: p.id, name: 'Старіша правка' }, new Date(Date.now() + 1000));
  await save(phone, 'products', { ...oats, id: p.id, name: 'Новіша правка' }, new Date(Date.now() + 2000));
  await syncNow(phone, server.api);

  const result = await syncNow(ipad, server.api);
  expect(result.rejected).toBe(1); // server already had the newer edit
  expect((await getById(ipad, 'products', p.id))?.name).toBe('Новіша правка');
  expect(await countDirty(ipad)).toBe(0);
});

it('deletes propagate', async () => {
  const server = fakeServer();
  const p = await save(phone, 'products', oats);
  await syncNow(phone, server.api);
  await syncNow(ipad, server.api);

  await softDelete(phone, 'products', [p.id]);
  await syncNow(phone, server.api);
  await syncNow(ipad, server.api);
  expect(await list(ipad, 'products')).toEqual([]);
});

it('rows the server refuses stay dirty and are reported', async () => {
  const server = fakeServer();
  const ok = await save(phone, 'products', oats);
  const bad = await save(phone, 'products', { ...oats, name: 'Bad' });
  server.failIds.add(bad.id);

  const result = await syncNow(phone, server.api);
  expect(result.pushed).toBe(1);
  expect(result.errors).toEqual([{ table: 'products', id: bad.id, detail: 'Constraint violation' }]);
  expect(await countDirty(phone)).toBe(1);
  expect((await getById(phone, 'products', ok.id))?.server_seq).not.toBeNull();
});

it('pulls in pages', async () => {
  const server = fakeServer();
  for (let i = 0; i < 1203; i++) await save(phone, 'products', { ...oats, name: `P${i}` });
  expect((await syncNow(phone, server.api)).pushed).toBe(1203); // 3 push batches

  const result = await syncNow(ipad, server.api);
  expect(result.pulled).toBe(1203); // 3 pull pages
  expect(await list(ipad, 'products')).toHaveLength(1203);
});

it('log entries keep their snapshot through sync', async () => {
  const server = fakeServer();
  const p = await save(phone, 'products', oats);
  await logItems(phone, [{ key: 'k', food: productFood(p), grams: 50 }], '2026-12-04', 'lunch', 'manual');
  await syncNow(phone, server.api);
  await syncNow(ipad, server.api);
  expect((await entriesForDay(ipad, '2026-12-04'))[0]).toMatchObject({ kcal: 185, meal: 'lunch' });
});
