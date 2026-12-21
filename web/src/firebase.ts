import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'snapnpay-30e78.firebaseapp.com').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'snapnpay-30e78').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
};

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
  const app: FirebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  return getAuth(app);
}

export async function signInWebEmailPassword(email: string, password: string): Promise<{ firebaseIdToken: string; emailVerified: boolean }> {
  const auth = getFirebaseAuthInstance();
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  const firebaseIdToken = await cred.user.getIdToken(true);
  return { firebaseIdToken, emailVerified: cred.user.emailVerified };
}

const GOOGLE_REDIRECT_PENDING_KEY = 'snapnpay_google_redirect_pending';

function mapGoogleAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('AUTH_GOOGLE_CANCELLED: Google Sign-In window was closed. Tap Continue with Google again or sign in with Work Email.');
  }
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
    return new Error('AUTH_GOOGLE_POPUP_BLOCKED: Google Sign-In popup was blocked by your browser. Please allow popups or wait for redirect.');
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

export async function signInWebGoogle(): Promise<{ firebaseIdToken: string } | null> {
  const auth = getFirebaseAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
    const firebaseIdToken = await cred.user.getIdToken(true);
    return { firebaseIdToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try {
        try { window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1'); } catch { /* ignore */ }
        await signInWithRedirect(auth, provider);
        return null;
      } catch (redirErr) {
        try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
        throw mapGoogleAuthError(redirErr);
      }
    }
    throw mapGoogleAuthError(err);
  }
}

export async function consumeWebGoogleRedirectResult(): Promise<{ firebaseIdToken: string } | null> {
  if (!isFirebaseWebConfigured()) return null;
  const auth = getFirebaseAuthInstance();
  const pendingRedirect = isGoogleRedirectPending();
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
      const firebaseIdToken = await result.user.getIdToken(true);
      return { firebaseIdToken };
    }
    // Wait for Firebase Auth initialization via onAuthStateChanged so returning redirect sessions are never missed.
    const resolvedUser = await new Promise<import('firebase/auth').User | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub();
          resolve(auth.currentUser);
        }
      }, 3000);
      const unsub = onAuthStateChanged(auth, (fbUser) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(fbUser);
        }
      });
    });
    try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
    if (resolvedUser && (pendingRedirect || resolvedUser.providerData.some((p) => p.providerId === 'google.com'))) {
      const firebaseIdToken = await resolvedUser.getIdToken(true);
      return { firebaseIdToken };
    }
    if (pendingRedirect && !resolvedUser) {
      throw new Error('AUTH_FIREBASE_SESSION_MISSING: Google sign-in returned without an active Firebase session. Please try again.');
    }
    return null;
  } catch (err) {
    try { window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch { /* ignore */ }
    if (err instanceof Error && err.message.startsWith('AUTH_')) throw err;
    throw mapGoogleAuthError(err);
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
