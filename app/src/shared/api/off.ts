/**
 * Open Food Facts straight from the phone, for when our server can't be reached. The same
 * requests and the same mapping as the server's (server/app/modules/catalog/off/): name
 * search through Search-a-licious, barcodes through the v2 product API. Without the server
 * there is no shared cache, so each search is a request to OFF. The rules (fields, tables,
 * limits) are the server's own file, contracts/off/rules.json, and both sides pass the same
 * examples (docs/adr/0012-off-on-the-phone.md).
 */
import rules from '../../../../contracts/off/rules.json';
import type { CatalogProduct } from './client';
import { strings } from '@/shared/i18n';

const SEARCH_URL = 'https://search.openfoodfacts.org/search';
const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product';
const SEARCH_FIELDS = rules.search_fields.join(',');
const PRODUCT_FIELDS = rules.product_fields.join(',');
const TIMEOUT_MS = 10_000;
const { min_query_length: MIN_QUERY_LENGTH, enough_hits: ENOUGH_HITS, min_latin_length: MIN_LATIN_LENGTH } = rules.search;

/** OFF could not be asked: network, rate limit, server error or a bad answer. */
export class OffUnavailable extends Error {}

/** Our own limit on requests to OFF, the same as the server's: wait a little. */
export class OffBusy extends OffUnavailable {}

/**
 * Requests per minute, refilled evenly (server: app/core/ratelimit.py). OFF allows about 10
 * searches a minute; a burst of typing must not get the phone blocked.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(
    private readonly perMinute: number,
    private readonly clock: () => number = Date.now,
  ) {
    this.tokens = perMinute;
    this.last = clock();
  }
  tryAcquire(): boolean {
    const now = this.clock();
    this.tokens = Math.min(this.perMinute, this.tokens + ((now - this.last) / 60_000) * this.perMinute);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

const searchBucket = new TokenBucket(rules.limits_per_minute.search);
const productBucket = new TokenBucket(rules.limits_per_minute.product);

type Raw = Record<string, unknown>;
export type Fetch = typeof fetch;

// ---- mapping (server: off/mapper.py) ----

const COUNTRY_RANK: Record<string, number> = rules.country_rank;
const EU = new Set(rules.eu_countries);

/** 0 = Poland, 1 = Ukraine, 2 = other EU, 3 = elsewhere / unknown. */
export function countryRank(countries: readonly string[]): number {
  return Math.min(rules.other_rank, ...countries.map((c) => COUNTRY_RANK[c] ?? (EU.has(c) ? rules.eu_rank : rules.other_rank)));
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function brand(value: unknown): string | null {
  // Search-a-licious returns ["xx:Łowicz"], the product API returns "Mlekpol, Łaciate".
  if (Array.isArray(value)) {
    const names = value.filter((v): v is string => typeof v === 'string').map((v) => v.split(':').pop() ?? '');
    return text(names.filter(Boolean).join(', '));
  }
  return text(value);
}

function countries(raw: Raw): string[] {
  let value = raw.countries_tags || raw.countries || [];
  if (typeof value === 'string') value = value.split(',').map((c) => c.trim());
  return Array.isArray(value) ? value.filter((c): c is string => typeof c === 'string' && !!c) : [];
}

/** A catalog product, or null if it can't be used (no code, name or energy value). */
export function toCatalogProduct(raw: Raw): CatalogProduct | null {
  const code = text(raw.code);
  const n = (raw.nutriments && typeof raw.nutriments === 'object' ? raw.nutriments : {}) as Raw;
  let kcal = num(n['energy-kcal_100g']);
  if (kcal === null) {
    const kj = num(n['energy-kj_100g']);
    kcal = kj === null ? null : Math.round((kj / rules.kj_per_kcal) * 10) / 10;
  }
  const namePl = text(raw.product_name_pl);
  const nameUk = text(raw.product_name_uk);
  const nameEn = text(raw.product_name_en);
  const name = text(raw.product_name) ?? namePl ?? nameUk ?? nameEn;
  if (!code || !name || kcal === null) return null;
  const where = countries(raw);
  return {
    code,
    name,
    name_pl: namePl,
    name_uk: nameUk,
    name_en: nameEn,
    brand: brand(raw.brands),
    countries: where,
    country_rank: countryRank(where),
    kcal_100g: kcal,
    protein_100g: num(n.proteins_100g) ?? 0,
    fat_100g: num(n.fat_100g) ?? 0,
    carbs_100g: num(n.carbohydrates_100g) ?? 0,
    fiber_100g: num(n.fiber_100g),
    nutrition_per: raw.nutrition_data_per === '100ml' ? '100ml' : '100g',
    image_url: text(raw.image_front_small_url),
    adopted_product_id: null,
  };
}

// ---- Latin spellings (server: off/translit.py) ----

const { inside: INSIDE, word_start: WORD_START, apostrophes: APOSTROPHES, g_letter: G, g_as: G_AS } = rules.latin as {
  inside: Record<string, string>;
  word_start: Record<string, string>;
  apostrophes: string;
  g_letter: string;
  g_as: string;
};
const CYRILLIC = new RegExp(rules.latin.cyrillic, 'i');

/** «бульдак» → «buldak». `h = 'g'` spells г as g, as brands often do («гауда» → «gauda»). */
export function toLatin(phrase: string, h = 'h'): string {
  let out = '';
  let inWord = false;
  for (const ch of phrase.toLowerCase()) {
    if (ch in INSIDE) {
      if (ch === G) out += h;
      else if (!inWord && ch in WORD_START) out += WORD_START[ch];
      else out += INSIDE[ch];
      inWord = inWord || !APOSTROPHES.includes(ch);
    } else {
      out += ch;
      inWord = /[\p{L}\p{N}]/u.test(ch);
    }
  }
  return out;
}

export function latinVariants(phrase: string): string[] {
  if (!CYRILLIC.test(phrase)) return [];
  const variants = [toLatin(phrase)];
  if (phrase.toLowerCase().includes(G)) variants.push(toLatin(phrase, G_AS));
  return variants;
}

// ---- requests (server: off/client.py) ----

const LUCENE_SPECIAL = new RegExp(rules.lucene_special, 'g');
const BARCODE = new RegExp(rules.barcode_pattern);

/** Plain words only: Lucene operators and wildcards out (OFF rejects free wildcards). */
export function toSearchWords(phrase: string): string {
  return phrase.replace(LUCENE_SPECIAL, ' ').split(/\s+/).filter(Boolean).join(' ');
}

async function getJson(fetchImpl: Fetch, url: string, headers: Record<string, string>, notFoundOk = false): Promise<Raw> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let resp: Response;
  try {
    resp = await fetchImpl(url, { headers, signal: controller.signal });
  } catch (e) {
    throw new OffUnavailable((e as Error).message);
  } finally {
    clearTimeout(timer);
  }
  if (notFoundOk && resp.status === 404) return { status: 0 };
  if (!resp.ok) throw new OffUnavailable(`HTTP ${resp.status}`);
  try {
    return (await resp.json()) as Raw;
  } catch {
    throw new OffUnavailable('invalid JSON from OFF');
  }
}

export interface OffOptions {
  fetchImpl?: Fetch;
  /** Extra headers; on the phone a User-Agent, as OFF asks of apps. */
  headers?: Record<string, string>;
}

async function searchOnce(words: string, limit: number, o: OffOptions): Promise<CatalogProduct[]> {
  if (!searchBucket.tryAcquire()) throw new OffBusy(strings().catalog.offBusy);
  const params = new URLSearchParams({ q: words, langs: rules.search_langs, page_size: String(limit), fields: SEARCH_FIELDS });
  const data = await getJson(o.fetchImpl ?? fetch, `${SEARCH_URL}?${params}`, o.headers ?? {});
  if (!Array.isArray(data.hits)) throw new OffUnavailable('unexpected search response');
  return (data.hits as Raw[]).map(toCatalogProduct).filter((p): p is CatalogProduct => p !== null);
}

/**
 * Products of all countries in OFF's order. A Cyrillic query that finds little is also searched
 * in Latin letters («бульдак» → «buldak»); its own hits come first.
 */
export async function offSearch(phrase: string, limit = 20, o: OffOptions = {}): Promise<CatalogProduct[]> {
  const query = toSearchWords(phrase).toLowerCase();
  if (query.length < MIN_QUERY_LENGTH) return [];
  const latin = query.length >= MIN_LATIN_LENGTH ? latinVariants(query) : [];
  const found: CatalogProduct[] = [];
  for (const [i, q] of [query, ...latin].entries()) {
    if (i > 0 && found.length >= ENOUGH_HITS) break;
    const seen = new Set(found.map((p) => p.code));
    found.push(...(await searchOnce(q, limit, o)).filter((p) => !seen.has(p.code)));
  }
  return found.slice(0, limit);
}

/** The product with this barcode, or null if OFF doesn't know it. */
export async function offProduct(code: string, o: OffOptions = {}): Promise<CatalogProduct | null> {
  if (!BARCODE.test(code)) return null;
  if (!productBucket.tryAcquire()) throw new OffBusy(strings().catalog.offBusy);
  const params = new URLSearchParams({ fields: PRODUCT_FIELDS });
  const data = await getJson(o.fetchImpl ?? fetch, `${PRODUCT_URL}/${code}?${params}`, o.headers ?? {}, true);
  if (data.status !== 1 || !data.product || typeof data.product !== 'object') return null;
  return toCatalogProduct(data.product as Raw);
}
