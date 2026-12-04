# SnapNPay — Troubleshooting Runbook

| Error / Symptom | Root Cause | Resolution |
|---|---|---|
| `Google account identity is unavailable` | Web App deployment access/execution settings prevent `Session.getActiveUser().getEmail()` from resolving, or opened outside Workspace domain | In Apps Script Deployments, set **Execute as: Me** and **Who has access: Anyone within `<Workspace Domain>`**. Re-test with a logged-in Workspace user. |
| `Only official work email accounts are allowed.` | Signed-in user email domain does not match `ALLOWED_DOMAIN` Script Property | Verify user signed in with work Google account (not personal `@gmail.com`), or check `ALLOWED_DOMAIN` in Script Properties. |
| `Your Google account is not authorized for SnapNPay.` | Email missing from `SnapNPay_Users` or `Active` is `FALSE` | Add/activate the user row in **Admin → Users** or `SnapNPay_Users`. |
| `<KEY> is not configured in Script Properties.` | Missing `SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, or `ALLOWED_DOMAIN` | Set the key under Apps Script **Project Settings → Script Properties**. |
| `User is authorized but SheetName or DriveFolderId is not configured.` | Blank `SheetName` or `DriveFolderId` in `SnapNPay_Users` | Populate both columns for the employee and run **Verify Mappings**. |
| `Mapped Google Drive folder ... is missing or inaccessible` | Invalid Drive folder ID, deleted folder, or execution account lacks Drive Editor rights | Share the folder with the Apps Script deployment owner account (Editor) or update `DriveFolderId` in `SnapNPay_Users`, then click **Retry** on the failed entry. |
| `Employee sheet "<name>" does not exist.` | `SheetName` spelling/case mismatch with actual workbook tab | Match `SnapNPay_Users.SheetName` character-for-character to the tab name (no trailing spaces), then **Retry** the `FAILED_RETRYABLE` entry. |
| `File content does not match expected format` | Renamed file (e.g. HTML/HEIC renamed to `.jpg`) or unsupported file bytes | Upload a genuine `JPEG`, `PNG`, `WEBP`, or `PDF` receipt. |
| `Amount mismatch detected` when OCR is enabled | Entered amount differs from OCR total beyond `OCR_TOLERANCE_INR` | User enters justification comments (and GPay screenshot if required) to complete sync. |
| `AmountCheck` stays `PENDING` | `OCR_MODE=MANUAL`, OCR webhook failed, or OCR confidence `< OCR_CONFIDENCE_THRESHOLD` | Expected safe fallback (prevents false `MATCH`). Admin can inspect the bill and click **Verify Amount** in Admin Center. |
| Status shows `SYNCED_NOTIFICATION_FAILED` | Sheet row & Drive upload succeeded, but `MailApp.sendEmail` failed or quota exceeded | Do **not** resubmit. Click **Retry** — SnapNPay resends the email without creating another Sheet row. |
| Sheet Data Validation warning/error on write | Tab has restrictive Excel/Sheets data validation (e.g. legacy `Intercity Travel` or `Expense Details` dropdown) | Ensure row is appended after historical data (`SheetService.gs` automatically maps known DV list matches); relax rigid `Expense Details` dropdowns in the workbook if needed. |
