# SnapNPay — Company Handover Checklist (Guardians of Dreams)

This checklist transfers **100% ownership** of production infrastructure, credentials, code, and financial records from the developer's environment to **Guardians of Dreams** (or any adopting company).

## 1. Google Workspace Ownership

- [ ] Official Guardians of Dreams Google Workspace domain confirmed (`ALLOWED_DOMAIN`).
- [ ] Company service/deployment owner account created or designated (must NOT be a personal Gmail account).
- [ ] Company production administrators added to `SnapNPay_Users` with role `ADMIN` / `FINANCE`.
- [ ] Production Google Drive / Shared Drive root created under company ownership.
- [ ] Employee-specific Drive bill folders created inside company Drive and mapped in `SnapNPay_Users`.
- [ ] Production Advance & Reimbursements Google Sheet owned by Guardians of Dreams.
- [ ] Company notification recipients configured in `SnapNPay_Integrations` (`admin_notification_emails`, `finance_notification_emails`, `failure_notification_emails`).

## 2. Google Cloud & OAuth Ownership

- [ ] If using a standard Google Cloud project for Apps Script / OAuth consent screen, create it under Guardians of Dreams Google Cloud Organization.
- [ ] Configure internal Google Workspace OAuth consent screen (`Internal` user type) owned by Guardians of Dreams.
- [ ] Confirm billing ownership (if an external OCR API or GCP Vision/Document AI provider is later connected).

## 3. Apps Script Project Ownership

- [ ] Production Apps Script project (`SnapNPay-PROD`) created under the Guardians of Dreams owner account.
- [ ] Code pushed from verified release commit (`clasp push`) into company-owned Apps Script project.
- [ ] Web App deployed as **Execute as: Me (company owner)** and **Who has access: Anyone within company Workspace domain**.
- [ ] Production Script Properties configured (`SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `ENVIRONMENT=PROD`, `TIMEZONE`, `OCR_MODE`, `MAX_FILE_MB`, `APP_VERSION`, and optional `OCR_WEBHOOK_URL` / `OCR_API_KEY`).

## 4. Data & Workbook Mapping

- [ ] `setupSnapNPay()` executed once on the production workbook (verified zero changes to existing employee tabs).
- [ ] `SnapNPay_Organization` populated with Guardians of Dreams name, short name, support email, timezone, country, currency, logo, and brand palette.
- [ ] `SnapNPay_Users` populated with exact work emails, exact workbook tab spellings, Drive folder IDs, roles, `Active = TRUE`, and `DefaultProject`.
- [ ] `SnapNPay_Lists` imported/verified with approved dropdown values (`Type of expense`, `Location`, `CCI Name`, `Mode of transport`, `Project/Admin`).
- [ ] `SnapNPay_EmailTemplates` reviewed and tested via **Send Test Email**.
- [ ] Finance-owned workbook columns (`Date of Claim*`, `Claimed*Amount*`, `Advance*`, `Total Expense Claim Amount (INR)`, `Q3:S3` / `N3:P3` / `O3:Q3` / `N2:P2` summaries) protected via Google Sheets range protections allowing only Finance + deployment owner account.

## 5. Security & Post-Handover De-Provisioning

- [ ] Verify OAuth consent ownership belongs strictly to Guardians of Dreams.
- [ ] Rotate any temporary/DEV `OCR_API_KEY` or webhook secrets.
- [ ] Verify Drive folder sharing permissions (employees see only their own folder or authorized links; finance/admin have audit visibility).
- [ ] Run **Verify Mappings** in Admin Center and complete STAGING/PROD smoke tests.
- [ ] Remove personal developer editor/owner access from production Apps Script project, production Google Sheet, production Drive folders, and production GCP project once acceptance passes.
- [ ] Confirm production Stackdriver/Cloud Logs and `SnapNPay_Audit` record successful live entries.
