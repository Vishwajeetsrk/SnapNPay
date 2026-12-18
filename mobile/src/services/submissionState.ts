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
      return { label: 'Submit Expense', disabled: false };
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

export function buildFailureOutcome(
  clientRequestId: string,
  detail?: string,
  billsAlreadyUploaded = false
): SubmissionOutcomeFailure {
  return {
    kind: 'SUBMISSION_FAILED',
    clientRequestId,
    title: billsAlreadyUploaded ? 'Sheet update pending — bills saved' : 'Saved on this device',
    whatHappened: billsAlreadyUploaded
      ? 'Your bills were uploaded, but the expense could not yet be added to the reimbursement sheet.'
      : 'SnapNPay could not finish submitting your expense.',
    detail: detail ? String(detail) : 'Workspace sync did not complete.',
    impact: 'Your expense is still safe on this device.',
    whatYouCanDo: 'Retry now or continue. We will not create a duplicate submission.',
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
