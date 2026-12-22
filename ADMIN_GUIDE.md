# SnapNPay — Complete Admin Guide (Simple & Step-by-Step)

Welcome to the **SnapNPay Admin Control Center**. Everything an administrator needs to manage staff, spreadsheets, Google Drive folders, dropdown options, claims, emails, and system health is on the **Web Portal** (`https://websnapnpay.vercel.app/` → **Admin** tab).

> **Why Web-Only for Admin?** Mobile apps (Android & iOS) are intentionally streamlined for **Employees** so submissions stay fast and lightweight. Admins/Finance can still **Approve**, **Flag Issue**, or **Delete** claims directly from **Submissions** if needed.

---

## Quick Map: What Each Admin Tab Does

| Tab | What You Can Control Here |
|---|---|
| **Users** | Add/edit staff, set initial sign-in password, send reset email, change roles, map Sheet tabs & Bills/Notes Drive folders, verify & create missing tabs/folders. |
| **Dropdown Lists** | Add, edit/rename, Enable/Disable, reorder (`↑` / `↓`), delete unused options, or auto-sync/repair from your Google Sheet for all 5 form dropdowns. |
| **Org & Rules** | Change App/Org name, logo, colors, currency, upload limits, OCR mode, payment proof rule, Main Google Sheet ID, and Root Drive Folder ID. |
| **Emails & Alerts** | Customize email layout, logo, header/button/accent colors, admin/finance/error alert recipients, toggles, live HTML preview, and templates. |
| **All Expenses** | Search/filter every claim, approve `Pending OCR` claims (individually or all at once), flag mismatches with a note, remove duplicate rows, and delete claims (Sheet + Drive). |
| **Activity Log** | Searchable timeline of every submission, approval, deletion, user edit, and settings change. |
| **System Health** | One-click health scan across Sheet, Drive, Users, Lists, Formulas, Registry, Security, Performance, and Notifications — with `Fix in ... →` shortcuts and one-click repair buttons. |
| **AI Operations** | Available exclusively to the owner account (`vishwajeetsrk@gmail.com`) for automated diagnostics, cell inspection, and receipt OCR analysis. |

---

## 1. Users: How to Add, Edit, Change Passwords, or Disable Staff

Open **Admin → Users**:

### A. Add a New Staff Member (or Auto-Fill Known Staff)
1. *(Optional)* Use **Quick Select / Auto-fill Staff Member** to pre-fill a known team member's Name, Work Email, Sheet Tab, Bills Folder, and Notes Folder.
2. Enter:
   - **Work Email \*** (must match their Google / login email)
   - **Full Name \***
   - **Role**: `EMPLOYEE`, `VIEWER`, `MANAGER`, `FINANCE`, or `ADMIN`
   - **Sheet Tab Name**: exact tab name in your Google Sheet (e.g., `Saru`)
   - **Bills Drive Folder ID (or URL)** & **GPay / Notes Folder ID (or URL)**
   - **Default Project (Autofill)** *(optional)*
   - **Sign-In Password (Optional • min 6 chars)**: enter a password here if you want to create or update their Email + Password login immediately in Firebase Auth *(requires `FIREBASE_SERVICE_ACCOUNT_JSON` / Firebase Admin configured on the backend; passwords are never stored in Google Sheets)*.
3. Keep **Account Active** checked and click **Save User**.

### B. Edit, Reset Password, or Disable a User
- **Edit details / folders / role:** Click **Edit** beside any user in **Organization Users**, update any field (or set a new password), and click **Save User**.
- **Send password reset link:** Click **Reset Password** beside any user to email them a password reset link.
- **Remove access safely:** Click **Edit** → uncheck **Account Active (can sign in & sync)** → click **Save User**. (Never delete historical tabs or rows; disabling blocks login immediately while preserving financial audit records.)

### C. Create Missing Tabs & Folders Automatically
- Click **Verify Drive & Sheet** (dry run) to check which tabs or Drive folders are missing.
- Click **Provision Missing Folders & Tabs** to auto-create any missing `bills/<User>`, `Gpay-Proofs_Notes/<User>`, or employee Sheet tabs from your template without touching existing data or formulas.

---

## 2. Dropdown Lists: How to Add, Edit, Enable/Disable, Reorder, or Delete

All 5 dropdown fields on the employee submission form are controlled dynamically in **Admin → Dropdown Lists**:
- **Type of expense** (Step 2)
- **Location** (Step 3)
- **CCI Name** (Step 4)
- **Mode of transport** (Step 5 — falls back to `App-based`, `Local`, `Scooter` if empty)
- **Project/Admin** (Step 10)

### A. Add a New Option
1. Open **Admin → Dropdown Lists**.
2. Choose the **Field** (e.g., `CCI Name` or `Mode of transport`).
3. Enter **Option Value \*** (exact text written to the Google Sheet).
4. Optionally enter **Display Label** (user-friendly text shown in the app/website).
5. Click **Add Option**.

### B. Edit / Rename an Option
1. Find the option (use the **Field** filter or **Search options…** box) and click **Edit**.
2. Update the **Option Value** or **Display Label** and click **Save Changes**.
   *(If an option is already used on past claims, SnapNPay protects historical financial data from accidental renames — **Disable** the old option and **Add** the new name instead.)*

### C. Enable or Disable an Option
- Click **Enable** or **Disable** on any row.
- You will see a spinning indicator (`Enabling…` / `Disabling…`) and a confirmation popup once saved.
- **Disabled** options are hidden immediately from new submissions on Web, Android, and iOS while keeping old claims intact.

### D. Reorder (`↑` / `↓`) or Delete
- Click **`↑`** or **`↓`** to change the order options appear in the form.
- Click the **Trash / Delete** button to permanently remove an **unused** option. *(Options used in past claims or marked as System options cannot be deleted — disable them instead.)*

### E. Sync & Repair from Google Sheet (Fixes Matrix Lists / Missing Options)
- Click **Sync & Repair from Sheet** at the top right of **Dropdown Options** if you pasted a new spreadsheet or multi-column lookup table into `SnapNPay_Lists` / `SnapNPay_Dropdowns`.
- SnapNPay automatically converts matrix-style `SnapNPay_Lists` tables (`Type of expense | Location | CCI Name | Mode of transport | Project/Admin` columns) into the canonical 13-column format (`Field | Value | Active | Source ...`) and imports Sheet DataValidations & side `Name of CCI` lookup columns.

---

## 3. Changing Your Main Google Sheet or Google Drive Root Folder

To connect SnapNPay to a brand-new or copied Google Sheet safely (without getting locked out):

1. **Share permissions first:** Open the Google Sheet (and Root Drive folder) → click **Share** → grant **Editor** access to the Google account that owns/deploys your **Apps Script** project (and your backend service account, if used).
2. **Switch inside Admin:**
   - Open **Admin → Org & Rules**.
   - Paste the new **Main Google Sheet ID (or URL)** and/or **Root Drive Folder ID (or URL)**.
   - Click **Save All Organization Rules**.
   - SnapNPay automatically runs `setupSnapNPay()` on the new sheet, ensures your Admin user exists in `SnapNPay_Users`, imports dropdowns, and links `Bills` / `Comments` headers on employee tabs.
3. **Verify:**
   - Click **Reload** in the Admin header, open **Admin → System Health**, and click **Create Missing Tabs & Repair Sheets** if any user tab is missing.
   - Click the **`Sheet`** and **`Drive`** buttons at the top right of Admin Control Center to confirm they open your new workbook and folder.

> **Important if you edit Apps Script code directly:** Whenever `app/*.gs` or `apps-script/bridge.gs` is updated in GitHub, run `clasp push --force` and deploy/update the Apps Script Web App deployment so Google Workspace runs the latest server logic. Also verify `SPREADSHEET_ID` in Apps Script **Project Settings → Script Properties** (and `GOOGLE_SPREADSHEET_ID` in Vercel Environment Variables, if set) matches your active workbook.

---

## 4. Organization Rules, OCR, & File Limits (`Org & Rules`)

In **Admin → Org & Rules**, you can change and immediately push across **Web, Android, and iOS**:
- **Identity & Theme:** App Name, Organization Name, Short Name, Tagline, Support Email, Website URL, Organization Logo URL (or upload `< 44 KB` image), Currency Symbol, Primary Color, Secondary Color.
- **Policies & Validation:**
  - **OCR Mode:** `MANUAL` *(fastest — 0s submit delay; review in All Expenses)*, `GEMINI_FREE`, `OCR_SPACE_FREE`, `WEBHOOK`, or `OFF`.
  - **Payment Proof Policy:** `OPTIONAL`, `REQUIRED_ON_MISMATCH`, or `ALWAYS_REQUIRED`.
  - **Max Amount (₹)**, **Max Receipts / Claim** (up to `5`), **Max File Size (MB)**.
  - Toggles: **Allow future expense dates**, **Require CCI Name for Travel claims**, **Require Project/Admin on every claim**.

---

## 5. Emails & Alerts (`Emails & Alerts`)

1. Choose **Email Design Layout** (`Modern Card`, `Banner Header`, `Compact Executive Table`), header/button/accent/canvas colors, logo visibility, quick link buttons (`Sheet / Drive / Bill / Comment`), and footer text.
2. Add comma-separated alert recipients for **Admin Alert Emails**, **Finance Alert Emails**, and **Error / Failure Alert Emails**, and toggle sync/mismatch/failure alerts.
3. Click **Save Email Design & Colors** and click **Send Test Email** to test live delivery via Gmail.
4. Edit **Subject & Body Templates** (`SUBMISSION_SYNCED` — employee-only confirmation, `MISMATCH_NEEDS_JUSTIFICATION`, `SUBMISSION_FAILED`, `NOTIFICATION_TEST`) with live HTML preview on the right.

---

## 5A. Weekly Saturday Sum & Template Tab Rules

- **New Employee Tabs (`New Template`):** Whenever a user's Sheet tab does not exist yet, SnapNPay copies your template (`New Template`), clears non-formula sample Row 3+ values (preserving Row 3 `=SUM(...)` summary formulas, formatting, and dropdown validations), and links `Bills` and `Comments` headers to that employee's own `driveFolderId` and `notesFolderId`.
- **Existing Tabs Preserved:** If a user's tab already exists with data, SnapNPay never deletes or overwrites rows and appends new expenses onto the next blank row.
- **Automatic Saturday Weekly Sum (`Raised on dd/mm/yyyy`):** `ensureWeeklySaturdayTrigger_()` (created by `setupSnapNPay()`) schedules `runWeeklySaturdayReimbursementSummary` every Saturday night (`Asia/Kolkata`). For each active employee tab, if new expenses were submitted since the last `Raised on ...` row, SnapNPay appends `Raised on dd/mm/yyyy` in `Expense Details` and `=SUM(H...:H...)` in `Total Expense Claim Amount (INR)` on the next blank row; tabs with zero new expenses are skipped automatically. Future Monday–Friday claims write below the previous `Raised on ...` row.

---

## 6. Reviewing, Approving, Flagging, & Deleting Expenses (`All Expenses`)

1. **Summary Cards:** Filter instantly by **Submitted**, **Synced**, **Pending OCR**, or **Needs Explanation**, or search by employee name, Reimbursement ID, or category.
2. **Approve (Match):** Marks a `PENDING` or `MISMATCH` claim as `MATCH` and updates both the portal and the Sheet cell note. Use **Approve Pending OCR (N)** to batch-approve pending claims.
3. **Flag Issue:** Prompts for a reason, marks the claim `NEEDS_JUSTIFICATION`, and emails the employee so they can edit all fields and resubmit.
4. **Delete (`Delete` button):**
   - Permanently deletes the exact matching row from the employee's Google Sheet tab (updating `TargetRow` on shifted rows).
   - Moves **only that claim's** linked Bill(s), Payment Proof, and Comment Photo in Google Drive to Trash.
   - Marks the row `DELETED_BY_ADMIN` in `SnapNPay_Registry` while preserving an immutable `SnapNPay_Audit` log entry.
5. **Remove Duplicates:** Scans for duplicate claims / row conflicts and cleans them safely.

---

## 7. System Health & Troubleshooting (`System Health`)

- **Quick Check:** Fast status check across Configuration, Spreadsheet, Drive, Gmail, Users, Dropdowns, Templates, Registry, Security, Performance, and Notifications.
- **Full Workbook & Formula Scan:** Deep-checks every employee Sheet tab for headers, summary formulas (`=SUM(...)`), and DataValidations.
- **`Fix in Users →` / `Fix in Lists →` / `Fix in Org & Rules →`:** Jumps straight to the exact tab that needs attention (for example, `1 missing tab` → click **Fix in Users →** → **Provision Missing Folders & Tabs**, or **Create Missing Tabs & Repair Sheets** right inside System Health).
- **Mark Notes Resolved:** Clears resolved warning notes from `SnapNPay_Notes`.

---

## Quick Checklist: "What Am I Missing?"

If something doesn't appear right away on Web or Mobile, check these 5 things in order:

1. **Apps Script Deployment Up to Date?** Did you push (`clasp push --force`) and update the Apps Script Web App deployment after pulling the latest code from GitHub?
2. **Sheet & Drive Shared?** Does your Apps Script owner account have **Editor** permission on your active Google Sheet ID and Root Drive Folder ID?
3. **System Health Green?** Open **Admin → System Health** — if **Users** shows missing tabs, click **Create Missing Tabs & Repair Sheets**; if **Dropdowns** shows `0 active options`, open **Admin → Dropdown Lists** and click **Sync & Repair from Sheet**.
4. **Admin Email in `SnapNPay_Users`?** Verify your Admin email (`Role = ADMIN`, `Active = TRUE`) exists on the active spreadsheet's `SnapNPay_Users` tab so you never get `403 Access Denied`.
5. **Password Creation Ready?** To let Admins set user passwords directly inside **Add / Edit Staff User**, make sure `FIREBASE_SERVICE_ACCOUNT_JSON` (or Firebase Admin credentials) is configured in your Vercel backend environment variables.
