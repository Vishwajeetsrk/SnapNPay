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

// Note: Babel transform-inline-environment-variables ONLY inlines static dot-notation
// `process.env.<KEY>` accesses at bundle time (never dynamic `process.env[key]`).
function pickEnv(primaryVal: string | undefined, legacyVal: string | undefined): string {
  const p = (primaryVal || '').trim();
  if (p) return p;
  return (legacyVal || '').trim();
}

export function getAppEnvironmentMode(): AppEnvironmentMode {
  const raw = pickEnv(process.env.SNAPNPAY_ENVIRONMENT, process.env.EXPO_PUBLIC_ENVIRONMENT).toUpperCase();
  if (raw === 'PRODUCTION' || raw === 'PROD') return 'PRODUCTION';
  if (raw === 'STAGING' || raw === 'PREVIEW') return 'STAGING';
  if (raw === 'DEV' || raw === 'DEVELOPMENT') return 'DEV';
  return __DEV__ ? 'DEV' : 'PRODUCTION';
}

export function getPublicApiUrl(): string {
  const rawUrl = pickEnv(process.env.SNAPNPAY_API_URL, process.env.EXPO_PUBLIC_API_URL);
  const envMode = getAppEnvironmentMode();
  const isAndroidEmulator = Boolean(__DEV__) && Platform.OS === 'android' && !rawUrl;
  return validateApiEndpointUrlCore(rawUrl || undefined, envMode, isAndroidEmulator);
}

export function getPublicGoogleClientIds(): { webClientId?: string; androidClientId?: string; iosClientId?: string } {
  const clean = (v: string) => (v && !v.startsWith('your-') && v.includes('.apps.googleusercontent.com') ? v : undefined);
  return {
    webClientId: clean(pickEnv(process.env.SNAPNPAY_GOOGLE_WEB_CLIENT_ID, process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID)),
    androidClientId: clean(
      pickEnv(process.env.SNAPNPAY_GOOGLE_ANDROID_CLIENT_ID, process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID)
    ),
    iosClientId: clean(pickEnv(process.env.SNAPNPAY_GOOGLE_IOS_CLIENT_ID, process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID)),
  };
}
