import { getPublicApiUrl } from '../config/environment';
import { getSessionToken } from '../services/secureSession';

export type MobileAiProviderId = 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER';
export type MobileAiMode = 'EXPLAIN' | 'DIAGNOSE' | 'FIX' | 'REVIEW' | 'VERIFY' | 'AUDIT';

async function mobileAiRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const baseUrl = getPublicApiUrl().replace(/\/+$/, '');
  const token = await getSessionToken();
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
      throw new Error(json.message || `AI Operations request failed (${res.status})`);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export const mobileAiOpsApi = {
  getOverview: () =>
    mobileAiRequest<{
      ok: boolean;
      providers: Record<MobileAiProviderId, { provider: MobileAiProviderId; enabled: boolean; configured: boolean; maskedKey?: string; model: string; status: string; lastError?: string }>;
      permissions: Record<string, boolean | string[]>;
      budget: { maxDailyUsd: number; maxMonthlyUsd: number; preferredProvider: MobileAiProviderId; autoFallback: boolean };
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

  queryAgent: (payload: { prompt: string; mode: MobileAiMode; provider?: MobileAiProviderId; agentRequestId?: string }) =>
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
        steps: Array<{ label: string; status: string }>;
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
};
