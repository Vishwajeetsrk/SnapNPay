import http from 'node:http';
import { loadEnv, type BackendEnv } from './config/env.ts';
import { AuthError, authenticateRequest, isPrivilegedRole } from './middleware/auth.ts';
import { RateLimiter } from './middleware/rateLimit.ts';
import { createRepository } from './repositories/index.ts';
import type { IDataRepository } from './repositories/types.ts';
import { AdminService } from './services/adminService.ts';
import { AuthService, type GoogleTokenVerifier } from './services/authService.ts';
import { RecordService } from './services/recordService.ts';
import { validateUploadedFile, ValidationError } from './services/validationService.ts';
import { newUuid } from './utils/crypto.ts';

function resolveCorsHeaders(req: http.IncomingMessage, env: BackendEnv): Record<string, string> {
  const origin = String(req.headers.origin || '').trim();
  const base: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  };
  if (env.corsAllowedOrigins.length > 0) {
    if (origin && env.corsAllowedOrigins.includes(origin)) {
      base['Access-Control-Allow-Origin'] = origin;
      base.Vary = 'Origin';
    }
    return base;
  }
  if (env.environment !== 'PRODUCTION' || !origin) {
    base['Access-Control-Allow-Origin'] = '*';
  }
  return base;
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  requestId?: string,
  cacheControl?: string,
  corsHeaders?: Record<string, string>
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...(corsHeaders || {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    }),
  };
  if (cacheControl) headers['Cache-Control'] = cacheControl;
  if (requestId) headers['X-Request-Id'] = requestId;
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new ValidationError('Request body must be valid JSON.');
  }
}

export function createAppServer(
  env: BackendEnv,
  repo: IDataRepository,
  googleTokenVerifier?: GoogleTokenVerifier
): http.Server {
  const authSvc = new AuthService(env, repo, googleTokenVerifier);
  const recordsSvc = new RecordService(repo);
  const adminSvc = new AdminService(repo);
  const limiter = new RateLimiter(180, 60_000);

  return http.createServer(async (req, res) => {
    const requestId = newUuid();
    const cors = resolveCorsHeaders(req, env);
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {}, requestId, undefined, cors);
      return;
    }

    const clientIp = req.socket.remoteAddress || 'unknown';
    if (!limiter.allow(clientIp)) {
      sendJson(res, 429, { ok: false, errorCode: 'SNP-RATE-001', message: 'Too many requests.', requestId }, requestId);
      return;
    }

    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    const method = req.method || 'GET';

    try {
      // Health probe (public). ?deep=1 also verifies the signed Apps Script bridge.
      if (method === 'GET' && path === '/health') {
        const deep = url.searchParams.get('deep') === '1';
        let bridge: Record<string, unknown> | undefined;
        if (deep && env.dbDriver === 'apps_script') {
          try {
            const user = env.bridgeServiceActorEmail
              ? await repo.findUserByEmail(env.bridgeServiceActorEmail)
              : null;
            bridge = {
              ok: Boolean(env.bridgeServiceActorEmail && user),
              actorConfigured: Boolean(env.bridgeServiceActorEmail),
              userFound: Boolean(user),
            };
          } catch (err) {
            console.error(
              `[snapnpay] Deep health bridge check failed requestId=${requestId}`,
              err instanceof Error ? err.stack || err.message : err
            );
            bridge = { ok: false, actorConfigured: Boolean(env.bridgeServiceActorEmail) };
          }
        }
        sendJson(res, 200, {
          ok: true,
          service: 'snapnpay-backend',
          driver: repo.driverName,
          environment: env.environment,
          version: '1.0.0',
          timestamp: new Date().toISOString(),
          ...(bridge ? { bridge } : {}),
        }, undefined, 'no-store', cors);
        return;
      }

      // Public service index: keeps the deployment root and /api from returning an auth error.
      // Every data route below still requires a Bearer token.
      if (method === 'GET' && (path === '/' || path === '/api' || path === '/api/')) {
        sendJson(res, 200, {
          ok: true,
          service: 'snapnpay-backend',
          environment: env.environment,
          health: '/health',
          login: 'POST /api/auth/login',
          auth: 'Send "Authorization: Bearer <token>" for all /api routes except /api and /api/auth/login.',
        }, undefined, 'public, max-age=300, s-maxage=300');
        return;
      }

      // Public Login / Google Token Exchange
      if (method === 'POST' && path === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = await authSvc.login(body);
        sendJson(res, 200, { ok: true, ...result }, undefined, 'no-store');
        return;
      }

      // Only /api/* and protected /admin/health require Auth below.
      if (!path.startsWith('/api/') && path !== '/admin/health') {
        sendJson(res, 404, { ok: false, errorCode: 'SNP-NOT-FOUND', message: 'Endpoint not found.', requestId }, requestId, undefined, cors);
        return;
      }

      // Authenticated routes below
      const user = await authenticateRequest(req.headers.authorization, env, repo);

      if (method === 'GET' && path === '/admin/health') {
        sendJson(res, 200, { ok: true, health: await adminSvc.getHealthReport(user) }, requestId, 'no-store', cors);
        return;
      }

      if (method === 'GET' && path === '/api/users/me') {
        sendJson(res, 200, { ok: true, user });
        return;
      }
      if (method === 'DELETE' && path === '/api/users/me') {
        await repo.upsertUser({ ...user, active: false });
        sendJson(res, 200, { ok: true, deactivated: true });
        return;
      }

      if (method === 'GET' && path === '/api/bootstrap') {
        const branding = await repo.getBranding();
        const lists = await repo.listDropdowns(false);
        const enrichedUser = {
          ...user,
          driveFolderUrl:
            user.driveFolderUrl ||
            (user.driveFolderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(user.driveFolderId)}` : ''),
        };
        sendJson(res, 200, { ok: true, user: enrichedUser, branding, lists });
        return;
      }

      if (method === 'GET' && path === '/api/lists') {
        const lists = await repo.listDropdowns(false);
        sendJson(res, 200, { ok: true, items: lists });
        return;
      }

      if (method === 'GET' && path === '/api/dashboard') {
        const summary = await recordsSvc.getDashboardSummary(user);
        sendJson(res, 200, { ok: true, summary });
        return;
      }

      if (method === 'GET' && path === '/api/records') {
        const result = await recordsSvc.listForUser(user, {
          query: url.searchParams.get('query') || '',
          status: url.searchParams.get('status') || '',
          category: url.searchParams.get('category') || '',
          dateFrom: url.searchParams.get('dateFrom') || '',
          dateTo: url.searchParams.get('dateTo') || '',
          page: Number(url.searchParams.get('page') || 1),
          pageSize: Number(url.searchParams.get('pageSize') || 20),
        });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (method === 'POST' && path === '/api/records') {
        const body = await readJsonBody(req);
        const result = await recordsSvc.submitExpense(user, body);
        sendJson(res, result.duplicate ? 200 : 201, { ok: true, ...result });
        return;
      }

      const recMatch = path.match(/^\/api\/records\/([^/]+)$/);
      if (recMatch) {
        const id = decodeURIComponent(recMatch[1]);
        if (method === 'GET') {
          const record = await recordsSvc.getById(user, id);
          sendJson(res, 200, { ok: true, record });
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const record = await recordsSvc.updateForUser(user, id, body);
          sendJson(res, 200, { ok: true, record });
          return;
        }
        if (method === 'DELETE') {
          const deleted = await recordsSvc.deleteForUser(user, id);
          sendJson(res, 200, { ok: true, deleted });
          return;
        }
      }

      const recJustifyMatch = path.match(/^\/api\/records\/([^/]+)\/justify$/);
      if (recJustifyMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const record = await recordsSvc.justifyRecord(user, decodeURIComponent(recJustifyMatch[1]), body);
        sendJson(res, 200, { ok: true, record });
        return;
      }

      const recRetryMatch = path.match(/^\/api\/records\/([^/]+)\/retry$/);
      if (recRetryMatch && method === 'POST') {
        const record = await recordsSvc.retryRecord(user, decodeURIComponent(recRetryMatch[1]));
        sendJson(res, 200, { ok: true, record });
        return;
      }

      if (method === 'POST' && path === '/api/documents/upload') {
        const body = await readJsonBody(req);
        const branding = await repo.getBranding();
        const filename = String(body.filename || 'receipt.bin');
        const mimeType = String(body.mimeType || 'application/octet-stream');
        const base64Content = String(body.base64Content || '');
        const recordId = String(body.recordId || 'UNLINKED');
        const kindRaw = String(body.kind || 'BILL').toUpperCase();
        const kind = kindRaw === 'GPAY' || kindRaw === 'REPORT' ? kindRaw : 'BILL';

        const validated = validateUploadedFile(filename, mimeType, base64Content, branding);
        const doc = await repo.storeDocument({
          userId: user.userId,
          recordId,
          kind,
          originalFilename: validated.safeFilename,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          folderId: user.driveFolderId || 'ROOT',
          base64Content,
        });
        await repo.appendAudit({
          logId: newUuid(),
          userId: user.userId,
          actorEmail: user.email,
          action: 'FILE_UPLOADED',
          entity: 'DOCUMENTS',
          entityId: doc.documentId,
          oldStatus: '',
          newStatus: doc.status,
          metadata: `${doc.originalFilename} (${doc.fileSize} bytes)`,
          timestamp: new Date().toISOString(),
        });
        sendJson(res, 201, { ok: true, document: doc });
        return;
      }

      if (method === 'GET' && path === '/api/documents') {
        const docs = await repo.listDocuments(isPrivilegedRole(user.role) ? {} : { userId: user.userId });
        sendJson(res, 200, { ok: true, items: docs });
        return;
      }

      const docMatch = path.match(/^\/api\/documents\/([^/]+)$/);
      if (docMatch) {
        const docId = decodeURIComponent(docMatch[1]);
        const doc = await repo.findDocumentById(docId);
        if (!doc) {
          sendJson(res, 404, { ok: false, errorCode: 'SNP-DOC-404', message: 'Document not found.' });
          return;
        }
        if (doc.userId !== user.userId && !isPrivilegedRole(user.role)) {
          throw new AuthError(403, 'SNP-AUTH-006', 'Unauthorized document access.');
        }
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, document: doc });
          return;
        }
        if (method === 'DELETE') {
          await repo.deleteDocument(docId);
          sendJson(res, 200, { ok: true, deleted: true });
          return;
        }
      }

      if (method === 'POST' && path === '/api/notifications/push-token') {
        const body = await readJsonBody(req);
        const pushToken = String(body.expoPushToken || '').trim();
        await repo.upsertUser({ ...user, expoPushToken: pushToken });
        sendJson(res, 200, { ok: true, saved: Boolean(pushToken) });
        return;
      }

      if (method === 'GET' && path === '/api/notifications') {
        const items = await repo.listNotifications(user.userId);
        sendJson(res, 200, { ok: true, items });
        return;
      }

      const notifReadMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (method === 'PATCH' && notifReadMatch) {
        const updated = await repo.markNotificationRead(decodeURIComponent(notifReadMatch[1]), user.userId);
        sendJson(res, 200, { ok: true, updated });
        return;
      }

      if (method === 'GET' && path === '/api/reports') {
        const report = await adminSvc.getReportsSummary(user);
        sendJson(res, 200, { ok: true, report });
        return;
      }

      // Admin Endpoints
      if (method === 'GET' && path === '/api/admin/users') {
        sendJson(res, 200, { ok: true, items: await adminSvc.listUsers(user) });
        return;
      }
      if (method === 'POST' && path === '/api/admin/users') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, user: await adminSvc.saveUser(user, body) });
        return;
      }
      if (method === 'POST' && path === '/api/admin/lists') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, option: await adminSvc.saveDropdownOption(user, body) });
        return;
      }
      const listIdMatch = path.match(/^\/api\/admin\/lists\/([^/]+)$/);
      if (listIdMatch && method === 'PATCH') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, option: await adminSvc.editDropdownOption(user, decodeURIComponent(listIdMatch[1]), body) });
        return;
      }
      if (listIdMatch && method === 'DELETE') {
        sendJson(res, 200, { ok: true, deleted: await adminSvc.deleteDropdownOption(user, decodeURIComponent(listIdMatch[1])) });
        return;
      }
      if (method === 'PUT' && path === '/api/admin/branding') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, branding: await adminSvc.updateBranding(user, body) });
        return;
      }
      if (method === 'POST' && path === '/api/admin/lists/reorder') {
        const body = await readJsonBody(req);
        const ok = await adminSvc.reorderDropdownOption(user, String(body.id || ''), String(body.direction || 'UP').toUpperCase() as 'UP' | 'DOWN');
        sendJson(res, 200, { ok: true, reordered: ok });
        return;
      }
      if (method === 'GET' && path === '/api/admin/lists/export') {
        const fmt = String(url.searchParams.get('format') || 'CSV').toUpperCase() === 'JSON' ? 'JSON' : 'CSV';
        sendJson(res, 200, { ok: true, ...(await adminSvc.exportDropdowns(user, fmt)) });
        return;
      }
      if (method === 'GET' && path === '/api/admin/audit') {
        const page = Number(url.searchParams.get('page') || 1);
        const pageSize = Number(url.searchParams.get('pageSize') || 20);
        const query = url.searchParams.get('query') || '';
        sendJson(res, 200, { ok: true, ...(await adminSvc.listAudits(user, page, pageSize, query)) });
        return;
      }
      if (method === 'GET' && path === '/api/admin/health') {
        sendJson(res, 200, { ok: true, health: await adminSvc.getHealthReport(user) });
        return;
      }
      if (method === 'GET' && path === '/api/admin/duplicates/verify') {
        if (!isPrivilegedRole(user.role)) throw new AuthError(403, 'SNP-AUTH-005', 'Admin role required.');
        if (typeof (repo as unknown as { verifyDuplicates?: (email: string) => Promise<Record<string, unknown>> }).verifyDuplicates === 'function') {
          const data = await (repo as unknown as { verifyDuplicates: (email: string) => Promise<Record<string, unknown>> }).verifyDuplicates(user.email);
          sendJson(res, 200, { ok: true, verification: data });
          return;
        }
        sendJson(res, 200, { ok: true, verification: { ok: true, duplicates: [], missingInSheet: [], checkedSyncedCount: 0 } });
        return;
      }
      if (method === 'POST' && path === '/api/admin/duplicates/fix') {
        if (!isPrivilegedRole(user.role)) throw new AuthError(403, 'SNP-AUTH-005', 'Admin role required.');
        if (typeof (repo as unknown as { fixDuplicates?: (email: string) => Promise<Record<string, unknown>> }).fixDuplicates === 'function') {
          const result = await (repo as unknown as { fixDuplicates: (email: string) => Promise<Record<string, unknown>> }).fixDuplicates(user.email);
          sendJson(res, 200, { ok: true, result });
          return;
        }
        sendJson(res, 200, { ok: true, result: { ok: true, detachedCount: 0, reSyncedCount: 0, failedCount: 0 } });
        return;
      }

      sendJson(res, 404, { ok: false, errorCode: 'SNP-NOT-FOUND', message: 'Endpoint not found.' });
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
        sendJson(res, err.status, body, requestId);
        return;
      }
      if (err instanceof ValidationError) {
        sendJson(res, err.status, { ok: false, errorCode: err.code, message: err.message, details: err.details, requestId }, requestId);
        return;
      }
      console.error(
        `[snapnpay] Unhandled error requestId=${requestId} method=${req.method} url=${req.url}`,
        err instanceof Error ? err.stack || err.message : err
      );
      sendJson(res, 500, { ok: false, errorCode: 'SNP-SYS-500', message: 'Internal server error.', requestId }, requestId);
    }
  });
}

// Vercel's Node builder uses this file as the function entry point and requires
// a default export (a Node server or handler). Keep it in sync with server.ts.
const vercelEnv = loadEnv();
export default createAppServer(vercelEnv, createRepository(vercelEnv));
