# SnapNPay — Step-by-Step Setup Guide

Never connect development tests to the production finance workbook or production Drive folders. Always initialize `SnapNPay-DEV` first.

---

## Step 1 — Create Environment Google Drive Structure

- **What to create**: A dedicated root folder (`SnapNPay-DEV`) containing `Bills/`, `GPay-Proofs/`, `Logs/`, `Backup/`, and `Test/`, plus one bill folder per test employee inside `Bills/`.
- **Why it is needed**: Isolates uploaded bills and GPay screenshots by environment and employee without touching company production Drive folders.
- **Where to create it**: Google Drive under the environment owner account (or Shared Drive in STAGING/PROD).
- **What value goes into configuration**:
  - Root folder ID → Script Property `ROOT_DRIVE_FOLDER_ID`
  - Employee folder ID → `SnapNPay_Users.DriveFolderId`
  - Optional shared GPay folder ID → `SnapNPay_Integrations.gpay_root_folder_id`
- **What permission is required**: Editor access for the Apps Script deployment execution account ("Execute as: Me").
- **How to test it**: Run `adminCheckMappings` (or click **Verify Mappings** in the Admin UI) and submit one test bill.
- **What error means**: `"Mapped Google Drive folder ... is missing or inaccessible"` means the folder ID is wrong, trashed, or the script execution account lacks Drive Editor access.
- **How to replace during company handover**: Create the company-owned Drive/Shared Drive hierarchy, update `ROOT_DRIVE_FOLDER_ID` in Script Properties, and update `DriveFolderId` in `SnapNPay_Users`.

---

## Step 2 — Create Environment Google Sheet Workbook Copy

- **What to create**: A copy of the finance reimbursement workbook named e.g. `SnapNPay — DEV — Advance & Reimbursements`.
- **Why it is needed**: Preserves historical finance tabs, formulas, and layout while keeping development writes completely separate from live finance records.
- **Where to create it**: Google Sheets inside your DEV Drive folder.
- **What value goes into configuration**: Copy the Spreadsheet URL ID (`https://docs.google.com/spreadsheets/d/<ID>/edit`) into Script Property `SPREADSHEET_ID`.
- **What permission is required**: Editor access on the spreadsheet for the Apps Script execution account and the admin running `setupSnapNPay()`.
- **How to test it**: Run `setupSnapNPay()` from the Apps Script editor and confirm the 9 `SnapNPay_*` support sheets appear while existing employee tabs remain untouched.
- **What error means**: `"SPREADSHEET_ID is not configured"` or `"You do not have permission"` means the property is missing or the execution account lacks spreadsheet Edit rights.
- **How to replace during company handover**: Point the company-owned Apps Script project's `SPREADSHEET_ID` property to the company's live Google Sheet ID and run `setupSnapNPay()`.

---

## Step 3 — Create Apps Script Project & Push Code (`clasp`)

- **What to create**: A standalone Google Apps Script project (`SnapNPay-DEV`, `SnapNPay-STAGING`, `SnapNPay-PROD`).
- **Why it is needed**: Hosts the web app UI and backend `.gs` services under isolated environment ownership.
- **Where to create it**: `script.google.com` under the environment owner account (company Workspace account for STAGING/PROD).
- **What value goes into configuration**: Copy `.clasp.example.json` to local gitignored `.clasp.json` and set `scriptId` to the target environment's Script ID.
- **What permission is required**: Apps Script API enabled (`script.google.com/home/usersettings`) for `clasp push`.
- **How to test it**: Run `npm run verify`, then `npx @google/clasp push` (or `clasp push`). Verify all `app/*.gs`, `web/Index.html`, and `appsscript.json` appear in Apps Script.
- **What error means**: `"User has not enabled the Apps Script API"` requires toggling the Apps Script API on; `"Frontend UI template not found"` means `web/Index.html` was not pushed.
- **How to replace during company handover**: Create a new Apps Script project inside the Guardians of Dreams Workspace account, update `.clasp.json` `scriptId`, push code, and remove developer access from `.clasp.json`/project.

---

## Step 4 — Configure Script Properties (Secrets & Environment Pointers)

- **What to create**: Key-value pairs in Apps Script **Project Settings → Script Properties**.
- **Why it is needed**: Keeps environment pointers and secrets (`OCR_API_KEY`, `OCR_WEBHOOK_URL`) out of source code, Git, sheets, and browser HTML.
- **Where to create it**: Apps Script Editor → Project Settings → Script Properties.
- **What value goes into configuration**:
  - `SPREADSHEET_ID`: Target workbook ID
  - `ROOT_DRIVE_FOLDER_ID`: Environment root Drive folder ID
  - `ALLOWED_DOMAIN`: Work email domain(s), comma-separated if multiple (e.g. `godreams.org`)
  - `ENVIRONMENT`: `DEV` | `STAGING` | `PROD`
  - `TIMEZONE`: `Asia/Kolkata`
  - `OCR_MODE`: `MANUAL` (or `WEBHOOK` only after testing an approved OCR service)
  - `OCR_WEBHOOK_URL`: (Optional, only when `OCR_MODE=WEBHOOK`)
  - `OCR_API_KEY`: (Optional secret bearer token for webhook)
  - `MAX_FILE_MB`: `8`
  - `APP_VERSION`: `1.0.0`
- **What permission is required**: Apps Script Project Editor/Owner.
- **How to test it**: Open the deployed Web App as an Admin and check the **Admin & Configuration Center** health banner (`Spreadsheet: OK | Drive Root: OK | OCR Mode: ...`).
- **What error means**: `"<PROPERTY> is not configured in Script Properties"` indicates a missing required key.
- **How to replace during company handover**: Set all 10 properties inside the Guardians-owned Apps Script project with production IDs, domain, and rotated secrets.

---

## Step 5 — Run Initializer & Seed Lists / Organization Config

- **What to create**: The 9 support tabs (`SnapNPay_Users`, `SnapNPay_Registry`, `SnapNPay_Audit`, `SnapNPay_Lists`, `SnapNPay_Config`, `SnapNPay_Organization`, `SnapNPay_Integrations`, `SnapNPay_EmailTemplates`, `SnapNPay_Environment`).
- **Why it is needed**: Separates app state, configuration, and dropdowns from finance-owned employee tabs.
- **Where to create it**: Run `setupSnapNPay()` once in the Apps Script editor.
- **What value goes into configuration**:
  - Populate `SnapNPay_Organization` (reference `config/organization.guardians.example.json`).
  - Populate `SnapNPay_Lists` (import `config/seed_lists.guardians.example.json` via `importListsData_()` or paste into `SnapNPay_Lists`).
  - Populate `SnapNPay_Users` with official work emails, employee names, exact workbook tab names, employee Drive folder IDs, roles (`EMPLOYEE` / `ADMIN` / `FINANCE`), `TRUE`, and default project.
- **What permission is required**: Spreadsheet Editor + Apps Script authorization approval.
- **How to test it**: Open the Web App URL with an active user listed in `SnapNPay_Users`; confirm dropdowns load and mapped identity displays without exposing `SheetName` or secrets.
- **What error means**: `"SnapNPay_Lists is not configured"` means `SnapNPay_Lists` has no active rows; `"Your Google account is not authorized"` means the email is missing or `Active` is `FALSE` in `SnapNPay_Users`.
- **How to replace during company handover**: Update `SnapNPay_Organization`, `SnapNPay_Integrations`, `SnapNPay_Users`, and `SnapNPay_Lists` inside the production spreadsheet or Admin UI.

---

## Step 6 — Deploy Workspace-Restricted Web App

- **What to create**: A versioned Apps Script Web App deployment (`Deploy → New deployment → Web app`).
- **Why it is needed**: Exposes the employee submission and Admin UI over HTTPS while enforcing Workspace domain authentication and least-privilege resource access.
- **Where to create it**: Apps Script Editor (`Deploy → New deployment`) or via `clasp deploy`.
- **What value goes into configuration**:
  - **Execute as**: `Me (<environment owner account>)`
  - **Who has access**: `Anyone within <Organization Google Workspace Domain>`
- **What permission is required**: Apps Script Project Editor + Workspace Web App publishing permissions.
- **How to test it**: Open the Web App `/exec` URL using a real authorized Workspace employee account (and an unauthorized account) in an incognito/separate profile; confirm `Session.getActiveUser().getEmail()` resolves and unauthorized accounts are blocked.
- **What error means**: `"Google account identity is unavailable"` means Web App access is set to `"Only myself"` or an incompatible execution context; `"Authorization is required"` means OAuth scopes in `appsscript.json` have not been approved by the owner account.
- **How to replace during company handover**: Create the production deployment inside the Guardians-owned Apps Script project under the company deployment account and distribute the new `/exec` URL.

---

## Step 7 — (Optional) Connect External OCR Provider (`OCR_MODE=WEBHOOK`)

- **What to create**: An external HTTPS OCR webhook service accepting `{ fileId, fileName, mimeType, enteredAmount, currency, environment }` and returning `{ "amount": <number>, "confidence": <0..1>, "provider": "<name>" }`.
- **Why it is needed**: Automates bill amount extraction and deterministic `MATCH`/`MISMATCH` detection when enabled.
- **Where to create it**: Company-approved Google Cloud / serverless endpoint with private access to Drive bills or proxied authorization.
- **What value goes into configuration**:
  - `OCR_MODE = WEBHOOK` in Script Properties
  - `OCR_WEBHOOK_URL = https://...` in Script Properties
  - `OCR_API_KEY = <secret bearer token>` in Script Properties
  - Non-secret thresholds (`OCR_CONFIDENCE_THRESHOLD`, `OCR_TOLERANCE_INR`, `ocr_provider_name`) in `SnapNPay_Config` / `SnapNPay_Integrations`
- **What permission is required**: `script.external_request` scope (already declared in `appsscript.json`) and Apps Script Owner access to edit Script Properties.
- **How to test it**: Submit one matching test bill, one mismatched test bill, and one unreadable/low-confidence image; confirm `MATCH`, `MISMATCH`, and `PENDING`/`UNREADABLE` behave per `TEST_PLAN.md` before enabling in PROD.
- **What error means**: `AmountCheck = PENDING` with `ErrorCode = WEBHOOK_HTTP_...` or `LOW_CONFIDENCE` means the webhook failed, returned invalid JSON, or extracted with confidence below `OCR_CONFIDENCE_THRESHOLD` (safely routed to manual verification without false `MATCH`).
- **How to replace during company handover**: Provision the OCR endpoint under the Guardians of Dreams Cloud project/billing account, rotate `OCR_API_KEY`, and update `OCR_WEBHOOK_URL` and `OCR_API_KEY` in production Script Properties.
