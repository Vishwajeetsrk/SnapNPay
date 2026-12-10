# SnapNPay Multi-Service Deployment Guide

## 1. Current Vercel Project Classification

- `dreamssync/web` (`https://websnapnpay.vercel.app/`) serves **both** the React/Vite static frontend (`web/dist`) and the Serverless Node API (`/api/*`, `/health`, `/admin/health` via `web/api/index.mjs`, bundled from `backend/src/app.ts`) using `Root Directory = web`.
- The retired backend-only `snapnpaygodreams` project has been removed so all Web & API traffic consolidates cleanly onto `websnapnpay.vercel.app` + Cloudflare Workers Assets (`https://snapnpay-web.vishwajeetsrk.workers.dev/`).

## 2. Web Frontend Deployment (Free-First Organizational Recommendation)

> **Licensing Note:** Vercel Hobby plans forbid commercial/organizational production use. For Guardians of Dreams (`godreams.org`), **Cloudflare Pages** (unlimited free static requests) or **Cloudflare Workers Static Assets** via `web/wrangler.jsonc` provides free-first organizational hosting, OR create a separate Vercel Web project with `Root Directory = web`.

### Option A: Cloudflare Pages / Workers Static Assets (Recommended)

```bash
npm --prefix web run build
npx --prefix web wrangler deploy
```

### Option B: Vercel Full-Stack Web + API (`dreamssync/web`)

- Deployed directly from `Root Directory = web`:
  - **Build Command:** `npm run build` (plus `npm --prefix web run build:api` bundles `backend/src/app.ts` into `web/api/index.mjs`)
  - **Output Directory:** `dist`
  - **Rewrites:** `web/vercel.json` routes `/api/(.*)`, `/health`, and `/admin/health` to `/api/index`
  - **Environment Variables:** `VITE_API_URL=https://websnapnpay.vercel.app`, `VITE_FIREBASE_*`, plus backend server env vars (`JWT_SECRET`, `BRIDGE_SHARED_SECRET`, `APPS_SCRIPT_BRIDGE_URL`, `ALLOWED_DOMAINS`, `CORS_ALLOWED_ORIGINS`, `DB_DRIVER=apps_script`, `GOOGLE_CLIENT_ID`, `FIREBASE_*`)

## 3. Verifying Production API Health

```bash
# Verify production API health endpoint on websnapnpay.vercel.app:
curl https://websnapnpay.vercel.app/health
```

Ensure `CORS_ALLOWED_ORIGINS` includes both `https://snapnpay-web.vishwajeetsrk.workers.dev` and `https://websnapnpay.vercel.app`.

## 4. Google Apps Script Integration Layer (`app/` + `apps-script/`)

Apps Script serves strictly as the server-side Workspace bridge (`apps-script/bridge.gs`) + Sheets/Drive/Gmail engine:

```bash
npx clasp push --force
```
Verify the Web App deployment running the API bridge is deployed as Execute as **Me** with access **Anyone (Anonymous)** (`ANYONE_ANONYMOUS`) so HMAC-signed requests from `backend/` authenticate seamlessly.
