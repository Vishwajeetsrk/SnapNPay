import { getPublicApiUrl } from '../config/environment';
import { getSessionToken } from '../services/secureSession';
import type { MobileDocument, MobileUser } from '../types/models';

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
};
