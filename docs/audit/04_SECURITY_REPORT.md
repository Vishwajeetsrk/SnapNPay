# 04 — Security Report

- **Identity & Role Enforcement**: `getCurrentUser` (`app/Auth.gs`) uses `Session.getActiveUser().getEmail()` on the server and ignores client-supplied identity/tab/folder (verified in Tests 1, 2, 18, 19).
- **Admin Endpoint Isolation**: Fixed `HARDEN-SEC-001` (`analyzeDevWorkbook` now enforces `requireAdmin_()`). Verified in Test 43 that an `EMPLOYEE` is rejected with `Administrator authorization required` across `analyzeDevWorkbook`, `runDataIntegrityAudit`, `runSystemHealthCheck`, `getLazyAdminData`, `adminSaveBrandingBundle`, `adminResetBrandingDefaults`, `adminExportLists`, and `adminSendTestEmail`.
- **Peer Data Isolation**: Verified in Test 43 that an `EMPLOYEE` cannot call `retryReimbursement` or `updateJustification` on another employee's claim.
- **Secret & Hardcoded Resource Scan**: `0` hardcoded API keys, OAuth tokens, passwords, personal emails, or hardcoded production Sheet/Drive IDs found in `app/*.gs`, `web/Index.html`, `config/*.json`, or `scripts/*.js`.
- **Error Masking**: `classifyError_` (`app/NotesService.gs`) maps internal errors (`getRange`, Drive, Gmail, Sheet) to safe `SNP-*` error codes without exposing raw stack traces to employees.
