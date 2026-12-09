import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  formatNetworkFailureMessage,
  isPrivateOrLocalHostname,
  redactHeadersForDevLog,
  validateApiEndpointUrl as validateApiEndpointUrlCore,
  type AppEnvironmentMode,
} from './envRules';

export {
  formatNetworkFailureMessage,
  isPrivateOrLocalHostname,
  redactHeadersForDevLog,
  type AppEnvironmentMode,
};
export type DeviceRuntimeKind =
  | 'Android Emulator'
  | 'Android Physical Device'
  | 'iOS Simulator'
  | 'iOS Physical Device'
  | 'Web Browser';
export type NetworkTransportMode =
  | 'Tunnel'
  | 'Emulator Loopback'
  | 'LAN'
  | 'Web Local'
  | 'Hosted HTTPS (No Metro)';

export interface MetroEndpointInfo {
  metroUrl: string | null;
  metroHost: string | null;
  metroPort: number | null;
  networkMode: NetworkTransportMode;
  resolved: boolean;
}

export interface DiagnosticCheckResult {
  metroResolved: boolean;
  metroReachable: boolean | null;
  metroDetail: string;
  backendReachable: boolean;
  backendHealthOk: boolean;
  backendDetail: string;
}

export function getAppEnvironmentMode(): AppEnvironmentMode {
  const raw = String(process.env.EXPO_PUBLIC_ENVIRONMENT || '').trim().toUpperCase();
  if (raw === 'PRODUCTION' || raw === 'PROD') return 'PRODUCTION';
  if (raw === 'STAGING' || raw === 'PREVIEW') return 'STAGING';
  if (raw === 'DEV' || raw === 'DEVELOPMENT') return 'DEV';
  return __DEV__ ? 'DEV' : 'PRODUCTION';
}

export function isDevDiagnosticsAllowed(): boolean {
  return Boolean(__DEV__) && getAppEnvironmentMode() === 'DEV';
}

export function getDeviceRuntimeKind(): DeviceRuntimeKind {
  if (Platform.OS === 'web') return 'Web Browser';
  const isDevice = Constants.isDevice;
  if (Platform.OS === 'android') {
    return isDevice === false ? 'Android Emulator' : 'Android Physical Device';
  }
  if (Platform.OS === 'ios') {
    return isDevice === false ? 'iOS Simulator' : 'iOS Physical Device';
  }
  return 'Android Physical Device';
}

/**
 * Extracts active host IP from Expo Constants hostUri if present.
 */
function getExpoHostIp(): string | null {
  const expoConfigHost = Constants.expoConfig?.hostUri;
  const expoGoHost = (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig?.debuggerHost;
  const manifestHost = (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
    .manifest2?.extra?.expoClient?.hostUri;
  const rawHostUri = String(expoConfigHost || expoGoHost || manifestHost || '').trim();
  if (!rawHostUri) return null;
  const withoutProtocol = rawHostUri.replace(/^[a-z]+:\/\//i, '').split('/')[0];
  const host = withoutProtocol.split(':')[0]?.trim();
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  return host;
}

export function validateApiEndpointUrl(
  rawUrl: string | undefined,
  envMode: AppEnvironmentMode = getAppEnvironmentMode()
): string {
  const isAndroidEmulator = Platform.OS === 'android' && Constants.isDevice === false;
  const validated = validateApiEndpointUrlCore(rawUrl, envMode, isAndroidEmulator);

  if (envMode === 'DEV' && Platform.OS !== 'web' && Constants.isDevice === true) {
    // If testing on physical device in DEV and EXPO_PUBLIC_API_URL specifies localhost,
    // dynamically resolve host IP if Expo hostUri is available.
    try {
      const parsed = new URL(validated);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        const hostIp = getExpoHostIp();
        if (hostIp) {
          return `${parsed.protocol}//${hostIp}:${parsed.port || '4000'}`;
        }
      }
    } catch {
      // Return validated as fallback
    }
  }

  return validated;
}

export function getMetroEndpointInfo(envMode: AppEnvironmentMode = getAppEnvironmentMode()): MetroEndpointInfo {
  if (envMode === 'PRODUCTION') {
    return {
      metroUrl: null,
      metroHost: null,
      metroPort: null,
      networkMode: 'Hosted HTTPS (No Metro)',
      resolved: false,
    };
  }

  if (Platform.OS === 'web') {
    const loc = (globalThis as { location?: { origin?: string; hostname?: string; port?: string } }).location;
    if (loc?.origin) {
      return {
        metroUrl: loc.origin,
        metroHost: loc.hostname || 'localhost',
        metroPort: loc.port ? Number(loc.port) : 8081,
        networkMode: 'Web Local',
        resolved: true,
      };
    }
  }

  const hostIp = getExpoHostIp();
  if (hostIp) {
    const isTunnel = /\.(exp\.direct|ngrok\.io|ngrok-free\.app|trycloudflare\.com)$/i.test(hostIp);
    const port = isTunnel ? 443 : 8081;
    const protocol = isTunnel ? 'https' : 'http';
    const metroUrl = isTunnel ? `${protocol}://${hostIp}` : `${protocol}://${hostIp}:${port}`;
    return {
      metroUrl,
      metroHost: hostIp,
      metroPort: port,
      networkMode: isTunnel ? 'Tunnel' : 'LAN',
      resolved: true,
    };
  }

  // USB ADB Reverse fallback
  const isLoopback = Platform.OS === 'android' && Constants.isDevice === false;
  const fallbackHost = isLoopback ? '10.0.2.2' : 'localhost';
  return {
    metroUrl: `http://${fallbackHost}:8081`,
    metroHost: fallbackHost,
    metroPort: 8081,
    networkMode: isLoopback ? 'Emulator Loopback' : 'LAN',
    resolved: true,
  };
}

async function fetchWithShortTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function runDevConnectivityDiagnostics(apiBaseUrl: string): Promise<DiagnosticCheckResult> {
  const envMode = getAppEnvironmentMode();
  const metro = getMetroEndpointInfo(envMode);

  let metroReachable: boolean | null = null;
  let metroDetail = metro.resolved
    ? `Resolved Metro endpoint ${metro.metroUrl} (${metro.networkMode}).`
    : 'No active Metro dev server host detected in this runtime.';

  if (metro.resolved && metro.metroUrl) {
    try {
      const probePath = metro.networkMode === 'Web Local' ? '/' : '/status';
      const res = await fetchWithShortTimeout(`${metro.metroUrl}${probePath}`, 4000);
      metroReachable = res.ok;
      metroDetail = res.ok
        ? `Metro responded HTTP ${res.status} at ${metro.metroUrl}.`
        : `Metro returned HTTP ${res.status} at ${metro.metroUrl}.`;
    } catch {
      // Retry via localhost if USB ADB reverse is active
      try {
        const altUrl = 'http://localhost:8081/status';
        const altRes = await fetchWithShortTimeout(altUrl, 3000);
        if (altRes.ok) {
          metroReachable = true;
          metroDetail = `Metro responded HTTP ${altRes.status} via USB ADB reverse (http://localhost:8081).`;
        } else {
          metroReachable = false;
          metroDetail = `Could not reach Metro at ${metro.metroUrl} or localhost:8081. Verify Metro (8081) is running.`;
        }
      } catch {
        metroReachable = false;
        metroDetail = `Could not reach Metro at ${metro.metroUrl}. Switch phone & PC to same Wi-Fi, allow TCP 8081 on Private firewall, or run npx expo start --tunnel.`;
      }
    }
  }

  let backendReachable = false;
  let backendHealthOk = false;
  let backendDetail = '';

  const urlsToProbe = [apiBaseUrl];
  const hostIp = getExpoHostIp();
  if (hostIp && !apiBaseUrl.includes(hostIp)) {
    urlsToProbe.push(`http://${hostIp}:4000`);
  }
  if (!apiBaseUrl.includes('localhost') && !apiBaseUrl.includes('127.0.0.1')) {
    urlsToProbe.push('http://localhost:4000');
  }

  for (const url of urlsToProbe) {
    try {
      const res = await fetchWithShortTimeout(`${url}/health`, 5000);
      if (res.ok) {
        backendReachable = true;
        const body = (await res.json()) as {
          ok?: boolean;
          service?: string;
          environment?: string;
          version?: string;
        };
        backendHealthOk = Boolean(body?.ok === true);
        if (backendHealthOk) {
          backendDetail = `Backend /health OK (${body.service || 'snapnpay-backend'}, env=${body.environment || 'unknown'}, v=${body.version || '1.0.0'}) at ${url}.`;
          break;
        }
      }
    } catch {
      // Continue to next probe candidate
    }
  }

  if (!backendHealthOk && !backendDetail) {
    backendDetail = `Could not reach backend at ${apiBaseUrl}/health. Verify backend (port 4000) is running and reachable on Wi-Fi or via USB ADB reverse.`;
  }

  return {
    metroResolved: metro.resolved,
    metroReachable,
    metroDetail,
    backendReachable,
    backendHealthOk,
    backendDetail,
  };
}
