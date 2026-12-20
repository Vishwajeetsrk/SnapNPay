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
  actorEmail?: string;
  recordId: string;
  kind: 'BILL' | 'GPAY' | 'COMMENT' | 'REPORT';
  billNumber?: number;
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
  listUsers(actorEmail?: string): Promise<UserRecord[]>;
  upsertUser(user: UserRecord, actorEmail?: string): Promise<UserRecord>;
  deleteUser(userIdOrEmail: string): Promise<boolean>;

  // Records (Expenses)
  findRecordById(reimbursementId: string, actorEmail?: string): Promise<ExpenseRecord | null>;
  findRecordByClientRequestId(clientRequestId: string, actorEmail?: string): Promise<ExpenseRecord | null>;
  listRecords(filter: RecordFilter, actorEmail?: string): Promise<PaginatedResult<ExpenseRecord>>;
  createRecord(record: ExpenseRecord): Promise<ExpenseRecord>;
  updateRecord(reimbursementId: string, patch: Partial<ExpenseRecord>, actorEmail?: string): Promise<ExpenseRecord | null>;
  deleteRecord(reimbursementId: string, actorEmail?: string): Promise<boolean>;

  // Documents (Google Drive + Metadata)
  storeDocument(file: UploadedFilePayload): Promise<DocumentRecord>;
  listDocuments(filter: { userId?: string; recordId?: string }): Promise<DocumentRecord[]>;
  findDocumentById(documentId: string): Promise<DocumentRecord | null>;
  deleteDocument(documentId: string): Promise<boolean>;

  // Dropdown Lists
  listDropdowns(includeInactive?: boolean, actorEmail?: string): Promise<DropdownOption[]>;
  upsertDropdown(opt: DropdownOption, actorEmail?: string): Promise<DropdownOption>;
  editDropdown(id: string, patch: Partial<DropdownOption>, actorEmail?: string): Promise<DropdownOption | null>;
  reorderDropdown(id: string, direction: 'UP' | 'DOWN', actorEmail?: string): Promise<boolean>;
  deleteDropdown(id: string, actorEmail?: string): Promise<boolean>;

  // Organization & Config
  getBranding(actorEmail?: string): Promise<OrganizationBranding>;
  updateBranding(patch: Partial<OrganizationBranding>, actorEmail?: string): Promise<OrganizationBranding>;

  // Notifications
  listNotifications(userId: string): Promise<NotificationRecord[]>;
  createNotification(note: NotificationRecord): Promise<NotificationRecord>;
  markNotificationRead(notificationId: string, userId: string): Promise<boolean>;

  // Audit Logs
  appendAudit(entry: AuditLogRecord): Promise<void>;
  listAudits(page: number, pageSize: number, query?: string, actorEmail?: string): Promise<PaginatedResult<AuditLogRecord>>;
}
