<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-dark.svg">
  <img alt="SnapNPay — Guardians of Dreams" src="./assets/brand/logo-light.svg" width="520" height="137">
</picture>

<p>
  <strong>Lived experience. Leading the future.</strong><br>
  Independent multi-platform expense &amp; reimbursement suite across <strong>Bare React Native (Android &amp; iOS)</strong>, <strong>React + Vite Web App</strong>, <strong>Node.js/TypeScript API</strong>, and <strong>Google Workspace</strong> (Apps Script, Sheets, Drive, Gmail).
</p>

<p>
  <a href="https://github.com/Vishwajeetsrk/SnapNPay/releases"><img src="https://img.shields.io/badge/Release-v3.4.14-142847?style=for-the-badge&logo=github" alt="Release v3.4.14"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-1C3150?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/React_Native_0.76-Bare_CLI-142847?style=for-the-badge&logo=react&logoColor=white" alt="Bare React Native 0.76">
  <img src="https://img.shields.io/badge/React_+_Vite-Independent_Web-142847?style=for-the-badge&logo=vite&logoColor=white" alt="Independent React Web">
  <img src="https://img.shields.io/badge/AI_Operations_Center-Admin_Only-FDBF08?style=for-the-badge&logo=openai&logoColor=142847" alt="Admin AI Operations Center">
  <img src="https://img.shields.io/badge/Guardians-Deep_Blue_%23142847-FDBF08?style=for-the-badge&logo=google&logoColor=black" alt="Guardians Deep Blue #142847">
  <img src="https://img.shields.io/badge/Node.js_22%2F26-TypeScript_API-1C3150?style=for-the-badge&logo=typescript&logoColor=white" alt="Node.js TypeScript API">
</p>

<p>
  <a href="#architecture">Architecture</a> •
  <a href="#how-to-run-each-platform">How to Run</a> •
  <a href="#release-builds--deployment">Release &amp; Deploy</a> •
  <a href="#sync--propagation-flows">Sync Flows</a> •
  <a href="#credentials--git-safety">Security</a> •
  <a href="#documentation-index">Docs</a>
</p>

</div>

---

## Recent Highlights (v3.4.14 / v3.4.13 / v3.4.12)

- **`Project/Admin` Submission Preservation + Excel `MMM d, yyyy` Date Formatting + New-User Tab Parity (`v3.4.14`):** Fixed `resolveCanonicalMobileProject` (`MobileDropdownField.tsx` / `NewExpenseScreen.tsx`) and `resolveCanonicalSingleValue` (`EmployeeViews.tsx`) so selecting `Project/Admin` on Mobile or Web never clears to `""` when fallback/aliased dropdown lists are used; updated Google Sheet & Excel date formatting (`applyConsistentNumberFormats_`, `appendToEmployeeSheet_`, `updateRecord`, `resyncRegistryRowsToEmployeeSheet_`) to **`MMM d, yyyy`** (e.g., `Apr 1, 2026`); hardened `ensureEmployeeTabReady_` with protection-stripping + canonical sibling cloning fallback + full Row 1–3 visual/header/validation sync; and formatted weekly Saturday `"Raised on dd/mm/yyyy"` `=SUM(H...:H...)` cells with currency formatting.

- **Canonical Template Parity, `Project/Admin` Column Repair & Registry-to-Sheet Resync (`app/SheetAnalyzer.gs`, `app/DriveService.gs`, `apps-script/bridge.gs`):** Added `repairSheets: true` to `BRIDGE_ALLOWED_ACTIONS_`, prioritized modern `New Template` over legacy hidden `Template`, batched header/validation/number-format RPCs so **Repair All Sheets** completes well inside bridge timeouts, upgraded newly created or existing employee tabs with **`Project/Admin`** (Column `K` before Finance `Date of Claim / Reimbursement`, keeping Summary in `Q:S` with dynamic `=SUM(M:M)` formulas and chip dropdowns copied from canonical tabs even when `New Template` is range-protected), cleared stray `N3:P3` fallback formulas, and resynced stale Sheet rows safely from `SnapNPay_Registry` without touching formula cells (`=...`) or Finance columns.

- **Strict Edit Lock After Approval + Comment Photo Hyperlink Preservation (`v3.4.13`):** Once Admin marks an expense **Approved (`MATCH`)**, editing is strictly locked across **Mobile, Web, Backend (`recordService.ts`), and Apps Script (`bridge.gs`)** for all roles (both Employees and Admins). Hardened `bridge.gs` `updateRecord` with `[SnapNPay RNP-...]` row-note fallback lookup if `TargetRow` is missing, preserves `Comments` Comment-Photo hyperlinks across edits, flushes `SpreadsheetApp.flush()` immediately, and clears read caches.

- **Sheet Cell Sync on Edit + Dropdowns + Live Timer (`v3.4.12`):** Fixed `apps-script/bridge.gs` (`updateRecord`) so editing an expense updates the actual **Employee Sheet row cells** (`Date`, `Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Expense Details`, `Amount (INR)`, `Project/Admin`, `Comments` + Note) safely on Row `>= 4` while preserving formula cells; increased `updateRecord` timeouts (`60s`) on Mobile & Web; replaced free-text boxes in Mobile **Edit Full Expense Details** (`SubmissionDetailScreen`) with labeled searchable dropdown pickers (`Type`, `Location`, `CCI Name`, `Transport`, `Project`); added live elapsed timers (`Updating Registry & Google Sheet… (Ns) • Usually 4–12s`); widened `DriveAttachmentStrip` comment tiles (`Comment`); and eliminated narrow-screen badge overflow in `SubmissionsScreen`.

- **AI Operations Clean Chat & Google Sheets Skills (`v3.4.12`):** Added 3-tier AI response routing (`CHAT | ANSWER | DIAGNOSTIC/REPAIR`) so greetings like `"hi"` render cleanly without fake tool checklists/boilerplate, integrated `.agents/skills/managing-google-sheets/SKILL.md` (`sheets.formula_and_data_audit`, `sheets.key_update_preview`), and updated inline chat approval cards on execution.

- **Full Responsive Polish (`Android, iOS & Web`):** Fixed horizontal badge clipping on narrow screens in `SubmissionsScreen` (`flexWrap`, `flexShrink`, compact `Approved` badge), switched Mobile `HomeScreen` KPI tiles to responsive 2×2 / 4-column wrapping (`useWindowDimensions()`), centered Mobile tablet/iPad containers (`maxWidth: 860–920`), fitted bottom `PlatedTabBar` labels (`adjustsFontSizeToFit`), fixed Web `grid-2` / `grid-kpis` `min()` sizing + mobile safe-area inset, and made Web search/filter controls stack edge-to-edge cleanly on narrow phones.

- **Instant Expense Details & Submissions Cache (`Android, iOS & Web`):** Fixed **"Record Not Found"** on Expense Details (`SubmissionDetailScreen`) after Approve/network glitches by seeding `placeholderData` + fallback from already-loaded `records`/`dashboard` caches (`0ms` open), patching `record` + `records` caches in-place immediately upon Admin Approve, adding a **Retry Now** error card, persisting Mobile `SubmissionsScreen` list data in SQLite, removing duplicate `GET /api/reports` on `HomeScreen` (using `/api/dashboard` `byCategory`), and sharing unfiltered `recordsCache` snapshots in `AppsScriptBridgeRepository`.

- **Approval Status in Submissions + Excel Comments Note Sync (`Web, Android, iOS & Sheets`):** When Admin approves an expense (**Approve (Mark Matched)**) or flags a mismatch, **Submissions** across Mobile & Web now immediately displays a green **`Approved ✓`** badge (`Pending Check` for unreviewed `SYNCED` rows) alongside an **`APPROVED`** filter pill, and `apps-script/bridge.gs` `updateRecord` automatically updates the employee's Google Sheet row **Comments cell Note** to `Amount Check: APPROVED (MATCH)` / `Approved: <amount> (Checked by <admin>)` (`OCR Provider: ADMIN_APPROVED`).
- **Unblocked Submissions When `SnapNPay_Lists` Starts Empty & Fixed Duplicate Re-Uploads:** Fixed `getLists` (`app/CacheLayer.gs`) so empty `SnapNPay_Lists` tabs no longer crash `createRecord` before saving rows, guarded `Validation.gs` against URLs stored in `defaultProject`, persisted verified Drive IDs/URLs inside `NewExpenseScreen` (`activeAttachmentsRef`) + `offlineQueue` + `RootNavigator` so queued items never re-upload already-saved bills/comments as `UNLINKED`, and normalized `(SNP-BRIDGE-ERR)` strings into plain-language messages across Web & Mobile.
- **10x Faster Bootstrap & Record Listing (`apps-script/bridge.gs`, `app/SheetService.gs`):** Throttled repeated 25-tab dropdown fallback scans during `/api/bootstrap` & `/api/health`, added shared 180s `ScriptCache` bootstrap config/list caching, scoped employee-sheet RNP verification strictly to the requesting user with 90s `ScriptCache` indexing, and skipped redundant blank-row Scans in `findWritableTransactionRow_SAFE_`.
- **Automatic + Manual Sync Queue (`Web, Android & iOS`):** Added an interactive **Auto Sync: ON / Manual Queue** toggle pill alongside **Sync Queue Now (N)** across Mobile (`SubmissionsScreen`) and Web (`MySubmissions`). When **Auto Sync** is ON, queued offline/retryable claims automatically flush when network reconnects or when the app returns to foreground (`AppState === 'active'`), uploading receipts in 2-wide parallel batches.
- **Persistent Draft & Queued Bills / Comment File Previews:** Fixed draft & queued bills/comment photo previews across Mobile (`NewExpenseScreen`, `SubmissionsScreen`, `SubmissionDetailScreen`) and Web (`EmployeeViews`): picked files copy into persistent app storage (`DocumentDirectoryPath/snapnpay_drafts` on mobile; IndexedDB `snapnpay_web_draft_db` on web), normalize `file://` + inline `data:` preview URIs so Android/iOS/Web thumbnails never show blank boxes, display `Uploaded ✓` / `View Uploaded File ↗` badges, and open full-screen previews on tap.
- **Faster Receipt Uploads & Status Sync:** Eliminated the redundant blocking `appendAudit` HTTP call after `storeDocument` (now logged directly inside `apps-script/bridge.gs`), tightened receipt compression (`1024px @ 65%` JPEG on Mobile, `1000px @ 62%` on Web), and parallelized offline queue uploads (`concurrency = 2`).

### Earlier v3.4.6 Highlights

- **Seamless Google Sheet & Root Drive Switching:** Changing **Main Google Sheet ID** or **Root Drive Folder ID** in **Admin → Org & Rules** now automatically initializes all system tabs (`SnapNPay_*`), copies active staff users & dropdown lists from the previous sheet (if missing on the new sheet), provisions Drive folders under the new root (`bills/<User>`, `Gpay-Proofs_Notes/<User>`), and persists resolved `driveFolderId`s back to `SnapNPay_Users` so multi-user submissions never break after switching sheets or folders.
- **Much Faster Single-Scan Sheet Sync & Vercel 60s Timeout:** Reduced `bridgeCreateRecordForUser_` from 5 redundant full-sheet `SnapNPay_Registry` scans down to 1 single-lock scan, reused `FAILED_RETRYABLE` Registry rows on retry without creating duplicates, added `"maxDuration": 60` in `web/vercel.json`, and prevented blind double-retries on deterministic errors (`SAFE_WRITE_BLOCKED`, `SNP-SHEET-VERIFY-001`).
- **Google Sign-In & Firebase Password Fix:** Added `FIREBASE_SERVICE_ACCOUNT_JSON` (raw or base64 JSON) parsing in `backend/src/config/env.ts` so Admins can set/change user and admin passwords directly once configured in Vercel, exposed public `/api/auth/config` (`googleClientId`), and fixed `AUTH_FIREBASE_SESSION_MISSING` by eliminating automatic cross-origin `signInWithRedirect` loops and adding inline Google Identity Services sign-in fallback.
- **Smarter Dropdown List Sync & 1-Click Starter Options:** `importDropdownsSheetIntoLists_` now scans up to 25 sheets (prioritizing `Dropdowns` / `Lists` / `New Template`) and **Admin → Dropdown Lists** provides a 1-click **Load Starter Options** button whenever a new spreadsheet starts with `0 active options`.
- **Plain-Language Error Diagnostics (Web, Android & iOS):** Replaced generic `Upstream workspace sync error` banners with clear explanations (**What happened**, **Why it paused**, and exact next steps), while preserving uploaded Drive bill URLs on retry.

## Recent Highlights (v3.4.5 / v3.4.4)

- **Plated Chrome Navigation Bar (`Web, Android & iOS`):** Replaced the navigation pill bar and bottom capsule with the **Plated Tab Bar** (`web/src/components/ui/plated-tab-bar.tsx`, `mobile/src/navigation/RootNavigator.tsx`) featuring a dark anodised capsule tray (`#0D0F13`), dual-edge spring-stretched polished chrome active plate, spectral travel shimmer, unread `Alerts` dot, and responsive thumb-zone bottom docking on mobile web (`< 768px`).
- **Dark Glass Living-Scene Date Calendar (`Web, Android & iOS`):** Replaced plain native date inputs on **Date of Expense** and **Edit & Resubmit** with the dark frosted-glass calendar (`web/src/components/ui/glass-calendar.tsx`, `mobile/src/components/GlassCalendarModal.tsx`) featuring a live canvas/SVG ambient ribbon & seasonal holiday scene (`Dec 25`, `Dec 31`, `Feb 6`), `MON–SUN` Monday-first grid, Saturday `Raised on` marker dots, glowing gradient day selection pill, future-date policy enforcement, and `Today`/`Yesterday` shortcuts without altering any backend date handling.
- **Clean Template Tab Provisioning & Existing-Tab Protection:** Auto-creating a missing employee tab from `New Template` clears non-formula template sample values in Row 3+ (while keeping Row 3 summary formulas, dropdown validations, and layout intact) and immediately links `Bills` / `Comments` headers to that employee's own `driveFolderId` / `notesFolderId`. Existing tabs with prior data are never cleared or overwritten.
- **Employee-Only Confirmation Emails:** `SUBMISSION_SYNCED` confirmation emails (with Sheet & Drive links) are sent strictly to the submitting employee (`EMPLOYEE`), while mismatch (`MISMATCH_NEEDS_JUSTIFICATION`) and failure (`SUBMISSION_FAILED`) notifications alert Admin / Failure recipients.
- **Edit Before Approval Only:** Employees can edit and resubmit claims (`Edit & Resubmit`) while unapproved (`PENDING` / `MISMATCH` / `NEEDS_JUSTIFICATION`); once Admin approves (`MATCH`), employee edits are blocked across Web, Mobile, Backend, and Apps Script.
- **Automatic Saturday Weekly Sum (`Raised on dd/mm/yyyy`):** Automated Saturday schedule (`runWeeklySaturdayReimbursementSummary`) sums each employee tab's unclosed expenses since the previous closeout into the next blank row as `Raised on dd/mm/yyyy` with `=SUM(H...:H...)` in `Total Expense Claim Amount (INR)` (skipping tabs with zero new expenses), while keeping new-week submissions safely below prior `Raised on ...` rows.
- **Automatic Matrix Sheet & Dropdown Recovery:** Auto-detects multi-column matrix `SnapNPay_Lists` sheets and `Name of CCI` / DataValidation ranges, normalizes them into canonical active options, supports full Admin **Add / Edit / Enable-Disable (animated) / Reorder / Delete / Sync** controls, and keeps safe fallback transport modes (`App-based`, `Local`, `Scooter`) when a sheet starts empty.
- **Admin Direct Password Setup:** Admins can optionally set or update a staff member's Firebase Email/Password directly in **Add / Edit Staff User** without storing passwords in Google Sheets.
- **Minimal Branded Loading Experience (Web, Android, iOS):** Warm `#FFFCF8` cream viewport with the official `GuardiansUmbrellaSvg` mark, subtle entrance/float motion, `#F9B602` stage-driven progress bar (`1%–100%`) with parallel cold-start prefetch, slow-backend guidance, and `Try Again` / `Sign Out` error recovery.
- **Admin AI Operations & Animated Success Popup:** `PromptTray` composer (`Gemini`, `Claude`, `OpenAI`, `OpenRouter`), `RunCard` live progress, animated green checkmark toast on saves/uploads/approvals/edits/deletions, full 9-field **Edit & Resubmit**, **Approve Pending OCR**, and **Delete (Sheet & Drive)**.

---

## Architecture

SnapNPay separates presentation, API security, offline persistence, and Google Workspace writes into independent layers with zero runtime dependency on Expo or Metro in release binaries:

```mermaid
flowchart LR
  subgraph Clients["1. Standalone Clients (No Expo Runtime)"]
    AND["Android App\nBare React Native + SQLite + Keychain"]
    IOS["iOS App\nBare React Native + SQLite + Keychain"]
    WEB["Web App (web/)\nReact + Vite + TypeScript (HTTPS)"]
  end

  subgraph Api["2. Cloud API & Identity"]
    AUTH["Firebase Auth + Google OAuth\n& FCM Realtime Events"]
    NODE["Node.js TypeScript API (backend/)\nZod Validation + Server RBAC + Rate Limits"]
  end

  subgraph Workspace["3. Google Workspace Integration"]
    BRIDGE["HMAC-SHA256 Signed Bridge\n(apps-script/bridge.gs)"]
    DRIVE["Google Drive Receipt Folders"]
    SHEET["Zero-Overwrite Writer\n(app/SheetWriter.gs + SheetService.gs)"]
    GMAIL["Branded HTML Alerts (app/GmailService.gs)"]
  end

  AND & IOS & WEB --> AUTH
  AND & IOS & WEB --> NODE --> BRIDGE
  BRIDGE --> DRIVE --> SHEET --> GMAIL
```

> **Note:** Legacy `web/Index.html` (`google.script.run`) has been relocated to [`apps-script/Index.html`](./apps-script/Index.html) strictly as an internal Workspace fallback. The standalone web frontend under [`web/`](./web) communicates solely over HTTPS with `backend/`.

---

## Live Applications & Complete Tech Stack

### Deployed Endpoints
- **Web App + Serverless REST API (Vercel `dreamssync/web`):** `https://websnapnpay.vercel.app/` (hosts both `web/dist` UI and `/api/*` via `web/api/index.mjs`)
- **Web App (Cloudflare Workers Assets):** `https://snapnpay-web.vishwajeetsrk.workers.dev/` (calls `https://websnapnpay.vercel.app/api/*`)

### Authentication & Identity (Firebase + Google)
SnapNPay uses **both Firebase Authentication and Google OAuth 2.0 together**:
1. **Sign-In:** Users sign in with **Email + Password** (or **Continue with Google**) via **Firebase Authentication** (and Google Play Services / Google OAuth 2.0 client IDs).
2. **Backend Verification:** Clients send the signed **Firebase ID Token** (`RS256`) or **Google ID Token** to `POST /api/auth/login`. The backend verifies the signature, issuer, expiry, email verification, and domain allowlist, then checks `SnapNPay_Users` (`Active = TRUE`, assigned `Role`).
3. **Session Security:** The backend issues an HS256 **SnapNPay JWT** stored inside Android Keystore / iOS Keychain (`react-native-keychain`) on mobile and `sessionStorage` on the web.

### Database & Storage Architecture
| Data Type | Storage Technology | Access Pattern |
| :--- | :--- | :--- |
| **Financial Records, Users, Lists, Audit, Rules** | **Google Sheets** (`SnapNPay_Users`, `SnapNPay_Registry`, `SnapNPay_Audit`, `SnapNPay_Lists`, `SnapNPay_Config`, employee tabs) | Server-side only via HMAC-SHA256 Apps Script Bridge (`LockService` + read-back verification) |
| **Receipts & Payment Proofs** | **Google Drive** (per-employee folders) | Backend magic-byte/size validation → Bridge upload → canonical URL verification |
| **Mobile Offline Drafts & Sync Queue** | **On-Device SQLite** (`react-native-sqlite-storage`) | Stores 13-stage drafts, pending receipts/payloads, and cached bootstrap config offline; auto-syncs via `NetInfo` |
| **Mobile Session Tokens** | **Android Keystore / iOS Keychain** (`react-native-keychain`) | Hardware-backed credential storage (`allowBackup=false`) |
| **Web Draft Cache** | Browser `localStorage` & `sessionStorage` | Autosaves draft expenses and holds session JWT in tab memory |

### Full Technology Stack
| Layer | Stack |
| :--- | :--- |
| **Android & iOS Mobile (`v2.1.7` / Build `19`)** | Bare React Native `0.76.9`, TypeScript `5.6`, React Navigation (`@react-navigation/native`, `native-stack`, `bottom-tabs`), TanStack Query `v5`, Zod, `react-native-vector-icons`, `react-native-svg`, `react-native-image-crop-picker` (Deep Blue crop/rotate/compress), `@react-native-documents/picker`, `react-native-fs` |
| **Firebase Mobile SDKs** | `@react-native-firebase/app`, `@react-native-firebase/auth`, `@react-native-firebase/messaging` (FCM), `@react-native-google-signin/google-signin` |
| **Web Application (`web/` `v2.1.7`)** | React `18`, TypeScript `5.7`, Vite `6`, Firebase Web SDK `v11`, Zod, `lucide-react`, deployed to **Vercel** (`websnapnpay.vercel.app`) & **Cloudflare Workers Static Assets** (`snapnpay-web.vishwajeetsrk.workers.dev`) |
| **Backend API (`backend/` + `web/api/index.mjs`)** | Node.js HTTP API (TypeScript), `firebase-admin` SDK + Google public x509/OIDC verification, Zod validation, per-IP rate limiting, HMAC-SHA256 bridge client (`45s` bridge timeout + `30s` health cache), Admin-Only AI Operations Orchestrator, Deep Vision OCR (`Gemini`/`Claude`/`OpenAI`/`OpenRouter`), Smart Deduplication, SHA-256 Bill Hash Guard, Real-Time Profile/Avatar Sync & AES-256-GCM BYOK Vault |
| **Google Workspace Layer** | Google Apps Script V8 (`app/*.gs`, `apps-script/bridge.gs` executed as `USER_DEPLOYING`), SpreadsheetApp zero-overwrite writer (`SAFE_WRITE_BLOCKED`), DriveApp (`Bill`/`GPay`/`Comment` prefixed verification), GmailService HTML templates, optional Gemini / OCR.space async extraction |

---

## How to Run Each Platform

### 1. Run Backend API (`backend/`)
```powershell
cd backend
copy .env.example .env
npm install
npm run dev       # Port 4000 (development)
npm run verify    # TypeScript check + automated API/auth/RBAC tests
```

### 2. Run Standalone Web App (`web/`)
```powershell
cd web
copy .env.example .env
npm install
npm run dev       # Vite dev server on http://localhost:5173
npm run verify    # TypeScript check + Vite build + tests
```

### 3. Run Android App (`mobile/` — Bare React Native CLI)
```powershell
cd mobile
copy .env.example .env
npm install
# Ensure mobile/google-services.json -> mobile/android/app/google-services.json
adb reverse tcp:4000 tcp:4000   # Forward local backend to emulator/USB phone
npm run android
```

### 4. Run iOS App (`mobile/` — macOS + Xcode)
```bash
cd mobile/ios && pod install && cd ../..
npm --prefix mobile run ios
```

---

## Sync & Propagation Flows

- **How Authentication Works:** Clients sign in via Firebase Authentication (`Email/Password` with required email verification, or `Google Sign-In`), send the Firebase/Google ID token to `POST /api/auth/login`, and receive a SnapNPay session JWT validated against `SnapNPay_Users`, `Active`, `Role`, and `ALLOWED_DOMAINS`. Mobile stores JWTs encrypted inside OS Keystore/Keychain via `react-native-keychain`.
- **How Offline Sync Works:** Mobile drafts (all 13 stages) and offline submissions (including up to 5 bill files + 1 proof photo) persist in local SQLite (`mobile/src/db/sqlite.ts`). `@react-native-community/netinfo` triggers automatic upload & idempotent `POST /api/records` (`clientRequestId`) when connectivity returns.
- **How Sheets & Drive Sync Work:** Web (`50s` request timeout) and Mobile (`50s` upload/submit timeout + local SQLite queue) send attachments (`BILL` up to 5, `GPAY` up to 1, `COMMENT` photo up to 1) validated for extension, MIME type, binary magic bytes, and size on the Node API. The backend dispatches signed HMAC-SHA256 requests (`45s` timeout) to `apps-script/bridge.gs`, which stores files (`Bill`/`GPay`/`Comment` prefixes) inside employee Drive folders, verifies `driveFileId` + accessibility, acquires `LockService`, checks header mappings, protects summary/formula rows (`SAFE_WRITE_BLOCKED`), writes cell values/RichText links/notes (handling leading escape quotes cleanly), and performs read-back verification before marking `SYNCED`.
- **How Admin AI Operations Center Works (Web Only):** Authorized `ADMIN` users access the **AI Operations Center** on the **SnapNPay Web Portal** ([`web/src/components/AiOperationsView.tsx`](./web/src/components/AiOperationsView.tsx)) to inspect workbook/tab structure, trace reimbursement IDs across Registry + Drive + Sheet, run health/formula diagnostics, ask architecture/operations questions via encrypted BYOK LLM providers (Claude, OpenAI, Gemini, OpenRouter), and approve/reject previewed non-formula repair patches under 4-tier RBAC and full audit logging. Admin & AI Operations screens were **removed from Android & iOS** to keep the mobile apps fast, lightweight, and secure.
- **How Admin Changes Propagate (No App Reinstall):** Every dropdown option edit, user role change, or organization rule update bumps `configVersion` on the server and dispatches an FCM `CONFIG_UPDATED` push. Mobile checks `/api/config/version` on foreground resume and every 90 seconds (down from 22s unconditional polling). Native code updates require a new release APK/IPA build.

---

## First-Time Admin Setup Guide (Google Sheets, Google Drive & Users)

> **Full Handover & Multi-Platform Setup Guide:** See [`docs/SETUP_AND_HANDOVER_GUIDE.md`](./docs/SETUP_AND_HANDOVER_GUIDE.md) for complete step-by-step instructions covering Google Sheets, Drive, Apps Script, Firebase Auth, Supabase Postgres, Vercel, Android/iOS, User & Admin flows, and copy-paste prompts.

Follow these steps once when setting up SnapNPay for a new organization or workspace:

1. **Create the Master Google Sheet**
   - Create one Google Sheet (e.g., `Advance & Reimbursements`).
   - Add one tab per employee (e.g., `Vishwajeet`, `Liya`, `Deepthi`) matching the standard headers: `Date`, `Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Expense Details`, `Bills`, `Amount (INR)`, `Total Expense Claim Amount (INR)`, `Comments`, `Project/Admin`, plus Finance reconciliation columns (`L:O`) and Summary formulas (`Q:S`).
   - Never put sensitive keys or credentials inside spreadsheet cells.
2. **Create the Google Drive Root Folder**
   - Create a root folder in Google Drive (e.g., `SnapNPay Bills`).
   - Inside it, create one subfolder per employee (or let Admin click auto-create inside **Web Admin → Users**).
   - Copy each folder's ID from its URL (`https://drive.google.com/drive/folders/<FOLDER_ID>`).
3. **Deploy the Apps Script Bridge (`USER_DEPLOYING`)**
   - Paste `app/*.gs` and `apps-script/bridge.gs` into the bound/standalone Apps Script project and run `setupSnapNPay()` once from the editor to create support tabs (`SnapNPay_Users`, `SnapNPay_Registry`, `SnapNPay_Lists`, `SnapNPay_Audit`, `SnapNPay_Notes`, `SnapNPay_Config`, `SnapNPay_Organization`).
   - Set Script Properties: `SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `BRIDGE_SHARED_SECRET` (strong 32+ char random secret), `ENVIRONMENT=PRODUCTION`.
   - Deploy as **Web App** with `Execute as: Me (USER_DEPLOYING)` and `Who has access: Anyone` (authentication is enforced strictly via HMAC-SHA256 + 5-minute replay window).
4. **Configure Backend & Web Portal Environment Variables**
   - Set `DB_DRIVER=apps_script`, `APPS_SCRIPT_BRIDGE_URL`, `BRIDGE_SHARED_SECRET` (matching Apps Script), `JWT_SECRET` (32+ chars), `ALLOWED_DOMAINS`, `CORS_ALLOWED_ORIGINS`, and Firebase project/Admin credentials on Vercel/Cloud Run.
   - Do **not** commit `.env`, service account JSON, or API keys to GitHub.
5. **Add Your First Users (Web Admin → Users)**
   - Open `https://websnapnpay.vercel.app/` signed in as the initial `ADMIN`.
   - Go to **Admin → Users → Add / Edit User**.
   - Enter `Work Email`, `Full Name`, `Role` (`EMPLOYEE`, `FINANCE`, `MANAGER`, `VIEWER`, or `ADMIN`), `Sheet Tab Name`, `Bills Drive Folder ID` (`DriveFolderId`), and `GPay / Notes Folder ID` (`NotesFolderId`), then click **Save User** (see [`docs/admin-guide.md`](./docs/admin-guide.md) for the v4 DriveMapped 2026-12-19 folder IDs).
   - Go to **Admin → Dropdown Lists** to confirm/add allowed values for `Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, and `Project/Admin`.
6. **Verify & Onboard Staff**
   - Click **Admin → System Health → Run Health Check** and confirm Spreadsheet, Drive, Gmail, Users, Dropdowns, Templates, and Security are green.
   - Share the Web URL (`https://websnapnpay.vercel.app/`) or Android APK with employees — they sign in with their authorized work email (Google Sign-In or verified Email/Password), and their identity/tab/Drive folder resolve automatically.

---

## User Flow & Admin Flow

### Employee Flow (Web, Android & iOS)

```mermaid
flowchart LR
  A["Sign In (Work Email / Google)"] --> B["Home Dashboard (Cached Instant Load)"]
  B --> C["New Expense (10 Fields Only)"]
  C --> D["Attach 1–5 Bills (JPG/PNG/WebP/PDF)"]
  D --> E["Review & Submit Expense"]
  E --> F{"Online?"}
  F -- "Yes" --> G["Upload Bills to Drive ([ID]-B1..B5)"]
  G --> H["Locked Sheet Write + Read-Back Verify"]
  H --> I["Employee-Only Confirmation + View Sheet/Receipt"]
  F -- "No" --> J["Saved Offline (SQLite Queue)"]
  J --> K["Auto-Sync When Back Online"]
```

- **Exact 10 user-entered fields:** `Date`, `Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Expense Details`, `Bills` (max 5: 10 MB images / 15 MB PDFs), `Amount (INR)`, `Comments`, `Project/Admin`.
- `ID`, `Name`, `Email`, `Sheet Tab`, `Drive Folder`, `Submitted At`, and `Status` are assigned automatically by the server from `SnapNPay_Users` (employees cannot spoof another user's identity or destination).

### Admin Flow (Web Portal Only)

```mermaid
flowchart TD
  A["Admin Sign In (https://websnapnpay.vercel.app/)"] --> B["Admin Center (Lazy-Loaded Web Chunk)"]
  B --> C["Users: Add / Edit / Deactivate / Reset"]
  B --> D["Dropdown Lists: Add / Reorder / Guarded Delete"]
  B --> E["Org & Rules + Email Designer"]
  B --> F["All Entries: AI Check, Duplicate Scan & Excel Sync"]
  B --> G["System Health: Diagnostics & Safe Sheet Repair"]
  B --> H["AI Operations Center (BYOK Vault + Approvals)"]
```

---

## Performance Optimization & Fast Google Sheets / Drive Uploads

### Heavy / Unnecessary Things Audited & Cleaned Up
- **Removed Admin & AI Ops from Mobile (~136.5 KB source removed):** Deleted `AdminScreens.tsx`, `AiOperationsMobilePanels.tsx`, `AiOperationsScreen.tsx`, `aiOpsClient.ts`, `AdminHub` bottom tab, all 9 admin stack screens, and 18 `admin*` API methods from Android/iOS.
- **Reduced Mobile Polling by ~75%:** Changed `RootNavigator.tsx` foreground timer from unconditional 22s invalidation of 4 queries to a lightweight 90s `/api/config/version` check (refreshing lists on resume, FCM push, or pull-to-refresh).
- **Code-Split Web Admin Bundle:** Wrapped `AdminConsole` in `React.lazy()` + `<Suspense>` in `web/src/App.tsx` so employees no longer download the Admin + AI Operations bundle (`@assistant-ui/*`, `react-icons`, `framer-motion`) on initial load.
- **Additional Web Optimization Recommendations:**
  - Consolidate duplicate animation packages in `web/package.json` (`framer-motion` + `motion` are both installed).
  - Consolidate icon libraries (`lucide-react` + `react-icons` are both installed) to trim JS bundle size.
  - Keep historical financial years archived via `Admin → Organization & Rules` so employee tabs stay lean (fewer rows = faster `getRange()` and `LockService` writes).

### Making Google Sheets & Google Drive Uploads Faster
- **Compress photos on device** (`1200px` max, `0.72` JPEG quality on mobile — already enabled) before base64 upload; a 300 KB image uploads ~10× faster than a 5 MB raw photo.
- **Upload bills before acquiring Sheet lock** (`Upload -> Verify Drive ID -> Lock -> Append Row -> Read-Back -> Unlock`) so concurrent users never block each other during file uploads.
- **Avoid heavy volatile formulas** (`INDIRECT`, `OFFSET`, full-column `ARRAYFORMULA` across 10,000 empty rows) inside employee tabs; use bounded ranges like `SUM(I4:I500)`.
- **Use `STORAGE_DRIVER=postgres` on a persistent Node host** (Cloud Run / Railway) if you later outgrow Apps Script cold starts (which typically add 1–3s on first call).

### Recommended AppSheet Sync & Integration Settings

If you also connect the same Google Sheet to **AppSheet**, use these settings:

| Setting | Recommended | Why |
| :--- | :--- | :--- |
| **Server caching** | **ON** (only for read-only lookup tabs) | Speeds up large dropdown/reference tables; never rely on it for live claims. |
| **Delta sync** | **OFF** if using external/cross-sheet formulas | Delta sync can skip formula updates when only referenced cells change. Safe **ON** only for simple raw tables. |
| **Quick sync** | **OFF** if using external formulas / virtual columns | Same caveat as Delta sync; also requires all users to run the same app version. |
| **Sync on start** | **ON** | Ensures users immediately see latest dropdowns and status updates when opening the app. |
| **Delayed sync** | **OFF** (unless field staff have poor connectivity) | Keeping Delayed sync OFF sends claims immediately instead of leaving them unsubmitted until a manual tap. |
| **Automatic updates** | **ON** | Automatically pushes edits and pulls background updates roughly every 30 minutes. |
| **The app can start when offline** | **ON** | Lets staff in low-signal areas open the app and capture receipts safely. |
| **Store content for offline use** | **OFF** (unless needed offline) | Downloading all images/PDFs wastes mobile storage and slows initial sync dramatically. |
| **Cloud Services API / Application Access Keys** | **Disable if unused; rotate immediately if exposed** | Never paste AppSheet App IDs or Application Access Keys into chat, docs, or GitHub. If a key was ever shared in plaintext, revoke & regenerate it in AppSheet immediately. |

---

---

## Frontend AI Operations UI & Responsive Architecture

This UI/UX layer uses existing backend and Apps Script endpoints with **zero backend or schema changes**:

- **Component Directory & Path Alias (`/components/ui` -> `web/src/components/ui`):** `web/tsconfig.json` and `web/vite.config.ts` map `@/*` to `web/src/*` alongside Tailwind CSS v4 (`@tailwindcss/vite`) and `lucide-react` icons without altering the rest of the repository layout.
- **Web AI Components:**
  - [`web/src/components/ui/ai-agent-input.tsx`](./web/src/components/ui/ai-agent-input.tsx) & [`PromptInput.module.css`](./web/src/components/ui/ai-agent-input-utils/PromptInput.module.css) — Frosted-glass conversational composer with `/` quick skill pills, text/CSV/JSON attachment support, model switcher (`Claude`, `Gemini`, `OpenAI`, `OpenRouter` SVG icons), keyboard shortcuts, and explicit unavailable state for prompt enhancement until a dedicated backend enhance route is added.
  - [`web/src/components/ui/tool-calls-section.tsx`](./web/src/components/ui/tool-calls-section.tsx) & [`tool-calls-section-utils/`](./web/src/components/ui/tool-calls-section-utils/tool-icons.tsx) — Collapsible `"Used N checks"` timeline showing Google Sheets, Google Drive, Apps Script, Gmail, OCR, and server checks with secret redaction and clear status pills (`Complete`, `Warning`, `Failed`, `Waiting`, `Requires approval`).
  - [`web/src/components/AiOperationsView.tsx`](./web/src/components/AiOperationsView.tsx) & [`AiOperationsPanels.tsx`](./web/src/components/AiOperationsPanels.tsx) — ChatGPT/Claude-inspired desktop two-column AI workspace (collapsible **Live Operation** panel) paired with non-technical cards for **Errors**, **Repairs**, **Providers**, **Permissions** (grouped accordions + Hard Security Rules), **Usage** (provider bar chart), **Activity & System Check** timeline, and **SnapNPay Knowledge** (**Memory**).
- **Responsive & Mobile-First Behavior:**
  - Web tables in **Admin Control Center** ([`AdminViews.tsx`](./web/src/components/AdminViews.tsx)) and **AI Errors** switch to single-column touch-friendly cards below `768px` (`44px` minimum touch targets, zero horizontal overflow).
  - **Mobile Apps (Android & iOS) are Employee-Only:** All Admin, Finance, User Management, Dropdown, Rule, and AI Operations features live exclusively on the Web Portal (`https://websnapnpay.vercel.app/`). Admins using the mobile app see a direct link in **Profile → Admin Center (Web Only)**.

---

## Release Builds & Deployment

### Build Standalone Release Android APK (Zero Metro Dependency)
```powershell
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
.\mobile\android\gradlew.bat -p mobile\android assembleRelease
# Output: mobile/android/app/build/outputs/apk/release/app-release.apk (v3.4.4)
```

### iOS App Installation & Usage Guide (Fast, Scalable, Integrated)

The SnapNPay mobile codebase under [`mobile/`](./mobile) is built as a **cross-platform unified Bare React Native 0.76 application** for both **Android & iOS**.

#### Option A: Running on Local iOS Simulator (macOS)
1. **Prerequisites:** macOS with Xcode 15+, Node.js 22+, and CocoaPods installed (`sudo gem install cocoapods`).
2. **Install iOS Native Dependencies:**
   ```bash
   cd mobile
   pod install --project-directory=ios
   ```
3. **Launch on iOS Simulator:**
   ```bash
   npm run ios
   # Or target a specific iOS device simulator:
   npx react-native run-ios --simulator="iPhone 16 Pro"
   ```

#### Option B: Installing on Physical iPhone (Xcode / TestFlight / Ad-Hoc)
1. **Open Xcode Workspace:**
   Open `mobile/ios/SnapNPay.xcworkspace` in Xcode (never open `.xcodeproj`).
2. **Configure Team Signing:**
   Select **SnapNPay** target → **Signing & Capabilities** → select your Apple Developer Account / Team.
3. **Install & Run on iPhone:**
   Connect your iPhone via USB, trust the computer, select your iPhone in Xcode's top target dropdown, and press **Run (⌘R)**.
4. **TestFlight / App Store Distribution:**
   In Xcode, select **Product → Archive**, click **Distribute App → TestFlight / App Store Connect** to publish the app to your organization's iPhone users.

> Automated cloud iOS builds also run on macOS via [`.github/workflows/ci-and-ios.yml`](./.github/workflows/ci-and-ios.yml) (no local Mac required for Windows development).

### Deploy Standalone Web App + API (`web/`) + Apps Script
- **Google Apps Script Bridge:** `npx clasp push --force` then update the pinned deployment ID via `npx clasp deploy -i AKfycby4Y1V2uNsHpbZj0_6Rv5Bfi0UfqefAbeG1TYpKlFCdWirxvluQl6Y2iDP8u5VNXWPMUg -d "v3.4.4 (@104) New tab Drive links, employee-only confirmations, pre-approval edits, Saturday Raised-on sum"`
- **Vercel (`dreamssync/web` -> `https://websnapnpay.vercel.app/`):** Uses `rootDirectory: "web"` to deploy **both** `web/dist` (Vite React SPA) and `/api/*` (`web/api/index.mjs`, bundled from `backend/src/app.ts` via `npm --prefix web run build:api`). Configure secrets (`JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_*`, `APPS_SCRIPT_BRIDGE_URL`, `GOOGLE_CLIENT_ID`, `CORS_ALLOWED_ORIGINS`, `AI_VAULT_MASTER_KEY`) and `VITE_*` public variables in Vercel Environment Variables.
- **Cloudflare Workers Static Assets (`https://snapnpay-web.vishwajeetsrk.workers.dev/`):**
  ```powershell
  npm --prefix web run build
  Push-Location web; npx wrangler deploy; Pop-Location
  ```

---

## Credentials & Git Safety

| Credential | Where Stored | Client Safe? | Commit to Git? |
| :--- | :--- | :--- | :--- |
| `SNAPNPAY_API_URL`, `VITE_API_URL`, Firebase Web public config, Google Web/iOS Client IDs | `mobile/.env`, `web/.env` | Yes | Never commit `.env` |
| `JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`, `OCR_SPACE_API_KEY` | Vercel / API Host Env & Apps Script Script Properties | **NEVER** | **NEVER** |
| Release Keystores (`*.jks`), `google-services.json`, `GoogleService-Info.plist`, service-account JSONs | Local secure build environment only | N/A | **NEVER** (`.gitignore` protected) |

---

## Production Security Review

SnapNPay uses server-side authorization and does not trust client role values.

- `ADMIN` is the only role with access to the Admin Center in Web and Android navigation.
- `FINANCE`, `MANAGER`, and `EMPLOYEE` roles receive only the screens and API operations authorized for their role.
- `VIEWER` is read-only.
- Protected API routes require a valid SnapNPay JWT or verified Firebase/Google identity.
- Production startup fails closed when Firebase Admin, JWT, HMAC, domain allowlist, or required Apps Script configuration is missing.
- Authorization-sensitive Apps Script user lookups are not reused from a stale role cache.
- HMAC authentication remains mandatory for the Apps Script bridge.
- Uploads are validated for size, MIME type, and binary magic bytes.
- Google Drive files are kept private unless existing product configuration explicitly grants an alternate access model.
- **Backend CORS & Security Headers Hardening:** `backend/src/app.ts` now enforces an explicit CORS allowlist (`https://websnapnpay.vercel.app`, `https://snapnpay-web.vishwajeetsrk.workers.dev`, plus `CORS_ALLOWED_ORIGINS` and `localhost` only in `DEV`) instead of reflecting arbitrary `Origin` headers, and adds `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security` (in `PRODUCTION`).
- Google Sheet writes use locking and read-back verification.
- Duplicate submissions use stable `clientRequestId` values.
- Secrets are never returned to clients or included in mobile/web code.
- If an external integration key (e.g., AppSheet Application Access Key) is ever pasted into chat or logs, revoke and regenerate it immediately in the provider console.

Before any production launch, live verification is still required for Firebase Admin revocation, Apps Script deployment/HMAC parity, Google Sheet and Drive permissions, Gemini quotas, and Vercel environment parity.

---

## Platform Release & Verification Matrix (`v3.4.4`)

| Layer | Build / Test Verification | Deployment / Notes |
| :--- | :--- | :--- |
| **Apps Script (`app/*.gs`, `apps-script/bridge.gs`)** | Syntax check + automated tests (`npm run verify`) | Deployed as `USER_DEPLOYING` Web App bridge + Sheets + Drive + Gmail (`x-goog-api-key`, Excel row-deletion sync + shifted-row healing, `getDriveFilePreview`, `aiReadBillForOcr`/`aiApplyOcrCheck`) |
| **Backend API (`backend/` + `web/api/index.mjs`)** | `tsc --noEmit` + test suites (`npm --prefix backend run verify`) | Bundled via `esbuild` into `web/api/index.mjs`; multi-provider Vision OCR, deterministic INR sums, authenticated `GET /api/documents/file/:fileId` Drive preview proxy & 5s / `?refresh=1` Sheet deletion cache |
| **Web Portal (`web/`)** | `tsc --noEmit` + `vite build` + 2 test suites (`npm --prefix web run verify`) | Live on `https://websnapnpay.vercel.app/` & `https://snapnpay-web.vishwajeetsrk.workers.dev/`; authenticated Receipt/Proof/Comment-Photo thumbnails & zoom lightbox, SVG provider logos, live model catalog & batch `AI Check Pending` |
| **Android App (`mobile/`)** | `tsc --noEmit` + test suites + Gradle `assembleRelease` | Employee-only standalone `app-release.apk` (admin/AI ops removed for speed, 4 bottom tabs + top-right Profile, 90s smart config check, zero Metro runtime dependency, authenticated bill previews) |
| **iOS App (`mobile/ios/`)** | Updated `project.yml` (`iOS 16.0`, `v3.4.14`), `Info.plist` (`GIDClientID`, export compliance), runtime `/api/auth/config` Google OAuth fallback | Builds both Simulator `.app` and physical-device `SnapNPay-iOS-Device-Unsigned-IPA` via [`.github/workflows/ci-and-ios.yml`](./.github/workflows/ci-and-ios.yml); see [`docs/IOS_INSTALL_AND_USE_GUIDE.md`](./docs/IOS_INSTALL_AND_USE_GUIDE.md) |
| **Admin AI Operations Center (Web Only)** | Verified in backend `aiOps.test.ts` & Apps Script Test 60 | Role-locked to `ADMIN`; lazy-loaded web chunk; BYOK keys AES-256-GCM encrypted; `SAFE_WRITE_BLOCKED` on totals/formulas |

Detailed improvement, upgrade, and PRD requirements are maintained in [`docs/PRODUCT_ROADMAP_PRD.md`](./docs/PRODUCT_ROADMAP_PRD.md).

---

## Documentation Index

- [`ADMIN_GUIDE.md`](./ADMIN_GUIDE.md) — Simple step-by-step Administrator Guide (Users, Passwords, Dropdown Lists, Sheets, Drive, Emails, System Health)
- [`USER_GUIDE.md`](./USER_GUIDE.md) — Employee Step-by-Step Guide (Sign-in, 11-step Expense Submission, Bills, Edits, Statuses)
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — Multi-platform system boundaries & trust model
- [`docs/MOBILE_SETUP.md`](./docs/MOBILE_SETUP.md) — Bare React Native CLI Android & iOS setup & release builds
- [`docs/IOS_INSTALL_AND_USE_GUIDE.md`](./docs/IOS_INSTALL_AND_USE_GUIDE.md) — Step-by-step iOS installation from Windows (Sideloadly/AltStore IPA) or Mac (TestFlight), iPhone usage & `xtool` explanation
- [`docs/WEB_SETUP.md`](./docs/WEB_SETUP.md) — Independent React + Vite web portal setup
- [`docs/BACKEND_SETUP.md`](./docs/BACKEND_SETUP.md) — Node.js API & Firebase Admin configuration
- [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) — Separate Backend Vercel + Cloudflare Web + Apps Script deployment
- [`docs/OFFLINE_SYNC.md`](./docs/OFFLINE_SYNC.md) — SQLite offline queue, attachments & `clientRequestId` idempotency
- [`docs/SECURITY.md`](./docs/SECURITY.md) — Token storage, RBAC, upload magic-bytes & Sheet write guards
- [`docs/MIGRATION_FROM_EXPO.md`](./docs/MIGRATION_FROM_EXPO.md) — Removed Expo packages vs Bare Native modules
- [`docs/TROUBLESHOOTING.md`](./docs/TROUBLESHOOTING.md) — Android, OAuth SHA-1, & Bridge diagnostics
- [`docs/PRODUCTION_CHECKLIST.md`](./docs/PRODUCTION_CHECKLIST.md) — Release verification sign-off checklist
- [`docs/PRODUCT_ROADMAP_PRD.md`](./docs/PRODUCT_ROADMAP_PRD.md) — Product requirements, upgrade plan, security gates, and launch phases
- [`docs/AI_AGENT_ARCHITECTURE.md`](./docs/AI_AGENT_ARCHITECTURE.md) — Admin-only AI Operations Center architecture & 4-level safety model
- [`docs/AI_AGENT_SECURITY.md`](./docs/AI_AGENT_SECURITY.md) — AES-256-GCM BYOK Secret Vault, RBAC, prompt-injection defense & `SAFE_WRITE_BLOCKED`
- [`docs/AI_AGENT_TOOLS.md`](./docs/AI_AGENT_TOOLS.md) — Scoped Workspace, Excel/Sheet Master, Drive, Trace, and Approval tool registry
- [`docs/AI_AGENT_RUNBOOK.md`](./docs/AI_AGENT_RUNBOOK.md) — Operational error diagnosis & recovery runbook

<div align="center">
  <img src="./assets/brand/guardians-logo.png" alt="Guardians of Dreams" width="42"><br>
  <strong>Guardians of Dreams</strong> • <a href="https://godreams.org/">godreams.org</a> • <a href="https://godreams.org/about/">About</a> • <a href="https://godreams.org/privacypolicy">Privacy Policy</a> • <a href="https://godreams.org/termsandconditions">Terms &amp; Conditions</a><br>
  <sub>Built with <a href="./LICENSE">MIT License</a> • Brand palette: <code>#142847</code> / <code>#FDBF08</code> / <code>#FEF9C3</code> / <code>#FFFCF8</code></sub>
</div>
