import { getPublicApiUrl } from '../config/environment';
import { getSessionToken } from '../services/secureSession';

export type MobileAiProviderId = 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER';
export type MobileAiMode = 'EXPLAIN' | 'DIAGNOSE' | 'FIX' | 'REVIEW' | 'VERIFY' | 'AUDIT' | 'OPTIMIZE' | 'DOCUMENT' | 'DEPLOY';

export interface MobileAiModelOption {
  id: string;
  label: string;
  tier?: string;
  supportsVision?: boolean;
}

export interface MobileAiLink {
  label: string;
  url: string;
  kind?: string;
}

export interface MobileAiPreviewTable {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  footer?: string;
}

async function mobileAiRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const baseUrl = getPublicApiUrl().replace(/\/+$/, '');
  const token = await getSessionToken();
  const maxAttempts = method === 'GET' ? 2 : 1;
  let lastErr: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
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
      lastErr = err instanceof Error ? err : new Error('Network error contacting AI Operations');
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('AI Operations request failed.');
}

export const mobileAiOpsApi = {
  getOverview: () =>
    mobileAiRequest<{
      ok: boolean;
      providers: Record<MobileAiProviderId, { provider: MobileAiProviderId; enabled: boolean; configured: boolean; maskedKey?: string; model: string; status: string; lastError?: string }>;
      modelCatalog?: Record<MobileAiProviderId, MobileAiModelOption[]>;
      permissions: Record<string, boolean | string[]>;
      budget: { maxDailyUsd: number; maxMonthlyUsd: number; preferredProvider: MobileAiProviderId; autoFallback: boolean };
      usage?: Array<{ date: string; month: string; provider: MobileAiProviderId; model: string; requests: number; estimatedUsd: number }>;
      memory?: Array<{ id: string; category: string; title: string; summary: string; sourcePath?: string; lastVerifiedAt: string }>;
      approvals: Array<{
        approvalId: string;
        title: string;
        where: string;
        oldValue: string;
        newValue: string;
        risk: string;
        rollbackMethod: string;
        status: string;
        rollbackPayload?: Record<string, unknown>;
      }>;
      activity: Array<{ agentRequestId: string; adminUser: string; tool: string; action: string; risk: string; result: string; timestamp: string }>;
      errorCenter: {
        openCount: number;
        errors: Array<{ errorCode: string; severity: string; service: string; occurrences: number; sampleMessage: string; recommendedFix: string }>;
      };
      systemCheck: Array<{ service: string; status: string; what: string; howToFix: string }>;
    }>('/api/admin/ai/overview'),

  listProviderModels: (provider: MobileAiProviderId) =>
    mobileAiRequest<{ ok: boolean; provider: MobileAiProviderId; source: 'LIVE_API' | 'CATALOG'; models: MobileAiModelOption[]; note?: string }>(
      `/api/admin/ai/providers/${provider}/models`
    ),

  queryAgent: (payload: { prompt: string; mode: MobileAiMode; provider?: MobileAiProviderId; model?: string; agentRequestId?: string }) =>
    mobileAiRequest<{
      result: {
        agentRequestId: string;
        summary: string;
        simpleExplanation: string;
        whatHappened: string;
        where: string;
        why: string;
        result: string;
        risk: string;
        nextStep: string;
        providerUsed: string;
        modelUsed: string;
        technicalExplanation?: string;
        readyPrompt?: { targetTool: string; title: string; promptText: string } | null;
        links?: MobileAiLink[];
        previewTable?: MobileAiPreviewTable;
        steps: Array<{ label: string; status: string; detail?: string }>;
        proposedApprovals: Array<{
          approvalId: string;
          title: string;
          where: string;
          oldValue: string;
          newValue: string;
          risk: string;
          rollbackMethod: string;
        }>;
      };
    }>('/api/admin/ai/query', 'POST', payload),

  stopRun: (runId: string) =>
    mobileAiRequest<{ stopped: boolean }>(`/api/admin/ai/runs/${encodeURIComponent(runId)}/stop`, 'POST', {}),

  saveProvider: (provider: MobileAiProviderId, payload: { apiKey?: string; model?: string; enabled?: boolean }) =>
    mobileAiRequest(`/api/admin/ai/providers/${provider}`, 'PUT', payload),

  testProvider: (provider: MobileAiProviderId) =>
    mobileAiRequest<{ ok: boolean; detail: string }>(`/api/admin/ai/providers/${provider}/test`, 'POST', {}),

  decideApproval: (approvalId: string, decision: 'APPROVE' | 'CANCEL') =>
    mobileAiRequest(`/api/admin/ai/approvals/${encodeURIComponent(approvalId)}/decide`, 'POST', { decision }),

  rollbackApproval: (approvalId: string) =>
    mobileAiRequest(`/api/admin/ai/approvals/${encodeURIComponent(approvalId)}/rollback`, 'POST', {}),

  updatePermissions: (patch: Record<string, boolean>) =>
    mobileAiRequest('/api/admin/ai/permissions', 'PUT', patch),

  updateBudget: (patch: Record<string, unknown>) =>
    mobileAiRequest('/api/admin/ai/budget', 'PUT', patch),
};
