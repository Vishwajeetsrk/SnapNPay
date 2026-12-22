# SnapNPay Troubleshooting Guide

## Mobile App

### 1. Android build fails with `google-services.json not found`
- Confirm `mobile/android/app/google-services.json` exists locally and matches package `org.godreams.snapnpay`.
- Note: `google-services.json` is intentionally gitignored; CI builds without it skip Firebase plugin automatically.

### 2. Google Sign-In throws `SNP-OAUTH-002` (`DEVELOPER_ERROR`)
- Confirm the signing keystore SHA-1 (debug or release upload keystore) is registered under Android App `org.godreams.snapnpay` in Firebase Console -> Project Settings, then re-download `google-services.json`.
- Ensure `SNAPNPAY_GOOGLE_WEB_CLIENT_ID` matches the **Web application** OAuth 2.0 Client ID (type 3), NOT the Android client ID.

### 3. Physical phone cannot reach local backend in DEV (`http://localhost:4000`)
- Use ADB reverse port forwarding: `adb reverse tcp:4000 tcp:4000`, OR set `SNAPNPAY_API_URL=http://<PC_LAN_IP>:4000` in `mobile/.env` and ensure Node listens on TCP `4000` allowed on Private Wi-Fi firewall. Never use port `8081` as API URL, and never embed LAN IPs in PRODUCTION APK builds.

### 4. App opens in offline mode & queues claims
- Check `Submissions` -> `Sync Offline Queue` or restore Wi-Fi/cellular data. Claims are stored in SQLite (`submission_queue`) with idempotent `clientRequestId`, so retrying never creates duplicate Sheet rows.

## Backend & Google Workspace

### 5. `/health?deep=1` returns `503` with `bridge.ok: false`
- Check `BRIDGE_SERVICE_ACTOR_EMAIL` is an active ADMIN email inside `SnapNPay_Users`.
- Check `BRIDGE_SHARED_SECRET` in Vercel matches `MOBILE_BRIDGE_SECRET` in Apps Script Script Properties.
- Confirm the deployed Apps Script `/exec` deployment in `APPS_SCRIPT_BRIDGE_URL` uses the latest version with `ANYONE_ANONYMOUS` access.

## Web Portal

### 6. `AUTH_FIREBASE_SESSION_MISSING` after Google Sign-In on Mobile / Safari / Chrome
Modern browsers block cross-site storage partitioning when `signInWithRedirect` uses `snapnpay-30e78.firebaseapp.com` on a different web domain (`websnapnpay.vercel.app`):
1. **Quick browser recovery:** Tap **Try Google Popup Window** (or allow popups for `websnapnpay.vercel.app` so `signInWithPopup` runs instead of cross-site redirect), or sign in with **Work Email + Password**.
2. **Permanent same-origin redirect fix (Recommended):**
   - `web/vercel.json` already reverse-proxies `/__/auth/(.*)` and `/__/firebase/(.*)` to `https://snapnpay-30e78.firebaseapp.com`.
   - In **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Web Client (for `snapnpay-30e78`)**, add `https://websnapnpay.vercel.app/__/auth/handler` to **Authorized redirect URIs**.
   - In **Vercel → Project Settings → Environment Variables**, set `VITE_FIREBASE_AUTH_DOMAIN=websnapnpay.vercel.app` and redeploy.
