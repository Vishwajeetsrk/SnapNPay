export type AiProviderId = 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER';

export type AiRiskLevel =
  | 'LEVEL_1_READ'
  | 'LEVEL_2_SAFE_REPAIR'
  | 'LEVEL_3_HIGH_IMPACT'
  | 'LEVEL_4_DESTRUCTIVE';

export type AiMode =
  | 'EXPLAIN'
  | 'DIAGNOSE'
  | 'FIX'
  | 'REVIEW'
  | 'VERIFY'
  | 'AUDIT'
  | 'OPTIMIZE'
  | 'DOCUMENT'
  | 'DEPLOY';

export interface EncryptedSecretEnvelope {
  secretId: string;
  provider: AiProviderId;
  keyVersion: number;
  ivHex: string;
  tagHex: string;
  ciphertextHex: string;
  maskedKey: string;
  createdBy: string;
  updatedAt: string;
}

export interface AiProviderConfig {
  provider: AiProviderId;
  enabled: boolean;
  configured: boolean;
  secretRef?: string;
  maskedKey?: string;
  envConfigured?: boolean;
  model: string;
  status: 'CONNECTED' | 'FAILED' | 'NOT_CONFIGURED' | 'DISABLED';
  lastTestedAt?: string;
  lastError?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface AiPermissionMatrix {
  gmailRead: boolean;
  gmailDraft: boolean;
  gmailSendWhitelisted: boolean;
  driveRead: boolean;
  driveRepairLinks: boolean;
  driveCreateFolders: boolean;
  sheetsRead: boolean;
  sheetsSafeRepair: boolean;
  sheetsAdminEdit: boolean;
  appsScriptInspect: boolean;
  appsScriptPatch: boolean;
  codeRead: boolean;
  codeTest: boolean;
  gitBranchCommit: boolean;
  deploymentInspect: boolean;
  deploymentDeploy: boolean;
  autoSafeRepair: boolean;
  superAdminEmails: string[];
}

export interface AiBudgetSettings {
  maxDailyUsd: number;
  maxMonthlyUsd: number;
  maxRequestTokens: number;
  maxOutputTokens: number;
  maxToolCallsPerRun: number;
  autoFallback: boolean;
  allowedProviders: AiProviderId[];
  allowedModels: string[];
  preferredProvider: AiProviderId;
}

export interface AiUsageRecord {
  date: string;
  month: string;
  provider: AiProviderId;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

export interface AiActivityEntry {
  agentRequestId: string;
  adminUser: string;
  provider: AiProviderId | 'SYSTEM';
  model: string;
  mode: AiMode;
  tool: string;
  action: string;
  resource: string;
  before?: string;
  after?: string;
  risk: AiRiskLevel;
  approvalStatus: 'AUTO' | 'PENDING' | 'APPROVED' | 'CANCELLED' | 'BLOCKED' | 'STOPPED';
  timestamp: string;
  result: string;
  rollbackReference?: string;
}

export interface AiApprovalRequest {
  approvalId: string;
  agentRequestId: string;
  requestedBy: string;
  toolName: string;
  risk: AiRiskLevel;
  title: string;
  whatWillChange: string;
  where: string;
  oldValue: string;
  newValue: string;
  why: string;
  affectedRecords: string[];
  rollbackMethod: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'FAILED' | 'ROLLED_BACK';
  rollbackPayload?: Record<string, unknown>;
  approvedBy?: string;
  executedAt?: string;
  executionResult?: string;
  createdAt: string;
}

export interface AiMemoryItem {
  id: string;
  category: 'ARCHITECTURE' | 'KNOWN_ISSUE' | 'RUNBOOK' | 'PAST_REPAIR' | 'RULE';
  title: string;
  summary: string;
  sourcePath?: string;
  lastVerifiedAt: string;
}

export interface AiRunStep {
  label: string;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED';
  detail?: string;
  timestamp: string;
}

export interface AiModelOption {
  id: string;
  label: string;
  tier?: string;
  supportsVision?: boolean;
}

export interface AiResponseLink {
  label: string;
  url: string;
  kind?: 'SHEET' | 'DRIVE' | 'PORTAL' | 'DOC';
}

export interface AiPreviewTable {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  footer?: string;
}

export interface AiStructuredResponse {
  agentRequestId: string;
  mode: AiMode;
  responseKind?: 'CHAT' | 'ANSWER' | 'DIAGNOSTIC' | 'REPAIR';
  skillsUsed?: string[];
  summary: string;
  simpleExplanation: string;
  technicalExplanation: string;
  whatHappened: string;
  where: string;
  why: string;
  whatIDid: string;
  result: string;
  risk: AiRiskLevel;
  nextStep: string;
  evidence: Record<string, unknown>;
  steps: AiRunStep[];
  proposedApprovals: AiApprovalRequest[];
  links?: AiResponseLink[];
  previewTable?: AiPreviewTable;
  readyPrompt?: {
    targetTool: string;
    promptText: string;
  };
  providerUsed: AiProviderId | 'SYSTEM_DIAGNOSTIC';
  modelUsed: string;
  stopped?: boolean;
}

export interface AiErrorGroup {
  errorCode: string;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  service: string;
  status: 'OPEN' | 'IGNORED' | 'RESOLVED';
  affectedUsers: string[];
  sampleMessage: string;
  recommendedFix: string;
  autoFixSafe: boolean;
}
