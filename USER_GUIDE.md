# SnapNPay — Employee User Guide

This guide explains how teammates open SnapNPay, submit expenses, handle amount mismatches, track history, and retry failed submissions.

---

## 1. Signing In & Opening the App

1. Open the SnapNPay Web App URL shared by your administrator on your phone or desktop browser.
2. Sign in using your **official company Google Workspace account** (personal `@gmail.com` accounts are blocked).
3. Wait for the identity banner at the top to show:
   `Signed in as <Your Name> (<your-work-email>) — Role: EMPLOYEE`
   - You do **not** pick your name, target Sheet tab, or Drive folder—SnapNPay routes them automatically on the server from your work email.
   - If you see `"Your Google account is not authorized for SnapNPay"` or `"Google account identity is unavailable"`, see **Section 6** below.

---

## 2. How to Submit a New Reimbursement

Under **Submit & My Entries → New Reimbursement**:

1. **Date \***: Defaults to today's date (`YYYY-MM-DD`). Change it to the actual date of the expense (future dates are blocked unless enabled by policy).
2. **Amount (INR) \***: Enter the positive numeric amount you paid (up to 2 decimal places, e.g. `250` or `145.50`).
3. **Type of expense \***: Select from the approved dropdown list (e.g. `Intracity`, `Intercity`, `Food Allowance`, `Accommodation`, `Worshop / Trainings`).
4. **Location \***: Select the city code from the dropdown (e.g. `BLR`, `CHN`, `COK`, `DEL`, `HYD`, `KOL`, `MUM`).
5. **CCI Name** *(optional unless required by org policy)*: Select the Child Care Institution if the expense relates to a visit.
6. **Mode of transport** *(optional)*: Select how you traveled (`App-based`, `Bike`, `Bus`, `Local`, `Scooter`).
7. **Project / Admin**: Pre-filled with your default project if configured; change if the expense belongs to another project.
8. **Expense details \***: Enter a clear description (for example: `Auto: Home to CCI`).
9. **Bill(s) \***: Tap **Choose Files** to take a photo with your phone camera or select 1 or more existing bill files (`JPEG`, `PNG`, `WEBP`, or `PDF`, within the size/count limit shown next to the label—default `8 MB` each, up to `5` files).
10. **Comments** *(optional)*: Add any helpful context for finance.
11. **GPay / Payment screenshot** *(optional)*: Attach payment proof if paying without a printed receipt or if asked by policy.
12. Tap **Submit reimbursement** once and wait until the button finishes processing.
    - Never worry about accidental double-clicks: SnapNPay locks the button during upload and uses an idempotency request ID (`clientRequestId`) so duplicate taps never create two entries.

---

## 3. What Happens After You Submit

When your submission succeeds:
- SnapNPay generates a permanent unique **Reimbursement ID** (`RNP-YYYYMMDD-XXXXXXXX`).
- Your bill file(s) are saved directly into **your mapped Google Drive folder**.
- A new row is safely added to the next blank row of **your Google Sheet tab** with clickable Google Drive link(s) in the `Bills` column.
- You receive a confirmation email (if employee notifications are enabled).
- Your new entry appears immediately under **My Submissions**.

---

## 4. Handling an Amount Mismatch (`NEEDS_JUSTIFICATION`)

When automated OCR is enabled and detects that the bill total differs from your entered amount:
1. SnapNPay saves your uploaded bill in Drive and pauses before writing to your Sheet tab with status **`NEEDS_JUSTIFICATION`**.
2. The **Amount Mismatch Justification** card opens automatically showing the detected bill OCR amount and difference:
   - Enter a clear explanation in **Why is the bill amount different? \*** (for example: `Toll + waiting charge included` or `Shared ride split`).
   - Attach a **GPay / Payment screenshot** (optional unless marked `* required on mismatch` by your organization).
   - Tap **Complete justification**.
3. If you closed the page before completing justification, open **My Submissions** later and click **Add Justification** next to that `NEEDS_JUSTIFICATION` entry.

---

## 5. Checking Status & Retrying Failures (`My Submissions`)

Every entry under **My Submissions** shows its Reimbursement ID, date, amount, status badge, and clickable `Bill` link(s):

| Status | Meaning | Action Needed |
|---|---|---|
| `SYNCED` | Bill uploaded to Drive, row added to your Sheet tab, email sent | Done |
| `PENDING` *(AmountCheck)* | `OCR_MODE=MANUAL`, OCR unavailable, or low OCR confidence; awaiting finance/admin verification | None unless asked by finance |
| `NEEDS_JUSTIFICATION` | Amount differs from OCR reading | Click **Add Justification** and submit comments |
| `SYNCED_NOTIFICATION_FAILED` | Sheet row and Drive upload succeeded, but email failed | Click **Retry** to resend email (never creates a duplicate Sheet row) |
| `FAILED_RETRYABLE` | Temporary Drive or Sheet error interrupted processing | Click **Retry** once the issue is resolved (or resubmit if the bill never uploaded) |

---

## 6. Common Employee Errors

- **`Only official work email accounts are allowed`**: Switch browser profiles to your work Google Workspace account.
- **`Your Google account is not authorized for SnapNPay`**: Ask your administrator to add/activate your work email in `SnapNPay_Users`.
- **`User is authorized but SheetName or DriveFolderId is not configured`**: Ask your administrator to map your workbook tab and Drive folder in the Admin Center.
- **`File content does not match expected format` / `Unsupported file type`**: Upload a real `JPEG`, `PNG`, `WEBP`, or `PDF` file (not an HTML page or unsupported format).
- **`File ... exceeds the configured 8 MB limit`**: Compress or take a standard-resolution photo and re-upload.
