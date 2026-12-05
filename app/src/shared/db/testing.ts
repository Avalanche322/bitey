/** Db adapter over Node's built-in SQLite, for unit tests only. */
import { DatabaseSync } from 'node:sqlite';

import type { Db, SqlValue } from './db';
import { migrate } from './schema';

export async function openTestDb(): Promise<Db & { close(): void }> {
  const sqlite = new DatabaseSync(':memory:');
  let depth = 0;
  const db = {
    async execAsync(sql: string) {
      sqlite.exec(sql);
    },
    async runAsync(sql: string, params: SqlValue[]) {
      return sqlite.prepare(sql).run(...params);
    },
    async getAllAsync<T>(sql: string, params: SqlValue[]) {
      return sqlite.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[]) {
      return (sqlite.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async withTransactionAsync(task: () => Promise<void>) {
      // Like expo-sqlite, a transaction cannot be opened inside another one.
      if (depth > 0) throw new Error('cannot start a transaction within a transaction');
      depth++;
      sqlite.exec('BEGIN');
      try {
        await task();
        sqlite.exec('COMMIT');
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close() {
      sqlite.close();
    },
  };
  await migrate(db);
  return db;
}
