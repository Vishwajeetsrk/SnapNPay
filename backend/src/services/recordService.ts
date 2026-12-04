import { isPrivilegedRole, AuthError } from '../middleware/auth.ts';
import type { IDataRepository, RecordFilter } from '../repositories/types.ts';
import type { ExpenseRecord, UserRecord } from '../types/domain.ts';
import { newReimbursementId, newUuid } from '../utils/crypto.ts';
import { validateExpensePayload, ValidationError } from './validationService.ts';

export class RecordService {
  private readonly repo: IDataRepository;

  constructor(repo: IDataRepository) {
    this.repo = repo;
  }

  async submitExpense(user: UserRecord, rawInput: Record<string, unknown>): Promise<{ duplicate: boolean; record: ExpenseRecord }> {
    const reqId = String(rawInput.clientRequestId || '').trim();
    if (reqId) {
      const existing = await this.repo.findRecordByClientRequestId(reqId);
      if (existing) {
        if (existing.userId !== user.userId && !isPrivilegedRole(user.role)) {
          throw new AuthError(403, 'SNP-AUTH-006', 'Unauthorized clientRequestId.');
        }
        return { duplicate: true, record: existing };
      }
    }

    const activeDropdowns = await this.repo.listDropdowns(false);
    const activeMap = new Map<string, Set<string>>();
    for (const opt of activeDropdowns) {
      const k = opt.field.toLowerCase();
      if (!activeMap.has(k)) activeMap.set(k, new Set<string>());
      activeMap.get(k)!.add(opt.value.toLowerCase());
    }

    const valid = validateExpensePayload(rawInput, activeMap);
    const branding = await this.repo.getBranding();
    const now = new Date().toISOString();
    const reimbursementId = newReimbursementId();

    const record: ExpenseRecord = {
      reimbursementId,
      clientRequestId: valid.clientRequestId,
      userId: user.userId,
      email: user.email,
      name: user.name,
      sheetName: user.sheetName || user.name,
      targetRow: null,
      expenseDate: valid.expenseDate,
      expenseType: valid.expenseType,
      location: valid.location,
      cciName: valid.cciName,
      modeOfTransport: valid.modeOfTransport,
      expenseDetails: valid.expenseDetails,
      projectAdmin: valid.projectAdmin,
      enteredAmount: valid.enteredAmount,
      ocrAmount: null,
      difference: null,
      amountCheck: branding.ocrMode === 'WEBHOOK' ? 'PENDING' : 'PENDING',
      comments: valid.comments,
      status: 'SYNCED',
      driveFileId: String(rawInput.driveFileId || ''),
      driveUrl: String(rawInput.driveUrl || ''),
      gpayFileId: String(rawInput.gpayFileId || ''),
      gpayUrl: String(rawInput.gpayUrl || ''),
      errorCode: '',
      errorMessage: '',
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.repo.createRecord(record);
    await this.repo.createNotification({
      notificationId: newUuid(),
      userId: user.userId,
      recordId: created.reimbursementId,
      title: `Expense ${created.reimbursementId} Saved`,
      message: `${created.expenseType} (${branding.currencySymbol}${created.enteredAmount}) recorded.`,
      type: 'SYNCED',
      read: false,
      createdAt: now,
    });
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: 'RECORD_CREATED',
      entity: 'RECORDS',
      entityId: created.reimbursementId,
      oldStatus: '',
      newStatus: created.status,
      metadata: JSON.stringify({ amount: created.enteredAmount, targetRow: created.targetRow }),
      timestamp: now,
    });

    return { duplicate: false, record: created };
  }

  async listForUser(user: UserRecord, filter: RecordFilter) {
    const scopedFilter: RecordFilter = isPrivilegedRole(user.role)
      ? filter
      : { ...filter, userId: user.userId };
    return this.repo.listRecords(scopedFilter);
  }

  async getById(user: UserRecord, reimbursementId: string): Promise<ExpenseRecord> {
    const rec = await this.repo.findRecordById(reimbursementId);
    if (!rec) throw new ValidationError(`Record ${reimbursementId} not found.`);
    if (rec.userId !== user.userId && !isPrivilegedRole(user.role)) {
      throw new AuthError(403, 'SNP-AUTH-006', 'You cannot access another employee record.');
    }
    return rec;
  }

  async updateForUser(user: UserRecord, reimbursementId: string, patch: Record<string, unknown>): Promise<ExpenseRecord> {
    const cur = await this.getById(user, reimbursementId);
    if (user.role === 'VIEWER') {
      throw new AuthError(403, 'SNP-AUTH-005', 'Viewers cannot modify records.');
    }
    const allowed: Partial<ExpenseRecord> = {};
    if (typeof patch.expenseDetails === 'string' && patch.expenseDetails.trim().length >= 3) {
      allowed.expenseDetails = patch.expenseDetails.trim();
    }
    if (typeof patch.comments === 'string') allowed.comments = patch.comments.trim();
    if (patch.enteredAmount !== undefined) {
      const amt = Number(patch.enteredAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new ValidationError('Invalid amount.');
      allowed.enteredAmount = amt;
    }

    const updated = await this.repo.updateRecord(reimbursementId, allowed);
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: 'RECORD_UPDATED',
      entity: 'RECORDS',
      entityId: reimbursementId,
      oldStatus: cur.status,
      newStatus: updated?.status || cur.status,
      metadata: JSON.stringify(allowed),
      timestamp: new Date().toISOString(),
    });
    return updated!;
  }

  async deleteForUser(user: UserRecord, reimbursementId: string): Promise<boolean> {
    const cur = await this.getById(user, reimbursementId);
    if (!isPrivilegedRole(user.role) && cur.userId !== user.userId) {
      throw new AuthError(403, 'SNP-AUTH-005', 'Unauthorized delete.');
    }
    const ok = await this.repo.deleteRecord(reimbursementId);
    if (ok) {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: user.userId,
        actorEmail: user.email,
        action: 'RECORD_DELETED',
        entity: 'RECORDS',
        entityId: reimbursementId,
        oldStatus: cur.status,
        newStatus: 'DELETED',
        metadata: '',
        timestamp: new Date().toISOString(),
      });
    }
    return ok;
  }

  async justifyRecord(
    user: UserRecord,
    reimbursementId: string,
    payload: { comments?: string; gpayFileId?: string; gpayUrl?: string }
  ): Promise<ExpenseRecord> {
    const cur = await this.getById(user, reimbursementId);
    const comments = String(payload.comments || '').trim();
    if (!comments) {
      throw new ValidationError('Comments are required for an amount mismatch.');
    }
    if (cur.status === 'SYNCED') return cur;

    const updated = await this.repo.updateRecord(reimbursementId, {
      comments: cur.comments ? `${cur.comments}\n[Justification] ${comments}` : `[Justification] ${comments}`,
      gpayFileId: payload.gpayFileId || cur.gpayFileId,
      gpayUrl: payload.gpayUrl || cur.gpayUrl,
      status: 'SYNCED',
    });
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: 'MISMATCH_JUSTIFIED',
      entity: 'RECORDS',
      entityId: reimbursementId,
      oldStatus: cur.status,
      newStatus: 'SYNCED',
      metadata: comments,
      timestamp: new Date().toISOString(),
    });
    return updated!;
  }

  async retryRecord(user: UserRecord, reimbursementId: string): Promise<ExpenseRecord> {
    const cur = await this.getById(user, reimbursementId);
    if (cur.status === 'SYNCED') return cur;
    const updated = await this.repo.updateRecord(reimbursementId, {
      status: 'SYNCED',
      retryCount: (cur.retryCount || 0) + 1,
      errorCode: '',
      errorMessage: '',
    });
    await this.repo.appendAudit({
      logId: newUuid(),
      userId: user.userId,
      actorEmail: user.email,
      action: 'RECORD_RETRIED',
      entity: 'RECORDS',
      entityId: reimbursementId,
      oldStatus: cur.status,
      newStatus: 'SYNCED',
      metadata: `retryCount=${updated?.retryCount || 1}`,
      timestamp: new Date().toISOString(),
    });
    return updated!;
  }

  async getDashboardSummary(user: UserRecord) {
    const list = await this.listForUser(user, { page: 1, pageSize: 100 });
    const notes = await this.repo.listNotifications(user.userId);
    const docs = await this.repo.listDocuments(isPrivilegedRole(user.role) ? {} : { userId: user.userId });
    const items = list.items;
    return {
      totalCount: list.total,
      totalAmount: items.reduce((s, r) => s + (r.enteredAmount || 0), 0),
      syncedCount: items.filter((r) => r.status === 'SYNCED').length,
      pendingCount: items.filter((r) => r.amountCheck === 'PENDING').length,
      mismatchCount: items.filter((r) => r.status === 'NEEDS_JUSTIFICATION').length,
      failedCount: items.filter((r) => r.status === 'FAILED_RETRYABLE').length,
      unreadNotifications: notes.filter((n) => !n.read).length,
      recentRecords: items.slice(0, 5),
      recentDocuments: docs.slice(0, 5),
    };
  }
}
