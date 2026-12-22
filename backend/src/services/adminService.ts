import type { BackendEnv } from '../config/env.ts';
import { isPrivilegedRole, requireRole } from '../middleware/auth.ts';
import type { IDataRepository } from '../repositories/types.ts';
import type { DropdownOption, OrganizationBranding, UserRecord, UserRole } from '../types/domain.ts';
import { newUuid, normalizeAppName, sanitizeHexColor } from '../utils/crypto.ts';
import { syncFirebaseAuthUser } from './firebaseService.ts';
import { validateEmail, ValidationError } from './validationService.ts';

function parseBoolInput(val: unknown, fallback: boolean): boolean {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no') return false;
  if (s === 'true' || s === '1' || s === 'yes') return true;
  return Boolean(val);
}

function escapeCsvCell(val: unknown): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export class AdminService {
  private readonly repo: IDataRepository;
  private readonly env?: BackendEnv;

  constructor(repo: IDataRepository, env?: BackendEnv) {
    this.repo = repo;
    this.env = env;
  }

  async listUsers(actor: UserRecord): Promise<UserRecord[]> {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    return this.repo.listUsers(actor.email);
  }

  async saveUser(actor: UserRecord, payload: Record<string, unknown>): Promise<UserRecord> {
    requireRole(actor, ['ADMIN']);
    const email = validateEmail(payload.email);
    const domain = email.split('@')[1] || '';
    if (this.env?.allowedDomains.length && !this.env.allowedDomains.includes(domain)) {
      throw new ValidationError(`Email domain "${domain}" is not in ALLOWED_DOMAINS.`);
    }
    const name = String(payload.name ?? '').trim();
    if (!name) throw new ValidationError('Full name is required.');
    const rawRoleInput = String(payload.role || 'EMPLOYEE').trim().toUpperCase();
    const roleRaw = rawRoleInput === 'SUPER_ADMIN' ? 'ADMIN' : rawRoleInput;
    const validRoles: UserRole[] = ['ADMIN', 'FINANCE', 'MANAGER', 'EMPLOYEE', 'VIEWER'];
    if (!validRoles.includes(roleRaw as UserRole)) {
      throw new ValidationError(`Invalid role "${roleRaw}".`);
    }
    const active = parseBoolInput(payload.active, true);
    const rawPassword = typeof payload.password === 'string' ? payload.password : '';
    if (rawPassword && rawPassword.length < 6) {
      throw new ValidationError('Password must be at least 6 characters.');
    }

    const existing = await this.repo.findUserByEmail(email);
    if (this.env) {
      try {
        await syncFirebaseAuthUser(
          this.env,
          email,
          name,
          active,
          roleRaw as UserRole,
          rawPassword || undefined
        );
      } catch (pwErr) {
        if (rawPassword) {
          throw new ValidationError(pwErr instanceof Error ? pwErr.message : 'Unable to set password.');
        }
      }
    }

    const saved = await this.repo.upsertUser({
      userId: existing?.userId || email,
      email,
      name,
      phone: String(payload.phone ?? existing?.phone ?? ''),
      role: roleRaw as UserRole,
      active,
      sheetName: String(payload.sheetName ?? existing?.sheetName ?? name).trim(),
      driveFolderId: String(payload.driveFolderId ?? existing?.driveFolderId ?? '').trim(),
      notesFolderId: String(payload.notesFolderId ?? existing?.notesFolderId ?? '').trim(),
      defaultProject: String(payload.defaultProject ?? existing?.defaultProject ?? '').trim(),
      avatarUrl: existing?.avatarUrl,
      expoPushToken: existing?.expoPushToken,
      fcmToken: existing?.fcmToken,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }, actor.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: existing ? 'USER_UPDATED' : 'USER_CREATED',
        entity: 'USERS',
        entityId: saved.email,
        oldStatus: existing?.role || '',
        newStatus: saved.role,
        metadata: JSON.stringify({ active: saved.active }),
        timestamp: new Date().toISOString(),
      });
    } catch (ignore) { }
    return saved;
  }

  async saveDropdownOption(actor: UserRecord, payload: Record<string, unknown>): Promise<DropdownOption> {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    const field = String(payload.field || '').trim();
    const value = String(payload.value || '').trim();
    if (!field || !value) throw new ValidationError('Field and Value are required.');
    const now = new Date().toISOString();
    const list = await this.repo.listDropdowns(true, actor.email);
    const maxOrder = list.reduce((m, x) => Math.max(m, x.sortOrder), 0);

    const opt = await this.repo.upsertDropdown({
      id: String(payload.id || `LST-${Date.now().toString(36).toUpperCase()}`),
      field,
      value,
      displayLabel: String(payload.displayLabel || value).trim(),
      active: parseBoolInput(payload.active, true),
      sortOrder: payload.sortOrder !== undefined ? Number(payload.sortOrder) : maxOrder + 1,
      source: 'ADMIN',
      isSystemOption: parseBoolInput(payload.isSystemOption, false),
      notes: String(payload.notes || ''),
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    }, actor.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: 'LIST_ITEM_UPSERTED',
        entity: 'LISTS',
        entityId: opt.id,
        oldStatus: '',
        newStatus: opt.active ? 'ACTIVE' : 'DISABLED',
        metadata: `${opt.field}=${opt.value}`,
        timestamp: now,
      });
    } catch (ignore) { }
    return opt;
  }

  async editDropdownOption(actor: UserRecord, id: string, patch: Record<string, unknown>): Promise<DropdownOption> {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    const all = await this.repo.listDropdowns(true, actor.email);
    const cur = all.find((x) => x.id === id);
    if (!cur) throw new ValidationError('Dropdown option not found.');
    const nextVal = patch.value !== undefined ? String(patch.value).trim() : cur.value;
    if (cur.usageCount > 0 && nextVal !== cur.value && !patch.confirmHistoricalRename) {
      throw new ValidationError(`Option "${cur.value}" is used by ${cur.usageCount} reimbursements. Disabling is safer than renaming.`);
    }
    const updated = await this.repo.editDropdown(id, {
      field: patch.field !== undefined ? String(patch.field).trim() : cur.field,
      value: nextVal,
      displayLabel: patch.displayLabel !== undefined ? String(patch.displayLabel).trim() : cur.displayLabel,
      active: patch.active !== undefined ? parseBoolInput(patch.active, cur.active) : cur.active,
      sortOrder: patch.sortOrder !== undefined ? Number(patch.sortOrder) : cur.sortOrder,
      notes: patch.notes !== undefined ? String(patch.notes) : cur.notes,
    }, actor.email);
    return updated!;
  }

  async deleteDropdownOption(actor: UserRecord, id: string): Promise<boolean> {
    requireRole(actor, ['ADMIN']);
    const all = await this.repo.listDropdowns(true, actor.email);
    const cur = all.find((x) => x.id === id);
    if (!cur) throw new ValidationError('Dropdown option not found.');
    if (cur.usageCount > 0 || cur.isSystemOption) {
      throw new ValidationError('Cannot delete used or system option. Disable it instead.');
    }
    return this.repo.deleteDropdown(id, actor.email);
  }

  async reorderDropdownOption(actor: UserRecord, id: string, direction: 'UP' | 'DOWN'): Promise<boolean> {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    if (direction !== 'UP' && direction !== 'DOWN') {
      throw new ValidationError('Direction must be UP or DOWN.');
    }
    return this.repo.reorderDropdown(id, direction, actor.email);
  }

  async exportDropdowns(actor: UserRecord, format: 'CSV' | 'JSON') {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    const rows = await this.repo.listDropdowns(true, actor.email);
    if (format === 'JSON') {
      return { format: 'JSON', content: JSON.stringify({ count: rows.length, lists: rows }, null, 2) };
    }
    const header = 'ID,Field,Value,DisplayLabel,Active,SortOrder,Source,UsageCount';
    const lines = rows.map((r) =>
      [r.id, r.field, r.value, r.displayLabel, r.active, r.sortOrder, r.source, r.usageCount].map(escapeCsvCell).join(',')
    );
    return { format: 'CSV', content: [header, ...lines].join('\n') };
  }

  async listAudits(actor: UserRecord, page = 1, pageSize = 20, query = '') {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    return this.repo.listAudits(page, pageSize, query, actor.email);
  }

  async updateBranding(actor: UserRecord, patch: Record<string, unknown>): Promise<OrganizationBranding> {
    requireRole(actor, ['ADMIN']);
    const nextPatch: Partial<OrganizationBranding> = {};
    if (patch.appName !== undefined) {
      const raw = String(patch.appName).trim();
      if (raw && /^[\.\-_!?,:;\/\\]+$/.test(raw)) {
        throw new ValidationError('App Name cannot be punctuation or placeholder.');
      }
      nextPatch.appName = normalizeAppName(raw);
    }
    if (patch.organizationName !== undefined) nextPatch.organizationName = String(patch.organizationName).trim() || 'Guardians of Dreams';
    if (patch.shortName !== undefined) nextPatch.shortName = String(patch.shortName).trim() || 'GoD';
    if (patch.tagline !== undefined) nextPatch.tagline = String(patch.tagline).trim() || 'Internal Expense & Reimbursement Portal';
    if (patch.supportEmail !== undefined) nextPatch.supportEmail = String(patch.supportEmail).trim();
    if (patch.websiteUrl !== undefined) {
      const site = String(patch.websiteUrl).trim();
      if (site && !/^https?:\/\//i.test(site)) throw new ValidationError('Website URL must start with http:// or https://');
      nextPatch.websiteUrl = site;
    }
    if (patch.logoUrl !== undefined) {
      const logo = String(patch.logoUrl).trim();
      if (logo && !/^https:\/\//i.test(logo) && !/^data:image\//i.test(logo)) {
        throw new ValidationError('Logo URL must be HTTPS or an image data URI.');
      }
      nextPatch.logoUrl = logo;
    }
    if (patch.currency !== undefined) nextPatch.currency = String(patch.currency).trim().toUpperCase() || 'INR';
    if (patch.currencySymbol !== undefined) nextPatch.currencySymbol = String(patch.currencySymbol).trim() || '₹';
    if (patch.gpayPolicy !== undefined) {
      const gp = String(patch.gpayPolicy).trim().toUpperCase();
      if (gp === 'OPTIONAL' || gp === 'REQUIRED_ON_MISMATCH' || gp === 'ALWAYS_REQUIRED') nextPatch.gpayPolicy = gp;
    }
    if (patch.ocrMode !== undefined) {
      const om = String(patch.ocrMode).trim().toUpperCase();
      if (om === 'MANUAL' || om === 'GEMINI_FREE' || om === 'OCR_SPACE_FREE' || om === 'WEBHOOK' || om === 'OFF') {
        nextPatch.ocrMode = om;
      }
    }
    if (patch.allowFutureDates !== undefined) nextPatch.allowFutureDates = parseBoolInput(patch.allowFutureDates, false);
    if (patch.requireCciForTravel !== undefined) nextPatch.requireCciForTravel = parseBoolInput(patch.requireCciForTravel, false);
    if (patch.requireProjectAdmin !== undefined) nextPatch.requireProjectAdmin = parseBoolInput(patch.requireProjectAdmin, false);
    if (patch.maxFileMb !== undefined && Number(patch.maxFileMb) > 0) nextPatch.maxFileMb = Number(patch.maxFileMb);
    if (patch.maxFilesPerSubmission !== undefined && Number(patch.maxFilesPerSubmission) > 0) {
      nextPatch.maxFilesPerSubmission = Number(patch.maxFilesPerSubmission);
    }
    if (patch.maxAmountInr !== undefined && Number(patch.maxAmountInr) > 0) {
      nextPatch.maxAmountInr = Number(patch.maxAmountInr);
    }
    if (patch.primaryColor !== undefined) {
      const c = String(patch.primaryColor).trim();
      if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw new ValidationError('Primary Color must be a 6-digit HEX color.');
      nextPatch.primaryColor = sanitizeHexColor(c);
    }
    if (patch.secondaryColor !== undefined) {
      const c = String(patch.secondaryColor).trim();
      if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw new ValidationError('Secondary Color must be a 6-digit HEX color.');
      nextPatch.secondaryColor = sanitizeHexColor(c, '#314d7c');
    }
    if (patch.emailDesign && typeof patch.emailDesign === 'object') {
      const ed = patch.emailDesign as Record<string, unknown>;
      const layoutRaw = String(ed.layoutStyle || 'MODERN_CARD').toUpperCase();
      nextPatch.emailDesign = {
        layoutStyle: layoutRaw === 'BANNER_HEADER' || layoutRaw === 'COMPACT_EXEC' ? layoutRaw : 'MODERN_CARD',
        headerColor: sanitizeHexColor(ed.headerColor, '#151e2d'),
        buttonColor: sanitizeHexColor(ed.buttonColor, '#fdbf08'),
        accentColor: sanitizeHexColor(ed.accentColor, '#5a7ca5'),
        canvasColor: sanitizeHexColor(ed.canvasColor, '#f4f7fa'),
        footerNote: String(ed.footerNote || '').trim(),
        logoUrl: String(ed.logoUrl || '').trim(),
        showLogo: parseBoolInput(ed.showLogo, true),
        showQuickLinks: parseBoolInput(ed.showQuickLinks, true),
        adminNotificationEmails: String(ed.adminNotificationEmails || '').trim(),
        financeNotificationEmails: String(ed.financeNotificationEmails || '').trim(),
        failureNotificationEmails: String(ed.failureNotificationEmails || '').trim(),
        notifyEmployeeOnSync: parseBoolInput(ed.notifyEmployeeOnSync, true),
        notifyAdminOnMismatch: parseBoolInput(ed.notifyAdminOnMismatch, true),
        notifyOnFailure: parseBoolInput(ed.notifyOnFailure, true),
      };
    }
    const saved = await this.repo.updateBranding(nextPatch, actor.email);
    try {
      await this.repo.appendAudit({
        logId: newUuid(),
        userId: actor.userId,
        actorEmail: actor.email,
        action: 'CONFIG_SAVED',
        entity: 'BRANDING',
        entityId: saved.environment,
        oldStatus: '',
        newStatus: 'UPDATED',
        metadata: JSON.stringify(nextPatch),
        timestamp: new Date().toISOString(),
      });
    } catch (ignore) { }
    return saved;
  }

  async getHealthReport(actor: UserRecord, full = false) {
    requireRole(actor, ['ADMIN', 'FINANCE']);
    const bridgeCapable = this.repo as unknown as {
      checkBridgeHealth?: (actorEmail?: string, full?: boolean) => Promise<Record<string, unknown>>;
    };
    if (typeof bridgeCapable.checkBridgeHealth === 'function') {
      return bridgeCapable.checkBridgeHealth(actor.email, full);
    }
    const branding = await this.repo.getBranding(actor.email);
    const users = await this.repo.listUsers(actor.email);
    const lists = await this.repo.listDropdowns(false, actor.email);
    const records = await this.repo.listRecords({ page: 1, pageSize: 100 }, actor.email);
    return {
      status: 'PASS',
      driver: this.repo.driverName,
      categories: [
        { name: 'Configuration', status: 'PASS', detail: `App: ${branding.appName} | Env: ${branding.environment}` },
        { name: 'Data Repository', status: 'PASS', detail: `Driver: ${this.repo.driverName}` },
        { name: 'Users', status: 'PASS', detail: `${users.filter((u) => u.active).length} active user(s)` },
        { name: 'Dropdowns', status: lists.length ? 'PASS' : 'WARNING', detail: `${lists.length} active options` },
        { name: 'Records', status: 'PASS', detail: `${records.total} tracked reimbursement(s)` },
      ],
    };
  }

  async getReportsSummary(actor: UserRecord) {
    const scope = isPrivilegedRole(actor.role) ? { page: 1, pageSize: 500 } : { userId: actor.userId, page: 1, pageSize: 500 };
    const { items, total } = await this.repo.listRecords(scope, actor.email);
    const byCategory: Record<string, { count: number; amount: number }> = {};
    for (const r of items) {
      if (!byCategory[r.expenseType]) byCategory[r.expenseType] = { count: 0, amount: 0 };
      byCategory[r.expenseType].count += 1;
      byCategory[r.expenseType].amount += r.enteredAmount;
    }
    return {
      totalRecords: total,
      sampledRecords: items.length,
      totalAmount: items.reduce((s, r) => s + r.enteredAmount, 0),
      byCategory,
    };
  }
}
