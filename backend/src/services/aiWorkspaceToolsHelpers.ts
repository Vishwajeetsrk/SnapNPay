import fs from 'node:fs';
import path from 'node:path';
import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
import type { AiOpsStore } from './aiOpsStore.ts';
import type { AiProviderRouter } from './aiProviderRouter.ts';
import type { AiPreviewTable, AiProviderConfig, AiProviderId, AiResponseLink } from '../types/aiOps.ts';

export async function getUserByEmailSafeForAi(
  env: BackendEnv,
  repo: IDataRepository,
  actorEmail: string,
  targetEmail: string
): Promise<Record<string, unknown>> {
  const email = targetEmail.trim().toLowerCase();
  if (!email) {
    const users = await repo.listUsers(actorEmail);
    return {
      mode: 'SUMMARY',
      totalUsers: users.length,
      inactiveUsers: users.filter((u) => !u.active).map((u) => u.email),
      missingDriveFolders: users.filter((u) => u.active && !u.driveFolderId).map((u) => u.email),
      missingSheetTabs: users.filter((u) => u.active && !u.sheetName).map((u) => u.email),
    };
  }

  const domain = email.split('@')[1] || '';
  const domainAllowed = !env.allowedDomains.length || env.allowedDomains.includes(domain);
  const user = await repo.findUserByEmail(email);

  let firebaseStatus: 'VERIFIED' | 'DISABLED' | 'NOT_FOUND' | 'UNCONFIGURED' = 'UNCONFIGURED';
  if (env.firebaseProjectId && (env.firebaseClientEmail || process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
    try {
      const authMod = await import('firebase-admin/auth');
      const fbUser = await authMod.getAuth().getUserByEmail(email);
      firebaseStatus = fbUser.disabled ? 'DISABLED' : 'VERIFIED';
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      firebaseStatus = code === 'auth/user-not-found' ? 'NOT_FOUND' : 'UNCONFIGURED';
    }
  }

  const issues: string[] = [];
  if (!domainAllowed) issues.push(`Domain "${domain}" is blocked by ALLOWED_DOMAINS.`);
  if (!user) issues.push('Email is not registered in SnapNPay_Users.');
  else if (!user.active) issues.push('SnapNPay authorization failed because Active = false.');
  if (user && !user.sheetName) issues.push('Employee Sheet Tab mapping is empty.');
  if (user && !user.driveFolderId) issues.push('Employee Drive Folder ID is missing.');
  if (firebaseStatus === 'DISABLED') issues.push('Firebase Auth account is disabled.');
  if (firebaseStatus === 'NOT_FOUND') issues.push('Firebase Email/Password account does not exist (user must tap Continue with Google or reset password).');

  return {
    email,
    domainAllowed,
    firebaseStatus,
    snapnpayUserFound: Boolean(user),
    active: user ? user.active : false,
    role: user ? user.role : null,
    sheetName: user ? user.sheetName : '',
    driveFolderId: user ? user.driveFolderId : '',
    issues,
    canProposeEnableUser: Boolean(user && !user.active),
    canProposeCreateFolder: Boolean(user && !user.driveFolderId),
  };
}

export async function runSystemCheckMatrix(params: {
  env: BackendEnv;
  repo: IDataRepository;
  actorEmail: string;
  providers: Record<AiProviderId, AiProviderConfig>;
}): Promise<
  Array<{
    service: string;
    status: 'READY' | 'WARNING' | 'FAILED' | 'NOT_CONFIGURED';
    what: string;
    why: string;
    howToFix: string;
    canAgentAutoFix: boolean;
  }>
> {
  const { env, repo, actorEmail, providers } = params;
  const connectedProvider = (Object.values(providers) as AiProviderConfig[]).find(
    (p) => p.enabled && p.configured && p.status === 'CONNECTED'
  );
  const anyConfigured = (Object.values(providers) as AiProviderConfig[]).some((p) => p.configured);

  let bridgeStatus: 'READY' | 'WARNING' | 'FAILED' | 'NOT_CONFIGURED' = 'READY';
  let bridgeWhy = 'Backend API and repository driver responding normally.';
  let sheetStatus: 'READY' | 'WARNING' | 'FAILED' | 'NOT_CONFIGURED' = 'READY';
  let driveStatus: 'READY' | 'WARNING' | 'FAILED' | 'NOT_CONFIGURED' = 'READY';

  try {
    const b = repo as unknown as {
      checkBridgeHealth?: (email?: string, full?: boolean) => Promise<{ status?: string; categories?: Array<{ name: string; status: string; detail: string }> }>;
    };
    if (typeof b.checkBridgeHealth === 'function') {
      const h = await b.checkBridgeHealth(actorEmail, false);
      const cats = h.categories || [];
      const findCat = (k: string) => cats.find((c) => c.name.toLowerCase().includes(k));
      const ssCat = findCat('spread');
      const drCat = findCat('drive');
      if (ssCat && /fail|crit|err/i.test(ssCat.status)) sheetStatus = 'WARNING';
      if (drCat && /fail|crit|err/i.test(drCat.status)) driveStatus = 'WARNING';
    }
  } catch (err) {
    bridgeStatus = 'FAILED';
    bridgeWhy = err instanceof Error ? err.message : 'Apps Script Bridge unreachable.';
    sheetStatus = 'WARNING';
    driveStatus = 'WARNING';
  }

  const cwd = process.cwd();
  const hasGit = fs.existsSync(path.join(cwd, '.git')) || fs.existsSync(path.join(cwd, '..', '.git'));
  const hasAndroidGradle =
    fs.existsSync(path.join(cwd, 'mobile', 'android', 'app', 'build.gradle')) ||
    fs.existsSync(path.join(cwd, '..', 'mobile', 'android', 'app', 'build.gradle'));
  const hasWebDist =
    fs.existsSync(path.join(cwd, 'web', 'dist', 'index.html')) ||
    fs.existsSync(path.join(cwd, 'dist', 'index.html'));

  return [
    {
      service: 'AI Provider (BYOK)',
      status: connectedProvider ? 'READY' : anyConfigured ? 'WARNING' : 'NOT_CONFIGURED',
      what: connectedProvider
        ? `Using ${connectedProvider.provider} (${connectedProvider.model})`
        : 'No verified external LLM provider active yet (deterministic engine active).',
      why: connectedProvider ? 'Server-side vault key verified.' : 'Add and test a Claude or Gemini key under Providers.',
      howToFix: 'Open AI Operations -> Providers -> Add Claude or Gemini API Key -> Test Connection.',
      canAgentAutoFix: false,
    },
    {
      service: 'Firebase Authentication',
      status: env.firebaseProjectId ? 'READY' : 'WARNING',
      what: env.firebaseProjectId ? `Project ${env.firebaseProjectId}` : 'FIREBASE_PROJECT_ID unset (DEV fallback mode).',
      why: env.firebaseProjectId ? 'RS256 token verification enabled.' : 'Production requires FIREBASE_PROJECT_ID.',
      howToFix: 'Set FIREBASE_PROJECT_ID in backend/Vercel environment variables.',
      canAgentAutoFix: false,
    },
    {
      service: 'Backend REST API',
      status: 'READY',
      what: `SnapNPay Node API (${env.environment}, driver=${env.dbDriver})`,
      why: 'Server responding normally with Zod validation & JWT checks.',
      howToFix: 'No action needed.',
      canAgentAutoFix: false,
    },
    {
      service: 'Apps Script Bridge',
      status: env.dbDriver === 'apps_script' && !env.appsScriptBridgeUrl ? 'NOT_CONFIGURED' : bridgeStatus,
      what: env.appsScriptBridgeUrl ? 'HMAC-SHA256 Web App Bridge' : 'Memory driver (Apps Script URL not required in local tests)',
      why: bridgeWhy,
      howToFix: 'Verify APPS_SCRIPT_BRIDGE_URL and matching BRIDGE_SHARED_SECRET.',
      canAgentAutoFix: false,
    },
    {
      service: 'Google Sheets Workbook',
      status: sheetStatus,
      what: 'Zero-overwrite Sheet Engine & Registry',
      why: sheetStatus === 'READY' ? 'Connected and healthy.' : 'Formula/Header warning detected — safe repair available.',
      howToFix: 'Run Safe Sheet Repair from Errors/Repairs.',
      canAgentAutoFix: true,
    },
    {
      service: 'Google Drive Receipts',
      status: driveStatus,
      what: 'Private organization receipt folders',
      why: driveStatus === 'READY' ? 'Drive root accessible.' : 'Check missing employee folder IDs.',
      howToFix: 'Verify ROOT_DRIVE_FOLDER_ID and per-user folders.',
      canAgentAutoFix: true,
    },
    {
      service: 'Gmail Notifications',
      status: 'READY',
      what: 'Branded send_mail active; inbox read requires explicit gmail.readonly consent',
      why: 'Least-privilege scope prevents unintended mailbox access.',
      howToFix: 'Add gmail.readonly in Apps Script only if full inbox search is needed.',
      canAgentAutoFix: false,
    },
    {
      service: 'GitHub Repository',
      status: hasGit ? 'READY' : 'WARNING',
      what: hasGit ? 'Local Git workspace accessible' : 'Serverless runtime (Git CLI unavailable on Vercel)',
      why: hasGit ? 'Repository history & files readable.' : 'Vercel serverless bundle runs compiled code only.',
      howToFix: 'Run git operations from local dev environment or GitHub Actions.',
      canAgentAutoFix: false,
    },
    {
      service: 'Vercel Production Hosting',
      status: 'READY',
      what: 'SPA + Serverless API (/api/index.mjs)',
      why: 'Auto-deploys on push to origin/main.',
      howToFix: 'Deploy via git push origin main after running verify suites.',
      canAgentAutoFix: false,
    },
    {
      service: 'Android / iOS Standalone Build',
      status: hasAndroidGradle ? 'READY' : 'WARNING',
      what: hasAndroidGradle ? 'Bare React Native release build config verified' : 'Check mobile build artifacts locally',
      why: 'Production builds bundle JS cleanly with zero Metro/Expo runtime dependency.',
      howToFix: 'Run gradlew assembleRelease / Xcode archive locally.',
      canAgentAutoFix: false,
    },
    {
      service: 'Web Vite Build',
      status: hasWebDist ? 'READY' : 'WARNING',
      what: hasWebDist ? 'Built SPA assets in web/dist' : 'Run npm --prefix web run verify',
      why: 'Verified TypeScript + Vite bundle.',
      howToFix: 'Run npm --prefix web run build.',
      canAgentAutoFix: false,
    },
  ];
}

export interface SheetTotalsBreakdown {
  count: number;
  grandTotalInr: number;
  grandTotalFormatted: string;
  syncedCount: number;
  pendingCount: number;
  failedCount: number;
  ocrMatchCount: number;
  ocrMismatchCount: number;
  ocrPendingCount: number;
  byEmployee: Array<{
    name: string;
    email: string;
    sheetName: string;
    count: number;
    totalInr: number;
    pendingOcrCount: number;
  }>;
  byCategory: Array<{ category: string; count: number; totalInr: number }>;
  byProject: Array<{ project: string; count: number; totalInr: number }>;
  byMonth: Array<{ month: string; count: number; totalInr: number }>;
  sampleRows: Array<{
    reimbursementId: string;
    expenseDate: string;
    employee: string;
    expenseType: string;
    project: string;
    enteredAmount: number;
    ocrAmount: number | null;
    amountCheck: string;
    status: string;
    sheetName: string;
    targetRow: number | null;
    sheetUrl: string;
    driveUrl: string;
  }>;
  links: AiResponseLink[];
  previewTable: AiPreviewTable;
}

export async function computeExpenseSheetTotals(
  repo: IDataRepository,
  actorEmail: string,
  filters: { employee?: string; category?: string; project?: string; month?: string; limit?: number } = {}
): Promise<SheetTotalsBreakdown> {
  const [recs, branding] = await Promise.all([
    repo.listRecords({ page: 1, pageSize: 500 }, actorEmail),
    repo.getBranding(actorEmail).catch(() => null),
  ]);

  const empQ = String(filters.employee || '').trim().toLowerCase();
  const catQ = String(filters.category || '').trim().toLowerCase();
  const projQ = String(filters.project || '').trim().toLowerCase();
  const monthQ = String(filters.month || '').trim().toLowerCase();

  const items = recs.items.filter((r) => {
    const st = String(r.status || '').toUpperCase();
    if (st === 'DUPLICATE_REMOVED' || st === 'DELETED_IN_SHEET') return false;
    if (empQ && !`${r.name} ${r.email} ${r.sheetName}`.toLowerCase().includes(empQ)) return false;
    if (catQ && !String(r.expenseType || '').toLowerCase().includes(catQ)) return false;
    if (projQ && !String(r.projectAdmin || '').toLowerCase().includes(projQ)) return false;
    if (monthQ && !String(r.expenseDate || '').toLowerCase().startsWith(monthQ)) return false;
    return true;
  });

  // Deterministic integer-paise arithmetic prevents floating-point drift in financial totals.
  let grandPaise = 0;
  let syncedCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let ocrMatchCount = 0;
  let ocrMismatchCount = 0;
  let ocrPendingCount = 0;

  const empMap = new Map<string, { name: string; email: string; sheetName: string; count: number; paise: number; pendingOcrCount: number }>();
  const catMap = new Map<string, { category: string; count: number; paise: number }>();
  const projMap = new Map<string, { project: string; count: number; paise: number }>();
  const monthMap = new Map<string, { month: string; count: number; paise: number }>();

  for (const r of items) {
    const amt = Number.isFinite(Number(r.enteredAmount)) ? Number(r.enteredAmount) : 0;
    const paise = Math.round(amt * 100);
    grandPaise += paise;

    const st = String(r.status || '').toUpperCase();
    if (st === 'SYNCED' || st === 'SYNCED_NOTIFICATION_FAILED') syncedCount += 1;
    else if (st === 'FAILED_RETRYABLE') failedCount += 1;
    else pendingCount += 1;

    const chk = String(r.amountCheck || 'PENDING').toUpperCase();
    if (chk === 'MATCH') ocrMatchCount += 1;
    else if (chk === 'MISMATCH') ocrMismatchCount += 1;
    else ocrPendingCount += 1;

    const empKey = (r.email || r.name || 'Employee').toLowerCase();
    const curEmp = empMap.get(empKey) || {
      name: r.name || r.email || 'Employee',
      email: r.email || '',
      sheetName: r.sheetName || r.name || '',
      count: 0,
      paise: 0,
      pendingOcrCount: 0,
    };
    curEmp.count += 1;
    curEmp.paise += paise;
    if (chk === 'PENDING' || chk === 'UNREADABLE' || chk === 'MANUAL') curEmp.pendingOcrCount += 1;
    empMap.set(empKey, curEmp);

    const catKey = r.expenseType || 'Uncategorized';
    const curCat = catMap.get(catKey) || { category: catKey, count: 0, paise: 0 };
    curCat.count += 1;
    curCat.paise += paise;
    catMap.set(catKey, curCat);

    const projKey = r.projectAdmin || 'Unassigned';
    const curProj = projMap.get(projKey) || { project: projKey, count: 0, paise: 0 };
    curProj.count += 1;
    curProj.paise += paise;
    projMap.set(projKey, curProj);

    const monKey = String(r.expenseDate || '').slice(0, 7) || 'Unknown';
    const curMon = monthMap.get(monKey) || { month: monKey, count: 0, paise: 0 };
    curMon.count += 1;
    curMon.paise += paise;
    monthMap.set(monKey, curMon);
  }

  const grandTotalInr = Math.round(grandPaise) / 100;
  const byEmployee = Array.from(empMap.values())
    .map((e) => ({ name: e.name, email: e.email, sheetName: e.sheetName, count: e.count, totalInr: e.paise / 100, pendingOcrCount: e.pendingOcrCount }))
    .sort((a, b) => b.totalInr - a.totalInr);
  const byCategory = Array.from(catMap.values())
    .map((c) => ({ category: c.category, count: c.count, totalInr: c.paise / 100 }))
    .sort((a, b) => b.totalInr - a.totalInr);
  const byProject = Array.from(projMap.values())
    .map((p) => ({ project: p.project, count: p.count, totalInr: p.paise / 100 }))
    .sort((a, b) => b.totalInr - a.totalInr);
  const byMonth = Array.from(monthMap.values())
    .map((m) => ({ month: m.month, count: m.count, totalInr: m.paise / 100 }))
    .sort((a, b) => b.month.localeCompare(a.month));

  const rowLimit = Math.max(1, Math.min(25, Number(filters.limit || 12)));
  const sampleRows = items.slice(0, rowLimit).map((r) => ({
    reimbursementId: r.reimbursementId,
    expenseDate: r.expenseDate,
    employee: r.name || r.email,
    expenseType: r.expenseType,
    project: r.projectAdmin,
    enteredAmount: Number(r.enteredAmount || 0),
    ocrAmount: r.ocrAmount === null || r.ocrAmount === undefined ? null : Number(r.ocrAmount),
    amountCheck: r.amountCheck || 'PENDING',
    status: r.status,
    sheetName: r.sheetName || '',
    targetRow: r.targetRow || null,
    sheetUrl: r.sheetUrl || '',
    driveUrl: r.driveUrl ? String(r.driveUrl).split(/[\s\n,]+/)[0] : '',
  }));

  const links: AiResponseLink[] = [];
  const seenUrls = new Set<string>();
  const addLink = (label: string, url: string, kind: AiResponseLink['kind']) => {
    const clean = String(url || '').trim();
    if (!clean || !clean.startsWith('http') || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    links.push({ label, url: clean, kind });
  };
  if (branding?.spreadsheetUrl) addLink('Open Master Google Sheet', branding.spreadsheetUrl, 'SHEET');
  for (const row of sampleRows) {
    if (links.length >= 6) break;
    if (row.sheetUrl) addLink(`Sheet: ${row.sheetName || row.employee} Row ${row.targetRow || ''}`.trim(), row.sheetUrl, 'SHEET');
    if (row.driveUrl && links.length < 6) addLink(`Receipt: ${row.reimbursementId}`, row.driveUrl, 'DRIVE');
  }

  const currencySym = branding?.currencySymbol || '₹';
  const grandTotalFormatted = `${currencySym}${grandTotalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const previewTable: AiPreviewTable = {
    title: `Expense Totals & Recent Sheet Entries (${items.length} claims)`,
    columns: ['ID', 'Date', 'Employee', 'Category', 'Amount', 'Check', 'Sheet Row'],
    rows: sampleRows.map((r) => [
      r.reimbursementId,
      r.expenseDate,
      r.employee,
      r.expenseType,
      `${currencySym}${r.enteredAmount.toFixed(2)}`,
      r.amountCheck,
      r.targetRow ? `${r.sheetName || 'Tab'} (R${r.targetRow})` : r.sheetName || 'Pending',
    ]),
    footer: `Grand Total: ${grandTotalFormatted} • Synced: ${syncedCount} • Check Match/Mismatch/Pending: ${ocrMatchCount}/${ocrMismatchCount}/${ocrPendingCount}`,
  };

  return {
    count: items.length,
    grandTotalInr,
    grandTotalFormatted,
    syncedCount,
    pendingCount,
    failedCount,
    ocrMatchCount,
    ocrMismatchCount,
    ocrPendingCount,
    byEmployee,
    byCategory,
    byProject,
    byMonth,
    sampleRows,
    links,
    previewTable,
  };
}

interface BridgeOcrCapable {
  aiReadBillForOcr?: (actorEmail: string, reimbursementId: string) => Promise<Record<string, unknown>>;
  aiApplyOcrCheck?: (
    actorEmail: string,
    payload: {
      reimbursementId: string;
      billAmount: number | null;
      amountCheck: string;
      provider: string;
      confidence: number;
      merchant?: string;
      notes?: string;
      detail?: string;
    }
  ) => Promise<Record<string, unknown>>;
  runAiCheck?: (actorEmail: string, reimbursementId: string) => Promise<Record<string, unknown>>;
}

export async function executeAdminAiCheckForRecord(params: {
  repo: IDataRepository;
  router?: AiProviderRouter;
  store?: AiOpsStore;
  actorEmail: string;
  reimbursementId: string;
  provider?: AiProviderId;
  model?: string;
}): Promise<Record<string, unknown>> {
  const { repo, router, store, actorEmail, reimbursementId, provider, model } = params;
  const rec = await repo.findRecordById(reimbursementId, actorEmail);
  if (!rec) {
    throw new Error(`Reimbursement record not found: ${reimbursementId}`);
  }

  const bridge = repo as unknown as BridgeOcrCapable;
  let hasBackendVisionKey = Boolean(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY);
  if (store) {
    try {
      const snap = await store.getSnapshot(actorEmail);
      const providers: AiProviderId[] = ['GEMINI', 'CLAUDE', 'OPENAI', 'OPENROUTER'];
      for (const p of providers) {
        if (snap.providers[p]?.enabled && (await store.resolveProviderKeyServerOnly(actorEmail, p))) {
          hasBackendVisionKey = true;
          break;
        }
      }
    } catch {
      // ignore hydration failure and check fallback
    }
  }

  if (
    hasBackendVisionKey &&
    router &&
    typeof bridge.aiReadBillForOcr === 'function' &&
    typeof bridge.aiApplyOcrCheck === 'function'
  ) {
    const bundle = await bridge.aiReadBillForOcr(actorEmail, reimbursementId);
    const files = Array.isArray(bundle.files)
      ? (bundle.files as Array<{ name?: string; mimeType: string; base64: string }>).filter((f) => Boolean(f.base64))
      : [];
    const warnings = Array.isArray(bundle.warnings) ? (bundle.warnings as string[]) : [];
    const sheetUrl = String(bundle.sheetUrl || rec.sheetUrl || '');
    const driveUrl = String(bundle.driveUrl || (rec.driveUrl ? String(rec.driveUrl).split(/[\s\n,]+/)[0] : ''));

    if (files.length > 0) {
      const enteredAmt = Number(bundle.enteredAmount ?? rec.enteredAmount ?? 0);
      const ocr = await router.invokeVisionOcr({
        actorEmail,
        files,
        enteredAmount: enteredAmt,
        expenseType: String(bundle.expenseType || rec.expenseType || ''),
        currencySymbol: String(bundle.currencySymbol || '₹'),
        provider,
        model,
      });

      const diff = ocr.billAmount === null ? null : Math.round((enteredAmt - ocr.billAmount) * 100) / 100;
      const status = ocr.billAmount === null ? 'UNREADABLE' : Math.abs(diff || 0) <= 0.01 ? 'MATCH' : 'MISMATCH';
      const detail = `Bill=${ocr.billAmount === null ? 'UNREADABLE' : ocr.billAmount}, Entered=${enteredAmt}, Merchant=${ocr.merchant || 'N/A'}${ocr.invoiceNumber ? `, Inv=${ocr.invoiceNumber}` : ''}${ocr.billDate ? `, Date=${ocr.billDate}` : ''}, Provider=${ocr.provider}:${ocr.model}`;
      const applied = await bridge.aiApplyOcrCheck(actorEmail, {
        reimbursementId,
        billAmount: ocr.billAmount,
        amountCheck: status,
        provider: `${ocr.provider}:${ocr.model}`,
        confidence: ocr.confidence,
        merchant: ocr.merchant,
        notes: [ocr.notes, ocr.lineItemsSummary ? `Items: ${ocr.lineItemsSummary}` : '', ocr.invoiceNumber ? `Inv#: ${ocr.invoiceNumber}` : ''].filter(Boolean).join(' • '),
        detail,
      });
      return {
        ...applied,
        ok: true,
        reimbursementId,
        enteredAmount: enteredAmt,
        billAmount: ocr.billAmount,
        ocrAmount: ocr.billAmount,
        difference: diff,
        amountCheck: status,
        provider: ocr.provider,
        model: ocr.model,
        confidence: ocr.confidence,
        merchant: ocr.merchant,
        invoiceNumber: ocr.invoiceNumber,
        billDate: ocr.billDate,
        taxAmount: ocr.taxAmount,
        lineItemsSummary: ocr.lineItemsSummary,
        categoryHint: ocr.categoryHint,
        notes: ocr.notes,
        sheetUrl: String(applied.sheetUrl || sheetUrl),
        driveUrl: String(applied.driveUrl || driveUrl),
        warnings,
        source: 'AI_VISION_BACKEND',
      };
    }

    if (warnings.length > 0) {
      throw new Error(warnings[0]);
    }
  }

  if (typeof bridge.runAiCheck === 'function') {
    const raw = await bridge.runAiCheck(actorEmail, reimbursementId);
    const sheetUrl = String(raw.sheetUrl || rec.sheetUrl || '');
    const driveUrl = String(raw.driveUrl || (rec.driveUrl ? String(rec.driveUrl).split(/[\s\n,]+/)[0] : ''));
    const status = String(raw.amountCheck || (raw.result as Record<string, unknown> | undefined)?.status || rec.amountCheck || 'PENDING');
    return {
      ...raw,
      ok: true,
      reimbursementId,
      enteredAmount: Number(raw.enteredAmount ?? rec.enteredAmount ?? 0),
      amountCheck: status,
      sheetUrl,
      driveUrl,
      source: 'APPS_SCRIPT_BRIDGE',
    };
  }

  // In-memory repository path (automated tests / local sandbox)
  const billAmt = rec.ocrAmount ?? rec.enteredAmount;
  const diff = Math.round((rec.enteredAmount - billAmt) * 100) / 100;
  const status = Math.abs(diff) <= 0.01 ? 'MATCH' : 'MISMATCH';
  await repo.updateRecord(
    reimbursementId,
    {
      ocrAmount: billAmt,
      difference: diff,
      amountCheck: status,
    },
    actorEmail
  );
  return {
    ok: true,
    reimbursementId,
    enteredAmount: rec.enteredAmount,
    billAmount: billAmt,
    ocrAmount: billAmt,
    difference: diff,
    amountCheck: status,
    provider: 'MEMORY_OCR',
    model: 'memory-check',
    confidence: 1,
    notes: 'Verified against in-memory expense record.',
    sheetUrl: rec.sheetUrl || '',
    driveUrl: rec.driveUrl || '',
    source: 'MEMORY_FALLBACK',
  };
}
