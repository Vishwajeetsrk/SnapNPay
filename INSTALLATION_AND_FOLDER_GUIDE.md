# SnapNPay — Complete Folder Map, Installation & Deployment Guide

> **Verified Stack:** Node.js `v26.14.0` · npm `11.21.3` · React Native `0.76.9` · Expo SDK `52` (`expo-router ~4.0.0`) · Apps Script V8 (`@21`)

---

## 1. Repository Folder Structure (What Each Folder Does)

| Folder / File | Purpose | Where It Runs / Deploys |
| :--- | :--- | :--- |
| **`/` (Project Root)** | Workspace config, Apps Script manifest (`appsscript.json`, `.clasp.json`), root verification scripts (`npm run verify`), and documentation | Local dev / Google Apps Script (`clasp`) |
| **`app/`** | Core SnapNPay Google Apps Script modules (`Auth.gs`, `Config.gs`, `DriveService.gs`, `GmailService.gs`, `OCRService.gs`, `Reimbursements.gs`, `Setup.gs`, `SheetAnalyzer.gs`, `SheetService.gs`, `SheetWriter.gs`, `Users.gs`, `Utils.gs`, `Validation.gs`, `AuditService.gs`, `CacheLayer.gs`, `NotesService.gs`) | Google Apps Script (V8 runtime) |
| **`apps-script/`** | Signed HMAC-SHA256 webhook bridge (`bridge.gs`) exposing `doPost(e)` to the Node backend | Google Apps Script Web App (`@21`) |
| **`web/`** | HTML UI served by Apps Script `doGet()` (`Index.html`) | Google Apps Script Web App |
| **`backend/`** | Node.js + TypeScript REST API (`src/routes/`, `src/services/`, `src/repositories/`, `src/middleware/`, `src/config/env.ts`, `tests/`) — validates Google ID tokens, enforces RBAC/rate limits/idempotency, and talks to Apps Script (V1) or Postgres (future) | Local (`http://localhost:4000`) / Render |
| **`mobile/`** | React Native + Expo Router mobile app for Android & iOS (`app/`, `src/api/`, `src/components/`, `src/constants/`, `src/services/`, `src/types/`, `tests/`, `app.json`, `eas.json`) | Expo Go / EAS Development APK / Play Store & App Store |
| **`config/`** | Example organization branding & dropdown list JSON templates (`organization.guardians.example.json`, `seed_lists.guardians.example.json`) | Reference templates |
| **`scripts/`** | Root syntax & validation runner (`check-syntax.js`) | Local CI / `npm run verify` |
| **`tests/`** | Root Google Apps Script harness (`gas_harness.js`) & 37 automated GAS tests (`snapnpay.test.js`) | Local (`npm test`) |
| **`docs/`** | Architecture specs, audit reports, user/admin guides, and `docs/mobile-architecture/` | Documentation |

---

## 2. Installed Packages & Tooling Per Folder

### Root (`/`)
- `package.json`: no runtime npm dependencies (`node_modules/` not required at root; uses built-in Node test runner `node --test` and `scripts/check-syntax.js`).
- Global/npx CLI used: `@google/clasp` (authenticated via `~/.clasprc.json`).

### Backend (`backend/`)
- **Runtime dependencies (`backend/package.json`):**
  - `zod` (`^3.24.0`) — request/schema validation
- **Dev dependencies:**
  - `typescript` (`^5.7.2`)
  - `@types/node` (`^22.10.0`)
- **Env loading:** Uses Node's native `--env-file-if-exists=.env` in `npm run dev` and `npm start` (no `dotenv` dependency needed).

### Mobile (`mobile/`)
- **Core Expo & React Native (`mobile/package.json`):**
  - `expo` (`~52.0.0`), `react` (`18.3.1`), `react-native` (`0.76.9`)
  - `expo-router` (`~4.0.0`), `expo-constants`, `expo-linking`, `expo-status-bar` (`~2.0.0`)
  - **Web bundling support:** `react-native-web` (`~0.19.13`), `react-dom` (`18.3.1`)
- **Auth, Storage, Files & Push:**
  - `@react-native-google-signin/google-signin` (`^17.0.0`)
  - `expo-secure-store` (`~14.0.0`), `@react-native-async-storage/async-storage` (`1.23.1`)
  - `expo-document-picker` (`~13.0.0`), `expo-image-picker` (`~16.0.0`), `expo-file-system` (`~18.0.0`), `expo-notifications` (`~0.29.0`)
- **UI & Forms:**
  - `@tanstack/react-query` (`^5.62.0`), `react-hook-form` (`^7.54.0`), `zod` (`^3.24.0`), `react-native-safe-area-context` (`4.12.0`), `react-native-screens` (`~4.4.0`)
- **Dev dependencies:** `typescript` (`~5.6.3`), `@types/react` (`~18.3.12`)
- **EAS Project Config (`mobile/app.json` + `mobile/app.config.js`):**
  - Android `package` & iOS `bundleIdentifier`: `org.godreams.snapnpay`
  - Client IDs & EAS Project ID loaded dynamically from gitignored `mobile/.env` / EAS environment variables (never hardcoded in Git).

---

## 3. Clean Fresh Installation Commands (Windows PowerShell)

Run from `<REPO_ROOT>`:

```powershell
# 1. Verify Node, npm, Git
node -v
npm -v
git --version

# 2. Install Backend packages
npm --prefix backend install

# 3. Install Mobile packages & verify Expo compatibility
Set-Location mobile
npm install
npx expo install --fix
npx expo install react-native-web react-dom expo-constants expo-linking
npx expo-doctor
Set-Location ..

# 4. Create env files if missing (NEVER commit .env files)
Copy-Item backend\.env.example backend\.env -ErrorAction SilentlyContinue
Copy-Item mobile\.env.example mobile\.env -ErrorAction SilentlyContinue
```

---

## 4. Required Secrets, Config & Where Each Lives

### A. `backend/.env` (Private — Backend Server / Render ONLY)
Generate two separate 64-char hex secrets locally (do **not** reuse values pasted in chat):
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```env
PORT=4000
NODE_ENV=development
ENVIRONMENT=DEV

JWT_SECRET=<GENERATED_SECRET_1>
BRIDGE_SHARED_SECRET=<GENERATED_SECRET_2>

# Use godreams.org,gmail.com,example.org for DEV testing; godreams.org only in PRODUCTION
ALLOWED_DOMAINS=godreams.org,gmail.com
GOOGLE_CLIENT_ID=<WEB_CLIENT_ID>,<ANDROID_CLIENT_ID>,<IOS_CLIENT_ID>

# Use memory locally offline; switch to apps_script once bridge access & Script Properties are ready
DB_DRIVER=memory

APPS_SCRIPT_BRIDGE_URL=https://script.google.com/macros/s/<YOUR_BRIDGE_DEPLOYMENT_ID>/exec

# Leave empty in V1 (Apps Script Script Properties hold Sheet & Drive IDs)
GOOGLE_SPREADSHEET_ID=
GOOGLE_ROOT_DRIVE_FOLDER_ID=
DATABASE_URL=
```

> Ensure each `KEY=value` sits on a single line with **no stray line wraps** below `JWT_SECRET=` or `BRIDGE_SHARED_SECRET=`.

### B. `mobile/.env` (Public Client Config ONLY — NEVER put `JWT_SECRET` or `BRIDGE_SHARED_SECRET` here)
```env
# Use http://localhost:4000 for emulator/web, or http://<YOUR_PC_LAN_IP>:4000 for a physical phone on Wi-Fi
EXPO_PUBLIC_API_URL=http://localhost:4000
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<WEB_CLIENT_ID>
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=<ANDROID_CLIENT_ID>
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=<IOS_CLIENT_ID>
```

### C. Google Apps Script → Project Settings → Script Properties
- `SPREADSHEET_ID` = `<YOUR_DEV_OR_PROD_SPREADSHEET_ID>`
- `ROOT_DRIVE_FOLDER_ID` = `<YOUR_ROOT_DRIVE_FOLDER_ID>`
- `ALLOWED_DOMAIN` = `<your-domain.org>`
- `BRIDGE_SHARED_SECRET` = `<EXACT_SAME_SECRET_2_AS_BACKEND>`
- `ENVIRONMENT` = `DEV` · `TIMEZONE` = `Asia/Kolkata` · `OCR_MODE` = `MANUAL` · `MAX_FILE_MB` = `8` · `APP_VERSION` = `1.0.0`

---

## 5. Run, Verify & Push / Deploy Commands

### Verify Everything (Root GAS + Backend + Mobile)
```powershell
npm run verify
npm --prefix backend run verify
npm --prefix mobile run typecheck
npm --prefix mobile test
npx --prefix mobile expo-doctor
```

### Check / Stop Port 4000 & Run Locally
```powershell
# Check port 4000
netstat -ano | findstr :4000

# Stop process (replace 12345 with actual PID, no < > brackets)
taskkill /PID 12345 /F

# Terminal 1 — Start Backend (http://localhost:4000)
npm --prefix backend run dev

# Terminal 2 — Start Mobile Metro
Set-Location "<REPO_ROOT>\mobile"
npx expo start --clear
```

### Push & Deploy Apps Script (Dedicated Bridge vs Web Portal)
```powershell
npx @google/clasp status
npx @google/clasp push --force
npx @google/clasp deploy -i <YOUR_BRIDGE_DEPLOYMENT_ID> -d "SnapNPay Bridge"
```

> **Important (`DB_DRIVER=apps_script` & Render):**
> - Your Web Portal (`doGet()`) uses `"access": "MYSELF"` (or Workspace domain) in `appsscript.json`. Keep that deployment restricted for human users.
> - Node/Render makes server-to-server `POST` requests signed with `BRIDGE_SHARED_SECRET` (without a Google browser session), so the **Bridge deployment** for `APPS_SCRIPT_BRIDGE_URL` should be a **dedicated Apps Script Web App deployment** configured with **Execute as: User deploying** and **Who has access: Anyone / Anyone, even anonymous** (HMAC-protected inside `apps-script/bridge.gs`).
> - Always test the full chain locally first (`DB_DRIVER=apps_script` → ₹10 DEV reimbursement → verify `SnapNPay_Registry` + Employee tab + Drive folder + Gmail) **before** deploying `backend/` (`Root Directory: backend`, Node `>=22.18.0`) to Render with separate production secrets (`ALLOWED_DOMAINS=godreams.org`, `ENVIRONMENT=PRODUCTION`).

### Build Mobile APK (for Native Google Sign-In) & Production Deploy
```powershell
# Android internal test APK (after adding test users or Internal audience in Google Cloud)
Set-Location "<REPO_ROOT>\mobile"
npx eas-cli build --platform android --profile development

# Production Android App Bundle (.aab) & iOS (.ipa)
npx eas-cli build --platform android --profile production
npx eas-cli build --platform ios --profile production
```

### Push Code to Git (once remote is added)
```powershell
# Add your GitHub/GitLab repo once:
git remote add origin <YOUR_GIT_REPO_URL>
git status
git add .
git commit -m "Configure SnapNPay backend, mobile, and documentation"
git push -u origin main
```
