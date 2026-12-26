import { Platform } from 'react-native';
import auth, { type FirebaseAuthTypes } from '@react-native-firebase/auth';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { NativeOAuthError } from './authErrors';

let configuredWebClientId: string | null = null;

export function configureGoogleSignIn(webClientId?: string, iosClientId?: string): void {
  if (!webClientId || configuredWebClientId === webClientId) return;
  GoogleSignin.configure({
    webClientId,
    iosClientId,
    scopes: ['email', 'profile'],
    offlineAccess: false,
  });
  configuredWebClientId = webClientId;
}

export async function signInWithFirebaseEmail(
  email: string,
  password: string
): Promise<{ firebaseIdToken: string; firebaseUser: FirebaseAuthTypes.User }> {
  const cred = await auth().signInWithEmailAndPassword(email.trim().toLowerCase(), password);
  const firebaseIdToken = await cred.user.getIdToken(true);
  return { firebaseIdToken, firebaseUser: cred.user };
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  await auth().sendPasswordResetEmail(email.trim().toLowerCase());
}

export async function sendCurrentUserVerificationEmail(): Promise<void> {
  const cur = auth().currentUser;
  if (!cur) throw new Error('Sign in first to send a verification email.');
  await cur.sendEmailVerification();
}

export async function reloadCurrentFirebaseUser(): Promise<FirebaseAuthTypes.User | null> {
  const cur = auth().currentUser;
  if (!cur) return null;
  await cur.reload();
  return auth().currentUser;
}

export async function getFreshFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const cur = auth().currentUser;
  if (!cur) return null;
  return cur.getIdToken(forceRefresh);
}

export function subscribeFirebaseAuthChanges(
  onChange: (user: FirebaseAuthTypes.User | null) => void
): () => void {
  return auth().onIdTokenChanged(onChange);
}

export async function signInWithGoogleViaFirebase(
  webClientId?: string,
  iosClientId?: string
): Promise<{ firebaseIdToken?: string; googleIdToken: string }> {
  if (!webClientId) {
    throw new NativeOAuthError(
      'SNP-OAUTH-001',
      'Google Sign-In is missing the Web Client ID configuration.'
    );
  }
  configureGoogleSignIn(webClientId, iosClientId);
  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const res = await GoogleSignin.signIn();
    if (res.type === 'cancelled') {
      throw new NativeOAuthError('SNP-OAUTH-003', 'Google sign-in was cancelled.');
    }
    const googleIdToken = res.data?.idToken || '';
    if (!googleIdToken) {
      throw new NativeOAuthError('SNP-OAUTH-002', 'Google did not return an ID token.');
    }
    try {
      const credential = auth.GoogleAuthProvider.credential(googleIdToken);
      const fbRes = await auth().signInWithCredential(credential);
      const firebaseIdToken = await fbRes.user.getIdToken(true);
      return { firebaseIdToken, googleIdToken };
    } catch {
      // Backend also verifies direct Google ID tokens if Firebase client config is unavailable.
      return { googleIdToken };
    }
  } catch (err) {
    if (err instanceof NativeOAuthError) throw err;
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) {
        throw new NativeOAuthError('SNP-OAUTH-003', 'Google sign-in was cancelled.');
      }
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new NativeOAuthError('SNP-OAUTH-002', 'Google Play Services unavailable on this device.');
      }
      if (String(err.code) === '10' || /DEVELOPER_ERROR/i.test(String(err.message || ''))) {
        throw new NativeOAuthError(
          'SNP-OAUTH-002',
          'Google Sign-In SHA-1 fingerprint is not registered for org.godreams.snapnpay in Firebase Console.'
        );
      }
      throw new NativeOAuthError('SNP-OAUTH-002', err.message || `Google OAuth error (${err.code}).`);
    }
    throw new NativeOAuthError('SNP-OAUTH-002', err instanceof Error ? err.message : 'Google Sign-In failed.');
  }
}

export async function signOutFirebaseAndGoogle(): Promise<void> {
  try {
    if (auth().currentUser) {
      await auth().signOut();
    }
  } catch {
    // Non-fatal
  }
  try {
    if (GoogleSignin.hasPreviousSignIn()) {
      await GoogleSignin.signOut();
    }
  } catch {
    // Non-fatal
  }
}
