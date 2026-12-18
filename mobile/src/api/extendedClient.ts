import { getPublicApiUrl } from '../config/environment';
import { getSessionToken } from '../services/secureSession';
import type { MobileBranding, MobileDocument, MobileDropdownOption, MobileUser } from '../types/models';

export interface MobileEmailTemplate {
  templateKey: string;
  enabled: boolean;
  recipientsRule: string;
  subjectTemplate: string;
  bodyTemplate: string;
}

async function mobileExtendedRequest<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  retriesLeft = 1
): Promise<T> {
  const baseUrl = getPublicApiUrl().replace(/\/+$/, '');
  const token = await getSessionToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55_000);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string } & T;
    if (!res.ok || json.ok === false) {
      if ((res.status === 502 || res.status === 503) && retriesLeft > 0) {
        return mobileExtendedRequest<T>(path, method, body, retriesLeft - 1);
      }
      throw new Error(json.message || json.error || `Request failed (${res.status})`);
    }
    return json;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isAbort = (err instanceof Error && err.name === 'AbortError') || /aborted|timeout/i.test(msg);
    if (retriesLeft > 0 && !isAbort && /network|fetch/i.test(msg)) {
      return mobileExtendedRequest<T>(path, method, body, retriesLeft - 1);
    }
    if (isAbort) {
      throw new Error('Request timed out after 55s. Google Workspace may still be waking up — please retry.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const mobileExtendedApi = {
  updateProfile(patch: { name?: string; avatarUrl?: string }) {
    return mobileExtendedRequest<{ user: MobileUser }>('/api/profile', 'PATCH', patch);
  },

  uploadDocument(payload: {
    filename: string;
    mimeType: string;
    base64Content: string;
    kind: 'BILL' | 'GPAY' | 'COMMENT';
    recordId?: string;
    billNumber?: number;
  }) {
    return mobileExtendedRequest<{ document: MobileDocument }>('/api/documents/upload', 'POST', payload);
  },

  adminSaveUserExtended(user: Record<string, unknown>) {
    return mobileExtendedRequest<{ user: MobileUser }>('/api/admin/users', 'POST', user);
  },

  adminSaveDropdownExtended(opt: Record<string, unknown>) {
    return mobileExtendedRequest<{ option: MobileDropdownOption }>('/api/admin/lists', 'POST', opt);
  },

  adminUpdateBrandingFull(patch: Record<string, unknown>) {
    return mobileExtendedRequest<{ branding: MobileBranding }>('/api/admin/branding', 'PUT', patch);
  },

  adminListEmailTemplates() {
    return mobileExtendedRequest<{ items: MobileEmailTemplate[] }>('/api/admin/email-templates');
  },

  adminSaveEmailTemplate(tpl: MobileEmailTemplate) {
    return mobileExtendedRequest<{ template: MobileEmailTemplate }>('/api/admin/email-templates', 'POST', tpl);
  },

  adminGetHealth(full = false) {
    return mobileExtendedRequest<{
      health: {
        status: string;
        categories: Array<{ name: string; status: string; detail: string; action?: string }>;
      };
    }>(`/api/admin/health${full ? '?full=1' : ''}`);
  },

  adminRepairSheets(forceFormulaRepair = false) {
    return mobileExtendedRequest<{ result: { ok: boolean; checkedCount: number } }>(
      '/api/admin/health/repair-sheets',
      'POST',
      { forceFormulaRepair }
    );
  },

  adminResolveNotes(mode: 'ALL' | 'OPEN' = 'ALL') {
    return mobileExtendedRequest<{ ok: boolean; resolvedCount: number }>(
      '/api/admin/health/resolve-notes',
      'POST',
      { mode }
    );
  },

  adminSendTestEmail() {
    return mobileExtendedRequest<{ result: { ok?: boolean; error?: string; skipped?: boolean; reason?: string } }>(
      '/api/admin/emails/test',
      'POST',
      {}
    );
  },
};
