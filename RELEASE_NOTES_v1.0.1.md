# SnapNPay v1.0.1 Release Notes

## What's New in `v1.0.1`
- **Admin Free AI Receipt Verification (`app/OCRService.gs`, `app/Config.gs`)**: Built-in support for **Google Gemini Free Tier (`GEMINI_FREE`)** and **OCR.space Free Tier (`OCR_SPACE_FREE`)**, plus **`MANUAL`** (fastest submit + 1-click async **`AI Check`** in **Entries & Audit**). API keys are stored strictly in `PropertiesService.getScriptProperties()` and masked as `SET (••••XXXX)` in Admin UI.
- **Annual Registry Archive (`archiveRegistryRowsBeforeDate_`)**: Preview and move completed `SYNCED` rows older than a chosen FY cutoff date into `SnapNPay_Registry_Archive` while keeping active/pending/failed rows untouched.
- **1-Click `Fix Automatically` & Web-vs-Excel Duplicate Guard**: Detects shared row conflicts (`verifyRegistryAgainstSheets`), preserves settled finance rows, detaches stale mappings, and re-syncs pending entries in one click directly from **My Submissions** or **Admin Center**.
- **Single-RPC Submit & Image Compression**: Client-side `<canvas>` compression for large camera photos (`> 350 KB`), cached worksheet tab IDs (`TAB_IDS`), instant `submissionItem` UI updates, and detailed branded HTML error emails with clickable Sheet/Drive/Bill/Portal links.

## Verified Test Coverage
- **Apps Script (`npm run verify`)**: `23` files syntax-checked, **`46/46`** automated tests passing
- **Backend (`npm --prefix backend run verify`)**: `tsc --noEmit` + **`3/3`** API/Auth/Env tests passing
- **Mobile (`npm --prefix mobile run typecheck && npm --prefix mobile test`)**: `tsc --noEmit` + **`2/2`** Auth/OfflineQueue tests passing
