# SnapNPay AI Operations Center — Provider Setup (BYOK)

Administrators can configure Bring Your Own Key (BYOK) credentials in **Admin -> AI Operations -> Providers**.

---

## Supported Providers (`aiProviderRouter.ts`)

1. **Anthropic Claude** (`CLAUDE`, default `claude-sonnet-4-20250514`, header `x-api-key`)
2. **Google Gemini** (`GEMINI`, default `gemini-2.5-flash`, header `x-goog-api-key`)
3. **OpenAI** (`OPENAI`, default `gpt-4o-mini`)
4. **OpenRouter** (`OPENROUTER`, default `openai/gpt-4o-mini`)

Server environment variables (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`) are also detected as fallback server credentials when present and are never exposed unmasked.

---

## Security & Routing Guarantees

- Keys uploaded in Admin UI are encrypted with **AES-256-GCM** (`aiSecretVault.ts`) and persisted inside Apps Script `PropertiesService` (`SNP_AI_OPS_ENCRYPTED_STATE`), never in Google Sheets or frontend storage.
- UI & API responses show only masked fingerprints (`sk-••••••••1234`).
- `autoFallback` defaults to `false`: if your selected provider fails, the router reports `"Configured AI provider is unavailable"` rather than switching providers unexpectedly.
- Daily (`maxDailyUsd`) and monthly (`maxMonthlyUsd`) spend caps halt outbound provider calls cleanly when reached.
