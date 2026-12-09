# SnapNPay Independent Web Application (`web/`)

The Web UI is a standalone **React + Vite + TypeScript** SPA communicating exclusively over HTTPS REST (`VITE_API_URL`). It has **zero** `google.script.run` or Apps Script HTML dependencies (`apps-script/Index.html` remains only as an internal Apps Script Workspace fallback).

## Local Setup

```bash
cd web
cp .env.example .env
# Populate VITE_API_URL and Firebase Web App config from Firebase Console -> Project Settings
npm install
npm run dev
```

## Production Verification & Build

```bash
npm --prefix web run verify
# Runs: tsc --noEmit && vite build && node --test tests/*.test.ts
# Output bundle: web/dist/
```
