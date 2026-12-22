import crypto from 'node:crypto';
import { getSecretFingerprint } from '../config/env.ts';
import { AuthError } from '../middleware/auth.ts';
import { ValidationError } from '../services/validationService.ts';
import { normalizeBase64Payload } from '../utils/base64.ts';
import type {
  AuditLogRecord,
  DocumentRecord,
  DropdownOption,
  EmailDesignConfig,
  EmailTemplateRecord,
  ExpenseRecord,
  OrganizationBranding,
  UserRecord,
  UserRole,
} from '../types/domain.ts';
import { hmacSignature, normalizeAppName, sanitizeHexColor } from '../utils/crypto.ts';
import { MemoryRepository } from './memoryRepository.ts';
import type { PaginatedResult, RecordFilter, UploadedFilePayload } from './types.ts';

const USER_CACHE_TTL_MS = 90_000;
const DROPDOWN_CACHE_TTL_MS = 300_000;
const BRANDING_CACHE_TTL_MS = 180_000;
const RECORDS_CACHE_TTL_MS = 30_000;
const DRIVE_PREVIEW_CACHE_TTL_MS = 60_000;
const AUDITS_CACHE_TTL_MS = 15_000;
const HEALTH_CACHE_TTL_MS = 30_000;

const BRIDGE_ROLES: Record<string, UserRole> = {
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'ADMIN',
  FINANCE: 'FINANCE',
  MANAGER: 'MANAGER',
  EMPLOYEE: 'EMPLOYEE',
  VIEWER: 'VIEWER',
};

export class BridgeError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Signed HMAC-SHA256 bridge connecting this Node API to SnapNPay's deployed Apps Script Web App (`apps-script/bridge.gs`).
 * Transmits { ts, nonce, sig } in the JSON body because Google Apps Script strips custom HTTP request headers.
 */
export class AppsScriptBridgeRepository extends MemoryRepository {
  override readonly driverName = 'apps_script';
  private readonly bridgeUrl: string;
  private readonly sharedSecret: string;
  private readonly serviceActorEmail: string;
  private readonly userCache = new Map<string, { user: UserRecord | null; expiresAt: number }>();
  private usersCache: { users: UserRecord[]; expiresAt: number } | null = null;
  private dropdownCache = new Map<boolean, { options: DropdownOption[]; expiresAt: number }>();
  private dropdownRowNumbers = new Map<string, number>();
  private brandingCache: { branding: OrganizationBranding; expiresAt: number } | null = null;
  private recordsCache = new Map<string, { result: PaginatedResult<ExpenseRecord>; expiresAt: number }>();
  private auditsCache = new Map<string, { result: PaginatedResult<AuditLogRecord>; expiresAt: number }>();
  private healthCache: { result: Record<string, unknown>; expiresAt: number } | null = null;

  constructor(bridgeUrl: string, sharedSecret: string, serviceActorEmail = '') {
    super();
    this.bridgeUrl = bridgeUrl;
    this.sharedSecret = sharedSecret;
    this.serviceActorEmail = serviceActorEmail.trim().toLowerCase();
  }

  private mapBridgeException(code: string | undefined, message: string): Error {
    const cleanMsg = String(message || '').trim();
    const match = (cleanMsg + ' ' + String(code || '')).match(/(SAFE_WRITE_BLOCKED|SNP-[A-Z0-9-]+)/i);
    const extractedCode = match ? match[1].toUpperCase() : String(code || '').trim().toUpperCase();

    if (extractedCode === 'SAFE_WRITE_BLOCKED' || /SAFE_WRITE_BLOCKED/i.test(cleanMsg)) {
      return new BridgeError(409, 'SAFE_WRITE_BLOCKED', cleanMsg);
    }
    if (extractedCode.startsWith('SNP-AUTH') || /SNP-AUTH/i.test(cleanMsg)) {
      return new AuthError(extractedCode.endsWith('1') || extractedCode.endsWith('2') ? 401 : 403, extractedCode || 'SNP-AUTH-001', cleanMsg);
    }
    if (extractedCode.startsWith('SNP-VALID') || /validation|is required|exceed|unsupported|invalid/i.test(cleanMsg)) {
      return new ValidationError(cleanMsg);
    }
    return new BridgeError(502, extractedCode || 'SNP-BRIDGE-ERR', cleanMsg);
  }

  private async callBridge<T>(action: string, payload: Record<string, unknown>, actorEmail = '', overrideTimeoutMs = 60_000): Promise<T> {
    if (!this.bridgeUrl) {
      throw new BridgeError(503, 'SNP-BRIDGE-CONFIG', 'APPS_SCRIPT_BRIDGE_URL is not configured.');
    }
    const ts = Date.now();
    const nonce = crypto.randomUUID();
    const cleanActor = actorEmail.trim().toLowerCase();

    // Deterministic stringification to avoid HMAC mismatches
    const payloadString = JSON.stringify(payload || {});
    const canonical = `${ts}:${nonce}:${action}:${payloadString}:${cleanActor}`;
    const sig = hmacSignature(canonical, this.sharedSecret);

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(`Google Workspace sync timed out after ${Math.round(overrideTimeoutMs / 1000)}s. Please retry safely.`)),
      overrideTimeoutMs
    );
    try {
      const res = await fetch(this.bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload, payloadString, actorEmail: cleanActor, ts, nonce, sig }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new BridgeError(502, 'SNP-BRIDGE-HTTP', `Apps Script bridge HTTP ${res.status}`);
      }
      const json = (await res.json()) as { ok: boolean; data?: T; error?: string; errorCode?: string };
      if (!json.ok) {
        throw this.mapBridgeException(json.errorCode, json.error || 'Apps Script bridge returned error.');
      }
      return json.data as T;
    } catch (err) {
      if (err instanceof BridgeError || err instanceof AuthError || err instanceof ValidationError) {
        throw err;
      }
      const rawMsg = err instanceof Error ? err.message : '';
      const isAbort =
        (err instanceof Error && err.name === 'AbortError') ||
        /aborted|timeout/i.test(rawMsg);
      if (isAbort) {
        throw new BridgeError(
          504,
          'SNP-BRIDGE-TIMEOUT',
          'Google Workspace sync took longer than expected (45s). Check Submissions or tap Retry safely.'
        );
      }
      throw new BridgeError(503, 'SNP-BRIDGE-NET', rawMsg || 'Apps Script bridge unreachable.');
    } finally {
      clearTimeout(timer);
    }
  }

  private mapBridgeUser(raw: Record<string, unknown>): UserRecord {
    const now = new Date().toISOString();
    const email = String(raw.email || '').trim().toLowerCase();
    const roleRaw = String(raw.role || 'EMPLOYEE').trim().toUpperCase();
    const activeRaw = raw.active;
    const active = activeRaw === true || String(activeRaw).trim().toUpperCase() === 'TRUE';
    return {
      userId: String(raw.userId || '').trim() || email,
      email,
      name: String(raw.name || '').trim() || email.split('@')[0],
      role: BRIDGE_ROLES[roleRaw] || 'EMPLOYEE',
      active,
      sheetName: String(raw.sheetName || '').trim(),
      driveFolderId: String(raw.driveFolderId || '').trim(),
      notesFolderId: String(raw.notesFolderId || '').trim() || undefined,
      defaultProject: String(raw.defaultProject || '').trim(),
      sheetUrl: String(raw.sheetUrl || '').trim() || undefined,
      driveFolderUrl:
        String(raw.driveFolderUrl || '').trim() ||
        (String(raw.driveFolderId || '').trim()
          ? `https://drive.google.com/drive/folders/${encodeURIComponent(String(raw.driveFolderId || '').trim())}`
          : undefined),
      notesFolderUrl:
        String(raw.notesFolderUrl || '').trim() ||
        (String(raw.notesFolderId || '').trim()
          ? `https://drive.google.com/drive/folders/${encodeURIComponent(String(raw.notesFolderId || '').trim())}`
          : undefined),
      avatarUrl: String(raw.avatarUrl || '').trim() || undefined,
      createdAt: String(raw.createdAt || now),
      updatedAt: String(raw.updatedAt || now),
    };
  }

  private mapBridgeRecord(raw: Record<string, unknown>): ExpenseRecord {
    const email = String(raw.email || '').trim().toLowerCase();
    const rawTarget = raw.targetRow;
    const parsedTarget = rawTarget !== undefined && rawTarget !== null && rawTarget !== '' ? Number(rawTarget) : null;
    const rawDate = String(raw.expenseDate || '').trim();
    const expenseDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : rawDate;
    return {
      reimbursementId: String(raw.reimbursementId || ''),
      clientRequestId: String(raw.clientRequestId || ''),
      userId: String(raw.userId || email).trim().toLowerCase(),
      email,
      name: String(raw.name || ''),
      sheetName: String(raw.sheetName || ''),
      targetRow: Number.isFinite(parsedTarget) && parsedTarget! > 0 ? parsedTarget : null,
      sheetUrl: String(raw.sheetUrl || '') || undefined,
      driveFolderUrl: String(raw.driveFolderUrl || '') || undefined,
      duplicateRowConflict: Boolean(raw.duplicateRowConflict),
      duplicateIds: Array.isArray(raw.duplicateIds) ? raw.duplicateIds.map(String) : undefined,
      expenseDate,
      expenseType: String(raw.expenseType || ''),
      location: String(raw.location || ''),
      cciName: String(raw.cciName || ''),
      modeOfTransport: String(raw.modeOfTransport || ''),
      expenseDetails: String(raw.expenseDetails || ''),
      projectAdmin: String(raw.projectAdmin || ''),
      enteredAmount: Number(raw.enteredAmount || 0),
      ocrAmount: raw.ocrAmount !== null && raw.ocrAmount !== undefined && raw.ocrAmount !== '' ? Number(raw.ocrAmount) : null,
      difference: raw.difference !== null && raw.difference !== undefined && raw.difference !== '' ? Number(raw.difference) : null,
      amountCheck: (String(raw.amountCheck || 'PENDING').toUpperCase() as ExpenseRecord['amountCheck']),
      comments: String(raw.comments || ''),
      status: (String(raw.status || 'PROCESSING').toUpperCase() as ExpenseRecord['status']),
      driveFileId: String(raw.driveFileId || ''),
      driveUrl: String(raw.driveUrl || ''),
      gpayFileId: String(raw.gpayFileId || ''),
      gpayUrl: String(raw.gpayUrl || ''),
      commentFileId: String(raw.commentFileId || '') || undefined,
      commentUrl:
        String(raw.commentUrl || '').trim() ||
        (String(raw.comments || '').match(/\[Photo:\s*(https?:\/\/[^\]\s]+)\]/i)?.[1] || undefined),
      errorCode: String(raw.errorCode || ''),
      errorMessage: String(raw.errorMessage || ''),
      retryCount: Number(raw.retryCount || 0),
      emailNotificationStatus: raw.emailNotificationStatus
        ? (String(raw.emailNotificationStatus).toUpperCase() as ExpenseRecord['emailNotificationStatus'])
        : undefined,
      emailNotificationDetail: raw.emailNotificationDetail ? String(raw.emailNotificationDetail) : undefined,
      createdAt: String(raw.createdAt || ''),
      updatedAt: String(raw.updatedAt || ''),
    };
  }

  private mapBridgeDropdown(raw: Record<string, unknown>): DropdownOption {
    const srcRaw = String(raw.source || raw.sourceDetail || 'ADMIN').toUpperCase();
    const source: DropdownOption['source'] =
      srcRaw === 'WORKBOOK' || srcRaw === 'IMPORT' || srcRaw === 'SYSTEM' ? srcRaw : 'ADMIN';
    const id = String(raw.id || (raw.rowNumber ? `ROW-${raw.rowNumber}` : ''));
    const rowNum = Number(raw.rowNumber || 0);
    if (id && Number.isInteger(rowNum) && rowNum >= 2) {
      this.dropdownRowNumbers.set(id, rowNum);
    }
    return {
      id,
      field: String(raw.field || ''),
      value: String(raw.value || ''),
      displayLabel: String(raw.displayLabel || raw.value || ''),
      active: raw.active === true || String(raw.active).toUpperCase() === 'TRUE',
      sortOrder: Number(raw.sortOrder || 0),
      source,
      isSystemOption: Boolean(raw.isSystemOption),
      notes: String(raw.notes || ''),
      usageCount: Number(raw.usageCount || 0),
      createdAt: String(raw.createdAt || ''),
      updatedAt: String(raw.updatedAt || ''),
    };
  }

  private mapPublicConfigToBranding(cfg: Record<string, unknown>): OrganizationBranding {
    const org = (cfg.organization || {}) as Record<string, unknown>;
    const ed = (cfg.emailDesign || {}) as Record<string, unknown>;
    const ocrRaw = String(cfg.ocrMode || 'MANUAL').toUpperCase();
    const envRaw = String(cfg.environment || 'PRODUCTION').toUpperCase();
    const gpayRaw = String(cfg.gpayPolicy || 'OPTIONAL').toUpperCase();
    const layoutRaw = String(ed.layoutStyle || 'MODERN_CARD').toUpperCase();
    const layoutStyle: EmailDesignConfig['layoutStyle'] =
      layoutRaw === 'BANNER_HEADER' || layoutRaw === 'COMPACT_EXEC' ? layoutRaw : 'MODERN_CARD';
    return {
      appName: normalizeAppName(cfg.appName),
      organizationName: String(org.name || 'Guardians of Dreams'),
      shortName: String(org.shortName || 'GoD'),
      tagline: String(org.tagline || 'Internal Expense & Reimbursement Portal'),
      supportEmail: String(org.supportEmail || ''),
      websiteUrl: String(org.websiteUrl || 'https://godreams.org/'),
      logoUrl: String(org.logo || ''),
      primaryColor: sanitizeHexColor(org.brandPrimaryColor, '#fdbf08'),
      secondaryColor: sanitizeHexColor(org.brandPrimaryDark, '#314d7c'),
      currency: String(org.currency || 'INR'),
      currencySymbol: String(org.currencySymbol || '₹'),
      maxFileMb: Number(cfg.maxFileMb || 8),
      maxFilesPerSubmission: Number(cfg.maxFilesPerSubmission || 5),
      allowedMimeTypes: Array.isArray(cfg.allowedMimeTypes)
        ? cfg.allowedMimeTypes.map(String)
        : ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
      gpayPolicy: gpayRaw === 'REQUIRED_ON_MISMATCH' || gpayRaw === 'ALWAYS_REQUIRED' ? gpayRaw : 'OPTIONAL',
      ocrMode:
        ocrRaw === 'GEMINI_FREE' || ocrRaw === 'OCR_SPACE_FREE' || ocrRaw === 'WEBHOOK' || ocrRaw === 'OFF'
          ? ocrRaw
          : 'MANUAL',
      environment: envRaw === 'DEV' || envRaw === 'STAGING' ? envRaw : 'PRODUCTION',
      configVersion: String(cfg.configVersion || '1'),
      allowFutureDates: Boolean(cfg.allowFutureDates),
      maxAmountInr: Number(cfg.maxAmountInr || 100000),
      requireCciForTravel: Boolean(cfg.requireCciForTravel),
      requireProjectAdmin: Boolean(cfg.requireProjectAdmin),
      spreadsheetUrl: String(cfg.spreadsheetUrl || '') || undefined,
      rootDriveFolderUrl: String(cfg.rootDriveFolderUrl || '') || undefined,
      workspaceSpreadsheetId: String(cfg.workspaceSpreadsheetId || '').trim() || undefined,
      workspaceSpreadsheetName: String(cfg.workspaceSpreadsheetName || '').trim() || undefined,
      workspaceDriveFolderId: String(cfg.workspaceDriveFolderId || '').trim() || undefined,
      workspaceDriveFolderName: String(cfg.workspaceDriveFolderName || '').trim() || undefined,
      emailDesign: {
        layoutStyle,
        headerColor: sanitizeHexColor(ed.headerColor, '#151e2d'),
        buttonColor: sanitizeHexColor(ed.buttonColor, '#fdbf08'),
        accentColor: sanitizeHexColor(ed.accentColor, '#5a7ca5'),
        canvasColor: sanitizeHexColor(ed.canvasColor, '#f4f7fa'),
        footerNote: String(
          ed.footerNote || 'Retrying failed uploads or sheet syncs from SnapNPay never creates duplicate rows or duplicate Reimbursement IDs.'
        ),
        logoUrl: String(ed.logoUrl || ''),
        showLogo: ed.showLogo === undefined ? true : Boolean(ed.showLogo),
        showQuickLinks: ed.showQuickLinks === undefined ? true : Boolean(ed.showQuickLinks),
        adminNotificationEmails: String(ed.adminNotificationEmails || ''),
        financeNotificationEmails: String(ed.financeNotificationEmails || ''),
        failureNotificationEmails: String(ed.failureNotificationEmails || ''),
        notifyEmployeeOnSync: ed.notifyEmployeeOnSync === undefined ? true : Boolean(ed.notifyEmployeeOnSync),
        notifyAdminOnMismatch: ed.notifyAdminOnMismatch === undefined ? true : Boolean(ed.notifyAdminOnMismatch),
        notifyOnFailure: ed.notifyOnFailure === undefined ? true : Boolean(ed.notifyOnFailure),
      },
    };
  }

  private rememberUser(user: UserRecord): void {
    this.userCache.set(user.email, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    if (this.usersCache) {
      const next = this.usersCache.users.filter((u) => u.email !== user.email);
      next.push(user);
      this.usersCache = { users: next, expiresAt: this.usersCache.expiresAt };
    }
  }

  private getServiceActor(fallbackEmail?: string): string {
    const cleanFallback = String(fallbackEmail || '').trim().toLowerCase();
    if (cleanFallback) return cleanFallback;
    if (this.serviceActorEmail) return this.serviceActorEmail;
    throw new BridgeError(503, 'SNP-BRIDGE-ACTOR', 'BRIDGE_SERVICE_ACTOR_EMAIL is required.');
  }

  override async findUserByEmail(email: string): Promise<UserRecord | null> {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;

    const raw = await this.lookupBridgeUser(clean);
    const user = raw ? this.mapBridgeUser(raw) : null;
    this.userCache.set(clean, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    if (user) this.rememberUser(user);
    return user;
  }

  private async lookupBridgeUser(email: string): Promise<Record<string, unknown> | null> {
    try {
      return await this.callBridge<Record<string, unknown> | null>('resolveUser', { email });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/unsupported bridge action/i.test(message)) throw err;
    }

    try {
      const boot = await this.callBridge<{ user?: Record<string, unknown> }>('bootstrap', {}, email);
      return boot?.user || null;
    } catch (err) {
      if (err instanceof AuthError && /SNP-AUTH-00[34]/.test(err.code)) return null;
      throw err;
    }
  }

  override async findUserById(userId: string): Promise<UserRecord | null> {
    const clean = String(userId || '').trim();
    if (!clean) return null;
    if (clean.includes('@')) return this.findUserByEmail(clean);
    const users = await this.listUsers();
    return users.find((u) => u.userId === clean) || null;
  }

  override async listUsers(actorEmail?: string): Promise<UserRecord[]> {
    if (this.usersCache && this.usersCache.expiresAt > Date.now()) return this.usersCache.users;
    const raw = await this.callBridge<Record<string, unknown>[]>('listUsers', {}, this.getServiceActor(actorEmail));
    const users = (raw || []).map((u) => this.mapBridgeUser(u)).filter((u) => u.email);
    this.usersCache = { users, expiresAt: Date.now() + USER_CACHE_TTL_MS };
    for (const user of users) {
      this.userCache.set(user.email, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    }
    return users;
  }

  override async upsertUser(user: UserRecord, actorEmail?: string): Promise<UserRecord> {
    const saved = await this.callBridge<Record<string, unknown>>(
      'saveUser',
      { user },
      actorEmail || this.getServiceActor()
    );
    this.userCache.delete(user.email.toLowerCase());
    this.usersCache = null;
    const mapped = this.mapBridgeUser({ ...user, ...saved });
    this.rememberUser(mapped);
    return mapped;
  }

  override async findRecordById(reimbursementId: string, actorEmail?: string): Promise<ExpenseRecord | null> {
    try {
      const raw = await this.callBridge<Record<string, unknown> | null>(
        'getRecord',
        { reimbursementId },
        actorEmail || this.getServiceActor()
      );
      return raw ? this.mapBridgeRecord(raw) : null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/not found/i.test(message)) return null;
      throw err;
    }
  }

  override async findRecordByClientRequestId(clientRequestId: string, actorEmail?: string): Promise<ExpenseRecord | null> {
    if (!clientRequestId) return null;
    const raw = await this.callBridge<Record<string, unknown> | null>(
      'findRecordByClientRequestId',
      { clientRequestId },
      actorEmail || this.getServiceActor()
    );
    return raw ? this.mapBridgeRecord(raw) : null;
  }

  private invalidateRecordCaches(): void {
    this.recordsCache.clear();
    this.auditsCache.clear();
    this.bootstrapCache.clear();
    this.dropdownCache.clear();
  }

  clearRecordsCache(): void {
    this.recordsCache.clear();
  }

  private drivePreviewCache = new Map<
    string,
    {
      data: {
        ok: boolean;
        fileId: string;
        name: string;
        mimeType: string;
        sizeBytes: number;
        isPdf: boolean;
        tooLarge: boolean;
        driveUrl: string;
        base64?: string;
      };
      expiresAt: number;
    }
  >();

  async getDriveFilePreview(
    actorEmail: string,
    fileId: string
  ): Promise<{
    ok: boolean;
    fileId: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    isPdf: boolean;
    tooLarge: boolean;
    driveUrl: string;
    base64?: string;
  }> {
    const cleanActor = this.getServiceActor(actorEmail);
    const cleanFileId = String(fileId || '').trim();
    const cacheKey = `${cleanActor}:${cleanFileId}`;
    const cached = this.drivePreviewCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const data = await this.callBridge<{
      ok: boolean;
      fileId: string;
      name: string;
      mimeType: string;
      sizeBytes: number;
      isPdf: boolean;
      tooLarge: boolean;
      driveUrl: string;
      base64?: string;
    }>('getDriveFilePreview', { fileId: cleanFileId }, cleanActor);
    if (this.drivePreviewCache.size >= 24) {
      const oldestKey = this.drivePreviewCache.keys().next().value;
      if (oldestKey) this.drivePreviewCache.delete(oldestKey);
    }
    this.drivePreviewCache.set(cacheKey, {
      data,
      expiresAt: Date.now() + DRIVE_PREVIEW_CACHE_TTL_MS,
    });
    return data;
  }

  override async listRecords(filter: RecordFilter, actorEmail?: string): Promise<PaginatedResult<ExpenseRecord>> {
    const actor =
      String(actorEmail || '').trim().toLowerCase() ||
      (filter.userId && filter.userId.includes('@') ? filter.userId.trim().toLowerCase() : this.getServiceActor());
    const cacheKey = `${actor}|${JSON.stringify(filter)}`;
    const cached = this.recordsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
    const isUnfilteredFirstPage =
      !filter.query &&
      !filter.status &&
      !filter.category &&
      !filter.dateFrom &&
      !filter.dateTo &&
      (filter.page || 1) === 1;
    const requestedSize = Math.max(1, Number(filter.pageSize || 20));
    if (isUnfilteredFirstPage) {
      for (const [k, entry] of this.recordsCache.entries()) {
        if (!k.startsWith(`${actor}|`) || entry.expiresAt <= Date.now()) continue;
        if (entry.result.items.length >= requestedSize || entry.result.total === entry.result.items.length) {
          return {
            ...entry.result,
            page: 1,
            pageSize: requestedSize,
            totalPages: Math.max(1, Math.ceil(entry.result.total / requestedSize)),
            items: entry.result.items.slice(0, requestedSize),
          };
        }
      }
    }
    const res = await this.callBridge<PaginatedResult<Record<string, unknown>>>(
      'listRecords',
      { filter },
      actor
    );
    const mapped: PaginatedResult<ExpenseRecord> = {
      ...res,
      items: (res.items || []).map((item) => this.mapBridgeRecord(item)),
    };
    this.recordsCache.set(cacheKey, { result: mapped, expiresAt: Date.now() + RECORDS_CACHE_TTL_MS });
    return mapped;
  }

  override async createRecord(record: ExpenseRecord): Promise<ExpenseRecord & { duplicate?: boolean }> {
    let raw: Record<string, unknown> | null = null;
    let lastError: Error | null = null;

    const isTransientCreateError = (err: Error): boolean => {
      if (err instanceof ValidationError || err instanceof AuthError) return false;
      const code = err instanceof BridgeError ? err.code : '';
      if (/^(?:SAFE_WRITE_BLOCKED|SNP-SHEET-VERIFY-|SNP-VALID-|SNP-AUTH-|SNP-DRIVE-CONFIG|SNP-DRIVE-FOLDER)/i.test(code)) {
        return false;
      }
      if (/^(?:SNP-BRIDGE-TIMEOUT|SNP-CONFIG-LOCK-TIMEOUT|SNP-BRIDGE-NET|SNP-BRIDGE-HTTP)/i.test(code)) {
        return true;
      }
      return /timeout|timed out|lock|busy|unreachable|ECONNRESET|ETIMEDOUT|502|503|504/i.test(err.message);
    };

    for (let attempt = 1; attempt <= 2; attempt++) {
      const attemptTimeoutMs = attempt === 1 ? 45_000 : 12_000;
      try {
        raw = await this.callBridge<Record<string, unknown>>('createRecord', { record }, record.email, attemptTimeoutMs);
        if (raw) break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (!isTransientCreateError(lastError)) {
          throw lastError;
        }
        // Check whether Apps Script actually finished writing this clientRequestId before retrying or failing.
        if (record.clientRequestId) {
          try {
            await new Promise((r) => setTimeout(r, 700));
            const existing = await this.findRecordByClientRequestId(record.clientRequestId, record.email);
            const st = String(existing?.status || '').toUpperCase();
            if (existing && (st === 'SYNCED' || st === 'SYNCED_NOTIFICATION_FAILED' || st === 'NEEDS_JUSTIFICATION')) {
              this.invalidateRecordCaches();
              return { ...existing, duplicate: true };
            }
          } catch {
            // Fall through to transient retry or failure cleanly
          }
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    }

    if (!raw) {
      throw lastError || new BridgeError(504, 'SNP-BRIDGE-TIMEOUT', 'Google Workspace sync took longer than expected. Please retry safely.');
    }

    this.invalidateRecordCaches();
    const mapped = this.mapBridgeRecord({ ...record, ...raw }) as ExpenseRecord & { duplicate?: boolean };
    if (typeof raw.duplicate === 'boolean') {
      mapped.duplicate = raw.duplicate;
    }
    return mapped;
  }

  override async updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>, actorEmail?: string): Promise<ExpenseRecord | null> {
    const raw = await this.callBridge<Record<string, unknown> | null>(
      'updateRecord',
      { reimbursementId, patch },
      actorEmail || this.getServiceActor()
    );
    this.invalidateRecordCaches();
    return raw ? this.mapBridgeRecord(raw) : null;
  }

  override async deleteRecord(reimbursementId: string, actorEmail?: string): Promise<boolean> {
    const res = await this.callBridge<{ ok: boolean }>(
      'deleteRecord',
      { reimbursementId },
      actorEmail || this.getServiceActor()
    );
    this.invalidateRecordCaches();
    return Boolean(res && res.ok);
  }

  async justifyBridgeRecord(
    actorEmail: string,
    reimbursementId: string,
    payload: { comments: string; gpayProof?: { name: string; mimeType: string; dataUrl: string } | null }
  ): Promise<ExpenseRecord> {
    const res = await this.callBridge<{ record?: Record<string, unknown> }>(
      'justifyRecord',
      { reimbursementId, ...payload },
      actorEmail
    );
    if (!res?.record) throw new BridgeError(502, 'SNP-BRIDGE-ERR', 'Justify did not return updated record.');
    this.invalidateRecordCaches();
    return this.mapBridgeRecord(res.record);
  }

  async retryBridgeRecord(actorEmail: string, reimbursementId: string): Promise<ExpenseRecord> {
    const res = await this.callBridge<{ record?: Record<string, unknown> }>(
      'retryRecord',
      { reimbursementId },
      actorEmail
    );
    if (!res?.record) throw new BridgeError(502, 'SNP-BRIDGE-ERR', 'Retry did not return updated record.');
    this.invalidateRecordCaches();
    return this.mapBridgeRecord(res.record);
  }

  async runAiCheck(actorEmail: string, reimbursementId: string): Promise<Record<string, unknown>> {
    const res = await this.callBridge<Record<string, unknown>>('runAiCheck', { reimbursementId }, actorEmail);
    this.invalidateRecordCaches();
    return res;
  }

  async resolveHealthNotes(actorEmail: string, options: Record<string, unknown>): Promise<{ ok: boolean; resolvedCount: number }> {
    return this.callBridge<{ ok: boolean; resolvedCount: number }>('resolveNotes', options, actorEmail);
  }

  private lastSeenSyncSignature = '';

  async getConfigVersion(actorEmail?: string): Promise<{
    version: string;
    spreadsheetId?: string;
    driveFolderId?: string;
    syncSignature?: string;
    appVersion?: string;
    maintenanceMode?: boolean;
  }> {
    const cv = await this.callBridge<{
      version: string;
      spreadsheetId?: string;
      driveFolderId?: string;
      syncSignature?: string;
      appVersion?: string;
      maintenanceMode?: boolean;
    }>(
      'getConfigVersion',
      {},
      this.getServiceActor(actorEmail)
    );
    const sig = String(cv.syncSignature || `${cv.version}:${cv.spreadsheetId || ''}`);
    if (this.lastSeenSyncSignature && sig !== this.lastSeenSyncSignature) {
      this.bootstrapCache.clear();
      this.brandingCache = null;
      this.dropdownCache.clear();
      this.usersCache = null;
      this.userCache.clear();
      this.recordsCache.clear();
      this.auditsCache.clear();
      this.healthCache = null;
    }
    this.lastSeenSyncSignature = sig;
    return cv;
  }

  private bootstrapCache = new Map<string, { data: { user?: UserRecord; branding: OrganizationBranding; lists: DropdownOption[] }; expiresAt: number }>();

  async getBootstrapForUser(
    actorEmail: string,
    forceRefresh = false
  ): Promise<{ user?: UserRecord; branding: OrganizationBranding; lists: DropdownOption[] }> {
    const cleanActor = String(actorEmail || '').trim().toLowerCase();
    const cached = this.bootstrapCache.get(cleanActor);
    if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }

    try {
      const boot = await this.callBridge<{
        user?: Record<string, unknown>;
        config?: Record<string, unknown>;
        lists?: Record<string, unknown>[];
      }>('bootstrap', { forceRefresh }, this.getServiceActor(cleanActor));
      const branding = this.mapPublicConfigToBranding(boot?.config || {});
      this.brandingCache = { branding, expiresAt: Date.now() + BRANDING_CACHE_TTL_MS };
      const lists = (boot?.lists || []).map((x) => this.mapBridgeDropdown(x)).filter((x) => x.active);
      this.dropdownCache.set(false, { options: lists, expiresAt: Date.now() + DROPDOWN_CACHE_TTL_MS });
      const mappedUser = boot?.user ? this.mapBridgeUser(boot.user) : undefined;
      if (mappedUser) {
        this.userCache.set(mappedUser.email, { user: mappedUser, expiresAt: Date.now() + USER_CACHE_TTL_MS });
        this.rememberUser(mappedUser);
      }
      const data = { user: mappedUser, branding, lists };
      this.bootstrapCache.set(cleanActor, { data, expiresAt: Date.now() + 300000 });
      return data;
    } catch (err) {
      if (cached) return cached.data;
      throw err;
    }
  }

  async pingBridge(actorEmail?: string): Promise<{
    reachable: boolean;
    deploymentActive: boolean;
    bridgeVersion?: string;
    scriptVersion?: string;
    environment?: string;
    bridgeSecretConfigured: boolean;
    bridgeSecretFingerprint: string;
    backendSecretFingerprint: string;
    hmacFingerprintMatch: boolean;
    serviceActorValid: boolean;
    error?: string;
  }> {
    const backendFp = getSecretFingerprint(this.sharedSecret);
    let actorValid = false;
    try {
      const actor = this.getServiceActor(actorEmail);
      actorValid = Boolean(actor && actor.includes('@'));
    } catch {
      actorValid = false;
    }
    try {
      const res = await this.callBridge<{
        ok?: boolean;
        environment?: string;
        env?: string;
        bridgeVersion?: string;
        scriptVersion?: string;
        bridgeSecretConfigured?: boolean;
        configFingerprint?: string;
      }>('ping', {}, actorEmail || this.serviceActorEmail || 'system@snapnpay.local', 15_000);
      const bridgeFp = String(res?.configFingerprint || '');
      return {
        reachable: true,
        deploymentActive: Boolean(res?.ok !== false),
        bridgeVersion: res?.bridgeVersion,
        scriptVersion: res?.scriptVersion,
        environment: res?.environment || res?.env,
        bridgeSecretConfigured: Boolean(res?.bridgeSecretConfigured),
        bridgeSecretFingerprint: bridgeFp,
        backendSecretFingerprint: backendFp,
        hmacFingerprintMatch: Boolean(backendFp && bridgeFp && backendFp === bridgeFp),
        serviceActorValid: actorValid,
      };
    } catch (err) {
      return {
        reachable: false,
        deploymentActive: false,
        bridgeSecretConfigured: false,
        bridgeSecretFingerprint: '',
        backendSecretFingerprint: backendFp,
        hmacFingerprintMatch: false,
        serviceActorValid: actorValid,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  override async storeDocument(file: UploadedFilePayload): Promise<DocumentRecord> {
    let actor = file.actorEmail?.trim().toLowerCase() || '';
    if (!actor) {
      const owner = file.userId.includes('@') ? await this.findUserByEmail(file.userId) : await this.findUserById(file.userId);
      actor = owner?.email || this.getServiceActor();
    }
    const cleanB64 = normalizeBase64Payload(file.base64Content, file.mimeType).rawBase64;

    let remote: Partial<DocumentRecord> | null = null;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        remote = await this.callBridge<Partial<DocumentRecord>>(
          'storeDocument',
          { file: { ...file, base64Content: cleanB64 } },
          actor,
          75_000
        );
        if (remote && remote.driveFileId && remote.driveUrl && !String(remote.driveFileId).startsWith('DRV_')) {
          break;
        }
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
    }

    if (!remote || !remote.driveFileId || !remote.driveUrl || String(remote.driveFileId).startsWith('DRV_')) {
      throw lastError || new BridgeError(502, 'SNP-DRIVE-VERIFY-001', 'Apps Script bridge did not return a verified Drive file ID and URL.');
    }
    const now = new Date().toISOString();
    return {
      documentId: `DOC-${remote.driveFileId}`,
      userId: file.userId,
      recordId: file.recordId,
      kind: file.kind,
      originalFilename: file.originalFilename,
      driveFileId: String(remote.driveFileId),
      driveUrl: String(remote.driveUrl),
      folderId: String(remote.folderId || file.folderId),
      mimeType: file.mimeType,
      fileSize: Number(remote.fileSize || file.fileSize),
      status: 'UPLOADED',
      createdAt: now,
    };
  }

  override async listDropdowns(includeInactive = false, actorEmail?: string): Promise<DropdownOption[]> {
    const cached = this.dropdownCache.get(includeInactive);
    if (cached && cached.expiresAt > Date.now()) return cached.options;
    const raw = await this.callBridge<Record<string, unknown>[]>(
      'listDropdowns',
      { includeInactive },
      this.getServiceActor(actorEmail)
    );
    const mapped = (raw || []).map((x) => this.mapBridgeDropdown(x));
    const options = includeInactive ? mapped : mapped.filter((x) => x.active);
    this.dropdownCache.set(includeInactive, { options, expiresAt: Date.now() + DROPDOWN_CACHE_TTL_MS });
    return options;
  }

  override async upsertDropdown(opt: DropdownOption, actorEmail?: string): Promise<DropdownOption> {
    const res = await this.callBridge<Record<string, unknown>>(
      'upsertDropdown',
      { item: opt },
      this.getServiceActor(actorEmail)
    );
    this.dropdownCache.clear();
    this.bootstrapCache.clear();
    this.brandingCache = null;
    return { ...opt, id: String(res.id || opt.id) };
  }

  override async editDropdown(id: string, patch: Partial<DropdownOption>, actorEmail?: string): Promise<DropdownOption | null> {
    const all = await this.listDropdowns(true, actorEmail);
    const found = all.find((x) => x.id === id);
    if (!found) return null;
    const rowNumberMatch = found.id.match(/^ROW-(\d+)$/);
    const rowNumber = rowNumberMatch ? Number(rowNumberMatch[1]) : (this.dropdownRowNumbers.get(id) || all.indexOf(found) + 2);
    await this.callBridge('editDropdown', { id, rowNumber, patch }, this.getServiceActor(actorEmail));
    this.dropdownCache.clear();
    this.bootstrapCache.clear();
    this.brandingCache = null;
    return { ...found, ...patch, updatedAt: new Date().toISOString() };
  }

  override async reorderDropdown(id: string, direction: 'UP' | 'DOWN', actorEmail?: string): Promise<boolean> {
    const all = await this.listDropdowns(true, actorEmail);
    const found = all.find((x) => x.id === id);
    if (!found) return false;
    const rowNumberMatch = found.id.match(/^ROW-(\d+)$/);
    const rowNumber = rowNumberMatch ? Number(rowNumberMatch[1]) : (this.dropdownRowNumbers.get(id) || all.indexOf(found) + 2);
    await this.callBridge('reorderDropdown', { id, rowNumber, direction }, this.getServiceActor(actorEmail));
    this.dropdownCache.clear();
    this.bootstrapCache.clear();
    this.brandingCache = null;
    return true;
  }

  override async deleteDropdown(id: string, actorEmail?: string): Promise<boolean> {
    const all = await this.listDropdowns(true, actorEmail);
    const found = all.find((x) => x.id === id);
    if (!found) return false;
    const rowNumberMatch = found.id.match(/^ROW-(\d+)$/);
    const rowNumber = rowNumberMatch ? Number(rowNumberMatch[1]) : (this.dropdownRowNumbers.get(id) || all.indexOf(found) + 2);
    await this.callBridge('deleteDropdown', { id, rowNumber }, this.getServiceActor(actorEmail));
    this.dropdownCache.clear();
    this.bootstrapCache.clear();
    this.brandingCache = null;
    return true;
  }

  override async getBranding(actorEmail?: string): Promise<OrganizationBranding> {
    if (this.brandingCache && this.brandingCache.expiresAt > Date.now()) {
      return this.brandingCache.branding;
    }
    const boot = await this.callBridge<{ config?: Record<string, unknown> }>(
      'bootstrap',
      {},
      this.getServiceActor(actorEmail)
    );
    const branding = this.mapPublicConfigToBranding(boot?.config || {});
    this.brandingCache = { branding, expiresAt: Date.now() + BRANDING_CACHE_TTL_MS };
    return branding;
  }

  override async updateBranding(patch: Partial<OrganizationBranding>, actorEmail?: string): Promise<OrganizationBranding> {
    const cfg = await this.callBridge<Record<string, unknown>>(
      'updateBranding',
      { patch },
      this.getServiceActor(actorEmail)
    );
    const branding = this.mapPublicConfigToBranding(cfg || {});
    this.brandingCache = { branding, expiresAt: Date.now() + BRANDING_CACHE_TTL_MS };
    this.bootstrapCache.clear();
    this.dropdownCache.clear();
    this.usersCache = null;
    this.userCache.clear();
    this.recordsCache.clear();
    this.auditsCache.clear();
    this.healthCache = null;
    return branding;
  }

  override async listAudits(page = 1, pageSize = 20, query = '', actorEmail?: string): Promise<PaginatedResult<AuditLogRecord>> {
    const actor = this.getServiceActor(actorEmail);
    const key = `${actor}|${page}|${pageSize}|${query}`;
    const cached = this.auditsCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.result;
    const result = await this.callBridge<PaginatedResult<AuditLogRecord>>(
      'listAudits',
      { filter: { query }, page, pageSize },
      actor
    );
    this.auditsCache.set(key, { result, expiresAt: Date.now() + AUDITS_CACHE_TTL_MS });
    return result;
  }

  async checkBridgeHealth(actorEmail?: string, full = false): Promise<Record<string, unknown>> {
    const now = Date.now();
    if (!full && this.healthCache && this.healthCache.expiresAt > now) {
      return this.healthCache.result;
    }
    const result = await this.callBridge<Record<string, unknown>>('healthCheck', { full }, this.getServiceActor(actorEmail));
    if (!full) {
      this.healthCache = { result, expiresAt: now + HEALTH_CACHE_TTL_MS };
    }
    return result;
  }

  async repairSheets(actorEmail: string, options: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const res = await this.callBridge<Record<string, unknown>>('repairSheets', options, this.getServiceActor(actorEmail));
    this.invalidateRecordCaches();
    return res;
  }

  async provisionWorkspace(actorEmail: string, options: { dryRun?: boolean; email?: string } = {}): Promise<Record<string, unknown>> {
    const res = await this.callBridge<Record<string, unknown>>('provisionWorkspace', options, this.getServiceActor(actorEmail));
    this.usersCache = null;
    this.userCache.clear();
    return res;
  }

  async listEmailTemplates(actorEmail: string): Promise<EmailTemplateRecord[]> {
    return this.callBridge<EmailTemplateRecord[]>('listEmailTemplates', {}, this.getServiceActor(actorEmail));
  }

  async saveEmailTemplate(actorEmail: string, template: EmailTemplateRecord): Promise<EmailTemplateRecord> {
    this.brandingCache = null;
    return this.callBridge<EmailTemplateRecord>('saveEmailTemplate', { template }, this.getServiceActor(actorEmail));
  }

  async sendTestEmail(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('sendTestEmail', {}, this.getServiceActor(actorEmail));
  }

  async verifyDuplicates(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('verifyDuplicates', {}, actorEmail);
  }

  async fixDuplicates(actorEmail: string): Promise<Record<string, unknown>> {
    const res = await this.callBridge<Record<string, unknown>>('fixDuplicates', {}, actorEmail);
    this.invalidateRecordCaches();
    return res;
  }

  async smartDeduplicate(actorEmail: string, options: { dryRun?: boolean } = {}): Promise<Record<string, unknown>> {
    const res = await this.callBridge<Record<string, unknown>>('smartDeduplicate', options, actorEmail);
    if (!options.dryRun) {
      this.invalidateRecordCaches();
    }
    return res;
  }

  async sendPasswordResetEmail(email: string, name: string, resetUrl: string): Promise<{ ok: boolean }> {
    return this.callBridge<{ ok: boolean }>('sendPasswordResetEmail', { email, name, resetUrl }, this.getServiceActor(email));
  }

  async updateUserProfile(actorEmail: string, patch: { name?: string; avatarUrl?: string }): Promise<UserRecord> {
    const cleanActor = actorEmail.trim().toLowerCase();
    try {
      const raw = await this.callBridge<Record<string, unknown>>(
        'updateProfile',
        patch,
        cleanActor
      );
      this.userCache.delete(cleanActor);
      this.usersCache = null;
      this.invalidateRecordCaches();
      const mapped = this.mapBridgeUser(raw);
      this.rememberUser(mapped);
      return mapped;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/unsupported bridge action/i.test(message)) {
        const existing = await this.findUserByEmail(cleanActor);
        if (existing) {
          const updated: UserRecord = {
            ...existing,
            ...(patch.name ? { name: patch.name } : {}),
            ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
            updatedAt: new Date().toISOString(),
          };
          this.userCache.set(cleanActor, { user: updated, expiresAt: Date.now() + 600000 });
          this.rememberUser(updated);
          return updated;
        }
      }
      throw err;
    }
  }

  async aiInspectWorkbook(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('aiInspectWorkbook', {}, this.getServiceActor(actorEmail));
  }

  async aiInspectTab(actorEmail: string, sheetName: string, limit = 20): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('aiInspectTab', { sheetName, limit }, this.getServiceActor(actorEmail));
  }

  async aiVerifyDriveFile(
    actorEmail: string,
    params: { fileId?: string; url?: string; folderId?: string; query?: string; expectedParentId?: string }
  ): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('aiVerifyDriveFile', params, this.getServiceActor(actorEmail));
  }

  async aiEnsureEmployeeFolder(actorEmail: string, email: string): Promise<Record<string, unknown>> {
    this.usersCache = null;
    this.userCache.clear();
    return this.callBridge<Record<string, unknown>>('aiEnsureEmployeeFolder', { email }, this.getServiceActor(actorEmail));
  }

  async aiSearchGmail(
    actorEmail: string,
    params: { query?: string; reimbursementId?: string }
  ): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('aiSearchGmail', params, this.getServiceActor(actorEmail));
  }

  async aiInspectScript(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('aiInspectScript', {}, this.getServiceActor(actorEmail));
  }

  async aiListNotes(actorEmail: string, includeResolved = false): Promise<Array<Record<string, unknown>>> {
    return this.callBridge<Array<Record<string, unknown>>>(
      'aiListNotes',
      { includeResolved },
      this.getServiceActor(actorEmail)
    );
  }

  async aiTraceReimbursement(actorEmail: string, id: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>(
      'aiTraceReimbursement',
      { reimbursementId: id },
      this.getServiceActor(actorEmail)
    );
  }

  async aiReadBillForOcr(actorEmail: string, reimbursementId: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>(
      'aiReadBillForOcr',
      { reimbursementId },
      this.getServiceActor(actorEmail)
    );
  }

  async aiApplyOcrCheck(
    actorEmail: string,
    payload: {
      reimbursementId: string;
      billAmount: number | null;
      amountCheck: string;
      provider: string;
      confidence: number;
      merchant?: string;
      notes?: string;
      detail?: string;
    }
  ): Promise<Record<string, unknown>> {
    this.recordsCache.clear();
    this.auditsCache.clear();
    return this.callBridge<Record<string, unknown>>(
      'aiApplyOcrCheck',
      payload,
      this.getServiceActor(actorEmail)
    );
  }

  async aiAdminCellPatch(
    actorEmail: string,
    params: {
      reimbursementId?: string;
      sheetName: string;
      targetRow: number;
      columnHeader: string;
      newValue: string;
    }
  ): Promise<Record<string, unknown>> {
    this.invalidateRecordCaches();
    return this.callBridge<Record<string, unknown>>('aiAdminCellPatch', params, this.getServiceActor(actorEmail));
  }

  async aiOpsStateGet(actorEmail: string): Promise<{ empty: boolean; state: Record<string, unknown> | null }> {
    return this.callBridge<{ empty: boolean; state: Record<string, unknown> | null }>(
      'aiOpsStateGet',
      {},
      this.getServiceActor(actorEmail)
    );
  }

  async aiOpsStatePut(actorEmail: string, state: Record<string, unknown>): Promise<{ ok: boolean }> {
    return this.callBridge<{ ok: boolean }>('aiOpsStatePut', { state }, this.getServiceActor(actorEmail));
  }
}
