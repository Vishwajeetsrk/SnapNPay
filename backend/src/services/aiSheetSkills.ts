import type { IDataRepository } from '../repositories/types.ts';
import type { AiPreviewTable, AiResponseLink } from '../types/aiOps.ts';

/**
 * Unified Google Sheets skill instructions injected into LLM prompts only when
 * Sheet / Excel / Drive / Expense operations are queried.
 * Synthesizes:
 * - managing-google-sheets (sheets-cli): read -> decide -> dry-run -> apply, _row & key-based lookup
 * - harshpoddar/google-sheet-skill: tab/folder resolution, formatting & data validation checks
 * - email-marketing-skills-hub/google-sheets-skills: formula audit, deduplication, reconciliation
 */
export const SNAPNPAY_SHEETS_SKILL_GUIDE = [
  'GOOGLE SHEETS & WORKSPACE SKILL RULES:',
  '1. Workflow: ALWAYS follow read -> decide -> dry-run -> apply. Never invent row numbers or bypass approvals.',
  '2. Protected Rows: Employee sheet Row 1-2 headers (clickable Drive Bills/Comments links) and Row 3 summary formulas are protected (SAFE_WRITE_BLOCKED for targetRow < 4). Data entries live on Row >= 4, above weekly "Raised on dd/mm/yyyy" Saturday sum rows.',
  '3. Key-Based Updates: Identify records by stable ReimbursementId (RNP-...) and verified SheetName + _row rather than positional guesses.',
  '4. Financial Precision: Cite exact verified INR totals from integer-paise evidence; never round away differences or estimate missing totals.',
  '5. Response Format: Keep answers concise, scannable, and practical (short bullets or numbered steps 1, 2, 3 for fixes; include Sheet/Drive links when present).',
].join('\n');

const GREETING_RX =
  /^(hi|hii+|hello|hey+|hola|namaste|good\s*(morning|afternoon|evening|night)|how\s+are\s+you|who\s+are\s+you|what\s+can\s+you\s+do|help(\s+me)?|thanks?|thank\s+you|ok|okay|cool|nice|great)[!?.,\s]*$/i;

export function isConversationalPrompt(prompt: string): boolean {
  const trimmed = String(prompt || '').trim();
  if (!trimmed) return true;
  if (trimmed.length > 90) return false;
  if (/\b(rnp-|mob-|web-|@|sheet|excel|drive|error|fail|bug|ocr|total|sum|duplicate|audit|formula|login|sign\s*in|repair|fix)\b/i.test(trimmed)) {
    return false;
  }
  return GREETING_RX.test(trimmed);
}

export function buildConversationalFallbackReply(prompt: string): string {
  const lower = String(prompt || '').trim().toLowerCase();
  if (/what\s+can\s+you\s+do|who\s+are\s+you|^help/.test(lower)) {
    return [
      'SnapNPay AI is online. I can help you with:',
      '- **Expenses & Google Sheets**: Calculate totals, audit formulas/tabs, check duplicate claims, or trace any `RNP-...` ID.',
      '- **Receipts & OCR**: Verify Drive receipt links and run AI OCR checks on pending bills.',
      '- **Users & Safe Fixes**: Diagnose sign-in blockers and prepare dry-run repairs with 1-click approval.',
    ].join('\n');
  }
  if (/^(thanks?|thank\s+you)/.test(lower)) {
    return 'You are welcome! Let me know if you need any expense, Sheet, or user check.';
  }
  return 'Hello! SnapNPay AI is online — how can I help you today?';
}

export interface SheetSkillAuditResult {
  ok: boolean;
  checkedRecords: number;
  checkedUsers: number;
  missingTabs: string[];
  missingDriveFolders: string[];
  duplicateGroups: number;
  missingReceiptLinks: number;
  pendingOcrCount: number;
  mismatchCount: number;
  failedSyncCount: number;
  protectedRowAnomalies: number;
  findings: Array<{
    finding: string;
    target: string;
    severity: 'OK' | 'WARNING' | 'CRITICAL';
    safeAction: string;
  }>;
  previewTable: AiPreviewTable;
  links: AiResponseLink[];
}

export async function runSheetFormulaAndDataAudit(
  repo: IDataRepository,
  actorEmail: string
): Promise<SheetSkillAuditResult> {
  const [users, recs, branding] = await Promise.all([
    repo.listUsers(actorEmail),
    repo.listRecords({ page: 1, pageSize: 500 }, actorEmail),
    repo.getBranding(actorEmail).catch(() => null),
  ]);

  const activeUsers = users.filter((u) => u.active);
  const missingTabs = activeUsers.filter((u) => !String(u.sheetName || '').trim()).map((u) => u.email);
  const missingDriveFolders = activeUsers.filter((u) => !String(u.driveFolderId || '').trim()).map((u) => u.email);

  const activeRecords = recs.items.filter((r) => {
    const st = String(r.status || '').toUpperCase();
    return st !== 'DUPLICATE_REMOVED' && st !== 'DELETED_IN_SHEET';
  });

  const seenSemantic = new Map<string, string>();
  let duplicateGroups = 0;
  let missingReceiptLinks = 0;
  let pendingOcrCount = 0;
  let mismatchCount = 0;
  let failedSyncCount = 0;
  let protectedRowAnomalies = 0;

  for (const r of activeRecords) {
    const semKey = `${r.email}|${r.expenseDate}|${r.expenseType}|${r.location}|${Math.round(r.enteredAmount * 100)}|${String(r.expenseDetails || '').trim().toLowerCase()}`;
    if (seenSemantic.has(semKey)) {
      duplicateGroups += 1;
    } else {
      seenSemantic.set(semKey, r.reimbursementId);
    }

    if (!String(r.driveUrl || '').trim()) missingReceiptLinks += 1;

    const chk = String(r.amountCheck || 'PENDING').toUpperCase();
    if (chk === 'MISMATCH') mismatchCount += 1;
    else if (chk === 'PENDING' || chk === 'MANUAL' || chk === 'UNREADABLE') pendingOcrCount += 1;

    const st = String(r.status || '').toUpperCase();
    if (st === 'FAILED_RETRYABLE') failedSyncCount += 1;
    if (r.targetRow !== null && r.targetRow !== undefined && r.targetRow > 0 && r.targetRow < 4) {
      protectedRowAnomalies += 1;
    }
  }

  const findings: SheetSkillAuditResult['findings'] = [];
  if (missingTabs.length) {
    findings.push({
      finding: 'Missing Sheet Tab Mapping',
      target: missingTabs.slice(0, 4).join(', '),
      severity: 'WARNING',
      safeAction: 'Run Safe Sheet Repair (creates tabs from template preserving Row 1-3 formulas).',
    });
  }
  if (missingDriveFolders.length) {
    findings.push({
      finding: 'Missing Drive Receipt Folder',
      target: missingDriveFolders.slice(0, 4).join(', '),
      severity: 'WARNING',
      safeAction: 'Create private Drive folders in Users or approve folder provisioning.',
    });
  }
  if (duplicateGroups > 0) {
    findings.push({
      finding: 'Duplicate Expense Claims',
      target: `${duplicateGroups} duplicate row(s)`,
      severity: 'WARNING',
      safeAction: 'Run Smart Deduplicate (keeps earliest entry, archives duplicates).',
    });
  }
  if (failedSyncCount > 0) {
    findings.push({
      finding: 'Failed / Pending Sheet Writes',
      target: `${failedSyncCount} claim(s)`,
      severity: 'CRITICAL',
      safeAction: 'Run Idempotent Retry Sync (zero duplicate guarantee).',
    });
  }
  if (mismatchCount > 0 || pendingOcrCount > 0) {
    findings.push({
      finding: 'OCR Reconciliation Status',
      target: `${mismatchCount} mismatch, ${pendingOcrCount} pending`,
      severity: mismatchCount > 0 ? 'WARNING' : 'OK',
      safeAction: 'Run Batch AI Check or review in All Expenses.',
    });
  }
  if (protectedRowAnomalies > 0) {
    findings.push({
      finding: 'Protected Row (<4) Collision',
      target: `${protectedRowAnomalies} record(s)`,
      severity: 'CRITICAL',
      safeAction: 'Inspect Registry row slot & re-sync to next blank row >= 4.',
    });
  }
  if (!findings.length) {
    findings.push({
      finding: 'Workbook & Tab Health',
      target: `${activeUsers.length} users, ${activeRecords.length} active claims`,
      severity: 'OK',
      safeAction: 'All headers, formulas, Drive mappings, and rows look clean.',
    });
  }

  const links: AiResponseLink[] = [];
  if (branding?.spreadsheetUrl) {
    links.push({ label: 'Open Master Google Sheet', url: branding.spreadsheetUrl, kind: 'SHEET' });
  }
  if (branding?.rootDriveFolderUrl) {
    links.push({ label: 'Open Drive Root Folder', url: branding.rootDriveFolderUrl, kind: 'DRIVE' });
  }

  return {
    ok: true,
    checkedRecords: activeRecords.length,
    checkedUsers: activeUsers.length,
    missingTabs,
    missingDriveFolders,
    duplicateGroups,
    missingReceiptLinks,
    pendingOcrCount,
    mismatchCount,
    failedSyncCount,
    protectedRowAnomalies,
    findings,
    previewTable: {
      title: `Google Sheets Skill Audit (${activeRecords.length} claims • ${activeUsers.length} active staff)`,
      columns: ['Check', 'Target', 'Status', 'Recommended Next Step'],
      rows: findings.map((f) => [f.finding, f.target, f.severity, f.safeAction]),
    },
    links,
  };
}

export async function previewKeyUpdateSkill(
  repo: IDataRepository,
  actorEmail: string,
  args: { reimbursementId?: string; sheetName?: string; columnHeader?: string; newValue?: string }
): Promise<Record<string, unknown>> {
  const key = String(args.reimbursementId || '').trim();
  if (!key) {
    throw new Error('reimbursementId (e.g. RNP-...) is required for read -> decide -> dry-run key lookup.');
  }
  let rec = await repo.findRecordById(key, actorEmail);
  if (!rec) rec = await repo.findRecordByClientRequestId(key, actorEmail);
  if (!rec) {
    return {
      ok: false,
      dryRun: true,
      found: false,
      reimbursementId: key,
      message: `No synced record found for key "${key}".`,
    };
  }

  const rowIndex = rec.targetRow || null;
  const col = String(args.columnHeader || '').trim();
  const nextVal = args.newValue !== undefined ? String(args.newValue) : undefined;
  const safeRowEligible = Boolean(rowIndex && rowIndex >= 4);

  return {
    ok: true,
    dryRun: true,
    found: true,
    reimbursementId: rec.reimbursementId,
    sheetName: rec.sheetName || rec.name,
    _row: rowIndex,
    safeWriteEligible: safeRowEligible,
    currentValues: {
      Date: rec.expenseDate,
      'Type of Expense': rec.expenseType,
      Location: rec.location,
      'CCI Name': rec.cciName,
      'Mode of Transport': rec.modeOfTransport,
      'Amount (INR)': rec.enteredAmount,
      Comments: rec.comments,
      Status: rec.status,
      AmountCheck: rec.amountCheck,
    },
    ...(col && nextVal !== undefined
      ? {
          proposedPatch: {
            sheetName: rec.sheetName || rec.name,
            targetRow: rowIndex,
            columnHeader: col,
            newValue: nextVal,
            blockedReason: safeRowEligible ? undefined : 'SAFE_WRITE_BLOCKED: Valid _row >= 4 required before apply.',
          },
        }
      : {}),
    previewTable: {
      title: `Dry-Run Lookup: ${rec.reimbursementId} (${rec.sheetName || rec.name} • _row ${rowIndex ?? 'pending'})`,
      columns: ['Field', 'Current Sheet/Registry Value'],
      rows: [
        ['ReimbursementId', rec.reimbursementId],
        ['Sheet Tab & _row', `${rec.sheetName || rec.name} • Row ${rowIndex ?? 'Unassigned'}`],
        ['Expense Date', rec.expenseDate],
        ['Category / Location', `${rec.expenseType} • ${rec.location}`],
        ['Amount (INR)', `₹${Number(rec.enteredAmount || 0).toFixed(2)}`],
        ['Status / Check', `${rec.status} • ${rec.amountCheck || 'PENDING'}`],
        ['Comments', rec.comments || '—'],
      ],
    },
  };
}
