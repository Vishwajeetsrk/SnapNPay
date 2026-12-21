import { getWebToken, type WebBranding, type WebExpenseRecord, type WebUser } from './api';

export interface WebEmailDesign {
  layoutStyle: 'MODERN_CARD' | 'BANNER_HEADER' | 'COMPACT_EXEC';
  headerColor: string;
  buttonColor: string;
  accentColor: string;
  canvasColor: string;
  footerNote: string;
  logoUrl?: string;
  showLogo: boolean;
  showQuickLinks: boolean;
  adminNotificationEmails?: string;
  financeNotificationEmails?: string;
  failureNotificationEmails?: string;
  notifyEmployeeOnSync?: boolean;
  notifyAdminOnMismatch?: boolean;
  notifyOnFailure?: boolean;
}

export interface WebEmailTemplate {
  templateKey: string;
  enabled: boolean;
  recipientsRule: string;
  subjectTemplate: string;
  bodyTemplate: string;
}

export interface WebBrandingFull extends WebBranding {
  supportEmail?: string;
  websiteUrl?: string;
  spreadsheetUrl?: string;
  rootDriveFolderUrl?: string;
  workspaceSpreadsheetId?: string;
  workspaceSpreadsheetName?: string;
  workspaceDriveFolderId?: string;
  workspaceDriveFolderName?: string;
  emailDesign?: WebEmailDesign;
}

export interface WebExpenseRecordFull extends WebExpenseRecord {
  name?: string;
  email?: string;
  sheetName?: string;
  commentFileId?: string;
  commentUrl?: string;
}

export type WebUserFull = WebUser & {
  avatarUrl?: string;
};

export function resolveApiBase(): string {
  const configured = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host.includes('workers.dev')) return 'https://websnapnpay.vercel.app';
    if (host === 'localhost' || host === '127.0.0.1') return 'http://localhost:4000';
  }
  return '';
}

async function apiJson<T>(path: string, init: RequestInit = {}, retryCount = 1): Promise<T> {
  const token = getWebToken();
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(new Error('Request timed out after 55s while uploading to Google Drive.')),
    55_000
  );
  try {
    const res = await fetch(`${resolveApiBase()}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string } & T;
    if (!res.ok || json.ok === false) {
      if ((res.status === 502 || res.status === 503) && retryCount > 0) {
        return apiJson<T>(path, init, retryCount - 1);
      }
      throw new Error(json.message || json.error || `Request failed (${res.status})`);
    }
    return json;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isAbort = (err instanceof DOMException && err.name === 'AbortError') || /aborted|timeout/i.test(msg);
    if (retryCount > 0 && !isAbort) {
      return apiJson<T>(path, init, retryCount - 1);
    }
    if (isAbort) {
      throw new Error('Request timed out waiting for Google Drive upload. Your expense draft is safe — please retry.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export const extendedWebApi = {
  updateProfile(patch: { name?: string; avatarUrl?: string }) {
    return apiJson<{ user: WebUserFull }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  uploadDocument(
    payload: {
      filename: string;
      mimeType: string;
      base64Content: string;
      kind: 'BILL' | 'GPAY' | 'COMMENT';
      recordId?: string;
      billNumber?: number;
    },
    onProgress?: (pct: number) => void
  ): Promise<{ document: { documentId: string; driveFileId: string; driveUrl: string } }> {
    if (typeof XMLHttpRequest === 'undefined') {
      return apiJson<{ document: { documentId: string; driveFileId: string; driveUrl: string } }>(
        '/api/documents/upload',
        { method: 'POST', body: JSON.stringify(payload) }
      );
    }
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const token = getWebToken();
      xhr.open('POST', `${resolveApiBase()}/api/documents/upload`);
      xhr.timeout = 55_000;
      xhr.setRequestHeader('Content-Type', 'application/json');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.max(5, Math.min(92, Math.round((evt.loaded / evt.total) * 90)));
          onProgress?.(pct);
        }
      };
      xhr.upload.onload = () => {
        onProgress?.(95);
      };
      xhr.onload = () => {
        const refId = `SNP-UPLOAD-${Date.now().toString(36).slice(-4).toUpperCase()}`;
        try {
          const json = JSON.parse(xhr.responseText || '{}') as {
            ok?: boolean;
            errorCode?: string;
            message?: string;
            error?: string;
            document?: { documentId: string; driveFileId: string; driveUrl: string };
          };
          if (xhr.status >= 200 && xhr.status < 300 && json.ok !== false && json.document) {
            onProgress?.(100);
            resolve({ document: json.document });
          } else {
            const code = json.errorCode || `HTTP-${xhr.status}`;
            const detail = json.message || json.error || (
              xhr.status === 401 ? 'Session expired. Please sign in again.' :
              xhr.status === 403 ? 'Access denied for this upload.' :
              xhr.status === 413 ? 'File exceeds maximum upload size limit.' :
              xhr.status === 429 ? 'Too many upload requests. Wait a moment and tap Retry.' :
              xhr.status === 502 || xhr.status === 503 || xhr.status === 504
                ? 'SnapNPay could not complete the Google Drive workspace upload.'
                : `Upload failed (${xhr.status})`
            );
            reject(new Error(`${detail} (${code} • Ref: ${refId})`));
          }
        } catch {
          reject(new Error(`Upload failed with HTTP ${xhr.status} (Ref: ${refId}).`));
        }
      };
      xhr.onabort = () => reject(new Error('Upload was interrupted before completing. Tap Retry to resume.'));
      xhr.ontimeout = () => reject(new Error('Upload timed out after 55s while waiting for Google Drive verification. Tap Retry safely.'));
      xhr.onerror = () => {
        const refId = `SNP-UPLOAD-${Date.now().toString(36).slice(-4).toUpperCase()}`;
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (isOffline) {
          reject(new Error(`No internet connection detected. Your file is safe — tap Retry when online. (Ref: ${refId})`));
          return;
        }
        reject(new Error(`Upload could not start. Internet connection detected, but SnapNPay could not reach the upload service. (Ref: ${refId})`));
      };
      xhr.send(JSON.stringify(payload));
    });
  },

  adminUpdateBrandingFull(patch: Record<string, unknown>) {
    return apiJson<{ branding: WebBrandingFull }>('/api/admin/branding', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  adminListEmailTemplates() {
    return apiJson<{ items: WebEmailTemplate[] }>('/api/admin/email-templates');
  },

  adminSaveEmailTemplate(tpl: WebEmailTemplate) {
    return apiJson<{ template: WebEmailTemplate }>('/api/admin/email-templates', {
      method: 'POST',
      body: JSON.stringify(tpl),
    });
  },

  adminSendTestEmail() {
    return apiJson<{ result: { ok?: boolean; error?: string; skipped?: boolean; reason?: string } }>(
      '/api/admin/emails/test',
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  adminGetHealth(full = false) {
    return apiJson<{
      health: {
        status: string;
        categories: Array<{ name: string; status: string; detail: string; action?: string }>;
        recentErrors?: Array<Record<string, unknown>>;
      };
    }>(`/api/admin/health${full ? '?full=1' : ''}`);
  },

  adminRepairSheets(forceFormulaRepair = false) {
    return apiJson<{ result: { ok: boolean; checkedCount: number; results: Array<Record<string, unknown>> } }>(
      '/api/admin/health/repair-sheets',
      { method: 'POST', body: JSON.stringify({ forceFormulaRepair }) }
    );
  },

  adminResolveNotes(mode: 'ALL' | 'OPEN' = 'ALL') {
    return apiJson<{ ok: boolean; resolvedCount: number }>('/api/admin/health/resolve-notes', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  },
};
