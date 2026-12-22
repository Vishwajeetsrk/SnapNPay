import crypto from 'node:crypto';

export type DbDriver = 'memory' | 'apps_script' | 'google_workspace' | 'postgres';

export interface BackendEnv {
  port: number;
  environment: 'DEV' | 'STAGING' | 'PRODUCTION';
  jwtSecret: string;
  bridgeSharedSecret: string;
  allowedDomains: string[];
  googleClientId: string;
  dbDriver: DbDriver;
  appsScriptBridgeUrl: string;
  bridgeServiceActorEmail: string;
  corsAllowedOrigins: string[];
  firebaseProjectId: string;
  firebaseClientEmail: string;
  firebasePrivateKey: string;
  devAdminEmail: string;
  googleSpreadsheetId: string;
  googleRootDriveFolderId: string;
  databaseUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseSecretKey: string;
  supabaseJwksUrl: string;
  maxFileMb: number;
  maxFilesPerSubmission: number;
}

const DEV_JWT_FALLBACK = 'snapnpay-dev-only-jwt-secret-change-me';
const DEV_BRIDGE_FALLBACK = 'snapnpay-dev-bridge-secret';

function isPlaceholderValue(value: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return true;
  return (
    v.includes('replace-with') ||
    v.startsWith('your-') ||
    v.includes('your_deployment_id') ||
    v === 'unconfigured'
  );
}

export function getSecretFingerprint(secret: string): string {
  const clean = String(secret || '').trim();
  if (!clean || isPlaceholderValue(clean) || clean === DEV_BRIDGE_FALLBACK || clean === DEV_JWT_FALLBACK) {
    return '';
  }
  return crypto.createHash('sha256').update(clean).digest('hex').slice(0, 8);
}

export function isBridgeSecretConfigured(env: BackendEnv): boolean {
  return Boolean(getSecretFingerprint(env.bridgeSharedSecret)) && env.bridgeSharedSecret.length >= 32;
}

/**
 * Fail closed in PRODUCTION when required security or connector settings are missing or left as placeholders.
 */
export function validateProductionEnv(env: BackendEnv): void {
  if (env.environment !== 'PRODUCTION') return;

  const errors: string[] = [];
  if (isPlaceholderValue(env.jwtSecret) || env.jwtSecret === DEV_JWT_FALLBACK || env.jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be a strong non-default secret (at least 32 characters) in PRODUCTION.');
  }
  if (!env.allowedDomains.length || env.allowedDomains.includes('example.org')) {
    errors.push('ALLOWED_DOMAINS must specify your real organization domain(s), not example.org, in PRODUCTION.');
  }
  if (env.dbDriver === 'apps_script') {
    if (
      isPlaceholderValue(env.bridgeSharedSecret) ||
      env.bridgeSharedSecret === DEV_BRIDGE_FALLBACK ||
      env.bridgeSharedSecret.length < 32
    ) {
      errors.push('BRIDGE_SHARED_SECRET must be a strong non-default secret (at least 32 characters) in PRODUCTION.');
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid PRODUCTION configuration:\n- ${errors.join('\n- ')}`);
  }
}

function parseFirebaseServiceAccountEnv(raw: string | undefined): {
  projectId: string;
  clientEmail: string;
  privateKey: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { projectId: '', clientEmail: '', privateKey: '' };

  const tryParseJson = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
      if (typeof parsed === 'string') {
        const inner = JSON.parse(parsed) as unknown;
        if (inner && typeof inner === 'object') return inner as Record<string, unknown>;
      }
    } catch {
      // Ignore parse failures on non-JSON candidates
    }
    return null;
  };

  let obj = tryParseJson(trimmed);
  if (!obj && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    obj = tryParseJson(trimmed.slice(1, -1));
  }
  if (!obj && !trimmed.startsWith('{')) {
    try {
      const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
      obj = tryParseJson(decoded);
    } catch {
      // Ignore invalid base64
    }
  }
  if (!obj) return { projectId: '', clientEmail: '', privateKey: '' };
  return {
    projectId: String(obj.project_id || '').trim(),
    clientEmail: String(obj.client_email || '').trim(),
    privateKey: String(obj.private_key || '').trim(),
  };
}

function normalizePrivateKeyEnv(raw: string): string {
  let clean = String(raw || '').trim();
  if ((clean.startsWith('"') && clean.endsWith('"')) || (clean.startsWith("'") && clean.endsWith("'"))) {
    clean = clean.slice(1, -1);
  }
  return clean.replace(/\\n/g, '\n');
}

export function loadEnv(): BackendEnv {
  const envName = (process.env.ENVIRONMENT || 'DEV').toUpperCase();
  const environment =
    envName === 'PRODUCTION' || envName === 'STAGING' ? envName : 'DEV';
  const driverRaw = (process.env.DB_DRIVER || 'memory').toLowerCase();
  const dbDriver: DbDriver =
    driverRaw === 'apps_script' ||
    driverRaw === 'google_workspace' ||
    driverRaw === 'postgres'
      ? driverRaw
      : 'memory';

  const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };

  const svcAccount = parseFirebaseServiceAccountEnv(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const resolvedProjectId = (process.env.FIREBASE_PROJECT_ID || svcAccount.projectId || 'snapnpay-30e78').trim();
  const resolvedClientEmail = (process.env.FIREBASE_CLIENT_EMAIL || svcAccount.clientEmail || '').trim();
  const resolvedPrivateKey = normalizePrivateKeyEnv(process.env.FIREBASE_PRIVATE_KEY || svcAccount.privateKey || '');

  const env: BackendEnv = {
    port: parsePositiveInt(process.env.PORT, 4000),
    environment,
    jwtSecret: (process.env.JWT_SECRET || DEV_JWT_FALLBACK).trim(),
    bridgeSharedSecret: (process.env.BRIDGE_SHARED_SECRET || DEV_BRIDGE_FALLBACK).trim(),
    allowedDomains: (process.env.ALLOWED_DOMAINS || 'example.org')
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    dbDriver,
    appsScriptBridgeUrl: process.env.APPS_SCRIPT_BRIDGE_URL || '',
    bridgeServiceActorEmail: (process.env.BRIDGE_SERVICE_ACTOR_EMAIL || '').trim().toLowerCase(),
    corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    firebaseProjectId: resolvedProjectId,
    firebaseClientEmail: resolvedClientEmail,
    firebasePrivateKey: resolvedPrivateKey,
    devAdminEmail: (process.env.DEV_ADMIN_EMAIL || '').trim().toLowerCase(),
    googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID || '',
    googleRootDriveFolderId: process.env.GOOGLE_ROOT_DRIVE_FOLDER_ID || '',
    databaseUrl: process.env.DATABASE_URL || '',
    supabaseUrl: (process.env.SUPABASE_URL || 'https://mtlmhjcpdujhyaheejaz.supabase.co').trim(),
    supabasePublishableKey: (process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_SQeWZWzKZ_VBIrcFPLWGGA_O0_Rqw-d').trim(),
    supabaseSecretKey: (process.env.SUPABASE_SECRET_KEY || '').trim(),
    supabaseJwksUrl: (process.env.SUPABASE_JWKS_URL || 'https://mtlmhjcpdujhyaheejaz.supabase.co/auth/v1/.well-known/jwks.json').trim(),
    maxFileMb: parsePositiveInt(process.env.MAX_FILE_MB, 8),
    maxFilesPerSubmission: parsePositiveInt(process.env.MAX_FILES_PER_SUBMISSION, 5),
  };

  validateProductionEnv(env);
  return env;
}
