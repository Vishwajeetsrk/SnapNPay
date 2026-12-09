# Offline-First Storage & Automatic Sync Protocol

## Local SQLite Schema (`mobile/src/db/sqlite.ts`)

SnapNPay stores non-secret local workflow state inside on-device SQLite (`snapnpay_offline_v2.db`):

1. **`kv_cache` (`key`, `value`, `version`, `updated_at`)**
   - Caches non-sensitive `/api/bootstrap` configuration (`user` profile metadata, `branding`, active `lists`, `configVersion`) and `/api/dashboard` KPIs for sub-50ms cold start UI rendering.
2. **`drafts` (`draft_id`, `step`, `data_json`, `updated_at`)**
   - Autosaves all 13 stages of an in-progress New Expense draft across app restarts or crashes.
3. **`submission_queue` (`client_request_id`, `payload_json`, `attachments_json`, `sync_status`, `retry_count`, `last_error`, `created_at`, `updated_at`)**
   - Stores offline expenses and local receipt URIs/bytes waiting for upload.

## Sync Lifecycle & Idempotency

```text
[User Submits Offline / Weak Signal]
   -> Assigned clientRequestId ("MOB-<ts>-<rand>")
   -> Saved in SQLite submission_queue (sync_status = "QUEUED")
   -> Shows "Waiting for Connection" cleanly

[Connectivity Restored via @react-native-community/netinfo]
   -> flushOfflineQueue() acquires in-app lock
   -> Marks row "UPLOADING"
   -> Uploads pending attachments -> POST /api/documents/upload -> verifies driveFileId & driveUrl
   -> Sends POST /api/records with exact clientRequestId
   -> Backend/Bridge checks SnapNPay_Registry for clientRequestId:
        * Not found: creates row safely under LockService, verifies read-back
        * Already present: returns existing record cleanly (duplicate = true)
   -> On success: deletes row from SQLite submission_queue & invalidates dashboard/records queries
   -> On error: updates sync_status = "RETRYABLE", increments retry_count, preserves local files
```

No local financial data is deleted until the backend confirms the record is persisted in SnapNPay Registry & Google Sheets.
