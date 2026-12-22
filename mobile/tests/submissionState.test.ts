import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFailureOutcome,
  buildOfflineOutcome,
  buildOnlineSuccessOutcome,
  formatEmailDeliveryMessage,
  getSubmitButtonConfig,
  getTimelineStepsForLocalQueueItem,
  humanizeSyncError,
} from '../src/services/submissionState.ts';

test('SubmissionState Case A/B/C/E: Online success, Offline save, Failure recovery, and Double-tap lock', () => {
  // Double-tap button disable during active stages
  for (const activePhase of ['VALIDATING', 'SAVING', 'UPLOADING', 'SYNCING', 'RETRYING'] as const) {
    const cfg = getSubmitButtonConfig(activePhase);
    assert.equal(cfg.disabled, true, `${activePhase} must disable Submit button`);
  }
  assert.equal(getSubmitButtonConfig('READY').label, 'Submit');
  assert.equal(getSubmitButtonConfig('READY').disabled, false);
  assert.equal(getSubmitButtonConfig('OFFLINE').label, 'Save Offline');
  assert.equal(getSubmitButtonConfig('OFFLINE').disabled, false);
  assert.equal(getSubmitButtonConfig('FAILED').label, 'Retry Submission');
  assert.equal(getSubmitButtonConfig('FAILED').disabled, false);

  // Online confirmation uses server reimbursementId and truthful email message
  const onlineOk = buildOnlineSuccessOutcome({
    reimbursementId: 'RNP-20261214-ABCD1234',
    serverStatus: 'SYNCED',
    targetRow: 42,
    emailNotificationStatus: 'SENT',
  });
  assert.equal(onlineOk.kind, 'ONLINE_SUCCESS');
  assert.equal(onlineOk.reimbursementId, 'RNP-20261214-ABCD1234');
  assert.equal(onlineOk.emailMessage, 'An email notification was sent.');

  const onlineSkippedEmail = buildOnlineSuccessOutcome({
    reimbursementId: 'RNP-20261214-ABCD9999',
    serverStatus: 'SYNCED',
    emailNotificationStatus: 'SKIPPED',
  });
  assert.equal(onlineSkippedEmail.emailMessage, '');

  // Offline confirmation explicitly avoids claiming submission succeeded
  const offline = buildOfflineOutcome('MOB-1797234624892-123456');
  assert.equal(offline.kind, 'SAVED_OFFLINE');
  assert.equal(offline.title, 'Saved Offline');
  assert.equal(offline.statusLabel, 'Waiting for connection');
  assert.match(offline.message, /hasn't been submitted to the finance system yet/i);
  assert.doesNotMatch(offline.message, /email alert/i);

  // Failure confirmation retains clientRequestId & displays SNP-SUBMIT-001 recovery text
  const failed = buildFailureOutcome('MOB-1797234624892-123456', 'HTTP 503');
  assert.equal(failed.kind, 'SUBMISSION_FAILED');
  assert.equal(failed.title, 'Saved on this device');
  assert.equal(failed.errorCode, 'SNP-SUBMIT-001');
  assert.match(failed.impact, /safe on this device/i);
  assert.match(failed.whatYouCanDo, /will not create a duplicate/i);

  // Truthful email messages
  assert.equal(formatEmailDeliveryMessage('SENT'), 'An email notification was sent.');
  assert.match(formatEmailDeliveryMessage('FAILED'), /could not be sent/i);
  assert.match(formatEmailDeliveryMessage('QUEUED'), /will be sent/i);
  assert.equal(formatEmailDeliveryMessage('SKIPPED'), '');

  // Plain-English error translation for employees
  assert.match(humanizeSyncError('Upstream workspace sync error.'), /Sheet tab or Drive folder/i);
  assert.match(humanizeSyncError('SAFE_WRITE_BLOCKED: row 4 summary'), /Summary\/Total/i);
  assert.match(humanizeSyncError('SNP-DRIVE-FOLDER-001 missing'), /Drive bills folder/i);
  assert.match(humanizeSyncError('504 Gateway Timeout'), /took too long/i);

  // Submission status timelines
  assert.deepEqual(getTimelineStepsForLocalQueueItem('SAVED_OFFLINE'), ['Saved Offline', 'Waiting for connection']);
  assert.deepEqual(getTimelineStepsForLocalQueueItem('UPLOADING'), ['Saved Offline', 'Queued', 'Uploading']);
  assert.deepEqual(getTimelineStepsForLocalQueueItem('FAILED'), ['Saved Offline', 'Retry Needed']);
  assert.deepEqual(getTimelineStepsForLocalQueueItem('SYNCED'), ['Saved Offline', 'Queued', 'Uploading', 'Processing', 'Synced']);
});
