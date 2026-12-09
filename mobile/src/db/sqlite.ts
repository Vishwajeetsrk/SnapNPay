import SQLite, { type SQLiteDatabase } from 'react-native-sqlite-storage';

SQLite.enablePromise(true);

const DB_NAME = 'snapnpay_offline_v2.db';

let dbPromise: Promise<SQLiteDatabase> | null = null;

export async function getLocalDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabase({ name: DB_NAME, location: 'default' });
      await db.executeSql(
        `CREATE TABLE IF NOT EXISTS kv_cache (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL,
          version TEXT DEFAULT '',
          updated_at TEXT NOT NULL
        );`
      );
      await db.executeSql(
        `CREATE TABLE IF NOT EXISTS submission_queue (
          client_request_id TEXT PRIMARY KEY NOT NULL,
          payload_json TEXT NOT NULL,
          attachments_json TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'QUEUED',
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );`
      );
      await db.executeSql(
        `CREATE TABLE IF NOT EXISTS drafts (
          draft_id TEXT PRIMARY KEY NOT NULL,
          step INTEGER NOT NULL DEFAULT 1,
          data_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );`
      );
      return db;
    })();
  }
  return dbPromise;
}

export async function sqliteSetCache(key: string, value: unknown, version = ''): Promise<void> {
  const db = await getLocalDb();
  const now = new Date().toISOString();
  await db.executeSql(
    `INSERT OR REPLACE INTO kv_cache (key, value, version, updated_at) VALUES (?, ?, ?, ?);`,
    [key, JSON.stringify(value), version, now]
  );
}

export async function sqliteGetCache<T>(key: string): Promise<{ value: T; version: string; updatedAt: string } | null> {
  try {
    const db = await getLocalDb();
    const [res] = await db.executeSql(`SELECT value, version, updated_at FROM kv_cache WHERE key = ? LIMIT 1;`, [key]);
    if (!res.rows.length) return null;
    const row = res.rows.item(0) as { value: string; version: string; updated_at: string };
    return {
      value: JSON.parse(row.value) as T,
      version: row.version || '',
      updatedAt: row.updated_at || '',
    };
  } catch {
    return null;
  }
}

export async function sqliteDeleteCacheByPrefix(prefix: string): Promise<void> {
  try {
    const db = await getLocalDb();
    await db.executeSql(`DELETE FROM kv_cache WHERE key LIKE ?;`, [`${prefix}%`]);
  } catch {
    // Non-fatal cache clear
  }
}
