import crypto from 'node:crypto';
import http from 'node:http';
import { loadEnv, getSecretFingerprint, isBridgeSecretConfigured, type BackendEnv } from './config/env.ts';
import { AuthError, authenticateRequest, isPrivilegedRole, requireRole } from './middleware/auth.ts';
import { RateLimiter } from './middleware/rateLimit.ts';
import { BridgeError } from './repositories/appsScriptBridgeRepository.ts';
import { createRepository } from './repositories/index.ts';
import type { IDataRepository } from './repositories/types.ts';
import { AdminService } from './services/adminService.ts';
import { AuthService, type GoogleTokenVerifier } from './services/authService.ts';
import {
  dispatchFcmNotification,
  generateFirebasePasswordResetLink,
  type FirebaseTokenVerifier,
} from './services/firebaseService.ts';
import { NotFoundError, RecordService } from './services/recordService.ts';
import { createAiOpsServices, handleAiOpsRoute } from './routes/aiOpsRoutes.ts';
import { executeAdminAiCheckForRecord } from './services/aiWorkspaceToolsHelpers.ts';
import { validateEmail, validateUploadedFile, ValidationError } from './services/validationService.ts';
import type { DocumentRecord } from './types/domain.ts';
import { normalizeBase64Payload } from './utils/base64.ts';
import { newUuid } from './utils/crypto.ts';

const recentUploadDedupeCache = new Map<string, { doc: DocumentRecord; expiresAt: number }>();

const DEFAULT_ALLOWED_ORIGINS = [
  'https://websnapnpay.vercel.app',
  'https://snapnpay-web.vishwajeetsrk.workers.dev',
];

function isAllowedCorsOrigin(origin: string, env: BackendEnv): boolean {
  if (!origin) return false;
  const normalized = origin.replace(/\/+$/, '');
  const allowSet = new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...env.corsAllowedOrigins.map((o) => o.replace(/\/+$/, '')),
  ]);
  if (allowSet.has(normalized)) return true;
  if (env.environment === 'DEV') {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) return true;
  }
  return false;
}

function resolveCorsHeaders(req: http.IncomingMessage, env: BackendEnv): Record<string, string> {
  const origin = String(req.headers.origin || '').trim();
  const base: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With,X-Request-Id',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin && isAllowedCorsOrigin(origin, env)) {
    base['Access-Control-Allow-Origin'] = origin.replace(/\/+$/, '');
  }
  return base;
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  requestId?: string,
  cacheControl?: string,
  corsHeaders?: Record<string, string>,
  isProd = false
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    ...(isProd ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
    ...(corsHeaders || {
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Requested-With,X-Request-Id',
    }),
  };
  if (cacheControl) headers['Cache-Control'] = cacheControl;
  if (requestId) headers['X-Request-Id'] = requestId;
  res.writeHead(status, headers);
  if (status === 204 || status === 304) {
    res.end();
    return;
  }
  res.end(JSON.stringify(body));
}

const MAX_JSON_BODY_BYTES = 6 * 1024 * 1024;

async function readJsonBody(req: http.IncomingMessage, maxBytes = MAX_JSON_BODY_BYTES): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new ValidationError(`Request payload exceeds maximum ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ValidationError('Request body must be a JSON object.');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('Request body must be valid JSON.');
  }
}

export function createAppServer(
  env: BackendEnv,
  repo: IDataRepository,
  googleTokenVerifier?: GoogleTokenVerifier,
  firebaseTokenVerifier?: FirebaseTokenVerifier
): http.Server {
  const authSvc = new AuthService(env, repo, googleTokenVerifier, firebaseTokenVerifier);
  const recordsSvc = new RecordService(repo);
  const adminSvc = new AdminService(repo, env);
  const aiServices = createAiOpsServices(env, repo);
  const limiter = new RateLimiter(180, 60_000);
  const authLimiter = new RateLimiter(40, 60_000);

  async function notifyConfigUpdate(scope: string, actorEmail?: string): Promise<void> {
    try {
      const users = await repo.listUsers(actorEmail);
      const tokens = users.filter((u) => u.active && u.fcmToken).map((u) => String(u.fcmToken));
      if (tokens.length) {
        await dispatchFcmNotification(env, tokens, {
          type: 'CONFIG_UPDATED',
          scope,
          ts: String(Date.now()),
        });
      }
    } catch {
      // Non-fatal push broadcast
    }
  }

  async function notifyRecordUpdate(userId: string, reimbursementId: string, status: string): Promise<void> {
    try {
      const target = userId.includes('@') ? await repo.findUserByEmail(userId) : await repo.findUserById(userId);
      if (target?.fcmToken) {
        await dispatchFcmNotification(
          env,
          [target.fcmToken],
          {
            type: 'REIMBURSEMENT_UPDATED',
            reimbursementId,
            status,
            ts: String(Date.now()),
          },
          {
            title: `Expense ${reimbursementId}`,
            body: `Status updated to ${status}`,
          }
        );
      }
    } catch {
      // Non-fatal push broadcast
    }
  }

  return http.createServer(async (req, res) => {
    const requestId = newUuid();
    const cors = resolveCorsHeaders(req, env);
    const respond = (status: number, body: unknown, cacheControl?: string) =>
      sendJson(res, status, body, requestId, cacheControl, cors, env.environment === 'PRODUCTION');

    if (req.method === 'OPTIONS') {
      respond(204, {});
      return;
    }

    const clientIp = req.socket.remoteAddress || 'unknown';
    if (!limiter.allow(clientIp)) {
      respond(429, { ok: false, errorCode: 'SNP-RATE-001', message: 'Too many requests.', requestId }, 'no-store');
      return;
    }

    try {
      let url: URL;
      try {
        url = new URL(req.url || '/', 'http://localhost');
      } catch {
        throw new ValidationError('Malformed request URL.');
      }
      const path = url.pathname;
      const method = req.method || 'GET';

      // Health probe (public). ?deep=1 also verifies the signed Apps Script bridge safely without exposing secrets.
      if (method === 'GET' && path === '/health') {
        const deep = url.searchParams.get('deep') === '1';
        let bridge: Record<string, unknown> | undefined;
        if (deep) {
          const configFlags = {
            bridgeUrlConfigured: Boolean(env.appsScriptBridgeUrl),
            bridgeSecretConfigured: Boolean(env.bridgeSharedSecret && env.bridgeSharedSecret.length >= 32),
            firebaseProjectConfigured: Boolean(env.firebaseProjectId),
            allowedDomainsConfigured: env.allowedDomains.length > 0 && !env.allowedDomains.includes('example.org'),
          };
          if (env.dbDriver === 'apps_script') {
            try {
              const bridgeCapable = repo as unknown as {
                pingBridge?: () => Promise<{ service?: string; env?: string }>;
              };
              const pong = typeof bridgeCapable.pingBridge === 'function' ? await bridgeCapable.pingBridge() : null;
              bridge = {
                ok: Boolean(pong && pong.service),
                ...configFlags,
                bridgeService: pong?.service || 'snapnpay-apps-script-bridge',
                bridgeEnv: pong?.env || '',
              };
            } catch (err) {
              const errCode = err instanceof BridgeError || err instanceof AuthError ? err.code : 'SNP-BRIDGE-ERR';
              console.error(
                `[snapnpay] Deep health bridge check failed requestId=${requestId} code=${errCode}`,
                err instanceof Error ? err.message : err
              );
              bridge = {
                ok: false,
                ...configFlags,
                errorCode: errCode,
              };
            }
          } else {
            bridge = { ok: true, ...configFlags };
          }
        }
        const healthy = bridge ? Boolean(bridge.ok) : true;
        respond(healthy ? 200 : 503, {
          ok: healthy,
          service: 'snapnpay-backend',
          driver: repo.driverName,
          environment: env.environment,
          version: '1.0.0',
          timestamp: new Date().toISOString(),
          ...(bridge ? { bridge } : {}),
        }, 'no-store');
        return;
      }

      // Public service index: keeps the deployment root and /api from returning an auth error.
      // Every data route below still requires a Bearer token.
      if (method === 'GET' && (path === '/' || path === '/api' || path === '/api/')) {
        respond(200, {
          ok: true,
          service: 'snapnpay-backend',
          environment: env.environment,
          health: '/health',
          login: 'POST /api/auth/login',
          auth: 'Send "Authorization: Bearer <token>" for all /api routes except /api and /api/auth/login.',
        }, 'public, max-age=300, s-maxage=300');
        return;
      }

      // Public Login / Firebase ID Token / Google Token Exchange
      if (method === 'POST' && path === '/api/auth/login') {
        if (!authLimiter.allow(`auth:${clientIp}`)) {
          respond(429, { ok: false, errorCode: 'SNP-RATE-AUTH', message: 'Too many sign-in attempts. Wait 60 seconds.', requestId }, 'no-store');
          return;
        }
        const body = await readJsonBody(req);
        const result = await authSvc.login(body);
        respond(200, { ok: true, ...result }, 'no-store');
        return;
      }

      // Public Password Reset (ensures authorized SnapNPay_Users exist in Firebase Auth & dispatches branded reset link via Workspace Gmail when Firebase Admin is configured)
      if (method === 'POST' && path === '/api/auth/password-reset') {
        if (!authLimiter.allow(`reset:${clientIp}`)) {
          respond(429, { ok: false, errorCode: 'SNP-RATE-AUTH', message: 'Too many password reset attempts. Wait 60 seconds.', requestId }, 'no-store');
          return;
        }
        const body = await readJsonBody(req);
        const cleanEmail = validateEmail(body.email);
        const hasAdminConfig = Boolean(env.firebaseProjectId && (env.firebaseClientEmail && env.firebasePrivateKey || process.env.GOOGLE_APPLICATION_CREDENTIALS));
        let clientTriggerRequired = !hasAdminConfig;
        try {
          const targetUser = await repo.findUserByEmail(cleanEmail);
          if (targetUser && targetUser.active && hasAdminConfig) {
            const linkRes = await generateFirebasePasswordResetLink(
              env,
              targetUser.email,
              targetUser.name,
              targetUser.role
            );
            const mailer = repo as unknown as {
              sendPasswordResetEmail?: (email: string, name: string, resetUrl: string) => Promise<{ ok: boolean }>;
            };
            if (linkRes.adminConfigured && linkRes.resetUrl && typeof mailer.sendPasswordResetEmail === 'function') {
              await mailer.sendPasswordResetEmail(targetUser.email, targetUser.name, linkRes.resetUrl);
              clientTriggerRequired = false;
            } else {
              clientTriggerRequired = true;
            }
          }
        } catch (resetErr) {
          console.warn('[auth] Password reset helper skipped:', resetErr instanceof Error ? resetErr.message : resetErr);
          clientTriggerRequired = true;
        }
        respond(200, {
          ok: true,
          clientTriggerRequired,
          message: 'If an authorized account exists for this email, password reset instructions have been sent.',
        }, 'no-store');
        return;
      }

      if (method === 'GET' && path === '/api/auth/config') {
        const candidateIds = (env.googleClientId || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const webClientId =
          candidateIds.find((id) => /\.apps\.googleusercontent\.com$/i.test(id)) || candidateIds[0] || '';
        const passwordAdminReady = Boolean(
          env.firebaseProjectId &&
            ((env.firebaseClientEmail && env.firebasePrivateKey) || process.env.GOOGLE_APPLICATION_CREDENTIALS)
        );
        respond(
          200,
          {
            ok: true,
            googleClientId: webClientId,
            firebaseProjectId: env.firebaseProjectId,
            passwordAdminReady,
          },
          'no-store'
        );
        return;
      }

      // Only /api/* and protected /admin/health require Auth below.
      if (!path.startsWith('/api/') && path !== '/admin/health') {
        respond(404, { ok: false, errorCode: 'SNP-NOT-FOUND', message: 'Endpoint not found.', requestId });
        return;
      }

      // Authenticated routes below
      const user = await authenticateRequest(req.headers.authorization, env, repo, firebaseTokenVerifier);

      if (method === 'GET' && path === '/admin/health') {
        const health = await adminSvc.getHealthReport(user);
        const pingCapable = repo as unknown as {
          pingBridge?: (actorEmail?: string) => Promise<Record<string, unknown>>;
        };
        const bridgeDiagnostics =
          typeof pingCapable.pingBridge === 'function'
            ? await pingCapable.pingBridge(user.email)
            : {
                reachable: false,
                deploymentActive: false,
                bridgeSecretConfigured: isBridgeSecretConfigured(env),
                backendSecretFingerprint: getSecretFingerprint(env.bridgeSharedSecret),
                hmacFingerprintMatch: false,
                serviceActorValid: Boolean(env.bridgeServiceActorEmail || user.email),
              };
        respond(200, { ok: true, health, bridgeDiagnostics }, 'no-store');
        return;
      }

      if (method === 'GET' && path === '/api/users/me') {
        respond(200, { ok: true, user });
        return;
      }
      if (method === 'DELETE' && path === '/api/users/me') {
        await repo.upsertUser({ ...user, active: false });
        respond(200, { ok: true, deactivated: true });
        return;
      }

      if (
        await handleAiOpsRoute({
          req,
          path,
          method,
          user,
          env,
          repo,
          ai: aiServices,
          respond,
          readJsonBody,
        })
      ) {
        return;
      }

      if (method === 'GET' && path === '/api/config/version') {
        const bridgeCapable = repo as unknown as {
          getConfigVersion?: (actorEmail?: string) => Promise<{ version: string; appVersion?: string; maintenanceMode?: boolean }>;
        };
        if (typeof bridgeCapable.getConfigVersion === 'function') {
          const cv = await bridgeCapable.getConfigVersion(user.email);
          respond(200, { ok: true, ...cv }, 'no-store');
          return;
        }
        const branding = await repo.getBranding(user.email);
        respond(200, {
          ok: true,
          version: branding.configVersion || branding.updatedAt || '1',
          updatedAt: branding.updatedAt,
          appName: branding.appName,
        }, 'no-store');
        return;
      }

      if (method === 'GET' && path === '/api/bootstrap') {
        const refresh = url.searchParams.get('refresh') === '1';
        const bridgeCapable = repo as unknown as {
          getBootstrapForUser?: (actorEmail: string, forceRefresh?: boolean) => Promise<{
            user?: typeof user;
            branding: Awaited<ReturnType<typeof repo.getBranding>>;
            lists: Awaited<ReturnType<typeof repo.listDropdowns>>;
          }>;
        };
        let resolvedUser = user;
        let branding: Awaited<ReturnType<typeof repo.getBranding>>;
        let lists: Awaited<ReturnType<typeof repo.listDropdowns>>;
        if (typeof bridgeCapable.getBootstrapForUser === 'function') {
          const boot = await bridgeCapable.getBootstrapForUser(user.email, refresh);
          resolvedUser = boot.user || user;
          branding = boot.branding;
          lists = boot.lists;
        } else {
          branding = await repo.getBranding(user.email);
          lists = await repo.listDropdowns(false, user.email);
        }
        const enrichedUser = {
          ...resolvedUser,
          driveFolderUrl:
            resolvedUser.driveFolderUrl ||
            (resolvedUser.driveFolderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(resolvedUser.driveFolderId)}` : ''),
        };
        respond(200, { ok: true, user: enrichedUser, branding, lists }, 'no-store');
        return;
      }

      if (method === 'PATCH' && path === '/api/profile') {
        const body = await readJsonBody(req);
        const nextName = body.name !== undefined ? String(body.name || '').trim() : undefined;
        const nextAvatar = body.avatarUrl !== undefined ? String(body.avatarUrl || '').trim() : undefined;
        if (nextName !== undefined && nextName.length < 2) {
          throw new ValidationError('Display name must be at least 2 characters.');
        }
        if (
          nextAvatar !== undefined &&
          nextAvatar !== '' &&
          !/^https:\/\//i.test(nextAvatar) &&
          !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(nextAvatar)
        ) {
          throw new ValidationError('Profile photo must be an https:// URL or PNG/JPEG image.');
        }
        if (nextAvatar && nextAvatar.length > 48_000) {
          throw new ValidationError('Profile photo is too large (max ~35 KB compressed thumbnail).');
        }
        const profileCapable = repo as unknown as {
          updateUserProfile?: (email: string, patch: { name?: string; avatarUrl?: string }) => Promise<typeof user>;
        };
        const updatedUser =
          typeof profileCapable.updateUserProfile === 'function'
            ? await profileCapable.updateUserProfile(user.email, { name: nextName, avatarUrl: nextAvatar })
            : await repo.upsertUser({
                ...user,
                ...(nextName !== undefined ? { name: nextName } : {}),
                ...(nextAvatar !== undefined ? { avatarUrl: nextAvatar } : {}),
              });
        respond(200, { ok: true, user: updatedUser });
        return;
      }

      if (method === 'GET' && path === '/api/lists') {
        const lists = await repo.listDropdowns(false, user.email);
        respond(200, { ok: true, items: lists }, 'no-store');
        return;
      }

      if (method === 'GET' && path === '/api/dashboard') {
        if (url.searchParams.get('refresh') === '1') {
          const cacheCapable = repo as unknown as { clearRecordsCache?: () => void };
          cacheCapable.clearRecordsCache?.();
        }
        const summary = await recordsSvc.getDashboardSummary(user);
        respond(200, { ok: true, summary }, 'no-store');
        return;
      }

      if (method === 'GET' && path === '/api/sync') {
        const sinceRaw = String(url.searchParams.get('since') || '').trim();
        const sinceMs = sinceRaw ? Date.parse(sinceRaw) : 0;
        const [branding, list] = await Promise.all([
          repo.getBranding(user.email),
          recordsSvc.listForUser(user, { page: 1, pageSize: 100 }),
        ]);
        const changedRecords =
          Number.isFinite(sinceMs) && sinceMs > 0
            ? list.items.filter((r) => Date.parse(r.updatedAt || r.createdAt || '') > sinceMs)
            : list.items;
        respond(
          200,
          {
            ok: true,
            version: branding.configVersion || '',
            serverTime: new Date().toISOString(),
            changedRecords,
            total: changedRecords.length,
          },
          'no-store'
        );
        return;
      }

      if (method === 'GET' && path === '/api/records') {
        if (url.searchParams.get('refresh') === '1') {
          const cacheCapable = repo as unknown as { clearRecordsCache?: () => void };
          cacheCapable.clearRecordsCache?.();
        }
        const result = await recordsSvc.listForUser(user, {
          query: url.searchParams.get('query') || '',
          status: url.searchParams.get('status') || '',
          category: url.searchParams.get('category') || '',
          dateFrom: url.searchParams.get('dateFrom') || '',
          dateTo: url.searchParams.get('dateTo') || '',
          page: Number(url.searchParams.get('page') || 1),
          pageSize: Number(url.searchParams.get('pageSize') || 20),
        });
        respond(200, { ok: true, ...result }, 'no-store');
        return;
      }

      if (method === 'POST' && path === '/api/records') {
        const body = await readJsonBody(req);
        const result = await recordsSvc.submitExpense(user, body);
        void notifyRecordUpdate(user.userId, result.record.reimbursementId, result.record.status);
        respond(result.duplicate ? 200 : 201, { ok: true, ...result });
        return;
      }

      const recMatch = path.match(/^\/api\/records\/([^/]+)$/);
      if (recMatch) {
        const id = decodeURIComponent(recMatch[1]);
        if (method === 'GET') {
          const record = await recordsSvc.getById(user, id);
          respond(200, { ok: true, record }, 'no-store');
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const record = await recordsSvc.updateForUser(user, id, body);
          void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
          respond(200, { ok: true, record });
          return;
        }
        if (method === 'DELETE') {
          const deleted = await recordsSvc.deleteForUser(user, id);
          respond(200, { ok: true, deleted });
          return;
        }
      }

      const adminReviewMatch = path.match(/^\/api\/admin\/records\/([^/]+)\/review$/);
      if (adminReviewMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const record = await recordsSvc.reviewRecord(user, decodeURIComponent(adminReviewMatch[1]), body);
        void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
        respond(200, { ok: true, record });
        return;
      }

      const recJustifyMatch = path.match(/^\/api\/records\/([^/]+)\/justify$/);
      if (recJustifyMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const record = await recordsSvc.justifyRecord(user, decodeURIComponent(recJustifyMatch[1]), body);
        void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
        respond(200, { ok: true, record });
        return;
      }

      const recRetryMatch = path.match(/^\/api\/records\/([^/]+)\/retry$/);
      if (recRetryMatch && method === 'POST') {
        const record = await recordsSvc.retryRecord(user, decodeURIComponent(recRetryMatch[1]));
        void notifyRecordUpdate(record.userId, record.reimbursementId, record.status);
        respond(200, { ok: true, record });
        return;
      }

      if (method === 'POST' && path === '/api/documents/upload') {
        const uploadStartedMs = Date.now();
        if (user.role === 'VIEWER') {
          throw new AuthError(403, 'SNP-AUTH-005', 'Viewer accounts have read-only access.');
        }
        const body = await readJsonBody(req, 24 * 1024 * 1024);
        const branding = await repo.getBranding(user.email);
        const filename = String(body.filename || 'receipt.bin');
        const mimeType = String(body.mimeType || 'application/octet-stream');
        const normalizedB64 = normalizeBase64Payload(String(body.base64Content || ''), mimeType);
        const base64Content = normalizedB64.rawBase64;
        const recordId = String(body.recordId || 'UNLINKED');
        const kindRaw = String(body.kind || 'BILL').toUpperCase();
        const kind = kindRaw === 'GPAY' || kindRaw === 'COMMENT' || kindRaw === 'REPORT' ? kindRaw : 'BILL';
        const billNumRaw = Number(body.billNumber);
        const billNumber = Number.isInteger(billNumRaw) && billNumRaw >= 1 && billNumRaw <= 10 ? billNumRaw : undefined;

        const validated = validateUploadedFile(filename, normalizedB64.mimeType, base64Content, branding);
        const fileHash = crypto.createHash('sha256').update(base64Content).digest('hex');
        const dedupeKey = `${user.userId}:${recordId}:${kind}:${fileHash}`;
        const cachedDoc = recentUploadDedupeCache.get(dedupeKey);
        if (cachedDoc && cachedDoc.expiresAt > Date.now()) {
          console.info(
            `[snapnpay-upload] requestId=${requestId} reimbursementId=${recordId} documentId=${cachedDoc.doc.documentId} stage=DEDUPED status=200 latencyMs=${Date.now() - uploadStartedMs}`
          );
          respond(200, {
            ok: true,
            document: {
              ...cachedDoc.doc,
              filename: cachedDoc.doc.originalFilename,
              sizeBytes: cachedDoc.doc.fileSize,
              reimbursementId: cachedDoc.doc.recordId,
            },
            deduplicated: true,
          });
          return;
        }
        const doc = await repo.storeDocument({
          userId: user.userId,
          actorEmail: user.email,
          recordId,
          kind,
          billNumber,
          originalFilename: validated.safeFilename,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          folderId: user.driveFolderId || 'ROOT',
          base64Content,
        });
        console.info(
          `[snapnpay-upload] requestId=${requestId} reimbursementId=${recordId} documentId=${doc.documentId} stage=COMPLETE status=200 latencyMs=${Date.now() - uploadStartedMs}`
        );
        recentUploadDedupeCache.set(dedupeKey, { doc, expiresAt: Date.now() + 15 * 60 * 1000 });
        if (recentUploadDedupeCache.size > 500) {
          const oldest = recentUploadDedupeCache.keys().next().value;
          if (oldest) recentUploadDedupeCache.delete(oldest);
        }
        if (repo.driverName !== 'apps_script') {
          await repo.appendAudit({
            logId: newUuid(),
            userId: user.userId,
            actorEmail: user.email,
            action: 'FILE_UPLOADED',
            entity: 'DOCUMENTS',
            entityId: doc.documentId,
            oldStatus: '',
            newStatus: doc.status,
            metadata: `${doc.originalFilename} (${doc.fileSize} bytes, sha256=${fileHash.slice(0, 12)})`,
            timestamp: new Date().toISOString(),
          });
        }
        respond(201, { ok: true, document: { ...doc, fileHash } });
        return;
      }

      const filePreviewMatch = path.match(/^\/api\/documents\/file\/([^/]+)$/);
      if (method === 'GET' && filePreviewMatch) {
        const fileId = decodeURIComponent(filePreviewMatch[1]).trim();
        if (!/^[a-zA-Z0-9_-]{5,120}$/.test(fileId)) {
          throw new ValidationError('Invalid Drive file ID.');
        }
        const bridgeCapable = repo as unknown as {
          getDriveFilePreview?: (
            actorEmail: string,
            fileId: string
          ) => Promise<{
            ok: boolean;
            fileId: string;
            name: string;
            mimeType: string;
            sizeBytes: number;
            isPdf: boolean;
            tooLarge: boolean;
            driveUrl: string;
            base64?: string;
          }>;
        };
        if (typeof bridgeCapable.getDriveFilePreview !== 'function') {
          respond(404, { ok: false, errorCode: 'SNP-DOC-404', message: 'Preview is only available with Workspace Drive bridge.', requestId });
          return;
        }
        const preview = await bridgeCapable.getDriveFilePreview(user.email, fileId);
        if (url.searchParams.get('format') === 'json') {
          respond(200, { ok: true, file: preview }, 'private, max-age=120');
          return;
        }
        if (preview.tooLarge || !preview.base64) {
          respond(413, {
            ok: false,
            errorCode: 'SNP-DOC-LARGE',
            message: 'Attachment exceeds inline preview limit; open directly in Google Drive.',
            driveUrl: preview.driveUrl,
            isPdf: preview.isPdf,
            name: preview.name,
            requestId,
          });
          return;
        }
        const bin = Buffer.from(preview.base64, 'base64');
        const safeFilename = String(preview.name || 'attachment').replace(/["\r\n]/g, '_');
        res.writeHead(200, {
          'Content-Type': preview.mimeType || 'application/octet-stream',
          'Content-Length': String(bin.length),
          'Content-Disposition': `inline; filename="${safeFilename}"`,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'cross-origin',
          'X-Request-Id': requestId,
          ...cors,
        });
        res.end(bin);
        return;
      }

      if (method === 'GET' && path === '/api/documents') {
        const docs = await repo.listDocuments(isPrivilegedRole(user.role) ? {} : { userId: user.userId });
        respond(200, { ok: true, items: docs }, 'no-store');
        return;
      }

      const docMatch = path.match(/^\/api\/documents\/([^/]+)$/);
      if (docMatch) {
        const docId = decodeURIComponent(docMatch[1]);
        const doc = await repo.findDocumentById(docId);
        if (!doc) {
          respond(404, { ok: false, errorCode: 'SNP-DOC-404', message: 'Document not found.', requestId });
          return;
        }
        if (doc.userId !== user.userId && !isPrivilegedRole(user.role)) {
          throw new AuthError(403, 'SNP-AUTH-006', 'Unauthorized document access.');
        }
        if (method === 'GET') {
          respond(200, { ok: true, document: doc });
          return;
        }
        if (method === 'DELETE') {
          if (user.role === 'VIEWER') {
            throw new AuthError(403, 'SNP-AUTH-005', 'Viewer accounts have read-only access.');
          }
          await repo.deleteDocument(docId);
          respond(200, { ok: true, deleted: true });
          return;
        }
      }

      if (method === 'POST' && path === '/api/notifications/push-token') {
        const body = await readJsonBody(req);
        const fcmToken = String(body.fcmToken || body.pushToken || '').trim();
        const expoPushToken = String(body.expoPushToken || '').trim();
        await repo.upsertUser({
          ...user,
          fcmToken: fcmToken || user.fcmToken,
          expoPushToken: expoPushToken || user.expoPushToken,
        });
        respond(200, { ok: true, saved: Boolean(fcmToken || expoPushToken) });
        return;
      }

      if (method === 'GET' && path === '/api/notifications') {
        const items = await repo.listNotifications(user.userId);
        respond(200, { ok: true, items }, 'no-store');
        return;
      }

      const notifReadMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (method === 'PATCH' && notifReadMatch) {
        const updated = await repo.markNotificationRead(decodeURIComponent(notifReadMatch[1]), user.userId);
        respond(200, { ok: true, updated });
        return;
      }

      if (method === 'GET' && path === '/api/reports') {
        const report = await adminSvc.getReportsSummary(user);
        respond(200, { ok: true, report }, 'no-store');
        return;
      }

      // Admin Endpoints
      if (method === 'GET' && path === '/api/admin/users') {
        respond(200, { ok: true, items: await adminSvc.listUsers(user) }, 'no-store');
        return;
      }
      if (method === 'POST' && path === '/api/admin/users') {
        const body = await readJsonBody(req);
        const savedUser = await adminSvc.saveUser(user, body);
        void notifyConfigUpdate('USERS', user.email);
        respond(200, { ok: true, user: savedUser });
        return;
      }
      if (method === 'POST' && path === '/api/admin/users/send-reset') {
        requireRole(user, ['ADMIN']);
        const body = await readJsonBody(req);
        const targetEmail = validateEmail(body.email);
        const targetUser = await repo.findUserByEmail(targetEmail);
        if (!targetUser) {
          throw new NotFoundError('User not found in SnapNPay_Users.');
        }
        if (!targetUser.active) {
          throw new ValidationError('Activate the user account before sending a password reset link.');
        }
        const hasAdminConfig = Boolean(env.firebaseProjectId && ((env.firebaseClientEmail && env.firebasePrivateKey) || process.env.GOOGLE_APPLICATION_CREDENTIALS));
        let clientTriggerRequired = !hasAdminConfig;
        if (hasAdminConfig) {
          const linkRes = await generateFirebasePasswordResetLink(env, targetUser.email, targetUser.name, targetUser.role);
          const mailer = repo as unknown as {
            sendPasswordResetEmail?: (email: string, name: string, resetUrl: string) => Promise<{ ok: boolean }>;
          };
          if (linkRes.adminConfigured && linkRes.resetUrl && typeof mailer.sendPasswordResetEmail === 'function') {
            await mailer.sendPasswordResetEmail(targetUser.email, targetUser.name, linkRes.resetUrl);
            clientTriggerRequired = false;
          } else {
            clientTriggerRequired = true;
          }
        }
        respond(200, {
          ok: true,
          email: targetUser.email,
          clientTriggerRequired,
          message: clientTriggerRequired
            ? `User verified. Dispatching Firebase reset email to ${targetUser.email}.`
            : `Branded Guardians of Dreams password reset email sent to ${targetUser.email}.`,
        });
        return;
      }
      if (method === 'GET' && path === '/api/admin/lists') {
        requireRole(user, ['ADMIN', 'FINANCE']);
        respond(200, { ok: true, items: await repo.listDropdowns(true, user.email) }, 'no-store');
        return;
      }
      if (method === 'POST' && path === '/api/admin/lists') {
        const body = await readJsonBody(req);
        const option = await adminSvc.saveDropdownOption(user, body);
        void notifyConfigUpdate('LISTS', user.email);
        respond(200, { ok: true, option });
        return;
      }
      const listIdMatch = path.match(/^\/api\/admin\/lists\/([^/]+)$/);
      if (listIdMatch && method === 'PATCH') {
        const body = await readJsonBody(req);
        const option = await adminSvc.editDropdownOption(user, decodeURIComponent(listIdMatch[1]), body);
        void notifyConfigUpdate('LISTS', user.email);
        respond(200, { ok: true, option });
        return;
      }
      if (listIdMatch && method === 'DELETE') {
        const deleted = await adminSvc.deleteDropdownOption(user, decodeURIComponent(listIdMatch[1]));
        void notifyConfigUpdate('LISTS', user.email);
        respond(200, { ok: true, deleted });
        return;
      }
      if (method === 'PUT' && path === '/api/admin/branding') {
        const body = await readJsonBody(req);
        const branding = await adminSvc.updateBranding(user, body);
        void notifyConfigUpdate('BRANDING', user.email);
        respond(200, { ok: true, branding });
        return;
      }
      if (method === 'POST' && path === '/api/admin/lists/reorder') {
        const body = await readJsonBody(req);
        const reordered = await adminSvc.reorderDropdownOption(user, String(body.id || ''), String(body.direction || 'UP').toUpperCase() as 'UP' | 'DOWN');
        void notifyConfigUpdate('LISTS', user.email);
        respond(200, { ok: true, reordered });
        return;
      }
      if (method === 'GET' && path === '/api/admin/lists/export') {
        const fmt = String(url.searchParams.get('format') || 'CSV').toUpperCase() === 'JSON' ? 'JSON' : 'CSV';
        respond(200, { ok: true, ...(await adminSvc.exportDropdowns(user, fmt)) }, 'no-store');
        return;
      }
      if (method === 'GET' && path === '/api/admin/audit') {
        const page = Number(url.searchParams.get('page') || 1);
        const pageSize = Number(url.searchParams.get('pageSize') || 20);
        const query = url.searchParams.get('query') || '';
        respond(200, { ok: true, ...(await adminSvc.listAudits(user, page, pageSize, query)) }, 'no-store');
        return;
      }
      if (method === 'GET' && path === '/api/admin/health') {
        const full = url.searchParams.get('full') === '1' || url.searchParams.get('full') === 'true';
        respond(200, { ok: true, health: await adminSvc.getHealthReport(user, full) }, 'no-store');
        return;
      }
      if (method === 'POST' && path === '/api/admin/workspace/provision') {
        requireRole(user, ['ADMIN']);
        const body = await readJsonBody(req);
        const bridgeCapable = repo as unknown as {
          provisionWorkspace?: (email: string, options: { dryRun?: boolean; email?: string }) => Promise<Record<string, unknown>>;
        };
        if (typeof bridgeCapable.provisionWorkspace === 'function') {
          const result = await bridgeCapable.provisionWorkspace(user.email, {
            dryRun: Boolean(body.dryRun),
            email: typeof body.email === 'string' ? body.email : undefined,
          });
          respond(200, { ok: true, result });
          return;
        }
        respond(200, { ok: true, result: { ok: true, dryRun: Boolean(body.dryRun), users: [], summary: { totalUsers: 0, readyCount: 0, missingCount: 0, ambiguousCount: 0 } } });
        return;
      }

      if (method === 'POST' && path === '/api/admin/health/repair-sheets') {
        requireRole(user, ['ADMIN']);
        const body = await readJsonBody(req);
        const bridgeCapable = repo as unknown as {
          repairSheets?: (email: string, options: Record<string, unknown>) => Promise<Record<string, unknown>>;
        };
        if (typeof bridgeCapable.repairSheets === 'function') {
          const result = await bridgeCapable.repairSheets(user.email, body);
          respond(200, { ok: true, result });
          return;
        }
        respond(200, { ok: true, result: { ok: true, checkedCount: 0, results: [] } });
        return;
      }
      if (method === 'GET' && path === '/api/admin/email-templates') {
        requireRole(user, ['ADMIN', 'FINANCE']);
        const bridgeCapable = repo as unknown as {
          listEmailTemplates?: (email: string) => Promise<Array<Record<string, unknown>>>;
        };
        if (typeof bridgeCapable.listEmailTemplates === 'function') {
          respond(200, { ok: true, items: await bridgeCapable.listEmailTemplates(user.email) }, 'no-store');
          return;
        }
        respond(200, {
          ok: true,
          items: [
            { templateKey: 'SUBMISSION_SYNCED', enabled: true, recipientsRule: 'EMPLOYEE', subjectTemplate: '[{{environment}}] {{appName}} — {{status}} — {{reimbursementId}}', bodyTemplate: 'Synced expense {{reimbursementId}} for {{amount}}.' },
            { templateKey: 'MISMATCH_NEEDS_JUSTIFICATION', enabled: true, recipientsRule: 'EMPLOYEE,ADMIN', subjectTemplate: '[{{environment}}] {{appName}} — Action Required — {{reimbursementId}}', bodyTemplate: 'OCR mismatch detected on {{reimbursementId}}.' },
            { templateKey: 'SUBMISSION_FAILED', enabled: true, recipientsRule: 'EMPLOYEE,ADMIN,FAILURE', subjectTemplate: '[{{environment}}] {{appName}} — Submission Failure — {{reimbursementId}}', bodyTemplate: 'Submission failed: {{details}}' },
            { templateKey: 'NOTIFICATION_TEST', enabled: true, recipientsRule: 'ADMIN', subjectTemplate: '[{{environment}}] {{appName}} — Notification Test', bodyTemplate: 'Test alert from SnapNPay.' },
          ],
        }, 'no-store');
        return;
      }
      if (method === 'POST' && path === '/api/admin/email-templates') {
        requireRole(user, ['ADMIN']);
        const body = await readJsonBody(req);
        const templateKey = String(body.templateKey || '').trim().toUpperCase();
        if (!templateKey) throw new ValidationError('templateKey is required.');
        if (!String(body.subjectTemplate || '').trim()) throw new ValidationError('Subject template is required.');
        if (!String(body.bodyTemplate || '').trim()) throw new ValidationError('Body template is required.');
        const recipientsRule = String(body.recipientsRule || 'EMPLOYEE').trim().toUpperCase();
        const allowedRecipientRules = ['EMPLOYEE', 'ADMIN', 'FINANCE', 'MANAGER', 'VIEWER', 'FAILURE'];
        const recipients = recipientsRule.split(',').map((item) => item.trim()).filter(Boolean);
        if (!recipients.length || recipients.some((item) => !allowedRecipientRules.includes(item))) {
          throw new ValidationError('Recipients rule contains an unsupported recipient.');
        }
        body.templateKey = templateKey;
        body.recipientsRule = recipients.join(',');
        const bridgeCapable = repo as unknown as {
          saveEmailTemplate?: (email: string, template: Record<string, unknown>) => Promise<Record<string, unknown>>;
        };
        if (typeof bridgeCapable.saveEmailTemplate === 'function') {
          const template = await bridgeCapable.saveEmailTemplate(user.email, body);
          void notifyConfigUpdate('EMAIL_TEMPLATES', user.email);
          respond(200, { ok: true, template });
          return;
        }
        respond(200, { ok: true, template: body });
        return;
      }
      if (method === 'POST' && path === '/api/admin/emails/test') {
        requireRole(user, ['ADMIN']);
        const bridgeCapable = repo as unknown as {
          sendTestEmail?: (email: string) => Promise<Record<string, unknown>>;
        };
        if (typeof bridgeCapable.sendTestEmail === 'function') {
          const result = await bridgeCapable.sendTestEmail(user.email);
          respond(200, { ok: true, result });
          return;
        }
        respond(200, { ok: true, result: { ok: true, simulated: true } });
        return;
      }
      if (path === '/api/admin/records/ai-check-pending' && method === 'POST') {
        requireRole(user, ['ADMIN', 'FINANCE']);
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
        const maxLimit = Math.max(1, Math.min(10, Number(body.limit || 6)));
        const provider = body.provider ? (String(body.provider).toUpperCase() as 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER') : undefined;
        const model = body.model ? String(body.model) : undefined;
        const list = await repo.listRecords({ page: 1, pageSize: 80 }, user.email);
        const candidates = list.items
          .filter((r) => !r.amountCheck || ['PENDING', 'UNREADABLE', 'MANUAL'].includes(String(r.amountCheck).toUpperCase()))
          .slice(0, maxLimit);
        const items: Array<Record<string, unknown>> = [];
        for (const c of candidates) {
          try {
            const res = await executeAdminAiCheckForRecord({
              repo,
              router: aiServices.router,
              store: aiServices.store,
              actorEmail: user.email,
              reimbursementId: c.reimbursementId,
              provider,
              model,
            });
            items.push(res);
          } catch (err) {
            items.push({
              ok: false,
              reimbursementId: c.reimbursementId,
              enteredAmount: c.enteredAmount,
              amountCheck: 'ERROR',
              message: err instanceof Error ? err.message : 'OCR check failed.',
            });
          }
        }
        respond(200, {
          ok: true,
          checkedCount: items.length,
          matchedCount: items.filter((i) => i.amountCheck === 'MATCH').length,
          mismatchedCount: items.filter((i) => i.amountCheck === 'MISMATCH').length,
          failedCount: items.filter((i) => i.ok === false || i.amountCheck === 'ERROR' || i.amountCheck === 'UNREADABLE').length,
          items,
        });
        return;
      }

      const aiCheckMatch = path.match(/^\/api\/admin\/records\/([^/]+)\/ai-check$/);
      if (aiCheckMatch && method === 'POST') {
        requireRole(user, ['ADMIN', 'FINANCE']);
        const rid = decodeURIComponent(aiCheckMatch[1]);
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
        const provider = body.provider ? (String(body.provider).toUpperCase() as 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER') : undefined;
        const model = body.model ? String(body.model) : undefined;
        const result = await executeAdminAiCheckForRecord({
          repo,
          router: aiServices.router,
          store: aiServices.store,
          actorEmail: user.email,
          reimbursementId: rid,
          provider,
          model,
        });
        respond(200, { ok: true, result });
        return;
      }
      if (method === 'POST' && path === '/api/admin/health/resolve-notes') {
        requireRole(user, ['ADMIN']);
        const body = await readJsonBody(req);
        const bridgeCapable = repo as unknown as {
          resolveHealthNotes?: (email: string, options: Record<string, unknown>) => Promise<{ ok: boolean; resolvedCount: number }>;
        };
        if (typeof bridgeCapable.resolveHealthNotes === 'function') {
          const result = await bridgeCapable.resolveHealthNotes(user.email, body);
          respond(200, result);
          return;
        }
        respond(200, { ok: true, resolvedCount: 0 });
        return;
      }
      if (method === 'GET' && path === '/api/admin/duplicates/verify') {
        requireRole(user, ['ADMIN', 'FINANCE']);
        if (typeof (repo as unknown as { verifyDuplicates?: (email: string) => Promise<Record<string, unknown>> }).verifyDuplicates === 'function') {
          const data = await (repo as unknown as { verifyDuplicates: (email: string) => Promise<Record<string, unknown>> }).verifyDuplicates(user.email);
          respond(200, { ok: true, verification: data }, 'no-store');
          return;
        }
        respond(200, { ok: true, verification: { ok: true, duplicates: [], missingInSheet: [], checkedSyncedCount: 0 } });
        return;
      }
      if (method === 'POST' && path === '/api/admin/duplicates/fix') {
        requireRole(user, ['ADMIN', 'FINANCE']);
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
        const bridgeCapable = repo as unknown as {
          smartDeduplicate?: (email: string, options?: { dryRun?: boolean }) => Promise<Record<string, unknown>>;
          fixDuplicates?: (email: string) => Promise<Record<string, unknown>>;
        };
        if (typeof bridgeCapable.smartDeduplicate === 'function') {
          const result = await bridgeCapable.smartDeduplicate(user.email, { dryRun: Boolean(body.dryRun) });
          respond(200, { ok: true, result });
          return;
        }
        if (typeof bridgeCapable.fixDuplicates === 'function') {
          const result = await bridgeCapable.fixDuplicates(user.email);
          respond(200, { ok: true, result });
          return;
        }
        const recs = await repo.listRecords({ page: 1, pageSize: 200 }, user.email);
        const seen = new Map<string, string>();
        let removedCount = 0;
        const removedIds: string[] = [];
        for (const r of recs.items) {
          if (String(r.status || '').toUpperCase() === 'DUPLICATE_REMOVED') continue;
          const k = `${r.email}|${r.expenseDate}|${r.expenseType}|${r.location}|${Math.round(r.enteredAmount * 100)}|${String(r.expenseDetails || '').trim().toLowerCase()}`;
          if (seen.has(k) && !body.dryRun) {
            await repo.updateRecord(r.reimbursementId, {
              targetRow: null,
              errorCode: 'SNP-DUP-REMOVED',
              errorMessage: `Auto-deduplicated; kept ${seen.get(k)}`,
            });
            removedIds.push(r.reimbursementId);
            removedCount += 1;
          } else if (!seen.has(k)) {
            seen.set(k, r.reimbursementId);
          }
        }
        respond(200, {
          ok: true,
          result: {
            ok: true,
            detachedCount: 0,
            reSyncedCount: 0,
            failedCount: 0,
            removedCount,
            removedIds,
            dryRun: Boolean(body.dryRun),
          },
        });
        return;
      }

      respond(404, { ok: false, errorCode: 'SNP-NOT-FOUND', message: 'Endpoint not found.', requestId });
    } catch (err) {
      if (err instanceof AuthError) {
        const body: Record<string, unknown> = {
          ok: false,
          errorCode: err.code,
          message: err.message,
          requestId,
        };
        if (err.status === 401) {
          body.hint = 'Visit GET / or GET /api for the service index. Log in with POST /api/auth/login to obtain a Bearer token.';
        }
        respond(err.status, body);
        return;
      }
      if (err instanceof ValidationError) {
        respond(err.status, { ok: false, errorCode: err.code, message: err.message, details: err.details, requestId });
        return;
      }
      if (err instanceof NotFoundError) {
        respond(err.status, { ok: false, errorCode: err.code, message: err.message, requestId });
        return;
      }
      if (err instanceof BridgeError) {
        console.error(
          `[snapnpay] Bridge error requestId=${requestId} method=${req.method} url=${req.url} status=${err.status} code=${err.code} message=${err.message}`
        );
        const cleanErrMsg = String(err.message || '').trim();
        const safeProdMsg =
          err.code === 'SNP-BRIDGE-TIMEOUT'
            ? 'Google Workspace took longer than expected. Check Submissions or tap Retry safely.'
            : err.code === 'SNP-CONFIG-LOCK-TIMEOUT'
              ? 'The spreadsheet is busy saving another claim. Please wait 3 seconds and tap Retry.'
              : err.code.startsWith('SNP-REGISTRY-')
                ? 'Tracking log conflict detected — your bills are safe. Tap Retry or contact Admin.'
                : err.code === 'SAFE_WRITE_BLOCKED' || /SAFE_WRITE_BLOCKED/i.test(cleanErrMsg)
                  ? 'A summary/total or protected row is blocking new entries on your Sheet tab. Contact Admin to inspect the tab.'
                  : err.code === 'SNP-SHEET-VERIFY-001'
                    ? 'Google Sheet row verification failed after saving. Please tap Retry safely or contact Admin.'
                    : err.code === 'SNP-DRIVE-CONFIG-001' || err.code === 'SNP-DRIVE-FOLDER-001'
                      ? 'Your Google Drive receipt folder is missing or inaccessible. Ask Admin to check your Drive Folder ID in Users.'
                      : err.code.startsWith('SNP-DRIVE-')
                        ? 'Bill verification timed out. Please tap Retry.'
                        : err.code === 'SNP-BRIDGE-HTTP' || err.code === 'SNP-BRIDGE-NET'
                          ? 'Temporary connection issue reaching Google Workspace. Please tap Retry safely.'
                          : cleanErrMsg || `Upstream workspace sync error (${err.code}).`;
        const reqUrl = String(req.url || '');
        const isAdminEndpoint = reqUrl.startsWith('/api/admin/') || reqUrl.startsWith('/admin/health');
        respond(err.status, {
          ok: false,
          errorCode: err.code,
          message: env.environment === 'PRODUCTION' && !isAdminEndpoint ? safeProdMsg : err.message,
          requestId,
        });
        return;
      }
      console.error(
        `[snapnpay] Unhandled error requestId=${requestId} method=${req.method} url=${req.url}`,
        err instanceof Error ? err.stack || err.message : err
      );
      respond(500, { ok: false, errorCode: 'SNP-SYS-500', message: 'Internal server error.', requestId });
    }
  });
}

// Vercel's Node runtime invokes the default export as a (req, res) handler function.
let cachedVercelServer: http.Server | null = null;
export default function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  if (!cachedVercelServer) {
    const vercelEnv = loadEnv();
    cachedVercelServer = createAppServer(vercelEnv, createRepository(vercelEnv));
  }
  cachedVercelServer.emit('request', req, res);
}
