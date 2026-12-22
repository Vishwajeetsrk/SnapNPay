import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/app.ts';
import { loadEnv } from '../src/config/env.ts';
import { MemoryRepository } from '../src/repositories/memoryRepository.ts';

const JPEG_B64 = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46]).toString('base64');
const PDF_B64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');

async function startServer() {
  const env = loadEnv();
  const repo = new MemoryRepository();
  const server = createAppServer(env, repo);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}`, repo };
}

async function apiJson(baseUrl: string, path: string, method = 'GET', body?: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

test('Backend Concurrent Reliability: 10 parallel users, same-user concurrency, spoofing, gpayPolicy non-blocking, and 10MB/15MB limits', async (t) => {
  const { server, baseUrl, repo } = await startServer();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const adminLogin = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'admin@example.org' });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.json.token as string;

  // Enforce ALWAYS_REQUIRED gpayPolicy in branding to verify 10-field claims are NOT blocked by legacy Payment Proof policy
  await repo.updateBranding({ gpayPolicy: 'ALWAYS_REQUIRED' });
  const bootRes = await apiJson(baseUrl, '/api/bootstrap', 'GET', undefined, adminToken);
  assert.equal(bootRes.status, 200);
  const lists = (bootRes.json.lists || {}) as Record<string, string[]>;
  const firstVal = (keys: string[], fallback: string) => {
    for (const k of keys) {
      if (Array.isArray(lists[k]) && lists[k].length > 0) return lists[k][0];
    }
    return fallback;
  };
  const expType = firstVal(['EXPENSE_TYPE', 'Type of Expense', 'expenseTypes'], 'Intracity');
  const loc = firstVal(['LOCATION', 'Location', 'locations'], 'BLR');
  const cci = firstVal(['CCI_NAME', 'CCI Name', 'ccis'], 'Hope Home');
  const transport = firstVal(['MODE_OF_TRANSPORT', 'Mode of Transport', 'transports'], 'App-based');
  const project = firstVal(['PROJECT_ADMIN', 'Project/Admin', 'projects'], 'CAP');

  // Provision 10 active users and log them in
  const tokens: string[] = [];
  for (let i = 1; i <= 10; i++) {
    const email = `worker${i}@example.org`;
    const up = await apiJson(
      baseUrl,
      '/api/admin/users',
      'POST',
      {
        email,
        name: `Worker ${i}`,
        role: 'EMPLOYEE',
        sheetName: `Worker${i}`,
        driveFolderId: `FOLDER_W${i}`,
        active: true,
        defaultProject: 'CAP (all direct & indirect CAP expenses)',
      },
      adminToken
    );
    assert.equal(up.status, 200);
    const login = await apiJson(baseUrl, '/api/auth/login', 'POST', { email });
    assert.equal(login.status, 200);
    tokens.push(login.json.token as string);
  }

  // 10 simultaneous submissions with file upload
  const concurrentRuns = await Promise.all(
    tokens.map(async (tok, idx) => {
      const reqId = `WEB-CONC-10-${idx + 1}`;
      const up = await apiJson(
        baseUrl,
        '/api/documents/upload',
        'POST',
        {
          filename: `bill_${idx + 1}.jpg`,
          mimeType: 'image/jpeg',
          base64Content: JPEG_B64,
          kind: 'BILL',
          recordId: reqId,
          billNumber: 1,
        },
        tok
      );
      assert.equal(up.status, 201);

      const rec = await apiJson(
        baseUrl,
        '/api/records',
        'POST',
        {
          clientRequestId: reqId,
          expenseDate: '2026-12-15',
          expenseType: expType,
          location: loc,
          cciName: cci,
          modeOfTransport: transport,
          expenseDetails: `Worker ${idx + 1} claim`,
          enteredAmount: 100 + idx,
          comments: 'Parallel test',
          projectAdmin: project,
          driveUrl: up.json.document.driveUrl,
          billUrls: [up.json.document.driveUrl],
          // Attempt spoofing another user's identity
          employeeEmail: 'worker10@example.org',
          employeeName: 'Spoofed Name',
          sheetName: 'Worker10',
        },
        tok
      );
      return rec;
    })
  );

  const seenIds = new Set<string>();
  concurrentRuns.forEach((r, idx) => {
    assert.equal(r.status, 201, `Worker ${idx + 1} failed with ${JSON.stringify(r.json)}`);
    assert.equal(r.json.record.email, `worker${idx + 1}@example.org`);
    assert.equal(r.json.record.sheetName, `Worker${idx + 1}`);
    assert.equal(seenIds.has(r.json.record.reimbursementId), false);
    seenIds.add(r.json.record.reimbursementId);
  });

  // Same user 2 concurrent submissions + 1 double-click replay
  const u1Token = tokens[0];
  const [s1, s2] = await Promise.all([
    apiJson(
      baseUrl,
      '/api/records',
      'POST',
      {
        clientRequestId: 'SAME-USER-CONC-A',
        expenseDate: '2026-12-15',
        expenseType: expType,
        location: loc,
        cciName: cci,
        modeOfTransport: transport,
        expenseDetails: 'Lunch',
        enteredAmount: 220,
        comments: 'Ok',
        projectAdmin: project,
        driveUrl: 'https://drive.google.com/open?id=fake1',
        billUrls: ['https://drive.google.com/open?id=fake1'],
      },
      u1Token
    ),
    apiJson(
      baseUrl,
      '/api/records',
      'POST',
      {
        clientRequestId: 'SAME-USER-CONC-B',
        expenseDate: '2026-12-15',
        expenseType: expType,
        location: loc,
        cciName: cci,
        modeOfTransport: transport,
        expenseDetails: 'Dinner',
        enteredAmount: 330,
        comments: 'Ok',
        projectAdmin: project,
        driveUrl: 'https://drive.google.com/open?id=fake2',
        billUrls: ['https://drive.google.com/open?id=fake2'],
      },
      u1Token
    ),
  ]);
  assert.equal(s1.status, 201);
  assert.equal(s2.status, 201);
  assert.notEqual(s1.json.record.reimbursementId, s2.json.record.reimbursementId);

  // Double-click idempotency
  const replay = await apiJson(
    baseUrl,
    '/api/records',
    'POST',
    {
      clientRequestId: 'SAME-USER-CONC-A',
      expenseDate: '2026-12-15',
      expenseType: expType,
      location: loc,
      cciName: cci,
      modeOfTransport: transport,
      expenseDetails: 'Lunch',
      enteredAmount: 220,
      comments: 'Ok',
      projectAdmin: project,
      driveUrl: 'https://drive.google.com/open?id=fake1',
      billUrls: ['https://drive.google.com/open?id=fake1'],
    },
    u1Token
  );
  assert.equal(replay.json.record.reimbursementId, s1.json.record.reimbursementId);

  // Unauthorized email blocked
  const unauth = await apiJson(baseUrl, '/api/auth/login', 'POST', { email: 'notallowed@example.org' });
  assert.equal(unauth.status, 403);

  // File size validation: >10MB image rejected; 12MB PDF accepted; >15MB PDF rejected
  const over10MbJpg = Buffer.concat([
    Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]),
    Buffer.alloc(10 * 1024 * 1024 + 512, 0x41),
  ]).toString('base64');
  const imgTooBig = await apiJson(
    baseUrl,
    '/api/documents/upload',
    'POST',
    { filename: 'huge.jpg', mimeType: 'image/jpeg', base64Content: over10MbJpg, kind: 'BILL', billNumber: 1 },
    u1Token
  );
  assert.equal(imgTooBig.status, 400);
  assert.match(String(imgTooBig.json.message || ''), /10 MB for images and 15 MB for PDFs/);

  const twelveMbPdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(12 * 1024 * 1024, 0x20),
  ]).toString('base64');
  const pdfOk = await apiJson(
    baseUrl,
    '/api/documents/upload',
    'POST',
    { filename: 'twelve.pdf', mimeType: 'application/pdf', base64Content: twelveMbPdf, kind: 'BILL', billNumber: 2 },
    u1Token
  );
  assert.equal(pdfOk.status, 201);

  const over15MbPdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(15 * 1024 * 1024 + 512, 0x20),
  ]).toString('base64');
  const pdfTooBig = await apiJson(
    baseUrl,
    '/api/documents/upload',
    'POST',
    { filename: 'huge.pdf', mimeType: 'application/pdf', base64Content: over15MbPdf, kind: 'BILL', billNumber: 3 },
    u1Token
  );
  assert.equal(pdfTooBig.status, 400);
  assert.match(String(pdfTooBig.json.message || ''), /10 MB for images and 15 MB for PDFs/);
});

test('Backend Bridge Resilience: createRecord exposes SAFE_WRITE_BLOCKED in PRODUCTION without blind retry and recovers synced claims on transient timeout', async (t) => {
  const { AppsScriptBridgeRepository } = await import('../src/repositories/appsScriptBridgeRepository.ts');
  const env = { ...loadEnv(), environment: 'PRODUCTION' as const };
  const originalFetch = globalThis.fetch;
  let createCalls = 0;
  let mode: 'BLOCKED' | 'TIMEOUT_THEN_FOUND' = 'BLOCKED';

  const bridgeRepo = new AppsScriptBridgeRepository('https://script.google.com/macros/s/mock/exec', 'test-secret-123456', 'alice@example.org');
  const server = createAppServer(env, bridgeRepo);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = String(input);
    if (!urlStr.startsWith('https://script.google.com/')) {
      return originalFetch(input, init);
    }
    const body = JSON.parse(String(init?.body || '{}')) as { action?: string };
    const action = body.action;
    if (action === 'resolveUser' || action === 'getUserByEmail') {
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            email: 'alice@example.org',
            name: 'Alice',
            role: 'EMPLOYEE',
            active: true,
            sheetName: 'Alice',
            driveFolderId: 'ALICE_DRV',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (action === 'createRecord') {
      createCalls++;
      if (mode === 'BLOCKED') {
        return new Response(
          JSON.stringify({
            ok: false,
            errorCode: 'SAFE_WRITE_BLOCKED',
            error: 'SAFE_WRITE_BLOCKED: Potential existing finance/summary row detected at row 4.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Gateway Timeout', { status: 504 });
    }
    if (action === 'findRecordByClientRequestId' && mode === 'TIMEOUT_THEN_FOUND') {
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            reimbursementId: 'RNP-RECOVERED-1',
            clientRequestId: 'REQ-RECOVER-001',
            userId: 'alice@example.org',
            email: 'alice@example.org',
            name: 'Alice',
            sheetName: 'Alice',
            targetRow: 5,
            expenseDate: '2026-12-20',
            expenseType: 'Food Allowance',
            location: 'BLR',
            expenseDetails: 'Recovered lunch',
            enteredAmount: 250,
            status: 'SYNCED',
            amountCheck: 'PENDING',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (action === 'createNotification') {
      return new Response(JSON.stringify({ ok: true, data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true, data: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  t.after(async () => {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const { signJwt } = await import('../src/utils/crypto.ts');
  const token = signJwt({ sub: 'alice@example.org', email: 'alice@example.org', role: 'EMPLOYEE' }, env.jwtSecret);

  // 1. SAFE_WRITE_BLOCKED must fail in 1 attempt and return clear actionable text even in PRODUCTION
  mode = 'BLOCKED';
  createCalls = 0;
  const blockedRes = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      clientRequestId: 'REQ-BLK-001',
      expenseDate: '2026-12-20',
      expenseType: 'Food Allowance',
      location: 'BLR',
      expenseDetails: 'Lunch',
      enteredAmount: 200,
    }),
  });
  const blockedJson = (await blockedRes.json()) as { errorCode: string; message: string };
  assert.equal(createCalls, 1);
  assert.equal(blockedRes.status, 502);
  assert.equal(blockedJson.errorCode, 'SAFE_WRITE_BLOCKED');
  assert.match(blockedJson.message, /summary\/total or protected row/i);

  // 2. Transient HTTP 504 followed by Registry check finding SYNCED claim recovers smoothly
  mode = 'TIMEOUT_THEN_FOUND';
  createCalls = 0;
  const recRes = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      clientRequestId: 'REQ-RECOVER-001',
      expenseDate: '2026-12-20',
      expenseType: 'Food Allowance',
      location: 'BLR',
      expenseDetails: 'Recovered lunch',
      enteredAmount: 250,
    }),
  });
  const recJson = (await recRes.json()) as { ok: boolean; duplicate: boolean; record: { reimbursementId: string; status: string } };
  assert.equal(createCalls, 1);
  assert.equal(recRes.status, 200);
  assert.equal(recJson.ok, true);
  assert.equal(recJson.duplicate, true);
  assert.equal(recJson.record.reimbursementId, 'RNP-RECOVERED-1');
  assert.equal(recJson.record.status, 'SYNCED');
});

test('Backend Auth Config & Firebase Service Account JSON: parses raw and base64 FIREBASE_SERVICE_ACCOUNT_JSON and exposes /api/auth/config', async (t) => {
  const prevJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const prevClient = process.env.FIREBASE_CLIENT_EMAIL;
  const prevKey = process.env.FIREBASE_PRIVATE_KEY;
  const prevGoogle = process.env.GOOGLE_CLIENT_ID;

  t.after(() => {
    if (prevJson === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevJson;
    if (prevClient === undefined) delete process.env.FIREBASE_CLIENT_EMAIL;
    else process.env.FIREBASE_CLIENT_EMAIL = prevClient;
    if (prevKey === undefined) delete process.env.FIREBASE_PRIVATE_KEY;
    else process.env.FIREBASE_PRIVATE_KEY = prevKey;
    if (prevGoogle === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevGoogle;
  });

  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  const svcPayload = {
    project_id: 'snapnpay-test-proj',
    client_email: 'firebase-adminsdk@snapnpay-test-proj.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nMOCKKEY\\n-----END PRIVATE KEY-----',
  };
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = Buffer.from(JSON.stringify(svcPayload), 'utf8').toString('base64');
  process.env.GOOGLE_CLIENT_ID = 'web-123.apps.googleusercontent.com,android-456';

  const loaded = loadEnv();
  assert.equal(loaded.firebaseProjectId, 'snapnpay-test-proj');
  assert.equal(loaded.firebaseClientEmail, svcPayload.client_email);
  assert.match(loaded.firebasePrivateKey, /-----BEGIN PRIVATE KEY-----\nMOCKKEY\n-----END PRIVATE KEY-----/);

  const repo = new MemoryRepository();
  const server = createAppServer(loaded, repo);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const res = await fetch(`http://127.0.0.1:${addr.port}/api/auth/config`);
  assert.equal(res.status, 200);
  const cfg = (await res.json()) as { googleClientId: string; passwordAdminReady: boolean };
  assert.equal(cfg.googleClientId, 'web-123.apps.googleusercontent.com');
  assert.equal(cfg.passwordAdminReady, true);
});
