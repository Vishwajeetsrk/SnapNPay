export type UserRole = 'ADMIN' | 'FINANCE' | 'MANAGER' | 'EMPLOYEE' | 'VIEWER';

export interface WebUser {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  sheetName: string;
  driveFolderId: string;
  notesFolderId?: string;
  defaultProject: string;
  avatarUrl?: string;
  sheetUrl?: string;
  driveFolderUrl?: string;
  notesFolderUrl?: string;
}

export interface WebBranding {
  appName: string;
  organizationName: string;
  shortName: string;
  tagline: string;
  websiteUrl?: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  currency: string;
  currencySymbol: string;
  maxFileMb: number;
  maxFilesPerSubmission: number;
  gpayPolicy: string;
  ocrMode: string;
  environment: string;
  configVersion?: string;
  allowFutureDates?: boolean;
  maxAmountInr?: number;
  requireCciForTravel?: boolean;
  requireProjectAdmin?: boolean;
}

export interface WebDropdownOption {
  id: string;
  field: string;
  value: string;
  displayLabel: string;
  active: boolean;
  sortOrder: number;
  usageCount: number;
}

export interface WebExpenseRecord {
  reimbursementId: string;
  clientRequestId: string;
  expenseDate: string;
  expenseType: string;
  location: string;
  cciName: string;
  modeOfTransport: string;
  expenseDetails: string;
  projectAdmin: string;
  enteredAmount: number;
  amountCheck: string;
  status: string;
  comments: string;
  commentFileId?: string;
  commentUrl?: string;
  driveUrl: string;
  gpayUrl: string;
  targetRow: number | null;
  sheetUrl?: string;
  driveFolderUrl?: string;
  errorCode?: string;
  errorMessage?: string;
  createdAt: string;
}

const TOKEN_STORAGE_KEY = 'snapnpay_web_jwt';

export function resolveWebApiBaseUrl(rawUrl = import.meta.env.VITE_API_URL || ''): string {
  const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (clean) {
    return origin && origin === clean ? '' : clean;
  }
  if (host === 'localhost' || host === '127.0.0.1') {
    return 'http://localhost:4000';
  }
  return origin === 'https://websnapnpay.vercel.app' ? '' : 'https://websnapnpay.vercel.app';
}

export const WEB_API_BASE_URL = resolveWebApiBaseUrl();

export function getWebToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setWebToken(token: string | null): void {
  try {
    if (token) window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
}

export class WebApiError extends Error {
  readonly status: number;
  readonly errorCode: string;

  constructor(status: number, errorCode: string, message: string) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
  }
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 50_000): Promise<T> {
  const token = getWebToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error('Request timed out waiting for Google Workspace sync (50s). Please tap Retry safely.')),
    timeoutMs
  );
  let res: Response;
  try {
    res = await fetch(`${WEB_API_BASE_URL}${path}`, { ...init, headers, signal: controller.signal });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : '';
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      /aborted|timeout/i.test(rawMsg);
    if (isAbort) {
      throw new WebApiError(504, 'SNP-WEB-TIMEOUT', 'Request timed out waiting for Google Workspace sync. Please tap Retry safely.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const rawText = await res.text();
  let json: ({ ok?: boolean; errorCode?: string; message?: string } & Partial<T>) = {};
  try {
    json = rawText ? (JSON.parse(rawText) as { ok?: boolean; errorCode?: string; message?: string } & T) : {};
  } catch {
    throw new WebApiError(res.status || 502, 'SNP-WEB-API', `Server returned status ${res.status}. Please retry.`);
  }
  if (!res.ok || json.ok === false) {
    throw new WebApiError(res.status, json.errorCode || 'SNP-WEB-API', json.message || 'Request failed.');
  }
  return json as T;
}

export const webApi = {
  getAuthConfig: () =>
    request<{ googleClientId: string; firebaseProjectId: string; passwordAdminReady: boolean }>('/api/auth/config'),
  login: (payload: { firebaseIdToken?: string; idToken?: string }) =>
    request<{ token: string; user: WebUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  requestPasswordReset: (email: string) =>
    request<{ clientTriggerRequired: boolean; message: string }>('/api/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  getConfigVersion: () => request<{ version: string }>('/api/config/version'),
  getBootstrap: () =>
    request<{ user: WebUser; branding: WebBranding; lists: WebDropdownOption[] }>('/api/bootstrap'),
  getDashboard: () =>
    request<{
      summary: {
        totalCount: number;
        totalAmount: number;
        syncedCount: number;
        pendingCount: number;
        mismatchCount: number;
        failedCount: number;
        unreadNotifications: number;
        recentRecords: WebExpenseRecord[];
      };
    }>('/api/dashboard'),
  getReports: () =>
    request<{ report: { totalRecords: number; totalAmount: number; byCategory: Record<string, { count: number; amount: number }> } }>(
      '/api/reports'
    ),
  listRecords: (params: { query?: string; status?: string; page?: number; pageSize?: number; refresh?: boolean }) => {
    const qs = new URLSearchParams();
    if (params.query) qs.set('query', params.query);
    if (params.status) qs.set('status', params.status);
    if (params.refresh) qs.set('refresh', '1');
    qs.set('page', String(params.page || 1));
    qs.set('pageSize', String(params.pageSize || 20));
    return request<{ items: WebExpenseRecord[]; total: number; totalPages: number }>(`/api/records?${qs.toString()}`);
  },
  uploadDocument: (payload: { filename: string; mimeType: string; base64Content: string; kind: 'BILL' | 'GPAY' | 'COMMENT' }) =>
    request<{ document: { documentId: string; driveFileId: string; driveUrl: string } }>('/api/documents/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, 50_000),
  createRecord: (payload: Record<string, unknown>) =>
    request<{
      duplicate: boolean;
      record: WebExpenseRecord;
      emailNotificationStatus?: 'SENT' | 'FAILED' | 'SKIPPED' | 'QUEUED';
    }>('/api/records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, 62_000),
  getRecord: (id: string) =>
    request<{ record: WebExpenseRecord }>(`/api/records/${encodeURIComponent(id)}`),
  updateRecord: (id: string, patch: Record<string, unknown>) =>
    request<{ record: WebExpenseRecord }>(
      `/api/records/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
      60_000
    ),
  deleteRecord: (id: string) =>
    request<{ deleted: boolean }>(`/api/records/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminReviewRecord: (id: string, payload: { decision: 'APPROVE' | 'MISMATCH'; issueNote?: string }) =>
    request<{ record: WebExpenseRecord }>(`/api/admin/records/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  justifyRecord: (id: string, payload: { comments: string }) =>
    request<{ record: WebExpenseRecord }>(`/api/records/${encodeURIComponent(id)}/justify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryRecord: (id: string) =>
    request<{ record: WebExpenseRecord }>(`/api/records/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  listNotifications: () =>
    request<{ items: Array<{ notificationId: string; title: string; message: string; type: string; read: boolean; createdAt: string }> }>(
      '/api/notifications'
    ),
  markNotificationRead: (id: string) =>
    request<{ updated: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  adminListUsers: () => request<{ items: WebUser[] }>('/api/admin/users'),
  adminSaveUser: (payload: Record<string, unknown>) =>
    request<{ user: WebUser }>('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) }),
  adminProvisionWorkspace: (dryRun: boolean, email?: string) =>
    request<{
      result: {
        ok: boolean;
        dryRun: boolean;
        root?: { id: string; name: string; url: string; status: string };
        topLevel?: Record<string, { name: string; status: string; id: string; url: string }>;
        users?: Array<{
          email: string;
          name: string;
          sheetName: string;
          sheetStatus: string;
          billsFolder: { name: string; status: string; url: string };
          notesFolder: { name: string; status: string; url: string };
        }>;
        summary?: { totalUsers: number; readyCount: number; missingCount: number; ambiguousCount: number };
      };
    }>('/api/admin/workspace/provision', { method: 'POST', body: JSON.stringify({ dryRun, email }) }, 55_000),
  adminSendPasswordReset: (email: string) =>
    request<{ email: string; clientTriggerRequired: boolean; message: string }>('/api/admin/users/send-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  adminListLists: () => request<{ items: WebDropdownOption[] }>('/api/admin/lists'),
  adminSaveDropdown: (payload: Record<string, unknown>) =>
    request<{ option: WebDropdownOption }>('/api/admin/lists', { method: 'POST', body: JSON.stringify(payload) }),
  adminEditDropdown: (id: string, patch: Record<string, unknown>) =>
    request<{ option: WebDropdownOption }>(`/api/admin/lists/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminReorderDropdown: (id: string, direction: 'UP' | 'DOWN') =>
    request<{ reordered: boolean }>('/api/admin/lists/reorder', {
      method: 'POST',
      body: JSON.stringify({ id, direction }),
    }),
  adminDeleteDropdown: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/lists/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminUpdateBranding: (patch: Partial<WebBranding>) =>
    request<{ branding: WebBranding }>('/api/admin/branding', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  adminListAudits: (page = 1, query = '') => {
    const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (query) qs.set('query', query);
    return request<{
      items: Array<{
        logId: string;
        actorEmail: string;
        action: string;
        entity: string;
        entityId: string;
        timestamp: string;
      }>;
    }>(`/api/admin/audit?${qs.toString()}`);
  },
  adminGetHealth: () =>
    request<{ health: { status: string; driver?: string; categories: Array<{ name: string; status: string; detail: string }> } }>(
      '/api/admin/health'
    ),
  adminFixDuplicates: (opts: { dryRun?: boolean } = {}) =>
    request<{
      result: {
        ok: boolean;
        detachedCount: number;
        reSyncedCount: number;
        failedCount: number;
        removedCount?: number;
        duplicateGroupCount?: number;
        removedIds?: string[];
      };
    }>('/api/admin/duplicates/fix', { method: 'POST', body: JSON.stringify(opts) }),
  adminRunAiCheck: (id: string, opts: { provider?: string; model?: string } = {}) =>
    request<{ result: Record<string, unknown> }>(`/api/admin/records/${encodeURIComponent(id)}/ai-check`, {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  adminRunAiCheckPending: (opts: { limit?: number; provider?: string; model?: string } = {}) =>
    request<{
      ok: boolean;
      checkedCount: number;
      matchedCount: number;
      mismatchedCount: number;
      failedCount: number;
      items: Array<Record<string, unknown>>;
    }>('/api/admin/records/ai-check-pending', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
};
