# SnapNPay — Troubleshooting Guide

| Document Info | Value |
| :--- | :--- |
| **Version** | 2.4.0 |
| **Date** | 2026-12-03 |
| **Application Version** | v2.4.0 (`@14`) |
| **Environment** | DEV / STAGING / PRODUCTION |
| **Last Updated** | 2026-12-03 |

## Feature Availability at a Glance
- **Currently Available**: Error Center in **Admin → System Health**, Error Codes on failures, safe **Retry** on failed claims, Dry-Run **Analyze Workbook**, and Safe Sheet Repair.
- **Depends on Configuration**: Automated OCR errors only occur when `OCR_MODE = WEBHOOK`.
- **Future Features**: Automated Slack/Chat alerts and self-healing Drive re-linking.

---

## Part 1: Employee Troubleshooting

| Problem | What Happened | Who Fixes It | What to Do |
| :--- | :--- | :--- | :--- |
| **Access Denied / Cannot Sign In** | Your Google account is not on the authorized domain or not marked **Active** in Users. | Admin | Switch to your official work Google account, or ask your Admin to add/activate your email. |
| **Bill Upload Rejected** | File exceeds max size (default `8 MB`) or is an unsupported file type. | Employee | Use `JPG`, `PNG`, `WEBP`, or `PDF` under the size limit, and try again. |
| **Missing Dropdown Option** | Required Expense Type, Location, CCI, or Project is not in the active list. | Admin | Ask your Admin to add or enable the option under **Admin → Lists**. |
| **Amount Mismatch (`Mismatch`)** | Entered amount differs from the verified bill amount. | Employee / Admin | Open the claim in **My Submissions**, add a clear comment and payment proof if requested, and submit. |
| **Submission Failed (`Failed`)** | Temporary network, Drive, or Sheet save error. | Employee / Admin | Click **Retry** on the claim in **My Submissions**. Keep your **Reimbursement ID** and do not submit a duplicate claim. |

---

## Part 2: Administrator Troubleshooting

| Error / Warning | Error Code / Status | Meaning & Impact | How to Fix |
| :--- | :--- | :--- | :--- |
| **Invalid App Name / Branding** | `INVALID_CONFIG` | App Name is blank, `.`, or placeholder, or HEX color/URL is invalid. | Open **Admin → Organization & Rules**, fix all highlighted fields (2–60 chars, 6-digit `#RRGGBB` hex, `https://` logo), and click **Save Branding & Currency**. |
| **Legacy Branding Detected** | `LEGACY_BRANDING` | Old `Learnify AI` text found in organization config. | Open **Admin → Organization & Rules**, replace with your current organization name (e.g., `Guardians of Dreams`), and save. |
| **Developer Resource in Production** | `DEVELOPER_RESOURCE_DETECTED` | `PRODUCTION` uses a personal Gmail or legacy branding. | Replace Support Email and resources with official company workspace email/Sheet/Drive. |
| **Duplicate Sheet Row Mapping** | `SNP-REGISTRY-ROW-DUPLICATE` (`CRITICAL`) | Two Reimbursement IDs reference the same employee Sheet row. | **Do not overwrite.** Open **Admin → Entries & Audit**, inspect both IDs and the employee Sheet tab, verify which row belongs to which claim, and repair the mapping. |
| **Sheet Write Verification Failed** | `SNP-SHEET-VERIFY-001` (`CRITICAL`) | Read-back after writing did not match expected ID/amount. | Inspect the target row in the employee Sheet and `SnapNPay_Registry` before retrying. |
| **Could Not Save Dropdown Option** | `SNP-LIST-001` | Duplicate active value/label, missing field, or historical rename guard triggered. | Use **Disable & Create New Option** if the option is already used by existing claims, or check for duplicates. |
| **No Valid Email Recipients** | Notification Warning | Test Email / alerts cannot run because no Admin email is configured. | Open **Admin → Organization & Rules → Notifications**, add Admin Emails (or an active `ADMIN` user), save, and click **Test Email**. |
| **Missing Employee Tab / Formula / Dropdown** | `SHEET_MISSING` / `FORMULA_MISSING` / `DROPDOWN_MISSING` | An employee Sheet tab does not exist or is missing required structure. | Click **Analyze Workbook** (dry-run), back up the workbook, then click **Repair Configured Sheets** (or **Create Missing Tab** in Users). |
| **Drive Folder Unavailable** | `DRIVE_ERROR` | Mapped Drive folder ID is invalid or inaccessible. | Open **Admin → Users**, click **Verify Mappings**, select or create a valid Drive folder, and save. |
| **OCR Unavailable** | `OCR_ERROR` / `PENDING` | Webhook OCR failed or `OCR_MODE` is `MANUAL`. | Use **Verify** in **Admin → Entries & Audit** to enter the verified bill amount manually. |
