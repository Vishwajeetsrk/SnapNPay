export type LoadingStage =
  | 'INITIALIZING'
  | 'RESTORING_SESSION'
  | 'RESTORING_CACHE'
  | 'AUTHENTICATING'
  | 'LOADING_CONFIG'
  | 'LOADING_PROFILE'
  | 'LOADING_DROPDOWNS'
  | 'LOADING_SUBMISSIONS'
  | 'SYNCING_WORKSPACE'
  | 'VERIFYING'
  | 'READY'
  | 'ERROR';

export type LoadingErrorCategory =
  | 'NO_INTERNET'
  | 'API_UNREACHABLE'
  | 'AUTH_FAILED'
  | 'FIREBASE_ERROR'
  | 'BRIDGE_ERROR'
  | 'WORKSPACE_ERROR'
  | 'TIMEOUT'
  | 'SERVER_ERROR';

export interface LoadingStageState {
  id: LoadingStage;
  label: string;
  started: boolean;
  completed: boolean;
  progress: number;
  startedAt?: number;
  completedAt?: number;
  error?: string;
}

export const LOADING_STAGE_ORDER: LoadingStage[] = [
  'INITIALIZING',
  'RESTORING_SESSION',
  'RESTORING_CACHE',
  'AUTHENTICATING',
  'LOADING_CONFIG',
  'LOADING_PROFILE',
  'LOADING_DROPDOWNS',
  'LOADING_SUBMISSIONS',
  'SYNCING_WORKSPACE',
  'VERIFYING',
  'READY',
];

export const STAGE_PROGRESS_MAP: Record<LoadingStage, number> = {
  INITIALIZING: 1,
  RESTORING_SESSION: 12,
  RESTORING_CACHE: 25,
  AUTHENTICATING: 40,
  LOADING_CONFIG: 55,
  LOADING_PROFILE: 68,
  LOADING_DROPDOWNS: 78,
  LOADING_SUBMISSIONS: 86,
  SYNCING_WORKSPACE: 94,
  VERIFYING: 98,
  READY: 100,
  ERROR: 0,
};

export const STAGE_LABELS: Record<LoadingStage, string> = {
  INITIALIZING: 'LOADING...',
  RESTORING_SESSION: 'LOADING...',
  RESTORING_CACHE: 'LOADING...',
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
  INITIALIZING: 'Starting SnapNPay...',
  RESTORING_SESSION: 'Restoring secure session...',
  RESTORING_CACHE: 'Loading saved configuration...',
  AUTHENTICATING: 'Verifying account...',
  LOADING_CONFIG: 'Loading configuration...',
  LOADING_PROFILE: 'Loading your profile...',
  LOADING_DROPDOWNS: 'Loading your workspace...',
  LOADING_SUBMISSIONS: 'Loading recent submissions...',
  SYNCING_WORKSPACE: 'Syncing Google Workspace...',
  VERIFYING: 'Verifying workspace state...',
  READY: 'Ready',
  ERROR: 'SnapNPay could not finish preparing your app.',
};

export function clampLoadingProgress(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(100, Math.round(value)));
}

export function classifyLoadingError(
  err: unknown,
  isOffline = false
): { category: LoadingErrorCategory; code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown startup error');
  const lower = raw.toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  const errCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (isOffline || lower.includes('offline') || lower.includes('internet connection appears offline')) {
    return {
      category: 'NO_INTERNET',
      code: 'SNP-LOAD-001',
      message: 'No internet connection detected. Check your network and tap Retry.',
    };
  }
  if (lower.includes('firebase') || errCode.startsWith('auth/')) {
    return {
      category: 'FIREBASE_ERROR',
      code: 'SNP-LOAD-002',
      message: raw || 'Firebase authentication could not complete. Please try again.',
    };
  }
  if (status === 401 || status === 403 || errCode.includes('AUTH')) {
    return {
      category: 'AUTH_FAILED',
      code: 'SNP-LOAD-003',
      message: raw || 'Your session expired or access was denied. Please sign in again.',
    };
  }
  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('timed out') || status === 504) {
    return {
      category: 'TIMEOUT',
      code: 'SNP-LOAD-004',
      message: 'Google Workspace is taking longer than expected. Your session is safe — tap Retry.',
    };
  }
  if (status === 502 || lower.includes('bridge') || lower.includes('upstream workspace') || lower.includes('apps script')) {
    return {
      category: 'BRIDGE_ERROR',
      code: 'SNP-LOAD-005',
      message: 'Google Workspace sync returned a temporary upstream error. Tap Retry to reconnect.',
    };
  }
  if (lower.includes('failed to fetch') || lower.includes('network request failed') || lower.includes('network error')) {
    return {
      category: 'API_UNREACHABLE',
      code: 'SNP-LOAD-006',
      message: 'Could not reach the SnapNPay API server. Tap Retry in a moment.',
    };
  }
  if (status >= 500) {
    return {
      category: 'SERVER_ERROR',
      code: 'SNP-LOAD-007',
      message: raw || 'SnapNPay server encountered a temporary error. Tap Retry.',
    };
  }
  return {
    category: 'WORKSPACE_ERROR',
    code: 'SNP-LOAD-008',
    message: raw || 'SnapNPay could not finish preparing your workspace.',
  };
}
