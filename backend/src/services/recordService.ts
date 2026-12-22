import { AuthError, isPrivilegedRole, requireRole } from '../middleware/auth.ts';
import type { IDataRepository, RecordFilter } from '../repositories/types.ts';
import type { ExpenseRecord, UserRecord } from '../types/domain.ts';
import { newReimbursementId, newUuid } from '../utils/crypto.ts';
import { validateExpensePayload, ValidationError } from './validationService.ts';

export class NotFoundError extends Error {
  readonly status = 404;
  readonly code = 'SNP-NOT-FOUND';

  constructor(message: string) {
    super(message);
  }
}

interface BridgeCapableRepository {
  findRecordByClientRequestId(clientRequestId: string, actorEmail?: string): Promise<ExpenseRecord | null>;
  findRecordById(reimbursementId: string, actorEmail?: string): Promise<ExpenseRecord | null>;
  updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>, actorEmail?: string): Promise<ExpenseRecord | null>;
  justifyBridgeRecord?(
    actorEmail: string,
    reimbursementId: string,
    payload: { comments: string; gpayProof?: { name: string; mimeType: string; dataUrl: string } | null }
  ): Promise<ExpenseRecord>;
  retryBridgeRecord?(actorEmail: string, reimbursementId: string): Promise<ExpenseRecord>;
}

export class RecordService {
  private readonly repo: IDataRepository;

  constructor(repo: IDataRepository) {
    this.repo = repo;
  }

  private assertCanWrite(user: UserRecord): void {
    if (user.role === 'VIEWER') {
      throw new AuthError(403, 'SNP-AUTH-005', 'Viewer accounts are read-only and cannot modify submissions.');
    }
  }

  private isRecordOwner(rec: ExpenseRecord, user: UserRecord): boolean {
    const recUser = (rec.userId || rec.email || '').trim().toLowerCase();
    const recEmail = (rec.email || '').trim().toLowerCase();
    return recUser === user.userId.toLowerCase() || recEmail === user.email.toLowerCase();
  }

  async submitExpense(
    user: UserRecord,
    rawInput: Record<string, unknown>
  ): Promise<{ duplicate: boolean; record: ExpenseRecord; emailNotificationStatus: 'SENT' | 'FAILED' | 'SKIPPED' | 'QUEUED' }> {
    this.assertCanWrite(user);
    const bridgeRepo = this.repo as unknown as BridgeCapableRepository;
    const reqId = String(rawInput.clientRequestId || '').trim();
    if (reqId && this.repo.driverName !== 'apps_script') {
      const existing = await bridgeRepo.findRecordByClientRequestId(reqId, user.email);
      if (existing) {
        if (!this.isRecordOwner(existing, user) && !isPrivilegedRole(user.role)) {
          throw new AuthError(403, 'SNP-AUTH-006', 'Unauthorized clientRequestId.');
        }
        return {
          duplicate: true,
          record: existing,
          emailNotificationStatus: existing.emailNotificationStatus || 'SKIPPED',
        };
      }
    }

    const isAppsScript = this.repo.driverName === 'apps_script';
    let activeMap = new Map<string, Set<string>>();
    let branding: Awaited<ReturnType<typeof this.repo.getBranding>> | undefined;
    if (!isAppsScript) {
      const [activeDropdowns, loadedBranding] = await Promise.all([
        this.repo.listDropdowns(false, user.email),
        this.repo.getBranding(user.email),
      ]);
      branding = loadedBranding;
      for (const opt of activeDropdowns) {
        const k = opt.field.toLowerCase();
        if (!activeMap.has(k)) activeMap.set(k, new Set<string>());
        activeMap.get(k)!.add(opt.value.toLowerCase());
      }
    }

    const valid = validateExpensePayload(rawInput, activeMap, branding);
    const currencySymbol = branding?.currencySymbol || '₹';

    // Semantic duplicate guard for non-bridge repositories when distinct clientRequestIds share identical claim content
    if (!Boolean(rawInput.allowDuplicate) && this.repo.driverName !== 'apps_script') {
      const prior = await this.repo.listRecords({ page: 1, pageSize: 100, userId: user.userId }, user.email);
      const detLower = valid.expenseDetails.trim().toLowerCase();
      const firstBillId = String(rawInput.driveFileId || '').split(/[\s\n,]+/).map((s) => s.trim()).filter(Boolean)[0] || '';
      const semanticDup = prior.items.find((r) => {
        const st = String(r.status || '').toUpperCase();
        if (st !== 'SYNCED' && st !== 'SYNCED_NOTIFICATION_FAILED' && st !== 'NEEDS_JUSTIFICATION') return false;
        if (r.expenseDate !== valid.expenseDate) return false;
        if (Math.round((r.enteredAmount || 0) * 100) !== Math.round(valid.enteredAmount * 100)) return false;
        if (r.expenseType.trim().toLowerCase() !== valid.expenseType.trim().toLowerCase()) return false;
        if (r.location.trim().toLowerCase() !== valid.location.trim().toLowerCase()) return false;
        const rFirstBill = String(r.driveFileId || '').split(/[\s\n,]+/).map((s) => s.trim()).filter(Boolean)[0] || '';
        const sameBill = Boolean(firstBillId && rFirstBill && firstBillId === rFirstBill);
        const sameDet = String(r.expenseDetails || '').trim().toLowerCase() === detLower;
        return sameBill || sameDet;
      });
      if (semanticDup) {
        return {
          duplicate: true,
          record: semanticDup,
          emailNotificationStatus: semanticDup.emailNotificationStatus || 'SKIPPED',
        };
      }
    }

    const gpayUrl = String(rawInput.gpayUrl || '').trim();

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
      amountCheck: 'PENDING',
      comments: valid.comments,
      status: 'SYNCED',
      driveFileId: String(rawInput.driveFileId || ''),
      driveUrl: String(rawInput.driveUrl || ''),
      gpayFileId: String(rawInput.gpayFileId || ''),
      gpayUrl,
      commentFileId: String(rawInput.commentFileId || '') || undefined,
      commentUrl: String(rawInput.commentUrl || '') || undefined,
      errorCode: '',
      errorMessage: '',
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const created = (await this.repo.createRecord(record)) as ExpenseRecord & { duplicate?: boolean };
    const isDup = Boolean(created.duplicate);
    if (!isDup) {
      try {
        await this.repo.createNotification({
          notificationId: newUuid(),
          userId: user.userId,
          recordId: created.reimbursementId,
          title: `Expense ${created.reimbursementId} Saved`,
          message: `${created.expenseType} (${currencySymbol}${created.enteredAmount}) recorded.`,
          type: created.status === 'NEEDS_JUSTIFICATION' ? 'MISMATCH' : 'SYNCED',
          read: false,
          createdAt: now,
        });
      } catch (ignore) {}
    }

    return {
      duplicate: isDup,
      record: created,
      emailNotificationStatus: created.emailNotificationStatus || 'SKIPPED',
    };
  }

  async listForUser(user: UserRecord, filter: RecordFilter) {
    const scopedFilter: RecordFilter = isPrivilegedRole(user.role)
      ? filter
      : { ...filter, userId: user.userId };
    return this.repo.listRecords(scopedFilter, user.email);
  }

  async getById(user: UserRecord, reimbursementId: string): Promise<ExpenseRecord> {
    const bridgeRepo = this.repo as unknown as BridgeCapableRepository;
    const rec = await bridgeRepo.findRecordById(reimbursementId, user.email);
    if (!rec) throw new NotFoundError(`Record ${reimbursementId} not found.`);
    if (!this.isRecordOwner(rec, user) && !isPrivilegedRole(user.role)) {
      throw new AuthError(403, 'SNP-AUTH-006', 'You cannot access another employee record.');
    }
    return rec;
  }

  async updateForUser(user: UserRecord, reimbursementId: string, patch: Record<string, unknown>): Promise<ExpenseRecord> {
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    if (!isPrivilegedRole(user.role) && String(cur.amountCheck || '').toUpperCase() === 'MATCH') {
      throw new ValidationError('Approved expenses cannot be edited. Only unapproved expenses can be modified.');
    }
    const allowed: Partial<ExpenseRecord> = {};
    if (typeof patch.expenseDetails === 'string' && patch.expenseDetails.trim().length >= 3) {
      allowed.expenseDetails = patch.expenseDetails.trim();
    }
    if (typeof patch.comments === 'string') allowed.comments = patch.comments.trim();
    if (typeof patch.expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(patch.expenseDate.trim())) {
      allowed.expenseDate = patch.expenseDate.trim();
    }
    if (typeof patch.expenseType === 'string' && patch.expenseType.trim()) {
      allowed.expenseType = patch.expenseType.trim();
    }
    if (typeof patch.location === 'string' && patch.location.trim()) {
      allowed.location = patch.location.trim();
    }
    if (typeof patch.cciName === 'string') allowed.cciName = patch.cciName.trim();
    if (typeof patch.modeOfTransport === 'string') allowed.modeOfTransport = patch.modeOfTransport.trim();
    if (typeof patch.projectAdmin === 'string') allowed.projectAdmin = patch.projectAdmin.trim();
    if (typeof patch.driveFileId === 'string') allowed.driveFileId = patch.driveFileId.trim();
    if (typeof patch.driveUrl === 'string') allowed.driveUrl = patch.driveUrl.trim();
    if (patch.enteredAmount !== undefined) {
      const amt = Number(patch.enteredAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new ValidationError('Invalid amount.');
      allowed.enteredAmount = amt;
    }

    // If employee edited a flagged/mismatch claim, reset to SYNCED + PENDING for Admin re-check
    const isResubmit =
      !isPrivilegedRole(user.role) &&
      (cur.status === 'NEEDS_JUSTIFICATION' || cur.amountCheck === 'MISMATCH') &&
      (allowed.enteredAmount !== undefined ||
        allowed.expenseDetails !== undefined ||
        allowed.driveUrl !== undefined ||
        allowed.comments !== undefined);
    if (isResubmit) {
      allowed.status = 'SYNCED';
      allowed.amountCheck = 'PENDING';
      allowed.errorMessage = '';
      allowed.errorCode = '';
    }

    const bridgeRepo = this.repo as unknown as BridgeCapableRepository;
    const updated = await bridgeRepo.updateRecord(reimbursementId, allowed, user.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: user.userId,
        actorEmail: user.email,
        action: isResubmit ? 'RECORD_EDITED_RESUBMITTED' : 'RECORD_UPDATED',
        entity: 'RECORDS',
        entityId: reimbursementId,
        oldStatus: cur.status,
        newStatus: updated?.status || cur.status,
        metadata: JSON.stringify(allowed),
        timestamp: new Date().toISOString(),
      });
    } catch (ignore) {}
    return updated!;
  }

  async reviewRecord(
    actor: UserRecord,
    reimbursementId: string,
    payload: { decision?: string; issueNote?: string }
  ): Promise<ExpenseRecord> {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    const cur = await this.getById(actor, reimbursementId);
    const decision = String(payload.decision || '').trim().toUpperCase();
    const issueNote = String(payload.issueNote || '').trim();

    if (decision !== 'APPROVE' && decision !== 'MISMATCH') {
      throw new ValidationError('Decision must be APPROVE or MISMATCH.');
    }
    if (decision === 'MISMATCH' && !issueNote) {
      throw new ValidationError('Please describe the issue before sending to the user.');
    }

    const patch: Partial<ExpenseRecord> =
      decision === 'APPROVE'
        ? {
            amountCheck: 'MATCH',
            status: 'SYNCED',
            errorCode: '',
            errorMessage: '',
          }
        : {
            amountCheck: 'MISMATCH',
            status: 'NEEDS_JUSTIFICATION',
            errorCode: 'SNP-ADMIN-MISMATCH',
            errorMessage: issueNote,
          };

    const updated = await this.repo.updateRecord(reimbursementId, patch, actor.email);
    try {
      await this.repo.createNotification({
        notificationId: newUuid(),
        userId: cur.userId || cur.email,
        type: decision === 'APPROVE' ? 'SYNCED' : 'MISMATCH',
        title:
          decision === 'APPROVE'
            ? `Approved (Matched): ${reimbursementId}`
            : `Action Required: ${reimbursementId}`,
        message:
          decision === 'APPROVE'
            ? `Your expense (${reimbursementId}) was approved by ${actor.name} and marked Matched.`
            : `${actor.name} flagged an issue: "${issueNote}". Open the expense in SnapNPay to edit and resubmit.`,
        read: false,
        createdAt: new Date().toISOString(),
      });
    } catch (ignore) {}
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: decision === 'APPROVE' ? 'ADMIN_APPROVED_MATCH' : 'ADMIN_FLAGGED_MISMATCH',
        entity: 'RECORDS',
        entityId: reimbursementId,
        oldStatus: `${cur.status}/${cur.amountCheck}`,
        newStatus: `${patch.status}/${patch.amountCheck}`,
        metadata: JSON.stringify({ issueNote }),
        timestamp: new Date().toISOString(),
      });
    } catch (ignore) {}
    return updated!;
  }

  async deleteForUser(user: UserRecord, reimbursementId: string): Promise<boolean> {
    this.assertCanWrite(user);
    if (!isPrivilegedRole(user.role)) {
      throw new AuthError(403, 'SNP-AUTH-005', 'Only Admin or Finance can delete expense claims.');
    }
    const isAppsScript = this.repo.driverName === 'apps_script';
    const cur = isAppsScript ? null : await this.getById(user, reimbursementId);
    const ok = await this.repo.deleteRecord(reimbursementId, user.email);
    if (ok && !isAppsScript && cur) {
      try {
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
      } catch (ignore) {}
    }
    return ok;
  }

  async justifyRecord(
    user: UserRecord,
    reimbursementId: string,
    payload: { comments?: string; gpayFileId?: string; gpayUrl?: string; gpayProof?: { name: string; mimeType: string; dataUrl: string } }
  ): Promise<ExpenseRecord> {
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    const comments = String(payload.comments || '').trim();
    if (!comments) {
      throw new ValidationError('Comments are required for an amount mismatch.');
    }
    if (cur.status === 'SYNCED') return cur;

    const bridgeRepo = this.repo as unknown as BridgeCapableRepository;
    if (typeof bridgeRepo.justifyBridgeRecord === 'function') {
      return bridgeRepo.justifyBridgeRecord(user.email, reimbursementId, {
        comments,
        gpayProof: payload.gpayProof || null,
      });
    }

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
    this.assertCanWrite(user);
    const cur = await this.getById(user, reimbursementId);
    if (cur.status === 'SYNCED') return cur;

    const bridgeRepo = this.repo as unknown as BridgeCapableRepository;
    if (typeof bridgeRepo.retryBridgeRecord === 'function') {
      return bridgeRepo.retryBridgeRecord(user.email, reimbursementId);
    }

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
    const isAppsScript = this.repo.driverName === 'apps_script';
    const [list, notes, docs] = await Promise.all([
      this.listForUser(user, { page: 1, pageSize: 200 }),
      this.repo.listNotifications(user.userId).catch(() => []),
      isAppsScript
        ? Promise.resolve([])
        : this.repo.listDocuments(isPrivilegedRole(user.role) ? {} : { userId: user.userId }).catch(() => []),
    ]);
    const items = list.items.filter((r) => {
      const st = String(r.status || '').toUpperCase();
      return st !== 'DUPLICATE_REMOVED' && st !== 'DELETED_IN_SHEET' && st !== 'DELETED_BY_ADMIN';
    });
    const byCategory: Record<string, { count: number; amount: number }> = {};
    for (const r of items) {
      if (!byCategory[r.expenseType]) byCategory[r.expenseType] = { count: 0, amount: 0 };
      byCategory[r.expenseType].count += 1;
      byCategory[r.expenseType].amount += r.enteredAmount;
    }
    const syncedCount = items.filter((r) => {
      const st = String(r.status || '').toUpperCase();
      return st === 'SYNCED' || st === 'SYNCED_NOTIFICATION_FAILED';
    }).length;
    const matchedCount = items.filter((r) => String(r.amountCheck || '').toUpperCase() === 'MATCH').length;
    const mismatchCount = items.filter(
      (r) =>
        String(r.status || '').toUpperCase() === 'NEEDS_JUSTIFICATION' ||
        String(r.amountCheck || '').toUpperCase() === 'MISMATCH'
    ).length;
    const pendingCount = items.filter((r) => {
      const st = String(r.status || '').toUpperCase();
      const ac = String(r.amountCheck || 'PENDING').toUpperCase();
      if (st === 'NEEDS_JUSTIFICATION' || ac === 'MISMATCH' || ac === 'MATCH' || st === 'FAILED_RETRYABLE') return false;
      return true;
    }).length;
    const failedCount = items.filter((r) => String(r.status || '').toUpperCase() === 'FAILED_RETRYABLE').length;

    return {
      totalCount: items.length,
      totalAmount: items.reduce((s, r) => s + (r.enteredAmount || 0), 0),
      syncedCount,
      matchedCount,
      pendingCount,
      mismatchCount,
      failedCount,
      unreadNotifications: notes.filter((n) => !n.read).length,
      byCategory,
      recentRecords: items.slice(0, 5),
      recentDocuments: docs.slice(0, 5),
    };
  }
}
