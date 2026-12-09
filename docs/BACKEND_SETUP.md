# SnapNPay Backend API Setup (`backend/`)

## Architecture

- Zero-dependency Node HTTP server (`backend/src/server.ts`, `backend/src/app.ts`) running TypeScript natively on Node `>=22` (tested on Node `26.14.0`).
- Verifies **Firebase ID tokens** (`firebase-admin` / public Google x509 certs), **Google ID tokens**, and issues signed HS256 **SnapNPay JWTs**.
- Connects via HMAC-SHA256 + replay-protected nonce to `apps-script/bridge.gs` when `DB_DRIVER=apps_script`.

## Required Environment Variables (`backend/.env`)

| Variable | Description | Example |
| :--- | :--- | :--- |
| `ENVIRONMENT` | `DEV`, `STAGING`, or `PRODUCTION` | `PRODUCTION` |
| `PORT` | HTTP listen port | `4000` |
| `JWT_SECRET` | Minimum 32-char random signing key | `<random-64-hex>` |
| `BRIDGE_SHARED_SECRET` | Minimum 32-char HMAC secret matching Apps Script `MOBILE_BRIDGE_SECRET` | `<random-64-hex>` |
| `DB_DRIVER` | `apps_script` for production Google Workspace; `memory` for isolated local dev/test | `apps_script` |
| `APPS_SCRIPT_BRIDGE_URL` | Deployed Web App `/exec` URL (`ANYONE_ANONYMOUS` access) | `https://script.google.com/macros/s/.../exec` |
| `BRIDGE_SERVICE_ACTOR_EMAIL` | Active ADMIN email in `SnapNPay_Users` used for headless bootstrap | `admin@godreams.org` |
| `FIREBASE_PROJECT_ID` | Firebase project ID (matches `mobile/google-services.json`) | `snapnpay-30e78` |
| `FIREBASE_CLIENT_EMAIL` | Service account email (optional; enables Admin User Sync + FCM push) | `firebase-adminsdk@...` |
| `FIREBASE_PRIVATE_KEY` | Service account PEM private key (with `\n`) | `"-----BEGIN PRIVATE KEY-----\n..."` |
| `GOOGLE_CLIENT_ID` | Comma-separated OAuth Client IDs (Web/Android/iOS) | `123-abc.apps.googleusercontent.com` |
| `ALLOWED_DOMAINS` | Comma-separated approved email domains | `godreams.org` |
| `CORS_ALLOWED_ORIGINS` | Allowed Web SPA origin(s) for PRODUCTION CORS | `https://snapnpay-web.pages.dev` |

## Commands

```bash
# Development server (port 4000, watch mode)
npm --prefix backend run dev

# TypeScript compilation & unit/integration test suite
npm --prefix backend run verify
```
