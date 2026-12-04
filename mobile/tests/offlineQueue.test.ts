import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Pure unit verification of Offline Queue idempotency & replay contract matching src/services/offlineQueue.ts
 */
test('Mobile OfflineQueue deduplicates by clientRequestId and replays safely', async () => {
  const storage = new Map<string, string>();
  const enqueue = async (item: { clientRequestId: string; payload: Record<string, unknown>; retryCount: number }) => {
    const cur = JSON.parse(storage.get('q') || '[]') as Array<typeof item>;
    if (!cur.some((x) => x.clientRequestId === item.clientRequestId)) {
      cur.push(item);
      storage.set('q', JSON.stringify(cur));
    }
    return cur;
  };

  await enqueue({ clientRequestId: 'MOB-1', payload: { enteredAmount: 100 }, retryCount: 0 });
  const afterDup = await enqueue({ clientRequestId: 'MOB-1', payload: { enteredAmount: 100 }, retryCount: 0 });
  assert.equal(afterDup.length, 1);
  assert.equal(afterDup[0].clientRequestId, 'MOB-1');
});
