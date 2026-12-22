---
name: managing-google-sheets
description: Read, write, audit, and safely update Google Sheets and Drive data for SnapNPay (combining sheets-cli read->decide->dry-run->apply workflow, google-sheet-skill workbook/formatting tools, and google-sheets-skills formula/deduplication/reconciliation patterns). Use when inspecting expenses, totals, formulas, duplicates, tabs, headers, or applying Admin-approved Sheet fixes.
---

# SnapNPay Google Sheets Skill

Unified Google Sheets operations combining:
- **`managing-google-sheets` (`sheets-cli`)**: strict `read -> decide -> dry-run -> apply` safety workflow, `_row` index discipline, key-based lookups (`reimbursementId`), and atomic batching.
- **`harshpoddar/google-sheet-skill`**: spreadsheet/tab/Drive folder resolution, header inspection, dropdown validation checks (`SnapNPay_Lists`), and formatting preservation.
- **`email-marketing-skills-hub/google-sheets-skills`**: formula auditing (`Row 3` totals, Saturday `"Raised on dd/mm/yyyy"` weekly totals), deduplication, cross-tab reconciliation, and integer-paise math.

## Core Safety Workflow: `read -> decide -> dry-run -> apply`

Never guess row numbers or overwrite formula/header rows blindly:

1. **Read** current state first:
   - SnapNPay AI tools: `sheets.formula_and_data_audit`, `sheets.compute_totals`, `workspace.inspect_workbook`, `workspace.inspect_tab`, `sheets.key_update_preview`
   - CLI (`sheets-cli`, when local OAuth is active):
     ```bash
     sheets-cli sheets list --spreadsheet <id-or-url>
     sheets-cli read table --spreadsheet <id> --sheet "<EmployeeTab>" --limit 100
     ```
2. **Decide** exact target by stable key (`ReimbursementId` e.g. `RNP-...`) or verified `_row` (`>= 4`).
3. **Dry-Run** preview Before -> After:
   - SnapNPay AI tools: `sheets.key_update_preview`, `sheets.deduplicate_scan`, `workspace.repair_sheets_safe` (`dryRun: true`)
   - CLI: `sheets-cli update key ... --dry-run`
4. **Apply** only after verification / Admin confirmation:
   - SnapNPay AI: `LEVEL_2_SAFE_REPAIR` / `LEVEL_3_HIGH_IMPACT` approval card (`Approve & Execute`), backed by `SAFE_WRITE_BLOCKED` on rows `< 4` and formula cells + read-back verification + Undo/Rollback snapshot.

## SnapNPay Workbook Rules (Non-Negotiable)

- **Protected Rows (`< 4`)**: Row 1–2 headers (including clickable Drive `Bills` and `Comments` links) and Row 3 summary formulas must NEVER be overwritten (`SAFE_WRITE_BLOCKED`).
- **Next Blank Row Intelligence**: Append only to the first genuinely empty row below existing data and above summary/footer blocks (every column checked for non-empty content).
- **Exact Money Math**: Compute all INR sums in integer paise (`Math.round(amount * 100)`), then divide by `100` for display.
- **Weekly Saturday Summaries**: Preserve existing `"Raised on dd/mm/yyyy"` sum rows in employee tabs.
- **Deduplication**: Keep earliest claim, clear non-formula duplicate rows `>= 4`, and archive Registry status as `DUPLICATE_REMOVED` with full audit history.
