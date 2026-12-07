export type AppEnvironmentMode = 'DEV' | 'STAGING' | 'PRODUCTION';

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(localhost|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

const SENSITIVE_KEY_RE =
  /^(authorization|cookie|set-cookie|token|id_token|idtoken|access_token|refresh_token|x-api-key)$/i;

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const clean = hostname.trim().replace(/^\[|\]$/g, '');
  if (!clean) return false;
  return PRIVATE_OR_LOCAL_HOST_RE.test(clean);
}

export function validateApiEndpointUrl(
  rawUrl: string | undefined,
  envMode: AppEnvironmentMode,
  isAndroidEmulator = false
): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    if (envMode !== 'DEV') {
      throw new Error(`SNP-CONFIG-001: EXPO_PUBLIC_API_URL is required in ${envMode}.`);
    }
    return isAndroidEmulator ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('SNP-CONFIG-001: EXPO_PUBLIC_API_URL must be a valid URL.');
  }

  if (parsed.port === '8081') {
    throw new Error(
      'SNP-DEV-NET-001: EXPO_PUBLIC_API_URL cannot use port 8081 (Metro bundler). Point API URL to backend port 4000 or an HTTPS backend.'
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
  targetUrl: string,
  envMode: AppEnvironmentMode
): { errorCode: string; message: string } {
  if (envMode !== 'DEV') {
    return {
      errorCode: 'SNP-NET-001',
      message: 'SnapNPay is temporarily unavailable. Please check your internet connection and try again.',
    };
  }
  return {
    errorCode: 'SNP-DEV-NET-001',
    message: `Development server unavailable. SnapNPay cannot connect to ${targetUrl}. Check that Metro (port 8081) or the local backend (port 4000) is running and reachable on Wi-Fi or via npx expo start --tunnel. Error: SNP-DEV-NET-001`,
  };
}
