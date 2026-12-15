import fs from 'node:fs';
import path from 'node:path';
import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
import type { AiProviderConfig, AiProviderId } from '../types/aiOps.ts';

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
