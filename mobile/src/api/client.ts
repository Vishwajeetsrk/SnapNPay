import { getSessionToken } from '../services/secureSession';
import {
  formatNetworkFailureMessage,
  getAppEnvironmentMode,
  getPublicApiUrl,
  redactHeadersForDevLog,
} from '../config/environment';
import type {
  MobileBranding,
  MobileDocument,
  MobileDropdownOption,
  MobileExpenseRecord,
  MobileUser,
} from '../types/models';

export const API_BASE_URL = getPublicApiUrl();

let refreshHandler: (() => Promise<string | null>) | null = null;
let sessionExpiredHandler: (() => Promise<void> | void) | null = null;
let inflightRefresh: Promise<string | null> | null = null;

export function registerMobileSessionHandlers(opts: {
  onRefreshSession: () => Promise<string | null>;
  onSessionExpired: () => Promise<void> | void;
}): () => void {
  refreshHandler = opts.onRefreshSession;
  sessionExpiredHandler = opts.onSessionExpired;
  return () => {
    refreshHandler = null;
    sessionExpiredHandler = null;
  };
}

async function runSingleFlightRefresh(): Promise<string | null> {
  if (!refreshHandler) return null;
  if (!inflightRefresh) {
    inflightRefresh = refreshHandler().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

function buildQueryString(params: Record<string, string | number | undefined>): string {
  return Object.entries(params)
    .filter(([, val]) => val !== undefined && String(val).length > 0)
    .map(([key, val]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`)
    .join('&');
}

export class ApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly requestId?: string;

  constructor(status: number, errorCode: string, message: string, requestId?: string) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
    this.requestId = requestId;
  }
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 35000,
  retriedAfterRefresh = false
): Promise<T> {
  const token = await getSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const envMode = getAppEnvironmentMode();
  if (__DEV__) {
    console.log('[SnapNPay API]', init.method || 'GET', `${API_BASE_URL}${path}`, redactHeadersForDevLog(headers));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const errMsg = err instanceof Error ? err.message : '';
    if ((err instanceof Error && err.name === 'AbortError') || /aborted|timeout/i.test(errMsg)) {
      throw new ApiError(
        0,
        'SNP-NET-002',
        envMode === 'DEV'
          ? `Request timed out connecting to ${API_BASE_URL} (${path}). Verify backend is running.`
          : 'Google Workspace is taking longer than usual to respond. Tap Retry to refresh.'
      );
    }
    const netMsg = formatNetworkFailureMessage(API_BASE_URL, envMode);
    throw new ApiError(0, netMsg.errorCode, netMsg.message);
  }
  clearTimeout(timer);

  if (res.status === 401 && !retriedAfterRefresh && !path.startsWith('/api/auth/')) {
    const freshToken = await runSingleFlightRefresh().catch(() => null);
    if (freshToken) {
      return apiRequest<T>(path, init, timeoutMs, true);
    }
    if (sessionExpiredHandler) {
      await Promise.resolve(sessionExpiredHandler());
    }
  }

  const reqIdHeader = res.headers.get('x-request-id') || undefined;
  let json: ({ ok?: boolean; errorCode?: string; message?: string; requestId?: string } & T) | null = null;
  try {
    json = (await res.json()) as { ok?: boolean; errorCode?: string; message?: string; requestId?: string } & T;
  } catch {
    throw new ApiError(res.status, 'SNP-SERVER-BAD-JSON', `Server returned non-JSON response (HTTP ${res.status}).`, reqIdHeader);
  }
  if (!res.ok || json.ok === false) {
    throw new ApiError(
      res.status,
      json.errorCode || 'SNP-API-ERR',
      json.message || 'Request failed.',
      json.requestId || reqIdHeader
    );
  }
  return json;
}

export const mobileApi = {
  login: (payload: { firebaseIdToken?: string; idToken?: string }) =>
    apiRequest<{ token: string; user: MobileUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  requestPasswordReset: (email: string) =>
    apiRequest<{ clientTriggerRequired: boolean; message: string }>('/api/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  getConfigVersion: () =>
    apiRequest<{
      version: string;
      spreadsheetId?: string;
      driveFolderId?: string;
      syncSignature?: string;
      updatedAt?: string;
      appName?: string;
      maintenanceMode?: boolean;
    }>(
      '/api/config/version',
      {},
      6000
    ),
  getBootstrap: (timeoutMs = 35000, refresh = false) =>
    apiRequest<{ user: MobileUser; branding: MobileBranding; lists: MobileDropdownOption[] }>(
      `/api/bootstrap${refresh ? '?refresh=1' : ''}`,
      {},
      timeoutMs
    ),
  getLists: () => apiRequest<{ items: MobileDropdownOption[] }>('/api/lists'),
  deactivateSelf: () => apiRequest<{ deactivated: boolean }>('/api/users/me', { method: 'DELETE' }),
  getDashboard: (refresh = false) =>
    apiRequest<{
      summary: {
        totalCount: number;
        totalAmount: number;
        syncedCount: number;
        matchedCount?: number;
        pendingCount: number;
        mismatchCount: number;
        failedCount: number;
        unreadNotifications: number;
        byCategory?: Record<string, { count: number; amount: number }>;
        recentRecords: MobileExpenseRecord[];
      };
    }>(`/api/dashboard${refresh ? '?refresh=1' : ''}`, {}, 35000),
  listRecords: (params: { query?: string; status?: string; category?: string; page?: number; pageSize?: number; refresh?: number }) => {
    const qs = buildQueryString({
      query: params.query,
      status: params.status,
      category: params.category,
      page: params.page || 1,
      pageSize: params.pageSize || 20,
      refresh: params.refresh,
    });
    return apiRequest<{ items: MobileExpenseRecord[]; total: number; page: number; totalPages: number }>(
      `/api/records?${qs}`
    );
  },
  getRecord: (id: string) => apiRequest<{ record: MobileExpenseRecord }>(`/api/records/${encodeURIComponent(id)}`),
  createRecord: (payload: Record<string, unknown>) =>
    apiRequest<{
      duplicate: boolean;
      record: MobileExpenseRecord;
      emailNotificationStatus?: 'SENT' | 'FAILED' | 'SKIPPED' | 'QUEUED';
    }>(
      '/api/records',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      65000
    ),
  updateRecord: (id: string, patch: Record<string, unknown>) =>
    apiRequest<{ record: MobileExpenseRecord }>(
      `/api/records/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
      60000
    ),
  adminReviewRecord: (id: string, payload: { decision: 'APPROVE' | 'MISMATCH'; issueNote?: string }) =>
    apiRequest<{ record: MobileExpenseRecord }>(
      `/api/admin/records/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      50000
    ),
  justifyRecord: (id: string, payload: { comments: string; gpayFileId?: string; gpayUrl?: string }) =>
    apiRequest<{ record: MobileExpenseRecord }>(
      `/api/records/${encodeURIComponent(id)}/justify`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      50000
    ),
  retryRecord: (id: string) =>
    apiRequest<{ record: MobileExpenseRecord }>(
      `/api/records/${encodeURIComponent(id)}/retry`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
      50000
    ),
  uploadDocument: (payload: {
    filename: string;
    mimeType: string;
    base64Content: string;
    recordId?: string;
    billNumber?: number;
    kind?: 'BILL' | 'GPAY' | 'COMMENT';
  }) =>
    apiRequest<{ document: MobileDocument }>(
      '/api/documents/upload',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      90000
    ),
  listDocuments: () => apiRequest<{ items: MobileDocument[] }>('/api/documents'),
  registerPushToken: (payload: { fcmToken?: string; expoPushToken?: string }) =>
    apiRequest<{ saved: boolean }>('/api/notifications/push-token', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listNotifications: () =>
    apiRequest<{
      items: Array<{ notificationId: string; title: string; message: string; type: string; read: boolean; createdAt: string }>;
    }>('/api/notifications'),
  markNotificationRead: (id: string) =>
    apiRequest<{ updated: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  getReports: () =>
    apiRequest<{
      report: { totalRecords: number; totalAmount: number; byCategory: Record<string, { count: number; amount: number }> };
    }>('/api/reports'),
  getAuthConfig: () =>
    apiRequest<{
      ok?: boolean;
      googleClientId?: string;
    }>('/api/auth/config', {}, 15000),
};
