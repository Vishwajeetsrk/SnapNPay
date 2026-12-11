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
  <a href="https://github.com/Vishwajeetsrk/SnapNPay/releases/tag/v2.0.4"><img src="https://img.shields.io/badge/Release-v2.0.4-143266?style=for-the-badge&logo=github" alt="Release v2.0.4"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-151E2D?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/React_Native_0.76-Bare_CLI-143266?style=for-the-badge&logo=react&logoColor=white" alt="Bare React Native 0.76">
  <img src="https://img.shields.io/badge/React_+_Vite-Independent_Web-143266?style=for-the-badge&logo=vite&logoColor=white" alt="Independent React Web">
  <img src="https://img.shields.io/badge/Guardians-Deep_Blue_%23143266-FDBF08?style=for-the-badge&logo=google&logoColor=black" alt="Guardians Theme #143266">
  <img src="https://img.shields.io/badge/Node.js_26.x-TypeScript_API-151E2D?style=for-the-badge&logo=typescript&logoColor=white" alt="Node.js 26.x API">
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
| **Android & iOS Mobile** | Bare React Native `0.76.9`, TypeScript `5.6`, React Navigation (`@react-navigation/native`, `native-stack`, `bottom-tabs`), TanStack Query `v5`, Zod, `react-native-vector-icons`, `react-native-svg`, `react-native-image-crop-picker` (camera/crop/rotate/compress), `@react-native-documents/picker`, `react-native-fs` |
| **Firebase Mobile SDKs** | `@react-native-firebase/app`, `@react-native-firebase/auth`, `@react-native-firebase/messaging` (FCM), `@react-native-google-signin/google-signin` |
| **Web Application (`web/`)** | React `18`, TypeScript `5.7`, Vite `6`, Firebase Web SDK `v11`, Zod, `lucide-react`, deployed to **Cloudflare Workers Static Assets** & **Vercel** |
| **Backend API (`backend/`)** | Node.js `26.x` HTTP server (TypeScript), `firebase-admin` SDK + Google public x509 verification, Zod validation, per-IP rate limiting, HMAC-SHA256 bridge client |
| **Google Workspace Layer** | Google Apps Script V8 (`app/*.gs`, `apps-script/bridge.gs`), SpreadsheetApp zero-overwrite writer, DriveApp, GmailService HTML email templates, optional Gemini / OCR.space async extraction |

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
- **How Sheets & Drive Sync Work:** Uploads validate extension, MIME type, binary magic bytes, and size on the Node API before HMAC-SHA256 dispatch to `apps-script/bridge.gs`, which uploads to employee Drive folders, verifies `fileId` + access, acquires `LockService`, checks header mappings, protects summary/formula rows, and verifies read-back before marking `SYNCED`.
- **How Admin Changes Propagate (No App Reinstall):** Every dropdown option edit, user role change, or organization rule update bumps `configVersion` on the server and dispatches an FCM `CONFIG_UPDATED` push + refreshes `/api/config/version` on foreground across Android, iOS, and Web. Code changes require a new release APK/IPA build.

---

## Release Builds & Deployment

### Build Standalone Release Android APK (Zero Metro Dependency)
```powershell
cd mobile/android
$env:JAVA_HOME="C:\Users\Vishwajeet\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2"
.\gradlew.bat assembleRelease
# Output: mobile/android/app/build/outputs/apk/release/app-release.apk
```

### Build iOS Release Archive / Cloud Simulator Build (macOS or GitHub Actions)
```bash
npm --prefix mobile run bundle:ios
cd mobile/ios && xcodegen generate && pod install
xcodebuild -workspace SnapNPay.xcworkspace -scheme SnapNPay -configuration Release -archivePath build/SnapNPay.xcarchive archive
```
> Automated cloud builds run on macOS via [`.github/workflows/ci-and-ios.yml`](./.github/workflows/ci-and-ios.yml) (no local Mac required for Windows development).

### Deploy Standalone Web App + API (`web/`)
- **Vercel (`dreamssync/web` -> `https://websnapnpay.vercel.app/`):** Uses `rootDirectory: "web"` to deploy **both** `web/dist` (Vite React SPA) and `/api/*` (`web/api/index.mjs`, bundled from `backend/src/app.ts` via `npm --prefix web run build:api`). Configure secrets (`JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_*`, `APPS_SCRIPT_BRIDGE_URL`, `GOOGLE_CLIENT_ID`, `CORS_ALLOWED_ORIGINS`) and `VITE_*` public variables in Vercel Environment Variables.
- **Cloudflare Workers Static Assets (`https://snapnpay-web.vishwajeetsrk.workers.dev/`):**
  ```powershell
  npm --prefix web run build
  cd web; npx wrangler deploy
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

## Deep Repair Status

| Area | Status |
| :--- | :--- |
| Mobile zero-counter fallback | Fixed |
| Mobile/cache/connection distinction | Fixed |
| Mobile safe-area bottom navigation | Fixed |
| Mobile metric label wrapping | Fixed |
| Desktop navigation centering/overlap | Fixed |
| Desktop conventional sidebar | Fixed |
| Profile/account control | Fixed |
| Server-side email-template validation | Fixed |
| Generated Vercel API bundle | Rebuilt |
| Production Firebase credential requirement | Hardened |
| Authorization-sensitive user role cache | Removed |
| Admin UI visibility | Restricted to `ADMIN` |
| Live Apps Script/Sheets/Drive/OCR validation | Blocked pending deployed credentials |
| iOS real-device validation | Blocked without Apple build environment and device |

Detailed improvement, upgrade, and PRD requirements are maintained in [`docs/PRODUCT_ROADMAP_PRD.md`](./docs/PRODUCT_ROADMAP_PRD.md).

---

## Deep Verification Matrix

| Feature | Web | Android | iOS | Backend | Sheet/Drive |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Login | PASS | PARTIAL | BLOCKED | PASS | N/A |
| Google Login | PARTIAL | PARTIAL | BLOCKED | PARTIAL | N/A |
| Profile | PASS | PASS | BLOCKED | PARTIAL | N/A |
| Dashboard | PASS | PASS | BLOCKED | PASS | BLOCKED |
| New Expense | PARTIAL | PARTIAL | BLOCKED | PARTIAL | BLOCKED |
| Upload | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| OCR | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Autosave | PARTIAL | PARTIAL | BLOCKED | N/A | N/A |
| Submission | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| Alerts | PARTIAL | PARTIAL | BLOCKED | PARTIAL | N/A |
| Admin Center | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| User Management | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| Organization Rules | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| Branding | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| Email Templates | PARTIAL | PARTIAL | BLOCKED | PASS | BLOCKED |
| Logout | PASS | PASS | BLOCKED | PASS | N/A |

**Final decision:** `NO-GO — NOT PRODUCTION READY` until live Workspace, OCR, deployment, and physical-device verification is completed.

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

<div align="center">
  <img src="./assets/brand/guardians-logo.png" alt="Guardians of Dreams" width="42"><br>
  <strong>Guardians of Dreams</strong> • <a href="https://godreams.org/">godreams.org</a><br>
  <sub>Built with <a href="./LICENSE">MIT License</a> • Brand palette: <code>#347A3D</code> / <code>#245F30</code> / <code>#174422</code> / <code>#FFFCF8</code></sub>
</div>
