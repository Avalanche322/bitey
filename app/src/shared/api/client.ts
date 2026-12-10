/**
 * Typed client for the home server (server/app/api). Everything except /health, register and
 * login needs the session token (docs/adr/0007-accounts-and-auth.md).
 */
import { File } from 'expo-file-system';

import type { TableName } from '@/shared/domain/types';

import type { components } from './schema';
import { language, strings } from '@/shared/i18n';

export interface ServerConfig {
  baseUrl: string; // e.g. https://vivobook-server.<tailnet>.ts.net
  token: string | null; // null: signed out (only health, register and login work)
  /** Called when the server refuses the token: the session expired or was revoked. */
  onUnauthorized?: () => void;
}

/** Server schemas, generated from its OpenAPI by `just api-types` (never edited by hand). */
type Schemas = components['schemas'];

/** Who is signed in. Only these two are kept on the phone (features/auth/account.ts). */
export type Account = Pick<Schemas['UserRead'], 'id' | 'username'>;

export type AuthResponse = Schemas['AuthResponse'];

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null, // null: network failure or timeout
  ) {
    super(message);
  }
}

export type SyncChange = Schemas['SyncChange'];

/** The server's synced tables are the app's (fails to compile when one side adds a table). */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const SYNC_TABLES_MATCH: Same<SyncChange['table'], TableName> = true;

export type PushResponse = Schemas['PushResponse'];

export type PullResponse = Schemas['PullResponse'];

/**
 * A product of the Open Food Facts catalog. Without the server's `fetched_at` (when it cached
 * the product): products read from OFF straight on the phone (off.ts) have none, and nothing
 * shows it.
 */
export type CatalogProduct = Omit<Schemas['CatalogProductRead'], 'fetched_at'>;

export type CatalogSearchResponse = Omit<Schemas['CatalogSearchResponse'], 'items'> & { items: CatalogProduct[] };

/** One food of a phrase, as the server's LLM split it (server/app/ai/llm.py). */
export type ParsedItem = Schemas['ParsedItemRead'];

export type Fetch = typeof fetch;

/** A value per 100 g read from one web page (docs/adr/0010-web-search.md). */
export type WebFind = Schemas['WebFind'];

export type WebSearchResponse = Schemas['WebSearchResponse'];

export type ActResponse = Schemas['ActResponse'];

export type WebSearchError = NonNullable<WebSearchResponse['error']>;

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
      throw new ApiError(strings().catalog.serverUnreachable((e as Error).message), null);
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
    health: () => request<Schemas['Health']>('/health'),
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
    /**
     * What a chat message asks for, decided by the server's LLM: log food, change or remove a
     * logged food (named in `target`), create a product or a dish. Fails with 503 or a timeout.
     */
    /** What a chat message asks for; `entries`: the names of the day's entries it may change. */
    act: (text: string, entries: string[]) =>
      request<ActResponse>('/api/v1/act', { method: 'POST', body: JSON.stringify({ text, entries }) }, PARSE_TIMEOUT_MS),
    /** Speech to text, heard in the app's language. `uri` is a local recording (m4a). */
    transcribe: (uri: string) => {
      const body = new FormData();
      // Expo's fetch takes a Blob-like file; React Native's {uri, name, type} part is rejected.
      body.append('audio', new File(uri), 'speech.m4a');
      body.append('language', language());
      return request<Schemas['TranscribeResponse']>('/api/v1/transcribe', { method: 'POST', body }, AI_TIMEOUT_MS);
    },
  };
}

export type Api = ReturnType<typeof createApi>;
