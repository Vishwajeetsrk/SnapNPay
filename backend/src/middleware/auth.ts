import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
import { verifyFirebaseIdToken, type FirebaseTokenVerifier } from '../services/firebaseService.ts';
import type { UserRecord, UserRole } from '../types/domain.ts';
import { verifyJwt } from '../utils/crypto.ts';

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function authenticateRequest(
  authHeader: string | undefined,
  env: BackendEnv,
  repo: IDataRepository,
  firebaseVerifier?: FirebaseTokenVerifier
): Promise<UserRecord> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AuthError(401, 'SNP-AUTH-001', 'Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  let email = '';

  const jwtClaims = verifyJwt(token, env.jwtSecret);
  if (jwtClaims) {
    email = String(jwtClaims.email || '').trim().toLowerCase();
  } else {
    let tokenAlg = '';
    try {
      const firstSeg = token.split('.')[0] || '';
      if (firstSeg) {
        const hdr = JSON.parse(Buffer.from(firstSeg, 'base64url').toString('utf8')) as { alg?: string };
        tokenAlg = String(hdr.alg || '').toUpperCase();
      }
    } catch {
      tokenAlg = '';
    }
    if (tokenAlg === 'HS256') {
      throw new AuthError(401, 'SNP-AUTH-002', 'Session expired or invalid. Refreshing your sign-in…');
    }
    try {
      const fbClaims = firebaseVerifier
        ? await firebaseVerifier(token)
        : await verifyFirebaseIdToken(token, env);
      email = String(fbClaims.email || '').trim().toLowerCase();
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError(401, 'SNP-AUTH-002', 'Session expired or invalid token.');
    }
  }

  if (!email) {
    throw new AuthError(401, 'SNP-AUTH-002', 'Token did not contain a valid email.');
  }
  const domain = email.split('@')[1] || '';
  if (env.allowedDomains.length && !env.allowedDomains.includes(domain)) {
    throw new AuthError(403, 'SNP-AUTH-003', 'Only official work email accounts are allowed.');
  }

  // Fast-path on stateless serverless invocations for signed SnapNPay JWTs:
  // Apps Script resolveBridgeActor_ still enforces live SnapNPay_Users active & RBAC on every bridge request.
  const driverName = (repo as { driverName?: string }).driverName;
  if (
    jwtClaims &&
    driverName === 'apps_script' &&
    jwtClaims.active === true &&
    typeof jwtClaims.role === 'string' &&
    typeof jwtClaims.sheetName === 'string'
  ) {
    const nowIso = new Date().toISOString();
    return {
      userId: String(jwtClaims.sub || email),
      email,
      name: String(jwtClaims.name || email.split('@')[0]),
      role: jwtClaims.role as UserRole,
      active: true,
      sheetName: String(jwtClaims.sheetName || ''),
      driveFolderId: String(jwtClaims.driveFolderId || ''),
      notesFolderId: jwtClaims.notesFolderId ? String(jwtClaims.notesFolderId) : undefined,
      defaultProject: String(jwtClaims.defaultProject || ''),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const user = await repo.findUserByEmail(email);
  if (!user || !user.active) {
    throw new AuthError(403, 'SNP-AUTH-004', 'User account is missing or inactive.');
  }
  return user;
}

export function requireRole(user: UserRecord, allowed: UserRole[]): void {
  if (!allowed.includes(user.role)) {
    throw new AuthError(403, 'SNP-AUTH-005', 'Insufficient permissions for this operation.');
  }
}

export function isPrivilegedRole(role: UserRole): boolean {
  return role === 'ADMIN' || role === 'FINANCE';
}
