/**
 * Generic access to synced tables. Local writes set updated_at and mark the row dirty;
 * rows from the server are applied with last-write-wins (applyRemote).
 */
import type { Draft, TableName, TableRows } from '@/shared/domain/types';

import { BOOLEAN_COLUMNS, COLUMNS, SYNC_COLUMNS } from './columns';
import type { Db, SqlValue } from './db';
import { notifyChange } from './events';
import { newId } from './ids';

type Row<T extends TableName> = TableRows[T];
type Raw = Record<string, unknown>;

const allColumns = (table: TableName) => [...SYNC_COLUMNS, ...COLUMNS[table]];

export function ms(timestamp: string): number {
  return Date.parse(timestamp);
}

/** ISO timestamp strictly after `previous`, so an edit always wins over the row it edits. */
export function nextTimestamp(previous: string | null | undefined, now: Date = new Date()): string {
  const prev = previous ? ms(previous) : -Infinity;
  return new Date(Math.max(now.getTime(), prev + 1)).toISOString();
}

function fromSql<T extends TableName>(table: T, raw: Raw): Row<T> {
  const row: Raw = {};
  for (const col of allColumns(table)) {
    const value = raw[col] ?? null;
    row[col] = BOOLEAN_COLUMNS.has(col) ? value === 1 || value === true : value;
  }
  return row as unknown as Row<T>;
}

function toSql(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value as SqlValue;
}

async function write(db: Db, table: TableName, row: Raw, dirty: boolean): Promise<void> {
  const cols = [...allColumns(table), 'dirty'];
  const values = [...allColumns(table).map((c) => toSql(row[c])), dirty ? 1 : 0];
  const updates = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
  await db.runAsync(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT (id) DO UPDATE SET ${updates.join(', ')}`,
    values,
  );
}

export async function getById<T extends TableName>(db: Db, table: T, id: string): Promise<Row<T> | null> {
  const raw = await db.getFirstAsync<Raw>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  return raw ? fromSql(table, raw) : null;
}

export interface ListOptions {
  where?: string;
  params?: SqlValue[];
  orderBy?: string;
  limit?: number;
  includeDeleted?: boolean;
}

export async function list<T extends TableName>(db: Db, table: T, opts: ListOptions = {}): Promise<Row<T>[]> {
  const conditions = [opts.includeDeleted ? null : 'deleted_at IS NULL', opts.where].filter(Boolean);
  const sql = [
    `SELECT * FROM ${table}`,
    conditions.length ? `WHERE ${conditions.map((c) => `(${c})`).join(' AND ')}` : '',
    opts.orderBy ? `ORDER BY ${opts.orderBy}` : '',
    opts.limit ? `LIMIT ${Math.floor(opts.limit)}` : '',
  ].join(' ');
  const rows = await db.getAllAsync<Raw>(sql, opts.params ?? []);
  return rows.map((r) => fromSql(table, r));
}

/** Insert or update from local input. Returns the stored row. Does not notify. */
async function saveQuiet<T extends TableName>(
  db: Db,
  table: T,
  draft: Draft<Row<T>> & { id?: string },
  now: Date,
): Promise<Row<T>> {
  const existing = draft.id ? await getById(db, table, draft.id) : null;
  const row = {
    ...(existing ?? {}),
    ...draft,
    id: draft.id ?? newId(),
    created_at: existing?.created_at ?? now.toISOString(),
    updated_at: nextTimestamp(existing?.updated_at, now),
    deleted_at: existing?.deleted_at ?? null,
    server_seq: existing?.server_seq ?? null,
  } as Raw;
  await write(db, table, row, true);
  return fromSql(table, row);
}

export async function save<T extends TableName>(
  db: Db,
  table: T,
  draft: Draft<Row<T>> & { id?: string },
  now: Date = new Date(),
): Promise<Row<T>> {
  const row = await saveQuiet(db, table, draft, now);
  notifyChange();
  return row;
}

export type Write = { [T in TableName]: { table: T; draft: Draft<Row<T>> & { id?: string } } }[TableName];

/** Several saves in one transaction (e.g. a product with its aliases and portions). */
export async function saveAll(db: Db, writes: readonly Write[], now: Date = new Date()): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const w of writes) await saveQuiet(db, w.table, w.draft as never, now);
  });
  notifyChange();
}

export async function softDelete(db: Db, table: TableName, ids: readonly string[], now = new Date()) {
  await db.withTransactionAsync(async () => {
    for (const id of ids) {
      const existing = await getById(db, table, id);
      if (!existing || existing.deleted_at) continue;
      const updated_at = nextTimestamp(existing.updated_at, now);
      await db.runAsync(`UPDATE ${table} SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [
        updated_at,
        updated_at,
        id,
      ]);
    }
  });
  notifyChange();
}

// ---------- sync internals ----------

export async function dirtyRows<T extends TableName>(db: Db, table: T, limit: number): Promise<Row<T>[]> {
  return list(db, table, { where: 'dirty = 1', includeDeleted: true, orderBy: 'updated_at', limit });
}

/** Clear the dirty flag, unless the row was edited again while the push was in flight. */
export async function markPushed(db: Db, table: TableName, id: string, updatedAt: string, serverSeq: number) {
  await db.runAsync(`UPDATE ${table} SET dirty = 0, server_seq = ? WHERE id = ? AND updated_at = ?`, [
    serverSeq,
    id,
    updatedAt,
  ]);
}

export type ApplyResult = 'inserted' | 'updated' | 'kept_local';

/** Last-write-wins: a newer unsynced local edit survives; otherwise the server row is taken. */
export async function applyRemote(db: Db, table: TableName, remote: Raw): Promise<ApplyResult> {
  const row: Raw = { ...remote };
  for (const col of ['created_at', 'updated_at', 'deleted_at']) {
    if (typeof row[col] === 'string') row[col] = new Date(row[col] as string).toISOString();
  }
  const local = await db.getFirstAsync<{ updated_at: string; dirty: number }>(
    `SELECT updated_at, dirty FROM ${table} WHERE id = ?`,
    [row.id as string],
  );
  if (local && local.dirty === 1 && ms(local.updated_at) > ms(row.updated_at as string)) {
    return 'kept_local';
  }
  await write(db, table, row, false);
  return local ? 'updated' : 'inserted';
}

export async function getMeta(db: Db, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(db: Db, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

export async function countDirty(db: Db): Promise<number> {
  const parts = Object.keys(COLUMNS).map((t) => `SELECT COUNT(*) AS n FROM ${t} WHERE dirty = 1`);
  const rows = await db.getAllAsync<{ n: number }>(parts.join(' UNION ALL '), []);
  return rows.reduce((acc, r) => acc + r.n, 0);
}

/** Device settings that are nobody's data and survive logout (e.g. the colour theme). */
export const DEVICE_META_KEYS: readonly string[] = ['theme'];

/**
 * Removes the user's data stored on the phone: all synced rows, the sync cursor and account.
 * Used on logout and when a different user signs in (docs/adr/0007-accounts-and-auth.md).
 */
export async function wipeLocalData(db: Db): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const table of Object.keys(COLUMNS)) await db.runAsync(`DELETE FROM ${table}`, []);
    const keep = DEVICE_META_KEYS.map(() => '?').join(', ');
    await db.runAsync(`DELETE FROM meta WHERE key NOT IN (${keep})`, [...DEVICE_META_KEYS]);
  });
}
