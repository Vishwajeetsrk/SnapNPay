import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY = 'snapnpay_offline_queue_v1';
const DRAFT_KEY = 'snapnpay_draft_v1';

export interface QueuedExpenseSubmission {
  clientRequestId: string;
  payload: Record<string, unknown>;
  createdAt: string;
  retryCount: number;
  lastError?: string;
}

export async function loadOfflineQueue(): Promise<QueuedExpenseSubmission[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as QueuedExpenseSubmission[];
  } catch {
    return [];
  }
}

export async function enqueueOfflineSubmission(item: QueuedExpenseSubmission): Promise<QueuedExpenseSubmission[]> {
  const cur = await loadOfflineQueue();
  if (!cur.some((x) => x.clientRequestId === item.clientRequestId)) {
    cur.push(item);
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(cur));
  }
  return cur;
}

export async function flushOfflineQueue(
  submitFn: (payload: Record<string, unknown>) => Promise<unknown>
): Promise<{ synced: number; remaining: number }> {
  const cur = await loadOfflineQueue();
  if (!cur.length) return { synced: 0, remaining: 0 };
  const remaining: QueuedExpenseSubmission[] = [];
  let synced = 0;

  for (const item of cur) {
    try {
      await submitFn(item.payload);
      synced += 1;
    } catch (err) {
      remaining.push({
        ...item,
        retryCount: item.retryCount + 1,
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { synced, remaining: remaining.length };
}

export async function saveFormDraft(draft: Record<string, string>): Promise<void> {
  await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export async function loadFormDraft(): Promise<Record<string, string> | null> {
  const raw = await AsyncStorage.getItem(DRAFT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return null;
  }
}

export async function clearFormDraft(): Promise<void> {
  await AsyncStorage.removeItem(DRAFT_KEY);
}
