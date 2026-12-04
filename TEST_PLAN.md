# SnapNPay — Test Plan & Verification Matrix

## 1. Automated Local Verification Suite

Run before every commit or `clasp push`:

```powershell
npm run verify
```

Executed checks:
- `scripts/check-syntax.js`: Parses all `app/*.gs`, `web/Index.html` `<script>` blocks, `appsscript.json`, and `config/*.json`.
- `tests/snapnpay.test.js` (backed by `tests/gas_harness.js`): Executes the real `.gs` files against an in-memory Apps Script runtime simulator covering 28 verification scenarios across 18 automated tests:

| Scenario | Automated Test Coverage |
|---|---|
| Authorized vs. unauthorized domain / unlisted / blank identity | Test `1, 2 & 25` |
| Duplicate `clientRequestId` double-submit protection | Test `3` |
| Simultaneous multi-user submissions & lock balance | Test `4` |
| Missing employee Sheet/Drive mapping | Test `5 & 6` |
| Missing/inaccessible Drive folder + resume same ID after fix | Test `5 & 6` |
| Missing bill, spoofed HTML-as-JPEG, unsupported MIME, oversized (>8 MB) bill | Test `7 & 8` |
| Sheet write failure after Drive upload + retry without duplicate upload/ID | Test `9, 10 & 15` |
| Gmail failure preserving financial record + email-only retry | Test `11` |
| OCR HTTP 500, unreadable amount, low confidence (<0.80), exact MATCH, MISMATCH + GPay + idempotent `updateJustification` | Test `12, 13 & 14` |
| Multi-bill OCR sum MATCH and partial multi-bill failure safety | Test `22` |
| Summary formula preservation (`Q3:S3`, `N2:P2`, `G8=F3`) & protected finance fields | Test `16, 17 & 20` |
| Workbook layout compatibility (`LayoutA`, `LayoutB`, `LayoutC`, `LayoutD` DV, `VALUE_IN_RANGE` trailing space, `RichTextValue` multi-bill links, side tables) | Test `16, 17, 20, 23 & 24` |
| Client identity / Sheet tab / Drive folder spoofing ignored | Test `18 & 19` |
| Company handover portability, Admin RBAC, JSON list import, email templates & maintenance mode | Test `21 & 23` |

## 2. Live Workspace STAGING Acceptance Gate (Manual UAT)

Before promoting from `SnapNPay-STAGING` to `SnapNPay-PROD`:
1. Log in from **2–3 real company Workspace accounts** simultaneously and submit expenses within the same 5-second window; confirm unique `RNP-*` IDs, correct tabs, correct Drive folders, and zero row collisions.
2. Verify `Bills` cell multi-line links open cleanly in Google Drive from Google Sheets.
3. Verify an account outside `ALLOWED_DOMAIN` or marked `Active = FALSE` is blocked.
4. Trigger a test `MISMATCH` (in `WEBHOOK` test mode) and confirm justification comments + optional/required GPay proof workflow.
5. Verify an employee with finance-protected ranges cannot modify finance columns while Web App execution account writes only app-owned columns.
6. Confirm Admin **Verify Mappings** and **Send Test Email** succeed.
