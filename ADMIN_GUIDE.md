# SnapNPay — Administrator & Operations Guide (Step-by-Step)

This guide covers how administrators manage users, reimbursement spreadsheets, Google Drive folders, dropdown options, expense approvals, deletions, email alerts, and system health.

> **Access:** Admin features are available in the **Web Portal → Admin** tab (`Admin Control Center`) for users with `Role = ADMIN`, `FINANCE`, or `SUPER_ADMIN` (`Active = TRUE`). Quick review actions (`Approve (Match)`, `Flag Issue`, `Delete`) are also available directly on submissions for Admin/Finance users.

---

## 1. What Happens When an Admin Deletes an Expense (`Delete`)

Clicking **Delete** (available on **Web → Admin → All Expenses** in both the desktop table and mobile card view, on **Web → Submissions**, and on **Mobile → Expense Details**) performs a coordinated, verified cleanup across **Google Sheet + Google Drive + Registry**:

1. **Deletes the Google Sheet row:** Locates the exact row in the employee's Sheet tab matching that `Reimbursement ID` and deletes that row from the spreadsheet (and shifts `TargetRow` references for subsequent rows automatically).
2. **Trashes ONLY that claim's Drive files:** Moves that expense's linked **Bill(s)**, **Payment Proof**, and **Comment Photo** to Google Drive Trash. Other expenses' files and folders are untouched.
3. **Marks Registry & Preserves Audit Log:** Updates the claim in `SnapNPay_Registry` to `DELETED_BY_ADMIN` and writes an immutable `EXPENSE_DELETED_BY_ADMIN` entry in `SnapNPay_Audit` so finance history remains traceable.

---

## 2. How to Change the Main Reimbursement Google Sheet

1. Open the **Web Portal** as an Admin and click **Admin → Org & Rules**.
2. Find **Main Google Sheet ID (or URL)**.
3. Paste the new Google Sheet **URL** or **Spreadsheet ID** (for example: `https://docs.google.com/spreadsheets/d/<ID>/edit`).
4. Click **Save All Organization Rules**.
5. *(Recommended)* Open **Admin → System Health**, click **Provision Missing Folders & Tabs**, and verify that all active staff tabs and `SnapNPay_*` system tabs exist cleanly (`PASS`).

> **Note for Apps Script / Server Owner:** Ensure the Apps Script deployment account and backend service account have **Editor** access to the new Google Sheet. If migrating to a brand-new Apps Script project, also update `SPREADSHEET_ID` in **Apps Script → Project Settings → Script Properties**.

---

## 3. How to Change the Bills Folder (Root or Per-User)

### A. Change the Root Google Drive Folder (Organization-wide)
1. Go to **Admin → Org & Rules**.
2. Update **Root Drive Folder ID (or URL)** with the new Drive folder URL or ID.
3. Click **Save All Organization Rules**.
4. Open **Admin → System Health** and click **Verify Drive & Sheet** / **Provision Missing Folders & Tabs** so `bills/`, `Gpay-Proofs_Notes/`, `Assets/`, `Logs/`, and `brand/` are verified inside the new root.

### B. Change a Specific User's Bills or Notes Folder
1. Go to **Admin → Users**.
2. Find the user and click **Edit** (or choose them from **Quick Select / Auto-fill Staff Member**).
3. Paste the new folder URL or ID into **Bills Drive Folder ID (or URL)** and/or **GPay / Notes Folder ID (or URL)**.
4. Click **Save User**. New receipts uploaded by that employee immediately route to the updated Drive folder (existing historical files remain safe in their old folder).

---

## 4. How to Add, Edit, or Disable Dropdown List Options

1. Go to **Admin → Dropdown Lists**.
2. **Add an option:**
   - Choose the **Field** (`Type of expense`, `Location`, `CCI Name`, `Mode of transport`, or `Project/Admin`).
   - Type the new **Value**.
   - Click **Add Option**.
3. **Disable / Enable an option:**
   - Find any option in the **Dropdown Options** table and click **Disable** or **Enable**.
   - Always **Disable** retired options instead of deleting historical spreadsheet entries.
4. Changes increment `config_version` automatically and sync to Web, Android, and iOS within seconds.

---

## 5. How Users Are Checked & Created (`SnapNPay_Users`)

When saving or adding a user in **Admin → Users**:
- SnapNPay checks `SnapNPay_Users` **first by Email**, and if no email match exists yet, **checks pre-mapped staff rows by `User Name` / `Name` / `Sheet Tab Name`** (such as pre-mapped employee tabs with blank emails).
- If a pre-mapped row exists, SnapNPay updates that existing row in place instead of creating a duplicate row, and automatically attaches clickable `Sheet Tab`, `Bills Folder`, and `Notes Folder` links.

---

## 6. Next Blank Row Guarantee & Comments Cell Notes

- **Next Blank Row Rule (All Columns Checked):** Before writing a new expense, `SheetWriter` scans **every column across the entire row** (Team columns, Formulas, Notes, and Finance columns) from the bottom up above any `Total` / `Raised on ...` summary footer. If **any column** has a value, formula, or note, that row is treated as **not empty**, and the new claim goes strictly to the next completely blank row (inserting a fresh formatted row above the footer if needed).
- **Comments Cell Note (Hover Audit Marker):** When a claim (or Comment Photo) is written, the cell displays your clean comment or clickable **`Comment Photo Attached`** link, while a silent **Google Sheets Cell Note** (black corner triangle) stores the audit metadata (`[SnapNPay RNP-...]`, `Amount Check`, `Entered`, `Bill File`, `OCR Amount`, and `Updated` timestamp). This keeps the table clean while letting SnapNPay verify exact row ownership on Edit and Delete.

---

## 7. Reviewing & Approving Claims (`All Expenses` / `Pending OCR`)

- Open **Admin → All Expenses** (or **Submissions**):
  - **Approve (Match):** Marks a `PENDING` or `MISMATCH` claim as `MATCH` and notifies the employee.
  - **Approve Pending OCR (N):** One-click batch approval for all listed `Check: PENDING` claims.
  - **Flag Issue:** Sends an issue note to the employee via email & in-app alert so they can edit all 9 fields and resubmit.
  - **Delete:** Permanently deletes the Sheet row and trashes linked Drive files while retaining `SnapNPay_Audit`.
