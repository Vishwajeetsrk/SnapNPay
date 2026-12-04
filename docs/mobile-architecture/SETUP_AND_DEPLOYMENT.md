# SnapNPay Mobile + Backend Setup & Deployment Guide (Android & iOS)

## 1. Local Development Setup

### A. Backend API (`backend/`)
```powershell
cd backend
copy .env.example .env
# Edit JWT_SECRET, ALLOWED_DOMAINS, DB_DRIVER
npm start
# Runs at http://localhost:4000
npm test
```

### B. Mobile App (`mobile/`)
```powershell
cd mobile
npm install
npx expo start
# Press 'a' for Android Emulator or 'i' for iOS Simulator (macOS), or scan QR with Expo Go
```

---

## 2. Connecting to Live Google Sheets, Drive & Apps Script
1. In Google Cloud Console, enable **Google Sheets API** and **Google Drive API**.
2. Create OAuth 2.0 Client IDs for Android, iOS, and Web (`GOOGLE_CLIENT_ID`).
3. Set Script Properties in Apps Script (`SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `BRIDGE_SHARED_SECRET`).
4. Deploy your Apps Script Web App (`clasp push --force` + `clasp deploy`) and set in `backend/.env`:
   - `DB_DRIVER=apps_script`
   - `APPS_SCRIPT_BRIDGE_URL=<your-exec-url>`
   - `BRIDGE_SHARED_SECRET=<same-secret>`

---

## 3. Building & Deploying Android & iOS via EAS
1. Install EAS CLI: `npm install -g eas-cli` and run `eas login`.
2. Configure public environment variables (`mobile/.env` or EAS environment secrets — **never secrets**):
   - `EXPO_PUBLIC_API_URL=https://snapnpay-api.onrender.com`
   - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...`
3. Verify `mobile/app.json` has `android.package` and `ios.bundleIdentifier`.
3. Build Android APK (internal testing) or AAB (Play Store):
   ```powershell
   cd mobile
   eas build --platform android --profile preview
   eas build --platform android --profile production
   ```
4. Build iOS IPA (TestFlight / App Store):
   ```powershell
   cd mobile
   eas build --platform ios --profile production
   ```

---

## 4. Future Migration to PostgreSQL / Supabase
When ready to move off Google Sheets MVP:
1. Provision PostgreSQL / Supabase with `users`, `records`, `documents`, `dropdown_lists`, `notifications`, `audit_logs`, and `organization_branding` tables.
2. Implement the SQL queries inside `backend/src/repositories/postgresRepository.ts`.
3. Change `DB_DRIVER=postgres` and set `DATABASE_URL` in `backend/.env`.
4. Zero changes are needed in `mobile/`.
