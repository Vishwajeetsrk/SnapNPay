import crypto from 'node:crypto';
import { hmacSignature } from '../utils/crypto.ts';
import { MemoryRepository } from './memoryRepository.ts';
import type { IDataRepository, PaginatedResult, RecordFilter, UploadedFilePayload } from './types.ts';
import type { AuditLogRecord, DocumentRecord, DropdownOption, ExpenseRecord, UserRecord } from '../types/domain.ts';

/**
 * Signed HMAC-SHA256 bridge connecting this Node API to SnapNPay's deployed Apps Script Web App (`apps-script/bridge.gs`).
 * Transmits { ts, nonce, sig } in the JSON body because Google Apps Script strips custom HTTP request headers.
 */
export class AppsScriptBridgeRepository extends MemoryRepository implements IDataRepository {
  override readonly driverName = 'apps_script';
  private readonly bridgeUrl: string;
  private readonly sharedSecret: string;

  constructor(bridgeUrl: string, sharedSecret: string) {
    super();
    this.bridgeUrl = bridgeUrl;
    this.sharedSecret = sharedSecret;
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

  override async createRecord(record: ExpenseRecord): Promise<ExpenseRecord> {
    const remote = await this.callBridge<Partial<ExpenseRecord>>('createRecord', { record }, record.email);
    return super.createRecord({ ...record, ...remote });
  }

  override async storeDocument(file: UploadedFilePayload): Promise<DocumentRecord> {
    const owner = await this.findUserById(file.userId);
    const remote = await this.callBridge<Partial<DocumentRecord>>(
      'storeDocument',
      { file },
      owner?.email || ''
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
      return await this.callBridge<PaginatedResult<ExpenseRecord>>('listRecords', { filter }, owner?.email || '');
    } catch {
      return super.listRecords(filter);
    }
  }

  override async listDropdowns(includeInactive = false): Promise<DropdownOption[]> {
    try {
      const users = await this.listUsers();
      const anyActive = users.find((u) => u.active);
      if (!anyActive) return super.listDropdowns(includeInactive);
      return await this.callBridge<DropdownOption[]>('listDropdowns', { includeInactive }, anyActive.email);
    } catch {
      return super.listDropdowns(includeInactive);
    }
  }

  override async listUsers(): Promise<UserRecord[]> {
    return super.listUsers();
  }

  override async listAudits(page: number, pageSize: number, query?: string): Promise<PaginatedResult<AuditLogRecord>> {
    return super.listAudits(page, pageSize, query);
  }

  async verifyDuplicates(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('verifyDuplicates', {}, actorEmail);
  }

  async fixDuplicates(actorEmail: string): Promise<Record<string, unknown>> {
    return this.callBridge<Record<string, unknown>>('fixDuplicates', {}, actorEmail);
  }
}
