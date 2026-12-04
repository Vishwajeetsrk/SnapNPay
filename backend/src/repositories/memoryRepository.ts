import type {
  AuditLogRecord,
  DocumentRecord,
  DropdownOption,
  ExpenseRecord,
  NotificationRecord,
  OrganizationBranding,
  UserRecord,
} from '../types/domain.ts';
import { newUuid } from '../utils/crypto.ts';
import type { IDataRepository, PaginatedResult, RecordFilter, UploadedFilePayload } from './types.ts';

const NOW = () => new Date().toISOString();

export class MemoryRepository implements IDataRepository {
  readonly driverName: string = 'memory';
  private users: UserRecord[] = [];
  private records: ExpenseRecord[] = [];
  private documents: DocumentRecord[] = [];
  private lists: DropdownOption[] = [];
  private notifications: NotificationRecord[] = [];
  private audits: AuditLogRecord[] = [];
  private nextSheetRowByTab = new Map<string, number>();
  private branding: OrganizationBranding;

  constructor() {
    const t = NOW();
    this.branding = {
      appName: 'SnapNPay',
      organizationName: 'Guardians of Dreams',
      shortName: 'GoD',
      tagline: 'Internal Expense & Reimbursement Portal',
      supportEmail: 'support@godreams.org',
      websiteUrl: 'https://godreams.org/',
      logoUrl: '',
      primaryColor: '#347A3D',
      secondaryColor: '#245F30',
      currency: 'INR',
      currencySymbol: '₹',
      maxFileMb: 8,
      maxFilesPerSubmission: 5,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
      gpayPolicy: 'OPTIONAL',
      ocrMode: 'MANUAL',
      environment: 'DEV',
    };

    this.users = [
      {
        userId: 'usr-admin-1',
        email: 'admin@example.org',
        name: 'Portal Admin',
        role: 'ADMIN',
        active: true,
        sheetName: 'Portal Admin',
        driveFolderId: 'DRV_ROOT_ADMIN',
        defaultProject: 'CAP',
        createdAt: t,
        updatedAt: t,
      },
      {
        userId: 'usr-emp-1',
        email: 'alice@example.org',
        name: 'Alice',
        role: 'EMPLOYEE',
        active: true,
        sheetName: 'Alice',
        driveFolderId: 'DRV_ALICE',
        defaultProject: 'CAP',
        createdAt: t,
        updatedAt: t,
      },
      {
        userId: 'usr-emp-2',
        email: 'bob@example.org',
        name: 'Bob',
        role: 'EMPLOYEE',
        active: true,
        sheetName: 'Bob',
        driveFolderId: 'DRV_BOB',
        defaultProject: 'General',
        createdAt: t,
        updatedAt: t,
      },
    ];

    const seed: Array<[string, string]> = [
      ['Type of expense', 'Intracity'],
      ['Type of expense', 'Food'],
      ['Type of expense', 'Stationery'],
      ['Location', 'BLR'],
      ['Location', 'MUM'],
      ['CCI Name', 'Hope Home'],
      ['Mode of transport', 'Auto'],
      ['Mode of transport', 'Metro'],
      ['Project/Admin', 'CAP'],
      ['Project/Admin', 'General'],
    ];
    this.lists = seed.map(([field, value], i) => ({
      id: `LST-${i + 1}`,
      field,
      value,
      displayLabel: value,
      active: true,
      sortOrder: i + 1,
      source: 'ADMIN',
      isSystemOption: false,
      notes: '',
      usageCount: 0,
      createdAt: t,
      updatedAt: t,
    }));
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const clean = email.trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === clean) || null;
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    return this.users.find((u) => u.userId === userId) || null;
  }

  async listUsers(): Promise<UserRecord[]> {
    return [...this.users];
  }

  async upsertUser(user: UserRecord): Promise<UserRecord> {
    const idx = this.users.findIndex((u) => u.email.toLowerCase() === user.email.toLowerCase() || u.userId === user.userId);
    if (idx >= 0) {
      this.users[idx] = { ...this.users[idx], ...user, updatedAt: NOW() };
      return this.users[idx];
    }
    const created = { ...user, createdAt: NOW(), updatedAt: NOW() };
    this.users.push(created);
    return created;
  }

  async findRecordById(reimbursementId: string): Promise<ExpenseRecord | null> {
    return this.records.find((r) => r.reimbursementId === reimbursementId) || null;
  }

  async findRecordByClientRequestId(clientRequestId: string): Promise<ExpenseRecord | null> {
    if (!clientRequestId) return null;
    return this.records.find((r) => r.clientRequestId === clientRequestId) || null;
  }

  async listRecords(filter: RecordFilter): Promise<PaginatedResult<ExpenseRecord>> {
    const q = (filter.query || '').trim().toLowerCase();
    const matched = this.records
      .filter((r) => {
        if (filter.userId && r.userId !== filter.userId) return false;
        if (filter.status && r.status !== filter.status) return false;
        if (filter.category && r.expenseType !== filter.category) return false;
        if (filter.dateFrom && r.expenseDate < filter.dateFrom) return false;
        if (filter.dateTo && r.expenseDate > filter.dateTo) return false;
        if (q) {
          const hay = [r.reimbursementId, r.expenseType, r.location, r.expenseDetails, r.name, r.email].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const pageSize = Math.max(1, Math.min(100, Number(filter.pageSize || 20)));
    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.max(1, Math.min(totalPages, Number(filter.page || 1)));
    const start = (page - 1) * pageSize;
    return { items: matched.slice(start, start + pageSize), total, page, pageSize, totalPages };
  }

  async createRecord(record: ExpenseRecord): Promise<ExpenseRecord> {
    const tabKey = record.sheetName || record.email;
    const nextRow = this.nextSheetRowByTab.get(tabKey) || 4;
    this.nextSheetRowByTab.set(tabKey, nextRow + 1);
    const saved: ExpenseRecord = { ...record, targetRow: record.targetRow ?? nextRow };
    this.records.push(saved);
    return saved;
  }

  async updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>): Promise<ExpenseRecord | null> {
    const idx = this.records.findIndex((r) => r.reimbursementId === reimbursementId);
    if (idx === -1) return null;
    this.records[idx] = { ...this.records[idx], ...patch, updatedAt: NOW() };
    return this.records[idx];
  }

  async deleteRecord(reimbursementId: string): Promise<boolean> {
    const idx = this.records.findIndex((r) => r.reimbursementId === reimbursementId);
    if (idx === -1) return false;
    this.records.splice(idx, 1);
    return true;
  }

  async storeDocument(file: UploadedFilePayload): Promise<DocumentRecord> {
    const driveFileId = 'DRV_' + newUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
    const doc: DocumentRecord = {
      documentId: newUuid(),
      userId: file.userId,
      recordId: file.recordId,
      kind: file.kind,
      originalFilename: file.originalFilename,
      driveFileId,
      driveUrl: `https://drive.google.com/file/d/${driveFileId}/view`,
      folderId: file.folderId,
      mimeType: file.mimeType,
      fileSize: file.fileSize,
      status: 'UPLOADED',
      createdAt: NOW(),
    };
    this.documents.push(doc);
    return doc;
  }

  async listDocuments(filter: { userId?: string; recordId?: string }): Promise<DocumentRecord[]> {
    return this.documents
      .filter((d) => {
        if (filter.userId && d.userId !== filter.userId) return false;
        if (filter.recordId && d.recordId !== filter.recordId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findDocumentById(documentId: string): Promise<DocumentRecord | null> {
    return this.documents.find((d) => d.documentId === documentId) || null;
  }

  async deleteDocument(documentId: string): Promise<boolean> {
    const idx = this.documents.findIndex((d) => d.documentId === documentId);
    if (idx === -1) return false;
    this.documents.splice(idx, 1);
    return true;
  }

  private computeUsageCount(field: string, value: string): number {
    const f = field.toLowerCase();
    const v = value.toLowerCase();
    return this.records.filter((r) => {
      if (f === 'type of expense') return r.expenseType.toLowerCase() === v;
      if (f === 'location') return r.location.toLowerCase() === v;
      if (f === 'cci name') return r.cciName.toLowerCase() === v;
      if (f === 'mode of transport') return r.modeOfTransport.toLowerCase() === v;
      if (f === 'project/admin') return r.projectAdmin.toLowerCase() === v;
      return false;
    }).length;
  }

  async listDropdowns(includeInactive = false): Promise<DropdownOption[]> {
    return this.lists
      .filter((x) => includeInactive || x.active)
      .map((x) => ({ ...x, usageCount: this.computeUsageCount(x.field, x.value) }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async upsertDropdown(opt: DropdownOption): Promise<DropdownOption> {
    const idx = this.lists.findIndex(
      (x) => x.field.toLowerCase() === opt.field.toLowerCase() && x.value.toLowerCase() === opt.value.toLowerCase()
    );
    if (idx >= 0) {
      this.lists[idx] = { ...this.lists[idx], ...opt, updatedAt: NOW() };
      return { ...this.lists[idx], usageCount: this.computeUsageCount(this.lists[idx].field, this.lists[idx].value) };
    }
    this.lists.push(opt);
    return { ...opt, usageCount: this.computeUsageCount(opt.field, opt.value) };
  }

  async editDropdown(id: string, patch: Partial<DropdownOption>): Promise<DropdownOption | null> {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    this.lists[idx] = { ...this.lists[idx], ...patch, updatedAt: NOW() };
    return { ...this.lists[idx], usageCount: this.computeUsageCount(this.lists[idx].field, this.lists[idx].value) };
  }

  async reorderDropdown(id: string, direction: 'UP' | 'DOWN'): Promise<boolean> {
    const cur = this.lists.find((x) => x.id === id);
    if (!cur) return false;
    const sameField = this.lists
      .filter((x) => x.field.toLowerCase() === cur.field.toLowerCase())
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const pos = sameField.findIndex((x) => x.id === id);
    const targetPos = direction === 'UP' ? pos - 1 : pos + 1;
    if (targetPos < 0 || targetPos >= sameField.length) return false;
    const partner = sameField[targetPos];
    const tmp = cur.sortOrder;
    cur.sortOrder = partner.sortOrder;
    partner.sortOrder = tmp;
    return true;
  }

  async deleteDropdown(id: string): Promise<boolean> {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx === -1) return false;
    this.lists.splice(idx, 1);
    return true;
  }

  async getBranding(): Promise<OrganizationBranding> {
    return { ...this.branding };
  }

  async updateBranding(patch: Partial<OrganizationBranding>): Promise<OrganizationBranding> {
    this.branding = { ...this.branding, ...patch };
    return { ...this.branding };
  }

  async listNotifications(userId: string): Promise<NotificationRecord[]> {
    return this.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createNotification(note: NotificationRecord): Promise<NotificationRecord> {
    this.notifications.push(note);
    return note;
  }

  async markNotificationRead(notificationId: string, userId: string): Promise<boolean> {
    const item = this.notifications.find((n) => n.notificationId === notificationId && n.userId === userId);
    if (!item) return false;
    item.read = true;
    return true;
  }

  async appendAudit(entry: AuditLogRecord): Promise<void> {
    this.audits.push(entry);
  }

  async listAudits(page: number, pageSize: number, query?: string): Promise<PaginatedResult<AuditLogRecord>> {
    const q = (query || '').trim().toLowerCase();
    const matched = [...this.audits]
      .reverse()
      .filter((a) => !q || [a.actorEmail, a.action, a.entity, a.entityId, a.metadata].join(' ').toLowerCase().includes(q));
    const total = matched.length;
    const size = Math.max(1, Math.min(100, pageSize));
    const totalPages = Math.max(1, Math.ceil(total / size));
    const p = Math.max(1, Math.min(totalPages, page));
    return { items: matched.slice((p - 1) * size, p * size), total, page: p, pageSize: size, totalPages };
  }
}
