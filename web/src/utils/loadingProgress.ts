export type LoadingStage =
  | 'INITIALIZING'
  | 'AUTHENTICATING'
  | 'LOADING_CONFIG'
  | 'LOADING_PROFILE'
  | 'LOADING_DROPDOWNS'
  | 'LOADING_SUBMISSIONS'
  | 'SYNCING_WORKSPACE'
  | 'VERIFYING'
  | 'READY'
  | 'ERROR';

export const STAGE_PROGRESS_MAP: Record<LoadingStage, number> = {
  INITIALIZING: 8,
  AUTHENTICATING: 20,
  LOADING_CONFIG: 36,
  LOADING_PROFILE: 48,
  LOADING_DROPDOWNS: 62,
  LOADING_SUBMISSIONS: 76,
  SYNCING_WORKSPACE: 88,
  VERIFYING: 96,
  READY: 100,
  ERROR: 0,
};

export const STAGE_LABELS: Record<LoadingStage, string> = {
  INITIALIZING: 'LOADING...',
  AUTHENTICATING: 'LOADING...',
  LOADING_CONFIG: 'LOADING...',
  LOADING_PROFILE: 'LOADING...',
  LOADING_DROPDOWNS: 'LOADING...',
  LOADING_SUBMISSIONS: 'LOADING...',
  SYNCING_WORKSPACE: 'LOADING...',
  VERIFYING: 'LOADING...',
  READY: 'READY',
  ERROR: 'UNABLE TO LOAD',
};

export const STAGE_SUBTITLES: Record<LoadingStage, string> = {
  INITIALIZING: 'Preparing SnapNPay',
  AUTHENTICATING: 'Authenticating...',
  LOADING_CONFIG: 'Loading configuration...',
  LOADING_PROFILE: 'Loading your profile...',
  LOADING_DROPDOWNS: 'Loading your workspace...',
  LOADING_SUBMISSIONS: 'Loading your submissions...',
  SYNCING_WORKSPACE: 'Syncing Google Workspace...',
  VERIFYING: 'Verifying your data...',
  READY: 'Ready',
  ERROR: 'SnapNPay could not finish connecting to the workspace.',
};

export function clampLoadingProgress(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(100, Math.round(value)));
}
