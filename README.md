<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-dark.svg">
  <img alt="SnapNPay — Guardians of Dreams" src="./assets/brand/logo-light.svg" width="520" height="137">
</picture>

<p>
  <strong>Lived experience. Leading the future.</strong><br>
  Zero-overwrite expense &amp; reimbursement platform across <strong>Google Workspace</strong> (Apps Script, Sheets, Drive, Gmail), <strong>Node.js/TypeScript API</strong>, and <strong>Android &amp; iOS Mobile Apps</strong>.
</p>

<p>
  <a href="https://github.com/Vishwajeetsrk/SnapNPay/releases/tag/v1.0.1"><img src="https://img.shields.io/badge/Release-v1.0.1-347A3D?style=for-the-badge&logo=github" alt="Release v1.0.1"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-245F30?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Google_Apps_Script-V8_Web_Portal-34A853?style=for-the-badge&logo=google&logoColor=white" alt="Google Apps Script V8">
  <img src="https://img.shields.io/badge/Expo_SDK_52-Android_%26_iOS-174422?style=for-the-badge&logo=expo&logoColor=white" alt="Expo React Native">
  <img src="https://img.shields.io/badge/Node.js_26.x-TypeScript_API-245F30?style=for-the-badge&logo=typescript&logoColor=white" alt="Node.js 26.x TypeScript Backend">
  <img src="https://img.shields.io/badge/Verified_Tests-52%2F52_Passing-2E7D32?style=for-the-badge&logo=checkmarx&logoColor=white" alt="Tests Passing">
</p>

<p>
  <a href="#how-it-works">How It Works</a> •
  <a href="#platforms-web-android--ios">Web, Android &amp; iOS</a> •
  <a href="#features--admin-controls">Features &amp; Admin Controls</a> •
  <a href="#free-ai-receipt-verification">Free AI OCR</a> •
  <a href="#quick-start--usage">Quick Start</a> •
  <a href="#complete-documentation-index">Docs</a> •
  <a href="#future-upgrade-plan">Roadmap</a>
</p>

</div>

---

## Overview

**SnapNPay** eliminates manual reimbursement copy-pasting, broken spreadsheets, and lost receipt links for non-profits and Google Workspace teams. Employees upload bills once via the **Web Portal**, **Android app**, or **iOS app**, and SnapNPay atomically stores files in Google Drive, writes validated rows safely into individual Google Sheets tabs without touching finance formulas or summary totals, sends branded HTML email receipts, and gives Administrators 1-click duplicate repair, free AI receipt verification, and annual archive controls.

> **Security & Privacy Guarantee:** This public repository contains **zero personal user details, API keys, OAuth client IDs, spreadsheet IDs, or Drive folder IDs**. Runtime secrets live strictly inside Google Apps Script **Script Properties** and gitignored `.env` files.

---

## How It Works

```mermaid
flowchart LR
  subgraph Clients["1. Clients (Web & Mobile)"]
    WEB["Google Workspace Web Portal\n(web/Index.html)"]
    AND["Android App\n(Expo SDK 52 + Google Sign-In)"]
    IOS["iOS App\n(Expo SDK 52 + Google Sign-In)"]
  end

  subgraph Security["2. Auth & Bridge Layer"]
    GAUTH["Workspace Auth Guard\n(app/Auth.gs)"]
    API["Node.js + TypeScript REST API\n(backend/src/app.ts)"]
    BRIDGE["HMAC-SHA256 Signed Bridge\n(apps-script/bridge.gs)"]
  end

  subgraph Core["3. Google Workspace Engine"]
    DRIVE["Google Drive\nEmployee Bill Folders"]
    SHEET["Zero-Overwrite Writer\n(app/SheetWriter.gs + SheetService.gs)"]
    REG["SnapNPay_Registry & Audit\n+ Annual Archive"]
    AI["Optional AI Receipt Check\nGemini Free / OCR.space / Webhook"]
    MAIL["Branded HTML Gmail Alerts\n(app/GmailService.gs)"]
  end

  WEB --> GAUTH --> DRIVE
  AND & IOS --> API --> BRIDGE --> DRIVE
  DRIVE --> SHEET --> REG
  AI -. "Manual Fast Submit or Async Check" .-> REG
  REG --> MAIL
```

### Step-by-Step Submission Lifecycle
1. **Identity & Domain Verification (`app/Auth.gs`, `backend/src/middleware/auth.ts`)**: Verifies signed-in Google Workspace identity against `ALLOWED_DOMAIN` and `SnapNPay_Users`; ignores spoofed client IDs/sheet tabs/folders.
2. **Client Optimization & Magic-Byte Validation (`web/Index.html`, `app/Validation.gs`)**: Compresses oversized camera photos cleanly (`> 350 KB` -> max `1600 px`, `JPEG 0.85`), then validates real MIME magic bytes, size limits (`8 MB` default), and active dropdown rules.
3. **Google Drive Receipt Upload (`app/DriveService.gs`)**: Uploads up to 5 bills + optional `4. Comments` attachment into the employee's verified Drive folder and confirms accessibility (`open?id=...`).
4. **Zero-Overwrite Sheet Sync (`app/SheetWriter.gs`, `app/SheetService.gs`)**: Scans the employee's Excel/Google Sheet tab bottom-up, skips any finance/summary/footer rows (`INSERT_BEFORE`) and registry-claimed rows (`USE_BLANK`), resolves dropdown DataValidation cleanly, writes multi-run `RichTextValue` clickable links (`View Bill`, `View Attachment`), preserves finance-only formula columns, and reads back written cells to verify integrity.
5. **Registry Tracking & Branded Alerts (`app/GmailService.gs`)**: Records state in `SnapNPay_Registry` + `SnapNPay_Audit` under `LockService`, and emails branded HTML receipts (or detailed failure recovery instructions with clickable Sheet/Drive/Portal links) to both Employee and Admins.

---

## Platforms: Web, Android & iOS

| Platform | Runtime & Stack | Key Capabilities | Setup Guide |
| :--- | :--- | :--- | :--- |
| <img src="./assets/brand/icon.svg" width="18" height="18" align="absmiddle"> **Web Portal** | Google Apps Script V8 + HTML5/CSS/JS (`web/Index.html`) | Zero-install browser access with Workspace SSO, single-RPC submission, image compression, inline 1-click **Fix Automatically**, clickable Sheet/Drive chips, Admin Control Center | [USER_GUIDE.md](./USER_GUIDE.md) • [SETUP.md](./SETUP.md) |
| **Android App** | Expo SDK `52` + React Native `0.76.9` + `@react-native-google-signin/google-signin` | Native Google Sign-In, offline encrypted queue (`AsyncStorage` + `SecureStore`), camera/PDF picker, clickable Excel Sheet & Drive folder buttons, Admin duplicate repair | [mobile/](./mobile) • [SETUP_AND_DEPLOYMENT.md](./docs/mobile-architecture/SETUP_AND_DEPLOYMENT.md) |
| **iOS App** | Expo SDK `52` (`bundleIdentifier: org.godreams.snapnpay`) + EAS Build | Native Google Sign-In (`iosUrlScheme` injected dynamically via `mobile/app.config.js`), camera/photo library receipt capture, `ITSAppUsesNonExemptEncryption: false` configured for App Store/TestFlight | [INSTALLATION_AND_FOLDER_GUIDE.md](./INSTALLATION_AND_FOLDER_GUIDE.md) |
| **REST Backend** | Node.js `26.x` + TypeScript `5.7` + Zod `3.24` (`backend/`) | Rate limiting, Google ID token validation, RBAC, HMAC-SHA256 bridge client (`apps_script` driver), in-memory dev driver (`memory`), or PostgreSQL schema (`postgres`) | [backend/](./backend) • [SNAPNPAY_MOBILE_ARCHITECTURE.md](./docs/mobile-architecture/SNAPNPAY_MOBILE_ARCHITECTURE.md) |

---

## Features & Admin Controls

### Employee Experience
- **Guided 6-Section Claim Form**: Expense Info, Details, Multi-Bill Upload, **4. Comments (Your Extra Note + optional `[attached]` file)**, Cross-Check Summary, and Single-RPC Submit.
- **Direct Excel & Drive Access**: Header and card buttons open **Open My Excel / Sheet**, **Open My Drive Folder**, **View Bill**, and **View Attachment**.
- **Transparent Failure Recovery**: Failed entries retain uploaded bills safely in Drive, show exact error codes/guidance right on the card, and support 1-click **Retry** without creating duplicate rows or IDs.

### Admin Control Center
- **Branding & Multi-Format Logo Cropper**: Live custom primary/secondary colors, Guardians of Dreams fallback icon, SVG/PNG/JPG/WebP logo upload with interactive zoom/crop/cut modal, and contrast guardrails.
- **Entries, Web-vs-Excel Duplicate Check & 1-Click Auto-Fix**: Compares `SnapNPay_Registry` against actual Sheet row tags (`[SnapNPay RNP-...]`), flags `DUPLICATE_NOT_IN_ROW` conflicts, and lets Admins click **Fix Automatically** or **Fix & Re-sync Duplicates** to detach stale mappings and re-sync cleanly into free rows without touching settled finance rows.
- **Users, Tabs & Drive Folders**: Create/map employee tabs from templates, create Drive folders, run 1-click mapping diagnostics (`adminCheckMappings`).
- **System, Free AI API & Speed Controls**: Configure OCR mode (`MANUAL`, `GEMINI_FREE`, `OCR_SPACE_FREE`, `WEBHOOK`, `OFF`), store masked API keys securely in Script Properties, run **Test AI Connection**, or trigger asynchronous **`AI Check`** per row in **Entries & Audit**.
- **Annual Registry Archive**: Preview and safely archive completed `SYNCED` rows older than a financial-year cutoff into `SnapNPay_Registry_Archive` while keeping pending/failed rows active.
- **12-Category Health Check & Workbook Analyzer**: Instant `Run Health Check` for day-to-day checks and deep `Analyze Workbook` / dry-run safe repair when modifying spreadsheet templates.

---

## Free AI Receipt Verification

SnapNPay supports **zero-cost AI receipt checks** without blocking everyday submissions:

| Mode | Speed During Submit | Cost | Best For |
| :--- | :--- | :--- | :--- |
| **`MANUAL`** *(Recommended)* | **0 ms overhead** | Free | Fastest daily submissions; Admin clicks **`Verify`** or async **`AI Check`** later in **Entries & Audit** |
| **`GEMINI_FREE`** | Inline Gemini Vision API | Free Tier ([Google AI Studio](https://aistudio.google.com/apikey)) | Reads JPG/PNG/WebP **and PDF** receipts into strict JSON `{"amount", "confidence"}` |
| **`OCR_SPACE_FREE`** | Inline OCR.space API | Free Tier (25k/mo — [OCR.space](https://ocr.space/ocrapi)) | Extracts total currency amounts via OCR engine |
| **`WEBHOOK`** | Inline custom HTTPS | Custom | Custom self-hosted or enterprise OCR service |
| **`OFF`** | **0 ms overhead** | Free | Disbursements checked strictly manually inside Google Sheets |

> All AI API keys are stored exclusively in Google Apps Script **Script Properties** (`GEMINI_API_KEY`, `OCR_API_KEY`), masked as `SET (••••XXXX)` in the Admin UI, and **never committed to Git**.

---

## Tech Stack & Tools Used

| Layer | Technologies |
| :--- | :--- |
| **Apps Script Runtime** | Google Apps Script V8 (`SpreadsheetApp`, `DriveApp`, `MailApp`, `UrlFetchApp`, `LockService`, `CacheService`, `PropertiesService`) |
| **Web Portal UI** | Vanilla HTML5, CSS Design Tokens (`#347A3D`, `#245F30`, `#174422`, `#FFFCF8`, `#FF8A45`), `Manrope` + `DM Sans`, Canvas image compression & logo cropper |
| **REST API (`backend/`)** | Node.js `26.x`, TypeScript `^5.7.2`, Zod `^3.24.0`, native `node:http` & `node:crypto` HMAC-SHA256 |
| **Mobile (`mobile/`)** | Expo `~52.0.0`, React `18.3.1`, React Native `0.76.9`, `expo-router ~4.0.22`, `@tanstack/react-query ^5.62.0`, `@react-native-google-signin/google-signin ^17.0.0`, `react-hook-form ^7.54.0`, `zod ^3.24.0`, `expo-secure-store`, `expo-image-picker`, `expo-document-picker` |
| **Testing & CI Tooling** | Built-in Node test runner (`node --test`), Apps Script VM mock harness (`tests/gas_harness.js`), custom JS/HTML syntax validator (`scripts/check-syntax.js`), `@google/clasp`, EAS CLI |

---

## Quick Start & Usage

### 1. Verify Everything Locally (Root GAS + Backend + Mobile)
```powershell
# Google Apps Script syntax (23 files) + 46 end-to-end simulation tests
npm run verify

# Node/TypeScript backend build + 3 API/Auth/Env tests
npm --prefix backend run verify

# Expo Mobile TypeScript check + 2 Auth/OfflineQueue tests
npm --prefix mobile run typecheck
npm --prefix mobile test
```

### 2. Deploy the Google Workspace Web Portal & Bridge
1. Copy `.clasp.example.json` to `.clasp.json` (gitignored) and enter your Apps Script `scriptId`.
2. In Apps Script **Project Settings → Script Properties**, set `SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `ENVIRONMENT` (`DEV` / `STAGING` / `PRODUCTION`), and `BRIDGE_SHARED_SECRET`.
3. Push & deploy:
   ```powershell
   npx @google/clasp login
   npx @google/clasp push --force
   npx @google/clasp deploy -d "SnapNPay Web Portal"
   ```
4. Open the Web App URL with your Google Workspace Admin account and run `setupSnapNPay()` / **Admin Center** setup.

### 3. Run Backend & Mobile App (Android / iOS)
1. Copy `backend/.env.example` to `backend/.env` and `mobile/.env.example` to `mobile/.env` (both gitignored).
2. Start the backend API & Expo Metro bundler:
   ```powershell
   npm --prefix backend run dev
   npm --prefix mobile start
   ```
3. Build Android APK / AAB or iOS IPA via EAS (requires Expo account; iOS requires Apple Developer account):
   ```powershell
   cd mobile
   npx eas-cli build --platform android --profile preview
   npx eas-cli build --platform ios --profile production
   ```

---

## Complete Documentation Index

| Audience | Document | Contents |
| :--- | :--- | :--- |
| **Employees** | [USER_GUIDE.md](./USER_GUIDE.md) • [Quick Start](./docs/QUICK_START_USER.md) | Submitting bills, Comments + attachments, mismatch explanations, retrying errors |
| **Admins** | [ADMIN_GUIDE.md](./ADMIN_GUIDE.md) • [Quick Start](./docs/QUICK_START_ADMIN.md) | Managing branding, users, Sheet/Drive mappings, lists, email templates, AI keys, duplicate auto-fix, archive |
| **Setup & Ops** | [INSTALLATION_AND_FOLDER_GUIDE.md](./INSTALLATION_AND_FOLDER_GUIDE.md) • [SETUP.md](./SETUP.md) | Complete folder map, `.env` templates, Script Properties, Android/iOS EAS build steps |
| **Deploy & Handover** | [DEPLOYMENT.md](./DEPLOYMENT.md) • [COMPANY_HANDOVER.md](./COMPANY_HANDOVER.md) | DEV/STAGING/PROD isolation, `clasp` deployments, organization handover checklist |
| **Security & Audits** | [SECURITY.md](./SECURITY.md) • [TEST_PLAN.md](./TEST_PLAN.md) • [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) | Secret boundary rules, MIME verification, UAT checklist, common error recovery |
| **Mobile Architecture** | [SNAPNPAY_MOBILE_ARCHITECTURE.md](./docs/mobile-architecture/SNAPNPAY_MOBILE_ARCHITECTURE.md) • [Mobile Setup](./docs/mobile-architecture/SETUP_AND_DEPLOYMENT.md) | API contract, offline queue design, Google Sign-In & EAS setup |
| **Audits & Releases** | [docs/audit/08_RELEASE_READINESS.md](./docs/audit/08_RELEASE_READINESS.md) • [RELEASE_NOTES_v1.0.1.md](./RELEASE_NOTES_v1.0.1.md) • [CHANGELOG](./docs/CHANGELOG.md) | Hardening reports, test results (`51/51`), release history |

---

## Future Upgrade Plan

Built upon [docs/FUTURE_FEATURES_ROADMAP.md](./docs/FUTURE_FEATURES_ROADMAP.md) while keeping current releases strictly deterministic and auditable:

1. **Hosted PostgreSQL + Cloud Run / Railway Backend (`STORAGE_DRIVER=postgres`)**: Sub-50 ms mobile API reads/writes across any cellular/Wi-Fi network with scheduled Apps Script → Google Sheets background sync.
2. **Expo OTA Updates (`expo-updates`) & Store Releases**: Instant over-the-air JS bugfixes for installed Android APKs and iOS TestFlight / App Store builds configured dynamically via [`mobile/app.config.js`](./mobile/app.config.js).
3. **Finance Approval Queue & Payout Tracking**: Multi-stage status (`Submitted → Manager Approved → Finance Paid`), rejection with 1-click resubmit, and advance settlement ledgers.
4. **Automated Scheduled Backups & Duplicate Receipt Hash Guard**: Daily/weekly Drive workbook snapshots plus SHA-256 image hashing to catch accidental duplicate claim submissions before upload.
5. **Spend Analytics, Bulk User CSV Import & Multilingual Field UI**: Project/CCI monthly spend dashboards, CSV onboarding, Slack/Google Chat alerts, and assistive category suggestions *(strictly assistive — never autonomous financial approvals)*.

---

<div align="center">
  <img src="./assets/brand/guardians-logo.png" alt="Guardians of Dreams" width="42"><br>
  <strong>Guardians of Dreams</strong> • <a href="https://godreams.org/">godreams.org</a><br>
  <sub>Built with <a href="./LICENSE">MIT License</a> • Brand palette: <code>#347A3D</code> / <code>#245F30</code> / <code>#174422</code> / <code>#FFFCF8</code></sub>
</div>
