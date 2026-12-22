import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'snapnpay-30e78.firebaseapp.com').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'snapnpay-30e78').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
};

let authSingleton: Auth | null = null;
let redirectConsumePromise: Promise<{ firebaseIdToken: string } | null> | null = null;

function isConfiguredValue(val: string): boolean {
  const clean = val.trim();
  return Boolean(clean) && !clean.startsWith('your-') && !clean.includes('REPLACE');
}

export function isFirebaseWebConfigured(): boolean {
  return (
    isConfiguredValue(firebaseConfig.apiKey) &&
    isConfiguredValue(firebaseConfig.projectId) &&
    isConfiguredValue(firebaseConfig.authDomain)
  );
}

function getFirebaseAuthInstance(): Auth {
  if (!isFirebaseWebConfigured()) {
    throw new Error('Firebase Web API Key missing. Please set VITE_FIREBASE_API_KEY in environment or build settings.');
  }
  if (authSingleton) return authSingleton;
  const app: FirebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  try {
    authSingleton = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    authSingleton = getAuth(app);
  }
  return authSingleton;
}

export async function signInWebEmailPassword(email: string, password: string): Promise<{ firebaseIdToken: string; emailVerified: boolean }> {
  const auth = getFirebaseAuthInstance();
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  const firebaseIdToken = await cred.user.getIdToken(true);
  return { firebaseIdToken, emailVerified: cred.user.emailVerified };
}

const GOOGLE_REDIRECT_PENDING_KEY = 'snapnpay_google_redirect_pending';

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function mapGoogleAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('AUTH_GOOGLE_CANCELLED: Google Sign-In window was closed. Tap Continue with Google again or sign in with Work Email.');
  }
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
    return new Error(
      'AUTH_GOOGLE_POPUP_BLOCKED: Your browser blocked the Google Sign-In popup. Allow popups for this site and tap Try Google Popup, or sign in with Work Email & Password.'
    );
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(`AUTH_GOOGLE_UNAUTHORIZED_DOMAIN: Domain (${window.location.hostname}) is not authorized in Firebase Console.`);
  }
  return new Error(`AUTH_GOOGLE_REDIRECT_FAILED (${code || 'auth/error'}): ${msg || 'Unable to complete Google authentication.'}`);
}

export function isGoogleRedirectPending(): boolean {
  try {
    return window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export async function signInWebGooglePopupOnly(): Promise<{ firebaseIdToken: string }> {
  const auth = getFirebaseAuthInstance();
  const provider = createGoogleProvider();
  try {
    const cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
    redirectConsumePromise = null;
    const firebaseIdToken = await cred.user.getIdToken(true);
    return { firebaseIdToken };
  } catch (err) {
    throw mapGoogleAuthError(err);
  }
}

export async function exchangeGoogleIdTokenViaFirebase(googleIdToken: string): Promise<{ firebaseIdToken?: string; idToken: string }> {
  if (!isFirebaseWebConfigured()) {
    return { idToken: googleIdToken };
  }
  try {
    const auth = getFirebaseAuthInstance();
    const credential = GoogleAuthProvider.credential(googleIdToken);
    const cred = await signInWithCredential(auth, credential);
    const firebaseIdToken = await cred.user.getIdToken(true);
    return { firebaseIdToken, idToken: googleIdToken };
  } catch {
    return { idToken: googleIdToken };
  }
}

let gsiScriptPromise: Promise<void> | null = null;

export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No browser window.'));
  const g = (window as unknown as { google?: { accounts?: { id?: unknown } } }).google;
  if (g?.accounts?.id) return Promise.resolve();
  if (gsiScriptPromise) return gsiScriptPromise;
  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[data-snapnpay-gsi="1"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.snapnpayGsi = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Sign-In script.'));
    document.head.appendChild(script);
  });
  return gsiScriptPromise;
}

export async function signInWebGoogle(options?: {
  allowCrossOriginRedirect?: boolean;
}): Promise<{ firebaseIdToken: string } | null> {
  const auth = getFirebaseAuthInstance();
  const provider = createGoogleProvider();
  try {
    const cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
    redirectConsumePromise = null;
    const firebaseIdToken = await cred.user.getIdToken(true);
    return { firebaseIdToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const isSameOriginAuth =
      typeof window !== 'undefined' &&
      firebaseConfig.authDomain.toLowerCase() === window.location.hostname.toLowerCase();
    if (
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') &&
      (isSameOriginAuth || options?.allowCrossOriginRedirect)
    ) {
      try {
        try { window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1'); } catch { /* ignore */ }
        redirectConsumePromise = null;
        await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
        return null;
      } catch (redirErr) {
        try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
        throw mapGoogleAuthError(redirErr);
      }
    }
    throw mapGoogleAuthError(err);
  }
}

async function waitForAuthenticatedGoogleUser(auth: Auth, pendingRedirect: boolean): Promise<User | null> {
  try {
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
  } catch {
    // Continue to listener fallback
  }
  if (auth.currentUser) return auth.currentUser;
  if (!pendingRedirect) return null;

  return new Promise<User | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        unsub();
        resolve(auth.currentUser);
      }
    }, 3500);
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      // Never settle early on the initial null emission while redirect/storage hydration is still in flight.
      if (!settled && fbUser) {
        settled = true;
        clearTimeout(timer);
        unsub();
        resolve(fbUser);
      }
    });
  });
}

export async function consumeWebGoogleRedirectResult(): Promise<{ firebaseIdToken: string } | null> {
  if (!isFirebaseWebConfigured()) return null;
  if (redirectConsumePromise) return redirectConsumePromise;

  const pendingRedirect = isGoogleRedirectPending();
  redirectConsumePromise = (async () => {
    const auth = getFirebaseAuthInstance();
    try {
      try {
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
      } catch {
        // Ignore authStateReady errors and still check getRedirectResult
      }

      const result = await getRedirectResult(auth, browserPopupRedirectResolver);
      if (result?.user) {
        try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
        const firebaseIdToken = await result.user.getIdToken(true);
        return { firebaseIdToken };
      }

      const resolvedUser = await waitForAuthenticatedGoogleUser(auth, pendingRedirect);
      try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }

      if (resolvedUser && (pendingRedirect || resolvedUser.providerData.some((p) => p.providerId === 'google.com'))) {
        const firebaseIdToken = await resolvedUser.getIdToken(true);
        return { firebaseIdToken };
      }

      if (pendingRedirect && !resolvedUser) {
        throw new Error(
          'AUTH_FIREBASE_SESSION_MISSING: Your browser blocked cross-site redirect storage after Google sign-in. Tap "Continue with Google" again (allow popups if prompted) or sign in with your Work Email & Password.'
        );
      }
      return null;
    } catch (err) {
      try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
      if (err instanceof Error && err.message.startsWith('AUTH_')) throw err;
      throw mapGoogleAuthError(err);
    }
  })();

  try {
    return await redirectConsumePromise;
  } finally {
    redirectConsumePromise = null;
  }
}

export async function sendWebPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuthInstance();
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function resendWebVerification(): Promise<void> {
  const auth = getFirebaseAuthInstance();
  if (!auth.currentUser) throw new Error('Sign in first.');
  await sendEmailVerification(auth.currentUser);
}

export async function signOutWebFirebase(): Promise<void> {
  if (!isFirebaseWebConfigured()) return;
  try {
    const auth = getFirebaseAuthInstance();
    await signOut(auth);
  } catch {
    // Ignore when already signed out
  }
}
