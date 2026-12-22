import crypto from 'node:crypto';
import type { BackendEnv } from '../config/env.ts';
import { AuthError } from '../middleware/auth.ts';
import type { UserRole } from '../types/domain.ts';

export interface VerifiedFirebaseClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  provider?: string;
}

export type FirebaseTokenVerifier = (idToken: string) => Promise<VerifiedFirebaseClaims>;

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { keys: Record<string, string>; expiresAt: number } | null = null;
let firebaseAppInitialized = false;
let firebaseAdminAuth: {
  verifyIdToken(token: string, checkRevoked?: boolean): Promise<Record<string, unknown>>;
  getUserByEmail(email: string): Promise<{ uid: string; disabled: boolean }>;
  createUser(props: {
    email: string;
    displayName?: string;
    password?: string;
    disabled?: boolean;
    emailVerified?: boolean;
  }): Promise<{ uid: string }>;
  updateUser(
    uid: string,
    props: { displayName?: string; password?: string; disabled?: boolean; emailVerified?: boolean }
  ): Promise<unknown>;
  generatePasswordResetLink(email: string): Promise<string>;
} | null = null;
let firebaseAdminMessaging: {
  sendEachForMulticast(msg: {
    tokens: string[];
    data?: Record<string, string>;
    notification?: { title: string; body: string };
  }): Promise<{ successCount: number; failureCount: number }>;
} | null = null;

async function ensureFirebaseAdmin(env: BackendEnv): Promise<boolean> {
  if (firebaseAppInitialized) return Boolean(firebaseAdminAuth);
  firebaseAppInitialized = true;

  const hasCert = Boolean(env.firebaseProjectId && env.firebaseClientEmail && env.firebasePrivateKey);
  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  if (!hasCert && !hasAdc) return false;

  try {
    const appMod = await import('firebase-admin/app');
    const authMod = await import('firebase-admin/auth');
    const msgMod = await import('firebase-admin/messaging');
    if (!appMod.getApps().length) {
      if (hasCert) {
        appMod.initializeApp({
          credential: appMod.cert({
            projectId: env.firebaseProjectId,
            clientEmail: env.firebaseClientEmail,
            privateKey: env.firebasePrivateKey.replace(/\\n/g, '\n'),
          }),
          projectId: env.firebaseProjectId,
        });
      } else {
        appMod.initializeApp({ projectId: env.firebaseProjectId || undefined });
      }
    }
    firebaseAdminAuth = authMod.getAuth() as unknown as typeof firebaseAdminAuth;
    firebaseAdminMessaging = msgMod.getMessaging() as unknown as typeof firebaseAdminMessaging;
    return true;
  } catch (err) {
    console.warn('[firebase] Admin SDK initialization skipped:', err instanceof Error ? err.message : err);
    return false;
  }
}

async function fetchFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && cachedCerts.expiresAt > Date.now()) {
    return cachedCerts.keys;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(FIREBASE_CERTS_URL, { signal: controller.signal });
    if (!res.ok) {
      throw new AuthError(503, 'SNP-AUTH-FB00', 'Unable to fetch Firebase public signing certificates.');
    }
    const keys = (await res.json()) as Record<string, string>;
    const cc = res.headers.get('cache-control') || '';
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Math.min(3600_000, Math.max(60_000, Number(maxAgeMatch[1]) * 1000)) : 300_000;
    cachedCerts = { keys, expiresAt: Date.now() + ttlMs };
    return keys;
  } finally {
    clearTimeout(timer);
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

export async function verifyFirebaseTokenWithPublicCerts(
  idToken: string,
  projectId: string
): Promise<VerifiedFirebaseClaims> {
  const parts = String(idToken || '').trim().split('.');
  if (parts.length !== 3) {
    throw new AuthError(401, 'SNP-AUTH-FB01', 'Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  } catch {
    throw new AuthError(401, 'SNP-AUTH-FB01', 'Invalid Firebase ID token payload.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new AuthError(401, 'SNP-AUTH-FB01', 'Unsupported Firebase token algorithm.');
  }

  const certs = await fetchFirebasePublicCerts();
  const pem = certs[header.kid];
  if (!pem) {
    throw new AuthError(401, 'SNP-AUTH-FB01', 'Unknown Firebase signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(pem, signature)) {
    throw new AuthError(401, 'SNP-AUTH-FB01', 'Invalid Firebase token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp || 0);
  const authTime = Number(payload.auth_time || 0);
  const iat = Number(payload.iat || 0);
  const sub = String(payload.sub || '').trim();
  const aud = String(payload.aud || '').trim();
  const iss = String(payload.iss || '').trim();
  const expectedIss = `https://securetoken.google.com/${projectId}`;

  if (!projectId || aud !== projectId || iss !== expectedIss || !sub) {
    throw new AuthError(401, 'SNP-AUTH-FB02', 'Firebase token project or issuer mismatch.');
  }
  if (!exp || exp <= nowSec || iat > nowSec + 300 || authTime > nowSec + 300) {
    throw new AuthError(401, 'SNP-AUTH-FB03', 'Firebase session expired. Please sign in again.');
  }

  const email = String(payload.email || '').trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  if (!email || !emailVerified) {
    throw new AuthError(401, 'SNP-AUTH-FB04', 'Please verify your email address before signing in.');
  }

  const firebaseMeta = (payload.firebase || {}) as { sign_in_provider?: string };
  return {
    uid: sub,
    email,
    emailVerified,
    name: payload.name ? String(payload.name) : undefined,
    picture: payload.picture ? String(payload.picture) : undefined,
    provider: firebaseMeta.sign_in_provider,
  };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  env: BackendEnv
): Promise<VerifiedFirebaseClaims> {
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (hasAdmin && firebaseAdminAuth) {
    try {
      const decoded = await firebaseAdminAuth.verifyIdToken(idToken, true);
      const email = String(decoded.email || '').trim().toLowerCase();
      const emailVerified = decoded.email_verified === true;
      if (!email || !emailVerified) {
        throw new AuthError(401, 'SNP-AUTH-FB04', 'Please verify your email address before signing in.');
      }
      const fb = (decoded.firebase || {}) as { sign_in_provider?: string };
      return {
        uid: String(decoded.uid || decoded.sub || ''),
        email,
        emailVerified,
        name: decoded.name ? String(decoded.name) : undefined,
        picture: decoded.picture ? String(decoded.picture) : undefined,
        provider: fb.sign_in_provider,
      };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError(401, 'SNP-AUTH-FB01', err instanceof Error ? err.message : 'Firebase token invalid.');
    }
  }

  const projectId = env.firebaseProjectId;
  if (!projectId) {
    throw new AuthError(401, 'SNP-AUTH-FB05', 'FIREBASE_PROJECT_ID is not configured on backend.');
  }
  return verifyFirebaseTokenWithPublicCerts(idToken, projectId);
}

/**
 * Syncs admin user changes (displayName, enabled/disabled) with Firebase Authentication when Admin SDK credentials exist.
 */
export async function syncFirebaseAuthUser(
  env: BackendEnv,
  email: string,
  name: string,
  active: boolean,
  _role: UserRole,
  password?: string
): Promise<{ synced: boolean; uid?: string; passwordUpdated?: boolean; error?: string }> {
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (!hasAdmin || !firebaseAdminAuth) {
    if (password) {
      throw new Error('Firebase Admin SDK is not configured on the server to set user passwords. Use Reset Password email or configure FIREBASE_SERVICE_ACCOUNT_JSON.');
    }
    return { synced: false };
  }

  try {
    try {
      const existing = await firebaseAdminAuth.getUserByEmail(email);
      await firebaseAdminAuth.updateUser(existing.uid, {
        displayName: name,
        disabled: !active,
        ...(password ? { password, emailVerified: true } : {}),
      });
      return { synced: true, uid: existing.uid, passwordUpdated: Boolean(password) };
    } catch (lookupErr) {
      const code = (lookupErr as { code?: string })?.code || '';
      if (code === 'auth/user-not-found') {
        const created = await firebaseAdminAuth.createUser({
          email,
          displayName: name,
          disabled: !active,
          emailVerified: Boolean(password),
          ...(password ? { password } : {}),
        });
        return { synced: true, uid: created.uid, passwordUpdated: Boolean(password) };
      }
      throw lookupErr;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (password) {
      throw new Error(`Unable to set Firebase password: ${msg}`);
    }
    console.warn('[firebase] syncFirebaseAuthUser skipped:', msg);
    return { synced: false, error: msg };
  }
}

export async function generateFirebasePasswordResetLink(
  env: BackendEnv,
  email: string,
  name: string,
  role: UserRole
): Promise<{ adminConfigured: boolean; resetUrl?: string }> {
  const hasAdmin = await ensureFirebaseAdmin(env);
  if (!hasAdmin || !firebaseAdminAuth) {
    return { adminConfigured: false };
  }
  await syncFirebaseAuthUser(env, email, name, true, role);
  const resetUrl = await firebaseAdminAuth.generatePasswordResetLink(email.trim().toLowerCase());
  return { adminConfigured: true, resetUrl };
}

export async function dispatchFcmNotification(
  env: BackendEnv,
  tokens: string[],
  data: Record<string, string>,
  notification?: { title: string; body: string }
): Promise<{ sent: number; failed: number }> {
  const cleanTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
  if (!cleanTokens.length) return { sent: 0, failed: 0 };

  const hasAdmin = await ensureFirebaseAdmin(env);
  if (!hasAdmin || !firebaseAdminMessaging) {
    return { sent: 0, failed: 0 };
  }
  try {
    const res = await firebaseAdminMessaging.sendEachForMulticast({
      tokens: cleanTokens,
      data,
      ...(notification ? { notification } : {}),
    });
    return { sent: res.successCount, failed: res.failureCount };
  } catch (err) {
    console.warn('[firebase] FCM dispatch failed:', err instanceof Error ? err.message : err);
    return { sent: 0, failed: cleanTokens.length };
  }
}
