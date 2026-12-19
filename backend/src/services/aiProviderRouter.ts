import type { BackendEnv } from '../config/env.ts';
import { PROVIDER_MODEL_CATALOG, type AiOpsStore } from './aiOpsStore.ts';
import { redactSecrets } from './aiSecretVault.ts';
import type { AiModelOption, AiProviderId } from '../types/aiOps.ts';

export interface VisionOcrFileInput {
  name?: string;
  mimeType: string;
  base64: string;
}

export interface VisionOcrResult {
  ok: boolean;
  billAmount: number | null;
  currency: string;
  merchant: string;
  invoiceNumber?: string;
  billDate?: string;
  taxAmount?: number | null;
  lineItemsSummary?: string;
  categoryHint?: string;
  confidence: number;
  notes: string;
  provider: AiProviderId;
  model: string;
}

function parseVisionOcrResponseText(raw: string): {
  billAmount: number | null;
  currency: string;
  merchant: string;
  invoiceNumber?: string;
  billDate?: string;
  taxAmount?: number | null;
  lineItemsSummary?: string;
  categoryHint?: string;
  confidence: number;
  notes: string;
} {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  const candidate = jsonMatch ? jsonMatch[0] : cleaned;
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const rawTotal = parsed.totalAmount ?? parsed.billAmount ?? parsed.amount ?? null;
    let numeric: number | null = null;
    if (typeof rawTotal === 'number' && Number.isFinite(rawTotal)) {
      numeric = Math.round(rawTotal * 100) / 100;
    } else if (typeof rawTotal === 'string' && rawTotal.trim()) {
      const stripped = Number(rawTotal.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(stripped)) numeric = Math.round(stripped * 100) / 100;
    }
    const rawTax = parsed.taxAmount ?? null;
    let numericTax: number | null = null;
    if (typeof rawTax === 'number' && Number.isFinite(rawTax)) {
      numericTax = Math.round(rawTax * 100) / 100;
    } else if (typeof rawTax === 'string' && rawTax.trim()) {
      const strippedTax = Number(rawTax.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(strippedTax)) numericTax = Math.round(strippedTax * 100) / 100;
    }
    const confNum = Number(parsed.confidence);
    return {
      billAmount: numeric,
      currency: String(parsed.currency || 'INR').slice(0, 12),
      merchant: String(parsed.merchant || '').slice(0, 120),
      invoiceNumber: parsed.invoiceNumber ? String(parsed.invoiceNumber).slice(0, 60) : undefined,
      billDate: parsed.billDate ? String(parsed.billDate).slice(0, 20) : undefined,
      taxAmount: numericTax,
      lineItemsSummary: parsed.lineItemsSummary ? String(parsed.lineItemsSummary).slice(0, 180) : undefined,
      categoryHint: parsed.categoryHint ? String(parsed.categoryHint).slice(0, 60) : undefined,
      confidence: Number.isFinite(confNum) ? Math.max(0, Math.min(1, confNum)) : numeric !== null ? 0.85 : 0.2,
      notes: String(parsed.notes || parsed.reason || '').slice(0, 260),
    };
  } catch {
    const numMatch = cleaned.match(/(?:INR|RS\.?|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    const numeric = numMatch ? Number(numMatch[1].replace(/,/g, '')) : null;
    return {
      billAmount: Number.isFinite(numeric) ? numeric : null,
      currency: 'INR',
      merchant: '',
      confidence: Number.isFinite(numeric) ? 0.6 : 0.1,
      notes: cleaned.slice(0, 220) || 'Receipt analyzed.',
    };
  }
}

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

async function readJsonSafe<T>(res: Response): Promise<{ data: T | null; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  if (!rawText) return { data: null, rawText: '' };
  try {
    return { data: JSON.parse(rawText) as T, rawText };
  } catch {
    return { data: null, rawText };
  }
}

function formatProviderHttpError(provider: AiProviderId, status: number, msg?: string, raw?: string): string {
  const rawMsg = msg || (raw ? raw.slice(0, 180) : '') || `${provider} HTTP ${status}`;
  if (provider === 'GEMINI' && /api key not valid|api_key_invalid/i.test(rawMsg)) {
    return 'Gemini API key was rejected by Google (requires a standard AIza... key from Google AI Studio in Providers).';
  }
  return rawMsg;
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
  const combinedSignal =
    signal && typeof AbortSignal.any === 'function'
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
      const { data, rawText } = await readJsonSafe<{
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      }>(res);
      if (!res.ok) {
        throw new Error(formatProviderHttpError(provider, res.status, data?.error?.message, rawText));
      }
      const text = (data?.content || []).map((c) => c.text || '').join('\n').trim();
      return {
        text,
        inputTokens: Number(data?.usage?.input_tokens || 0),
        outputTokens: Number(data?.usage?.output_tokens || 0),
      };
    }

    if (provider === 'GEMINI') {
      const candidateModels = Array.from(new Set([model, 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite']));
      let lastErrMsg = '';
      for (const candidateModel of candidateModels) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;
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
        const { data, rawText } = await readJsonSafe<{
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          error?: { message?: string };
        }>(res);
        if (res.ok) {
          const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
          return {
            text,
            inputTokens: Number(data?.usageMetadata?.promptTokenCount || 0),
            outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 0),
          };
        }
        const errMsg = formatProviderHttpError(provider, res.status, data?.error?.message, rawText);
        lastErrMsg = errMsg;
        const isModelDeprecatedOrMissing =
          res.status === 404 ||
          /no longer available|not found|not supported for generateContent/i.test(errMsg);
        if (!isModelDeprecatedOrMissing) {
          throw new Error(errMsg);
        }
      }
      throw new Error(lastErrMsg || 'Gemini model unavailable.');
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
    const { data, rawText } = await readJsonSafe<{
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    }>(res);
    if (!res.ok) {
      throw new Error(formatProviderHttpError(provider, res.status, data?.error?.message, rawText));
    }
    return {
      text: (data?.choices?.[0]?.message?.content || '').trim(),
      inputTokens: Number(data?.usage?.prompt_tokens || 0),
      outputTokens: Number(data?.usage?.completion_tokens || 0),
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
      if (
        snap.budget.allowedModels.length > 0 &&
        !snap.budget.allowedModels.includes(chosenModel) &&
        chosenModel !== cfg.model &&
        !req.model
      ) {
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

  async listAvailableModels(
    actorEmail: string,
    provider: AiProviderId
  ): Promise<{ provider: AiProviderId; source: 'LIVE_API' | 'CATALOG'; models: AiModelOption[]; note?: string }> {
    const catalog = [...(PROVIDER_MODEL_CATALOG[provider] || [])];
    const key = await this.store.resolveProviderKeyServerOnly(actorEmail, provider);
    if (!key && provider !== 'OPENROUTER') {
      return {
        provider,
        source: 'CATALOG',
        models: catalog,
        note: `Showing built-in ${provider} catalog (add an API key to fetch your account's live model list).`,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      let liveModels: AiModelOption[] = [];
      if (provider === 'GEMINI' && key) {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
          headers: { 'x-goog-api-key': key },
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as {
            models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
          };
          liveModels = (json.models || [])
            .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
            .map((m) => {
              const id = String(m.name || '').replace(/^models\//, '').trim();
              return {
                id,
                label: m.displayName ? `${m.displayName} (${id})` : id,
                tier: /pro/i.test(id) ? 'PREMIUM' : /flash/i.test(id) ? 'FAST' : 'GENERAL',
                supportsVision: !/embedding|aqa|bison/i.test(id),
              };
            })
            .filter((m) => m.id && /gemini|gemma/i.test(m.id));
        }
      } else if (provider === 'CLAUDE' && key) {
        const res = await fetch('https://api.anthropic.com/v1/models?limit=100', {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ id?: string; display_name?: string }> };
          liveModels = (json.data || [])
            .map((m) => ({
              id: String(m.id || '').trim(),
              label: m.display_name ? `${m.display_name} (${m.id})` : String(m.id || ''),
              tier: /opus/i.test(String(m.id)) ? 'PREMIUM' : /haiku/i.test(String(m.id)) ? 'FAST' : 'BALANCED',
              supportsVision: !/claude-2|claude-instant/i.test(String(m.id)),
            }))
            .filter((m) => Boolean(m.id));
        }
      } else if (provider === 'OPENAI' && key) {
        const res = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ id?: string }> };
          liveModels = (json.data || [])
            .map((m) => String(m.id || '').trim())
            .filter((id) => /^(gpt-4|gpt-4\.1|gpt-5|o1|o3|o4|chatgpt-4o)/i.test(id) && !/audio|realtime|transcribe|tts|image/i.test(id))
            .slice(0, 60)
            .map((id) => ({
              id,
              label: id,
              tier: /^(o1|o3|o4)/i.test(id) ? 'REASONING' : /mini/i.test(id) ? 'FAST' : 'BALANCED',
              supportsVision: !/^o3-mini/i.test(id),
            }));
        }
      } else if (provider === 'OPENROUTER') {
        const headers: Record<string, string> = {};
        if (key) headers.Authorization = `Bearer ${key}`;
        const res = await fetch('https://openrouter.ai/api/v1/models', { headers, signal: controller.signal });
        if (res.ok) {
          const json = (await res.json()) as {
            data?: Array<{ id?: string; name?: string; architecture?: { input_modalities?: string[] } }>;
          };
          liveModels = (json.data || [])
            .slice(0, 120)
            .map((m) => ({
              id: String(m.id || '').trim(),
              label: m.name ? `${m.name} (${m.id})` : String(m.id || ''),
              supportsVision: (m.architecture?.input_modalities || []).includes('image'),
            }))
            .filter((m) => Boolean(m.id));
        }
      }

      if (!liveModels.length) {
        return {
          provider,
          source: 'CATALOG',
          models: catalog,
          note: `Using curated ${provider} model catalog.`,
        };
      }

      const byId = new Map<string, AiModelOption>();
      for (const item of catalog) byId.set(item.id, item);
      for (const item of liveModels) {
        if (!byId.has(item.id)) byId.set(item.id, item);
      }
      return {
        provider,
        source: 'LIVE_API',
        models: Array.from(byId.values()),
      };
    } catch {
      return {
        provider,
        source: 'CATALOG',
        models: catalog,
        note: `Using curated ${provider} catalog (live model lookup timed out or unavailable).`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async invokeVisionOcr(params: {
    actorEmail: string;
    files: VisionOcrFileInput[];
    enteredAmount: number;
    expenseType?: string;
    currencySymbol?: string;
    provider?: AiProviderId;
    model?: string;
  }): Promise<VisionOcrResult> {
    if (!params.files.length) {
      throw new Error('No receipt image or PDF files were available to analyze.');
    }
    const snap = await this.store.getSnapshot(params.actorEmail);
    const ordered: AiProviderId[] = params.provider
      ? [params.provider]
      : Array.from(
          new Set<AiProviderId>([
            snap.budget.preferredProvider,
            'GEMINI',
            'CLAUDE',
            'OPENAI',
            'OPENROUTER',
          ])
        );

    const prompt = [
      'You are SnapNPay Deep Finance Receipt & Invoice Auditor.',
      `Carefully scan all text, line items, GST/tax, invoice numbers, merchant name, date, and grand total on the attached receipt/invoice file(s) for an expense claim of ${params.currencySymbol || '₹'}${params.enteredAmount} (${params.expenseType || 'General'}).`,
      'Sum distinct receipt bills if multiple receipts are attached; NEVER sum duplicate photos of the same bill.',
      'Respond with strict JSON only (no markdown):',
      '{"totalAmount": number|null, "currency": "INR", "merchant": "string", "invoiceNumber": "string", "billDate": "YYYY-MM-DD|", "taxAmount": number|null, "categoryHint": "string", "lineItemsSummary": "short summary of items/charges", "confidence": number, "notes": "short clear verification explanation"}',
    ].join('\n');

    const errors: string[] = [];
    for (const p of ordered) {
      const cfg = snap.providers[p];
      if (!cfg?.enabled) continue;
      const key = await this.store.resolveProviderKeyServerOnly(params.actorEmail, p);
      if (!key) continue;
      const model = params.model && p === (params.provider || p) ? params.model : cfg.model;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 24_000);
      try {
        let rawText = '';
        let inTok = 0;
        let outTok = 0;
        if (p === 'GEMINI') {
          const parts = [
            ...params.files.map((f) => ({
              inline_data: { mime_type: f.mimeType || 'image/jpeg', data: f.base64 },
            })),
            { text: prompt },
          ];
          const candidateModels = Array.from(new Set([model, 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite']));
          let visionOk = false;
          let lastVisionErr = '';
          for (const candidateModel of candidateModels) {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`,
              {
                method: 'POST',
                signal: controller.signal,
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                body: JSON.stringify({
                  contents: [{ role: 'user', parts }],
                  generationConfig: { temperature: 0, maxOutputTokens: 450, responseMimeType: 'application/json' },
                }),
              }
            );
            const json = (await res.json().catch(() => ({}))) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
              error?: { message?: string };
            };
            if (res.ok) {
              rawText = (json.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('\n').trim();
              inTok = Number(json.usageMetadata?.promptTokenCount || 0);
              outTok = Number(json.usageMetadata?.candidatesTokenCount || 0);
              visionOk = true;
              break;
            }
            const errMsg = json.error?.message || `Gemini HTTP ${res.status}`;
            lastVisionErr = errMsg;
            if (res.status !== 404 && !/no longer available|not found|not supported/i.test(errMsg)) {
              throw new Error(errMsg);
            }
          }
          if (!visionOk) throw new Error(lastVisionErr || 'Gemini vision model unavailable.');
        } else if (p === 'CLAUDE') {
          const blocks: Array<Record<string, unknown>> = [];
          for (const f of params.files) {
            const mt = String(f.mimeType || 'image/jpeg').toLowerCase();
            if (mt === 'application/pdf') {
              blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.base64 } });
            } else {
              const safeImgType = /png|gif|webp|jpeg/.test(mt) ? mt.replace('image/jpg', 'image/jpeg') : 'image/jpeg';
              blocks.push({ type: 'image', source: { type: 'base64', media_type: safeImgType, data: f.base64 } });
            }
          }
          blocks.push({ type: 'text', text: prompt });
          const res = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': key,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model,
              max_tokens: 450,
              messages: [{ role: 'user', content: blocks }],
            }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            content?: Array<{ text?: string }>;
            usage?: { input_tokens?: number; output_tokens?: number };
            error?: { message?: string };
          };
          if (!res.ok) throw new Error(json.error?.message || `Claude HTTP ${res.status}`);
          rawText = (json.content || []).map((c) => c.text || '').join('\n').trim();
          inTok = Number(json.usage?.input_tokens || 0);
          outTok = Number(json.usage?.output_tokens || 0);
        } else {
          const imageFiles = params.files.filter((f) => String(f.mimeType || 'image/jpeg').startsWith('image/'));
          if (!imageFiles.length) {
            throw new Error(`${p} vision check requires image files (PDF bills require Gemini or Claude).`);
          }
          const endpoint =
            p === 'OPENROUTER'
              ? 'https://openrouter.ai/api/v1/chat/completions'
              : 'https://api.openai.com/v1/chat/completions';
          const contentParts: Array<Record<string, unknown>> = [
            { type: 'text', text: prompt },
            ...imageFiles.map((f) => ({
              type: 'image_url',
              image_url: { url: `data:${f.mimeType || 'image/jpeg'};base64,${f.base64}` },
            })),
          ];
          const res = await fetch(endpoint, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
              ...(p === 'OPENROUTER'
                ? { 'HTTP-Referer': 'https://websnapnpay.vercel.app', 'X-Title': 'SnapNPay AI Vision OCR' }
                : {}),
            },
            body: JSON.stringify({
              model,
              max_tokens: 450,
              temperature: 0,
              messages: [{ role: 'user', content: contentParts }],
            }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
            error?: { message?: string };
          };
          if (!res.ok) throw new Error(json.error?.message || `${p} HTTP ${res.status}`);
          rawText = (json.choices?.[0]?.message?.content || '').trim();
          inTok = Number(json.usage?.prompt_tokens || 0);
          outTok = Number(json.usage?.completion_tokens || 0);
        }

        const parsed = parseVisionOcrResponseText(rawText);
        const estimatedUsd = Number((((inTok + outTok) / 1000) * 0.0025).toFixed(5));
        await this.store.recordUsage(params.actorEmail, {
          provider: p,
          model,
          requests: 1,
          inputTokens: inTok,
          outputTokens: outTok,
          estimatedUsd,
        });
        return {
          ok: true,
          billAmount: parsed.billAmount,
          currency: parsed.currency,
          merchant: parsed.merchant,
          invoiceNumber: parsed.invoiceNumber,
          billDate: parsed.billDate,
          taxAmount: parsed.taxAmount,
          lineItemsSummary: parsed.lineItemsSummary,
          categoryHint: parsed.categoryHint,
          confidence: parsed.confidence,
          notes: parsed.notes,
          provider: p,
          model,
        };
      } catch (err) {
        const msg = redactSecrets(err instanceof Error ? err.message : `${p} Vision OCR failed`, [key]);
        errors.push(`${p}: ${msg}`);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error(`No Vision OCR provider succeeded (${errors.join('; ') || 'connect Gemini/Claude/OpenAI/OpenRouter in AI Operations -> Providers'}).`);
  }
}
