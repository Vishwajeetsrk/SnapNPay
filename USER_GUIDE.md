# SnapNPay — Employee User Guide (Web, Android & iOS)

This guide explains how teammates sign in, submit expenses, upload bills, edit/resubmit claims, and check status across the **Website** and **Android / iOS Apps**.

---

## 1. Signing In

1. Open the SnapNPay Web Portal or Mobile App.
2. Sign in using your **official work account** (`@godreams.org` or an authorized email added by Admin) via:
   - **Continue with Google**, or
   - **Work Email + Password** *(use **Forgot Password** to set/reset your password anytime)*.
3. Your Name, Role, Sheet Tab, and Drive Bills/Notes folders are linked automatically — you never have to select them manually.

---

## 2. Submitting a New Expense (11 Guided Steps)

Tap **New Expense** (`+ New` on mobile) and complete the 10 user-entered fields, then review and submit:

1. **Date:** Pick from the **Dark Glass Calendar** (with Monday–Sunday grid, Saturday weekly-sum indicators, `Today` / `Yesterday` quick pills, and `DD-MM-YYYY` input) — future dates are disabled automatically unless allowed by Admin.
2. **Type of Expense:** Choose one from the active dropdown list (e.g., `Accommodation`, `Food Allowance`, `Intercity`, `Intracity`, `Worshop / Trainings`).
3. **Location:** Choose one city/location (e.g., `BLR`, `CHN`, `COK`, `DEL`, `HYD`, `KOL`, `MUM`).
4. **CCI Name:** Select the Child Care Institution (or leave blank unless required for Travel claims by policy).
5. **Mode of Transport:** Choose an active transport option (defaults to `App-based`, `Local`, or `Scooter`, or any option configured by Admin; optional unless policy requires it).
6. **Expense Details:** Short description (e.g., `Bus: BLR to COK`, `Lunch`, `Scooter`).
7. **Bills (Up to 5 files):**
   - Take a photo with **Camera** or choose from **Gallery / PDF** (`JPG`, `JPEG`, `PNG`, `WebP`, `PDF`, max 5 files).
   - Preview thumbnails and remove/crop/rotate before submitting.
8. **Amount (INR):** Total claimed amount.
9. **Comments & Comment Photo (Optional):**
   - Add an optional note for Finance, and optionally attach 1 **Comment / Note photo**.
   - In Google Sheet, the Comments cell shows your comment (or `Comment Photo Attached` with a clickable Drive link to the photo).
10. **Project / Admin:** Select your Project / Admin (pre-filled if your account has a Default Project).
11. **Review & Submit:**
   - Review all fields and bill previews, then tap **Submit Expense**.
   - Real byte-by-byte upload progress (`1%–100%`) shows bills uploading (maximum 2 at a time) and verifying in Google Drive + Google Sheet.
   - If you are offline or a temporary workspace timeout happens, SnapNPay keeps your claim safely saved on your device (`Retry Now`) so you can retry without creating duplicate Sheet rows.

---

## 3. What Happens After You Submit

- A unique **Reimbursement ID** (`RNP-YYYYMMDD-XXXXXXXX`) is generated.
- Bill files are uploaded to your private **`bills/<Your Name>`** Google Drive folder.
- Any Comment Photo is uploaded to your **`Gpay-Proofs_Notes/<Your Name>`** Drive folder.
- A new row is safely written to the **next completely blank row** (above any `Total` / `Raised on ...` summary footer) in your Sheet tab, with clickable `Bill` and `Comment` Drive links.
- Confirmation emails with full details and links are sent only to you (your email address).
- Every **Saturday**, SnapNPay automatically totals unclosed expenses in your tab onto the next blank row as `Raised on dd/mm/yyyy` (skipped automatically if you submitted no expenses since the last Saturday closeout).

---

## 4. Tracking, Editing & Fixing Issues (`My Submissions`)

Open **Submissions** (`My Submissions`) to view all your claims, search, filter by status, or open Sheet & Receipt links:

| Status / Check | Meaning | What You Can Do |
|---|---|---|
| `SYNCED` (Green) | Safely uploaded to Drive and recorded in Google Sheet | Open `Open Sheet Row`, `View Receipt`, or `View Comment Photo` |
| `Check: PENDING` | Submitted and awaiting Admin/Finance approval | Tap **Edit & Resubmit** before approval if you need to update any field |
| `Check: MATCH` (Green) | Approved / Matched by Admin | Locked for editing (`Approved • Edit Locked`) |
| `NEEDS_JUSTIFICATION` / `MISMATCH` | Admin flagged an issue or OCR found a difference | Tap **Edit & Resubmit** to update any of the 9 fields (Date, Type, Location, CCI, Transport, Project, Amount, Details, Comments) or add a justification |
| `FAILED_RETRYABLE` | Temporary connection/workspace interruption | Tap **Retry Sync** (never creates duplicates) |
