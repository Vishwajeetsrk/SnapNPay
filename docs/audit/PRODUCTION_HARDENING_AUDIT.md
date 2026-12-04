# Production Hardening Audit — SnapNPay (Phase 0 Inventory)

| Metadata | Value |
| :--- | :--- |
| **Application Version** | v2.4.1 |
| **Audit Date** | 2026-12-03 |
| **Environment Audited** | Local Workspace + Apps Script DEV |

## 1. Repository Module Inventory

| File | Purpose | Dependencies | Risk | Test Coverage | Module Owner |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `app/Auth.gs` | Server-controlled identity & role authorization (`G01`/`G02`) | `Config.gs`, `Users.gs` | High | Tests 1, 2, 18, 19, 43 | Auth |
| `app/Config.gs` | Script Properties, runtime settings, App Name/Color/Email validation | `CacheLayer.gs`, `Utils.gs` | High | Tests 21, 25, 40 | Config |
| `app/CacheLayer.gs` | `CacheService` wrapper + sorted dropdown cache + backup fallback | `Config.gs`, `Setup.gs` | Medium | Tests 33, 39 | Caching |
| `app/Reimbursements.gs` | Staged submit, retry, justification, lazy Admin APIs, Health Check | All `app/*.gs` | Critical | Tests 3–46 | Core & Admin |
| `app/SheetService.gs` | Zero-overwrite Sheet writes, registry CRUD, row uniqueness, data integrity | `SheetWriter.gs`, `NotesService.gs` | Critical | Tests 16–20, 24, 36, 41, 44 | Sheets & Registry |
| `app/SheetWriter.gs` | Transaction region & summary/footer boundary detection | `Utils.gs` | Critical | Tests 24, 36 | Sheets |
| `app/SheetAnalyzer.gs` | Dry-run workbook analysis, missing tab creation, safe structural repair | `SheetService.gs`, `NotesService.gs` | High | Tests 26, 30, 31, 35 | Analyzer |
| `app/NotesService.gs` | Deduplicated `SnapNPay_Notes` logging, issue keys, error classification | `AuditService.gs`, `Config.gs` | Medium | Tests 34, 37, 42 | Observability |
| `app/DriveService.gs` | Drive folder validation, ID extraction, bill/GPay uploads | `Config.gs`, `Users.gs` | High | Tests 5, 6, 9, 29 | Storage |
| `app/GmailService.gs` | Templated notifications & recipient resolution | `Config.gs`, `Users.gs` | Medium | Tests 11, 23, 37 | Notifications |
| `app/OCRService.gs` | `MANUAL`, `WEBHOOK`, and `OFF` verification modes | `Config.gs` | Medium | Tests 12–14, 22, 46 | Verification |
| `app/Setup.gs` | Non-destructive schema setup, workbook DV sync, list metadata | `Config.gs`, `Utils.gs` | Medium | Tests 23, 28, 39 | Setup |
| `app/Users.gs` | `SnapNPay_Users` CRUD & role validation | `Utils.gs`, `Config.gs` | High | Tests 1, 2, 29 | Users |
| `app/Validation.gs` | Payload, date, amount, file MIME/size validation | `CacheLayer.gs`, `Config.gs` | High | Tests 7, 8 | Validation |
| `app/AuditService.gs` | `LockService` wrapper & append-only `SnapNPay_Audit` | `Config.gs`, `Utils.gs` | High | Tests 4, 27, 44 | Audit |
| `app/Utils.gs` | Date/currency/header normalization & key-value sheet helpers | None | Low | Covered across all | Utils |
| `web/Index.html` | Single-page responsive Employee & Admin UI | `google.script.run` | High | Syntax check (`check-syntax.js`) | Frontend |

## 2. Static Scan Findings
- **Duplicate backend functions**: `0` found across `app/*.gs`.
- **Hardcoded secrets / API keys / tokens**: `0` found in source or config files.
- **Hardcoded Drive IDs / Sheet IDs / personal emails**: `0` found in source or config files.
- **Legacy `Learnify AI` references**: `0` active branding uses; only 4 defensive detection lines in `Config.gs` and `Reimbursements.gs` (`detectLegacyBranding_`, `validateBrandingPayload_`, `runSystemHealthCheck`) that explicitly flag stale `Learnify AI` config.
