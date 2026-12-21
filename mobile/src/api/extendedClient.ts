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

  async uploadDocument(
    payload: {
      filename: string;
      mimeType: string;
      base64Content: string;
      kind: 'BILL' | 'GPAY' | 'COMMENT';
      recordId?: string;
      billNumber?: number;
    },
    onProgress?: (pct: number) => void
  ): Promise<{ document: MobileDocument }> {
    if (typeof XMLHttpRequest === 'undefined') {
      return mobileExtendedRequest<{ document: MobileDocument }>('/api/documents/upload', 'POST', payload);
    }
    const baseUrl = getPublicApiUrl().replace(/\/+$/, '');
    const token = await getSessionToken();
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${baseUrl}/api/documents/upload`);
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
            document?: MobileDocument;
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
                : `Request failed (${xhr.status})`
            );
            reject(new Error(`${detail} (${code} • Ref: ${refId})`));
          }
        } catch {
          reject(new Error(`Upload failed with HTTP ${xhr.status} (Ref: ${refId}).`));
        }
      };
      xhr.onabort = () =>
        reject(new Error('Upload was interrupted before completing. Tap Retry to resume.'));
      xhr.ontimeout = () =>
        reject(new Error('Upload timed out after 55s while waiting for Google Drive verification. Tap Retry safely.'));
      xhr.onerror = () => {
        const refId = `SNP-UPLOAD-${Date.now().toString(36).slice(-4).toUpperCase()}`;
        reject(new Error(`Upload could not reach SnapNPay (${baseUrl}). Check server connectivity or tap Retry. (Ref: ${refId})`));
      };
      xhr.send(JSON.stringify(payload));
    });
  },

  deleteRecord(reimbursementId: string) {
    return mobileExtendedRequest<{ ok: boolean; deleted: boolean }>(`/api/records/${encodeURIComponent(reimbursementId)}`, 'DELETE');
  },
};
