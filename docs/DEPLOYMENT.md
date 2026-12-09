# SnapNPay Multi-Service Deployment Guide

## 1. Current Vercel Project Classification

- The repository's existing Vercel project (`dreamssync/backend` -> `https://snapnpaygodreams.vercel.app`) has `"rootDirectory": "backend"` and deploys **ONLY** the Node.js HTTP API (`backend/src/app.ts`), NOT the web frontend.
- Do NOT mix frontend build settings into that backend Vercel project.

## 2. Web Frontend Deployment (Free-First Organizational Recommendation)

> **Licensing Note:** Vercel Hobby plans forbid commercial/organizational production use. For Guardians of Dreams (`godreams.org`), **Cloudflare Pages** (unlimited free static requests) or **Cloudflare Workers Static Assets** via `web/wrangler.jsonc` provides free-first organizational hosting, OR create a separate Vercel Web project with `Root Directory = web`.

### Option A: Cloudflare Pages / Workers Static Assets (Recommended)

```bash
npm --prefix web run build
npx --prefix web wrangler deploy
```

### Option B: Separate Vercel Project for Web

- Create a second Vercel project pointed to the same GitHub repository with:
  - **Root Directory:** `web`
  - **Build Command:** `npm run build`
  - **Output Directory:** `dist`
  - **Environment Variables:** `VITE_API_URL=https://snapnpaygodreams.vercel.app`, `VITE_FIREBASE_*`

## 3. Backend API Deployment (`backend/`)

```bash
# Redeploy backend Vercel project cleanly
npx vercel redeploy <latest-deployment-url> --token $VERCEL_TOKEN
# Verify production deep health check:
curl https://snapnpaygodreams.vercel.app/health?deep=1
```

Ensure backend `CORS_ALLOWED_ORIGINS` includes your deployed Web SPA URL (e.g. `https://snapnpay-web.pages.dev`).

## 4. Google Apps Script Integration Layer (`app/` + `apps-script/`)

Apps Script serves strictly as the server-side Workspace bridge (`apps-script/bridge.gs`) + Sheets/Drive/Gmail engine:

```bash
npx clasp push --force
```
Verify the Web App deployment running the API bridge is deployed as Execute as **Me** with access **Anyone (Anonymous)** (`ANYONE_ANONYMOUS`) so HMAC-signed requests from `backend/` authenticate seamlessly.
