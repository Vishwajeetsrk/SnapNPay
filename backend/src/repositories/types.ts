import type {
  AuditLogRecord,
  DocumentRecord,
  DropdownOption,
  ExpenseRecord,
  NotificationRecord,
  OrganizationBranding,
  UserRecord,
} from '../types/domain.ts';

export interface RecordFilter {
  userId?: string;
  query?: string;
  status?: string;
  category?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface UploadedFilePayload {
  userId: string;
  recordId: string;
  kind: 'BILL' | 'GPAY' | 'REPORT';
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  folderId: string;
  base64Content: string;
}

export interface IDataRepository {
  readonly driverName: string;

  // Users
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  listUsers(): Promise<UserRecord[]>;
  upsertUser(user: UserRecord): Promise<UserRecord>;
  deleteUser(userIdOrEmail: string): Promise<boolean>;

  // Records (Expenses)
  findRecordById(reimbursementId: string): Promise<ExpenseRecord | null>;
  findRecordByClientRequestId(clientRequestId: string): Promise<ExpenseRecord | null>;
  listRecords(filter: RecordFilter): Promise<PaginatedResult<ExpenseRecord>>;
  createRecord(record: ExpenseRecord): Promise<ExpenseRecord>;
  updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>): Promise<ExpenseRecord | null>;
  deleteRecord(reimbursementId: string): Promise<boolean>;

  // Documents (Google Drive + Metadata)
  storeDocument(file: UploadedFilePayload): Promise<DocumentRecord>;
  listDocuments(filter: { userId?: string; recordId?: string }): Promise<DocumentRecord[]>;
  findDocumentById(documentId: string): Promise<DocumentRecord | null>;
  deleteDocument(documentId: string): Promise<boolean>;

  // Dropdown Lists
  listDropdowns(includeInactive?: boolean): Promise<DropdownOption[]>;
  upsertDropdown(opt: DropdownOption): Promise<DropdownOption>;
  editDropdown(id: string, patch: Partial<DropdownOption>): Promise<DropdownOption | null>;
  reorderDropdown(id: string, direction: 'UP' | 'DOWN'): Promise<boolean>;
  deleteDropdown(id: string): Promise<boolean>;

  // Organization & Config
  getBranding(): Promise<OrganizationBranding>;
  updateBranding(patch: Partial<OrganizationBranding>): Promise<OrganizationBranding>;

  // Notifications
  listNotifications(userId: string): Promise<NotificationRecord[]>;
  createNotification(note: NotificationRecord): Promise<NotificationRecord>;
  markNotificationRead(notificationId: string, userId: string): Promise<boolean>;

  // Audit Logs
  appendAudit(entry: AuditLogRecord): Promise<void>;
  listAudits(page: number, pageSize: number, query?: string): Promise<PaginatedResult<AuditLogRecord>>;
}
