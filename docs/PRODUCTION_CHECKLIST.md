# SnapNPay Pre-Production Verification Checklist

## Architecture & Build Hygiene
- [x] Zero Expo runtime packages (`expo`, `expo-router`, `expo-dev-client`) in `mobile/package.json`
- [x] Zero `.expo` directory or `.expo/.virtual-metro-entry` dependency
- [x] Android `mobile/android/app/build.gradle` compiles offline bundle directly into release APK (`index.android.bundle`)
- [x] Zero `google.script.run` in standalone Web App (`web/src/`)
- [x] Separate Backend API (`backend/`) and Independent Web UI (`web/`)

## Security
- [ ] `JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`, `OCR_SPACE_API_KEY` configured ONLY server-side (Vercel/Apps Script Script Properties)
- [ ] `mobile/.env` and `web/.env` contain ZERO private secrets
- [ ] Production APK compiled with `SNAPNPAY_ENVIRONMENT=PRODUCTION` and HTTPS `SNAPNPAY_API_URL`
- [ ] Upload keystore (`*.jks`), `google-services.json`, `GoogleService-Info.plist` confirmed untracked by Git (`git status`)
- [ ] Release APK `AndroidManifest.xml` verified `android:usesCleartextTraffic="false"` & `android:allowBackup="false"`
- [ ] CORS allowlist configured on Backend (`CORS_ALLOWED_ORIGINS`) matching production Web URL

## Functional E2E
- [ ] Email + Password Firebase Sign-In + Password Reset + Email Verification tested
- [ ] Google Sign-In tested with release SHA-1 fingerprint registered in Firebase
- [ ] Offline draft creation -> Queue -> Network restore -> Automatic Sync -> Drive & Sheet read-back verified
- [ ] Duplicate `clientRequestId` prevented across retry storms
- [ ] Admin dropdown edit -> Config version increment -> Propagates to Android, iOS & Web without reinstall
