# SnapNPay AI Operations Center — Permission Matrix

Administrators can toggle granular capabilities in **Admin -> AI Operations -> Permissions** (`backend/src/services/aiPermissionEngine.ts`).

---

## Implemented Permission Toggles

- **Gmail**: `gmailRead` (scoped SnapNPay email audit correlation + `GmailApp.search` when `gmail.readonly` OAuth scope is consented), `gmailDraft`, `gmailSendWhitelisted` (disabled by default)
- **Google Drive**: `driveRead` (`aiVerifyDriveFile` — read-only verify without changing public access), `driveRepairLinks`, `driveCreateFolders` (requires Level 3 Approval)
- **Google Sheets**: `sheetsRead` (`aiInspectWorkbook`, `aiInspectTab`, `aiTraceReimbursement`), `sheetsSafeRepair` (`repairSheets`), `sheetsAdminEdit` (requires Level 3 Approval + `SAFE_WRITE_BLOCKED` on rows `< 4` and formulas)
- **Apps Script & Code**: `appsScriptInspect` (`aiInspectScript` — secret values masked), `codeRead` (`code.locate_feature`), `deploymentInspect` (`deployment.inspect`)
- **Global Policy**: `autoSafeRepair` (defaults to `false`; enables automatic Level 2 repairs when reversible)

## Permanently Disallowed Operations

`delete_organization`, `export_secrets`, `reveal_api_keys`, `reveal_passwords`, `disable_security_controls`, and `bypass_rbac` are permanently blocked regardless of toggle or prompt content.
