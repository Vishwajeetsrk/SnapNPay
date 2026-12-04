# SnapNPay — Administrator, Operations & Code Editing Guide

This guide covers how administrators **use, manage, configure, run, edit, and redeploy** SnapNPay safely without breaking finance data.

---

## Part A — Accessing the Admin & Configuration Center

Only users whose `Role` in `SnapNPay_Users` matches `ADMIN_ROLES` in `SnapNPay_Config` (default: `ADMIN,FINANCE,SUPER_ADMIN`) and whose `Active` flag is `TRUE` see the **Admin & Configuration** tab at the top of the app. Every Admin backend endpoint re-verifies admin authorization server-side (`requireAdmin_()`).

At the top of **Admin & Configuration**:
- **Reload**: Refreshes health status, organization settings, policies, users, dropdown lists, email templates, recent submissions, and audit events.
- **Verify Mappings**: Checks whether `ROOT_DRIVE_FOLDER_ID` and every user's mapped `SheetName` and `DriveFolderId` exist and are accessible by the deployment account.
- **Send Test Email**: Sends `NOTIFICATION_TEST` to verify `MailApp` and `SnapNPay_EmailTemplates` configuration.

---

## Part B — Managing Configuration Without Editing Code

### 1. Where Each Setting Lives

| Area | Storage | Editable in Admin UI? |
|---|---|---|
| Organization Name, Short Name, Tagline, Support Email, Currency, Currency Symbol, Primary Hex Color, Logo URL | `SnapNPay_Organization` | Yes |
| Max File Size, Allowed MIME Types, GPay Policy, Explicit Mismatch Confirm, OCR Threshold & Tolerance | `SnapNPay_Config` | Yes (protected keys blocked) |
| Notification Emails (Admin/Finance/Failure), Shared GPay Folder ID override, OCR Provider Label | `SnapNPay_Integrations` | Yes |
| Maintenance Mode (`TRUE`/`FALSE`) & Maintenance Message | `SnapNPay_Environment` | Yes |
| Employees, Admins, Workbook Tabs, Drive Folders, Roles, Active Status, Default Project | `SnapNPay_Users` | Yes |
| Controlled Dropdown Values (`Type of expense`, `Location`, `CCI Name`, `Mode of transport`, `Project/Admin`) | `SnapNPay_Lists` | Yes (single add/toggle + bulk JSON import) |
| Email Subject & Body Templates | `SnapNPay_EmailTemplates` | Yes |
| Secrets & Environment Pointers (`SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `ENVIRONMENT`, `OCR_MODE`, `OCR_WEBHOOK_URL`, `OCR_API_KEY`) | Apps Script **Script Properties** | **No** (intentionally restricted to Apps Script Project Settings) |

> Every Admin UI configuration save automatically increments `config_version` in `SnapNPay_Environment` and records an entry in `SnapNPay_Audit`.

### 2. Managing Organization Branding (`SnapNPay_Organization`)
In **Admin → Organization & Branding** (or directly in the `SnapNPay_Organization` sheet tab):
- Set `Organization Name` (e.g. `Guardians of Dreams`), `Short Name`, `Tagline`, `Support Email`, `Currency` (`INR`), `Currency Symbol` (`₹`), `Primary Hex Color` (`#347A3D`), and optional `Logo URL` (`https://...`).
- Click **Save Organization Settings**. The header, title, currency symbols, and email templates update immediately.

### 3. Managing Policies, Notifications & Maintenance Mode
In **Admin → Policies, Integrations & Maintenance**:
- **Max File Size (MB)**: Default `8`.
- **Allowed MIME Types**: Default `image/jpeg,image/png,image/webp,application/pdf`.
- **GPay Policy**: `OPTIONAL` (default) or `REQUIRED_ON_MISMATCH`.
- **Explicit Mismatch Confirm**: `TRUE` forces user confirmation when OCR detects a mismatch even if comments were pre-filled on submit.
- **OCR Confidence Threshold**: Minimum confidence (`0`–`1`, default `0.80`) before reporting `MATCH`. Lower-confidence extractions stay `PENDING`.
- **OCR Tolerance**: Rounding tolerance in currency units (default `0.01`).
- **Admin / Finance / Failure Notification Emails**: Comma-separated list of recipients.
- **Shared GPay Drive Folder ID**: Optional override; leave blank to save GPay proofs in each employee's own `DriveFolderId`.
- **Maintenance Mode**: Set to `TRUE` during migrations/maintenance to block employee submissions with your **Maintenance Message** while allowing Admin users to log in and inspect or turn it back to `FALSE`.

### 4. Onboarding, Updating & Offboarding Users (`SnapNPay_Users`)
1. **Onboard an Employee**:
   - Create their bill folder in Google Drive and copy its folder ID.
   - Verify their tab exists in the reimbursement workbook with Row 2 headers (`Date`, `Type of Expense`, `Location`, `Expense Details`, `Bills`, `Amount (INR)`, `Comments`, etc.).
   - Under **Admin → Users & Sheet/Drive Mapping**, enter their **Work Email**, **Full Name**, exact **Target Sheet Tab Name**, **Drive Folder ID**, **Role** (`EMPLOYEE`, `ADMIN`, `FINANCE`, or `SUPER_ADMIN`), **Default Project**, check **Active User**, and click **Add / Update User**.
   - Click **Verify Mappings** to confirm green status.
2. **Offboard an Employee**:
   - Enter their email (or edit their row in `SnapNPay_Users`), uncheck **Active User** (`FALSE`), and save. Never delete historical rows in `SnapNPay_Registry` or their finance tab.

### 5. Managing Dropdown Lists (`SnapNPay_Lists`)
- **Add one item**: Enter `Field` (must match `Type of expense`, `Location`, `CCI Name`, `Mode of transport`, or `Project/Admin`) and `Value`, then click **Add / Activate List Value**.
- **Disable/Enable an item**: Click **Disable** or **Enable** beside any row in the table. Always disable retired labels rather than rewriting historical workbook entries.
- **Bulk Import JSON**: Paste the contents of a JSON seed file (such as `config/seed_lists.guardians.example.json`) into **Bulk Import Lists JSON** and click **Import Lists JSON** (optionally check **Replace existing list rows** during initial setup).

### 6. Editing Email Templates (`SnapNPay_EmailTemplates`)
In **Admin → Email Templates**, click **Edit** next to `SUBMISSION_SYNCED`, `MISMATCH_NEEDS_JUSTIFICATION`, `SUBMISSION_FAILED`, or `NOTIFICATION_TEST`. Supported placeholders:
`{{appName}}`, `{{organizationName}}`, `{{organizationShortName}}`, `{{supportEmail}}`, `{{environment}}`, `{{employeeName}}`, `{{employeeEmail}}`, `{{reimbursementId}}`, `{{status}}`, `{{amount}}`, `{{ocrAmount}}`, `{{difference}}`, `{{amountCheck}}`, `{{sheetName}}`, `{{targetRow}}`, `{{billUrls}}`, `{{details}}`.

### 7. Retrying Failures & Manual Amount Verification
- **Failed Jobs (`FAILED_RETRYABLE` / `SYNCED_NOTIFICATION_FAILED`)**: Fix the underlying Sheet/Drive issue first, then click **Retry** in **Reimbursements, Failed Jobs & Manual Verification**. SnapNPay reuses the existing `ReimbursementId` and skips already-completed Drive uploads or Sheet writes.
- **Manual OCR Verification (`PENDING` / `UNREADABLE`)**: Open the linked bill, click **Verify Amount**, enter the actual bill total, and confirm. SnapNPay computes `Difference`, sets `AmountCheck` (`MATCH` / `MISMATCH`), and appends an audit event.

### 8. Updating Secrets & Environment Pointers (`PropertiesService`)
To rotate API keys or change the Spreadsheet / Root Drive / Allowed Domain / OCR Mode:
1. Open the Apps Script project (`script.google.com`) → **Project Settings → Script Properties**.
2. Edit `SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `ENVIRONMENT`, `OCR_MODE`, `OCR_WEBHOOK_URL`, or `OCR_API_KEY`.
3. Click **Save script properties** and verify in **Admin → Reload**.

---

## Part C — How to Run, Edit & Redeploy the Codebase

### 1. Running Local Syntax Checks & Tests
From the project root (`App Script Project/`), run:
```powershell
npm run lint:syntax   # Parses all .gs files, web/Index.html <script>, and JSON configs
npm test              # Runs the 14 simulated Apps Script end-to-end tests
npm run verify        # Runs both lint:syntax and test
```
*Requirements*: Node.js (`v24.20.0` verified). No paid external dependencies are needed.

### 2. Where to Edit Specific Features
- **UI layout, styling, form fields, Admin widgets**: [web/Index.html](./web/Index.html)
- **Validation rules & file checks**: [app/Validation.gs](./app/Validation.gs)
- **Workbook column mapping & blank-row safety**: [app/SheetService.gs](./app/SheetService.gs)
- **Drive folder routing**: [app/DriveService.gs](./app/DriveService.gs)
- **OCR provider logic & thresholds**: [app/OCRService.gs](./app/OCRService.gs)
- **Submission workflow, retries & Admin APIs**: [app/Reimbursements.gs](./app/Reimbursements.gs)
- **Auth & Roles**: [app/Auth.gs](./app/Auth.gs), [app/Users.gs](./app/Users.gs)
- **Config keys & defaults**: [app/Config.gs](./app/Config.gs), [app/Setup.gs](./app/Setup.gs)
- **OAuth scopes & runtime timezone**: [appsscript.json](./appsscript.json)
- **Example company config & dropdown seed data**: [config/organization.guardians.example.json](./config/organization.guardians.example.json), [config/seed_lists.guardians.example.json](./config/seed_lists.guardians.example.json)

> Never hardcode company names, emails, folder IDs, spreadsheet IDs, or API keys inside `app/*.gs` or `web/Index.html`. Keep `.clasp.json` and `.clasprc.json` out of Git (both are in `.gitignore`).

### 3. Pushing Code Edits to Google Apps Script (`clasp`)
1. Edit files locally and verify tests pass:
   ```powershell
   npm run verify
   ```
2. Point local `.clasp.json` to your `SnapNPay-DEV` script ID (never push experimental edits directly to PROD).
3. Push changes to Apps Script:
   ```powershell
   clasp push
   ```
4. Test the DEV Web App URL (`/dev` or versioned DEV deployment). If you added new columns/sheets in `Setup.gs`, run `setupSnapNPay()` once.
5. Once verified on DEV (and STAGING), switch `.clasp.json` to the target environment's `scriptId`, run `clasp push`, and publish a new versioned deployment:
   ```powershell
   clasp deploy -d "v1.0.x - description of change"
   ```
6. See [DEPLOYMENT.md](./DEPLOYMENT.md) for rollback steps and [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) for error recovery.
