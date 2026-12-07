import { getSessionToken } from '../services/secureSession';
import {
  formatNetworkFailureMessage,
  getAppEnvironmentMode,
  redactHeadersForDevLog,
  validateApiEndpointUrl,
} from '../config/environment';
import type {
  MobileBranding,
  MobileDocument,
  MobileDropdownOption,
  MobileExpenseRecord,
  MobileUser,
} from '../types/models';

// Standard Expo public env configuration (never embed secrets in mobile bundles)
export const API_BASE_URL = validateApiEndpointUrl(process.env.EXPO_PUBLIC_API_URL);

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
  timeoutMs = 15000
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
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        0,
        'SNP-NET-002',
        envMode === 'DEV'
          ? `Request timed out connecting to ${API_BASE_URL} (${path}). Verify backend (port 4000) is running and reachable.`
          : 'SnapNPay is temporarily unavailable. Please check your internet connection and try again.'
      );
    }
    const netMsg = formatNetworkFailureMessage(API_BASE_URL, envMode);
    throw new ApiError(0, netMsg.errorCode, netMsg.message);
  }
  clearTimeout(timer);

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
  login: (payload: { idToken?: string; email?: string }) =>
    apiRequest<{ token: string; user: MobileUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getBootstrap: (timeoutMs = 15000) =>
    apiRequest<{ user: MobileUser; branding: MobileBranding; lists: MobileDropdownOption[] }>(
      '/api/bootstrap',
      {},
      timeoutMs
    ),
  deactivateSelf: () => apiRequest<{ deactivated: boolean }>('/api/users/me', { method: 'DELETE' }),
  getDashboard: () =>
    apiRequest<{
      summary: {
        totalCount: number;
        totalAmount: number;
        syncedCount: number;
        pendingCount: number;
        mismatchCount: number;
        failedCount: number;
        unreadNotifications: number;
        recentRecords: MobileExpenseRecord[];
      };
    }>('/api/dashboard'),
  listRecords: (params: { query?: string; status?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params.query) qs.set('query', params.query);
    if (params.status) qs.set('status', params.status);
    qs.set('page', String(params.page || 1));
    qs.set('pageSize', String(params.pageSize || 20));
    return apiRequest<{ items: MobileExpenseRecord[]; total: number; page: number; totalPages: number }>(
      `/api/records?${qs.toString()}`
    );
  },
  getRecord: (id: string) => apiRequest<{ record: MobileExpenseRecord }>(`/api/records/${encodeURIComponent(id)}`),
  createRecord: (payload: Record<string, unknown>) =>
    apiRequest<{ duplicate: boolean; record: MobileExpenseRecord }>('/api/records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRecord: (id: string, patch: Record<string, unknown>) =>
    apiRequest<{ record: MobileExpenseRecord }>(`/api/records/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  justifyRecord: (id: string, payload: { comments: string; gpayFileId?: string; gpayUrl?: string }) =>
    apiRequest<{ record: MobileExpenseRecord }>(`/api/records/${encodeURIComponent(id)}/justify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryRecord: (id: string) =>
    apiRequest<{ record: MobileExpenseRecord }>(`/api/records/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  uploadDocument: (payload: {
    filename: string;
    mimeType: string;
    base64Content: string;
    recordId?: string;
    kind?: 'BILL' | 'GPAY';
  }) =>
    apiRequest<{ document: MobileDocument }>('/api/documents/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listDocuments: () => apiRequest<{ items: MobileDocument[] }>('/api/documents'),
  listNotifications: () =>
    apiRequest<{ items: Array<{ notificationId: string; title: string; message: string; type: string; read: boolean; createdAt: string }> }>(
      '/api/notifications'
    ),
  markNotificationRead: (id: string) =>
    apiRequest<{ updated: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  getReports: () =>
    apiRequest<{ report: { totalRecords: number; totalAmount: number; byCategory: Record<string, { count: number; amount: number }> } }>(
      '/api/reports'
    ),
  adminGetHealth: () =>
    apiRequest<{ health: { status: string; driver: string; categories: Array<{ name: string; status: string; detail: string }> } }>(
      '/api/admin/health'
    ),
  adminListUsers: () => apiRequest<{ items: MobileUser[] }>('/api/admin/users'),
  adminSaveUser: (payload: Record<string, unknown>) =>
    apiRequest<{ user: MobileUser }>('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) }),
  adminSaveDropdown: (payload: Record<string, unknown>) =>
    apiRequest<{ option: MobileDropdownOption }>('/api/admin/lists', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminEditDropdown: (id: string, patch: Record<string, unknown>) =>
    apiRequest<{ option: MobileDropdownOption }>(`/api/admin/lists/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminReorderDropdown: (id: string, direction: 'UP' | 'DOWN') =>
    apiRequest<{ reordered: boolean }>('/api/admin/lists/reorder', {
      method: 'POST',
      body: JSON.stringify({ id, direction }),
    }),
  adminVerifyDuplicates: () =>
    apiRequest<{
      verification: {
        ok: boolean;
        checkedSyncedCount: number;
        duplicates: Array<{ sheetName: string; sheetRow: number; keeperId: string; displacedIds: string[] }>;
        missingInSheet: Array<{ reimbursementId: string; sheetName: string; sheetRow: number; reason: string }>;
      };
    }>('/api/admin/duplicates/verify'),
  adminFixDuplicates: () =>
    apiRequest<{ result: { ok: boolean; detachedCount: number; reSyncedCount: number; failedCount: number } }>(
      '/api/admin/duplicates/fix',
      { method: 'POST', body: JSON.stringify({}) }
    ),
};
