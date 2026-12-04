import type { BackendEnv } from '../config/env.ts';
import { AuthError } from '../middleware/auth.ts';
import type { IDataRepository } from '../repositories/types.ts';
import type { UserRecord } from '../types/domain.ts';
import { newUuid, signJwt } from '../utils/crypto.ts';
import { validateEmail } from '../services/validationService.ts';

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
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetch(url);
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
}

export class AuthService {
  private readonly env: BackendEnv;
  private readonly repo: IDataRepository;
  private readonly verifyGoogleToken: GoogleTokenVerifier;

  constructor(
    env: BackendEnv,
    repo: IDataRepository,
    verifyGoogleToken: GoogleTokenVerifier = defaultGoogleTokenVerifier
  ) {
    this.env = env;
    this.repo = repo;
    this.verifyGoogleToken = verifyGoogleToken;
  }

  async login(body: Record<string, unknown>): Promise<{ token: string; user: UserRecord }> {
    let email: string;
    let googlePicture: string | undefined;
    const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';

    if (idToken) {
      const claims = await this.verifyGoogleToken(idToken);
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
      googlePicture = claims.picture;
      if (this.env.environment === 'DEV') {
        console.log(`[AuthService] Google OIDC verified domain=${email.split('@')[1] || ''} audSuffix=...${String(claims.aud || '').slice(-12)}`);
      }
    } else {
      if (this.env.environment !== 'DEV') {
        throw new AuthError(401, 'SNP-AUTH-001', 'Google Sign-In idToken is required.');
      }
      email = validateEmail(body.email);
    }

    const domain = email.split('@')[1] || '';
    if (this.env.allowedDomains.length && !this.env.allowedDomains.includes(domain)) {
      throw new AuthError(403, 'SNP-AUTH-003', 'Only official work email accounts are allowed.');
    }

    let user = await this.repo.findUserByEmail(email);
    if (!user || !user.active) {
      throw new AuthError(403, 'SNP-AUTH-004', 'User account is missing or inactive.');
    }
    if (googlePicture && googlePicture !== user.avatarUrl) {
      user = await this.repo.upsertUser({ ...user, avatarUrl: googlePicture });
    }

    const token = signJwt({ sub: user.userId, email: user.email, role: user.role }, this.env.jwtSecret);
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: 'USER_LOGIN',
      entity: 'AUTH',
      entityId: user.userId,
      oldStatus: '',
      newStatus: idToken ? 'GOOGLE_OIDC' : 'DEV_EMAIL',
      metadata: '',
      timestamp: new Date().toISOString(),
    });

    return { token, user };
  }
}
