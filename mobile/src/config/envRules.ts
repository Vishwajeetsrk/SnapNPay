export type AppEnvironmentMode = 'DEV' | 'STAGING' | 'PRODUCTION';

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(localhost|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

const SENSITIVE_KEY_RE =
  /^(authorization|cookie|set-cookie|token|id_token|idtoken|access_token|refresh_token|x-api-key|password)$/i;

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const clean = hostname.trim().replace(/^\[|\]$/g, '');
  if (!clean) return false;
  return PRIVATE_OR_LOCAL_HOST_RE.test(clean);
}

function parseEndpointUrlParts(raw: string): { protocol: string; hostname: string; port: string } | null {
  const m = raw.match(/^([a-zA-Z][a-zA-Z\d+.-]*):\/\/([^/?#]+)(?:[/?#].*)?$/);
  if (!m) return null;
  const protocol = `${m[1].toLowerCase()}:`;
  const authority = m[2].replace(/^[^@]+@/, '');
  let hostname = authority;
  let port = '';
  if (authority.startsWith('[')) {
    const bracketEnd = authority.indexOf(']');
    if (bracketEnd < 0) return null;
    hostname = authority.slice(0, bracketEnd + 1);
    const rest = authority.slice(bracketEnd + 1);
    if (rest) {
      if (!/^:\d+$/.test(rest)) return null;
      port = rest.slice(1);
    }
  } else {
    const colonIdx = authority.indexOf(':');
    if (colonIdx >= 0) {
      hostname = authority.slice(0, colonIdx);
      const rawPort = authority.slice(colonIdx + 1);
      if (!/^\d+$/.test(rawPort)) return null;
      port = rawPort;
    }
  }
  if (!hostname || /\s/.test(hostname)) return null;
  return { protocol, hostname, port };
}

export function validateApiEndpointUrl(
  rawUrl: string | undefined,
  envMode: AppEnvironmentMode,
  isAndroidEmulator = false
): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    if (envMode !== 'DEV') {
      throw new Error(`SNP-CONFIG-001: SNAPNPAY_API_URL is required in ${envMode}.`);
    }
    return isAndroidEmulator ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
  }

  const parsed = parseEndpointUrlParts(trimmed);
  if (!parsed) {
    throw new Error('SNP-CONFIG-001: API URL must be a valid URL.');
  }

  if (parsed.port === '8081') {
    throw new Error(
      'SNP-NET-001: API URL cannot target port 8081 (build bundler). Point API URL to the SnapNPay HTTPS backend.'
    );
  }

  if (envMode !== 'DEV') {
    if (parsed.protocol !== 'https:') {
      throw new Error(`SNP-CONFIG-002: ${envMode} builds require an HTTPS backend URL.`);
    }
    if (isPrivateOrLocalHostname(parsed.hostname)) {
      throw new Error(`SNP-CONFIG-002: ${envMode} builds cannot target local or LAN addresses.`);
    }
  }

  return trimmed;
}

export function redactHeadersForDevLog(headers: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    safe[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : v;
  }
  return safe;
}

export function formatNetworkFailureMessage(
  _targetUrl: string,
  envMode: AppEnvironmentMode
): { errorCode: string; message: string } {
  if (envMode === 'DEV') {
    return {
      errorCode: 'SNP-DEV-NET-001',
      message: 'Unable to reach local development API server. Verify backend (port 4000) is running.',
    };
  }
  return {
    errorCode: 'SNP-NET-001',
    message: 'SnapNPay is temporarily unavailable. Please check your internet connection and try again.',
  };
}
