# SnapNPay — Changelog

| Document Info | Value |
| :--- | :--- |
| **Version** | 2.4.0 |
| **Date** | 2026-12-03 |
| **Application Version** | v2.4.0 (`@14`) |
| **Environment** | DEV / STAGING / PRODUCTION |
| **Last Updated** | 2026-12-03 |

## Feature Availability Note
This changelog records verified, deployed changes in the SnapNPay codebase. Planned items are tracked separately in [FUTURE_FEATURES_ROADMAP.md](./FUTURE_FEATURES_ROADMAP.md).

---

## [v2.4.0] (`@14`) — 2026-12-03
### Added & Improved
- **Configuration & Branding Validation**: Added `normalizeAppName`, `validateAppName`, `sanitizeColor` (6-digit `#RRGGBB` + central `DEFAULT_THEME`), `validateSupportEmail_`, `detectLegacyBranding_`, `adminSaveBrandingBundle`, and `adminResetBrandingDefaults`.
- **Live Branding Preview & Unsaved Changes Guard**: Added Live Branding Preview card, Primary/Secondary color pickers with contrast warning, `"What is this?"` helpers, `Unsaved changes` tab-switch guard, and explicit `DEV`/`STAGING`/`PRODUCTION` header badge with `SN` logo fallback.
- **Data Integrity & Write Verification**: Added `validateRegistryRowUniqueness` (`SNP-REGISTRY-ROW-DUPLICATE`) and read-back verification after employee Sheet writes (`SNP-SHEET-VERIFY-001`).
- **Notes Deduplication & Resolution**: Extended `SnapNPay_Notes` with `IssueId`, `IssueKey`, `FirstSeen`, `LastSeen`, `OccurrenceCount`, `Status`, `SuggestedFix`, and automatic resolution when sheets are repaired.
- **12-Category Health Check & Error Center**: Expanded `runSystemHealthCheck` across 12 categories and added a dedicated **System Health** tab in Admin Center with summary cards and actionable Error Center cards.
- **Audit Precision**: `adminSaveConfigSection` now logs exact `Old -> New` values per changed key and skips version bumps when nothing changed.

## [v2.3.0] (`@13`) — 2026-12-03
### Added & Improved
- **Full Dropdown Management System**: Extended `SnapNPay_Lists` metadata (`ID`, `DisplayLabel`, `SortOrder`, `CreatedAt`, `UpdatedAt`, `CreatedBy`, `UpdatedBy`, `UsageCount`, `IsSystemOption`, `Notes`).
- **Historical Data Protection**: Added reimbursement usage counts per dropdown option, rename warning with 1-click **Disable & Create New Option**, and delete guard (`adminDeleteListItem` allowed only on unused non-system options).
- **Bulk Import Preview & Export**: Added `adminPreviewListsImport` / `adminImportLists` (`JSON`, `CSV`, `LINES`) and `adminExportLists` (`CSV`, `JSON`), plus backup-cache fallback (`Using the most recent saved options.`).
- **Accessibility & Mobile UX**: Added modal `Escape`/focus-trap handling, `aria-label` on reorder buttons, Email Template card `Preview` & purpose descriptions, and sticky mobile Submit button.

## [v2.2.0] (`@12`) — 2026-12-03
### Added & Improved
- **4-Breakpoint Responsive UI**: Styled for `>=1200px`, `768–1199px`, `480–767px`, and `<480px` with 2-row mobile header, 46px+ touch inputs, and 6-section Expense form.
- **Editable & Reorderable Dropdowns**: Added `adminEditListItem` and `adminReorderListItem` (`UP`/`DOWN`) with `#editListModal`.
- **Admin Header Hierarchy**: Prioritized `Health Check` (primary), `Analyze Workbook` / `Reload` (secondary), and `Test Email` (tertiary).

## [v2.1.1] (`@11`) and Earlier
- **Zero-Overwrite Sheet Engine & Safe Analyzer**: Implemented `findWritableTransactionRow`, `insertSafeTransactionRow`, `analyzeWorkbookReport_`, `repairEmployeeSheet`, and automatic missing tab creation under `LockService`.
- **Core Reimbursement & Auth**: Implemented server-controlled identity (`getCurrentUser`), `CacheLayer`, staged submission (`uploadSubmissionStage` + `verifyAndSyncSubmissionStage`), and paginated `My Submissions` / `Admin` endpoints.
