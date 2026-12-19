export type UserRole = 'ADMIN' | 'FINANCE' | 'MANAGER' | 'EMPLOYEE' | 'VIEWER';

export type RecordStatus =
  | 'PROCESSING'
  | 'PENDING'
  | 'SYNCED'
  | 'NEEDS_JUSTIFICATION'
  | 'FAILED_RETRYABLE'
  | 'SYNCED_NOTIFICATION_FAILED';

export type AmountCheckStatus = 'PENDING' | 'MATCH' | 'MISMATCH' | 'UNREADABLE';

export interface UserRecord {
  userId: string;
  email: string;
  name: string;
  phone?: string;
  role: UserRole;
  active: boolean;
  sheetName: string;
  driveFolderId: string;
  notesFolderId?: string;
  defaultProject: string;
  avatarUrl?: string;
  expoPushToken?: string;
  fcmToken?: string;
  sheetUrl?: string;
  driveFolderUrl?: string;
  notesFolderUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRecord {
  reimbursementId: string;
  clientRequestId: string;
  userId: string;
  email: string;
  name: string;
  sheetName: string;
  targetRow: number | null;
  sheetUrl?: string;
  driveFolderUrl?: string;
  duplicateRowConflict?: boolean;
  duplicateIds?: string[];
  expenseDate: string;
  expenseType: string;
  location: string;
  cciName: string;
  modeOfTransport: string;
  expenseDetails: string;
  projectAdmin: string;
  enteredAmount: number;
  ocrAmount: number | null;
  difference: number | null;
  amountCheck: AmountCheckStatus;
  comments: string;
  status: RecordStatus;
  driveFileId: string;
  driveUrl: string;
  gpayFileId: string;
  gpayUrl: string;
  commentFileId?: string;
  commentUrl?: string;
  errorCode: string;
  errorMessage: string;
  retryCount: number;
  emailNotificationStatus?: 'SENT' | 'FAILED' | 'SKIPPED' | 'QUEUED';
  emailNotificationDetail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRecord {
  documentId: string;
  userId: string;
  recordId: string;
  kind: 'BILL' | 'GPAY' | 'COMMENT' | 'REPORT';
  originalFilename: string;
  driveFileId: string;
  driveUrl: string;
  folderId: string;
  mimeType: string;
  fileSize: number;
  status: 'UPLOADED' | 'FAILED' | 'VERIFIED';
  createdAt: string;
  uploadedAt?: string;
}

export interface DropdownOption {
  id: string;
  field: string;
  value: string;
  displayLabel: string;
  active: boolean;
  sortOrder: number;
  source: 'ADMIN' | 'WORKBOOK' | 'IMPORT' | 'SYSTEM';
  isSystemOption: boolean;
  notes: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  notificationId: string;
  userId: string;
  recordId?: string;
  title: string;
  message: string;
  type: 'SYNCED' | 'MISMATCH' | 'FAILED' | 'SYSTEM' | 'REMINDER';
  read: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  logId: string;
  userId: string;
  actorEmail: string;
  action: string;
  entity: string;
  entityId: string;
  oldStatus: string;
  newStatus: string;
  metadata: string;
  timestamp: string;
}

export interface EmailDesignConfig {
  layoutStyle: 'MODERN_CARD' | 'BANNER_HEADER' | 'COMPACT_EXEC';
  headerColor: string;
  buttonColor: string;
  accentColor: string;
  canvasColor: string;
  footerNote: string;
  logoUrl?: string;
  showLogo: boolean;
  showQuickLinks: boolean;
  adminNotificationEmails?: string;
  financeNotificationEmails?: string;
  failureNotificationEmails?: string;
  notifyEmployeeOnSync?: boolean;
  notifyAdminOnMismatch?: boolean;
  notifyOnFailure?: boolean;
}

export interface EmailTemplateRecord {
  templateKey: string;
  enabled: boolean;
  recipientsRule: string;
  subjectTemplate: string;
  bodyTemplate: string;
}

export interface OrganizationBranding {
  appName: string;
  organizationName: string;
  shortName: string;
  tagline: string;
  supportEmail: string;
  websiteUrl?: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  currency: string;
  currencySymbol: string;
  maxFileMb: number;
  maxFilesPerSubmission: number;
  allowedMimeTypes: string[];
  gpayPolicy: 'OPTIONAL' | 'REQUIRED_ON_MISMATCH' | 'ALWAYS_REQUIRED';
  ocrMode: 'MANUAL' | 'GEMINI_FREE' | 'OCR_SPACE_FREE' | 'WEBHOOK' | 'OFF';
  environment: 'DEV' | 'STAGING' | 'PRODUCTION';
  configVersion?: string;
  updatedAt?: string;
  allowFutureDates?: boolean;
  maxAmountInr?: number;
  requireCciForTravel?: boolean;
  requireProjectAdmin?: boolean;
  spreadsheetUrl?: string;
  rootDriveFolderUrl?: string;
  workspaceSpreadsheetId?: string;
  workspaceSpreadsheetName?: string;
  workspaceDriveFolderId?: string;
  workspaceDriveFolderName?: string;
  emailDesign?: EmailDesignConfig;
}
