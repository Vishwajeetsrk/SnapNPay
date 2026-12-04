# SnapNPay — Production Mobile (Android & iOS) & Backend Architecture Blueprint

> **Source of Truth**: Existing SnapNPay Google Apps Script Portal (`v2.4.5` `@19` — `app/*.gs`, `web/Index.html`, `config/*.json`)  
> **Target Stack**: React Native + Expo (TypeScript, Expo Router, TanStack Query, React Hook Form, Zod, Expo SecureStore, Notifications, DocumentPicker, ImagePicker, FileSystem) + Node.js/TypeScript Backend API (Repository Pattern -> Apps Script Bridge / Google Sheets+Drive MVP / PostgreSQL+Supabase Ready)

---

## 1. Complete System Architecture

```text
+-------------------------------------------------------------------+
|             MOBILE APP (Android + iOS - React Native Expo)         |
|  Auth (SecureStore JWT) | 6-Section Form | Offline Queue | Push   |
+---------------------------------+---------------------------------+
                                  | HTTPS REST JSON + Multipart Upload
                                  v
+-------------------------------------------------------------------+
|                  BACKEND API LAYER (Node.js + TS)                 |
|  Auth Middleware (Google ID Token -> JWT) | RBAC | Zod Validation |
|  Rate Limiter | Magic-Byte File Guard | Audit | Repository Layer  |
+----------------+--------------------------------+-----------------+
                 |                                |
    (MVP Option A: Apps Script Bridge)   (MVP Option B: Direct API)
                 v                                v
+-------------------------------+    +------------------------------+
|  Google Apps Script Bridge    |    | Google Sheets + Drive v3 API |
|  (apps-script/bridge.gs +     |    | & Future PostgreSQL/Supabase |
|   existing SnapNPay app/*.gs) |    | Repository Adapter           |
+----------------+--------------+    +------------------------------+
                 |
                 v
+-------------------------------------------------------------------+
|  Google Workspace (Sheets Zero-Overwrite + Drive Folders + Gmail) |
+-------------------------------------------------------------------+
```

**Why React Native + Expo (and why it fits SnapNPay best)**:
- Single TypeScript codebase compiles native **Android (`.aab`/`.apk`)** and **iOS (`.ipa`)** builds via **EAS Build**.
- Native file/camera access (`expo-image-picker`, `expo-document-picker`, `expo-file-system`), encrypted session storage (`expo-secure-store`), push notifications (`expo-notifications`), and seamless offline draft/submission queuing (`@react-native-async-storage/async-storage` + TanStack Query).
- Backend API keeps 100% of Google credentials, OAuth secrets, Service Account keys, OCR keys, and Sheets/Drive IDs off the mobile device.

---

## 2. Feature Mapping Matrix (Zero Functionality Lost)

| Existing SnapNPay Feature | Mobile App Feature | Backend API | Google Sheet | Google Drive | Apps Script Bridge / Automation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Work-account OAuth login & domain guard | Google Sign-In + JWT stored in SecureStore | `POST /auth/google` verifies ID token + domain + active status | `SnapNPay_Users` (`Active`, `Role`) | Resolves `driveFolderId` | `getCurrentUser(runtime, ss)` |
| 6-section Expense Form + Autosave Draft | Create Record multi-section screen + local autosave draft | `POST /records` + `clientRequestId` idempotency | `SnapNPay_Registry` + employee tab row via `findWritableTransactionRow_SAFE_` | `Application/Users/<user_id>/<reimbursement_id>/Bills/` | `submitReimbursement` / staged upload+sync |
| 1–5 Bill Uploads + Payment Proof | ImagePicker (Camera/Library) + DocumentPicker + Upload Progress + Cancel/Retry | `POST /documents/upload` (MIME/size/magic-bytes check) | `SnapNPay_Documents` + `SnapNPay_Registry` URLs | Organized per-user Drive subfolders | `uploadSubmissionFile_` |
| Manual / Webhook / OFF Amount Check | Shows Match/Pending/Mismatch badge & Amount Verification Card | Stores `amountCheck`, enforces `admin` manual verify | `SnapNPay_Registry` + employee tab `Comments` | Links attached GPay proof | `OCRService.gs` + `adminResolveManualAmount` |
| Mismatch Justification | In-app Mismatch Justification modal (comment + GPay proof) | `POST /records/:id/justify` | Updates `SnapNPay_Registry` & syncs row | Uploads GPay proof to user's Drive folder | `updateJustification` |
| Failed Job Safe Retry | One-tap **Retry** on Failed/Email-Retry card | `POST /records/:id/retry` | Idempotent retry without duplicate rows/files | Reuses existing `drive_file_id` | `retryReimbursement` |
| Dynamic Dropdown Lists | Fetches active sorted dropdowns with cache & offline fallback | `GET /lists` + Admin CRUD `POST/PATCH/DELETE /admin/lists` | `SnapNPay_Lists` (`SortOrder`, `UsageCount`, `Source`) | N/A | `getLists`, `adminEditListItem`, `adminReorderListItem`, `adminExportLists` |
| Dynamic Branding & Safe Defaults | Applies `appName`, colors, logo URL (`SN` fallback) from `/bootstrap` | `GET /bootstrap` + `PUT /admin/branding` | `SnapNPay_Organization`, `SnapNPay_Config` | Optional HTTPS logo | `getPublicBootstrapConfig_`, `adminSaveBrandingBundle` |
| Admin Center (Users, Entries, Audit, Health) | Native Admin screens (Role-gated `ADMIN`/`FINANCE`) + optional Web Dashboard | `/admin/users`, `/admin/records`, `/admin/audit`, `/admin/health` | `SnapNPay_Users`, `SnapNPay_Registry`, `SnapNPay_Audit`, `SnapNPay_Notes` | Folder creation & verification | `getLazyAdminData`, `runSystemHealthCheck`, `runDataIntegrityAudit` |
| Push + Email Notifications | Expo Push Notifications inbox & badge + deep link to record | `GET /notifications`, `PATCH /notifications/:id/read` | `SnapNPay_Notifications`, `SnapNPay_EmailTemplates` | Links to stored bills | `GmailService.gs` + Expo Push HTTP trigger |

---

## 3. Complete Screen List & Navigation Structure (Expo Router)

- `(auth)/splash.tsx` — Session check + branding hydration
- `(auth)/onboarding.tsx` — 3-step welcome flow (new users)
- `(auth)/login.tsx` — Google Sign-In / Dev Email Login + unauthorized work domain help
- `(auth)/forgot-password.tsx` — Support / Password help screen
- `(tabs)/index.tsx` — **Dashboard Home** (KPI stats, Quick Actions, Recent Reimbursements, Unread Notifications, Offline Banner)
- `(tabs)/records.tsx` — **My Expenses / Records** (Search, Status/Date filters, Pull-to-refresh, Pagination)
- `(tabs)/create.tsx` — **New Reimbursement** (6-section form + Camera/File bill picker + Draft Autosave + Offline Queue)
- `(tabs)/documents.tsx` — **Documents & Upload Queue** (Uploaded bills/GPay files, upload progress, Retry/Cancel, Metadata)
- `(tabs)/reports.tsx` — **Reports & Admin / System Health** (Spend summary by Category/Month + Admin Center entry for `ADMIN`/`FINANCE`/`MANAGER`)
- `records/[id].tsx` — **Record Detail + Mismatch Justification + Edit (where permitted) + Audit History**
- `notifications/index.tsx` — **Notifications Inbox**
- `settings/index.tsx` — **Profile, Branding Info, Offline Queue Status, Account Deletion/Logout, Help**
- `admin/index.tsx` — **Admin Console** (Users & Mappings, Dropdown Options Manager, Branding & Rules, 12-Category System Health & Error Center)

---

## 4. Database Schema (Google Sheets MVP -> PostgreSQL / Supabase Migration Ready)

Every table uses stable **UUID / `RNP-...` IDs** (never spreadsheet row numbers as primary keys):

1. **Users (`SnapNPay_Users`)**: `user_id` (UUID), `email`, `name`, `phone`, `role` (`ADMIN`|`MANAGER`|`FINANCE`|`EMPLOYEE`|`VIEWER`), `active`, `sheet_name`, `drive_folder_id`, `default_project`, `expo_push_token`, `created_at`, `updated_at`
2. **Records (`SnapNPay_Registry`)**: `reimbursement_id`, `client_request_id`, `user_id`, `email`, `expense_date`, `expense_type`, `location`, `cci_name`, `mode_of_transport`, `expense_details`, `project_admin`, `entered_amount`, `ocr_amount`, `difference`, `amount_check`, `comments`, `status`, `sheet_name`, `target_row`, `error_code`, `error_message`, `created_at`, `updated_at`
3. **Documents (`SnapNPay_Documents`)**: `document_id`, `user_id`, `record_id`, `kind` (`BILL`|`GPAY`|`REPORT`), `original_filename`, `drive_file_id`, `drive_url`, `folder_id`, `mime_type`, `file_size`, `status` (`UPLOADED`|`FAILED`), `created_at`
4. **Lists (`SnapNPay_Lists`)**: `id`, `field`, `value`, `display_label`, `active`, `sort_order`, `source`, `is_system_option`, `notes`, `created_at`, `updated_at`
5. **Notifications (`SnapNPay_Notifications`)**: `notification_id`, `user_id`, `record_id`, `title`, `message`, `type`, `read`, `created_at`
6. **AuditLogs (`SnapNPay_Audit`)**: `log_id`, `user_id`, `actor_email`, `action`, `entity`, `entity_id`, `old_status`, `new_status`, `metadata_json`, `timestamp`
7. **Organization (`SnapNPay_Organization` & `SnapNPay_Config`)**: `app_name`, `organization_name`, `short_name`, `tagline`, `support_email`, `logo_url`, `brand_primary_color`, `brand_primary_dark`, `currency`, `currency_symbol`, `environment`

---

## 5. Google Drive Folder Hierarchy

```text
Google Drive (ROOT_DRIVE_FOLDER_ID)
└── Application/
    ├── Users/
    │   ├── <user_id or Employee Name>/
    │   │   ├── <reimbursement_id>/
    │   │   │   ├── Bills/
    │   │   │   └── PaymentProof/
    │   │   └── Reports/
    ├── Reports/
    ├── Exports/
    └── System/
```

---

## 6. Role & Permission Matrix (Enforced in Backend RBAC Middleware)

| Capability | `EMPLOYEE` / `USER` | `VIEWER` | `MANAGER` | `FINANCE` | `ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Submit / Retry / Justify own expenses | Yes | No | Yes | Yes | Yes |
| Edit pending own expense | Yes | No | Yes | Yes | Yes |
| View own records & documents | Yes | Yes (own) | Team/Dept | All | All |
| Manually verify bill amount / Approve mismatch | No | No | Yes | Yes | Yes |
| Manage Dropdown Lists & Export CSV/JSON | No | No | No | Yes | Yes |
| Manage Users, Roles, Sheet/Drive mappings | No | No | No | Read | Full |
| Manage Branding, Rules, Health Check, Sheet Repair | No | No | No | Read | Full |

---

## 7. API Endpoints Specification (`backend/`)

- `POST /api/auth/login` — Verifies Google ID token (or signed dev session), checks `ALLOWED_DOMAIN` & active `Users` row, issues short-lived JWT + refresh flow.
- `GET /api/users/me` / `DELETE /api/users/me` — Current profile / account deactivation request.
- `GET /api/bootstrap` — Returns safe normalized branding (`appName`, `theme`, `organization`), `lists`, and role capabilities.
- `GET /api/dashboard` — KPI totals (`totalAmount`, `syncedCount`, `pendingCount`, `mismatchCount`, `failedCount`), recent records, unread notification count.
- `GET /api/records` (paginated + `query`, `status`, `category`, `dateFrom`, `dateTo`, `page`, `pageSize`)
- `POST /api/records` — Idempotent creation using `clientRequestId`.
- `GET /api/records/:id` / `PATCH /api/records/:id` / `DELETE /api/records/:id`
- `POST /api/records/:id/justify` / `POST /api/records/:id/retry`
- `POST /api/documents/upload` — Validates file extension, MIME type, size limit -> stores in structured Drive hierarchy -> creates `Documents` row.
- `GET /api/documents` / `GET /api/documents/:id` / `DELETE /api/documents/:id`
- `GET /api/lists` — Returns active dropdown options sorted by `sort_order`.
- `GET /api/notifications` / `PATCH /api/notifications/:id/read` / `POST /api/notifications/push-token`
- `GET /api/reports` — Aggregated spend by `category`, `location`, `month`, and `status`.
- `GET/POST/PATCH /api/admin/*` — Protected by `requireRole(['ADMIN', 'FINANCE'])`: Users, Lists CRUD/Reorder/Export, Branding/Rules, Audit Logs, 12-Category System Health & Data Integrity Audit.

---

## 8. Offline Sync & Repository Abstraction

- **Offline Strategy**:
  - Reads: `TanStack Query` + AsyncStorage query cache lets users view recent records, notifications, and active dropdowns offline.
  - Writes: Creating a claim while offline stores a queued payload (`clientRequestId` UUID) in `OfflineQueueService` (`AsyncStorage`), shows an `Offline — queued for sync` banner, and automatically replays `POST /api/records` when connectivity returns.
  - Internet-required actions explicitly labeled: Upload large Drive attachments (queued locally via file URI until online), Live Workbook Health Check, Sheet Repair, Role/User changes.
- **PostgreSQL / Supabase Migration Path**:
  - Backend business services depend ONLY on `IDataRepository` (`backend/src/repositories/types.ts`).
  - Swap `DB_DRIVER=memory | apps_script | google_workspace | postgres` in environment variables without changing any mobile screen or API contract.

---

## 9. Google Cloud, Apps Script & Store Deployment Checklist

1. **Google Cloud Project**: Create project, enable **Google Sheets API**, **Google Drive API**, and **Gmail API** (or use Apps Script Bridge Web App).
2. **OAuth 2.0 Credentials**: Create Android OAuth Client ID (SHA-1 fingerprint), iOS OAuth Client ID (Bundle ID), Web OAuth Client ID (used by backend `verifyIdToken`), and Service Account JSON (for direct Sheets/Drive backend mode). Store **only** in backend `.env` / secret manager.
3. **Apps Script Deployment**: Push `apps-script/` (plus existing `app/*.gs`) with `clasp push --force` and deploy with shared HMAC secret `BRIDGE_SHARED_SECRET` stored in Script Properties and `backend/.env`.
4. **Mobile Build (EAS)**:
   - Configure `mobile/app.json` (`scheme`, `bundleIdentifier`, `package`, `permissions`: Camera, Photo Library, Notifications).
   - Run `eas build --platform android --profile preview` / `production` (`.aab` for Play Store) and `eas build --platform ios --profile production` (`.ipa` for App Store).
