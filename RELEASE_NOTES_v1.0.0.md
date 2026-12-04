# SnapNPay v1.0.0 Release Notes

## Overview
First public release of **SnapNPay** — an end-to-end Google Workspace expense & reimbursement platform with a zero-overwrite Google Sheets engine, Drive receipt storage, Gmail HTML notifications, REST backend, and Expo React Native mobile app.

## Highlights in `v1.0.0`
- **Zero-Overwrite Sheet Sync Engine**: Bottom-up table detection, summary/footer preservation (`INSERT_BEFORE`), occupied registry row skipping (`USE_BLANK` / `APPEND`), multi-run `RichTextValue` hyperlink verification, and finance-column write protection.
- **Duplicate Row Verification & 1-Click Auto-Fix**: Detects Web-vs-Excel row mismatches (`verifyRegistryAgainstSheets`) and exposes 1-click **Fix Automatically** in both **My Submissions** and **Admin Center → Entries & Audit**.
- **Fast Single-RPC Submissions & Image Optimization**: Client-side image resizing/compression (`> 350 KB`), cached worksheet tab IDs (`TAB_IDS`), instant post-submit UI card updates, and batched Admin config saves with read-back verification.
- **Organization Branding & Detailed Notifications**: Multi-format SVG/PNG/WebP/JPG logo uploader + interactive cropper, custom palette tokens, clickable Sheet/Drive/Bill/Attachment links across Web, Mobile, and Gmail HTML alerts.
- **Cross-Platform Companion Stack**: Signed HMAC-SHA256 Apps Script bridge (`apps-script/bridge.gs`), TypeScript backend (`backend/`), and Expo SDK 52 Android/iOS app (`mobile/`) with offline queue & native Google Sign-In.

## Verified Test Coverage
- **Apps Script (`npm run verify`)**: `23` files syntax-checked, `45/45` simulated integration tests passing
- **Backend (`npm --prefix backend run verify`)**: `tsc --noEmit` + `3/3` API/Auth/Env tests passing
- **Mobile (`npm --prefix mobile run typecheck && npm --prefix mobile test`)**: `tsc --noEmit` + `2/2` Auth/OfflineQueue tests passing
