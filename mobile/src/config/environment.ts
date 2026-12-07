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

export function validateApiEndpointUrl(
  rawUrl: string | undefined,
  envMode: AppEnvironmentMode = getAppEnvironmentMode()
): string {
  const isAndroidEmulator = Platform.OS === 'android' && Constants.isDevice === false;
  return validateApiEndpointUrlCore(rawUrl, envMode, isAndroidEmulator);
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

  const expoConfigHost = Constants.expoConfig?.hostUri;
  const expoGoHost = (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig?.debuggerHost;
  const manifestHost = (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
    .manifest2?.extra?.expoClient?.hostUri;
  const rawHostUri = String(expoConfigHost || expoGoHost || manifestHost || '').trim();

  if (!rawHostUri) {
    return {
      metroUrl: null,
      metroHost: null,
      metroPort: null,
      networkMode: 'Hosted HTTPS (No Metro)',
      resolved: false,
    };
  }

  const withoutProtocol = rawHostUri.replace(/^[a-z]+:\/\//i, '').split('/')[0];
  const [hostPart, portPart] = withoutProtocol.split(':');
  const host = (hostPart || '').trim();
  const isTunnel = /\.(exp\.direct|ngrok\.io|ngrok-free\.app|trycloudflare\.com)$/i.test(host);
  const port = portPart ? Number(portPart) : isTunnel ? 443 : 8081;
  const protocol = isTunnel && port === 443 ? 'https' : 'http';
  const metroUrl = port === 443 && protocol === 'https' ? `${protocol}://${host}` : `${protocol}://${host}:${port}`;

  let networkMode: NetworkTransportMode = 'LAN';
  if (isTunnel) {
    networkMode = 'Tunnel';
  } else if (host === '10.0.2.2' || host === 'localhost' || host === '127.0.0.1') {
    networkMode = 'Emulator Loopback';
  }

  return {
    metroUrl,
    metroHost: host || null,
    metroPort: Number.isFinite(port) ? port : null,
    networkMode,
    resolved: Boolean(host),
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
      metroReachable = false;
      metroDetail = `Could not reach Metro at ${metro.metroUrl}. Switch phone & PC to same Wi-Fi, allow TCP 8081 on Private firewall, or run npx expo start --tunnel.`;
    }
  }

  let backendReachable = false;
  let backendHealthOk = false;
  let backendDetail = '';
  try {
    const res = await fetchWithShortTimeout(`${apiBaseUrl}/health`, 5000);
    backendReachable = true;
    const body = (await res.json()) as {
      ok?: boolean;
      service?: string;
      environment?: string;
      version?: string;
    };
    backendHealthOk = Boolean(res.ok && body?.ok === true);
    backendDetail = backendHealthOk
      ? `Backend /health OK (${body.service || 'snapnpay-backend'}, env=${body.environment || 'unknown'}, v=${body.version || '1.0.0'}).`
      : `Backend responded HTTP ${res.status} at ${apiBaseUrl}/health.`;
  } catch {
    backendReachable = false;
    backendHealthOk = false;
    backendDetail = `Could not reach backend at ${apiBaseUrl}/health. Start backend (port 4000) or use 10.0.2.2:4000 on Android Emulator.`;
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
