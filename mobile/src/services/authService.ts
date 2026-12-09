import { Platform } from 'react-native';
import {
  getAppEnvironmentMode,
  getPublicApiUrl,
  getPublicGoogleClientIds,
} from '../config/environment';
import {
  isUsableClientId,
  mapAuthErrorToStructured,
  maskClientId,
  NativeOAuthError,
  type StructuredAuthError,
} from './authErrors';
import { configureGoogleSignIn, signOutFirebaseAndGoogle } from './firebaseAuth';

export { NativeOAuthError, type StructuredAuthError };

export interface GoogleAuthConfigSummary {
  platform: string;
  environment: 'DEV' | 'STAGING' | 'PRODUCTION';
  clientIdPresent: { web: boolean; android: boolean; ios: boolean };
  clientIdSuffixOnly: { web: string; android: string; ios: string };
  scheme: string;
  androidPackage: string;
  iosBundleIdentifier: string;
  apiBaseUrl: string;
  googleConfigured: boolean;
  webClientId?: string;
  androidClientId?: string;
  iosClientId?: string;
}

export function buildGoogleAuthConfig(): GoogleAuthConfigSummary {
  const ids = getPublicGoogleClientIds();
  const webPresent = isUsableClientId(ids.webClientId || '');
  const androidPresent = isUsableClientId(ids.androidClientId || '');
  const iosPresent = isUsableClientId(ids.iosClientId || '');

  return {
    platform: Platform.OS,
    environment: getAppEnvironmentMode(),
    clientIdPresent: {
      web: webPresent,
      android: androidPresent,
      ios: iosPresent,
    },
    clientIdSuffixOnly: {
      web: maskClientId(ids.webClientId || ''),
      android: maskClientId(ids.androidClientId || ''),
      ios: maskClientId(ids.iosClientId || ''),
    },
    scheme: 'snapnpay',
    androidPackage: 'org.godreams.snapnpay',
    iosBundleIdentifier: 'org.godreams.snapnpay',
    apiBaseUrl: getPublicApiUrl(),
    googleConfigured: Platform.OS === 'ios' ? webPresent && iosPresent : webPresent,
    webClientId: ids.webClientId,
    androidClientId: ids.androidClientId,
    iosClientId: ids.iosClientId,
  };
}

export function configureNativeGoogleSignIn(cfg: GoogleAuthConfigSummary): void {
  if (!cfg.googleConfigured || !cfg.webClientId) return;
  configureGoogleSignIn(cfg.webClientId, cfg.iosClientId);
}

export async function signOutNativeGoogleSafely(): Promise<void> {
  await signOutFirebaseAndGoogle();
}

export function formatAuthErrorForUser(err: unknown): StructuredAuthError {
  return mapAuthErrorToStructured(err, getPublicApiUrl());
}
