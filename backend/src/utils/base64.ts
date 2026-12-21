import { ValidationError } from '../services/validationService.ts';

export interface NormalizedBase64Payload {
  mimeType: string;
  rawBase64: string;
}

const DATA_URL_PREFIX_RE = /^data:([^;,\s]+)?(?:;[^,]*?)?;base64,/i;

/**
 * Strips one or more `data:<mime>;base64,` prefixes so double-prefixed payloads
 * never occur, and validates that the resulting Base64 body is non-empty and well-formed.
 */
export function normalizeBase64Payload(
  rawContent: string,
  fallbackMimeType = 'application/octet-stream'
): NormalizedBase64Payload {
  let working = String(rawContent || '').trim();
  let detectedMime = '';

  // Strip repeated data URL prefixes defensively (e.g. data:image/jpeg;base64,data:image/jpeg;base64,...)
  while (DATA_URL_PREFIX_RE.test(working)) {
    const match = working.match(DATA_URL_PREFIX_RE);
    if (match && match[1] && !detectedMime) {
      detectedMime = match[1].trim().toLowerCase();
    }
    working = working.replace(DATA_URL_PREFIX_RE, '').trim();
  }

  const rawBase64 = working.replace(/\s+/g, '');
  if (!rawBase64) {
    throw new ValidationError('Uploaded file content is empty.');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64) || rawBase64.length % 4 === 1) {
    throw new ValidationError('Uploaded file content is not valid Base64.');
  }

  const mimeType = detectedMime || String(fallbackMimeType || 'application/octet-stream').trim().toLowerCase();
  return { mimeType, rawBase64 };
}
