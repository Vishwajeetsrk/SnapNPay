# SnapNPay AI Operations Center — Tool Registry & Capabilities

The AI Operations Agent executes operations strictly through scoped, audited, Zod-validated backend tools (`backend/src/services/aiWorkspaceTools.ts` and `apps-script/bridge.gs`).

---

## Implemented Tools & Safety Levels

| Tool Name | Level | Permission Toggle | Purpose |
| :--- | :--- | :--- | :--- |
| `workspace.inspect_workbook` | `LEVEL_1_READ` | `sheetsRead` | Audits tabs, frozen rows, headers, summary formulas, dropdowns, and Registry duplicate mappings (`aiInspectWorkbook`). |
| `workspace.inspect_tab` | `LEVEL_1_READ` | `sheetsRead` | Reads headers, Row 3 summary formulas, and bounded sample rows for a single sheet (`aiInspectTab`). |
| `workspace.analyze_file` | `LEVEL_1_READ` | `sheetsRead` | Parses uploaded CSV, JSON, Markdown, or text safely (redacts secrets; never executes macros). |
| `workspace.verify_drive_file` | `LEVEL_1_READ` | `driveRead` | Verifies Drive file existence, trashed status, parent folder, size, and URL (`aiVerifyDriveFile`) without changing sharing settings. |
| `workspace.search_gmail` | `LEVEL_1_READ` | `gmailRead` | Checks SnapNPay email audit logs and searches Gmail threads when `gmail.readonly` is authorized (`aiSearchGmail`). |
| `apps_script.inspect` | `LEVEL_1_READ` | `appsScriptInspect` | Returns Script Properties readiness (`SET` / `NOT_SET`) with secret values redacted (`[PROTECTED_SERVER_SECRET]`). |
| `backend.trace_reimbursement` | `LEVEL_1_READ` | `sheetsRead` | Correlates `RNP-...` / `clientRequestId` across Registry, Employee Sheet row, Drive files, Notes, and Audit events (`aiTraceReimbursement`). |
| `backend.diagnose_user_login` | `LEVEL_1_READ` | `sheetsRead` | Diagnoses `ALLOWED_DOMAINS`, Firebase Auth user state, `SnapNPay_Users` `active` flag, role, and missing Sheet/Drive mappings. |
| `error_center.summary` | `LEVEL_1_READ` | `sheetsRead` | Groups `SnapNPay_Notes` (`aiListNotes`) and `FAILED_RETRYABLE` records by error code with recommended fixes. |
| `code.locate_feature` | `LEVEL_1_READ` | `codeRead` | Answers "Where is X?" questions using verified repository paths/symbols (blocks `.env`, `.pem`, keystores). |
| `deployment.inspect` | `LEVEL_1_READ` | `deploymentInspect` | Checks environment, database driver, Firebase config, and runtime availability transparently. |
| `workspace.repair_sheets_safe` | `LEVEL_2_SAFE_REPAIR` | `sheetsSafeRepair` | Restores missing tabs/headers/summary formulas via zero-overwrite `repairSheets`. Queues approval unless `autoSafeRepair` is enabled. |
| `workspace.fix_duplicates` | `LEVEL_2_SAFE_REPAIR` | `sheetsSafeRepair` | Repairs displaced Registry rows safely (`fixDuplicates`). |
| `workspace.retry_record` | `LEVEL_2_SAFE_REPAIR` | `sheetsSafeRepair` | Retries failed sync idempotently via `clientRequestId`. |
| `workspace.resolve_notes` | `LEVEL_2_SAFE_REPAIR` | `sheetsSafeRepair` | Resolves warning notes in `SnapNPay_Notes`. |
| `users.toggle_or_role` | `LEVEL_3_HIGH_IMPACT` | `sheetsAdminEdit` | Updates user `active` status or `role` **only after Admin Approval**, saving pre-change snapshot for 1-click rollback. |
| `workspace.admin_cell_patch` | `LEVEL_3_HIGH_IMPACT` | `sheetsAdminEdit` | Single header-driven cell update (`aiAdminCellPatch`) with `SAFE_WRITE_BLOCKED` on rows `< 4` or formula cells, read-back verify & rollback. |
| `workspace.ensure_employee_folder` | `LEVEL_3_HIGH_IMPACT` | `driveCreateFolders` | Creates a private Drive folder inside root (never public) and links it in `SnapNPay_Users` after approval. |
| `records.delete_destructive` | `LEVEL_4_DESTRUCTIVE` | `sheetsAdminEdit` | Destructive record deletion — always requires Super Admin + explicit approval. |
