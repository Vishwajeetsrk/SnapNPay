# SnapNPay — Deployment & Release Guide

## Environment Separation

Maintain three isolated environments with separate spreadsheets, Drive folders, Apps Script projects, and Script Properties:

| Environment | Purpose | Spreadsheet / Drive | `ENVIRONMENT` Property |
|---|---|---|---|
| `SnapNPay-DEV` | Developer feature work & unit/integration verification | Developer test copy & test folders | `DEV` |
| `SnapNPay-STAGING` | Pilot UAT with 2–3 real company accounts | Company staging copy & staging folders | `STAGING` |
| `SnapNPay-PROD` | Live Guardians of Dreams operations | Live FY workbook & production Drive | `PROD` |

Never point `SnapNPay-DEV` at live production finance data.

## Git Branching Strategy

- `main`: Production-ready tested releases only.
- `develop`: Active integration branch for DEV/STAGING verification.
- `feature/*`: Short-lived feature/fix branches merged into `develop` after `npm run verify`.

## Pre-Deployment Verification

Run locally before pushing code to Apps Script:

```powershell
npm run verify
```

This runs `scripts/check-syntax.js` across `app/*.gs`, `web/Index.html`, and JSON configs, followed by `node --test tests/*.test.js`.

## Deploying via `clasp`

1. Install `clasp` if missing: `npm install -g @google/clasp`
2. Authenticate with the environment owner account: `clasp login`
3. Copy `.clasp.example.json` to `.clasp.json` (gitignored) and enter the target environment `scriptId`.
4. Push code: `clasp push`
5. Create a versioned deployment: `clasp deploy -d "v1.0.0 - initial release"`

## Updating the Mobile Bridge Deployment

The same Apps Script project hosts two web apps with different identities:

| Deployment | `executeAs` | `access` | Authentication |
|---|---|---|---|
| Portal (browser UI) | `USER_ACCESSING` | `ANYONE` | Google sign-in + `Auth.gs` |
| Mobile bridge (`apps-script/bridge.gs`) | `USER_DEPLOYING` | `ANYONE_ANONYMOUS` | HMAC-SHA256 + `BRIDGE_SHARED_SECRET` |

`appsscript.json` at `HEAD` must stay portal-compatible. The bridge deployment snapshots the anonymous manifest into its own version, so update it in this order:

1. Temporarily set `webapp.executeAs` to `USER_DEPLOYING` and `webapp.access` to `ANYONE_ANONYMOUS`.
2. Push: `clasp push --force`
3. Create a version: `clasp version "Bridge: <change>"`
4. Repoint the existing bridge URL (do not create a new URL): `clasp deploy -i <BRIDGE_DEPLOYMENT_ID> -V <version> -d "SnapNPay Mobile Bridge (public HMAC)"`
5. Restore `USER_ACCESSING` + `ANYONE` and push again. Do not create or deploy a portal version while the anonymous manifest is active.
6. Verify a signed `ping`/`resolveUser`, then check `GET /health?deep=1` reports `"bridge":{"ok":true,...}`.

If the bridge URL ever changes, update `APPS_SCRIPT_BRIDGE_URL` in Vercel and redeploy the backend.

## AI / OCR API Keys

The Node backend never calls an OCR provider. OCR runs inside Apps Script, so configure these as Apps Script **Script Properties** (Project Settings → Script Properties):

- `GEMINI_API_KEY` for `GEMINI_FREE`
- `OCR_API_KEY` for `OCR_SPACE_FREE`

`OCR_SPACE_API_KEY` in Vercel is unused by this backend and can be removed to avoid confusion.

## Required Apps Script Web App Access Settings

In Apps Script **Deploy → Manage deployments**:

- **Execute as**: `Me (<company deployment/service owner account>)`
  - Why: Allows least privilege. Employees do not need direct Edit permissions on `SnapNPay_Registry`, `SnapNPay_Audit`, `SnapNPay_Config`, or other employees' tabs.
- **Who has access**: `Anyone within <Organization Google Workspace Domain>` (`"webapp": { "executeAs": "USER_DEPLOYING", "access": "DOMAIN" }` in `appsscript.json`).
  - *(For solo personal-Gmail DEV testing before Workspace handover, `"access": "MYSELF"` is used in DEV `appsscript.json`; switch back to `"DOMAIN"` for STAGING and Guardians of Dreams PROD.)*

> [!WARNING]
> Always test Web App identity resolution in the live Workspace tenant immediately after creating a deployment. If `Session.getActiveUser().getEmail()` returns empty, stop and fix the deployment/Workspace access settings; never weaken server-side `Auth.gs` checks.

## Rollback Procedure

1. In Apps Script **Deploy → Manage deployments**, roll back the active Web App deployment to the last known good version number (or disable access temporarily / toggle `maintenance_mode = TRUE` in `SnapNPay_Environment`).
2. **Never** delete `SnapNPay_Registry` or `SnapNPay_Audit` rows during an incident.
3. Deploy the code/config fix, verify on STAGING, then re-enable or retry affected `FAILED_RETRYABLE` records by `ReimbursementId`.
