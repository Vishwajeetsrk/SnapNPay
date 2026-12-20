const CONFIRMED_SERVER_STATUSES = new Set([
  'SYNCED',
  'SYNCED_NOTIFICATION_FAILED',
  'NEEDS_JUSTIFICATION',
]);

export interface ServerSubmissionReference {
  clientRequestId?: string;
  status?: string;
}

export function hasConfirmedServerSubmission(
  clientRequestId: string,
  records: readonly ServerSubmissionReference[]
): boolean {
  if (!clientRequestId) return false;
  return records.some(
    (record) =>
      record.clientRequestId === clientRequestId &&
      CONFIRMED_SERVER_STATUSES.has(String(record.status || '').trim().toUpperCase())
  );
}
