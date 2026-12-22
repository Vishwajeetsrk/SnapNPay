import NetInfo from '@react-native-community/netinfo';
import { getLocalDb, sqliteGetCache, sqliteSetCache } from '../db/sqlite';
import type { SubmissionLocalState, SubmissionServerState } from './submissionState';
import { hasConfirmedServerSubmission } from './submissionReconciliation';

export type OfflineSyncState =
  | 'DRAFT'
  | 'SAVED_OFFLINE'
  | 'QUEUED'
  | 'UPLOADING'
  | 'PROCESSING'
  | 'RETRYABLE'
  | 'FAILED'
  | 'SYNCED';

export interface LocalAttachmentDraft {
  id: string;
  kind: 'BILL' | 'GPAY' | 'COMMENT';
  filename: string;
  mimeType: string;
  fileSize: number;
  localUri: string;
  base64Content?: string;
  driveFileId?: string;
  driveUrl?: string;
}

export interface QueuedExpenseSubmission {
  clientRequestId: string;
  payload: Record<string, unknown>;
  attachments: LocalAttachmentDraft[];
  syncStatus: OfflineSyncState;
  localState?: SubmissionLocalState;
  serverState?: SubmissionServerState;
  retryCount: number;
  lastErrorCode?: string;
  lastError?: string;
  createdAt: string;
  updatedAt?: string;
}

const ACTIVE_DRAFT_KEY = 'expense_active_draft';

export async function isDeviceOnlineNow(): Promise<boolean> {
  try {
    const net = await NetInfo.fetch();
    return Boolean(net.isConnected && net.isInternetReachable !== false);
  } catch {
    return true;
  }
}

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
        syncStatus: row.sync_status || 'SAVED_OFFLINE',
        localState: 'SAVED_ON_DEVICE',
        serverState:
          row.sync_status === 'UPLOADING'
            ? 'UPLOADING'
            : row.sync_status === 'PROCESSING'
              ? 'PROCESSING'
              : row.sync_status === 'FAILED' || row.sync_status === 'RETRYABLE'
                ? 'FAILED'
                : 'NOT_SUBMITTED',
        retryCount: Number(row.retry_count || 0),
        lastErrorCode: row.last_error ? 'SNP-SUBMIT-001' : undefined,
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

function semanticQueueSignature(payload: Record<string, unknown>, attachments: LocalAttachmentDraft[] = []): string {
  const amtPaise = Math.round(Number(payload.enteredAmount || 0) * 100);
  const attSig = attachments.map((a) => `${a.kind}:${a.filename}:${a.fileSize}`).join('|');
  return [
    String(payload.expenseDate || '').trim(),
    String(payload.expenseType || '').trim().toLowerCase(),
    String(payload.location || '').trim().toLowerCase(),
    String(amtPaise),
    String(payload.expenseDetails || '').trim().toLowerCase(),
    attSig,
  ].join('::');
}

export async function enqueueOfflineSubmission(item: QueuedExpenseSubmission): Promise<QueuedExpenseSubmission[]> {
  const db = await getLocalDb();
  const existing = await loadOfflineQueue();
  const nextSig = semanticQueueSignature(item.payload || {}, item.attachments || []);
  for (const old of existing) {
    if (old.clientRequestId !== item.clientRequestId) {
      const oldSig = semanticQueueSignature(old.payload || {}, old.attachments || []);
      if (oldSig === nextSig) {
        await db.executeSql(`DELETE FROM submission_queue WHERE client_request_id = ?;`, [old.clientRequestId]);
      }
    }
  }
  const now = new Date().toISOString();
  await db.executeSql(
    `INSERT OR REPLACE INTO submission_queue
      (client_request_id, payload_json, attachments_json, sync_status, retry_count, last_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      item.clientRequestId,
      JSON.stringify(item.payload),
      JSON.stringify(item.attachments || []),
      item.syncStatus || 'SAVED_OFFLINE',
      item.retryCount || 0,
      item.lastError || '',
      item.createdAt || now,
      now,
    ]
  );
  return loadOfflineQueue();
}

export async function updateQueuedSubmissionState(
  clientRequestId: string,
  patch: {
    syncStatus: OfflineSyncState;
    payload?: Record<string, unknown>;
    attachments?: LocalAttachmentDraft[];
    retryCount?: number;
    lastError?: string;
  }
): Promise<void> {
  const db = await getLocalDb();
  const cur = await loadOfflineQueue();
  const existing = cur.find((x) => x.clientRequestId === clientRequestId);
  if (!existing) return;
  const now = new Date().toISOString();
  await db.executeSql(
    `UPDATE submission_queue
     SET payload_json = ?, attachments_json = ?, sync_status = ?, retry_count = ?, last_error = ?, updated_at = ?
     WHERE client_request_id = ?;`,
    [
      JSON.stringify(patch.payload ?? existing.payload),
      JSON.stringify(patch.attachments ?? existing.attachments),
      patch.syncStatus,
      patch.retryCount ?? existing.retryCount,
      patch.lastError ?? existing.lastError ?? '',
      now,
      clientRequestId,
    ]
  );
}

export async function removeQueuedSubmission(clientRequestId: string): Promise<void> {
  const db = await getLocalDb();
  await db.executeSql(`DELETE FROM submission_queue WHERE client_request_id = ?;`, [clientRequestId]);
}

export async function reconcileOfflineQueueWithRecords(
  records: Array<{
    clientRequestId?: string;
    expenseDate?: string;
    expenseType?: string;
    location?: string;
    enteredAmount?: number;
    status?: string;
  }>
): Promise<number> {
  if (!Array.isArray(records) || !records.length) return 0;
  try {
    const cur = await loadOfflineQueue();
    if (!cur.length) return 0;
    let pruned = 0;
    const db = await getLocalDb();
    for (const qItem of cur) {
      if (hasConfirmedServerSubmission(qItem.clientRequestId, records)) {
        await db.executeSql(`DELETE FROM submission_queue WHERE client_request_id = ?;`, [qItem.clientRequestId]);
        pruned += 1;
      }
    }
    return pruned;
  } catch {
    return 0;
  }
}

let flushLock = false;

export async function flushOfflineQueue(
  uploadFileFn: (att: LocalAttachmentDraft, clientRequestId: string) => Promise<{ driveFileId: string; driveUrl: string }>,
  submitFn: (payload: Record<string, unknown>) => Promise<{ record?: { reimbursementId?: string } } | unknown>
): Promise<{ synced: number; remaining: number; syncedIds: string[] }> {
  if (flushLock) {
    const q = await loadOfflineQueue();
    return { synced: 0, remaining: q.length, syncedIds: [] };
  }
  const online = await isDeviceOnlineNow();
  if (!online) {
    const q = await loadOfflineQueue();
    return { synced: 0, remaining: q.length, syncedIds: [] };
  }
  flushLock = true;
  try {
    const db = await getLocalDb();
    const cur = await loadOfflineQueue();
    if (!cur.length) return { synced: 0, remaining: 0, syncedIds: [] };

    let synced = 0;
    const syncedIds: string[] = [];
    for (const item of cur) {
      try {
        await db.executeSql(`UPDATE submission_queue SET sync_status = ?, updated_at = ? WHERE client_request_id = ?;`, [
          'UPLOADING',
          new Date().toISOString(),
          item.clientRequestId,
        ]);

        const payload: Record<string, unknown> = { ...item.payload, clientRequestId: item.clientRequestId };
        const attachments = item.attachments || [];
        const uploadedBillIds: string[] = [];
        const uploadedBillUrls: string[] = [];
        const uploadedGpayIds: string[] = [];
        const uploadedGpayUrls: string[] = [];
        const uploadedCommentIds: string[] = [];
        const uploadedCommentUrls: string[] = [];

        // Upload attachments with bounded 2-wide concurrency instead of slow serial requests.
        const attResults: Array<{ att: LocalAttachmentDraft; uploaded: { driveFileId: string; driveUrl: string } }> = new Array(
          attachments.length
        );
        let nextAttIdx = 0;
        const workerCount = Math.min(2, Math.max(1, attachments.length));
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (nextAttIdx < attachments.length) {
              const i = nextAttIdx++;
              const att = attachments[i];
              const uploaded =
                att.driveFileId && att.driveUrl
                  ? { driveFileId: att.driveFileId, driveUrl: att.driveUrl }
                  : await uploadFileFn(att, item.clientRequestId);
              att.driveFileId = uploaded.driveFileId;
              att.driveUrl = uploaded.driveUrl;
              attResults[i] = { att, uploaded };
              try {
                await db.executeSql(
                  `UPDATE submission_queue SET attachments_json = ?, updated_at = ? WHERE client_request_id = ?;`,
                  [JSON.stringify(attachments), new Date().toISOString(), item.clientRequestId]
                );
              } catch {
                // Ignore transient SQLite lock while persisting attachment progress
              }
            }
          })
        );
        for (const { att, uploaded } of attResults) {
          if (att.kind === 'GPAY') {
            uploadedGpayIds.push(uploaded.driveFileId);
            uploadedGpayUrls.push(uploaded.driveUrl);
          } else if (att.kind === 'COMMENT') {
            uploadedCommentIds.push(uploaded.driveFileId);
            uploadedCommentUrls.push(uploaded.driveUrl);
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
        if (uploadedCommentIds.length) {
          payload.commentFileId = uploadedCommentIds[0];
          payload.commentUrl = uploadedCommentUrls[0];
        }

        await db.executeSql(
          `UPDATE submission_queue SET payload_json = ?, attachments_json = ?, sync_status = ?, updated_at = ? WHERE client_request_id = ?;`,
          [JSON.stringify(payload), JSON.stringify(item.attachments || []), 'PROCESSING', new Date().toISOString(), item.clientRequestId]
        );

        const res = (await submitFn(payload)) as { record?: { reimbursementId?: string } } | undefined;
        await removeQueuedSubmission(item.clientRequestId);
        synced += 1;
        if (res?.record?.reimbursementId) syncedIds.push(res.record.reimbursementId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await db.executeSql(
          `UPDATE submission_queue SET attachments_json = ?, sync_status = ?, retry_count = ?, last_error = ?, updated_at = ? WHERE client_request_id = ?;`,
          [JSON.stringify(item.attachments || []), 'FAILED', item.retryCount + 1, msg, new Date().toISOString(), item.clientRequestId]
        );
      }
    }

    const left = await loadOfflineQueue();
    return { synced, remaining: left.length, syncedIds };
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

export async function cacheRecordsData(data: unknown): Promise<void> {
  await sqliteSetCache('records_list', data);
}

export async function loadCachedRecordsData<T>(): Promise<T | null> {
  const res = await sqliteGetCache<T>('records_list');
  return res ? res.value : null;
}

export async function isAutoSyncEnabled(): Promise<boolean> {
  try {
    const res = await sqliteGetCache<{ enabled?: boolean }>('auto_sync_enabled');
    if (res && typeof res.value?.enabled === 'boolean') return res.value.enabled;
  } catch {
    // Default ON
  }
  return true;
}

export async function setAutoSyncEnabled(enabled: boolean): Promise<void> {
  await sqliteSetCache('auto_sync_enabled', { enabled: Boolean(enabled) });
}

export function startAutoSyncMonitor(onSyncTrigger: () => Promise<void>): () => void {
  let lastOnlineState: boolean | null = null;
  void isDeviceOnlineNow().then((online) => {
    lastOnlineState = online;
    if (online) {
      void onSyncTrigger();
    }
  });
  const unsub = NetInfo.addEventListener((state) => {
    const online = Boolean(state.isConnected && state.isInternetReachable !== false);
    if (online && lastOnlineState !== true) {
      void onSyncTrigger();
    }
    lastOnlineState = online;
  });
  return () => unsub();
}
