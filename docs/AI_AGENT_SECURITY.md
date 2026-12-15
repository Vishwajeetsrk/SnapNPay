# SnapNPay AI Operations Center — Security & Privacy Architecture

Security, least-privilege execution, and zero financial overwrite protection govern every AI Operations route (`backend/src/routes/aiOpsRoutes.ts`).

---

## 1. Authentication & Admin-Only RBAC

- **Server-Side Verification**: Every `/api/admin/ai/*` request passes `authenticateRequest` (verifying `HS256` session JWTs or `RS256` Firebase ID tokens, domain allowlist, and `active === true`).
- **Strict Admin Guard**: `assertAiAdmin()` verifies `user.role === 'ADMIN'` (or explicitly allowlisted Super Admins). `EMPLOYEE`, `VIEWER`, `MANAGER`, and `FINANCE` receive `HTTP 403 (SNP-AUTH-005)`.
- **No Frontend-Only Hiding**: Web (`AiOperationsView`) and Mobile (`AiOperationsScreen`) are hidden for non-admins AND independently rejected server-side.

---

## 2. BYOK Encrypted Secret Vault (`aiSecretVault.ts`)

- **Encryption at Rest**: API keys for **Claude**, **Gemini**, **OpenAI**, and **OpenRouter** are encrypted with **AES-256-GCM** using a 256-bit key derived via `scryptSync` from `AI_VAULT_SECRET` (or `JWT_SECRET`).
- **Zero Plaintext Storage in Sheets**: Encrypted envelopes persist inside Apps Script `PropertiesService` (`SNP_AI_OPS_ENCRYPTED_STATE`), never in Google Sheets tabs or client storage.
- **Masked Output Only**: API responses show only masked hints (`sk-••••••••1234`). Raw keys are decrypted exclusively inside server memory during outbound HTTPS provider calls and scrubbed from errors/logs via `redactSecrets()`.

---

## 3. Prompt Injection Defense & Global Stop Control

- **Adversarial Prompt Guard**: `containsSensitiveKeyRevealRequest()` rejects prompts asking to print API keys, `JWT_SECRET`, `BRIDGE_SHARED_SECRET`, private keys, or bypass RBAC/approvals, logging a `BLOCKED_SECRET_REQUEST` audit event.
- **Data Isolation Framing**: Retrieved workbook/Drive/Gmail strings are passed to LLMs strictly as untrusted data and redacted prior to transmission.
- **Explicit Provider Routing**: `AiProviderRouter` never silently switches paid providers when `autoFallback === false` (default) and halts automatically when `maxDailyUsd` or `maxMonthlyUsd` caps are hit.
- **Global STOP AGENT**: `POST /api/admin/ai/runs/:id/stop` triggers an `AbortController` to cancel queued/pending calls while keeping completed audit records intact.
- **SAFE_WRITE_BLOCKED**: `aiAdminCellPatch` blocks writes to rows `< 4` (headers/summary rows) and formula cells, verifies writes via read-back, and records `beforeValue` snapshots for 1-click rollback.
