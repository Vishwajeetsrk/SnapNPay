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
      primaryColor: '#fdbf08',
      secondaryColor: '#314d7c',
      currency: 'INR',
      currencySymbol: '₹',
      maxFileMb: 8,
      maxFilesPerSubmission: 5,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
      gpayPolicy: 'OPTIONAL',
      ocrMode: 'MANUAL',
      environment: 'DEV',
      configVersion: '1',
      updatedAt: t,
      allowFutureDates: false,
      maxAmountInr: 100000,
      requireCciForTravel: false,
      requireProjectAdmin: false,
    };

    // Active Organization & Test Harness Users
    this.users = [
      {
        userId: 'usr-dev-vishwajeet',
        email: 'vishwajeetsrk@gmail.com',
        name: 'Vishwajeet',
        role: 'ADMIN',
        active: true,
        sheetName: 'Vishwajeet',
        driveFolderId: 'DRV_VISHWAJEET',
        defaultProject: 'CAP',
        createdAt: t,
        updatedAt: t,
      },
      {
        userId: 'usr-dev-liya',
        email: 'liya@godreams.org',
        name: 'Liya',
        role: 'ADMIN',
        active: true,
        sheetName: 'Liya',
        driveFolderId: 'DRV_LIYA',
        defaultProject: 'CAP',
        createdAt: t,
        updatedAt: t,
      },
      {
        userId: 'usr-dev-gloria',
        email: 'globe1012@gmail.com',
        name: 'Gloria',
        role: 'EMPLOYEE',
        active: true,
        sheetName: 'Gloria',
        driveFolderId: 'DRV_GLORIA',
        defaultProject: 'CAP',
        createdAt: t,
        updatedAt: t,
      },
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
      ['Mode of transport', 'App-based'],
      ['Mode of transport', 'Local'],
      ['Mode of transport', 'Scooter'],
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

  async upsertUser(user: UserRecord, _actorEmail?: string): Promise<UserRecord> {
    const idx = this.users.findIndex((u) => u.email.toLowerCase() === user.email.toLowerCase() || u.userId === user.userId);
    if (idx >= 0) {
      this.users[idx] = { ...this.users[idx], ...user, updatedAt: NOW() };
      return this.users[idx];
    }
    const created = { ...user, createdAt: NOW(), updatedAt: NOW() };
    this.users.push(created);
    return created;
  }

  async deleteUser(userIdOrEmail: string): Promise<boolean> {
    const clean = userIdOrEmail.trim().toLowerCase();
    const idx = this.users.findIndex(
      (u) => u.userId.toLowerCase() === clean || u.email.toLowerCase() === clean
    );
    if (idx >= 0) {
      this.users.splice(idx, 1);
      return true;
    }
    return false;
  }

  async findRecordById(reimbursementId: string, _actorEmail?: string): Promise<ExpenseRecord | null> {
    return this.records.find((r) => r.reimbursementId === reimbursementId) || null;
  }

  async findRecordByClientRequestId(clientRequestId: string, _actorEmail?: string): Promise<ExpenseRecord | null> {
    if (!clientRequestId) return null;
    return this.records.find((r) => r.clientRequestId === clientRequestId) || null;
  }

  async listRecords(filter: RecordFilter, _actorEmail?: string): Promise<PaginatedResult<ExpenseRecord>> {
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

    const pageRaw = Number(filter.page);
    const sizeRaw = Number(filter.pageSize);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const pageSize = Number.isFinite(sizeRaw) && sizeRaw >= 1 ? Math.min(500, Math.floor(sizeRaw)) : 20;
    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;
    const items = matched.slice(start, start + pageSize);

    return { items, total, page, pageSize, totalPages };
  }

  async createRecord(record: ExpenseRecord): Promise<ExpenseRecord> {
    const created = { ...record, createdAt: NOW(), updatedAt: NOW() };
    this.records.unshift(created);
    this.lists.forEach((opt) => {
      if (
        (opt.field.toLowerCase() === 'type of expense' && opt.value.toLowerCase() === (record.expenseType || '').toLowerCase()) ||
        (opt.field.toLowerCase() === 'location' && opt.value.toLowerCase() === (record.location || '').toLowerCase()) ||
        (opt.field.toLowerCase() === 'cci name' && opt.value.toLowerCase() === (record.cciName || '').toLowerCase()) ||
        (opt.field.toLowerCase() === 'mode of transport' && opt.value.toLowerCase() === (record.modeOfTransport || '').toLowerCase()) ||
        (opt.field.toLowerCase() === 'project/admin' && opt.value.toLowerCase() === (record.projectAdmin || '').toLowerCase())
      ) {
        opt.usageCount = (opt.usageCount || 0) + 1;
      }
    });
    return created;
  }

  async updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>): Promise<ExpenseRecord | null> {
    const idx = this.records.findIndex((r) => r.reimbursementId === reimbursementId);
    if (idx < 0) return null;
    this.records[idx] = { ...this.records[idx], ...patch, updatedAt: NOW() };
    return this.records[idx];
  }

  async deleteRecord(reimbursementId: string): Promise<boolean> {
    const idx = this.records.findIndex((r) => r.reimbursementId === reimbursementId);
    if (idx < 0) return false;
    this.records.splice(idx, 1);
    this.documents = this.documents.filter((doc) => doc.recordId !== reimbursementId);
    return true;
  }

  async storeDocument(file: UploadedFilePayload): Promise<DocumentRecord> {
    const fileId = `DRV_FILE_${newUuid().slice(0, 8)}`;
    const now = NOW();
    const doc: DocumentRecord = {
      documentId: `DOC-${newUuid().slice(0, 8)}`,
      userId: file.userId,
      recordId: file.recordId,
      kind: file.kind,
      originalFilename: file.originalFilename,
      folderId: file.folderId || 'ROOT',
      mimeType: file.mimeType,
      fileSize: file.fileSize,
      driveFileId: fileId,
      driveUrl: `https://drive.google.com/open?id=${fileId}`,
      status: 'UPLOADED',
      createdAt: now,
      uploadedAt: now,
    };
    this.documents.unshift(doc);
    return doc;
  }

  async listDocuments(filter: { userId?: string; recordId?: string }): Promise<DocumentRecord[]> {
    return this.documents.filter((d) => {
      if (filter.userId && d.userId !== filter.userId) return false;
      if (filter.recordId && d.recordId !== filter.recordId) return false;
      return true;
    });
  }

  async findDocumentById(documentId: string): Promise<DocumentRecord | null> {
    return this.documents.find((d) => d.documentId === documentId) || null;
  }

  async deleteDocument(documentId: string): Promise<boolean> {
    const idx = this.documents.findIndex((d) => d.documentId === documentId);
    if (idx < 0) return false;
    this.documents.splice(idx, 1);
    return true;
  }

  async listDropdowns(includeInactive = false): Promise<DropdownOption[]> {
    if (includeInactive) return [...this.lists];
    return this.lists.filter((x) => x.active);
  }

  private bumpVersion(): void {
    const cur = parseInt(this.branding.configVersion || '1', 10) || 1;
    this.branding.configVersion = String(cur + 1);
    this.branding.updatedAt = NOW();
  }

  async upsertDropdown(opt: DropdownOption): Promise<DropdownOption> {
    const idx = this.lists.findIndex((x) => x.id === opt.id || (x.field.toLowerCase() === opt.field.toLowerCase() && x.value.toLowerCase() === opt.value.toLowerCase()));
    if (idx >= 0) {
      this.lists[idx] = { ...this.lists[idx], ...opt, updatedAt: NOW() };
      this.bumpVersion();
      return this.lists[idx];
    }
    const created = { ...opt, createdAt: NOW(), updatedAt: NOW() };
    this.lists.push(created);
    this.bumpVersion();
    return created;
  }

  async editDropdown(id: string, patch: Partial<DropdownOption>): Promise<DropdownOption | null> {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx < 0) return null;
    this.lists[idx] = { ...this.lists[idx], ...patch, updatedAt: NOW() };
    this.bumpVersion();
    return this.lists[idx];
  }

  async reorderDropdown(id: string, direction: 'UP' | 'DOWN'): Promise<boolean> {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    const target = direction === 'UP' ? idx - 1 : idx + 1;
    if (target < 0 || target >= this.lists.length) return false;

    const tmp = this.lists[idx];
    this.lists[idx] = this.lists[target];
    this.lists[target] = tmp;

    this.lists.forEach((item, i) => {
      item.sortOrder = i + 1;
    });
    this.bumpVersion();
    return true;
  }

  async deleteDropdown(id: string): Promise<boolean> {
    const idx = this.lists.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    this.lists.splice(idx, 1);
    this.bumpVersion();
    return true;
  }

  async getBranding(): Promise<OrganizationBranding> {
    return { ...this.branding };
  }

  async updateBranding(patch: Partial<OrganizationBranding>): Promise<OrganizationBranding> {
    this.branding = { ...this.branding, ...patch };
    this.bumpVersion();
    return { ...this.branding };
  }

  async listNotifications(userId: string): Promise<NotificationRecord[]> {
    return this.notifications.filter((n) => n.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createNotification(note: NotificationRecord): Promise<NotificationRecord> {
    const created = { ...note, createdAt: NOW() };
    this.notifications.unshift(created);
    return created;
  }

  async markNotificationRead(notificationId: string, userId: string): Promise<boolean> {
    const idx = this.notifications.findIndex((n) => n.notificationId === notificationId && n.userId === userId);
    if (idx < 0) return false;
    this.notifications[idx].read = true;
    return true;
  }

  async appendAudit(entry: AuditLogRecord): Promise<void> {
    this.audits.unshift({ ...entry, timestamp: NOW() });
  }

  async listAudits(page = 1, pageSize = 20, query?: string): Promise<PaginatedResult<AuditLogRecord>> {
    const q = (query || '').trim().toLowerCase();
    const filtered = this.audits.filter((a) => {
      if (!q) return true;
      return [a.action, a.actorEmail, a.entity, a.entityId, a.metadata].join(' ').toLowerCase().includes(q);
    });
    const p = Number.isFinite(Number(page)) && Number(page) >= 1 ? Math.floor(Number(page)) : 1;
    const sz = Number.isFinite(Number(pageSize)) && Number(pageSize) >= 1 ? Math.min(100, Math.floor(Number(pageSize))) : 20;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / sz));
    const start = (p - 1) * sz;
    const items = filtered.slice(start, start + sz);
    return { items, total, page: p, pageSize: sz, totalPages };
  }
}
