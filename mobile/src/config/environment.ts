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

function readPublicEnv(primaryKey: string, legacyKey: string): string {
  const p = (process.env[primaryKey] || '').trim();
  if (p) return p;
  return (process.env[legacyKey] || '').trim();
}

export function getAppEnvironmentMode(): AppEnvironmentMode {
  const raw = readPublicEnv('SNAPNPAY_ENVIRONMENT', 'EXPO_PUBLIC_ENVIRONMENT').toUpperCase();
  if (raw === 'PRODUCTION' || raw === 'PROD') return 'PRODUCTION';
  if (raw === 'STAGING' || raw === 'PREVIEW') return 'STAGING';
  if (raw === 'DEV' || raw === 'DEVELOPMENT') return 'DEV';
  return __DEV__ ? 'DEV' : 'PRODUCTION';
}

export function getPublicApiUrl(): string {
  const rawUrl = readPublicEnv('SNAPNPAY_API_URL', 'EXPO_PUBLIC_API_URL');
  const envMode = getAppEnvironmentMode();
  const isAndroidEmulator = Boolean(__DEV__) && Platform.OS === 'android' && !rawUrl;
  return validateApiEndpointUrlCore(rawUrl || undefined, envMode, isAndroidEmulator);
}

export function getPublicGoogleClientIds(): { webClientId?: string; androidClientId?: string; iosClientId?: string } {
  const clean = (v: string) => (v && !v.startsWith('your-') && v.includes('.apps.googleusercontent.com') ? v : undefined);
  return {
    webClientId: clean(readPublicEnv('SNAPNPAY_GOOGLE_WEB_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID')),
    androidClientId: clean(readPublicEnv('SNAPNPAY_GOOGLE_ANDROID_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID')),
    iosClientId: clean(readPublicEnv('SNAPNPAY_GOOGLE_IOS_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID')),
  };
}
