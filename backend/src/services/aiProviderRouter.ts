import type { BackendEnv } from '../config/env.ts';
import type { AiOpsStore } from './aiOpsStore.ts';
import { redactSecrets } from './aiSecretVault.ts';
import type { AiProviderId } from '../types/aiOps.ts';

export interface ProviderInvokeRequest {
  actorEmail: string;
  provider?: AiProviderId;
  model?: string;
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface ProviderInvokeResult {
  provider: AiProviderId;
  model: string;
  text: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

function estimateCostUsd(provider: AiProviderId, inputTokens: number, outputTokens: number): number {
  const rateIn = provider === 'CLAUDE' ? 0.000003 : provider === 'GEMINI' ? 0.0000003 : 0.0000005;
  const rateOut = provider === 'CLAUDE' ? 0.000015 : provider === 'GEMINI' ? 0.0000015 : 0.0000015;
  return Number((inputTokens * rateIn + outputTokens * rateOut).toFixed(6));
}

async function callSingleProviderHttps(params: {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
}): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const { provider, apiKey, model, systemPrompt, userPrompt, maxOutputTokens, signal } = params;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22000);
  const combinedSignal = signal
    ? AbortSignal.any([controller.signal, signal])
    : controller.signal;

  try {
    if (provider === 'CLAUDE') {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: combinedSignal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxOutputTokens,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });
      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message || `Claude HTTP ${res.status}`);
      }
      const text = (json.content || []).map((c) => c.text || '').join('\n').trim();
      return {
        text,
        inputTokens: Number(json.usage?.input_tokens || 0),
        outputTokens: Number(json.usage?.output_tokens || 0),
      };
    }

    if (provider === 'GEMINI') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        signal: combinedSignal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { maxOutputTokens, temperature: 0.2 },
        }),
      });
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message || `Gemini HTTP ${res.status}`);
      }
      const text = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
      return {
        text,
        inputTokens: Number(json.usageMetadata?.promptTokenCount || 0),
        outputTokens: Number(json.usageMetadata?.candidatesTokenCount || 0),
      };
    }

    const endpoint =
      provider === 'OPENROUTER'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: combinedSignal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: maxOutputTokens,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(json.error?.message || `${provider} HTTP ${res.status}`);
    }
    return {
      text: (json.choices?.[0]?.message?.content || '').trim(),
      inputTokens: Number(json.usage?.prompt_tokens || 0),
      outputTokens: Number(json.usage?.completion_tokens || 0),
    };
  } finally {
    clearTimeout(timer);
  }
}

export class AiProviderRouter {
  private readonly env: BackendEnv;
  private readonly store: AiOpsStore;
  private readonly customCaller?: typeof callSingleProviderHttps;

  constructor(env: BackendEnv, store: AiOpsStore, customCaller?: typeof callSingleProviderHttps) {
    this.env = env;
    this.store = store;
    this.customCaller = customCaller;
  }

  private getExtraSecretsToScrub(): string[] {
    return [
      this.env.jwtSecret,
      this.env.bridgeSharedSecret,
      this.env.firebasePrivateKey,
      process.env.GEMINI_API_KEY || '',
      process.env.ANTHROPIC_API_KEY || '',
      process.env.OPENAI_API_KEY || '',
      process.env.OPENROUTER_API_KEY || '',
    ].filter(Boolean);
  }

  async checkBudget(actorEmail: string): Promise<{ ok: boolean; todayUsd: number; monthUsd: number; reason?: string }> {
    const snap = await this.store.getSnapshot(actorEmail);
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const todayUsd = snap.usage
      .filter((u) => u.date === today)
      .reduce((acc, u) => acc + u.estimatedUsd, 0);
    const monthUsd = snap.usage
      .filter((u) => u.month === month)
      .reduce((acc, u) => acc + u.estimatedUsd, 0);

    if (todayUsd >= snap.budget.maxDailyUsd) {
      return { ok: false, todayUsd, monthUsd, reason: 'Daily AI spend limit reached. AI temporarily disabled.' };
    }
    if (monthUsd >= snap.budget.maxMonthlyUsd) {
      return { ok: false, todayUsd, monthUsd, reason: 'Monthly AI spend limit reached. AI temporarily disabled.' };
    }
    return { ok: true, todayUsd, monthUsd };
  }

  async testConnection(actorEmail: string, provider: AiProviderId): Promise<{ ok: boolean; provider: AiProviderId; model: string; detail: string }> {
    const snap = await this.store.getSnapshot(actorEmail);
    const cfg = snap.providers[provider];
    const key = await this.store.resolveProviderKeyServerOnly(actorEmail, provider);
    if (!key) {
      await this.store.updateProviderTestStatus(actorEmail, provider, 'FAILED', 'API key not configured.');
      return { ok: false, provider, model: cfg.model, detail: 'No API key configured for this provider.' };
    }

    const caller = this.customCaller || callSingleProviderHttps;
    try {
      const res = await caller({
        provider,
        apiKey: key,
        model: cfg.model,
        systemPrompt: 'Reply concisely with OK.',
        userPrompt: 'Connection check: reply OK.',
        maxOutputTokens: 16,
      });
      await this.store.updateProviderTestStatus(actorEmail, provider, 'CONNECTED');
      await this.store.recordUsage(actorEmail, {
        provider,
        model: cfg.model,
        requests: 1,
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        estimatedUsd: estimateCostUsd(provider, res.inputTokens, res.outputTokens),
      });
      return { ok: true, provider, model: cfg.model, detail: `Connected (${cfg.model}).` };
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : String(err), [key, ...this.getExtraSecretsToScrub()]);
      await this.store.updateProviderTestStatus(actorEmail, provider, 'FAILED', msg);
      return { ok: false, provider, model: cfg.model, detail: msg };
    }
  }

  async invoke(req: ProviderInvokeRequest): Promise<ProviderInvokeResult> {
    const snap = await this.store.getSnapshot(req.actorEmail);
    const budgetCheck = await this.checkBudget(req.actorEmail);
    if (!budgetCheck.ok) {
      throw new Error(budgetCheck.reason || 'AI temporarily disabled.');
    }

    const primaryProvider = req.provider || snap.budget.preferredProvider;
    const candidateProviders: AiProviderId[] = snap.budget.autoFallback
      ? [
          primaryProvider,
          ...snap.budget.allowedProviders.filter((p) => p !== primaryProvider),
        ]
      : [primaryProvider];

    const scrubList = [...this.getExtraSecretsToScrub()];
    const caller = this.customCaller || callSingleProviderHttps;
    const errors: string[] = [];

    for (const p of candidateProviders) {
      if (!snap.budget.allowedProviders.includes(p)) {
        errors.push(`${p}: disabled by allowlist`);
        continue;
      }
      const cfg = snap.providers[p];
      if (!cfg || !cfg.enabled || !cfg.configured) {
        errors.push(`${p}: not configured or disabled`);
        continue;
      }
      const key = await this.store.resolveProviderKeyServerOnly(req.actorEmail, p);
      if (!key) {
        errors.push(`${p}: secret unavailable`);
        continue;
      }
      const chosenModel = req.model && p === primaryProvider ? req.model : cfg.model;
      if (snap.budget.allowedModels.length && !snap.budget.allowedModels.includes(chosenModel)) {
        errors.push(`${chosenModel}: blocked by model allowlist`);
        continue;
      }

      const maxOut = Math.min(snap.budget.maxOutputTokens, req.maxOutputTokens || snap.budget.maxOutputTokens);
      const safeSystem = redactSecrets(req.systemPrompt, [key, ...scrubList]);
      const safeUser = redactSecrets(req.userPrompt, [key, ...scrubList]);

      try {
        const res = await caller({
          provider: p,
          apiKey: key,
          model: chosenModel,
          systemPrompt: safeSystem,
          userPrompt: safeUser,
          maxOutputTokens: maxOut,
          signal: req.signal,
        });
        const estUsd = estimateCostUsd(p, res.inputTokens, res.outputTokens);
        await this.store.recordUsage(req.actorEmail, {
          provider: p,
          model: chosenModel,
          requests: 1,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          estimatedUsd: estUsd,
        });
        return {
          provider: p,
          model: chosenModel,
          text: redactSecrets(res.text, [key, ...scrubList]),
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          estimatedUsd: estUsd,
        };
      } catch (err) {
        const cleanErr = redactSecrets(err instanceof Error ? err.message : String(err), [key, ...scrubList]);
        errors.push(`${p}: ${cleanErr}`);
        if (!snap.budget.autoFallback) {
          throw new Error(`Configured AI provider is unavailable (${cleanErr}).`);
        }
      }
    }

    throw new Error(`Configured AI provider is unavailable (${errors.join('; ') || 'none configured'}).`);
  }
}
