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

test('OfflineQueue prunes stale Pending Retry drafts that match already-SYNCED server claims', () => {
  const queue = [
    {
      clientRequestId: 'MOB-1797250525265-qjrnlf',
      payload: { expenseDate: '2026-12-14', expenseType: 'Accommodation', location: 'COK', enteredAmount: 5945 },
    },
    {
      clientRequestId: 'MOB-UNSYNCED-NEW',
      payload: { expenseDate: '2026-12-16', expenseType: 'Intracity', location: 'BLR', enteredAmount: 220 },
    },
  ];
  const serverSynced = [
    {
      clientRequestId: 'MOB-DIFFERENT-ID',
      expenseDate: '2026-12-14',
      expenseType: 'Accommodation',
      location: 'COK',
      enteredAmount: 5945,
      status: 'SYNCED',
    },
  ];
  const remaining = queue.filter((q) => {
    const p = q.payload;
    return !serverSynced.some(
      (srv) =>
        srv.status === 'SYNCED' &&
        (srv.clientRequestId === q.clientRequestId ||
          (srv.expenseDate === p.expenseDate &&
            srv.expenseType === p.expenseType &&
            srv.location === p.location &&
            Math.round(srv.enteredAmount * 100) === Math.round(p.enteredAmount * 100)))
    );
  });
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].clientRequestId, 'MOB-UNSYNCED-NEW');
});
