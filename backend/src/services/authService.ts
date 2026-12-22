import type { BackendEnv } from '../config/env.ts';
import { AuthError } from '../middleware/auth.ts';
import type { IDataRepository } from '../repositories/types.ts';
import { verifyFirebaseIdToken, type FirebaseTokenVerifier } from './firebaseService.ts';
import { validateEmail } from '../services/validationService.ts';
import type { UserRecord } from '../types/domain.ts';
import { newUuid, signJwt } from '../utils/crypto.ts';

export interface VerifiedGoogleClaims {
  email: string;
  emailVerified: boolean;
  aud: string;
  iss: string;
  exp: number;
  hd?: string;
  picture?: string;
  name?: string;
}

export type GoogleTokenVerifier = (idToken: string) => Promise<VerifiedGoogleClaims>;

export async function defaultGoogleTokenVerifier(idToken: string): Promise<VerifiedGoogleClaims> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new AuthError(401, 'SNP-AUTH-G01', 'Google ID token verification failed.');
    }
    const data = (await res.json()) as Record<string, string>;
    return {
      email: String(data.email || '').trim().toLowerCase(),
      emailVerified: String(data.email_verified || '') === 'true',
      aud: String(data.aud || ''),
      iss: String(data.iss || ''),
      exp: Number(data.exp || 0),
      hd: data.hd ? String(data.hd).toLowerCase() : undefined,
      picture: data.picture ? String(data.picture) : undefined,
      name: data.name ? String(data.name) : undefined,
    };
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError(503, 'SNP-AUTH-G00', 'Unable to verify Google ID token right now.');
  } finally {
    clearTimeout(timer);
  }
}

export class AuthService {
  private readonly env: BackendEnv;
  private readonly repo: IDataRepository;
  private readonly verifyGoogleToken: GoogleTokenVerifier;
  private readonly verifyFirebaseToken: FirebaseTokenVerifier;

  constructor(
    env: BackendEnv,
    repo: IDataRepository,
    verifyGoogleToken: GoogleTokenVerifier = defaultGoogleTokenVerifier,
    verifyFirebaseToken?: FirebaseTokenVerifier
  ) {
    this.env = env;
    this.repo = repo;
    this.verifyGoogleToken = verifyGoogleToken;
    this.verifyFirebaseToken = verifyFirebaseToken || ((tok) => verifyFirebaseIdToken(tok, env));
  }

  async login(body: Record<string, unknown>): Promise<{ token: string; user: UserRecord; authMethod: string }> {
    let email: string;
    let avatarPicture: string | undefined;
    let authMethod = 'DEV_EMAIL';

    const firebaseIdToken = typeof body.firebaseIdToken === 'string' ? body.firebaseIdToken.trim() : '';
    const googleIdToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';

    if (firebaseIdToken) {
      const claims = await this.verifyFirebaseToken(firebaseIdToken);
      if (!claims.email || !claims.emailVerified) {
        throw new AuthError(401, 'SNP-AUTH-FB04', 'Please verify your email address before signing in.');
      }
      email = validateEmail(claims.email);
      avatarPicture = claims.picture;
      authMethod = claims.provider === 'google.com' ? 'FIREBASE_GOOGLE' : 'FIREBASE_EMAIL';
    } else if (googleIdToken) {
      const claims = await this.verifyGoogleToken(googleIdToken);
      const nowSec = Math.floor(Date.now() / 1000);
      const validIss = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
      if (!claims.email || !claims.emailVerified) {
        throw new AuthError(401, 'SNP-AUTH-G02', 'Google account email is missing or unverified.');
      }
      if (!validIss) {
        throw new AuthError(401, 'SNP-AUTH-G03', 'Invalid Google token issuer.');
      }
      if (!claims.exp || claims.exp <= nowSec) {
        throw new AuthError(401, 'SNP-AUTH-G04', 'Google ID token has expired.');
      }
      const allowedClientIds = this.env.googleClientId
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
      if (this.env.environment !== 'DEV' && !allowedClientIds.length) {
        throw new AuthError(401, 'SNP-AUTH-G05', 'Google client ID verification is not configured.');
      }
      if (allowedClientIds.length && !allowedClientIds.includes(claims.aud)) {
        throw new AuthError(401, 'SNP-AUTH-G05', 'Google ID token audience mismatch.');
      }
      if (claims.hd && this.env.allowedDomains.length && !this.env.allowedDomains.includes(claims.hd)) {
        throw new AuthError(403, 'SNP-AUTH-003', 'Only official work email accounts are allowed.');
      }
      email = validateEmail(claims.email);
      avatarPicture = claims.picture;
      authMethod = 'GOOGLE_OIDC';
    } else {
      if (this.env.environment !== 'DEV') {
        throw new AuthError(401, 'SNP-AUTH-001', 'Firebase ID token or Google Sign-In idToken is required.');
      }
      email = validateEmail(body.email);
    }

    const domain = email.split('@')[1] || '';
    if (this.env.allowedDomains.length && !this.env.allowedDomains.includes(domain)) {
      throw new AuthError(403, 'SNP-AUTH-003', 'Only official work email accounts are allowed.');
    }

    let user = await this.repo.findUserByEmail(email);
    if (!user || !user.active) {
      throw new AuthError(403, 'SNP-AUTH-004', 'Access Denied: Only users created and authorized by Admin can access SnapNPay.');
    }
    const hasCustomUploadedAvatar = Boolean(
      user.avatarUrl &&
      !/^https:\/\/[^/]*?(googleusercontent\.com|ggpht\.com)\//i.test(user.avatarUrl)
    );
    if (avatarPicture && !hasCustomUploadedAvatar && avatarPicture !== user.avatarUrl) {
      try {
        const profileCapable = this.repo as unknown as {
          updateUserProfile?: (email: string, patch: { avatarUrl?: string }) => Promise<UserRecord>;
        };
        if (typeof profileCapable.updateUserProfile === 'function') {
          user = await profileCapable.updateUserProfile(user.email, { avatarUrl: avatarPicture });
        } else {
          user = await this.repo.upsertUser({ ...user, avatarUrl: avatarPicture });
        }
      } catch (err) {
        console.warn('[AuthService] Avatar sync skipped:', err instanceof Error ? err.message : err);
      }
    }

    const token = signJwt(
      {
        sub: user.userId,
        email: user.email,
        role: user.role,
        name: user.name,
        sheetName: user.sheetName,
        driveFolderId: user.driveFolderId,
        notesFolderId: user.notesFolderId,
        defaultProject: user.defaultProject,
        active: true,
      },
      this.env.jwtSecret
    );
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: user.userId,
        actorEmail: user.email,
        action: 'USER_LOGIN',
        entity: 'AUTH',
        entityId: user.userId,
        oldStatus: '',
        newStatus: authMethod,
        metadata: '',
        timestamp: new Date().toISOString(),
      });
    } catch (ignore) {}

    return { token, user, authMethod };
  }
}
