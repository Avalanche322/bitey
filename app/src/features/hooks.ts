import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Db } from '@/db/db';
import { getVersion, subscribe } from '@/db/events';

export function useDb(): Db {
  return useSQLiteContext() as unknown as Db;
}

/** Runs a read and re-runs it after every local write or sync (and when deps change). */
export function useData<T>(read: (db: Db) => Promise<T>, deps: readonly unknown[]): T | undefined {
  const db = useDb();
  const version = useSyncExternalStore(subscribe, getVersion);
  const [data, setData] = useState<T>();
  useEffect(() => {
    let alive = true;
    read(db).then(
      (value) => alive && setData(value),
      (error) => console.warn('read failed', error),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, version, ...deps]);
  return data;
}
