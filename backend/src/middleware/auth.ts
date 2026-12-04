import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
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
  repo: IDataRepository
): Promise<UserRecord> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AuthError(401, 'SNP-AUTH-001', 'Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  const claims = verifyJwt(token, env.jwtSecret);
  if (!claims) {
    throw new AuthError(401, 'SNP-AUTH-002', 'Session expired or invalid token.');
  }

  const email = String(claims.email || '').toLowerCase();
  const domain = email.split('@')[1] || '';
  if (env.allowedDomains.length && !env.allowedDomains.includes(domain)) {
    throw new AuthError(403, 'SNP-AUTH-003', 'Only official work email accounts are allowed.');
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
