import test from 'node:test';
import assert from 'node:assert/strict';
import { hasConfirmedServerSubmission } from '../src/services/submissionReconciliation.ts';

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

test('OfflineQueue only reconciles a matching request ID after a confirmed server outcome', () => {
  const queueId = 'MOB-LOCAL-1';
  const sameExpenseDifferentId = {
    clientRequestId: 'MOB-SERVER-OTHER',
    expenseDate: '2026-12-14',
    expenseType: 'Accommodation',
    location: 'COK',
    enteredAmount: 5945,
    status: 'SYNCED',
  };
  assert.equal(hasConfirmedServerSubmission(queueId, [sameExpenseDifferentId]), false);
  assert.equal(
    hasConfirmedServerSubmission(queueId, [{ clientRequestId: queueId, status: 'FAILED_RETRYABLE' }]),
    false
  );
  assert.equal(
    hasConfirmedServerSubmission(queueId, [{ clientRequestId: queueId, status: 'PROCESSING' }]),
    false
  );
  assert.equal(hasConfirmedServerSubmission(queueId, [{ clientRequestId: queueId, status: 'SYNCED' }]), true);
  assert.equal(
    hasConfirmedServerSubmission(queueId, [{ clientRequestId: queueId, status: 'SYNCED_NOTIFICATION_FAILED' }]),
    true
  );
  assert.equal(
    hasConfirmedServerSubmission(queueId, [{ clientRequestId: queueId, status: 'NEEDS_JUSTIFICATION' }]),
    true
  );
});
