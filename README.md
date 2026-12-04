# SnapNPay

**Zero-overwrite expense & reimbursement platform** across **Google Workspace** (Apps Script + Sheets + Drive + Gmail), **Node/TypeScript REST API** (`backend/`), and **Expo React Native Mobile App** (`mobile/` for Android & iOS).

Designed with strict privacy, zero hardcoded credentials, atomic lock-safe spreadsheet writes, automatic Web-vs-Excel duplicate verification, and organization-configurable branding.

---

## Key Features

- **Zero-Overwrite Sheet Engine (`app/SheetWriter.gs`, `app/SheetService.gs`)**: Scans worksheets bottom-up, preserves finance/formula/summary/footer rows, skips occupied registry slots, verifies written values & multi-run `RichTextValue` hyperlinks (`View Bill` / `View Attachment`), and automatically blocks unsafe writes.
- **Duplicate Row Verification & 1-Click Auto-Fix**: Detects discrepancies where `SnapNPay_Registry` points multiple entries to the same row or disagrees with Excel (`verifyRegistryAgainstSheets`), and cleanly re-syncs displaced entries without modifying settled finance rows (`adminFixRegistryDuplicatesAndResync` / `adminAutoFixSubmissionIssue`).
- **Fast Single-Call Sync & Image Optimization**: Client-side canvas compression for oversized receipt photos, cached Sheet tab ID maps (`CacheLayer.gs`), single-RPC `submitReimbursement`, and instant submission card updates.
- **Role-Gated Admin & User Portals (`web/Index.html`)**:
  - **Employees**: Submit expenses, add extra notes & optional file attachments in **4. Comments**, open clickable Sheet rows/tabs, Drive folders, and uploaded bills directly from **My Submissions**, and retry failed syncs safely without duplicate rows.
  - **Admins**: Manage branding (multi-format logo upload + cropper), users, Sheet/Drive mappings, dropdown lists, batched policy rules, Health Checks, Audit logs, and duplicate repairs.
- **Detailed Branded HTML Email Alerts (`app/GmailService.gs`)**: Sends clear HTML + plain-text emails to employees and alert recipients with `Error Code`, failure stage, actionable **How to Fix** steps, and direct links to the Portal, Sheet row, Drive folder, and attachments.
- **Signed Mobile Bridge & Native Mobile App (`apps-script/bridge.gs`, `backend/`, `mobile/`)**: HMAC-SHA256 authenticated webhook bridge, Zod-validated REST API, offline-queued mobile submissions, and native Google Sign-In.

---

## Security & Privacy Practices

This public repository contains **no secrets, personal user data, API keys, spreadsheet IDs, or Drive folder IDs**.

- `.env`, `.env.*`, `.clasp.json`, `.clasprc.json`, keystores, certificates, and `prd/` data are ignored in [`.gitignore`](./.gitignore).
- Runtime configuration for Apps Script lives exclusively in **Script Properties** and admin-managed configuration tabs.
- Mobile OAuth schemes and EAS project IDs are injected dynamically at build/runtime via gitignored `.env` / environment variables ([`mobile/app.config.js`](./mobile/app.config.js)).

---

## Repository Structure

| Path | Description |
|---|---|
| `app/` | Modular Google Apps Script backend services (Auth, Config, Drive, Sheets, Writer, Analyzer, OCR, Gmail, Audit, Notes, Cache, Reimbursements) |
| `apps-script/` | Signed HMAC-SHA256 webhook adapter (`bridge.gs`) connecting Node backend + mobile to live Google Sheets & Drive |
| `web/` | Single-page HTML/CSS/JS Workspace Web Portal (`Index.html`) |
| `backend/` | Node.js (>=22.18) + TypeScript REST API (`memory`, `apps_script`, or `postgres` drivers) |
| `mobile/` | Expo SDK 52 + React Native + Expo Router mobile app (`Android` & `iOS`) |
| `config/` | Safe sample JSON configs (`organization.guardians.example.json`, `seed_lists.guardians.example.json`) |
| `scripts/`, `tests/` | Syntax validator (`check-syntax.js`) and simulated Apps Script integration suite |

---

## Verification & Local Commands

```powershell
# 1. Verify Google Apps Script syntax + all simulated GAS integration tests
npm run verify

# 2. Verify TypeScript backend build + backend tests
npm --prefix backend run verify

# 3. Verify Expo React Native TypeScript + mobile unit tests
npm --prefix mobile run typecheck
npm --prefix mobile test
```

See also:
- [INSTALLATION_AND_FOLDER_GUIDE.md](./INSTALLATION_AND_FOLDER_GUIDE.md) — Environment setup (`.env` examples, Script Properties, `clasp` deploy, Expo/EAS commands)
- [SETUP.md](./SETUP.md) & [DEPLOYMENT.md](./DEPLOYMENT.md) — DEV / STAGING / PROD Google Workspace deployment
- [USER_GUIDE.md](./USER_GUIDE.md) & [ADMIN_GUIDE.md](./ADMIN_GUIDE.md) — End-user & Administrator workflows
- [SECURITY.md](./SECURITY.md) — Auth, HMAC bridge security, MIME magic-byte checks, and secret hygiene
- [RELEASE_NOTES_v1.0.0.md](./RELEASE_NOTES_v1.0.0.md) — Release `v1.0.0` changelog

---

## License

Released under the [MIT License](./LICENSE).
