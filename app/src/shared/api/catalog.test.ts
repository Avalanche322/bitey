/** @jest-environment node */
import type { Db } from '@/shared/db/db';
import { save } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { catalogByBarcode, searchCatalog } from './catalog';
import { ApiError, type Api, type CatalogProduct } from './client';

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const hit = {
  code: '5900820000134',
  product_name: 'Mleko 2%',
  nutriments: { 'energy-kcal_100g': 50 },
};

/** OFF answering every request with `body`; counts the requests. */
function off(body: object) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => body };
  }) as unknown as typeof fetch;
  return { calls, options: { fetchImpl } };
}

const unreachable = () => Promise.reject(new ApiError('Сервер недоступний: Network request failed', null));
const fromServer = { items: [{ code: 'srv' } as CatalogProduct], source: 'cache' as const, off_available: true };

describe('searchCatalog', () => {
  it('asks the server when it answers', async () => {
    const o = off({ hits: [hit] });
    const api = { catalogSearch: async () => fromServer } as unknown as Api;
    const res = await searchCatalog(db, api, 'молоко', 20, o.options);
    expect(res).toMatchObject({ direct: false, items: [{ code: 'srv' }] });
    expect(o.calls).toEqual([]);
  });

  it('goes to Open Food Facts itself when the server is out of reach, and marks what is saved', async () => {
    const mine = await save(db, 'products', {
      name: 'Молоко', original_name: null, kcal_100g: 50, protein_100g: 3, fat_100g: 2, carbs_100g: 5,
      fiber_100g: null, source: 'off', barcode: null, off_code: '5900820000134', source_url: null,
    }); // prettier-ignore
    const o = off({ hits: [hit] });
    const api = { catalogSearch: unreachable } as unknown as Api;
    const res = await searchCatalog(db, api, 'mleko', 20, o.options);
    expect(res).toMatchObject({ direct: true, source: 'off' });
    expect(res.items).toEqual([expect.objectContaining({ code: '5900820000134', adopted_product_id: mine.id })]);
  });

  it('without a session too', async () => {
    const o = off({ hits: [hit] });
    expect((await searchCatalog(db, null, 'mleko', 20, o.options)).direct).toBe(true);
  });

  it('an error the server answered with is not hidden behind OFF', async () => {
    const o = off({ hits: [hit] });
    const api = { catalogSearch: () => Promise.reject(new ApiError('Too many requests', 429)) } as unknown as Api;
    await expect(searchCatalog(db, api, 'mleko', 20, o.options)).rejects.toThrow('Too many requests');
    expect(o.calls).toEqual([]);
  });
});

describe('catalogByBarcode', () => {
  it('reads OFF when the server is out of reach; unknown barcode is a 404', async () => {
    const api = { catalogBarcode: unreachable } as unknown as Api;
    expect((await catalogByBarcode(db, api, '5900820000134', off({ status: 1, product: hit }).options)).name).toBe('Mleko 2%');
    await expect(catalogByBarcode(db, api, '5900820000134', off({ status: 0 }).options)).rejects.toMatchObject({ status: 404 });
  });
});
