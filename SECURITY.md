# SnapNPay — Security Architecture & Controls

## Core Security Boundaries

1. **Secrets Isolation**:
   - `SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ALLOWED_DOMAIN`, `OCR_WEBHOOK_URL`, and `OCR_API_KEY` reside exclusively in Apps Script `PropertiesService.getScriptProperties()`.
   - `getPublicBootstrapConfig_()` and `getConfigHealthStatus_()` never send secret values or raw storage IDs to the browser.
   - `adminSaveConfigSection()` explicitly rejects attempts to write `OCR_API_KEY`, `OCR_WEBHOOK_URL`, `SPREADSHEET_ID`, `ROOT_DRIVE_FOLDER_ID`, `ADMIN_ROLES`, or `NOTE` into spreadsheet tabs.

2. **Server-Side Authentication & Authorization (`app/Auth.gs`, `app/Users.gs`)**:
   - `getCurrentUser()` relies strictly on Google Workspace `Session.getActiveUser().getEmail()`.
   - Rejects blank identities, non-domain accounts (`ALLOWED_DOMAIN`), missing users, and inactive users (`Active !== TRUE`).
   - Every Admin endpoint (`getAdminDashboardData`, `adminSaveUser`, `adminCheckMappings`, `adminUpsertListItem`, `adminImportListsJson`, `adminSaveConfigSection`, `adminSaveEmailTemplate`, `adminResolveManualAmount`, `adminSendTestEmail`) calls `requireAdmin_()` on the server.
   - Employees can read only their own submissions (`getMySubmissions()`) and justify/retry only their own `ReimbursementId` (unless Admin).

3. **Anti-Spoofing Controls**:
   - Client payloads cannot supply `email`, `name`, `sheetName`, or `driveFolderId`.
   - `SheetName` and `DriveFolderId` are always resolved server-side from `SnapNPay_Users`.

4. **Upload File & XSS Protection**:
   - `Validation.gs` checks estimated and decoded byte size against `MAX_FILE_MB`.
   - Verifies both declared MIME type and binary magic bytes (`JPEG`, `PNG`, `WEBP`, `PDF`) so disguised HTML/script payloads are rejected.
   - `web/Index.html` renders all server strings with DOM `textContent` / `createElement` (never raw `innerHTML`) and validates CSS hex colors before applying dynamic theme variables.

5. **Least-Privilege OAuth Scopes (`appsscript.json`)**:
   - `userinfo.email` — official Google Workspace identity
   - `spreadsheets` — employee tabs + `SnapNPay_*` support sheets
   - `drive` — bill and GPay proof uploads
   - `script.external_request` — optional external OCR webhook
   - `script.send_mail` — notification emails

6. **Financial Data Integrity**:
   - Deterministic `OCRService.gs` requires both valid numeric extraction and `confidence >= OCR_CONFIDENCE_THRESHOLD` before reporting `MATCH`.
   - `LockService` (`withScriptLock_`) serializes registry registration, updates, audit logging, and employee-sheet appends.
   - Bottom-up row selection (`findNextBlankPrimaryRow_`) with `MIN_EMPLOYEE_DATA_ROW` protects summary formulas and historical `Raised on ...` blocks.
