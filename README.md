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
  <a href="https://github.com/Vishwajeetsrk/SnapNPay/releases"><img src="https://img.shields.io/badge/Release-v2.1.7-142847?style=for-the-badge&logo=github" alt="Release v2.1.7"></a>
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
- **How Admin AI Operations Center Works:** Authorized `ADMIN` users access the **AI Operations Center** (Web Admin tab & Mobile Admin Screen) to inspect workbook/tab structure, trace reimbursement IDs across Registry + Drive + Sheet, run health/formula diagnostics, ask architecture/operations questions via encrypted BYOK LLM providers (Claude, OpenAI, Gemini, OpenRouter), and approve/reject previewed non-formula repair patches under 4-tier RBAC and full audit logging.
- **How Admin Changes Propagate (No App Reinstall):** Every dropdown option edit, user role change, or organization rule update bumps `configVersion` on the server and dispatches an FCM `CONFIG_UPDATED` push + refreshes `/api/config/version` on foreground across Android, iOS, and Web. Native code updates require a new release APK/IPA build.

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
  - Android & iOS [`AiOperationsScreen.tsx`](./mobile/src/screens/admin/AiOperationsScreen.tsx) & [`AiOperationsMobilePanels.tsx`](./mobile/src/screens/admin/AiOperationsMobilePanels.tsx) use `KeyboardAvoidingView` + safe-area insets, a pinned keyboard-aware composer, native bottom sheets (Mode, Provider/Model, Quick Skills, and `More` menu covering `Providers`, `Permissions`, `Usage`, `SnapNPay Knowledge`, and `System Check`), and a 5-item primary bar (`Agent`, `Errors`, `Repairs`, `Activity`, `More`).

---

## Release Builds & Deployment

### Build Standalone Release Android APK (Zero Metro Dependency)
```powershell
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
.\mobile\android\gradlew.bat -p mobile\android assembleRelease
# Output: mobile/android/app/build/outputs/apk/release/app-release.apk (v2.1.7 / versionCode 19)
```

### Build iOS Release Archive / Cloud Simulator Build (macOS or GitHub Actions)
```bash
npm --prefix mobile run bundle:ios
cd mobile/ios && xcodegen generate && pod install
xcodebuild -workspace SnapNPay.xcworkspace -scheme SnapNPay -configuration Release -archivePath build/SnapNPay.xcarchive archive
```
> Automated cloud builds run on macOS via [`.github/workflows/ci-and-ios.yml`](./.github/workflows/ci-and-ios.yml) (no local Mac required for Windows development).

### Deploy Standalone Web App + API (`web/`) + Apps Script
- **Google Apps Script Bridge:** `npx clasp push --force` then update the pinned deployment ID via `npx clasp deploy -i AKfycby4Y1V2uNsHpbZj0_6Rv5Bfi0UfqefAbeG1TYpKlFCdWirxvluQl6Y2iDP8u5VNXWPMUg -d "v79 Auto-Dedup + Deep Bill Scan + Real-Time Sync v2.1.7"`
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
- Google Sheet writes use locking and read-back verification.
- Duplicate submissions use stable `clientRequestId` values.
- Secrets are never returned to clients or included in mobile/web code.

Before any production launch, live verification is still required for Firebase Admin revocation, Apps Script deployment/HMAC parity, Google Sheet and Drive permissions, Gemini quotas, and Vercel environment parity.

---

## Platform Release & Verification Matrix (`v2.1.7`)

| Layer | Build / Test Verification | Deployment / Notes |
| :--- | :--- | :--- |
| **Apps Script (`app/*.gs`, `apps-script/bridge.gs`)** | Syntax check + automated tests (`npm run verify`) | Deployed as `USER_DEPLOYING` Web App bridge + Sheets + Drive + Gmail (`x-goog-api-key`, Excel row-deletion sync + shifted-row healing, `getDriveFilePreview`, `aiReadBillForOcr`/`aiApplyOcrCheck`) |
| **Backend API (`backend/` + `web/api/index.mjs`)** | `tsc --noEmit` + test suites (`npm --prefix backend run verify`) | Bundled via `esbuild` into `web/api/index.mjs`; multi-provider Vision OCR, deterministic INR sums, authenticated `GET /api/documents/file/:fileId` Drive preview proxy & 5s / `?refresh=1` Sheet deletion cache |
| **Web Portal (`web/`)** | `tsc --noEmit` + `vite build` + 2 test suites (`npm --prefix web run verify`) | Live on `https://websnapnpay.vercel.app/` & `https://snapnpay-web.vishwajeetsrk.workers.dev/`; authenticated Receipt/Proof/Comment-Photo thumbnails & zoom lightbox, SVG provider logos, live model catalog & batch `AI Check Pending` |
| **Android App (`mobile/`)** | `tsc --noEmit` + 4 test suites + Gradle `assembleRelease` | Standalone `app-release.apk` (`v2.1.7` / `versionCode 19`), USB-installed (`adb install -r`), zero Metro runtime dependency, animated Refresh + 20s foreground sync, Excel deletion sync, authenticated in-app bill/proof/comment image previews & zoom modal |
| **iOS App (`mobile/ios/`)** | Updated `ios/main.jsbundle` (`v2.1.7` / `CFBundleVersion 19`) | Requires macOS Xcode (`pod install` + archive) or [`.github/workflows/ci-and-ios.yml`](./.github/workflows/ci-and-ios.yml) |
| **Admin AI Operations Center** | Verified in backend `aiOps.test.ts` & Apps Script Test 60 | Role-locked to `ADMIN`; BYOK keys AES-256-GCM encrypted; All Claude/Gemini/OpenAI/OpenRouter models unlocked; deterministic INR totals; `SAFE_WRITE_BLOCKED` on totals/formulas |

Detailed improvement, upgrade, and PRD requirements are maintained in [`docs/PRODUCT_ROADMAP_PRD.md`](./docs/PRODUCT_ROADMAP_PRD.md).

---

## Documentation Index

- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — Multi-platform system boundaries & trust model
- [`docs/MOBILE_SETUP.md`](./docs/MOBILE_SETUP.md) — Bare React Native CLI Android & iOS setup & release builds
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
  <strong>Guardians of Dreams</strong> • <a href="https://godreams.org/">godreams.org</a><br>
  <sub>Built with <a href="./LICENSE">MIT License</a> • Brand palette: <code>#142847</code> / <code>#FDBF08</code> / <code>#FEF9C3</code> / <code>#FFFCF8</code></sub>
</div>
