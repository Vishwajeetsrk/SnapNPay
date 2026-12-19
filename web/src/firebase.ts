import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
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

export async function signInWebGoogle(): Promise<{ firebaseIdToken: string } | null> {
  const auth = getFirebaseAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    const firebaseIdToken = await cred.user.getIdToken(true);
    return { firebaseIdToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = (err as { message?: string })?.message || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google Sign-In window was closed. Tap Google Sign-In again or sign in with Work Email.');
    }
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try {
        await signInWithRedirect(auth, provider);
        return null;
      } catch {
        throw new Error('Google Sign-In popup was blocked by browser. Please allow popups for websnapnpay.vercel.app or sign in with Work Email.');
      }
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(`Domain (${window.location.hostname}) is not authorized in Firebase Console. Add ${window.location.hostname} to Authorized Domains in Firebase Console -> Auth -> Settings.`);
    }
    throw new Error(`Google Sign-In error (${code || 'auth/error'}): ${msg || 'Unable to complete Google authentication.'}`);
  }
}

export async function consumeWebGoogleRedirectResult(): Promise<{ firebaseIdToken: string } | null> {
  if (!isFirebaseWebConfigured()) return null;
  const auth = getFirebaseAuthInstance();
  const result = await getRedirectResult(auth);
  if (!result?.user) return null;
  const firebaseIdToken = await result.user.getIdToken(true);
  return { firebaseIdToken };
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
