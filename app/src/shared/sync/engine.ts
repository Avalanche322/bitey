/**
 * Push local changes, then pull the server's (docs/adr/0002-offline-first-sync.md).
 * Safe to call any time: a second call while one runs just waits for the first.
 */
import type { Api, PushResponse } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { notifyChange } from '@/shared/db/events';
import { applyRemote, dirtyRows, getMeta, markPushed, setMeta } from '@/shared/db/repo';
import { SYNC_TABLES, type TableName } from '@/shared/domain/types';

export const PUSH_BATCH = 500;
export const CURSOR_KEY = 'sync_cursor';
export const LAST_SYNC_KEY = 'last_sync_at';

export interface SyncResult {
  pushed: number;
  rejected: number;
  pulled: number;
  errors: PushResponse['errors'];
}

async function pushAll(db: Db, api: Api, result: SyncResult) {
  const pending: { table: TableName; row: Record<string, unknown> }[] = [];
  for (const table of SYNC_TABLES) {
    for (const row of await dirtyRows(db, table, 100_000)) pending.push({ table, row: { ...row } });
  }

  for (let i = 0; i < pending.length; i += PUSH_BATCH) {
    const batch = pending.slice(i, i + PUSH_BATCH);
    const sentAt = new Map(batch.map((c) => [`${c.table}/${c.row.id}`, c.row.updated_at as string]));
    const resp = await api.push(batch);

    await db.withTransactionAsync(async () => {
      for (const a of resp.accepted) {
        await markPushed(db, a.table, a.id, sentAt.get(`${a.table}/${a.id}`)!, a.server_seq);
      }
      for (const r of resp.rejected) await applyRemote(db, r.table, r.row);
    });
    result.pushed += resp.accepted.length;
    result.rejected += resp.rejected.length;
    result.errors.push(...resp.errors);
  }
}

async function pullAll(db: Db, api: Api, result: SyncResult) {
  let cursor = Number((await getMeta(db, CURSOR_KEY)) ?? 0);
  for (;;) {
    const page = await api.pull(cursor);
    await db.withTransactionAsync(async () => {
      for (const c of page.changes) await applyRemote(db, c.table, c.row);
      await setMeta(db, CURSOR_KEY, String(page.cursor));
    });
    result.pulled += page.changes.length;
    cursor = page.cursor;
    if (!page.has_more) break;
  }
}

let running: Promise<SyncResult> | null = null;

export function syncNow(db: Db, api: Api): Promise<SyncResult> {
  running ??= (async () => {
    const result: SyncResult = { pushed: 0, rejected: 0, pulled: 0, errors: [] };
    try {
      await pushAll(db, api, result);
      await pullAll(db, api, result);
      await setMeta(db, LAST_SYNC_KEY, new Date().toISOString());
      return result;
    } finally {
      running = null;
      notifyChange();
    }
  })();
  return running;
}
