/**
 * Open Food Facts for the screens: through our server (shared cache, «вже збережено» for all),
 * and straight from the phone when the server can't be reached (no Tailscale, server down, no
 * session). An answer from the server, even an error, is final; only a failed connection falls
 * back to OFF.
 */
import { Platform } from 'react-native';

import type { Db } from '@/shared/db/db';
import { list } from '@/shared/db/repo';
import { ApiError, type Api, type CatalogProduct, type CatalogSearchResponse } from './client';
import { OffBusy, offProduct, offSearch, OffUnavailable, type OffOptions } from './off';

/** Shown with results that came straight from OFF. */
export const DIRECT_NOTE = 'Сервер недоступний — пошук напряму в Open Food Facts';
const BOTH_DOWN = 'Немає зв’язку ні із сервером, ні з Open Food Facts';

// OFF asks apps to name themselves; browsers don't let a page set User-Agent.
const OFF_OPTIONS: OffOptions =
  Platform.OS === 'web' ? {} : { headers: { 'User-Agent': 'Bitey/1.0 (personal calorie tracker)' } };

/** The server could not be reached at all (as opposed to answering with an error). */
export function serverUnreachable(e: unknown): boolean {
  return e instanceof ApiError && e.status === null;
}

/** Marks the products already saved on this phone, as the server does for everyone's. */
async function withAdopted(db: Db, items: CatalogProduct[]): Promise<CatalogProduct[]> {
  if (!items.length) return items;
  const codes = items.map((p) => p.code);
  const saved = await list(db, 'products', { where: `off_code IN (${codes.map(() => '?').join(', ')})`, params: codes });
  const byCode = new Map(saved.map((p) => [p.off_code, p.id]));
  return items.map((p) => ({ ...p, adopted_product_id: byCode.get(p.code) ?? null }));
}

export interface CatalogResult extends CatalogSearchResponse {
  /** true: the server was out of reach and OFF was asked from the phone. */
  direct: boolean;
}

export async function searchCatalog(
  db: Db,
  api: Api | null,
  query: string,
  limit = 20,
  options: OffOptions = OFF_OPTIONS,
): Promise<CatalogResult> {
  if (api) {
    try {
      return { ...(await api.catalogSearch(query, limit)), direct: false };
    } catch (e) {
      if (!serverUnreachable(e)) throw e;
    }
  }
  try {
    const items = await withAdopted(db, await offSearch(query, limit, options));
    return { items, source: 'off', off_available: true, direct: true };
  } catch (e) {
    if (e instanceof OffBusy) throw e;
    if (e instanceof OffUnavailable) throw new Error(BOTH_DOWN);
    throw e;
  }
}

/** The product with this barcode; an ApiError with status 404 when OFF doesn't know it. */
export async function catalogByBarcode(
  db: Db,
  api: Api | null,
  code: string,
  options: OffOptions = OFF_OPTIONS,
): Promise<CatalogProduct> {
  if (api) {
    try {
      return await api.catalogBarcode(code);
    } catch (e) {
      if (!serverUnreachable(e)) throw e;
    }
  }
  let found: CatalogProduct | null;
  try {
    found = await offProduct(code, options);
  } catch (e) {
    if (e instanceof OffBusy) throw e;
    if (e instanceof OffUnavailable) throw new Error(BOTH_DOWN);
    throw e;
  }
  if (!found) throw new ApiError('Продукт не знайдено', 404);
  return (await withAdopted(db, [found]))[0];
}
