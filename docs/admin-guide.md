# SnapNPay — Admin Guide (Drive, Sheets & User Provisioning)

## 1. Google Drive Structure (Admin-Configurable Root)
Inside the configured `ROOT_DRIVE_FOLDER_ID` (default `1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT`), SnapNPay maintains:

```text
SnapNPay (Root)
├── Assets/
├── Logs/
├── brand/                    # Reuses configured BRAND_FOLDER_ID (1_Y0qhy-vDJQUWsABHbUTjm7vdQ3Ct5iv) when valid
├── Gpay-Proofs_Notes/
│   └── <User Name>/          # Comment photos & supporting proof images
└── bills/
    └── <User Name>/          # Receipt images & PDFs (up to 5 per claim)
```

## 2. Admin Controls (`Admin Center → Users`)
- **Save User (`Add / Edit Staff User`):**
  - Automatically defaults `Sheet Tab Name` to `Full Name` if blank.
  - Creates or reuses the user's Google Sheet tab (preserving existing rows, formulas, and summary blocks).
  - Creates or reuses `bills/<User Name>` and `Gpay-Proofs_Notes/<User Name>` in Google Drive and saves the verified folder ID.
- **Verify Drive & Sheet (Dry Run):**
  - Scans the root folder, top-level folders (`Assets`, `Logs`, `Gpay-Proofs_Notes`, `brand`, `bills`), and every active user's Sheet tab + Drive folders without making changes.
  - Flags any `MISSING` or `AMBIGUOUS` (duplicate-named) folders before any repair.
- **Provision Missing Folders & Tabs:**
  - Creates only unambiguous missing top-level folders, user `bills/<Name>` & `Gpay-Proofs_Notes/<Name>` folders, and missing Sheet tabs.
  - Never deletes historical records or creates `Name (1)` duplicates.
- **Deactivate User (Non-Destructive Remove):**
  - Disables app access (`active = false`) while preserving the user's Sheet tab, Drive folders, bills, and audit history.

## 3. Troubleshooting
- **`AMBIGUOUS` folder reported:** Two folders with the same name exist inside the parent folder. Rename or merge the duplicate manually in Google Drive, then click **Verify Drive & Sheet** again.
- **`SNP-DRIVE-CONFIG-001`:** Verify `ROOT_DRIVE_FOLDER_ID` in **Admin Center → Org & Rules** and ensure the Apps Script owner has Editor access to that folder.
