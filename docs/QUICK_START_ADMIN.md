# SnapNPay — Quick Start Admin Guide (1-Page)

| Version | 2.4.0 | App Version | v2.4.0 | Last Updated | 2026-12-03 |
| :--- | :--- | :--- | :--- | :--- | :--- |

## Feature Summary
- **Currently Available**: User & mapping management, full Dropdown option CRUD + import preview/export, Branding & Rules with live preview, Email Templates + Test Email, paginated Entries & Audit, 12-category System Health + Error Center, Dry-Run Analyzer & Safe Repair.
- **Depends on Configuration**: Automated OCR (`WEBHOOK` vs. `MANUAL`), GPay proof policy.
- **Future Features**: Bulk user CSV import, Google Chat/Slack alerts, scheduled backups.

---

## 10-Step Quick Start

1. **Open Admin**: Click **Admin** in the top-right navigation bar.
2. **Check Health**: Open **System Health** (or click **Health Check**) and confirm all 12 categories show `PASS` (or resolve any `WARNING`/`CRITICAL` items).
3. **Manage Users**: Open **Users** to add staff, assign `EMPLOYEE` / `ADMIN` / `FINANCE`, map Sheet tabs & Drive folders, and run **Verify Mappings**.
4. **Manage Dropdowns**: Open **Lists** to add, edit, reorder (`↑`/`↓`), disable, preview-import, or export options (`Type of Expense`, `Location`, `CCI Name`, `Mode of Transport`, `Project/Admin`).
5. **Manage Organization Settings**: Open **Organization & Rules** to set App Name, Organization Name, Logo URL, Primary Color, Upload Limits, Policies, and Maintenance Mode.
6. **Check Email Settings**: Open **Emails** (and **Organization & Rules → Notifications**) to confirm recipient rules and click **Test Email**.
7. **Review Entries**: Open **Entries & Audit** to verify pending amounts, retry failed jobs, and inspect the Audit Timeline.
8. **Review Errors**: Open **System Health → Error Center** to read **What happened / How to fix** on any open issue and use the quick fix buttons.
9. **Analyze Workbook Before Repair**: Always click **Analyze Workbook** (dry-run) and review gaps before running **Repair Configured Sheets**.
10. **Backup Before Bulk Changes**: Make a copy of the Google Sheet and export dropdown lists (**Export CSV / JSON**) before bulk repairs or imports.
