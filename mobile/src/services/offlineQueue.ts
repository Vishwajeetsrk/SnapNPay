import NetInfo from '@react-native-community/netinfo';
import { getLocalDb, sqliteGetCache, sqliteSetCache } from '../db/sqlite';

export type OfflineSyncState = 'DRAFT' | 'QUEUED' | 'UPLOADING' | 'RETRYABLE' | 'SYNCED';

export interface LocalAttachmentDraft {
  id: string;
  kind: 'BILL' | 'GPAY' | 'COMMENT';
  filename: string;
  mimeType: string;
  fileSize: number;
  localUri: string;
  base64Content?: string;
}

export interface QueuedExpenseSubmission {
  clientRequestId: string;
  payload: Record<string, unknown>;
  attachments: LocalAttachmentDraft[];
  syncStatus: OfflineSyncState;
  retryCount: number;
  lastError?: string;
  createdAt: string;
  updatedAt?: string;
}

const ACTIVE_DRAFT_KEY = 'expense_active_draft';

export async function loadOfflineQueue(): Promise<QueuedExpenseSubmission[]> {
  try {
    const db = await getLocalDb();
    const [res] = await db.executeSql(
      `SELECT client_request_id, payload_json, attachments_json, sync_status, retry_count, last_error, created_at, updated_at
       FROM submission_queue ORDER BY created_at ASC;`
    );
    const items: QueuedExpenseSubmission[] = [];
    for (let i = 0; i < res.rows.length; i += 1) {
      const row = res.rows.item(i) as {
        client_request_id: string;
        payload_json: string;
        attachments_json: string;
        sync_status: OfflineSyncState;
        retry_count: number;
        last_error: string;
        created_at: string;
        updated_at: string;
      };
      items.push({
        clientRequestId: row.client_request_id,
        payload: JSON.parse(row.payload_json) as Record<string, unknown>,
        attachments: JSON.parse(row.attachments_json || '[]') as LocalAttachmentDraft[],
        syncStatus: row.sync_status || 'QUEUED',
        retryCount: Number(row.retry_count || 0),
        lastError: row.last_error || undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function enqueueOfflineSubmission(item: QueuedExpenseSubmission): Promise<QueuedExpenseSubmission[]> {
  const db = await getLocalDb();
  const now = new Date().toISOString();
  await db.executeSql(
    `INSERT OR IGNORE INTO submission_queue
      (client_request_id, payload_json, attachments_json, sync_status, retry_count, last_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      item.clientRequestId,
      JSON.stringify(item.payload),
      JSON.stringify(item.attachments || []),
      item.syncStatus || 'QUEUED',
      item.retryCount || 0,
      item.lastError || '',
      item.createdAt || now,
      now,
    ]
  );
  return loadOfflineQueue();
}

export async function removeQueuedSubmission(clientRequestId: string): Promise<void> {
  const db = await getLocalDb();
  await db.executeSql(`DELETE FROM submission_queue WHERE client_request_id = ?;`, [clientRequestId]);
}

let flushLock = false;

export async function flushOfflineQueue(
  uploadFileFn: (att: LocalAttachmentDraft, clientRequestId: string) => Promise<{ driveFileId: string; driveUrl: string }>,
  submitFn: (payload: Record<string, unknown>) => Promise<unknown>
): Promise<{ synced: number; remaining: number }> {
  if (flushLock) {
    const q = await loadOfflineQueue();
    return { synced: 0, remaining: q.length };
  }
  flushLock = true;
  try {
    const db = await getLocalDb();
    const cur = await loadOfflineQueue();
    if (!cur.length) return { synced: 0, remaining: 0 };

    let synced = 0;
    for (const item of cur) {
      try {
        await db.executeSql(`UPDATE submission_queue SET sync_status = ?, updated_at = ? WHERE client_request_id = ?;`, [
          'UPLOADING',
          new Date().toISOString(),
          item.clientRequestId,
        ]);

        const payload: Record<string, unknown> = { ...item.payload, clientRequestId: item.clientRequestId };
        const uploadedBillIds: string[] = [];
        const uploadedBillUrls: string[] = [];
        const uploadedGpayIds: string[] = [];
        const uploadedGpayUrls: string[] = [];

        for (const att of item.attachments || []) {
          const uploaded = await uploadFileFn(att, item.clientRequestId);
          if (att.kind === 'GPAY') {
            uploadedGpayIds.push(uploaded.driveFileId);
            uploadedGpayUrls.push(uploaded.driveUrl);
          } else {
            uploadedBillIds.push(uploaded.driveFileId);
            uploadedBillUrls.push(uploaded.driveUrl);
          }
        }

        if (uploadedBillIds.length) {
          payload.driveFileId = uploadedBillIds.join('\n');
          payload.driveUrl = uploadedBillUrls.join('\n');
        }
        if (uploadedGpayIds.length) {
          payload.gpayFileId = uploadedGpayIds.join('\n');
          payload.gpayUrl = uploadedGpayUrls.join('\n');
        }

        await submitFn(payload);
        await removeQueuedSubmission(item.clientRequestId);
        synced += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await db.executeSql(
          `UPDATE submission_queue SET sync_status = ?, retry_count = ?, last_error = ?, updated_at = ? WHERE client_request_id = ?;`,
          ['RETRYABLE', item.retryCount + 1, msg, new Date().toISOString(), item.clientRequestId]
        );
      }
    }

    const left = await loadOfflineQueue();
    return { synced, remaining: left.length };
  } finally {
    flushLock = false;
  }
}

export async function saveFormDraft(draft: Record<string, unknown>, step = 1): Promise<void> {
  const db = await getLocalDb();
  await db.executeSql(
    `INSERT OR REPLACE INTO drafts (draft_id, step, data_json, updated_at) VALUES (?, ?, ?, ?);`,
    [ACTIVE_DRAFT_KEY, step, JSON.stringify(draft), new Date().toISOString()]
  );
}

export async function loadFormDraft(): Promise<{ step: number; data: Record<string, unknown> } | null> {
  try {
    const db = await getLocalDb();
    const [res] = await db.executeSql(`SELECT step, data_json FROM drafts WHERE draft_id = ? LIMIT 1;`, [ACTIVE_DRAFT_KEY]);
    if (!res.rows.length) return null;
    const row = res.rows.item(0) as { step: number; data_json: string };
    return {
      step: Number(row.step || 1),
      data: JSON.parse(row.data_json) as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}

export async function clearFormDraft(): Promise<void> {
  try {
    const db = await getLocalDb();
    await db.executeSql(`DELETE FROM drafts WHERE draft_id = ?;`, [ACTIVE_DRAFT_KEY]);
  } catch {
    // Non-fatal
  }
}

export async function cacheBootstrapConfig(data: unknown, version = ''): Promise<void> {
  await sqliteSetCache('bootstrap', data, version);
}

export async function loadCachedBootstrapConfig<T>(): Promise<{ value: T; version: string; updatedAt: string } | null> {
  return sqliteGetCache<T>('bootstrap');
}

export async function cacheDashboardData(data: unknown): Promise<void> {
  await sqliteSetCache('dashboard', data);
}

export async function loadCachedDashboardData<T>(): Promise<T | null> {
  const res = await sqliteGetCache<T>('dashboard');
  return res ? res.value : null;
}

export function startAutoSyncMonitor(onReconnect: () => Promise<void>): () => void {
  let wasOffline = false;
  const unsub = NetInfo.addEventListener((state) => {
    const online = Boolean(state.isConnected && state.isInternetReachable !== false);
    if (online && wasOffline) {
      void onReconnect();
    }
    wasOffline = !online;
  });
  return () => unsub();
}
