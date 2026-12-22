export type SubmissionLocalState = 'NOT_SAVED' | 'SAVED_ON_DEVICE' | 'CLEANED';

export type SubmissionServerState =
  | 'NOT_SUBMITTED'
  | 'QUEUED'
  | 'UPLOADING'
  | 'PROCESSING'
  | 'SYNCED'
  | 'MATCH'
  | 'MISMATCH'
  | 'FAILED'
  | 'RETRYING';

export type SubmitButtonPhase =
  | 'READY'
  | 'VALIDATING'
  | 'SAVING'
  | 'UPLOADING'
  | 'SYNCING'
  | 'RETRYING'
  | 'SUCCESS'
  | 'OFFLINE'
  | 'FAILED';

export type EmailNotificationStatus = 'SENT' | 'FAILED' | 'QUEUED' | 'SKIPPED';

export interface SubmitButtonViewConfig {
  label: string;
  disabled: boolean;
}

export function getSubmitButtonConfig(phase: SubmitButtonPhase): SubmitButtonViewConfig {
  switch (phase) {
    case 'VALIDATING':
      return { label: 'Checking...', disabled: true };
    case 'SAVING':
      return { label: 'Saving...', disabled: true };
    case 'UPLOADING':
      return { label: 'Uploading...', disabled: true };
    case 'SYNCING':
      return { label: 'Submitting...', disabled: true };
    case 'RETRYING':
      return { label: 'Retrying...', disabled: true };
    case 'SUCCESS':
      return { label: 'Submitted', disabled: true };
    case 'OFFLINE':
      return { label: 'Save Offline', disabled: false };
    case 'FAILED':
      return { label: 'Retry Submission', disabled: false };
    case 'READY':
    default:
      return { label: 'Submit', disabled: false };
  }
}

export function formatEmailDeliveryMessage(status?: EmailNotificationStatus | string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'SENT') return 'An email notification was sent.';
  if (s === 'FAILED') return 'Email notification could not be sent. Your local submission is still safe.';
  if (s === 'QUEUED') return 'Email notification will be sent when the system is available.';
  return '';
}

export interface SubmissionOutcomeOnline {
  kind: 'ONLINE_SUCCESS';
  reimbursementId: string;
  serverStatus: string;
  targetRow?: number | null;
  sheetName?: string;
  billsCount?: number;
  amount?: number;
  durationSec?: number;
  submittedAt?: string;
  emailNotificationStatus?: EmailNotificationStatus;
  emailMessage: string;
}

export interface SubmissionOutcomeOffline {
  kind: 'SAVED_OFFLINE';
  clientRequestId: string;
  title: string;
  message: string;
  statusLabel: string;
}

export interface SubmissionOutcomeFailure {
  kind: 'SUBMISSION_FAILED';
  clientRequestId: string;
  title: string;
  whatHappened: string;
  detail: string;
  impact: string;
  whatYouCanDo: string;
  errorCode: string;
  billsAlreadyUploaded?: boolean;
}

export type SubmissionOutcomeState =
  | SubmissionOutcomeOnline
  | SubmissionOutcomeOffline
  | SubmissionOutcomeFailure;

export function buildOfflineOutcome(clientRequestId: string): SubmissionOutcomeOffline {
  return {
    kind: 'SAVED_OFFLINE',
    clientRequestId,
    title: 'Saved Offline',
    message:
      "Your expense is safely saved on this device.\n\nIt hasn't been submitted to the finance system yet.\n\nSnapNPay will automatically submit it when your internet connection is available.",
    statusLabel: 'Waiting for connection',
  };
}

export function humanizeSyncError(rawError?: string): string {
  const s = String(rawError || '').trim();
  if (!s) return 'Could not finish saving to Google Sheet. Tap Retry Sync to try again.';
  if (/Upstream workspace sync error(?:\s*\([^)]+\))?\.?$/i.test(s)) {
    return 'Google Sheet could not save this row right now. Most often this happens when the user Sheet tab or Drive folder is missing after a Sheet switch, or a summary row is in the way. Tap Retry Sync — or ask Admin to check Users & System Health.';
  }
  if (/SAFE_WRITE_BLOCKED|summary|total|protected row/i.test(s)) {
    return 'A Summary/Total or protected row is blocking new entries in your Google Sheet tab. Ask Admin to inspect your Sheet tab layout.';
  }
  if (/DriveFolderId|SNP-DRIVE-|folder/i.test(s)) {
    return 'Your Google Drive bills folder is missing or not shared cleanly. Ask Admin to check your Drive Folder in Users.';
  }
  if (/SheetName|does not exist/i.test(s)) {
    return 'Your Google Sheet tab is missing. Ask Admin to click Repair All Sheets or check your Sheet Tab Name in Users.';
  }
  if (/Invalid |Unsupported |required/i.test(s)) {
    return `${s} Please edit this claim and pick from the dropdown list.`;
  }
  if (/timeout|longer than|504|502|503|aborted/i.test(s)) {
    return 'Google Workspace took too long to reply. Your bills are safe — wait a few seconds and tap Retry Sync.';
  }
  return s;
}

export function buildFailureOutcome(
  clientRequestId: string,
  detail?: string,
  billsAlreadyUploaded = false
): SubmissionOutcomeFailure {
  const friendlyDetail = humanizeSyncError(detail);
  return {
    kind: 'SUBMISSION_FAILED',
    clientRequestId,
    title: billsAlreadyUploaded ? 'Sheet update pending — bills saved' : 'Saved on this device',
    whatHappened: billsAlreadyUploaded
      ? 'Your bills were uploaded, but the expense could not yet be added to the reimbursement sheet.'
      : 'SnapNPay could not finish submitting your expense.',
    detail: friendlyDetail,
    impact: 'Your expense is still safe on this device.',
    whatYouCanDo: 'Tap Retry Now (or check Admin -> System Health if every user is blocked). We will not create a duplicate submission.',
    errorCode: 'SNP-SUBMIT-001',
    billsAlreadyUploaded,
  };
}

export function buildOnlineSuccessOutcome(params: {
  reimbursementId: string;
  serverStatus: string;
  targetRow?: number | null;
  sheetName?: string;
  billsCount?: number;
  amount?: number;
  durationSec?: number;
  submittedAt?: string;
  emailNotificationStatus?: EmailNotificationStatus;
}): SubmissionOutcomeOnline {
  return {
    kind: 'ONLINE_SUCCESS',
    reimbursementId: params.reimbursementId,
    serverStatus: params.serverStatus || 'PROCESSING',
    targetRow: params.targetRow ?? null,
    sheetName: params.sheetName,
    billsCount: params.billsCount,
    amount: params.amount,
    durationSec: params.durationSec,
    submittedAt: params.submittedAt,
    emailNotificationStatus: params.emailNotificationStatus,
    emailMessage: formatEmailDeliveryMessage(params.emailNotificationStatus),
  };
}

export function getTimelineStepsForLocalQueueItem(syncStatus: string): string[] {
  const s = String(syncStatus || '').toUpperCase();
  if (s === 'SYNCED') return ['Saved Offline', 'Queued', 'Uploading', 'Processing', 'Synced'];
  if (s === 'UPLOADING') return ['Saved Offline', 'Queued', 'Uploading'];
  if (s === 'PROCESSING') return ['Saved Offline', 'Queued', 'Uploading', 'Processing'];
  if (s === 'FAILED' || s === 'RETRYABLE') return ['Saved Offline', 'Retry Needed'];
  return ['Saved Offline', 'Waiting for connection'];
}
