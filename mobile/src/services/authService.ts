import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { API_BASE_URL } from '../api/client';
import {
  isUsableClientId,
  mapAuthErrorToStructured,
  maskClientId,
  NativeOAuthError,
  type StructuredAuthError,
} from './authErrors';

interface GoogleSigninModuleLike {
  GoogleSignin: {
    configure(options: {
      webClientId?: string;
      iosClientId?: string;
      scopes?: string[];
      offlineAccess?: boolean;
    }): void;
    hasPlayServices(options?: { showPlayServicesUpdateDialog?: boolean }): Promise<boolean>;
    signIn(): Promise<{ type?: string; data?: { idToken?: string | null } | null }>;
    hasPreviousSignIn(): boolean;
    signOut(): Promise<null>;
  };
  isErrorWithCode(err: unknown): err is { code: string; message?: string };
  statusCodes: {
    SIGN_IN_CANCELLED: string;
    PLAY_SERVICES_NOT_AVAILABLE: string;
  };
}

let cachedNativeModule: GoogleSigninModuleLike | null | undefined;

/**
 * Loads @react-native-google-signin/google-signin lazily so Expo Go and Web
 * never execute TurboModuleRegistry.getEnforcing('RNGoogleSignin') on startup.
 */
function getNativeGoogleSigninModule(): GoogleSigninModuleLike | null {
  if (Platform.OS === 'web' || isRunningInExpoGo()) return null;
  if (cachedNativeModule !== undefined) return cachedNativeModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedNativeModule = require('@react-native-google-signin/google-signin') as GoogleSigninModuleLike;
  } catch {
    cachedNativeModule = null;
  }
  return cachedNativeModule;
}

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
  const mod = getNativeGoogleSigninModule();
  if (!mod) return;
  mod.GoogleSignin.configure({
    webClientId: cfg.webClientId,
    iosClientId: cfg.iosClientId,
    scopes: ['email', 'profile'],
    offlineAccess: false,
  });
  configuredWebClientId = cfg.webClientId;
}

async function signInWithGoogleWeb(webClientId: string): Promise<{ idToken: string }> {
  type GisWindow = {
    document?: {
      createElement(tag: string): {
        src?: string;
        async?: boolean;
        defer?: boolean;
        onload?: (() => void) | null;
        onerror?: (() => void) | null;
      };
      head?: { appendChild(el: unknown): void };
      getElementById(id: string): unknown;
    };
    google?: {
      accounts?: {
        id?: {
          initialize(opts: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
            use_fedcm_for_prompt?: boolean;
          }): void;
          prompt(cb?: (notif: {
            isNotDisplayed?: () => boolean;
            isSkippedMoment?: () => boolean;
            getNotDisplayedReason?: () => string;
            getSkippedReason?: () => string;
          }) => void): void;
        };
      };
    };
  };

  const g = globalThis as unknown as GisWindow;
  if (!g.document?.head) {
    throw new NativeOAuthError(
      'SNP-OAUTH-001',
      'Browser Google Sign-In is unavailable in this runtime. Use the SnapNPay Web Portal or Android/iOS build.'
    );
  }

  if (!g.google?.accounts?.id) {
    await new Promise<void>((resolve, reject) => {
      const script = g.document!.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new NativeOAuthError('SNP-OAUTH-001', 'Could not load Google Sign-In script in browser.'));
      g.document!.head!.appendChild(script);
    });
  }

  return new Promise<{ idToken: string }>((resolve, reject) => {
    const idApi = g.google?.accounts?.id;
    if (!idApi) {
      reject(new NativeOAuthError('SNP-OAUTH-001', 'Google Identity Services did not initialize in browser.'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new NativeOAuthError(
          'SNP-OAUTH-002',
          'Google browser prompt did not appear (verify this browser origin is added to Authorized JavaScript Origins in Google Cloud Console).'
        )
      );
    }, 25000);

    idApi.initialize({
      client_id: webClientId,
      use_fedcm_for_prompt: true,
      callback: (resp) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const token = String(resp?.credential || '').trim();
        if (!token) {
          reject(new NativeOAuthError('SNP-OAUTH-001', 'Google did not return an ID token.'));
          return;
        }
        resolve({ idToken: token });
      },
    });

    idApi.prompt((notif) => {
      if (settled) return;
      if (notif?.isNotDisplayed?.() || notif?.isSkippedMoment?.()) {
        settled = true;
        clearTimeout(timer);
        const reason = notif.getNotDisplayedReason?.() || notif.getSkippedReason?.() || 'suppressed';
        reject(
          new NativeOAuthError(
            'SNP-OAUTH-002',
            `Google browser prompt was blocked (${reason}). Ensure this URL origin is authorized for EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID or open the Google Workspace Web Portal.`
          )
        );
      }
    });
  });
}

export async function signInWithGoogleNative(cfg: GoogleAuthConfigSummary): Promise<{ idToken: string }> {
  if (cfg.isExpoGo) {
    throw new NativeOAuthError(
      'SNP-OAUTH-002',
      'Native Google Sign-In requires a SnapNPay Development or Preview build (not Expo Go). Build an APK/IPA via EAS Build, or use DEV Login with a local DEV backend.'
    );
  }
  if (!cfg.googleConfigured || !cfg.webClientId) {
    throw new NativeOAuthError(
      'SNP-OAUTH-001',
      'Google OAuth configuration is incomplete (missing Web/Platform Client ID).'
    );
  }
  if (Platform.OS === 'web') {
    return signInWithGoogleWeb(cfg.webClientId);
  }

  const mod = getNativeGoogleSigninModule();
  if (!mod) {
    throw new NativeOAuthError(
      'SNP-OAUTH-002',
      'Native Google Sign-In binary module is missing in this build. Rebuild with EAS Build (Android/iOS) instead of Expo Go.'
    );
  }

  configureNativeGoogleSignIn(cfg);

  try {
    if (Platform.OS === 'android') {
      await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const result = await mod.GoogleSignin.signIn();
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
    if (mod.isErrorWithCode(err)) {
      if (err.code === mod.statusCodes.SIGN_IN_CANCELLED) {
        throw new NativeOAuthError('SNP-OAUTH-003', 'Google authentication was cancelled.');
      }
      if (err.code === mod.statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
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
  const mod = getNativeGoogleSigninModule();
  if (!mod) return;
  try {
    if (mod.GoogleSignin.hasPreviousSignIn()) {
      await mod.GoogleSignin.signOut();
    }
  } catch {
    // Clearing local SnapNPay session token still proceeds even if native signOut throws.
  }
}

export function formatAuthErrorForUser(err: unknown): StructuredAuthError {
  return mapAuthErrorToStructured(err, API_BASE_URL);
}
