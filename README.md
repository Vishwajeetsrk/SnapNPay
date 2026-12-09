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
  <a href="https://github.com/Vishwajeetsrk/SnapNPay/releases/tag/v1.0.1"><img src="https://img.shields.io/badge/Release-v2.0.0-347A3D?style=for-the-badge&logo=github" alt="Release v2.0.0"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-245F30?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/React_Native_0.76-Bare_CLI-174422?style=for-the-badge&logo=react&logoColor=white" alt="Bare React Native 0.76">
  <img src="https://img.shields.io/badge/React_+_Vite-Independent_Web-347A3D?style=for-the-badge&logo=vite&logoColor=white" alt="Independent React Web">
  <img src="https://img.shields.io/badge/Firebase-Auth_%26_FCM-FFCA28?style=for-the-badge&logo=firebase&logoColor=black" alt="Firebase Auth and FCM">
  <img src="https://img.shields.io/badge/Node.js_26.x-TypeScript_API-245F30?style=for-the-badge&logo=typescript&logoColor=white" alt="Node.js 26.x API">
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

### Build iOS Release Archive (macOS)
```bash
npm --prefix mobile run bundle:ios
cd mobile/ios && pod install
xcodebuild -workspace SnapNPay.xcworkspace -scheme SnapNPay -configuration Release -archivePath build/SnapNPay.xcarchive archive
```

### Deploy Backend (`backend/`)
- **Vercel:** Existing Vercel project deploys **only** `backend/` (`rootDirectory: "backend"`). Configure all secrets (`JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_*`, `APPS_SCRIPT_BRIDGE_URL`, `BRIDGE_SERVICE_ACTOR_EMAIL`) in Vercel Environment Variables.

### Deploy Standalone Web App (`web/`)
- **Cloudflare Pages / Workers Assets (Recommended Free Organizational Tier):**
  ```bash
  npm --prefix web run build
  npx --prefix web wrangler deploy
  ```
- **Or Separate Vercel Web Project:** Connect `web/` as Root Directory with Build Command `npm run build` and Output Directory `dist`.

---

## Credentials & Git Safety

| Credential | Where Stored | Client Safe? | Commit to Git? |
| :--- | :--- | :--- | :--- |
| `SNAPNPAY_API_URL`, `VITE_API_URL`, Firebase Web public config, Google Web/iOS Client IDs | `mobile/.env`, `web/.env` | Yes | Never commit `.env` |
| `JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`, `OCR_SPACE_API_KEY` | Vercel / API Host Env & Apps Script Script Properties | **NEVER** | **NEVER** |
| Release Keystores (`*.jks`), `google-services.json`, `GoogleService-Info.plist`, service-account JSONs | Local secure build environment only | N/A | **NEVER** (`.gitignore` protected) |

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

<div align="center">
  <img src="./assets/brand/guardians-logo.png" alt="Guardians of Dreams" width="42"><br>
  <strong>Guardians of Dreams</strong> • <a href="https://godreams.org/">godreams.org</a><br>
  <sub>Built with <a href="./LICENSE">MIT License</a> • Brand palette: <code>#347A3D</code> / <code>#245F30</code> / <code>#174422</code> / <code>#FFFCF8</code></sub>
</div>
