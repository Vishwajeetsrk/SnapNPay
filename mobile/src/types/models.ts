export type UserRole = 'ADMIN' | 'FINANCE' | 'MANAGER' | 'EMPLOYEE' | 'VIEWER';

export interface MobileUser {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  sheetName: string;
  driveFolderId: string;
  defaultProject: string;
  avatarUrl?: string;
  sheetUrl?: string;
  driveFolderUrl?: string;
}

export interface MobileEmailDesign {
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

export interface MobileBranding {
  appName: string;
  organizationName: string;
  shortName: string;
  tagline: string;
  supportEmail?: string;
  websiteUrl?: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  currency: string;
  currencySymbol: string;
  maxFileMb: number;
  maxFilesPerSubmission: number;
  gpayPolicy: string;
  ocrMode: string;
  environment: string;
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
  emailDesign?: MobileEmailDesign;
}

export interface MobileExpenseRecord {
  reimbursementId: string;
  clientRequestId: string;
  expenseDate: string;
  expenseType: string;
  location: string;
  cciName: string;
  modeOfTransport: string;
  expenseDetails: string;
  projectAdmin: string;
  enteredAmount: number;
  ocrAmount?: number | null;
  difference?: number | null;
  amountCheck: string;
  status: string;
  comments: string;
  driveUrl: string;
  gpayUrl: string;
  commentUrl?: string;
  name?: string;
  email?: string;
  sheetName?: string;
  targetRow: number | null;
  sheetUrl?: string;
  driveFolderUrl?: string;
  errorCode?: string;
  errorMessage?: string;
  emailNotificationStatus?: 'SENT' | 'FAILED' | 'SKIPPED' | 'QUEUED';
  emailNotificationDetail?: string;
  duplicateRowConflict?: boolean;
  duplicateIds?: string[];
  createdAt: string;
}

export interface MobileDropdownOption {
  id: string;
  field: string;
  value: string;
  displayLabel: string;
  active: boolean;
  sortOrder: number;
  usageCount: number;
}

export interface MobileDocument {
  documentId: string;
  recordId: string;
  kind: string;
  originalFilename: string;
  driveFileId: string;
  driveUrl: string;
  mimeType: string;
  fileSize: number;
  status: string;
  createdAt: string;
}
