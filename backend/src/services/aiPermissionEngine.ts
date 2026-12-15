import { AuthError } from '../middleware/auth.ts';
import type { UserRecord } from '../types/domain.ts';
import type { AiPermissionMatrix, AiRiskLevel } from '../types/aiOps.ts';

export const HARD_DISALLOWED_OPERATIONS = new Set([
  'delete_organization',
  'export_secrets',
  'reveal_api_keys',
  'reveal_passwords',
  'disable_security_controls',
  'bypass_rbac',
]);

export const DEFAULT_AI_PERMISSIONS: AiPermissionMatrix = {
  gmailRead: true,
  gmailDraft: true,
  gmailSendWhitelisted: false,
  driveRead: true,
  driveRepairLinks: true,
  driveCreateFolders: true,
  sheetsRead: true,
  sheetsSafeRepair: true,
  sheetsAdminEdit: true,
  appsScriptInspect: true,
  appsScriptPatch: false,
  codeRead: true,
  codeTest: true,
  gitBranchCommit: false,
  deploymentInspect: true,
  deploymentDeploy: false,
  autoSafeRepair: false,
  superAdminEmails: [],
};

export function isAuthorizedAiAdmin(user: UserRecord, perms?: AiPermissionMatrix): boolean {
  if (!user.active) return false;
  if (user.role === 'ADMIN') return true;
  if (perms?.superAdminEmails?.some((e) => e.trim().toLowerCase() === user.email.trim().toLowerCase())) {
    return true;
  }
  return false;
}

export function assertAiAdmin(user: UserRecord, perms?: AiPermissionMatrix): void {
  if (!isAuthorizedAiAdmin(user, perms)) {
    throw new AuthError(
      403,
      'SNP-AUTH-005',
      'AI Operations Center is restricted strictly to authorized SnapNPay Administrators.'
    );
  }
}

export function isSuperAdminUser(user: UserRecord, perms: AiPermissionMatrix): boolean {
  if (!isAuthorizedAiAdmin(user, perms)) return false;
  if (!perms.superAdminEmails || perms.superAdminEmails.length === 0) {
    return user.role === 'ADMIN';
  }
  return perms.superAdminEmails.some((e) => e.trim().toLowerCase() === user.email.trim().toLowerCase());
}

export function evaluateToolPermission(params: {
  user: UserRecord;
  toolName: string;
  risk: AiRiskLevel;
  permissionKey?: keyof AiPermissionMatrix;
  requiresSuperAdmin?: boolean;
  perms: AiPermissionMatrix;
}): { allowed: boolean; requiresApproval: boolean; reason?: string } {
  const { user, toolName, risk, permissionKey, requiresSuperAdmin, perms } = params;

  if (!isAuthorizedAiAdmin(user, perms)) {
    return { allowed: false, requiresApproval: false, reason: 'Admin role required.' };
  }
  if (HARD_DISALLOWED_OPERATIONS.has(toolName)) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Operation "${toolName}" is permanently blocked by global security policy.`,
    };
  }
  if (requiresSuperAdmin && !isSuperAdminUser(user, perms)) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: 'Super Admin authorization required for this sensitive operation.',
    };
  }
  if (permissionKey && perms[permissionKey] === false) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Capability "${String(permissionKey)}" is currently disabled in AI Operations Permissions.`,
    };
  }
  if (risk === 'LEVEL_3_HIGH_IMPACT' || risk === 'LEVEL_4_DESTRUCTIVE') {
    return { allowed: true, requiresApproval: true };
  }
  if (risk === 'LEVEL_2_SAFE_REPAIR' && !perms.autoSafeRepair) {
    return { allowed: true, requiresApproval: true };
  }
  return { allowed: true, requiresApproval: false };
}
