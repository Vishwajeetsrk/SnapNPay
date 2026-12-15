# SnapNPay AI Operations Center — Operational Runbook & Diagnostics

This runbook outlines operational procedures for diagnosing and resolving common SnapNPay system errors.

---

## Common Diagnostic Runbooks

### 1. `[SNP-SUBMIT-001]` Upstream Workspace Sync Error
- **Symptom**: Mobile or Web submission saves locally with status `Saved Offline -> Retry Needed`.
- **Cause**: Transient network drop or Google Apps Script lock timeout during sheet write.
- **Resolution**:
  1. Open `Submissions` tab.
  2. Verify claim details and tap **`Submit Pending Offline (X)`**.
  3. Auto-sync uploads attached files to Google Drive, appends the row to Google Sheets, and updates status to `SYNCED`.

### 2. `[SNP-DRIVE-VERIFY-001]` Drive Verification Error
- **Symptom**: Attachment upload fails to return a canonical Google Drive URL.
- **Resolution**: Verify Google Drive folder permissions and ensure employee folder mapping exists in `SnapNPay_Users`.

### 3. `[SNP-CONFIG-LOCK-TIMEOUT]` Lock Timeout Error
- **Symptom**: Apps Script bridge `LockService` timeout during high-concurrency writes.
- **Resolution**: The zero-overwrite engine retries automatically using `clientRequestId` idempotency.
