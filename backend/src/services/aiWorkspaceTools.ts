import fs from 'node:fs';
import path from 'node:path';
import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
import type { AiOpsStore } from './aiOpsStore.ts';
import type { AiProviderRouter } from './aiProviderRouter.ts';
import {
  computeExpenseSheetTotals,
  executeAdminAiCheckForRecord,
  getUserByEmailSafeForAi,
} from './aiWorkspaceToolsHelpers.ts';
import {
  previewKeyUpdateSkill,
  runSheetFormulaAndDataAudit,
} from './aiSheetSkills.ts';
import { redactSecrets } from './aiSecretVault.ts';
import type { AiErrorGroup, AiPermissionMatrix, AiProviderId, AiRiskLevel } from '../types/aiOps.ts';
import type { UserRecord } from '../types/domain.ts';

export interface ScopedToolDefinition {
  name: string;
  description: string;
  risk: AiRiskLevel;
  permissionKey?: keyof AiPermissionMatrix;
  requiresSuperAdmin?: boolean;
  execute: (actor: UserRecord, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

const ARCH_FEATURE_MAP: Array<{
  keywords: string[];
  topic: string;
  files: Array<{ file: string; symbol: string; purpose: string; dependency: string; risk: string }>;
}> = [
  {
    keywords: ['login', 'auth', 'sign in', 'firebase', 'google', 'jwt', 'token'],
    topic: 'Authentication & Firebase/Google Verification',
    files: [
      { file: 'backend/src/services/authService.ts', symbol: 'AuthService.login', purpose: 'Verifies Firebase/Google token, checks domain/active status, issues HS256 JWT.', dependency: 'firebaseService.ts, crypto.ts', risk: 'HIGH' },
      { file: 'backend/src/services/firebaseService.ts', symbol: 'verifyFirebaseIdToken', purpose: 'Verifies RS256 Firebase ID tokens via public certs or Admin SDK.', dependency: 'securetoken@system', risk: 'HIGH' },
      { file: 'backend/src/middleware/auth.ts', symbol: 'authenticateRequest, requireRole', purpose: 'Validates Bearer JWT/Firebase token and enforces RBAC on every route.', dependency: 'verifyJwt', risk: 'CRITICAL' },
      { file: 'mobile/src/services/firebaseAuth.ts', symbol: 'signInWithFirebaseEmail, signInWithGoogleViaFirebase', purpose: 'Mobile Firebase/Google native auth client.', dependency: '@react-native-firebase/auth', risk: 'HIGH' },
      { file: 'web/src/firebase.ts', symbol: 'webFirebaseSignInEmail, webFirebaseGoogleLogin', purpose: 'Web Firebase auth client.', dependency: 'firebase/auth', risk: 'HIGH' },
    ],
  },
  {
    keywords: ['receipt', 'upload', 'drive', 'file', 'attachment', 'photo', 'crop'],
    topic: 'Receipt Upload & Google Drive Verification',
    files: [
      { file: 'backend/src/app.ts', symbol: 'POST /api/documents/upload', purpose: 'Validates MIME/magic-bytes/size and forwards base64 to repository.', dependency: 'validationService.ts', risk: 'MEDIUM' },
      { file: 'app/DriveService.gs', symbol: 'uploadSubmissionFile_, verifyUploadedDriveFile_', purpose: 'Uploads file to employee private Drive folder and verifies non-trashed existence.', dependency: 'DriveApp', risk: 'HIGH' },
      { file: 'mobile/src/services/mediaPicker.ts', symbol: 'captureOrPickReceiptImage, pickReceiptDocumentFile', purpose: 'Camera/gallery cropper and compressed receipt preparation.', dependency: 'react-native-image-crop-picker', risk: 'MEDIUM' },
    ],
  },
  {
    keywords: ['sheet', 'excel', 'row', 'write', 'sync', 'formula', 'summary', 'lock', 'duplicate'],
    topic: 'Google Sheets Zero-Overwrite Engine & LockService',
    files: [
      { file: 'app/SheetWriter.gs', symbol: 'appendToEmployeeSheet_', purpose: 'Header-driven, formula-safe insertion before summary/footer rows.', dependency: 'LockService', risk: 'CRITICAL' },
      { file: 'app/SheetAnalyzer.gs', symbol: 'ensureSheetStructure, detectTemplateSheet_', purpose: 'Audits headers, dropdowns, summary formulas, and auto-creates tabs safely.', dependency: 'SpreadsheetApp', risk: 'HIGH' },
      { file: 'app/Reimbursements.gs', symbol: 'submitReimbursement, newReimbursementId_', purpose: 'Generates RNP-YYYYMMDD-XXXXXXXX IDs, checks clientRequestId idempotency.', dependency: 'PropertiesService, LockService', risk: 'CRITICAL' },
      { file: 'apps-script/bridge.gs', symbol: 'doPost, bridgeCreateRecordForUser_', purpose: 'HMAC-SHA256 bridge entrypoint coordinating Drive + Registry + Sheet + Gmail.', dependency: 'Auth.gs', risk: 'CRITICAL' },
    ],
  },
  {
    keywords: ['ocr', 'gemini', 'mismatch', 'amount', 'admin', 'role', 'user', 'vercel', 'build', 'android', 'ios', 'web'],
    topic: 'Infrastructure, OCR, Admin Controls & Builds',
    files: [
      { file: 'app/OCRService.gs', symbol: 'extractReceiptAmount_, reconcileAmount_', purpose: 'Manual / Gemini / OCR.space amount extraction and MISMATCH flagging.', dependency: 'UrlFetchApp', risk: 'MEDIUM' },
      { file: 'app/Users.gs', symbol: 'getAllUsers_, upsertUserRecord_, requireBridgeAdmin_', purpose: 'Manages user roles, sheetName, and driveFolderId in SnapNPay_Users.', dependency: 'SpreadsheetApp', risk: 'HIGH' },
      { file: 'web/vercel.json', symbol: 'Vercel routing + serverless API', purpose: 'Serves Vite SPA from dist/ and compiles backend to web/api/index.mjs.', dependency: 'backend/src/app.ts', risk: 'HIGH' },
      { file: 'mobile/android/app/build.gradle', symbol: 'Android release configuration', purpose: 'Package org.godreams.snapnpay release signing & APK build config.', dependency: 'Gradle 8.10', risk: 'MEDIUM' },
      { file: 'mobile/ios/', symbol: 'iOS Xcode workspace & main.jsbundle', purpose: 'Standalone iOS React Native bundle & Pods setup.', dependency: 'CocoaPods + Xcode', risk: 'MEDIUM' },
    ],
  },
];

function safeResolveRepoRoot(): string | null {
  const candidates = [process.cwd(), path.resolve(process.cwd(), '..')];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'appsscript.json')) || fs.existsSync(path.join(c, 'backend', 'src', 'app.ts'))) {
      return c;
    }
  }
  return null;
}

function isBlockedSecretPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').toLowerCase();
  return (
    norm.includes('.env') ||
    norm.endsWith('.pem') ||
    norm.endsWith('.key') ||
    norm.endsWith('.p12') ||
    norm.endsWith('.keystore') ||
    norm.includes('service-account') ||
    norm.includes('google-services') ||
    norm.includes('googleservice-info')
  );
}

interface BridgeToolsCapable {
  aiInspectWorkbook?: (email: string) => Promise<Record<string, unknown>>;
  aiInspectTab?: (email: string, sheetName: string, limit?: number) => Promise<Record<string, unknown>>;
  aiVerifyDriveFile?: (email: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
  aiEnsureEmployeeFolder?: (email: string, targetEmail: string) => Promise<Record<string, unknown>>;
  aiSearchGmail?: (email: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
  aiInspectScript?: (email: string) => Promise<Record<string, unknown>>;
  aiListNotes?: (email: string, includeResolved?: boolean) => Promise<Array<Record<string, unknown>>>;
  aiTraceReimbursement?: (email: string, id: string) => Promise<Record<string, unknown>>;
  aiAdminCellPatch?: (email: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
  repairSheets?: (email: string, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  verifyDuplicates?: (email: string) => Promise<Record<string, unknown>>;
  fixDuplicates?: (email: string) => Promise<Record<string, unknown>>;
  smartDeduplicate?: (email: string, options?: { dryRun?: boolean }) => Promise<Record<string, unknown>>;
  resolveHealthNotes?: (email: string, opts: Record<string, unknown>) => Promise<{ ok: boolean; resolvedCount: number }>;
  retryBridgeRecord?: (email: string, id: string) => Promise<unknown>;
}

export function buildScopedTools(
  env: BackendEnv,
  repo: IDataRepository,
  ignoredErrorCodes: string[] = [],
  aiDeps: { router?: AiProviderRouter; store?: AiOpsStore } = {}
): Record<string, ScopedToolDefinition> {
  const bridge = repo as unknown as BridgeToolsCapable;

  return {
    'sheets.deduplicate_scan': {
      name: 'sheets.deduplicate_scan',
      description: 'Read-only scan for Sheet row-slot collisions and semantic duplicate claims (same employee, date, category, location, amount & details).',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor) => {
        if (typeof bridge.smartDeduplicate === 'function') {
          const scan = await bridge.smartDeduplicate(actor.email, { dryRun: true });
          const groups = Array.isArray(scan.contentDuplicates) ? (scan.contentDuplicates as Array<Record<string, unknown>>) : [];
          return {
            ...scan,
            previewTable: groups.length
              ? {
                  title: `Detected Duplicate Expense Groups (${groups.length})`,
                  columns: ['Keeper ID', 'Row', 'Employee', 'Date', 'Amount', 'Duplicate ID(s)'],
                  rows: groups.map((g) => [
                    String(g.keeperId || ''),
                    g.keeperRow ? `Row ${String(g.keeperRow)}` : 'Pending',
                    String(g.employee || ''),
                    String(g.expenseDate || ''),
                    `₹${Number(g.amount || 0).toFixed(2)}`,
                    Array.isArray(g.duplicateIds) ? g.duplicateIds.join(', ') : '',
                  ]),
                }
              : undefined,
          };
        }
        const recs = await repo.listRecords({ page: 1, pageSize: 200 }, actor.email);
        const groups = new Map<string, typeof recs.items>();
        for (const r of recs.items) {
          if (String(r.status || '').toUpperCase() === 'DUPLICATE_REMOVED') continue;
          const k = `${r.email}|${r.expenseDate}|${r.expenseType}|${r.location}|${Math.round(r.enteredAmount * 100)}|${String(r.expenseDetails || '').trim().toLowerCase()}`;
          const list = groups.get(k) || [];
          list.push(r);
          groups.set(k, list);
        }
        const contentDuplicates = Array.from(groups.values())
          .filter((arr) => arr.length > 1)
          .map((arr) => ({
            keeperId: arr[0].reimbursementId,
            keeperRow: arr[0].targetRow || null,
            employee: arr[0].email,
            expenseDate: arr[0].expenseDate,
            expenseType: arr[0].expenseType,
            amount: arr[0].enteredAmount,
            duplicateIds: arr.slice(1).map((x) => x.reimbursementId),
          }));
        return {
          ok: true,
          dryRun: true,
          duplicateGroupCount: contentDuplicates.length,
          contentDuplicates,
          removedCount: 0,
        };
      },
    },

    'sheets.deduplicate_safe': {
      name: 'sheets.deduplicate_safe',
      description: 'Safely removes confirmed duplicate claims (keeps earliest claim, clears non-formula duplicate row >= 4, archives Registry as DUPLICATE_REMOVED with Audit trail).',
      risk: 'LEVEL_2_SAFE_REPAIR',
      permissionKey: 'sheetsSafeRepair',
      execute: async (actor) => {
        if (typeof bridge.smartDeduplicate === 'function') {
          return bridge.smartDeduplicate(actor.email, { dryRun: false });
        }
        const recs = await repo.listRecords({ page: 1, pageSize: 200 }, actor.email);
        const seen = new Map<string, string>();
        let removedCount = 0;
        const removedIds: string[] = [];
        for (const r of recs.items) {
          if (String(r.status || '').toUpperCase() === 'DUPLICATE_REMOVED') continue;
          const k = `${r.email}|${r.expenseDate}|${r.expenseType}|${r.location}|${Math.round(r.enteredAmount * 100)}|${String(r.expenseDetails || '').trim().toLowerCase()}`;
          if (seen.has(k)) {
            await repo.updateRecord(r.reimbursementId, {
              targetRow: null,
              errorCode: 'SNP-DUP-REMOVED',
              errorMessage: `Auto-deduplicated; kept ${seen.get(k)}`,
            });
            removedIds.push(r.reimbursementId);
            removedCount += 1;
          } else {
            seen.set(k, r.reimbursementId);
          }
        }
        return { ok: true, dryRun: false, removedCount, removedIds };
      },
    },

    'sheets.formula_and_data_audit': {
      name: 'sheets.formula_and_data_audit',
      description: 'Audits Google Sheet formulas, employee tabs, Drive folders, duplicate rows, pending OCR, and Row < 4 safety guards (read -> decide -> dry-run).',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor) => {
        const res = await runSheetFormulaAndDataAudit(repo, actor.email);
        return { ...res };
      },
    },

    'sheets.key_update_preview': {
      name: 'sheets.key_update_preview',
      description: 'Dry-run key lookup by ReimbursementId returning verified Sheet tab, _row index, and current values before patching.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor, args) => {
        return previewKeyUpdateSkill(repo, actor.email, {
          reimbursementId: args.reimbursementId ? String(args.reimbursementId) : undefined,
          sheetName: args.sheetName ? String(args.sheetName) : undefined,
          columnHeader: args.columnHeader ? String(args.columnHeader) : undefined,
          newValue: args.newValue !== undefined ? String(args.newValue) : undefined,
        });
      },
    },

    'sheets.compute_totals': {
      name: 'sheets.compute_totals',
      description: 'Computes deterministic INR grand total, employee/category/project/month breakdowns, clickable Sheet & Drive links, and Excel preview rows.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor, args) => {
        const totals = await computeExpenseSheetTotals(repo, actor.email, {
          employee: args.employee ? String(args.employee) : undefined,
          category: args.category ? String(args.category) : undefined,
          project: args.project ? String(args.project) : undefined,
          month: args.month ? String(args.month) : undefined,
          limit: args.limit ? Number(args.limit) : undefined,
        });
        return { ...totals };
      },
    },

    'sheets.ocr_check_record': {
      name: 'sheets.ocr_check_record',
      description: 'Runs AI Vision OCR verification against Drive receipt file(s) for a claim ID or pending claims and updates OCR status cleanly without modifying totals.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'driveRead',
      execute: async (actor, args) => {
        const singleId = args.reimbursementId ? String(args.reimbursementId).trim() : '';
        const provider = args.provider ? (String(args.provider).toUpperCase() as AiProviderId) : undefined;
        const model = args.model ? String(args.model) : undefined;
        if (singleId) {
          const single = await executeAdminAiCheckForRecord({
            repo,
            router: aiDeps.router,
            store: aiDeps.store,
            actorEmail: actor.email,
            reimbursementId: singleId,
            provider,
            model,
          });
          return {
            mode: 'SINGLE',
            checkedCount: 1,
            results: [single],
            previewTable: {
              title: `AI Receipt Check: ${singleId}`,
              columns: ['ID', 'Entered', 'OCR Bill', 'Diff', 'Result', 'Provider'],
              rows: [[
                singleId,
                `₹${Number(single.enteredAmount || 0).toFixed(2)}`,
                single.billAmount !== null && single.billAmount !== undefined ? `₹${Number(single.billAmount).toFixed(2)}` : 'Unreadable',
                single.difference !== null && single.difference !== undefined ? `₹${Number(single.difference).toFixed(2)}` : '-',
                String(single.amountCheck || 'PENDING'),
                `${String(single.provider || '')}${single.model ? ` (${String(single.model)})` : ''}`,
              ]],
            },
            links: [
              ...(single.sheetUrl ? [{ label: `Sheet: ${singleId}`, url: String(single.sheetUrl), kind: 'SHEET' }] : []),
              ...(single.driveUrl ? [{ label: `Receipt: ${singleId}`, url: String(single.driveUrl), kind: 'DRIVE' }] : []),
            ],
          };
        }

        const list = await repo.listRecords({ page: 1, pageSize: 50 }, actor.email);
        const maxBatch = Math.max(1, Math.min(8, Number(args.limit || 5)));
        const candidates = list.items
          .filter((r) => !r.amountCheck || ['PENDING', 'UNREADABLE', 'MANUAL'].includes(String(r.amountCheck).toUpperCase()))
          .slice(0, maxBatch);

        const results: Array<Record<string, unknown>> = [];
        for (const item of candidates) {
          try {
            const res = await executeAdminAiCheckForRecord({
              repo,
              router: aiDeps.router,
              store: aiDeps.store,
              actorEmail: actor.email,
              reimbursementId: item.reimbursementId,
              provider,
              model,
            });
            results.push(res);
          } catch (err) {
            results.push({
              ok: false,
              reimbursementId: item.reimbursementId,
              enteredAmount: item.enteredAmount,
              amountCheck: 'ERROR',
              error: err instanceof Error ? err.message : 'OCR check failed',
              sheetUrl: item.sheetUrl || '',
              driveUrl: item.driveUrl || '',
            });
          }
        }
        return {
          mode: 'BATCH_PENDING',
          checkedCount: results.length,
          results,
          previewTable: {
            title: `Batch AI Receipt Check (${results.length} pending claims)`,
            columns: ['ID', 'Entered', 'OCR Bill', 'Result', 'Provider'],
            rows: results.map((r) => [
              String(r.reimbursementId || ''),
              `₹${Number(r.enteredAmount || 0).toFixed(2)}`,
              r.billAmount !== null && r.billAmount !== undefined ? `₹${Number(r.billAmount).toFixed(2)}` : String(r.error || 'N/A').slice(0, 24),
              String(r.amountCheck || 'PENDING'),
              String(r.provider || 'SYSTEM'),
            ]),
          },
        };
      },
    },

    'workspace.inspect_workbook': {
      name: 'workspace.inspect_workbook',
      description: 'Inspects workbook tabs, frozen rows, headers, summary formulas, dropdowns, and Registry duplicate health.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor) => {
        if (typeof bridge.aiInspectWorkbook === 'function') {
          return bridge.aiInspectWorkbook(actor.email);
        }
        const recs = await repo.listRecords({ page: 1, pageSize: 100 }, actor.email);
        const users = await repo.listUsers(actor.email);
        const idSeen = new Set<string>();
        const duplicateIds: string[] = [];
        for (const r of recs.items) {
          if (idSeen.has(r.reimbursementId)) duplicateIds.push(r.reimbursementId);
          idSeen.add(r.reimbursementId);
        }
        return {
          driver: repo.driverName,
          sheetCount: users.length + 3,
          usersCount: users.length,
          checkedRecords: recs.total,
          duplicateIds,
          missingUserTabs: users.filter((u) => u.active && !u.sheetName).map((u) => u.email),
          safeWriteRule: 'Row 1-3 protected; SAFE_WRITE_BLOCKED on formulas/totals/footer.',
        };
      },
    },

    'workspace.inspect_tab': {
      name: 'workspace.inspect_tab',
      description: 'Inspects a specific employee or support sheet tab (headers, summary formulas, recent rows).',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor, args) => {
        const sheetName = String(args.sheetName || '').trim();
        if (!sheetName) throw new Error('sheetName is required.');
        if (typeof bridge.aiInspectTab === 'function') {
          return bridge.aiInspectTab(actor.email, sheetName, Number(args.limit || 20));
        }
        const recs = await repo.listRecords({ page: 1, pageSize: 30 }, actor.email);
        const rows = recs.items.filter((r) => (r.sheetName || r.name).toLowerCase() === sheetName.toLowerCase());
        return {
          sheetName,
          driver: repo.driverName,
          rowCount: rows.length,
          sampleRows: rows.slice(0, 15).map((r) => ({
            reimbursementId: r.reimbursementId,
            targetRow: r.targetRow,
            expenseDate: r.expenseDate,
            enteredAmount: r.enteredAmount,
            status: r.status,
          })),
        };
      },
    },

    'workspace.analyze_file': {
      name: 'workspace.analyze_file',
      description: 'Analyzes uploaded CSV, JSON, Markdown, or XLSX metadata safely (never executes macros).',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (_actor, args) => {
        const filename = String(args.filename || 'file.txt').trim();
        const content = String(args.content || '').slice(0, 200000);
        const ext = path.extname(filename).toLowerCase();
        if (ext === '.csv') {
          const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
          const headers = lines[0] ? lines[0].split(',').map((h) => h.trim()) : [];
          return {
            filename,
            format: 'CSV',
            rowCount: Math.max(0, lines.length - 1),
            headers,
            previewRows: lines.slice(1, 6),
          };
        }
        if (ext === '.json') {
          const parsed = JSON.parse(content || '{}') as unknown;
          const keys = Array.isArray(parsed) ? [`Array(${parsed.length})`] : Object.keys((parsed || {}) as Record<string, unknown>);
          return { filename, format: 'JSON', topLevelKeys: keys.slice(0, 30) };
        }
        return {
          filename,
          format: ext.replace('.', '').toUpperCase() || 'TEXT',
          characterCount: content.length,
          lineCount: content ? content.split(/\r?\n/).length : 0,
          excerpt: redactSecrets(content.slice(0, 1200)),
        };
      },
    },

    'workspace.verify_drive_file': {
      name: 'workspace.verify_drive_file',
      description: 'Verifies Drive receipt/folder existence, parent folder, MIME type, and canonical URL without altering permissions.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'driveRead',
      execute: async (actor, args) => {
        if (typeof bridge.aiVerifyDriveFile === 'function') {
          return bridge.aiVerifyDriveFile(actor.email, args);
        }
        const docs = await repo.listDocuments({ recordId: args.reimbursementId ? String(args.reimbursementId) : undefined });
        const doc = args.fileId
          ? docs.find((d) => d.driveFileId === String(args.fileId))
          : docs[0];
        return doc
          ? { exists: true, fileId: doc.driveFileId, name: doc.originalFilename, folderId: doc.folderId, url: doc.driveUrl }
          : { exists: false, detail: 'No matching Drive file in memory repository.' };
      },
    },

    'workspace.search_gmail': {
      name: 'workspace.search_gmail',
      description: 'Searches scoped SnapNPay notification threads (when Gmail read scope is authorized) and email audit logs.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'gmailRead',
      execute: async (actor, args) => {
        if (typeof bridge.aiSearchGmail === 'function') {
          return bridge.aiSearchGmail(actor.email, {
            query: args.query ? String(args.query) : 'SnapNPay',
            reimbursementId: args.reimbursementId ? String(args.reimbursementId) : '',
          });
        }
        const audits = await repo.listAudits(1, 25, String(args.reimbursementId || args.query || ''), actor.email);
        const emailEvents = audits.items.filter((a) => /EMAIL|MAIL|FAIL|NOTIFY/i.test(a.action + ' ' + a.metadata));
        return {
          gmailScopeAuthorized: false,
          scopeMessage: 'Running against memory/backend audit store (Apps Script GmailApp not attached in local test mode).',
          threads: [],
          emailAuditEvents: emailEvents,
        };
      },
    },

    'apps_script.inspect': {
      name: 'apps_script.inspect',
      description: 'Inspects Apps Script environment, Script Properties readiness metadata (no secret values), and trigger count.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'appsScriptInspect',
      execute: async (actor) => {
        if (typeof bridge.aiInspectScript === 'function') {
          return bridge.aiInspectScript(actor.email);
        }
        return {
          driver: repo.driverName,
          environment: env.environment,
          appsScriptBridgeConfigured: Boolean(env.appsScriptBridgeUrl),
          properties: [
            { key: 'ENVIRONMENT', configured: true, sensitive: false, preview: env.environment },
            { key: 'JWT_SECRET', configured: Boolean(env.jwtSecret), sensitive: true, preview: '[PROTECTED_SERVER_SECRET]' },
            { key: 'BRIDGE_SHARED_SECRET', configured: Boolean(env.bridgeSharedSecret), sensitive: true, preview: '[PROTECTED_SERVER_SECRET]' },
          ],
        };
      },
    },

    'backend.trace_reimbursement': {
      name: 'backend.trace_reimbursement',
      description: 'Traces an RNP-XXXX or clientRequestId across Registry, Employee Sheet row, Drive receipts, Notes, and Audit logs.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor, args) => {
        const id = String(args.id || args.reimbursementId || '').trim();
        if (!id) throw new Error('Reimbursement ID or clientRequestId is required.');
        if (typeof bridge.aiTraceReimbursement === 'function') {
          return bridge.aiTraceReimbursement(actor.email, id);
        }
        let rec = await repo.findRecordById(id, actor.email);
        if (!rec) rec = await repo.findRecordByClientRequestId(id, actor.email);
        const audits = await repo.listAudits(1, 30, rec ? rec.reimbursementId : id, actor.email);
        const docs = rec ? await repo.listDocuments({ recordId: rec.reimbursementId }) : [];
        return {
          found: Boolean(rec),
          query: id,
          record: rec,
          sheetRowCheck: rec ? { checked: true, exists: Boolean(rec.targetRow), sheetName: rec.sheetName, targetRow: rec.targetRow } : { checked: false, exists: false },
          driveChecks: docs.map((d) => ({ exists: d.status !== 'FAILED', fileId: d.driveFileId, name: d.originalFilename, url: d.driveUrl })),
          notes: [],
          auditEvents: audits.items,
        };
      },
    },

    'backend.diagnose_user_login': {
      name: 'backend.diagnose_user_login',
      description: 'Checks domain allowlist, SnapNPay_Users active flag, role, and Firebase verification for why a user cannot sign in.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor, args) => {
        const target = String(args.email || '').trim().toLowerCase();
        return getUserByEmailSafeForAi(env, repo, actor.email, target);
      },
    },

    'error_center.summary': {
      name: 'error_center.summary',
      description: 'Aggregates open system errors, failed records, and notes grouped by error code.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'sheetsRead',
      execute: async (actor) => {
        const [notes, failedRecs, mismatchRecs] = await Promise.all([
          typeof bridge.aiListNotes === 'function' ? bridge.aiListNotes(actor.email, false) : Promise.resolve([]),
          repo.listRecords({ status: 'FAILED_RETRYABLE', page: 1, pageSize: 50 }, actor.email),
          repo.listRecords({ status: 'NEEDS_JUSTIFICATION', page: 1, pageSize: 50 }, actor.email),
        ]);
        const groups = new Map<string, AiErrorGroup>();

        for (const n of notes) {
          const code = String(n.errorCode || n.category || 'SNP-SYS-NOTE').toUpperCase();
          const cur = groups.get(code) || {
            errorCode: code,
            firstSeen: String(n.firstSeen || n.timestamp || new Date().toISOString()),
            lastSeen: String(n.lastSeen || n.timestamp || new Date().toISOString()),
            occurrences: 0,
            severity: (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(n.severity).toUpperCase())
              ? String(n.severity).toUpperCase()
              : 'MEDIUM') as AiErrorGroup['severity'],
            service: /DRIVE/i.test(code) ? 'Google Drive' : /GMAIL|MAIL/i.test(code) ? 'Gmail' : /SHEET|HEADER|FORMULA|DROPDOWN|LOCK/i.test(code) ? 'Google Sheets / Apps Script' : 'SnapNPay Core',
            status: ignoredErrorCodes.includes(code) ? 'IGNORED' : 'OPEN',
            affectedUsers: [],
            sampleMessage: String(n.message || ''),
            recommendedFix: String(n.suggestedFix || 'Run diagnostic trace or repair tool.'),
            autoFixSafe: /HEADER|FORMULA|DROPDOWN|CACHE|LOCK|SYNC/i.test(code),
          };
          cur.occurrences += Number(n.occurrenceCount || 1);
          const emp = String(n.employeeEmail || '').trim();
          if (emp && !cur.affectedUsers.includes(emp)) cur.affectedUsers.push(emp);
          groups.set(code, cur);
        }

        for (const r of failedRecs.items) {
          const code = (r.errorCode || 'SNP-SYNC-FAILED').toUpperCase();
          const cur = groups.get(code) || {
            errorCode: code,
            firstSeen: r.createdAt,
            lastSeen: r.updatedAt,
            occurrences: 0,
            severity: 'HIGH',
            service: 'Sync Pipeline',
            status: ignoredErrorCodes.includes(code) ? 'IGNORED' : 'OPEN',
            affectedUsers: [],
            sampleMessage: r.errorMessage || `Failed submission ${r.reimbursementId}`,
            recommendedFix: 'Inspect Drive + Sheet write status and run safe idempotent retry.',
            autoFixSafe: true,
          };
          cur.occurrences += 1;
          if (!cur.affectedUsers.includes(r.email)) cur.affectedUsers.push(r.email);
          groups.set(code, cur);
        }

        return {
          openCount: Array.from(groups.values()).filter((g) => g.status === 'OPEN').length,
          mismatchCount: mismatchRecs.total,
          errors: Array.from(groups.values()),
        };
      },
    },

    'code.locate_feature': {
      name: 'code.locate_feature',
      description: 'Answers "Where is X?" architectural questions with exact repository files, symbols, and optional read-only excerpts.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'codeRead',
      execute: async (_actor, args) => {
        const query = String(args.query || '').trim().toLowerCase();
        const matches = ARCH_FEATURE_MAP.filter((m) => m.keywords.some((k) => query.includes(k)));
        const selected = matches.length ? matches : ARCH_FEATURE_MAP;
        const root = safeResolveRepoRoot();
        const targetPath = typeof args.file === 'string' ? args.file.trim() : '';
        let filePreview: string | undefined;
        if (targetPath && root && !isBlockedSecretPath(targetPath)) {
          const abs = path.resolve(root, targetPath);
          if (abs.startsWith(root) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            const text = fs.readFileSync(abs, 'utf8').slice(0, 4000);
            filePreview = redactSecrets(text);
          }
        }
        return {
          repoAvailableOnRuntime: Boolean(root),
          matches: selected.map((s) => ({ topic: s.topic, files: s.files })),
          ...(filePreview ? { filePreview } : {}),
        };
      },
    },

    'deployment.inspect': {
      name: 'deployment.inspect',
      description: 'Inspects backend/Vercel/Apps Script/mobile readiness status safely without exposing secrets.',
      risk: 'LEVEL_1_READ',
      permissionKey: 'deploymentInspect',
      execute: async (actor) => {
        const branding = await repo.getBranding(actor.email).catch(() => null);
        const root = safeResolveRepoRoot();
        return {
          environment: env.environment,
          dbDriver: env.dbDriver,
          configVersion: branding?.configVersion || '',
          appsScriptBridgeConfigured: Boolean(env.appsScriptBridgeUrl),
          firebaseConfigured: Boolean(env.firebaseProjectId),
          repoFilesystemAvailable: Boolean(root),
          gitInspectionAvailable: Boolean(root && fs.existsSync(path.join(root, '.git'))),
          productionMobileRules: 'Standalone Bare RN bundle; no Expo Go or Metro runtime allowed.',
        };
      },
    },

    'workspace.repair_sheets_safe': {
      name: 'workspace.repair_sheets_safe',
      description: 'Safely restores missing tabs, headers, dropdowns, and summary formulas using non-destructive preview + verification.',
      risk: 'LEVEL_2_SAFE_REPAIR',
      permissionKey: 'sheetsSafeRepair',
      execute: async (actor, args) => {
        const dryRun = Boolean(args.dryRun);
        if (typeof bridge.repairSheets === 'function') {
          return bridge.repairSheets(actor.email, { dryRun });
        }
        return { ok: true, dryRun, checkedCount: 0, results: [], detail: 'Memory mode: no workbook mutations needed.' };
      },
    },

    'workspace.fix_duplicates': {
      name: 'workspace.fix_duplicates',
      description: 'Audits Registry vs Employee Sheet rows and safely fixes duplicate row collisions without deleting data.',
      risk: 'LEVEL_2_SAFE_REPAIR',
      permissionKey: 'sheetsSafeRepair',
      execute: async (actor) => {
        if (typeof bridge.fixDuplicates === 'function') {
          return bridge.fixDuplicates(actor.email);
        }
        return { ok: true, detachedCount: 0, reSyncedCount: 0, failedCount: 0 };
      },
    },

    'workspace.retry_record': {
      name: 'workspace.retry_record',
      description: 'Idempotently retries a failed reimbursement submission using clientRequestId.',
      risk: 'LEVEL_2_SAFE_REPAIR',
      permissionKey: 'sheetsSafeRepair',
      execute: async (actor, args) => {
        const id = String(args.reimbursementId || '').trim();
        if (!id) throw new Error('reimbursementId required.');
        if (typeof bridge.retryBridgeRecord === 'function') {
          const record = await bridge.retryBridgeRecord(actor.email, id);
          return { ok: true, record };
        }
        const rec = await repo.findRecordById(id, actor.email);
        if (!rec) throw new Error(`Record ${id} not found.`);
        const updated = await repo.updateRecord(id, { status: 'SYNCED', retryCount: rec.retryCount + 1, errorCode: '', errorMessage: '' }, actor.email);
        return { ok: true, record: updated };
      },
    },

    'workspace.resolve_notes': {
      name: 'workspace.resolve_notes',
      description: 'Marks resolved warning notes in SnapNPay_Notes cleanly.',
      risk: 'LEVEL_2_SAFE_REPAIR',
      permissionKey: 'sheetsSafeRepair',
      execute: async (actor, args) => {
        if (typeof bridge.resolveHealthNotes === 'function') {
          return bridge.resolveHealthNotes(actor.email, { mode: String(args.mode || 'WARNINGS') });
        }
        return { ok: true, resolvedCount: 0 };
      },
    },

    'users.toggle_or_role': {
      name: 'users.toggle_or_role',
      description: 'Enables/disables a SnapNPay user or updates their role (HIGH IMPACT — requires Admin approval).',
      risk: 'LEVEL_3_HIGH_IMPACT',
      permissionKey: 'sheetsAdminEdit',
      execute: async (actor, args) => {
        const targetEmail = String(args.email || '').trim().toLowerCase();
        const existing = await repo.findUserByEmail(targetEmail);
        if (!existing) throw new Error(`User ${targetEmail} not found.`);
        const updated = await repo.upsertUser(
          {
            ...existing,
            ...(args.active !== undefined ? { active: Boolean(args.active) } : {}),
            ...(args.role ? { role: String(args.role).toUpperCase() as UserRecord['role'] } : {}),
            updatedAt: new Date().toISOString(),
          },
          actor.email
        );
        return { ok: true, before: existing, after: updated };
      },
    },

    'workspace.admin_cell_patch': {
      name: 'workspace.admin_cell_patch',
      description: 'Applies an Admin-approved single cell fix with SAFE_WRITE_BLOCKED formula/summary guard and read-back verification.',
      risk: 'LEVEL_3_HIGH_IMPACT',
      permissionKey: 'sheetsAdminEdit',
      execute: async (actor, args) => {
        const sheetName = String(args.sheetName || '').trim();
        const targetRow = Number(args.targetRow || 0);
        const columnHeader = String(args.columnHeader || '').trim();
        const newValue = String(args.newValue ?? '');
        if (targetRow < 4) {
          throw new Error('SAFE_WRITE_BLOCKED: Cannot overwrite header, summary, or row < 4.');
        }
        if (typeof bridge.aiAdminCellPatch === 'function') {
          return bridge.aiAdminCellPatch(actor.email, {
            reimbursementId: args.reimbursementId ? String(args.reimbursementId) : '',
            sheetName,
            targetRow,
            columnHeader,
            newValue,
          });
        }
        return { ok: true, sheetName, targetRow, columnHeader, beforeValue: '', afterValue: newValue };
      },
    },

    'workspace.ensure_employee_folder': {
      name: 'workspace.ensure_employee_folder',
      description: 'Creates a private employee receipts folder in Drive (never makes folders public) and links it in SnapNPay_Users.',
      risk: 'LEVEL_3_HIGH_IMPACT',
      permissionKey: 'driveCreateFolders',
      execute: async (actor, args) => {
        const targetEmail = String(args.email || '').trim().toLowerCase();
        if (typeof bridge.aiEnsureEmployeeFolder === 'function') {
          return bridge.aiEnsureEmployeeFolder(actor.email, targetEmail);
        }
        const existing = await repo.findUserByEmail(targetEmail);
        if (!existing) throw new Error(`User ${targetEmail} not found.`);
        const folderId = existing.driveFolderId || `DRV_FLD_${Date.now()}`;
        const updated = await repo.upsertUser({ ...existing, driveFolderId: folderId }, actor.email);
        return { created: !existing.driveFolderId, email: updated.email, folderId };
      },
    },

    'records.delete_destructive': {
      name: 'records.delete_destructive',
      description: 'Destructive deletion operation (requires explicit Level 4 confirmation and Super Admin approval).',
      risk: 'LEVEL_4_DESTRUCTIVE',
      requiresSuperAdmin: true,
      permissionKey: 'sheetsAdminEdit',
      execute: async (_actor, args) => {
        const id = String(args.reimbursementId || '').trim();
        if (!id) throw new Error('Explicit target reimbursementId required.');
        const deleted = await repo.deleteRecord(id);
        return { deleted, target: id };
      },
    },
  };
}
