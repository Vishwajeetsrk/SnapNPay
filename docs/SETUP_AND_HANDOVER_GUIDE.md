# SnapNPay — Complete Setup, Handover, User & Admin Guide

This guide explains how anyone can set up **SnapNPay** from a fresh start (new Google Sheet, Google Drive, Apps Script, Firebase Auth, Supabase Postgres, Vercel, and Android/iOS mobile apps) **without** exposing any secrets in GitHub.

> **Security Rule:** Never commit `.env`, `google-services.json` private keys, service account JSONs, `BRIDGE_SHARED_SECRET`, `JWT_SECRET`, `DATABASE_URL`, or AI API keys to GitHub.

---

## 1. Architecture Overview

```text
Web (Vite React) / Android & iOS (Bare React Native)
        │  Firebase ID Token (Email/Password or Google Sign-In)
        ▼
Vercel Serverless API (backend/src/app.ts → web/api/index.mjs)
        │  HMAC-SHA256 Signed Bridge Calls (BRIDGE_SHARED_SECRET)
        ▼
Google Apps Script Web App (apps-script/bridge.gs + app/*.gs)
        ├── Google Drive (bills/<User> & Gpay-Proofs_Notes/<User>)
        ├── Google Sheets (Master Workbook + Employee Tabs + Registry)
        ├── Gmail (Branded HTML Confirmation, Mismatch & Error Alerts)
        └── Optional Supabase PostgreSQL (DATABASE_URL)
```

---

## 2. Fresh-Start Setup (Step-by-Step)

### Step A — Google Sheet & Google Drive Setup
1. **Create / Prepare the Master Google Sheet**
   - Ensure the file is a **native Google Sheet** (if uploaded as `.xlsx`, click **Open with Google Sheets → File → Save as Google Sheets**).
   - Copy the Sheet ID from `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`.
   - Keep `SnapNPay_Users` (with at least one `ADMIN` or `SUPER_ADMIN` user row, `Active = YES` or `TRUE`) and employee tabs (`Date`, `Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Expense Details`, `Bills`, `Amount (INR)`, `Total Expense Claim Amount (INR)`, `Comments`, `Project/Admin`, plus Finance columns).
2. **Create the Root Google Drive Folder**
   - Create a root folder (e.g., `SnapNPay`) and copy its ID (`<ROOT_DRIVE_FOLDER_ID>`).
   - Inside it, SnapNPay uses 5 top-level folders: `Assets`, `Logs`, `Gpay-Proofs_Notes`, `brand`, `bills` (and per-user subfolders inside `bills/<User>` and `Gpay-Proofs_Notes/<User>`).

### Step B — Google Apps Script Bridge (`clasp`)
1. Open [script.google.com](https://script.google.com/) (or use `npx clasp push --force` with your `.clasp.json`).
2. Go to **Project Settings → Script Properties** and set:
   | Property | Value |
   | :--- | :--- |
   | `SPREADSHEET_ID` | `<YOUR_NATIVE_GOOGLE_SHEET_ID>` |
   | `ROOT_DRIVE_FOLDER_ID` | `<YOUR_ROOT_DRIVE_FOLDER_ID>` *(no trailing `.` or spaces)* |
   | `ALLOWED_DOMAIN` | `yourdomain.org,gmail.com` |
   | `BRIDGE_SHARED_SECRET` | `<64-char random hex secret>` *(must match Vercel)* |
   | `ENVIRONMENT` | `PRODUCTION` |
   | `TIMEZONE` | `Asia/Kolkata` |
   | `OCR_MODE` | `MANUAL` |
   | `MAX_FILE_MB` | `8` |
   | `APP_VERSION` | `1.0.0` |
3. Run **`setupSnapNPay()`** once from the Apps Script editor:
   - Creates all 8 backend tabs (`SnapNPay_Registry`, `SnapNPay_Lists`, `SnapNPay_Audit`, `SnapNPay_Notes`, `SnapNPay_Organization`, `SnapNPay_Integrations`, `SnapNPay_EmailTemplates`, `SnapNPay_Environment`).
   - Imports `SnapNPay_Dropdowns` into `SnapNPay_Lists` automatically (if present).
   - Attaches clickable Drive folder links onto `Bills` and `Comments` headers on every user's Sheet tab.
4. Click **Deploy → Manage Deployments → Web App**:
   - **Execute as:** `Me (USER_DEPLOYING)`
   - **Who has access:** `Anyone`
   - Copy the **`/exec` Web App URL** as `APPS_SCRIPT_BRIDGE_URL`.

### Step C — Firebase Authentication Setup
1. Create or open your project in [Firebase Console](https://console.firebase.google.com/).
2. **Authentication → Sign-in method:**
   - Enable **Email/Password**.
   - Enable **Google** (paste Web Client ID & Web Client Secret from **Google Cloud Console → APIs & Services → Credentials → Web client**).
3. **Authentication → Settings → Authorized domains:**
   - Add your Vercel domain (e.g. `websnapnpay.vercel.app`), Cloudflare domain (if used), and `localhost`.
4. **Register Apps:**
   - **Web App:** Copy `apiKey`, `authDomain`, `projectId`, `appId` for Vercel `VITE_FIREBASE_*`.
   - **Android App (`org.godreams.snapnpay`):** Add SHA-1 & SHA-256 debug/release fingerprints → download `google-services.json` → place in `mobile/android/app/google-services.json`.
   - **iOS App:** Download `GoogleService-Info.plist` → place in `mobile/ios/`.

### Step D — Supabase Postgres Setup (Optional / Account Switching)
1. Create a Supabase project → **Connect → Connection string → Transaction pooler (port `6543`)**.
2. **Important:** If your database password contains special characters like `#`, percent-encode them (`#` → `%23`):
   ```text
   postgresql://postgres.<PROJECT_REF>:<ENCODED_PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres?sslmode=require
   ```
3. **Current Driver Note:** Keep `DB_DRIVER=apps_script` in Vercel until `PostgresRepository` SQL migrations are enabled.
4. **Switching Supabase Accounts Later:** Update `DATABASE_URL`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` in Vercel and **Redeploy** — Android & iOS apps require **zero** changes because they never connect to Supabase directly.

### Step E — Vercel Deployment & Complete Environment Variables
1. Import your GitHub repository on **Vercel**:
   - **Single Web + API Project (Recommended):** Set **Root Directory = `web`**, **Framework = `Vite`**, **Build Command = `npm run build`**, **Output Directory = `dist`**.
   - *(Or Multi-Service with Root Directory `./` using root `vercel.json`.)*
2. Add these **Environment Variables** in Vercel (**Production** & **Preview**):

   | Variable | Required? | Description / Example |
   | :--- | :--- | :--- |
   | `ENVIRONMENT` | Yes | `PRODUCTION` |
   | `DB_DRIVER` | Yes | `apps_script` |
   | `APPS_SCRIPT_BRIDGE_URL` | Yes | `https://script.google.com/macros/s/<ID>/exec` |
   | `BRIDGE_SHARED_SECRET` | Yes | Exact match to Apps Script `BRIDGE_SHARED_SECRET` |
   | `BRIDGE_SERVICE_ACTOR_EMAIL` | Recommended | Initial Admin email (e.g. `admin@yourdomain.org`) |
   | `JWT_SECRET` | Yes | 32+ character random secret |
   | `AI_VAULT_SECRET` | Yes | 32+ character random secret for encrypted AI keys |
   | `ALLOWED_DOMAINS` | Yes | `yourdomain.org,gmail.com` |
   | `CORS_ALLOWED_ORIGINS` | Yes | `https://your-app.vercel.app` |
   | `FIREBASE_PROJECT_ID` | Yes | Your Firebase Project ID |
   | `FIREBASE_CLIENT_EMAIL` | Optional | Service account email (for server-side reset links) |
   | `FIREBASE_PRIVATE_KEY` | Optional | Service account private key (`\n` escaped) |
   | `VITE_FIREBASE_API_KEY` | Yes | Firebase Web `apiKey` (baked at Vite build time) |
   | `VITE_FIREBASE_AUTH_DOMAIN` | Yes | `<project>.firebaseapp.com` |
   | `VITE_FIREBASE_PROJECT_ID` | Yes | Your Firebase Project ID |
   | `VITE_FIREBASE_APP_ID` | Yes | Firebase Web `appId` |
   | `DATABASE_URL` | Optional | Supabase Postgres Transaction Pooler URI |
   | `SUPABASE_URL` | Optional | `https://<project-ref>.supabase.co` |
   | `SUPABASE_PUBLISHABLE_KEY` | Optional | Supabase publishable key |
   | `GEMINI_API_KEY` | Optional | Server fallback key (or configure in **Admin → AI Operations → Providers**) |

3. Click **Deploy** (and **Redeploy** whenever you edit any `VITE_*` variable).

### Step F — Mobile App (`mobile/`) Setup
1. Create `mobile/.env` (gitignored) from `mobile/.env.example` pointing `API_BASE_URL` to your Vercel URL (`https://your-app.vercel.app`).
2. Never put `BRIDGE_SHARED_SECRET`, `JWT_SECRET`, `DATABASE_URL`, or AI API keys in `mobile/`.
3. Verify and build:
   ```powershell
   npm --prefix mobile run verify
   cd mobile/android ; ./gradlew assembleRelease
   ```
   - **iOS (requires macOS + Xcode):** `cd mobile/ios && pod install`, then archive `.xcarchive` / `.ipa`.

---

## 3. User Guide (Employees)
1. **Sign In:** Open the Web Portal or Mobile App and tap **Continue with Google** or **Email/Password** (must be pre-added as `ACTIVE` by Admin).
2. **Submit Expense (10 Fields):**
   - Fill `Date`, `Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Expense Details`, attach **1–5 Bills** (`JPG`/`PNG`/`WebP`/`PDF`), `Amount (INR)`, optional `Comments` (+ optional comment photo), and `Project/Admin`.
   - Tap **Submit**. If offline or Google Workspace is slow, the claim is saved safely on-device with an idempotent `clientRequestId` — tapping **Retry Now** never creates duplicate rows.
3. **Track & Edit:** Open **My Submissions** to view status (`SYNCED`, `MISMATCH`, `FAILED_RETRYABLE`), clickable **Sheet Row** / **Bill** / **Comment Photo** links, or **Edit & Resubmit**.

---

## 4. Admin Guide
1. **Users (`Admin → Users`):**
   - Use **Quick Select / Auto-fill** or enter `Work Email`, `Full Name`, `Role` (`EMPLOYEE`, `VIEWER`, `MANAGER`, `FINANCE`, `ADMIN`, `SUPER_ADMIN`), `Sheet Tab Name`, `Bills Folder ID`, and `Notes Folder ID`.
   - Click **Verify Drive & Sheet** (dry run) or **Provision Missing Folders & Tabs** to create missing subfolders/tabs safely.
   - Click **Reset Password** on any user row to send a password setup/reset email.
2. **Dropdown Lists (`Admin → Dropdown Lists`):** Add, edit, reorder, or disable dropdown options; active options sync to Web, Android, and iOS automatically.
3. **Org & Rules (`Admin → Org & Rules`):** Configure branding, logo (`<44 KB`), `Main Google Sheet ID`, `Root Drive Folder ID`, `OCR Mode`, `Payment Proof Policy`, limits, and colors.
4. **Emails & Alerts (`Admin → Emails & Alerts`):** Customize email colors, logo, recipient lists, and templates; test with **Send Test Email**.
5. **AI Operations (`Admin → AI Operations`):** Add/test **Claude, Gemini, OpenAI, or OpenRouter** keys in the encrypted server vault, inspect totals, or run **AI Check** on receipts.

---

## 5. Copy-Paste Prompts for Future Setup / Handover

### Prompt 1 — Fresh Organization Handover
> Set up SnapNPay for a new organization using `docs/SETUP_AND_HANDOVER_GUIDE.md`: verify `backend`, `web`, and `mobile` build cleanly, configure `SPREADSHEET_ID` and `ROOT_DRIVE_FOLDER_ID`, ensure `setupSnapNPay()` initializes all 8 support tabs and clickable `Bills`/`Comments` headers, and confirm zero secrets are committed to Git.

### Prompt 2 — Implement Live Supabase Postgres (`STORAGE_DRIVER=postgres`)
> Implement live PostgreSQL queries in `backend/src/repositories/postgresRepository.ts` using `DATABASE_URL` (Supabase Transaction Pooler), create SQL migrations with RLS for `users`, `records` (preserving clickable Google Drive URLs for `bills` and `notes`), `documents`, `dropdown_lists`, `ai_ops_state`, and `audit_logs`, keep async Google Sheets/Drive sync intact, and run all verify suites.
