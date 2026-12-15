# SnapNPay AI Operations Center — Security & Privacy Architecture

Security, privacy, and least-privilege access control are fundamental to the SnapNPay AI Operations Center.

---

## 1. Authentication & Role-Based Access Control (RBAC)

- **Backend Enforcement**: Server-side verification of Firebase ID tokens (`RS256`) and verification of `ADMIN` or `ADMIN_AI_MANAGER` role in `SnapNPay_Users`.
- **Zero Frontend Reliance**: UI hiding is backed by strict HTTP 403 authorization checks on all `/api/admin/ai/*` routes.
- **Unauthorized Access Prevention**: Non-admin users (`EMPLOYEE`, `VIEWER`, `MANAGER`, or unauthorized Firebase accounts) are denied access with structured `SNP-AUTH-005` errors.

---

## 2. Secret Vault & Bring Your Own Key (BYOK) Isolation

- **Encrypted Server Storage**: AI Provider keys (Claude, Gemini, OpenAI, OpenRouter) are stored exclusively in the server-side encrypted Secret Vault.
- **Masked Display**: Keys are returned to the Admin UI masked as `sk-••••••••1234` and are **NEVER** transmitted to client bundles or logged.
- **Tenant Isolation**: Provider keys are isolated to the specific organization workspace and never shared across tenants.

---

## 3. Data Minimization & Redaction

- **Scoped Context Retrieval**: Context provided to AI models is strictly scoped to the specific inquiry.
- **Zero Raw Secret Exposure**: Tokens, HMAC keys, password hashes, and raw credentials are scrubbed prior to model invocation.
- **Audit Logging**: Every AI tool invocation is recorded with `AgentRequestId`, `AdminUser`, `Tool`, `Action`, `Risk`, and `Timestamp`.
