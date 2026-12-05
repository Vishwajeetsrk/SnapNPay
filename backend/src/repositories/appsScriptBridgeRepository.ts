import crypto from 'node:crypto';
import { hmacSignature } from '../utils/crypto.ts';
import { MemoryRepository } from './memoryRepository.ts';
import type { IDataRepository, PaginatedResult, RecordFilter, UploadedFilePayload } from './types.ts';
import type { AuditLogRecord, DocumentRecord, DropdownOption, ExpenseRecord, UserRecord, UserRole } from '../types/domain.ts';

const USER_CACHE_TTL_MS = 60_000;
const DROPDOWN_CACHE_TTL_MS = 300_000;

const BRIDGE_ROLES: Record<string, UserRole> = {
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'ADMIN',
  FINANCE: 'FINANCE',
  MANAGER: 'MANAGER',
  EMPLOYEE: 'EMPLOYEE',
  VIEWER: 'VIEWER',
};

/**
 * Signed HMAC-SHA256 bridge connecting this Node API to SnapNPay's deployed Apps Script Web App (`apps-script/bridge.gs`).
 * Transmits { ts, nonce, sig } in the JSON body because Google Apps Script strips custom HTTP request headers.
 */
export class AppsScriptBridgeRepository extends MemoryRepository implements IDataRepository {
  override readonly driverName = 'apps_script';
  private readonly bridgeUrl: string;
  private readonly sharedSecret: string;
  private readonly serviceActorEmail: string;
  private readonly userCache = new Map<string, { user: UserRecord | null; expiresAt: number }>();
  private usersCache: { users: UserRecord[]; expiresAt: number } | null = null;
  private dropdownCache = new Map<boolean, { options: DropdownOption[]; expiresAt: number }>();
  private lastActorEmail = '';

  constructor(bridgeUrl: string, sharedSecret: string, serviceActorEmail = '') {
    super();
    this.bridgeUrl = bridgeUrl;
    this.sharedSecret = sharedSecret;
    this.serviceActorEmail = serviceActorEmail.trim().toLowerCase();
  }

  private async callBridge<T>(action: string, payload: Record<string, unknown>, actorEmail = ''): Promise<T> {
    if (!this.bridgeUrl) {
      throw new Error('APPS_SCRIPT_BRIDGE_URL is not configured.');
    }
    const ts = Date.now();
    const nonce = crypto.randomUUID();
    const cleanActor = actorEmail.trim().toLowerCase();
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${cleanActor}`;
    const sig = hmacSignature(canonical, this.sharedSecret);

    const res = await fetch(this.bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload, actorEmail: cleanActor, ts, nonce, sig }),
    });
    if (!res.ok) {
      throw new Error(`Apps Script bridge HTTP ${res.status}`);
    }
    const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
    if (!json.ok) {
      throw new Error(json.error || 'Apps Script bridge returned error.');
    }
    return json.data as T;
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
      defaultProject: String(raw.defaultProject || '').trim(),
      sheetUrl: String(raw.sheetUrl || '').trim() || undefined,
      driveFolderUrl: String(raw.driveFolderUrl || '').trim() || undefined,
      createdAt: String(raw.createdAt || now),
      updatedAt: String(raw.updatedAt || now),
    };
  }

  private rememberUser(user: UserRecord): void {
    if (user.email) this.lastActorEmail = user.email;
    this.userCache.set(user.email, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    if (this.usersCache) {
      const next = this.usersCache.users.filter((u) => u.email !== user.email);
      next.push(user);
      this.usersCache = { users: next, expiresAt: this.usersCache.expiresAt };
    }
  }

  override async findUserByEmail(email: string): Promise<UserRecord | null> {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;

    const cached = this.userCache.get(clean);
    if (cached && cached.expiresAt > Date.now()) return cached.user;

    const raw = await this.lookupBridgeUser(clean);
    const user = raw ? this.mapBridgeUser(raw) : null;
    this.userCache.set(clean, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    if (user) this.rememberUser(user);
    return user;
  }

  /**
   * Resolve one user by email. The dedicated `resolveUser` action is the fast
   * path; older bridge deployments fall back to the signed `bootstrap` action,
   * which resolves the same actor without needing the wider user list.
   */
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
      const message = err instanceof Error ? err.message : String(err);
      if (/SNP-AUTH-00[34]/.test(message)) return null;
      throw err;
    }
  }

  override async findUserById(userId: string): Promise<UserRecord | null> {
    const clean = String(userId || '').trim();
    if (!clean) return null;
    if (clean.includes('@')) return this.findUserByEmail(clean);

    const cached = Array.from(this.userCache.values()).find((entry) => entry.user && entry.user.userId === clean);
    if (cached?.user) return cached.user;
    if (this.usersCache) {
      const found = this.usersCache.users.find((u) => u.userId === clean);
      if (found) return found;
    }
    return super.findUserById(clean);
  }

  override async listUsers(): Promise<UserRecord[]> {
    if (this.usersCache && this.usersCache.expiresAt > Date.now()) return this.usersCache.users;
    if (!this.serviceActorEmail) return super.listUsers();

    const raw = await this.callBridge<Record<string, unknown>[]>('listUsers', {}, this.serviceActorEmail);
    const users = (raw || []).map((u) => this.mapBridgeUser(u)).filter((u) => u.email);
    this.usersCache = { users, expiresAt: Date.now() + USER_CACHE_TTL_MS };
    for (const user of users) {
      this.userCache.set(user.email, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
    }
    if (!this.lastActorEmail && users.length) this.lastActorEmail = users[0].email;
    return users;
  }

  override async findRecordById(reimbursementId: string): Promise<ExpenseRecord | null> {
    if (!this.serviceActorEmail) return super.findRecordById(reimbursementId);
    try {
      return await this.callBridge<ExpenseRecord | null>(
        'getRecord',
        { reimbursementId },
        this.serviceActorEmail
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/not found/i.test(message)) return null;
      console.error('[bridge] getRecord failed; checking in-memory records.', message);
      return super.findRecordById(reimbursementId);
    }
  }

  override async findRecordByClientRequestId(clientRequestId: string): Promise<ExpenseRecord | null> {
    if (!this.serviceActorEmail) return super.findRecordByClientRequestId(clientRequestId);
    try {
      return await this.callBridge<ExpenseRecord | null>(
        'findRecordByClientRequestId',
        { clientRequestId },
        this.serviceActorEmail
      );
    } catch (err) {
      console.error('[bridge] findRecordByClientRequestId failed; checking in-memory records.', err instanceof Error ? err.message : err);
      return super.findRecordByClientRequestId(clientRequestId);
    }
  }

  override async updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>): Promise<ExpenseRecord | null> {
    if (!this.serviceActorEmail) return super.updateRecord(reimbursementId, patch);
    try {
      return await this.callBridge<ExpenseRecord | null>(
        'updateRecord',
        { reimbursementId, patch },
        this.serviceActorEmail
      );
    } catch (err) {
      console.error('[bridge] updateRecord failed.', err instanceof Error ? err.message : err);
      throw err;
    }
  }

  override async createRecord(record: ExpenseRecord): Promise<ExpenseRecord> {
    const remote = await this.callBridge<Partial<ExpenseRecord>>('createRecord', { record }, record.email);
    return super.createRecord({ ...record, ...remote });
  }

  override async storeDocument(file: UploadedFilePayload): Promise<DocumentRecord> {
    const owner = await this.findUserById(file.userId);
    const remote = await this.callBridge<Partial<DocumentRecord>>(
      'storeDocument',
      { file },
      owner?.email || this.serviceActorEmail || this.lastActorEmail
    );
    if (!remote.driveFileId || !remote.driveUrl || String(remote.driveFileId).startsWith('DRV_')) {
      throw new Error('SNP-DRIVE-VERIFY-001: Apps Script bridge did not return a verified Drive file ID and URL.');
    }
    const local = await super.storeDocument(file);
    return { ...local, ...remote };
  }

  override async listRecords(filter: RecordFilter): Promise<PaginatedResult<ExpenseRecord>> {
    try {
      const owner = filter.userId ? await this.findUserById(filter.userId) : null;
      const actor = owner?.email || this.serviceActorEmail || this.lastActorEmail;
      return await this.callBridge<PaginatedResult<ExpenseRecord>>('listRecords', { filter }, actor);
    } catch (err) {
      console.error('[bridge] listRecords failed; serving in-memory records.', err instanceof Error ? err.message : err);
      return super.listRecords(filter);
    }
  }

  override async listDropdowns(includeInactive = false): Promise<DropdownOption[]> {
    const cached = this.dropdownCache.get(includeInactive);
    if (cached && cached.expiresAt > Date.now()) return cached.options;
    const actor = this.serviceActorEmail || this.lastActorEmail;
    if (!actor) return super.listDropdowns(includeInactive);
    try {
      const options = await this.callBridge<DropdownOption[]>('listDropdowns', { includeInactive }, actor);
      this.dropdownCache.set(includeInactive, { options, expiresAt: Date.now() + DROPDOWN_CACHE_TTL_MS });
      return options;
    } catch (err) {
      console.error('[bridge] listDropdowns failed; serving in-memory lists.', err instanceof Error ? err.message : err);
      return super.listDropdowns(includeInactive);
    }
  }

  override async listAudits(page = 1, pageSize = 20, query = ''): Promise<PaginatedResult<AuditLogRecord>> {
    if (!this.serviceActorEmail) return super.listAudits(page, pageSize, query);
    try {
      return await this.callBridge<PaginatedResult<AuditLogRecord>>(
        'listAudits',
        { filter: { query }, page, pageSize },
        this.serviceActorEmail
      );
    } catch (err) {
      console.error('[bridge] listAudits failed; serving in-memory audits.', err instanceof Error ? err.message : err);
      return super.listAudits(page, pageSize, query);
    }
  }

  async verifyDuplicates(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('verifyDuplicates', {}, actorEmail);
  }

  async fixDuplicates(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('fixDuplicates', {}, actorEmail);
  }
}
