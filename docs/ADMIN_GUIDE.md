# SnapNPay — Administrator Guide

**Manage users, dropdowns, organization settings, integrations, reimbursements, and system health**

| Document Info | Value |
| :--- | :--- |
| **Version** | 2.4.0 |
| **Date** | 2026-12-03 |
| **Application Version** | v2.4.0 (`@14`) |
| **Environment** | DEV / STAGING / PRODUCTION |
| **Last Updated** | 2026-12-03 |

---

## Feature Availability at a Glance

### CURRENTLY AVAILABLE
- **Team & Access (`Users`)**: Add/edit users, assign `EMPLOYEE` / `ADMIN` / `FINANCE` roles, map Sheet tabs & Drive folders, create missing tabs or Drive folders, and check mappings.
- **Form Dropdown Options (`Lists`)**: Add, edit, enable/disable, reorder (`↑`/`↓`), search, filter, see usage count, permanently delete unused options, preview & import (`JSON`, `CSV`, `LINES`), export (`CSV`, `JSON`), and sync from workbook.
- **Organization & Rules (`Organization & Rules`)**: Configure App Name, Organization Name, Logo URL, Primary & Secondary Colors (with live preview & contrast warning), Currency, Upload Limits, GPay/Mismatch Policies, OCR Mode, Notification Recipients, and Maintenance Mode, plus `Reset to Safe Defaults`.
- **Email Templates (`Emails`)**: Enable/disable, edit, preview, validate placeholders, and send a **Test Email**.
- **Entries & Audit (`Entries & Audit`)**: Search/filter all reimbursements, retry failed jobs, manually verify bill amounts, and browse paginated Audit Timeline.
- **System Health (`System Health`)**: 12-category Health Check (`PASS`/`WARNING`/`ERROR`/`CRITICAL`), Error Center with deduplicated issues & targeted fix actions, and Dry-Run Workbook Analyzer + Safe Sheet Repair.

### NOT CURRENTLY AVAILABLE / DEPENDS ON CONFIGURATION
- **Automated OCR verification**: Requires `OCR_MODE = WEBHOOK` and valid webhook/API key settings; defaults to `MANUAL`.
- **Multi-level approval workflows inside the portal**: Currently Finance teams review synced rows in the reimbursement workbook.

### FUTURE FEATURES (Not Yet Available)
- Bulk CSV user import
- Google Chat / Slack notifications
- Scheduled automated backups

---

## 1. Admin Responsibilities

As a SnapNPay Administrator, you manage:
- User accounts and roles (`EMPLOYEE`, `ADMIN`, `FINANCE`)
- Employee reimbursement Sheet tab and Drive folder mappings
- Form dropdown options (`Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Project/Admin`)
- Organization branding, currency, upload rules, and policies
- Email notification templates and recipient lists
- Reimbursements, manual bill verifications, and failed-job retries
- System health checks, deduplicated issue logs, and safe workbook repairs
- Audit history review and production handover readiness

---

## 2. Admin Center Overview

Click **Admin** in the top navigation bar to open the **Admin Center**. The top action row gives you quick access to:
- **Health Check** *(Primary)*: Runs the 12-category system check.
- **Analyze Workbook** *(Secondary)*: Runs a safe dry-run scan of employee tabs.
- **Reload** *(Secondary)*: Refreshes the active admin section.
- **Test Email** *(Tertiary)*: Sends a test email to configured Admin recipients.

| Admin Tab | What it does | When to use it |
| :--- | :--- | :--- |
| **Users** | Manage team members, roles, Sheet tabs, and Drive folders | Onboarding/offboarding staff or fixing user mappings |
| **Lists** | Manage all employee form dropdown options | Adding/disabling categories, reordering, or exporting lists |
| **Organization & Rules** | Configure branding, colors, upload limits, policies, notifications, maintenance | Setting up company identity, rules, or Maintenance Mode |
| **Emails** | Edit, preview, and toggle automated email templates | Customizing notification wording or recipient rules |
| **Entries & Audit** | Review all claims, retry failures, verify amounts, search audit history | Daily reimbursement review and audit tracing |
| **System Health** | View 12-category health status and deduplicated Error Center | Daily health checks and investigating system warnings/errors |

---

## 3. Users & User Mapping

### How to Add or Edit a User
1. Open **Admin → Users**.
2. To edit an existing user, select them from **Select Existing User** (or click **Edit** on their row). To add a new user, enter their **Work Email** and **Full Name**.
3. Choose their **Role**:
   - **EMPLOYEE**: Can submit claims and view **My Submissions** only.
   - **FINANCE**: Can access Admin Center and manage finance/admin workflows.
   - **ADMIN**: Full Admin Center access.
4. Select or create their **Target Sheet Tab Name** (click **Create Missing Tab** if they don't have a tab yet).
5. Select their **Drive Folder** or paste a Google Drive folder link/ID (or click **Create Folder** to generate one automatically).
6. Optionally set a **Default Project** and ensure **Active User** is checked.
7. Click **Save User**.

> [!WARNING]
> **Verify Mappings Before Production:** "If the Sheet or Drive mapping is incorrect, the reimbursement may be saved to the wrong location. Always verify mappings before production use." Click **Verify Mappings** in the Users section to confirm every active user's Sheet tab and Drive folder are accessible.

---

## 4. Dropdown Management (`Lists`)

Admins manage all 5 employee form dropdowns without editing code:
- **Type of Expense**
- **Location**
- **CCI Name**
- **Mode of Transport**
- **Project / Admin**

### What You Can Do
- **Add Option**: Enter one or more values (one per line) and click **Add Option**.
- **Edit Option**: Click **Edit** to change `Field`, `Value`, `Display Label`, `Sort Order`, `Notes`, or `Active` status.
- **Enable / Disable**: Hide an option from new employee submissions without breaking historical records.
- **Reorder (`↑` / `↓`)**: Move options up or down. The employee form always displays active options sorted from lowest `Sort Order` to highest.
- **Search & Filter**: Filter by category chips (`All`, `Type`, `Location`, `CCI`, `Transport`, `Project`), status/source (`Active Only`, `Disabled Only`, `Admin Added`, `Workbook`, `Imported`, `System`), or keyword search.
- **View Usage Count**: See how many existing reimbursements use each option (`Used by X reimbursement(s)`).
- **Delete (Unused Only)**: Permanent deletion is only available when `Usage Count = 0` and the option is not a System option.
- **Bulk Import with Preview**: Paste `JSON`, `CSV`, or Excel lines, click **Preview Import** to see `New`, `Duplicate in paste`, `Already exists`, and `Will disable` counts, then click **Import**.
- **Export (`CSV` / `JSON`)**: Download a full backup of all dropdown options for handover or archiving.
- **Sync from Workbook**: Imports dropdown validations from existing workbook tabs without overwriting `ADMIN`-managed options.

### Step-by-Step: Add a Dropdown Option
1. Open **Admin → Lists**.
2. Select the target **Field** (category).
3. Type the option name in **Value(s)**.
4. Click **Add Option**.
5. *(Optional)* Click **Edit** on the new row to set a custom **Display Label**, **Sort Order**, or **Notes**.
6. Switch to **Expenses** to verify the new option appears immediately (no code deployment needed).

### Editing Existing Options (Protecting Historical Data)
If an option has `Usage Count > 0`, SnapNPay warns: *"This option is already used by existing reimbursements. Disabling is safer than changing historical data."*

**Recommended workflow:**
1. Click **Edit** on the old option.
2. Enter the new option name in **Value** and click **Disable & Create New Option** (or disable the old option and add the new one).
3. Historical claims keep the original value, while new submissions see only the new option.

---

## 5. Organization & Rules (Branding, Policies & System)

Open **Admin → Organization & Rules** to manage grouped settings:

### Branding & Validation
- **App Name**: Shown in the header and browser title (2–60 characters; punctuation-only placeholders like `.` are blocked; defaults safely to `SnapNPay`).
- **Organization Name & Short Name**: Your company name (e.g., `Guardians of Dreams`) and 2-letter icon fallback (`SN` if no logo is set). Legacy names like `Learnify AI` are flagged.
- **Tagline & Support Email**: In `PRODUCTION`, use an official organization email (personal `@gmail.com` triggers a developer-resource warning).
- **Primary & Secondary Color**: Use the color picker or enter a 6-digit hex code (e.g., `#347A3D`). The **Live Branding Preview** updates immediately and warns if contrast is low.
- **Logo URL (HTTPS)**: Must start with `https://`. If empty or broken, the `SN` fallback icon is shown automatically.
- **Unsaved Changes & Reset**: Leaving the tab with unsaved edits prompts for confirmation. Click **Reset to Safe Defaults** to reset only branding settings without touching users, claims, or audit history.

### Currency, Upload Rules, Finance Rules, OCR, Notifications & System
- **Currency**: Currency code (e.g., `INR`) and symbol (`₹`).
- **Upload Rules**: Maximum file size (`MB`) and allowed file types (`JPEG`, `PNG`, `WEBP`, `PDF`).
- **Reimbursement Rules**: `GPay / Payment Proof Policy` (`Optional`, `Required on Mismatch`, `Always Required`) and `Explicit Confirm on Mismatch`.
- **OCR**: `Manual Review`, `Automated Webhook OCR`, or `Disabled`, plus confidence threshold and tolerance.
- **Notifications**: Comma-separated `Admin Emails`, `Finance Emails`, and `Failure Emails`.
- **Storage**: Shared GPay, Bill Root, and Archive Drive folder links/IDs.
- **System**: `Maintenance Mode` (`Live` vs. `Paused`) and custom maintenance message.

---

## 6. Emails & Test Notifications

Open **Admin → Emails** to view template cards (`SUBMISSION_SYNCED` — confirmation sent only to the submitting employee, `MISMATCH_NEEDS_JUSTIFICATION`, `SUBMISSION_FAILED`, `NOTIFICATION_TEST`). Each card lets you **Edit**, **Preview**, or **Enable/Disable**.

### Fixing `"Notification Test Cannot Run — No valid ADMIN recipient is configured"`
Never ignore this warning:
1. Click **Configure Recipients** on the warning banner (or open **Admin → Organization & Rules → Notifications**).
2. Enter at least one valid email under **Admin Emails** (or ensure an active `ADMIN` user exists in **Users**).
3. Click **Save All Rules & System Settings**.
4. Click **Test Email** in the Admin header to verify delivery.

---

## 7. Drive & Sheet Management

- **Drive**: Stores uploaded bills and optional payment proofs in each employee's mapped Drive folder. Always verify Drive folder mappings before production submissions.
- **Sheets**: Each employee has a dedicated tab in the reimbursement workbook with headers, dropdown validations, formulas, finance-owned columns, and summary/footer rows.

> [!CAUTION]
> **ZERO OVERWRITE RULE:**
> **"Existing financial data must never be overwritten."**
> If a row already contains transaction data, finance values, totals, formulas, summaries, or date-range labels, SnapNPay must create a new transaction row or stop safely. SnapNPay **never** uses `last row + 1` as a blind write strategy, and verifies every written row by reading it back (`SHEET_WRITE_VERIFICATION_FAILED` if mismatched).

### Missing Employee Tab & Safe Repair Workflow
If an employee tab is missing or has structural gaps, always follow the **Safe Repair Workflow**:

`Analyze (Dry-Run)` → `Review Report` → `Confirm` → `Repair` → `Verify` → `Audit`

1. Click **Analyze Workbook** in the Admin header to run a non-destructive dry-run scan.
2. Review missing tabs, missing headers, missing dropdowns, and missing formulas.
3. Back up the workbook before bulk repairs.
4. Click **Repair Configured Sheets** and confirm. SnapNPay never overwrites existing employee data or finance-owned columns.

### Row Collision (`SNP-REGISTRY-ROW-DUPLICATE`)
If two distinct Reimbursement IDs point to the same Sheet row:
1. SnapNPay flags a **CRITICAL** error (`SNP-REGISTRY-ROW-DUPLICATE`).
2. **Do not** overwrite either row.
3. Open **Entries & Audit**, compare both Reimbursement IDs and their bills, inspect the employee Sheet tab, and verify which row belongs to which claim before repairing the mapping.

---

## 8. Entries & Audit

Open **Admin → Entries & Audit** to:
- View KPI summary counts (`Total`, `Synced`, `Pending / Mismatch`, `Failed`).
- Search or filter reimbursements, open **Bill** links, click **Retry** on failed jobs, or click **Verify** to record a manual bill amount.
- Search the **Audit Timeline** (`20` records per page) to see who changed what (`Old -> New` values), status transitions, config updates, and sheet repairs.

---

## 9. System Health & Error Center

Open **Admin → System Health** to view:
- **Summary Cards**: `Critical`, `Errors`, `Warnings`, `Open`, `Resolved`.
- **12-Category Health Check**: `Configuration`, `Spreadsheet`, `Drive`, `Gmail`, `Users`, `Dropdowns`, `Templates`, `Registry`, `Formulas`, `Security`, `Performance`, `Notifications`.
- **Error Center**: Deduplicated issues showing **What happened**, **How to fix**, **First seen / Last seen / Occurrences**, and direct action buttons (**Open Dropdown Settings**, **Analyze Sheet**, **Review Registry**, **Fix**). Repeated identical issues increment **Occurrences** instead of flooding the log, and automatically mark as **Resolved** once repaired.

---

## 10. Production Handover & Backups

### Production Handover Checklist (e.g., Guardians of Dreams)
In `PRODUCTION`, SnapNPay warns (`DEVELOPER_RESOURCE_DETECTED`) if personal Gmail or legacy branding is still active. Before full production handover, ensure the deployment uses:
- [ ] Organization Google Workspace domain (`ALLOWED_DOMAIN`)
- [ ] Organization-owned Google Sheet and Google Drive folders
- [ ] Organization Support Email and Notification Emails
- [ ] Organization-owned Apps Script project and Admin accounts
- [ ] Official Organization Name, Logo URL, and Brand Colors saved in **Organization & Rules**

### Backup Before Repairs
Always make a copy/backup of the Google Sheet workbook and export Dropdown Lists (**Admin → Lists → Export CSV / JSON**) before running bulk sheet repairs or bulk imports.

---

## 11. Daily & Weekly Operations

### Daily Checklist
1. Open **Admin → System Health** and verify `0 Critical` / `0 Errors`.
2. Open **Admin → Entries & Audit** and review **Failed** and **Pending / Mismatch** items.
3. Check for any notification warnings.
4. Review recent Audit Timeline entries and resolve any critical issues.

### Weekly Checklist
1. Review any open warnings in **System Health**.
2. Audit **Users** to deactivate offboarded staff and verify new hires' Sheet/Drive mappings.
3. Review **Lists** for unused or duplicate dropdown options and export a JSON/CSV backup.
4. Confirm workbook backups are up to date.

---

## 12. Administrator FAQ

- **How do I add a new employee?** Open **Admin → Users**, fill Email, Full Name, Role (`EMPLOYEE`), Sheet Tab (or click **Create Missing Tab**), Drive Folder (or click **Create Folder**), check **Active User**, and click **Save User**.
- **How do I change a Drive folder or Sheet tab?** Select the user in **Admin → Users**, update the Drive Folder or Sheet Tab, and click **Save User**, then click **Verify Mappings**.
- **How do I add or disable an expense type?** Open **Admin → Lists**. Use **Add Option** to add, or click **Disable** on an existing option (disabling keeps historical claims intact).
- **How do I change the logo, organization name, or primary color?** Open **Admin → Organization & Rules → Organization & Branding**, verify the **Live Branding Preview**, and click **Save Branding & Currency**.
- **How do I change email recipients?** Open **Admin → Organization & Rules → Notifications** (or **Admin → Emails** for per-template recipient rules).
- **How do I fix a missing Sheet tab or missing formula?** Click **Analyze Workbook** first to review the dry-run report, back up the workbook, then click **Repair Configured Sheets**.
- **How do I investigate duplicate rows?** Check **Admin → System Health** for `SNP-REGISTRY-ROW-DUPLICATE`, then inspect both IDs in **Entries & Audit** and the employee tab before making any manual correction.
- **What happens if Drive, Gmail, or OCR fails?** Drive/Sheet failures leave a `FAILED_RETRYABLE` state so the claim can be retried safely without duplicates. Gmail failures mark `SYNCED_NOTIFICATION_FAILED` while keeping the Sheet row intact. If OCR is unavailable or set to `MANUAL`, claims save as `Pending` for manual verification.

---

## 13. SnapNPay AI Operations Center (Admin Only)

Open **Admin Center -> AI Operations** (Web) or **Admin -> AI Operations Center** (Mobile):

- **Agent**: Ask diagnostics questions in plain English (`EXPLAIN`, `DIAGNOSE`, `FIX`, `VERIFY`, `AUDIT`), trace any reimbursement (`RNP-...` / `MOB-...`), diagnose why a user cannot log in, inspect Excel/Sheet workbook health, analyze uploaded CSV/JSON files, or trigger **STOP AGENT** immediately.
- **Errors**: Grouped Error Center showing open occurrences by `Error Code`, severity, affected service, and safe one-click analysis or ignore controls.
- **Repairs & Approvals**: High-impact changes (e.g., enabling disabled users, creating private Drive folders, header-driven Sheet cell patches) always queue a `PENDING` approval card showing **Where**, **Before -> After**, **Affected Records**, and **Rollback Method**. Executed changes support 1-click **Rollback** where snapshots exist.
- **Providers (BYOK)**: Configure your own **Claude**, **Gemini**, **OpenAI**, or **OpenRouter** API keys stored in the server-side AES-256-GCM Secret Vault (keys are shown only masked as `sk-••••••••1234`), run **Test Connection**, toggle fallback, and monitor daily/monthly spend caps in **Usage**.
- **Permissions & System Check**: Toggle granular Workspace read/repair capabilities and verify 11 core subsystems under **Activity -> System Check**.

