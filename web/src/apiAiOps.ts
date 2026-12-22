import { getWebToken } from './api';
import { resolveApiBase } from './extendedApi';

export type AiProviderId = 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER';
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

export interface AiProviderConfigDto {
  provider: AiProviderId;
  enabled: boolean;
  configured: boolean;
  envConfigured?: boolean;
  maskedKey?: string;
  model: string;
  status: 'CONNECTED' | 'FAILED' | 'NOT_CONFIGURED' | 'DISABLED';
  lastTestedAt?: string;
  lastError?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface AiPermissionMatrixDto {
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

export interface AiBudgetDto {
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

export interface AiApprovalDto {
  approvalId: string;
  agentRequestId: string;
  requestedBy: string;
  toolName: string;
  risk: string;
  title: string;
  whatWillChange: string;
  where: string;
  oldValue: string;
  newValue: string;
  why: string;
  affectedRecords: string[];
  rollbackMethod: string;
  status: 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'FAILED' | 'ROLLED_BACK';
  rollbackPayload?: Record<string, unknown>;
  approvedBy?: string;
  executedAt?: string;
  executionResult?: string;
  createdAt: string;
}

export interface AiErrorGroupDto {
  errorCode: string;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  severity: string;
  service: string;
  status: string;
  affectedUsers: string[];
  sampleMessage: string;
  recommendedFix: string;
  autoFixSafe: boolean;
}

export interface AiSystemCheckItemDto {
  service: string;
  status: 'READY' | 'WARNING' | 'FAILED' | 'NOT_CONFIGURED';
  what: string;
  why: string;
  howToFix: string;
  canAgentAutoFix: boolean;
}

export interface AiModelOptionDto {
  id: string;
  label: string;
  tier?: string;
  supportsVision?: boolean;
}

export interface AiResponseLinkDto {
  label: string;
  url: string;
  kind?: 'SHEET' | 'DRIVE' | 'PORTAL' | 'DOC';
}

export interface AiPreviewTableDto {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  footer?: string;
}

export interface AiQueryResultDto {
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
  risk: string;
  nextStep: string;
  evidence: Record<string, unknown>;
  steps: Array<{ label: string; status: string; detail?: string; timestamp: string }>;
  proposedApprovals: AiApprovalDto[];
  links?: AiResponseLinkDto[];
  previewTable?: AiPreviewTableDto;
  readyPrompt?: { targetTool: string; promptText: string };
  providerUsed: string;
  modelUsed: string;
  stopped?: boolean;
}

export interface AiOverviewDto {
  providers: Record<AiProviderId, AiProviderConfigDto>;
  modelCatalog?: Record<AiProviderId, AiModelOptionDto[]>;
  permissions: AiPermissionMatrixDto;
  budget: AiBudgetDto;
  usage: Array<{
    date: string;
    month: string;
    provider: AiProviderId;
    model: string;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    estimatedUsd: number;
  }>;
  approvals: AiApprovalDto[];
  activity: Array<{
    agentRequestId: string;
    adminUser: string;
    provider: string;
    model: string;
    mode: string;
    tool: string;
    action: string;
    resource: string;
    before?: string;
    after?: string;
    risk: string;
    approvalStatus: string;
    timestamp: string;
    result: string;
    rollbackReference?: string;
  }>;
  memory: Array<{
    id: string;
    category: string;
    title: string;
    summary: string;
    sourcePath?: string;
    lastVerifiedAt: string;
  }>;
  errorCenter: { openCount: number; mismatchCount: number; errors: AiErrorGroupDto[] };
  systemCheck: AiSystemCheckItemDto[];
}

async function aiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getWebToken();
  const isMutation = Boolean(init.method && init.method.toUpperCase() !== 'GET');
  const maxAttempts = isMutation ? 1 : 2;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch(`${resolveApiBase()}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers || {}),
        },
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string } & T;
      if (!res.ok || json.ok === false) {
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw new Error(json.message || `AI Operations request failed (${res.status})`);
      }
      return json;
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Request timed out waiting for server. Please click Refresh to retry.'
          : err instanceof Error
            ? err.message
            : 'Network error connecting to SnapNPay API.';
      lastError = new Error(
        /failed to fetch/i.test(msg)
          ? 'Could not reach SnapNPay AI API (network interrupted or cold start). Tap Refresh to retry.'
          : msg
      );
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('AI Operations request failed.');
}

export const aiOpsWebApi = {
  getOverview() {
    return aiRequest<{ ok: boolean } & AiOverviewDto>('/api/admin/ai/overview');
  },
  listProviderModels(provider: AiProviderId) {
    return aiRequest<{
      ok: boolean;
      provider: AiProviderId;
      source: 'LIVE_API' | 'CATALOG';
      models: AiModelOptionDto[];
      note?: string;
    }>(`/api/admin/ai/providers/${provider}/models`);
  },
  queryAgent(payload: {
    prompt: string;
    mode: AiMode;
    provider?: AiProviderId;
    model?: string;
    agentRequestId?: string;
    attachedFile?: { filename: string; content: string };
  }) {
    return aiRequest<{ result: AiQueryResultDto }>('/api/admin/ai/query', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  stopRun(agentRequestId: string) {
    return aiRequest<{ stopped: boolean }>(`/api/admin/ai/runs/${encodeURIComponent(agentRequestId)}/stop`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  saveProvider(provider: AiProviderId, payload: { apiKey?: string; model?: string; enabled?: boolean }) {
    return aiRequest<{ provider: AiProviderConfigDto }>(`/api/admin/ai/providers/${provider}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  testProvider(provider: AiProviderId) {
    return aiRequest<{ ok: boolean; detail: string; model: string }>(`/api/admin/ai/providers/${provider}/test`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  deleteProvider(provider: AiProviderId) {
    return aiRequest<{ provider: AiProviderConfigDto }>(`/api/admin/ai/providers/${provider}`, {
      method: 'DELETE',
    });
  },
  updatePermissions(patch: Partial<AiPermissionMatrixDto>) {
    return aiRequest<{ permissions: AiPermissionMatrixDto }>('/api/admin/ai/permissions', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },
  updateBudget(patch: Partial<AiBudgetDto>) {
    return aiRequest<{ budget: AiBudgetDto }>('/api/admin/ai/budget', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },
  decideApproval(approvalId: string, decision: 'APPROVE' | 'CANCEL') {
    return aiRequest<{ approval: AiApprovalDto }>(`/api/admin/ai/approvals/${encodeURIComponent(approvalId)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
  },
  rollbackApproval(approvalId: string) {
    return aiRequest<{ approval: AiApprovalDto }>(`/api/admin/ai/approvals/${encodeURIComponent(approvalId)}/rollback`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  ignoreErrorCode(errorCode: string) {
    return aiRequest<{ ignoredErrorCodes: string[] }>('/api/admin/ai/errors/ignore', {
      method: 'POST',
      body: JSON.stringify({ errorCode }),
    });
  },
  runTool(toolName: string, body: Record<string, unknown> = {}) {
    return aiRequest<{ approvalRequired?: boolean; approval?: AiApprovalDto; data?: Record<string, unknown> }>(
      `/api/admin/ai/tools/${encodeURIComponent(toolName)}`,
      { method: 'POST', body: JSON.stringify(body) }
    );
  },
};
