# 05 — Data Integrity Report

- **Zero-Overwrite Write Engine**: `appendToEmployeeSheet_` (`app/SheetService.gs`) uses `findWritableTransactionRow_SAFE_` + `getOccupiedRegistryRowsForSheet_` under `withScriptLock_` — never blind `getLastRow() + 1`.
- **Read-Back Verification**: Every Sheet write flushes and reads back the target row to verify `ReimbursementId` (in `Comments`) and `Amount (INR)`, throwing `SNP-SHEET-VERIFY-001` (`SHEET_WRITE_VERIFICATION_FAILED`) if mismatched.
- **Row Collision Guard**: `validateRegistryRowUniqueness(ss)` scans `SnapNPay_Registry` for duplicate `(SheetName, TargetRow)` mappings and reports `SNP-REGISTRY-ROW-DUPLICATE` (`CRITICAL`) without silently overwriting rows (verified in Test 41).
- **Full Integrity Audit (`validateDataIntegrity_`)**: Checks duplicate `ReimbursementId`, duplicate `ClientRequestId`, duplicate `(SheetName, TargetRow)`, and orphaned `SYNCED` records missing `SheetName`, `TargetRow`, or `DriveFileId` (verified in Test 44 with 20 concurrent writes -> `0` anomalies).
- **Historical Dropdown Protection**: `adminEditListItem` blocks accidental value renames when `usageCount > 0` unless explicitly confirmed, and `adminDeleteListItem` blocks permanent deletion of used or system options (Test 39).
