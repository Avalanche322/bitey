/**
 * Typed client for the home server (server/app/api). Everything except /health, register and
 * login needs the session token (docs/adr/0007-accounts-and-auth.md).
 */
import { File } from 'expo-file-system';

import type { TableName } from '@/shared/domain/types';

export interface ServerConfig {
  baseUrl: string; // e.g. https://vivobook-server.<tailnet>.ts.net
  token: string | null; // null: signed out (only health, register and login work)
  /** Called when the server refuses the token: the session expired or was revoked. */
  onUnauthorized?: () => void;
}

export interface Account {
  id: string;
  username: string;
}

export interface AuthResponse {
  token: string;
  user: Account;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null, // null: network failure or timeout
  ) {
    super(message);
  }
}

export interface SyncChange {
  table: TableName;
  row: Record<string, unknown>;
}

export interface PushResponse {
  accepted: { table: TableName; id: string; server_seq: number }[];
  rejected: SyncChange[];
  errors: { table: TableName; id: string | null; detail: string }[];
}

export interface PullResponse {
  changes: SyncChange[];
  cursor: number;
  has_more: boolean;
}

export interface CatalogProduct {
  code: string;
  name: string;
  name_pl: string | null;
  name_uk: string | null;
  name_en: string | null;
  brand: string | null;
  countries: string[];
  country_rank: number;
  kcal_100g: number;
  protein_100g: number;
  fat_100g: number;
  carbs_100g: number;
  fiber_100g: number | null;
  nutrition_per: '100g' | '100ml';
  image_url: string | null;
  adopted_product_id: string | null;
}

export interface CatalogSearchResponse {
  items: CatalogProduct[];
  source: 'off' | 'cache';
  off_available: boolean;
}

/** One food of a phrase, as the server's LLM split it (server/app/ai/llm.py). */
export interface ParsedItem {
  food: string;
  qty: number | null;
  unit: 'g' | 'kg' | 'ml' | 'l' | 'pcs' | 'portion' | null;
  portion: string | null;
  /** The model's estimate of one piece or portion in grams; absent from older servers. */
  grams_each?: number | null;
}

export type Fetch = typeof fetch;

/** A value per 100 g read from one web page (docs/adr/0010-web-search.md). */
export interface WebFind {
  url: string;
  site: string;
  title: string;
  name: string | null;
  brand: string | null;
  per: '100g' | '100ml';
  kcal_100g: number;
  protein_100g: number;
  fat_100g: number;
  carbs_100g: number;
  fiber_100g: number | null;
  method: 'jsonld' | 'llm';
}

export type WebSearchError = 'too_many' | 'search_unavailable' | 'model_unavailable' | 'timeout';

export interface WebSearchResponse {
  items: WebFind[];
  source: 'web' | 'cache';
  error: WebSearchError | null;
}

const TIMEOUT_MS = 15_000;
/** Reading pages and the model's work take up to ~1 min the first time. */
export const WEB_TIMEOUT_MS = 90_000;
/** The models run on the server's CPU: a phrase takes ~15 s, speech ~5 s. */
export const AI_TIMEOUT_MS = 45_000;
/** A long phrase takes the CPU-only model up to a minute or more; the app waits for it. */
export const PARSE_TIMEOUT_MS = 200_000;

export function createApi(config: ServerConfig, fetchImpl: Fetch = fetch) {
  const base = config.baseUrl.replace(/\/+$/, '');

  async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // fetch sets the multipart boundary itself for FormData.
    const json = !(init.body instanceof FormData);
    let resp: Response;
    try {
      resp = await fetchImpl(`${base}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
          ...(json ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers ?? {}),
        },
      });
    } catch (e) {
      throw new ApiError(`Сервер недоступний: ${(e as Error).message}`, null);
    } finally {
      clearTimeout(timer);
    }
    if (!resp.ok) {
      let detail = resp.statusText;
      try {
        const body = await resp.json();
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail ?? body);
      } catch {
        // not JSON
      }
      if (resp.status === 401 && config.token) config.onUnauthorized?.();
      throw new ApiError(detail || `HTTP ${resp.status}`, resp.status);
    }
    if (resp.status === 204) return undefined as T;
    return (await resp.json()) as T;
  }

  return {
    health: () => request<{ status: string; database: string }>('/health'),
    register: (username: string, password: string, deviceName?: string) =>
      request<AuthResponse>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username, password, device_name: deviceName }),
      }),
    login: (username: string, password: string, deviceName?: string) =>
      request<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password, device_name: deviceName }),
      }),
    me: () => request<Account>('/api/v1/auth/me'),
    logout: () => request<void>('/api/v1/auth/logout', { method: 'POST' }),
    push: (changes: SyncChange[]) =>
      request<PushResponse>('/api/v1/sync/push', { method: 'POST', body: JSON.stringify({ changes }) }),
    pull: (since: number, limit = 500) => request<PullResponse>(`/api/v1/sync/pull?since=${since}&limit=${limit}`),
    catalogSearch: (q: string, limit = 20) =>
      request<CatalogSearchResponse>(`/api/v1/catalog/search?q=${encodeURIComponent(q)}&limit=${limit}`),
    catalogBarcode: (code: string) => request<CatalogProduct>(`/api/v1/catalog/barcode/${encodeURIComponent(code)}`),
    /** «Шукати в інтернеті» by a name or a barcode. Nothing is saved: the user checks a find first. */
    webSearch: (what: { q: string } | { barcode: string }) =>
      request<WebSearchResponse>('/api/v1/catalog/web', { method: 'POST', body: JSON.stringify(what) }, WEB_TIMEOUT_MS),
    /** Split a phrase into foods with the server's LLM. Fails with 503 or a timeout. */
    parse: (text: string) =>
      request<{ items: ParsedItem[] }>('/api/v1/parse', { method: 'POST', body: JSON.stringify({ text }) }, PARSE_TIMEOUT_MS),
    /** Speech to text. `uri` is a local recording (m4a). */
    transcribe: (uri: string) => {
      const body = new FormData();
      // Expo's fetch takes a Blob-like file; React Native's {uri, name, type} part is rejected.
      body.append('audio', new File(uri), 'speech.m4a');
      return request<{ text: string }>('/api/v1/transcribe', { method: 'POST', body }, AI_TIMEOUT_MS);
    },
  };
}

export type Api = ReturnType<typeof createApi>;
