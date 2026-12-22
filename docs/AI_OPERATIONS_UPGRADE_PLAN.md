# SnapNPay AI Operations Upgrade Plan

## Goals
1. **Natural, zero-clutter replies for normal chat** (e.g., `"hi"`, `"what can you do"`, quick clarifications — no fake tool badges, timelines, Problem/Cause/Result boxes, or technical dumps).
2. **Integrated Google Sheets Skills** (`managing-google-sheets` `read -> decide -> dry-run -> apply`, `harshpoddar/google-sheet-skill` tab/Drive checks, `email-marketing-skills-hub/google-sheets-skills` formula/dedup/reconciliation audits).
3. **Working inline actions with safety & rollback** — real diagnostics, dry-run diffs, 1-click **Approve & Execute** that updates directly inside chat, and instant Undo/Rollback.

---

## Architecture: 3 Response Tiers

| Tier (`responseKind`) | Trigger Examples | Backend Execution | UI Display |
|---|---|---|---|
| **`CHAT`** | `"hi"`, `"hello"`, `"thanks"`, `"what can you do"` | Conversational prompt only. **0 diagnostic tools executed.** `steps = []` (unless an active LLM provider fails). | Clean bubble with `SnapNPay AI • PROVIDER`, `Copy` button, and short plain answer. No badges, no `Used N tools`, no `Problem/Cause/Result`, no `Technical details`, no `Fix Safely`. |
| **`ANSWER`** | `"Calculate total Sheet expenses"`, `"Show October spending"`, `"Check broken Drive links"` | Runs only the matching scoped skill/tool (`sheets.compute_totals`, `sheets.formula_and_data_audit`, etc.) with verified read-only evidence. | Markdown answer + clean data table + clickable Sheet/Drive links + compact tool summary pill (`Used N tools`). `Fix Safely` shown only when an error or repair exists. |
| **`DIAGNOSTIC` / `REPAIR`** | `"Why can't user X log in?"`, `"Trace RNP-..."`, `"Scan and remove duplicate expenses"`, `mode = FIX / AUDIT` | Full **`read -> decide -> dry-run -> apply`** pipeline. Queues `AiApprovalRequest` proposals for Level 2/3 changes. | Risk badge, Problem/Cause/Result card, Before -> After Approval Card (`Approve & Execute` / `Cancel` / inline `Rollback`), collapsible `ToolCallsSection`, and `Technical details` with copyable fix prompt. |

---

## Integrated Skills Map

- **`sheets.formula_and_data_audit`** (`LEVEL_1_READ`): Audits active employee tabs (`sheetName` & Drive folders), duplicate `RNP-...` IDs & semantic duplicates, missing receipt links, pending/mismatched OCR entries, and `Row < 4` formula guards.
- **`sheets.key_update_preview`** (`LEVEL_1_READ`): Looks up any claim by `ReimbursementId` (key-based lookup per `sheets-cli`), verifies exact `SheetName` + `_row`, and previews current values before any patch.
- **`sheets.compute_totals`** (`LEVEL_1_READ`): Deterministic integer-paise totals grouped by employee, category, project, and month with Excel preview table and direct links.
- **`sheets.deduplicate_scan` -> `sheets.deduplicate_safe`** (`read -> dry-run -> apply`): Detects exact/semantic duplicates and proposes safe non-destructive archival (`DUPLICATE_REMOVED`).
- **`workspace.retry_record` / `users.toggle_or_role` / `workspace.repair_sheets_safe` / `workspace.ensure_employee_folder`**: Real execution actions queued cleanly when `FIX` or repairable issues are detected, updating inline inside chat on approval.
