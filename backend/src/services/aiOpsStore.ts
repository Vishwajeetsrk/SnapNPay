import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
import {
  DEFAULT_AI_PERMISSIONS,
} from './aiPermissionEngine.ts';
import {
  decryptProviderSecretForServerCall,
  encryptProviderSecret,
  getServerEnvProviderFallback,
  maskApiKey,
} from './aiSecretVault.ts';
import type {
  AiActivityEntry,
  AiApprovalRequest,
  AiBudgetSettings,
  AiMemoryItem,
  AiPermissionMatrix,
  AiProviderConfig,
  AiProviderId,
  AiUsageRecord,
  EncryptedSecretEnvelope,
} from '../types/aiOps.ts';

export interface PersistedAiOpsState {
  secrets: Partial<Record<AiProviderId, EncryptedSecretEnvelope>>;
  providers: Record<AiProviderId, AiProviderConfig>;
  permissions: AiPermissionMatrix;
  budget: AiBudgetSettings;
  usage: AiUsageRecord[];
  approvals: AiApprovalRequest[];
  activity: AiActivityEntry[];
  ignoredErrorCodes: string[];
  memory: AiMemoryItem[];
}

export const DEFAULT_AI_BUDGET: AiBudgetSettings = {
  maxDailyUsd: 10,
  maxMonthlyUsd: 100,
  maxRequestTokens: 16000,
  maxOutputTokens: 2048,
  maxToolCallsPerRun: 8,
  autoFallback: false,
  allowedProviders: ['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'],
  allowedModels: [
    'claude-sonnet-4-20250514',
    'claude-3-5-haiku-latest',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gpt-4o-mini',
    'openai/gpt-4o-mini',
  ],
  preferredProvider: 'CLAUDE',
};

const DEFAULT_MODELS: Record<AiProviderId, string> = {
  CLAUDE: 'claude-sonnet-4-20250514',
  GEMINI: 'gemini-2.5-flash',
  OPENAI: 'gpt-4o-mini',
  OPENROUTER: 'openai/gpt-4o-mini',
};

function createDefaultProviders(): Record<AiProviderId, AiProviderConfig> {
  const res = {} as Record<AiProviderId, AiProviderConfig>;
  (['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as AiProviderId[]).forEach((p) => {
    const envKey = getServerEnvProviderFallback(p);
    res[p] = {
      provider: p,
      enabled: Boolean(envKey),
      configured: Boolean(envKey),
      envConfigured: Boolean(envKey),
      maskedKey: envKey ? maskApiKey(envKey) : undefined,
      model: DEFAULT_MODELS[p],
      status: envKey ? 'CONNECTED' : 'NOT_CONFIGURED',
    };
  });
  return res;
}

const DEFAULT_MEMORY: AiMemoryItem[] = [
  {
    id: 'mem-arch-1',
    category: 'ARCHITECTURE',
    title: 'SnapNPay Execution Chain',
    summary:
      'Mobile / Web -> Firebase Auth -> Backend REST API -> Apps Script HMAC Bridge -> LockService -> Google Sheets / Drive / Gmail.',
    sourcePath: 'docs/ARCHITECTURE.md',
    lastVerifiedAt: '2026-12-15T00:00:00Z',
  },
  {
    id: 'mem-issue-lock',
    category: 'KNOWN_ISSUE',
    title: 'SNP-CONFIG-LOCK-TIMEOUT & Sheet Write Contention',
    summary:
      'Concurrent writes hold Apps Script LockService. Safe resolution checks Registry idempotency via clientRequestId and retries bounded once.',
    sourcePath: 'docs/AI_AGENT_RUNBOOK.md',
    lastVerifiedAt: '2026-12-15T00:00:00Z',
  },
  {
    id: 'mem-issue-hs256',
    category: 'KNOWN_ISSUE',
    title: 'Expired HS256 Session JWT vs Firebase RS256',
    summary:
      'Expired HS256 session tokens return SNP-AUTH-002 and trigger single-flight Firebase refresh via POST /api/auth/login.',
    sourcePath: 'backend/src/middleware/auth.ts',
    lastVerifiedAt: '2026-12-15T00:00:00Z',
  },
  {
    id: 'mem-rule-sheets',
    category: 'RULE',
    title: 'Zero-Overwrite Spreadsheet Protection',
    summary:
      'Never use getLastRow()+1 blindly. Preserve summary rows, totals, formulas, headers, footer rows, and finance-owned columns.',
    sourcePath: 'app/SheetWriter.gs',
    lastVerifiedAt: '2026-12-15T00:00:00Z',
  },
];

function createEmptyState(): PersistedAiOpsState {
  return {
    secrets: {},
    providers: createDefaultProviders(),
    permissions: { ...DEFAULT_AI_PERMISSIONS, superAdminEmails: [] },
    budget: { ...DEFAULT_AI_BUDGET, allowedProviders: [...DEFAULT_AI_BUDGET.allowedProviders], allowedModels: [...DEFAULT_AI_BUDGET.allowedModels] },
    usage: [],
    approvals: [],
    activity: [],
    ignoredErrorCodes: [],
    memory: DEFAULT_MEMORY.map((m) => ({ ...m })),
  };
}

interface BridgeStateCapable {
  aiOpsStateGet?: (email: string) => Promise<{ empty: boolean; state: Record<string, unknown> | null }>;
  aiOpsStatePut?: (email: string, state: Record<string, unknown>) => Promise<{ ok: boolean }>;
}

export class AiOpsStore {
  private readonly env: BackendEnv;
  private readonly repo: IDataRepository;
  private state: PersistedAiOpsState;
  private hydratedFromBridge = false;

  constructor(env: BackendEnv, repo: IDataRepository) {
    this.env = env;
    this.repo = repo;
    this.state = createEmptyState();
  }

  private async ensureHydrated(actorEmail: string): Promise<void> {
    if (this.hydratedFromBridge) return;
    this.hydratedFromBridge = true;
    const bridge = this.repo as unknown as BridgeStateCapable;
    if (typeof bridge.aiOpsStateGet === 'function') {
      try {
        const res = await bridge.aiOpsStateGet(actorEmail);
        if (res && !res.empty && res.state) {
          this.mergeHydratedState(res.state as Partial<PersistedAiOpsState>);
        }
      } catch {
        // Bridge may be older deployment before aiOpsStateGet; run cleanly with defaults
      }
    }
  }

  private mergeHydratedState(raw: Partial<PersistedAiOpsState>): void {
    if (raw.secrets) this.state.secrets = raw.secrets;
    if (raw.providers) {
      for (const p of ['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as AiProviderId[]) {
        if (raw.providers[p]) {
          this.state.providers[p] = { ...this.state.providers[p], ...raw.providers[p] };
        }
      }
    }
    if (raw.permissions) {
      this.state.permissions = { ...DEFAULT_AI_PERMISSIONS, ...raw.permissions };
    }
    if (raw.budget) {
      this.state.budget = { ...DEFAULT_AI_BUDGET, ...raw.budget };
    }
    if (Array.isArray(raw.usage)) this.state.usage = raw.usage.slice(-180);
    if (Array.isArray(raw.approvals)) this.state.approvals = raw.approvals.slice(0, 120);
    if (Array.isArray(raw.activity)) this.state.activity = raw.activity.slice(0, 250);
    if (Array.isArray(raw.ignoredErrorCodes)) this.state.ignoredErrorCodes = raw.ignoredErrorCodes;
    if (Array.isArray(raw.memory) && raw.memory.length) this.state.memory = raw.memory.slice(0, 120);
  }

  private async persist(actorEmail: string): Promise<void> {
    const bridge = this.repo as unknown as BridgeStateCapable;
    if (typeof bridge.aiOpsStatePut === 'function') {
      try {
        await bridge.aiOpsStatePut(actorEmail, this.state as unknown as Record<string, unknown>);
      } catch {
        // Keep in-memory state cleanly even if remote bridge properties are unreachable in tests
      }
    }
  }

  async getSnapshot(actorEmail: string): Promise<Omit<PersistedAiOpsState, 'secrets'>> {
    await this.ensureHydrated(actorEmail);
    const safeProviders = {} as Record<AiProviderId, AiProviderConfig>;
    (['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as AiProviderId[]).forEach((p) => {
      const cfg = { ...this.state.providers[p] };
      const vaultEntry = this.state.secrets[p];
      const envKey = getServerEnvProviderFallback(p);
      cfg.configured = Boolean(vaultEntry || envKey);
      cfg.envConfigured = Boolean(envKey && !vaultEntry);
      cfg.maskedKey = vaultEntry ? vaultEntry.maskedKey : envKey ? maskApiKey(envKey) : undefined;
      safeProviders[p] = cfg;
    });
    return {
      providers: safeProviders,
      permissions: { ...this.state.permissions },
      budget: { ...this.state.budget },
      usage: [...this.state.usage],
      approvals: [...this.state.approvals],
      activity: [...this.state.activity],
      ignoredErrorCodes: [...this.state.ignoredErrorCodes],
      memory: [...this.state.memory],
    };
  }

  async saveProviderKey(params: {
    actorEmail: string;
    provider: AiProviderId;
    apiKey?: string;
    model?: string;
    enabled?: boolean;
  }): Promise<AiProviderConfig> {
    await this.ensureHydrated(params.actorEmail);
    const cur = this.state.providers[params.provider];
    let envUsed = cur.envConfigured;
    if (params.apiKey && params.apiKey.trim()) {
      const envelope = encryptProviderSecret(this.env, params.provider, params.apiKey.trim(), params.actorEmail);
      this.state.secrets[params.provider] = envelope;
      cur.secretRef = envelope.secretId;
      cur.maskedKey = envelope.maskedKey;
      cur.configured = true;
      cur.enabled = params.enabled ?? true;
      cur.status = 'CONNECTED';
      envUsed = false;
    }
    if (params.model) cur.model = params.model.trim();
    if (params.enabled !== undefined) cur.enabled = params.enabled;
    if (!cur.enabled) cur.status = 'DISABLED';
    else if (cur.configured && cur.status === 'DISABLED') cur.status = 'CONNECTED';
    cur.envConfigured = envUsed;
    cur.updatedBy = params.actorEmail;
    cur.updatedAt = new Date().toISOString();
    await this.persist(params.actorEmail);
    return { ...cur };
  }

  async deleteProviderKey(actorEmail: string, provider: AiProviderId): Promise<AiProviderConfig> {
    await this.ensureHydrated(actorEmail);
    delete this.state.secrets[provider];
    const envKey = getServerEnvProviderFallback(provider);
    this.state.providers[provider] = {
      provider,
      enabled: Boolean(envKey),
      configured: Boolean(envKey),
      envConfigured: Boolean(envKey),
      maskedKey: envKey ? maskApiKey(envKey) : undefined,
      model: this.state.providers[provider]?.model || DEFAULT_MODELS[provider],
      status: envKey ? 'CONNECTED' : 'NOT_CONFIGURED',
      updatedBy: actorEmail,
      updatedAt: new Date().toISOString(),
    };
    await this.persist(actorEmail);
    return { ...this.state.providers[provider] };
  }

  async updateProviderTestStatus(
    actorEmail: string,
    provider: AiProviderId,
    status: 'CONNECTED' | 'FAILED',
    errorMsg?: string
  ): Promise<AiProviderConfig> {
    await this.ensureHydrated(actorEmail);
    const cur = this.state.providers[provider];
    cur.status = cur.enabled ? status : 'DISABLED';
    cur.lastTestedAt = new Date().toISOString();
    cur.lastError = errorMsg || undefined;
    await this.persist(actorEmail);
    return { ...cur };
  }

  async resolveProviderKeyServerOnly(actorEmail: string, provider: AiProviderId): Promise<string | null> {
    await this.ensureHydrated(actorEmail);
    const envFallback = getServerEnvProviderFallback(provider);
    const envelope = this.state.secrets[provider];
    if (envelope) {
      return decryptProviderSecretForServerCall(this.env, envelope);
    }
    return envFallback || null;
  }

  async updatePermissions(actorEmail: string, patch: Partial<AiPermissionMatrix>): Promise<AiPermissionMatrix> {
    await this.ensureHydrated(actorEmail);
    this.state.permissions = { ...this.state.permissions, ...patch };
    await this.persist(actorEmail);
    return { ...this.state.permissions };
  }

  async updateBudget(actorEmail: string, patch: Partial<AiBudgetSettings>): Promise<AiBudgetSettings> {
    await this.ensureHydrated(actorEmail);
    this.state.budget = { ...this.state.budget, ...patch };
    await this.persist(actorEmail);
    return { ...this.state.budget };
  }

  async recordUsage(actorEmail: string, entry: Omit<AiUsageRecord, 'date' | 'month'>): Promise<void> {
    await this.ensureHydrated(actorEmail);
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const month = now.toISOString().slice(0, 7);
    const existing = this.state.usage.find(
      (u) => u.date === date && u.provider === entry.provider && u.model === entry.model
    );
    if (existing) {
      existing.requests += entry.requests;
      existing.inputTokens += entry.inputTokens;
      existing.outputTokens += entry.outputTokens;
      existing.estimatedUsd = Number((existing.estimatedUsd + entry.estimatedUsd).toFixed(6));
    } else {
      this.state.usage.push({ ...entry, date, month });
    }
    this.state.usage = this.state.usage.slice(-180);
    await this.persist(actorEmail);
  }

  async appendActivity(actorEmail: string, item: AiActivityEntry): Promise<void> {
    await this.ensureHydrated(actorEmail);
    this.state.activity.unshift(item);
    this.state.activity = this.state.activity.slice(0, 250);
    await this.persist(actorEmail);
  }

  async upsertApproval(actorEmail: string, approval: AiApprovalRequest): Promise<AiApprovalRequest> {
    await this.ensureHydrated(actorEmail);
    const idx = this.state.approvals.findIndex((a) => a.approvalId === approval.approvalId);
    if (idx >= 0) this.state.approvals[idx] = approval;
    else this.state.approvals.unshift(approval);
    this.state.approvals = this.state.approvals.slice(0, 120);
    await this.persist(actorEmail);
    return approval;
  }

  async getApproval(actorEmail: string, approvalId: string): Promise<AiApprovalRequest | null> {
    await this.ensureHydrated(actorEmail);
    return this.state.approvals.find((a) => a.approvalId === approvalId) || null;
  }

  async ignoreErrorCode(actorEmail: string, errorCode: string): Promise<string[]> {
    await this.ensureHydrated(actorEmail);
    const clean = errorCode.trim().toUpperCase();
    if (clean && !this.state.ignoredErrorCodes.includes(clean)) {
      this.state.ignoredErrorCodes.push(clean);
      await this.persist(actorEmail);
    }
    return [...this.state.ignoredErrorCodes];
  }

  async addMemoryItem(actorEmail: string, item: AiMemoryItem): Promise<AiMemoryItem> {
    await this.ensureHydrated(actorEmail);
    const idx = this.state.memory.findIndex((m) => m.id === item.id);
    if (idx >= 0) this.state.memory[idx] = item;
    else this.state.memory.unshift(item);
    this.state.memory = this.state.memory.slice(0, 120);
    await this.persist(actorEmail);
    return item;
  }
}
