import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { API_BASE_URL } from '../api/client';
import {
  isUsableClientId,
  mapAuthErrorToStructured,
  maskClientId,
  NativeOAuthError,
  type StructuredAuthError,
} from './authErrors';

export { NativeOAuthError, type StructuredAuthError };

export interface GoogleAuthConfigSummary {
  platform: string;
  environment: 'EXPO_GO' | 'DEV_NATIVE' | 'PREVIEW_OR_PROD_NATIVE' | 'WEB';
  authLibrary: '@react-native-google-signin/google-signin';
  clientIdPresent: {
    web: boolean;
    android: boolean;
    ios: boolean;
  };
  clientIdSuffixOnly: {
    web: string;
    android: string;
    ios: string;
  };
  redirectUri: string;
  scheme: string | string[];
  responseType: 'id_token';
  scopes: string[];
  usePKCE: boolean;
  androidPackage: string;
  iosBundleIdentifier: string;
  appVersion: string;
  apiBaseUrl: string;
  isExpoGo: boolean;
  googleConfigured: boolean;
  webClientId?: string;
  androidClientId?: string;
  iosClientId?: string;
}

export function isRunningInExpoGo(): boolean {
  return (
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === 'expo'
  );
}

export function isDevLoginAllowed(): boolean {
  const explicitEnv = (process.env.EXPO_PUBLIC_ENVIRONMENT || '').trim().toUpperCase();
  return Boolean(__DEV__) && explicitEnv !== 'PRODUCTION';
}

/**
 * Inspects public Google OAuth & native SDK configuration cleanly without exposing tokens or secrets.
 */
export function buildGoogleAuthConfig(): GoogleAuthConfigSummary {
  const rawWeb = (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim();
  const rawAndroid = (process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '').trim();
  const rawIos = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '').trim();
  const isExpoGo = isRunningInExpoGo();

  const webPresent = isUsableClientId(rawWeb);
  const androidPresent = isUsableClientId(rawAndroid);
  const iosPresent = isUsableClientId(rawIos);

  const scheme = Constants.expoConfig?.scheme || 'snapnpay';
  const appVersion = Constants.expoConfig?.version || '1.0.0';
  const androidPackage = Constants.expoConfig?.android?.package || 'org.godreams.snapnpay';
  const iosBundleIdentifier = Constants.expoConfig?.ios?.bundleIdentifier || 'org.godreams.snapnpay';

  const platformConfigured =
    Platform.OS === 'ios'
      ? webPresent && iosPresent
      : webPresent;

  return {
    platform: Platform.OS,
    environment:
      Platform.OS === 'web'
        ? 'WEB'
        : isExpoGo
          ? 'EXPO_GO'
          : __DEV__
            ? 'DEV_NATIVE'
            : 'PREVIEW_OR_PROD_NATIVE',
    authLibrary: '@react-native-google-signin/google-signin',
    clientIdPresent: {
      web: webPresent,
      android: androidPresent,
      ios: iosPresent,
    },
    clientIdSuffixOnly: {
      web: maskClientId(rawWeb),
      android: maskClientId(rawAndroid),
      ios: maskClientId(rawIos),
    },
    redirectUri:
      Platform.OS === 'web'
        ? 'web-not-supported-in-native-sdk'
        : 'native-google-play-services (no browser redirectUri)',
    scheme,
    responseType: 'id_token',
    scopes: ['openid', 'profile', 'email'],
    usePKCE: false,
    androidPackage,
    iosBundleIdentifier,
    appVersion,
    apiBaseUrl: API_BASE_URL,
    isExpoGo,
    googleConfigured: platformConfigured,
    webClientId: webPresent ? rawWeb : undefined,
    androidClientId: androidPresent ? rawAndroid : undefined,
    iosClientId: iosPresent ? rawIos : undefined,
  };
}

/**
 * Logs DEV-only non-secret OAuth diagnostics (never logs tokens, JWT, or secrets).
 */
export function logDevAuthConfig(cfg: GoogleAuthConfigSummary): void {
  if (!__DEV__) return;
  console.log('[SnapNPay OAUTH DIAGNOSTIC]', {
    platform: cfg.platform,
    clientIdPresent: cfg.clientIdPresent,
    clientIdSuffixOnly: cfg.clientIdSuffixOnly,
    redirectUri: cfg.redirectUri,
    scheme: cfg.scheme,
    responseType: cfg.responseType,
    scopes: cfg.scopes,
    usePKCE: cfg.usePKCE,
    environment: cfg.environment,
    appVersion: cfg.appVersion,
    androidPackage: cfg.androidPackage,
    iosBundleIdentifier: cfg.iosBundleIdentifier,
    apiBaseUrl: cfg.apiBaseUrl,
  });
}

let configuredWebClientId: string | null = null;

export function configureNativeGoogleSignIn(cfg: GoogleAuthConfigSummary): void {
  if (Platform.OS === 'web' || cfg.isExpoGo || !cfg.googleConfigured || !cfg.webClientId) {
    return;
  }
  if (configuredWebClientId === cfg.webClientId) return;
  GoogleSignin.configure({
    webClientId: cfg.webClientId,
    iosClientId: cfg.iosClientId,
    scopes: ['email', 'profile'],
    offlineAccess: false,
  });
  configuredWebClientId = cfg.webClientId;
}

export async function signInWithGoogleNative(cfg: GoogleAuthConfigSummary): Promise<{ idToken: string }> {
  if (cfg.isExpoGo) {
    throw new NativeOAuthError(
      'SNP-OAUTH-002',
      'Native Google Sign-In requires a SnapNPay Development Build (not Expo Go).',
      'Expo Go lacks native Google Sign-In and org.godreams.snapnpay signing.'
    );
  }
  if (Platform.OS === 'web') {
    throw new NativeOAuthError(
      'SNP-OAUTH-001',
      'Use the SnapNPay Web Portal or Android/iOS app for Google Sign-In.'
    );
  }
  if (!cfg.googleConfigured || !cfg.webClientId) {
    throw new NativeOAuthError(
      'SNP-OAUTH-001',
      'Google OAuth configuration is incomplete (missing Web/Platform Client ID).'
    );
  }

  configureNativeGoogleSignIn(cfg);

  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const result = await GoogleSignin.signIn();
    if (result.type === 'cancelled') {
      throw new NativeOAuthError('SNP-OAUTH-003', 'Google authentication was cancelled.');
    }
    const idToken = String(result.data?.idToken || '').trim();
    if (!idToken) {
      throw new NativeOAuthError(
        'SNP-OAUTH-001',
        'Google Sign-In succeeded but did not return an ID token.',
        'Check EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID matches a Google Web OAuth Client ID.'
      );
    }
    return { idToken };
  } catch (err) {
    if (err instanceof NativeOAuthError) throw err;
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) {
        throw new NativeOAuthError('SNP-OAUTH-003', 'Google authentication was cancelled.');
      }
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new NativeOAuthError(
          'SNP-OAUTH-001',
          'Google Play Services is unavailable or outdated on this device.'
        );
      }
      const msg = String(err.message || '');
      if (
        err.code === '10' ||
        err.code === 'DEVELOPER_ERROR' ||
        msg.toUpperCase().includes('DEVELOPER_ERROR')
      ) {
        throw new NativeOAuthError(
          'SNP-OAUTH-002',
          'Android OAuth SHA-1 or package configuration mismatch for org.godreams.snapnpay.',
          msg
        );
      }
      throw new NativeOAuthError('SNP-OAUTH-001', msg || 'Google Sign-In failed.', String(err.code));
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new NativeOAuthError('SNP-OAUTH-001', rawMsg || 'Google Sign-In failed.');
  }
}

export async function signOutNativeGoogleSafely(): Promise<void> {
  if (Platform.OS === 'web' || isRunningInExpoGo()) return;
  try {
    if (GoogleSignin.hasPreviousSignIn()) {
      await GoogleSignin.signOut();
    }
  } catch {
    // Clearing local SnapNPay session token still proceeds even if native signOut throws.
  }
}

export function formatAuthErrorForUser(err: unknown): StructuredAuthError {
  return mapAuthErrorToStructured(err, API_BASE_URL);
}
