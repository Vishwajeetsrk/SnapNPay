import test from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';
import { createAppServer } from '../src/app.ts';
import { loadEnv } from '../src/config/env.ts';
import { MemoryRepository } from '../src/repositories/memoryRepository.ts';

async function startTestServer() {
  const env = loadEnv();
  const repo = new MemoryRepository();
  const server = createAppServer(env, repo);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl, repo };
}

async function apiJson(baseUrl: string, path: string, method = 'GET', body?: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

test('Backend API: Auth, RBAC isolation, Idempotent Submit, File Magic-Bytes, Pagination & Dropdown Usage Guard', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // 0. Public service index/health work without auth; data routes still require it
  const rootRes = await apiJson(baseUrl, '/');
  assert.equal(rootRes.status, 200);
  assert.equal(rootRes.json.service, 'snapnpay-backend');

  const healthRes = await apiJson(baseUrl, '/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.json.version, '1.0.0');
  assert.ok(healthRes.json.timestamp);
  const deepHealthRes = await apiJson(baseUrl, '/health?deep=1');
  assert.equal(deepHealthRes.status, 200);
  const unauthAdminHealth = await apiJson(baseUrl, '/admin/health');
  assert.equal(unauthAdminHealth.status, 401);

  // Both the root and /api are public service indexes; non-API paths are real 404s.
  const apiIndexRes = await apiJson(baseUrl, '/api');
  assert.equal(apiIndexRes.status, 200);
  assert.equal(apiIndexRes.json.service, 'snapnpay-backend');
  const faviconRes = await apiJson(baseUrl, '/favicon.ico');
  assert.equal(faviconRes.status, 404);
  assert.equal(faviconRes.json.errorCode, 'SNP-NOT-FOUND');

  const noAuthRes = await apiJson(baseUrl, '/api/bootstrap');
  assert.equal(noAuthRes.status, 401);
  assert.equal(noAuthRes.json.errorCode, 'SNP-AUTH-001');
  assert.ok(noAuthRes.json.hint);

  const badJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"email":',
  });
  assert.equal(badJsonRes.status, 400);
  const badJson = (await badJsonRes.json()) as { errorCode?: string };
  assert.equal(badJson.errorCode, 'SNP-VALID-001');

  // 1. Personal gmail blocked by work-domain check
  const personalLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'user@gmail.com' });
  assert.equal(personalLogin.status, 403);
  assert.equal(personalLogin.json.errorCode, 'SNP-AUTH-003');

  // 2. Authorized employee & admin logins
  const aliceLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'alice@example.org' });
  assert.equal(aliceLogin.status, 200);
  const aliceToken = aliceLogin.json.token as string;

  const adminLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'admin@example.org' });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.json.token as string;

  // 3. Employee blocked from admin routes
  const empAdminHit = await apiJson(baseUrl, '/api/admin/users', 'GET', undefined, aliceToken);
  assert.equal(empAdminHit.status, 403);

  // 4. Spoofed MIME/signature file upload rejected
  const badPdf = await apiJson(
    baseUrl,
    '/api/documents/upload',
    'POST',
    {
      filename: 'fake.pdf',
      mimeType: 'application/pdf',
      base64Content: Buffer.from('NOT A REAL PDF').toString('base64'),
    },
    aliceToken
  );
  assert.equal(badPdf.status, 400);

  // 5. Valid PNG upload succeeds
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const goodUpload = await apiJson(
    baseUrl,
    '/api/documents/upload',
    'POST',
    {
      filename: 'bill.png',
      mimeType: 'image/png',
      base64Content: pngBytes.toString('base64'),
    },
    aliceToken
  );
  assert.equal(goodUpload.status, 201);
  assert.ok(goodUpload.json.document.driveFileId.startsWith('DRV_'));

  // 6. Idempotent expense submission (double submit returns same ID)
  const payload = {
    clientRequestId: 'MOB-REQ-001',
    expenseDate: '2026-12-03',
    expenseType: 'Intracity',
    location: 'BLR',
    expenseDetails: 'Metro from Office to CCI',
    enteredAmount: 140,
    driveFileId: goodUpload.json.document.driveFileId,
    driveUrl: goodUpload.json.document.driveUrl,
  };
  const sub1 = await apiJson(baseUrl, '/api/records', 'POST', payload, aliceToken);
  const sub2 = await apiJson(baseUrl, '/api/records', 'POST', payload, aliceToken);
  assert.equal(sub1.status, 201);
  assert.equal(sub2.status, 200);
  assert.equal(sub1.json.record.reimbursementId, sub2.json.record.reimbursementId);

  // 7. Data isolation: Bob cannot read Alice's record
  const bobLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'bob@example.org' });
  const bobReadAlice = await apiJson(
    baseUrl,
    `/api/records/${sub1.json.record.reimbursementId}`,
    'GET',
    undefined,
    bobLogin.json.token
  );
  assert.equal(bobReadAlice.status, 403);

  // 8. Admin health check + historical dropdown delete guard
  const health = await apiJson(baseUrl, '/api/admin/health', 'GET', undefined, adminToken);
  assert.equal(health.status, 200);
  assert.equal(health.json.health.status, 'PASS');

  const delUsed = await apiJson(baseUrl, '/api/admin/lists/LST-1', 'DELETE', undefined, adminToken);
  assert.equal(delUsed.status, 400);

  // 9. Document detail & ownership guard, justify, retry, reorder, export, audit, push-token
  const bobReadDoc = await apiJson(
    baseUrl,
    `/api/documents/${goodUpload.json.document.documentId}`,
    'GET',
    undefined,
    bobLogin.json.token
  );
  assert.equal(bobReadDoc.status, 403);

  const aliceReadDoc = await apiJson(
    baseUrl,
    `/api/documents/${goodUpload.json.document.documentId}`,
    'GET',
    undefined,
    aliceToken
  );
  assert.equal(aliceReadDoc.status, 200);

  const pushRes = await apiJson(baseUrl, '/api/notifications/push-token', 'POST', { expoPushToken: 'ExponentPushToken[test]' }, aliceToken);
  assert.equal(pushRes.status, 200);

  const justRes = await apiJson(baseUrl, `/api/records/${sub1.json.record.reimbursementId}/justify`, 'POST', { comments: 'Clarified bill' }, aliceToken);
  assert.equal(justRes.status, 200);

  const retryRes = await apiJson(baseUrl, `/api/records/${sub1.json.record.reimbursementId}/retry`, 'POST', {}, aliceToken);
  assert.equal(retryRes.status, 200);

  const expCsv = await apiJson(baseUrl, '/api/admin/lists/export?format=CSV', 'GET', undefined, adminToken);
  assert.equal(expCsv.status, 200);
  assert.ok(expCsv.json.content.includes('Field,Value'));

  const auditRes = await apiJson(baseUrl, '/api/admin/audit?page=1&pageSize=20', 'GET', undefined, adminToken);
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.json.items.length >= 2);
});

test('Backend Auth: Google ID token audience, expiry, issuer, and expired JWT checks', async (t) => {
  const env = {
    ...loadEnv(),
    environment: 'PRODUCTION' as const,
    googleClientId: 'expected-web-id,expected-android-id,expected-ios-id',
  };
  const repo = new MemoryRepository();
  const mockVerifier = async (token: string) => {
    const now = Math.floor(Date.now() / 1000);
    if (token === 'wrong-aud') return { email: 'alice@example.org', emailVerified: true, aud: 'wrong-client', iss: 'https://accounts.google.com', exp: now + 300 };
    if (token === 'expired') return { email: 'alice@example.org', emailVerified: true, aud: 'expected-web-id', iss: 'https://accounts.google.com', exp: now - 10 };
    if (token === 'wrong-hd') return { email: 'alice@example.org', emailVerified: true, aud: 'expected-web-id', iss: 'https://accounts.google.com', exp: now + 300, hd: 'other.com' };
    if (token === 'valid-android') return { email: 'alice@example.org', emailVerified: true, aud: 'expected-android-id', iss: 'https://accounts.google.com', exp: now + 300 };
    return { email: 'alice@example.org', emailVerified: true, aud: 'expected-web-id', iss: 'https://accounts.google.com', exp: now + 300 };
  };
  const server = createAppServer(env, repo, mockVerifier);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // Production blocks raw email login without idToken
  const noTok = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'alice@example.org' });
  assert.equal(noTok.status, 401);

  // Wrong Google audience blocked
  const badAud = await apiJson(baseUrl, '/api/auth/login', 'POST', { idToken: 'wrong-aud' });
  assert.equal(badAud.status, 401);
  assert.equal(badAud.json.errorCode, 'SNP-AUTH-G05');

  // Expired Google token blocked
  const expTok = await apiJson(baseUrl, '/api/auth/login', 'POST', { idToken: 'expired' });
  assert.equal(expTok.status, 401);
  assert.equal(expTok.json.errorCode, 'SNP-AUTH-G04');

  // Valid Google ID token succeeds & issues JWT (Web and Android client IDs)
  const okRes = await apiJson(baseUrl, '/api/auth/login', 'POST', { idToken: 'valid' });
  assert.equal(okRes.status, 200);
  assert.ok(okRes.json.token);

  const okAndroidRes = await apiJson(baseUrl, '/api/auth/login', 'POST', { idToken: 'valid-android' });
  assert.equal(okAndroidRes.status, 200);
  assert.ok(okAndroidRes.json.token);

  // /api/users/me works with issued Bearer JWT
  const meOk = await apiJson(baseUrl, '/api/users/me', 'GET', undefined, okAndroidRes.json.token);
  assert.equal(meOk.status, 200);
  assert.equal(meOk.json.user.email, 'alice@example.org');

  // Wrong hosted domain (hd) blocked with requestId
  const badHd = await apiJson(baseUrl, '/api/auth/login', 'POST', { idToken: 'wrong-hd' });
  assert.equal(badHd.status, 403);
  assert.equal(badHd.json.errorCode, 'SNP-AUTH-003');
  assert.ok(badHd.json.requestId);

  // Tampered JWT blocked
  const badJwt = await apiJson(baseUrl, '/api/users/me', 'GET', undefined, 'bad.jwt.token');
  assert.equal(badJwt.status, 401);
  assert.ok(badJwt.json.requestId);
});

test('Backend Env: PRODUCTION fails closed on missing or placeholder credentials', (t) => {
  const keys = [
    'ENVIRONMENT',
    'JWT_SECRET',
    'BRIDGE_SHARED_SECRET',
    'ALLOWED_DOMAINS',
    'GOOGLE_CLIENT_ID',
    'DB_DRIVER',
    'APPS_SCRIPT_BRIDGE_URL',
    'BRIDGE_SERVICE_ACTOR_EMAIL',
    'FIREBASE_PROJECT_ID',
    'FIREBASE_CLIENT_EMAIL',
    'FIREBASE_PRIVATE_KEY',
  ] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  t.after(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  process.env.ENVIRONMENT = 'PRODUCTION';
  process.env.JWT_SECRET = 'replace-with-32-char-random-secret';
  process.env.GOOGLE_CLIENT_ID = '';
  process.env.ALLOWED_DOMAINS = 'example.org';
  process.env.DB_DRIVER = 'apps_script';
  process.env.BRIDGE_SHARED_SECRET = 'snapnpay-dev-bridge-secret';
  process.env.APPS_SCRIPT_BRIDGE_URL = 'https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec';

  assert.throws(() => loadEnv(), /Invalid PRODUCTION configuration/);

  process.env.JWT_SECRET = 'a'.repeat(64);
  process.env.BRIDGE_SHARED_SECRET = 'b'.repeat(64);
  process.env.GOOGLE_CLIENT_ID = 'real-client.apps.googleusercontent.com';
  process.env.ALLOWED_DOMAINS = 'godreams.org';
  process.env.APPS_SCRIPT_BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbRealDeployment/exec';
  process.env.BRIDGE_SERVICE_ACTOR_EMAIL = 'admin@godreams.org';
  process.env.FIREBASE_PROJECT_ID = 'snapnpay-production';
  process.env.FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk@snapnpay-production.iam.gserviceaccount.com';
  process.env.FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\\nTEST_PRIVATE_KEY\\n-----END PRIVATE KEY-----';

  const prodEnv = loadEnv();
  assert.equal(prodEnv.environment, 'PRODUCTION');
  assert.equal(prodEnv.googleClientId, 'real-client.apps.googleusercontent.com');
});

test('Backend Phase 2+ Hardening: Firebase ID token, VIEWER read-only, config version bump, and 404/400 guards', async (t) => {
  const env = {
    ...loadEnv(),
    environment: 'PRODUCTION' as const,
    firebaseProjectId: 'snapnpay-test',
    googleClientId: 'expected-web-id',
  };
  const repo = new MemoryRepository();
  await repo.upsertUser({
    userId: 'viewer@example.org',
    email: 'viewer@example.org',
    name: 'Audit Viewer',
    role: 'VIEWER',
    active: true,
    sheetName: 'Audit Viewer',
    driveFolderId: 'FOLDER_VIEW',
    defaultProject: 'General',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const mockFirebaseVerifier = async (token: string) => {
    if (token === 'fb-alice-valid') {
      return {
        uid: 'uid-alice',
        email: 'alice@example.org',
        emailVerified: true,
        name: 'Alice',
        provider: 'password',
      };
    }
    if (token === 'fb-viewer-valid') {
      return {
        uid: 'uid-viewer',
        email: 'viewer@example.org',
        emailVerified: true,
        name: 'Audit Viewer',
        provider: 'google.com',
      };
    }
    throw new Error('Invalid Firebase token');
  };

  const server = createAppServer(env, repo, undefined, mockFirebaseVerifier);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // 1. Login via Firebase ID token
  const fbLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { firebaseIdToken: 'fb-alice-valid' });
  assert.equal(fbLogin.status, 200);
  assert.equal(fbLogin.json.user.email, 'alice@example.org');

  // 2. Direct Firebase ID token works as Bearer token on /api/bootstrap & /api/config/version
  const boot = await apiJson(baseUrl, '/api/bootstrap', 'GET', undefined, 'fb-alice-valid');
  assert.equal(boot.status, 200);
  assert.equal(boot.json.user.email, 'alice@example.org');

  const v1 = await apiJson(baseUrl, '/api/config/version', 'GET', undefined, 'fb-alice-valid');
  assert.equal(v1.status, 200);
  assert.ok(v1.json.version);

  // 3. Admin branding update bumps config version
  const adminToken = (await apiJson(baseUrl, '/api/auth/login', 'POST', {
    firebaseIdToken: 'fb-alice-valid',
  })).json.token;
  // Make Alice ADMIN temporarily to test admin branding & config version propagation
  await repo.upsertUser({ ...(await repo.findUserByEmail('alice@example.org'))!, role: 'ADMIN' });
  const brandRes = await apiJson(baseUrl, '/api/admin/branding', 'PUT', { tagline: 'New Tagline' }, adminToken);
  assert.equal(brandRes.status, 200);
  const v2 = await apiJson(baseUrl, '/api/config/version', 'GET', undefined, 'fb-alice-valid');
  assert.equal(v2.status, 200);
  assert.notEqual(v1.json.version, v2.json.version);

  // 4. VIEWER role cannot create expenses or upload files (server-side RBAC)
  const viewerCreate = await apiJson(
    baseUrl,
    '/api/records',
    'POST',
    {
      clientRequestId: 'VIEWER-REQ-1',
      expenseDate: '2026-12-03',
      expenseType: 'Intracity',
      location: 'BLR',
      expenseDetails: 'Should be blocked',
      enteredAmount: 50,
    },
    'fb-viewer-valid'
  );
  assert.equal(viewerCreate.status, 403);

  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const viewerUpload = await apiJson(
    baseUrl,
    '/api/documents/upload',
    'POST',
    { filename: 'v.png', mimeType: 'image/png', base64Content: pngBytes.toString('base64') },
    'fb-viewer-valid'
  );
  assert.equal(viewerUpload.status, 403);

  // 5. Unknown record returns 404 (not 403)
  const missingRec = await apiJson(baseUrl, '/api/records/RNP-DOES-NOT-EXIST', 'GET', undefined, adminToken);
  assert.equal(missingRec.status, 404);

  // 6. FCM token registration
  const fcmSave = await apiJson(baseUrl, '/api/notifications/push-token', 'POST', { fcmToken: 'fcm_tok_123' }, adminToken);
  assert.equal(fcmSave.status, 200);
  assert.equal(fcmSave.json.saved, true);

  // 7. JSON array body is rejected with 400
  const rawArrRes = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify([1, 2, 3]),
  });
  assert.equal(rawArrRes.status, 400);

  // 8. Public password-reset returns uniform 200 without leaking user existence
  const rstKnown = await apiJson(baseUrl, '/api/auth/password-reset', 'POST', { email: 'alice@example.org' });
  const rstUnknown = await apiJson(baseUrl, '/api/auth/password-reset', 'POST', { email: 'nobody@example.org' });
  const rstBad = await apiJson(baseUrl, '/api/auth/password-reset', 'POST', { email: 'not-an-email' });
  assert.equal(rstKnown.status, 200);
  assert.equal(rstUnknown.status, 200);
  assert.equal(rstKnown.json.clientTriggerRequired, rstUnknown.json.clientTriggerRequired);
  assert.equal(rstBad.status, 400);

  // 9. Expired / wrong-secret HS256 session token returns clean SNP-AUTH-002 instead of Unsupported Firebase algorithm
  const wrongSecretJwt = (() => {
    const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const pay = Buffer.from(JSON.stringify({ sub: 'u1', email: 'alice@example.org', role: 'EMPLOYEE', exp: 1999999999 })).toString('base64url');
    return `${hdr}.${pay}.invalid_sig`;
  })();
  const hsRes = await apiJson(baseUrl, '/api/bootstrap', 'GET', undefined, wrongSecretJwt);
  assert.equal(hsRes.status, 401);
  assert.equal(hsRes.json.errorCode, 'SNP-AUTH-002');
  assert.doesNotMatch(String(hsRes.json.message || ''), /Unsupported Firebase token algorithm/i);

  // 10. Truthful emailNotificationStatus returned on createRecord (defaults to SKIPPED unless confirmed)
  const recCreated = await apiJson(
    baseUrl,
    '/api/records',
    'POST',
    {
      clientRequestId: 'REQ-MAIL-CHECK-1',
      expenseDate: '2026-12-03',
      expenseType: 'Intracity',
      location: 'BLR',
      expenseDetails: 'Bus travel for field visit',
      enteredAmount: 120,
    },
    adminToken
  );
  assert.equal(recCreated.status, 201);
  assert.equal(recCreated.json.emailNotificationStatus, 'SKIPPED');
});

test('Backend Security: CORS allowlist rejects untrusted origins and sets hardening headers', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const evilRes = await fetch(`${baseUrl}/health`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(evilRes.status, 200);
  assert.equal(evilRes.headers.get('access-control-allow-origin'), null);
  assert.equal(evilRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(evilRes.headers.get('x-frame-options'), 'DENY');
  assert.equal(evilRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  const okRes = await fetch(`${baseUrl}/health`, {
    headers: { Origin: 'https://websnapnpay.vercel.app' },
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('access-control-allow-origin'), 'https://websnapnpay.vercel.app');
});

test('Backend Security: only privileged users can delete records', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const aliceLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'alice@example.org' });
  const adminLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'admin@example.org' });
  const aliceToken = aliceLogin.json.token as string;
  const adminToken = adminLogin.json.token as string;
  const created = await apiJson(
    baseUrl,
    '/api/records',
    'POST',
    {
      clientRequestId: 'REQ-DELETE-RBAC-1',
      expenseDate: '2026-12-03',
      expenseType: 'Intracity',
      location: 'BLR',
      expenseDetails: 'Bus travel for field visit',
      enteredAmount: 120,
    },
    aliceToken
  );
  assert.equal(created.status, 201);
  const id = created.json.record.reimbursementId as string;

  const denied = await apiJson(baseUrl, `/api/records/${encodeURIComponent(id)}`, 'DELETE', undefined, aliceToken);
  assert.equal(denied.status, 403);
  assert.equal(denied.json.errorCode, 'SNP-AUTH-005');

  const deleted = await apiJson(baseUrl, `/api/records/${encodeURIComponent(id)}`, 'DELETE', undefined, adminToken);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.deleted, true);
});
