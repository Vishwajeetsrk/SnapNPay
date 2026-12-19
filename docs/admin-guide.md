# SnapNPay — Admin Guide (Drive, Sheets & User Provisioning)

## 1. Google Drive Structure (Admin-Configurable Root)
Inside the configured `ROOT_DRIVE_FOLDER_ID` (default `1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT`), SnapNPay maintains:

```text
SnapNPay (Root: 1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT)
├── Assets/                   # ID: 1eqYQMFZX8VftrWVPHt3Pvxa9L2BOXDb5
├── Logs/                     # ID: 1yWNlNGdu1ei2TfsN6NQQVpkYkcWSnp9V
├── brand/                    # ID: 1_Y0qhy-vDJQUWsABHbUTjm7vdQ3Ct5iv
├── Gpay-Proofs_Notes/        # ID: 1x0ix0E0CI3m_en5R2PnPTGQJyJH0TZqF
│   └── <User Name>/          # Comment photos & supporting proof images (15 mapped user folders)
└── bills/                    # ID: 11mM3twx1zqxlCPFULX_vFZTUAavw8yHH
    └── <User Name>/          # Receipt images & PDFs (15 mapped user folders, e.g. Vishwajeet: 1V_BqBcoRRwFnBGFQ7JZ3pN6na_H8nruv)
```

### Master Drive Mappings Reference (v4 DriveMapped 2026-12-19)
- **Top Containers**: `Root`: `1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT`, `bills`: `11mM3twx1zqxlCPFULX_vFZTUAavw8yHH`, `Gpay-Proofs_Notes`: `1x0ix0E0CI3m_en5R2PnPTGQJyJH0TZqF`, `Assets`: `1eqYQMFZX8VftrWVPHt3Pvxa9L2BOXDb5`, `Logs`: `1yWNlNGdu1ei2TfsN6NQQVpkYkcWSnp9V`, `brand`: `1_Y0qhy-vDJQUWsABHbUTjm7vdQ3Ct5iv`.
- **Mapped User Notes Folders (`Gpay-Proofs_Notes/<User>`)**:
  `Vishwajeet`: `1JPvsLwf5eOXavz-Bo2ZfPcATkGSO9vyd`, `Vaishnavi`: `1JjV2-ZE6n9TeXvt81_X1qJ1wwI5AJPuB`, `Saru`: `1PJbb0hWzzNU5sdnPfzDTwC8uqi0WCXxt`, `Sai Veena`: `1Fd1onUM04FmDFssVpL1TYP23bFv-8UAy`, `Saumya`: `1cjtJgrGmVg0fuHNy6wySw72YRVSKDths`, `Navneeth`: `1z-0te2Sof73x6MTouDlVYeySIZW28QvX`, `Mohini`: `1RmUZiwFpHC1WHg6-vmIDGxceI9pDxN1v`, `Mekha`: `1ylVclMIBVkOdU67wBwCcyxU2sXce6LiG`, `Liya`: `1s-Ov5-lInV-3vAMF20UH5cTSDsyDgAvx`, `Hridhu`: `1KXkuZ753qldiUsIg7yYc6A75x6xbY5yI`, `Gloria`: `1b_QZnnCrQ2Xyu_-zvgN5JyvbUKeP8XOJ`, `Deepthi`: `1xmujFSfkjplOGO4i_jpfk1Za8EFUr-YQ`, `Anna`: `1ZdBHp1QfX-bregdOerPWKHpvZNpCbcwv`, `Anjana`: `1Nn-lSWN-QOfZNgvsJgMoBshZMW_EiM9C`, `Abhiram`: `1YdyH9oPdiEwZ5gFH-CSM0mN4LAvscFUf`.
- **Mapped User Bills Folders (`bills/<User>`)**:
  `Vishwajeet`: `1V_BqBcoRRwFnBGFQ7JZ3pN6na_H8nruv`, `Saru`: `15PgG-hwILgVR5df_InLjg-SptI0D-9xn`, `Vaishnavi`: `1FBrhLYFpJVZOpxqIv0JtAzb7ziAboLTR`, `Sai Veena`: `1FPbfA4xwir85LlJCwzUUatg6ivg68SXN`, `Mohini`: `1mhQ9ZtsSZmE2qyItglIOCjk91wSr9uct`, `Mekha`: `19I9errTXLqZG0hm0F9ALh6LfT7bIszV_`, `Hridhu`: `14Da6yLhskNJWN043_bkMGx4ny9U98hMa`, `Gloria`: `1kpa3MaCP_qEoxs4ybd_1Ed1OmxWvleuu`, `Saumya`: `19qYEDivOss_fp1oY42qqdxLILUT4C3Ea`, `Navneeth`: `1kGX9aFF81w9QNAMzHEFBFrxrSi6mCj4H`, `Liya`: `1Z3N8zN-1n-5g5Zs4VZheozASZJtipQM-`, `Deepthi`: `1m7So-6B5jxcUWbe-8N9GoKxv5ilon9V0`, `Anna`: `1YUzXxMgptVPGvpBJpXuZNwsT5Oc493Ua`, `Anjana`: `1nqe7-rDhw7lN5c8r7LCCcbHLm8jYTNaF`, `Abhiram`: `18Atfu467gJvOH7PrqzbeT9uDAZTkrHdi`.
```

## 2. Admin Controls (`Admin Center → Users`)
- **Save User (`Add / Edit Staff User`):**
  - Automatically defaults `Sheet Tab Name` to `Full Name` if blank.
  - Creates or reuses the user's Google Sheet tab (preserving existing rows, formulas, and summary blocks).
  - Creates or reuses `bills/<User Name>` (`DriveFolderId`) and `Gpay-Proofs_Notes/<User Name>` (`NotesFolderId`) in Google Drive and saves both verified folder IDs in `SnapNPay_Users`.
  - Both **Bills Drive Folder ID** and **GPay / Notes Folder ID** can be edited directly in **Admin Center → Users**.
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
