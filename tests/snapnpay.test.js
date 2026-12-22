const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createGasHarness } = require('./gas_harness');

// Valid magic-byte fixtures encoded as base64 data URLs
const JPEG_B64 = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46]).toString('base64');
const PNG_B64 = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).toString('base64');
const PDF_B64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');
const HTML_B64 = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');

const VALID_JPEG_DATAURL = `data:image/jpeg;base64,${JPEG_B64}`;
const VALID_PNG_DATAURL = `data:image/png;base64,${PNG_B64}`;
const VALID_PDF_DATAURL = `data:application/pdf;base64,${PDF_B64}`;
const SPOOFED_HTML_AS_JPEG = `data:image/jpeg;base64,${HTML_B64}`;

function setupStandardEnvironment(overrides = {}) {
  const h = createGasHarness(overrides);
  h.api.setupSnapNPay();

  // Import sample lists from config JSON (never hardcoded in app/*.gs)
  const seedJson = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '..', 'config', 'seed_lists.guardians.example.json'), 'utf8')
  );
  h.api.importListsData_(seedJson.lists, true, 'setup-test');

  // Add active users and Drive folders
  h.ensureFolder('FOLDER_ALICE', 'Alice Bills');
  h.ensureFolder('FOLDER_BOB', 'Bob Bills');
  h.ensureFolder('FOLDER_ADMIN', 'Admin Bills');

  h.api.upsertUserRecord_('admin@example.org', {
    email: 'admin@example.org',
    name: 'Admin User',
    sheetName: 'Alice',
    driveFolderId: 'FOLDER_ADMIN',
    role: 'ADMIN',
    active: true,
    defaultProject: 'CAP (all direct & indirect CAP expenses)'
  });
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'alice@example.org',
    name: 'Alice Employee',
    sheetName: 'Alice',
    driveFolderId: 'FOLDER_ALICE',
    role: 'EMPLOYEE',
    active: true,
    defaultProject: 'CAP (all direct & indirect CAP expenses)'
  });
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'bob@example.org',
    name: 'Bob Employee',
    sheetName: 'Bob',
    driveFolderId: 'FOLDER_BOB',
    role: 'EMPLOYEE',
    active: true,
    defaultProject: 'Fundraising & Partnerships'
  });

  // Create Alice tab (modern 15-col + summary Q:S layout)
  const aliceSh = h.mainSs.insertSheet('Alice');
  aliceSh.getRange(1, 1, 1, 12).setValues([['To be filled by the Team', '', '', '', '', '', '', '', '', '', '', 'To be filled by Finance']]);
  aliceSh.getRange(2, 1, 1, 19).setValues([[
    'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
    'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
    'Comments', 'Project/Admin', 'Date of Claim / Reimbursement',
    'Claimed / Reimbursed Amount (INR)', 'Date of Advance', 'Advance (INR)', '',
    'Total Expense Claim', 'Total Claimed Amount', 'Difference'
  ]]);
  aliceSh._setFormula(3, 17, 'sum(I:I)', 1000);
  aliceSh._setFormula(3, 18, 'sum(M:M)', 800);
  aliceSh._setFormula(3, 19, 'Q3-R3', 200);
  // Pre-existing historical row in row 4 + finance reconciliation cell
  aliceSh.getRange(4, 1, 1, 8).setValues([['2026-11-01', 'Intracity Travel', 'BLR', 'Aarons Nest', 'App-based', 'Old trip', 'https://drive.google.com/old', 500]]);
  aliceSh.getRange(4, 12, 1, 2).setValues([['2026-11-15', 500]]);

  // Create Bob tab (reduced layout without CCI/Mode, summary N:P)
  const bobSh = h.mainSs.insertSheet('Bob');
  bobSh.getRange(2, 1, 1, 16).setValues([[
    'Date', 'Type of Expense', 'Location', 'Expense Details', 'Bills',
    'Amount (INR)', 'Total Expense Claim Amount (INR)', 'Comments', 'Project/Admin',
    'Date of Claim', 'Claimed Amount (INR)', '', '',
    'Total Expense Claim', 'Total Claimed Amount', 'Difference'
  ]]);
  bobSh._setFormula(3, 14, 'sum(G:G)', 0);
  bobSh._setFormula(3, 15, 'sum(K:K)', 0);
  bobSh._setFormula(3, 16, 'N3-O3', 0);

  return h;
}

function validPayload(overrides = {}) {
  return Object.assign({
    clientRequestId: 'REQ-' + Math.random().toString(36).slice(2),
    date: '2026-12-01',
    expenseType: 'Intracity Travel',
    location: 'BLR',
    cciName: 'Aarons Nest',
    modeOfTransport: 'App-based',
    expenseDetails: 'Auto from office to CCI',
    amount: 250,
    comments: '',
    files: [{ name: 'bill.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }],
    gpayProof: null
  }, overrides);
}

test('1 & 2. Auth: authorized user succeeds, unauthorized domain/inactive/unknown user fails', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const opts = h.api.getFormOptions();
  assert.equal(opts.user.email, 'alice@example.org');
  assert.equal(opts.user.isAdmin, false);
  // Secrets and internal identifiers must not leak to frontend
  assert.equal('spreadsheetId' in opts.config, false);
  assert.equal('rootDriveFolderId' in opts.config, false);
  assert.equal('ocrApiKey' in opts.config, false);
  assert.equal('sheetName' in opts.user, false);

  h.setActiveUser('stranger@gmail.com');
  assert.throws(() => h.api.getFormOptions(), /official work email/i);

  h.setActiveUser('unlisted@example.org');
  assert.throws(() => h.api.getFormOptions(), /not authorized/i);

  h.setActiveUser('malice@example.org');
  assert.throws(() => h.api.getFormOptions(), /not authorized/i);

  h.setActiveUser('');
  assert.throws(() => h.api.getFormOptions(), /identity is unavailable/i);
});

test('3. Duplicate submission: same clientRequestId returns previous result without creating second row/ID', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const payload = validPayload({ clientRequestId: 'REQ-DUP-1' });

  const first = h.api.submitReimbursement(payload);
  assert.equal(first.ok, true);
  assert.equal(first.targetRow, 5);
  assert.equal(h.uploadedFiles.length, 1);

  const second = h.api.submitReimbursement(payload);
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.reimbursementId, first.reimbursementId);
  assert.equal(second.targetRow, 5);
  assert.equal(h.uploadedFiles.length, 1);

  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  assert.equal(regSh.getLastRow(), 2); // 1 header + 1 record
});

test('4. Simultaneous users: separate IDs, separate tabs, lock balanced', () => {
  const h = setupStandardEnvironment();

  h.setActiveUser('alice@example.org');
  const r1 = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-CONC-A', amount: 180 }));

  h.setActiveUser('bob@example.org');
  const r2 = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-CONC-B', amount: 320, cciName: '', modeOfTransport: '' }));

  assert.notEqual(r1.reimbursementId, r2.reimbursementId);
  assert.equal(r1.sheetName, 'Alice');
  assert.equal(r1.targetRow, 5);
  assert.equal(r2.sheetName, 'Bob');
  assert.equal(r2.targetRow, 4);
  assert.equal(h.state.lockHeld, false);
  assert.equal(h.state.lockWaitCalls, h.state.lockReleaseCalls);
});

test('5 & 6. Missing employee mapping and missing Drive folder fail safely and log FAILED_RETRYABLE', () => {
  const h = setupStandardEnvironment();
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'unmapped@example.org',
    name: 'Unmapped User',
    sheetName: '',
    driveFolderId: '',
    role: 'EMPLOYEE',
    active: true
  });
  h.setActiveUser('unmapped@example.org');
  assert.throws(() => h.api.submitReimbursement(validPayload()), /SheetName or DriveFolderId/i);

  // User with broken/inaccessible Drive folder ID
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'brokenfolder@example.org',
    name: 'Broken Folder',
    sheetName: 'Bob',
    driveFolderId: 'NON_EXISTENT_FOLDER',
    role: 'EMPLOYEE',
    active: true
  });
  h.setActiveUser('brokenfolder@example.org');
  const reqId = 'REQ-BROKEN-DRV';
  assert.throws(() => h.api.submitReimbursement(validPayload({ clientRequestId: reqId })), /missing or inaccessible/i);

  const reg = h.api.findRegistryByClientRequestId_(reqId);
  assert.equal(reg.status, 'FAILED_RETRYABLE');
  assert.equal(reg.driveUrl, '');

  // Admin creates/fixes folder; re-submitting same clientRequestId resumes exact same ReimbursementId!
  h.ensureFolder('NON_EXISTENT_FOLDER', 'Recovered Folder');
  const resumed = h.api.submitReimbursement(validPayload({ clientRequestId: reqId }));
  assert.equal(resumed.ok, true);
  assert.equal(resumed.reimbursementId, reg.reimbursementId);
  assert.equal(resumed.status, 'SYNCED');
  assert.equal(h.mainSs.getSheetByName('SnapNPay_Registry').getLastRow(), 2);
});

test('7 & 8. Invalid, spoofed-MIME, and oversized bills are rejected before any Drive/Sheet write', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  assert.throws(() => h.api.submitReimbursement(validPayload({ files: [] })), /At least one bill file/i);
  assert.throws(
    () => h.api.submitReimbursement(validPayload({ files: [{ name: 'evil.jpg', mimeType: 'image/jpeg', dataUrl: SPOOFED_HTML_AS_JPEG }] })),
    /does not match expected format/i
  );
  assert.throws(
    () => h.api.submitReimbursement(validPayload({ files: [{ name: 'doc.txt', mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,SGVsbG8=' }] })),
    /Unsupported file type/i
  );

  // Lower MAX_FILE_MB to 0.000001? Better: make a 9 MB base64 string (> 8 MB)
  const bigB64 = Buffer.alloc(8 * 1024 * 1024 + 100, 0xFF).toString('base64');
  assert.throws(
    () => h.api.submitReimbursement(validPayload({ files: [{ name: 'huge.jpg', mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,' + bigB64 }] })),
    /exceeds the configured 8 MB limit/i
  );
  assert.equal(h.uploadedFiles.length, 0);
});

test('9, 10 & 15. Drive failure and Sheet failure leave retryable state; retry avoids duplicate IDs or Drive uploads', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  // Simulate Sheet write failure AFTER Drive upload succeeds
  h.mainSs.getSheetByName('Alice').throwOnWrite = true;
  const reqId = 'REQ-SHEET-FAIL';
  assert.throws(() => h.api.submitReimbursement(validPayload({ clientRequestId: reqId })), /Simulated Sheet/i);

  const failedRec = h.api.findRegistryByClientRequestId_(reqId);
  assert.equal(failedRec.status, 'FAILED_RETRYABLE');
  assert.ok(failedRec.driveUrl.includes('https://drive.google.com/'));
  assert.equal(h.uploadedFiles.length, 1);

  // Restore Sheet write and retry via retryReimbursement -> must NOT re-upload bill or create second ID
  h.mainSs.getSheetByName('Alice').throwOnWrite = false;
  const retried = h.api.retryReimbursement(failedRec.reimbursementId);
  assert.equal(retried.ok, true);
  assert.equal(retried.reimbursementId, failedRec.reimbursementId);
  assert.equal(retried.status, 'SYNCED');
  assert.equal(retried.targetRow, 5);
  assert.equal(h.uploadedFiles.length, 1);
});

test('11. Gmail failure preserves financial write and retry sends email without duplicating Sheet row', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  h.state.mailShouldFail = true;

  const res = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-MAIL-FAIL' }));
  assert.equal(res.status, 'SYNCED_NOTIFICATION_FAILED');
  assert.equal(res.targetRow, 5);

  h.state.mailShouldFail = false;
  const retried = h.api.retryReimbursement(res.reimbursementId);
  assert.equal(retried.status, 'SYNCED');
  assert.equal(retried.targetRow, 5);
  assert.equal(h.mainSs.getSheetByName('Alice').getLastRow(), 5);
  assert.equal(h.sentEmails.length, 1);
});

test('12, 13 & 14. OCR failures never report MATCH; MATCH syncs; MISMATCH requires justification and is double-click safe', () => {
  const h = setupStandardEnvironment({
    properties: { OCR_MODE: 'WEBHOOK', OCR_WEBHOOK_URL: 'https://ocr.example.invalid/extract', OCR_API_KEY: 'secret-token' }
  });
  h.setActiveUser('alice@example.org');

  // 12a. HTTP 500 -> PENDING, never MATCH
  h.state.ocrHandler = () => ({ getResponseCode: () => 500, getContentText: () => 'err' });
  const rErr = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-OCR-500', amount: 100 }));
  assert.equal(rErr.amountCheck.status, 'PENDING');
  assert.equal(rErr.status, 'SYNCED');

  // 12b. Low confidence (0.45 < 0.80) even with matching amount -> PENDING, NEVER MATCH!
  h.state.ocrHandler = () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ amount: 100, confidence: 0.45 }) });
  const rLow = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-OCR-LOW', amount: 100 }));
  assert.equal(rLow.amountCheck.status, 'PENDING');
  assert.equal(rLow.amountCheck.reason, 'LOW_CONFIDENCE');

  // 12c. Unreadable amount -> UNREADABLE
  h.state.ocrHandler = () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ amount: null, confidence: 0.9 }) });
  const rUnr = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-OCR-UNR', amount: 100 }));
  assert.equal(rUnr.amountCheck.status, 'UNREADABLE');

  // 13. High confidence exact match -> MATCH
  h.state.ocrHandler = () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ amount: 250, confidence: 0.96 }) });
  const rMatch = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-OCR-MATCH', amount: 250 }));
  assert.equal(rMatch.amountCheck.status, 'MATCH');
  assert.equal(rMatch.status, 'SYNCED');

  // 14. Mismatch -> NEEDS_JUSTIFICATION, preserves GPay proof & ProjectAdmin, double-justify is idempotent
  h.state.ocrHandler = () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ amount: 200, confidence: 0.95 }) });
  const rMis = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-OCR-MIS',
    amount: 250,
    comments: 'Pre-filled note',
    projectAdmin: 'Fundraising & Partnerships',
    gpayProof: { name: 'gpay.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL }
  }));
  assert.equal(rMis.status, 'NEEDS_JUSTIFICATION');
  assert.ok(rMis.gpayUrl.includes('https://drive.google.com/'));

  const aliceBefore = h.mainSs.getSheetByName('Alice').getLastRow();
  const j1 = h.api.updateJustification(rMis.reimbursementId, 'Paid 50 extra wait fee', null);
  assert.equal(j1.status, 'SYNCED');
  assert.equal(j1.targetRow, aliceBefore + 1);

  // ProjectAdmin preserved on Alice tab!
  assert.equal(h.mainSs.getSheetByName('Alice').getRange(j1.targetRow, 11).getValue(), 'Fundraising & Partnerships');

  // Second call to updateJustification must be idempotent (no duplicate row)
  const j2 = h.api.updateJustification(rMis.reimbursementId, 'Duplicate click', null);
  assert.equal(j2.duplicate, true);
  assert.equal(h.mainSs.getSheetByName('Alice').getLastRow(), j1.targetRow);
});

test('16, 17 & 20. Formula preservation, finance-column protection & workbook edge layouts (LayoutA/LayoutB/LayoutC/LayoutD)', () => {
  const h = setupStandardEnvironment();

  // Setup edge tabs mirroring real workbook layout patterns
  // A) LayoutA: N1:P1 summary headers, N2:P2 summary formulas, Row 8 Raised on subtotal + G8=F3
  const layoutA = h.mainSs.insertSheet('LayoutA');
  layoutA.getRange(1, 14, 1, 3).setValues([['Total Expense Claim', 'Total Claimed Amount', 'Difference']]);
  layoutA.getRange(2, 1, 1, 11).setValues([[
    'Date', 'Type of Expense', 'Location', 'Expense Details', 'Bills', 'Amount (INR)',
    'Total Expense Claim Amount (INR)', 'Comments', 'Project/Admin', 'Date of Claim', 'Claimed Amount (INR)'
  ]]);
  layoutA._setFormula(2, 14, 'sum(G:G)', 0);
  layoutA._setFormula(2, 15, 'sum(K:K)', 0);
  layoutA._setFormula(2, 16, 'N2-O2', 0);
  layoutA.getRange(3, 1).setValue('2026-04-01');
  layoutA.getRange(8, 4).setValue('Raised on __-04-2026');
  layoutA._setFormula(8, 7, 'F3', 0);

  // B) LayoutB: pre-filled B:C on rows 253..261 & 287..291 with blank rows in between
  const layoutB = h.mainSs.insertSheet('LayoutB');
  layoutB.getRange(2, 1, 1, 19).setValues([[
    'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
    'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
    'Comments', 'Project/Admin', 'Date of Claim / Reimbursement',
    'Claimed / Reimbursed Amount (INR)', 'Date of Advance', 'Advance (INR)', '',
    'Total Expense Claim', 'Total Claimed Amount', 'Difference'
  ]]);
  layoutB._setFormula(3, 17, 'sum(I:I)', 100);
  layoutB.getRange(253, 2, 1, 2).setValues([['Intracity Travel', 'BLR']]);
  layoutB.getRange(291, 2, 1, 2).setValues([['Intracity Travel', 'BLR']]);

  // C) LayoutC: empty tab, headers in Row 2, summary headers in O2:Q2, Row 3 blank
  const layoutC = h.mainSs.insertSheet('LayoutC');
  layoutC.getRange(2, 1, 1, 17).setValues([[
    'Date of Expense', 'Type of Expense', 'Location', 'Expense Details', 'Bills',
    'Amount (INR)', 'Total Expense Claim Amount (INR)', 'Comments', 'Project/Admin',
    'Date of Claim', 'Claimed Amount (INR)', 'Date of Advance', 'Advance (INR)', '',
    'Total Expense Claim', 'Total Claimed Amount', 'Difference'
  ]]);

  // D) LayoutD: tab with legacy DataValidation ("Intercity Travel", "Intracity Travel")
  const layoutD = h.mainSs.insertSheet('LayoutD');
  layoutD.getRange(2, 1, 1, 19).setValues([[
    'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
    'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
    'Comments', 'Project/Admin', 'Date of Claim / Reimbursement',
    'Claimed / Reimbursed Amount (INR)', 'Date of Advance', 'Advance (INR)', '',
    'Total Expense Claim', 'Total Claimed Amount', 'Difference'
  ]]);
  layoutD._setFormula(3, 17, 'sum(I:I)', 5000);
  layoutD._setDataValidation(4, 2, new h.MockDataValidation('VALUE_IN_LIST', [['Accommodation', 'Food Allowance', 'Intercity Travel', 'Intracity Travel', 'Worshop / Trainings']]));
  layoutD._setDataValidation(4, 11, new h.MockDataValidation('VALUE_IN_LIST', [['CAP (all direct & indirect CAP expenses)', 'Project Ops (Scholastic, Financial Aid, Ops Lite) ']]));

  ['LayoutA', 'LayoutB', 'LayoutC', 'LayoutD'].forEach((tab, idx) => {
    const email = tab.toLowerCase() + '@example.org';
    h.ensureFolder('FOLDER_' + tab.toUpperCase(), tab);
    h.api.upsertUserRecord_('admin@example.org', {
      email,
      name: tab,
      sheetName: tab,
      driveFolderId: 'FOLDER_' + tab.toUpperCase(),
      role: 'EMPLOYEE',
      active: true,
      defaultProject: 'Project Ops (Scholastic, Financial Aid, Ops Lite)'
    });
    h.setActiveUser(email);
    const res = h.api.submitReimbursement(validPayload({
      clientRequestId: 'REQ-EDGE-' + idx,
      files: [
        { name: 'b1.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
        { name: 'b2.pdf', mimeType: 'application/pdf', dataUrl: VALID_PDF_DATAURL }
      ]
    }));

    if (tab === 'LayoutA') assert.equal(res.targetRow, 9); // Must be AFTER Row 8!
    if (tab === 'LayoutB') assert.equal(res.targetRow, 292); // Must be AFTER Row 291!
    if (tab === 'LayoutC') assert.equal(res.targetRow, 4); // Must leave Row 3 free for summary!
    if (tab === 'LayoutD') {
      assert.equal(res.targetRow, 4);
      assert.equal(layoutD.getRange(4, 2).getValue(), 'Intracity Travel');
      assert.equal(layoutD.getRange(4, 11).getValue(), 'Project Ops (Scholastic, Financial Aid, Ops Lite) ');
      assert.equal(layoutD._getFormula(3, 17), 'sum(I:I)');
      // Multi-bill RichTextValue clickable links check
      const rtv = layoutD.getRange(4, 7).getRichTextValue();
      assert.equal(rtv.getRuns().length, 2);
      // Finance columns remain untouched
      assert.equal(layoutD.getRange(4, 9).getValue(), '');
      assert.equal(layoutD.getRange(4, 12).getValue(), '');
      assert.equal(layoutD.getRange(4, 13).getValue(), '');
    }
  });
});

test('18 & 19. Identity/Tab/Folder spoofing attempts are ignored by server', () => {
  const h = setupStandardEnvironment();
  h.ensureFolder('VICTIM_FOLDER', 'Victim');
  h.setActiveUser('alice@example.org');

  const res = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-SPOOF-1',
    email: 'bob@example.org',
    name: 'Bob Employee',
    sheetName: 'Bob',
    driveFolderId: 'VICTIM_FOLDER'
  }));

  assert.equal(res.sheetName, 'Alice');
  assert.equal(h.uploadedFiles[0].folderId, 'FOLDER_ALICE');
  assert.equal(h.mainSs.getSheetByName('Bob').getLastRow(), 3);
});

test('21. Company handover portability & Admin configuration guards', () => {
  const h = setupStandardEnvironment();

  // Non-admin blocked from admin endpoints
  h.setActiveUser('alice@example.org');
  assert.throws(() => h.api.getAdminDashboardData(), /Administrator authorization/i);
  assert.throws(() => h.api.adminSaveConfigSection('organization', { organization_name: 'Hacked' }), /Administrator authorization/i);

  // Admin switches organization branding, currency, and blocks secret writes
  h.setActiveUser('admin@example.org');
  assert.throws(() => h.api.adminSaveConfigSection('config', { OCR_API_KEY: 'leak' }), /cannot be modified/i);

  h.api.adminSaveConfigSection('organization', {
    organization_name: 'Acme Nonprofit',
    organization_short_name: 'ACME',
    currency: 'USD',
    currency_symbol: '$',
    support_email: 'help@example.org'
  });

  h.setActiveUser('alice@example.org');
  const boot = h.api.getFormOptions();
  assert.equal(boot.config.organization.name, 'Acme Nonprofit');
  assert.equal(boot.config.organization.currencySymbol, '$');

  const sub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-PORTABLE' }));
  const commentsNote = h.mainSs.getSheetByName('Alice').getRange(sub.targetRow, 10).getNote();
  assert.ok(commentsNote.includes('$250.00'));
  assert.ok(h.sentEmails[0].subject.includes('Acme Nonprofit'));

  // Admin mapping check and REQUIRED_ON_MISMATCH GPay policy enforcement
  h.setActiveUser('admin@example.org');
  const mapCheck = h.api.adminCheckMappings();
  assert.equal(mapCheck.rootDriveOk, true);
  assert.equal(mapCheck.users.every(u => u.sheetOk && u.driveOk), true);

  h.api.adminSaveConfigSection('config', { GPAY_POLICY: 'REQUIRED_ON_MISMATCH' });
  h.propsStore.OCR_MODE = 'WEBHOOK';
  h.propsStore.OCR_WEBHOOK_URL = 'https://ocr.example.invalid/extract';
  h.state.ocrHandler = () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ amount: 180, confidence: 0.99 }) });

  h.setActiveUser('alice@example.org');
  const mis = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-GPAY-REQ', amount: 250 }));
  assert.equal(mis.status, 'NEEDS_JUSTIFICATION');
  assert.equal(mis.gpayRequired, true);
  assert.throws(() => h.api.updateJustification(mis.reimbursementId, 'Extra fare', null), /GPay proof is required/i);
  const done = h.api.updateJustification(mis.reimbursementId, 'Extra fare', { name: 'g.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL });
  assert.equal(done.status, 'SYNCED');
});

test('22. Multi-bill OCR sum match and partial-failure safety', () => {
  const h = setupStandardEnvironment({
    properties: { OCR_MODE: 'WEBHOOK', OCR_WEBHOOK_URL: 'https://ocr.example.invalid/extract', OCR_API_KEY: 'secret-token' }
  });
  h.setActiveUser('alice@example.org');

  // 2 bills: 100 + 150 = 250 -> MATCH
  let call = 0;
  h.state.ocrHandler = () => {
    call++;
    return {
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({ amount: call === 1 ? 100 : 150, confidence: 0.94 })
    };
  };
  const multiMatch = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-MULTI-MATCH',
    amount: 250,
    files: [
      { name: 'b1.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
      { name: 'b2.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL }
    ]
  }));
  assert.equal(multiMatch.amountCheck.status, 'MATCH');
  assert.equal(multiMatch.amountCheck.billAmount, 250);

  // 2 bills: bill 1 succeeds (250), bill 2 low confidence (0.50) -> MUST NOT report MATCH!
  call = 0;
  h.state.ocrHandler = () => {
    call++;
    return {
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({ amount: call === 1 ? 250 : 0, confidence: call === 1 ? 0.95 : 0.50 })
    };
  };
  const partialFail = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-MULTI-PARTIAL',
    amount: 250,
    files: [
      { name: 'b1.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
      { name: 'b2.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL }
    ]
  }));
  assert.equal(partialFail.amountCheck.status, 'PENDING');
  assert.equal(partialFail.amountCheck.reason, 'LOW_CONFIDENCE');
});

test('23. VALUE_IN_RANGE DataValidation, Admin JSON import, Email Templates & Maintenance Mode', () => {
  const h = setupStandardEnvironment();

  // VALUE_IN_RANGE referencing Template!$T$3:$T$6 (including trailing space in T4)
  const tpl = h.mainSs.insertSheet('Template');
  tpl.getRange(3, 20, 4, 1).setValues([
    ['CAP (all direct & indirect CAP expenses)'],
    ['Project Ops (Scholastic, Financial Aid, Ops Lite) '],
    ["COO's Office (Office Admin, Finance, Facilities)"],
    ['Fundraising & Partnerships']
  ]);
  const aliceSh = h.mainSs.getSheetByName('Alice');
  aliceSh._setDataValidation(5, 11, new h.MockDataValidation('VALUE_IN_RANGE', [tpl.getRange(3, 20, 4, 1)]));

  h.setActiveUser('alice@example.org');
  const res = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-RANGE-DV',
    projectAdmin: 'Project Ops (Scholastic, Financial Aid, Ops Lite)'
  }));
  assert.equal(aliceSh.getRange(res.targetRow, 11).getValue(), 'Project Ops (Scholastic, Financial Aid, Ops Lite) ');

  // Admin JSON import, Email Template save, and Maintenance Mode (admins allowed, employees blocked)
  h.setActiveUser('admin@example.org');
  const imp = h.api.adminImportListsJson(JSON.stringify({
    lists: [{ field: 'Location', value: 'PNQ', active: true, source: 'Test' }]
  }), false);
  assert.equal(imp.ok, true);

  h.api.adminSaveEmailTemplate({
    templateKey: 'SUBMISSION_SYNCED',
    enabled: true,
    recipientsRule: 'EMPLOYEE,FINANCE',
    subjectTemplate: 'Custom {{reimbursementId}}',
    bodyTemplate: 'Amount {{amount}}'
  });
  h.api.adminSaveConfigSection('integrations', { finance_notification_emails: 'finance@example.org' });
  h.api.adminSaveConfigSection('environment', { maintenance_mode: 'TRUE', maintenance_message: 'Planned maintenance' });

  h.setActiveUser('alice@example.org');
  assert.throws(() => h.api.getFormOptions(), /Planned maintenance/);

  h.setActiveUser('admin@example.org');
  const adminBoot = h.api.getFormOptions();
  assert.equal(adminBoot.user.isAdmin, true);
  assert.ok(adminBoot.lists.Location.includes('PNQ'));
});

test('24. Side tables extending below primary table do not shift append row or get overwritten', () => {
  const h = setupStandardEnvironment();
  const aliceSh = h.mainSs.getSheetByName('Alice');
  // Put side-table reference rows in Col U (col 21) down to row 30 while main table ends at row 4
  aliceSh.getRange(2, 21).setValue('Name of CCI');
  aliceSh.getRange(30, 21).setValue('Side table footer note');

  h.setActiveUser('alice@example.org');
  const res = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-SIDETABLE-1' }));
  // Must append at row 5 (right after primary row 4), NOT row 31!
  assert.equal(res.targetRow, 5);
  assert.equal(aliceSh.getRange(30, 21).getValue(), 'Side table footer note');
});

test('25. getAppBootstrap returns safe public branding on unauthorized user and hides lists/secrets', () => {
  const h = setupStandardEnvironment({
    properties: { ALLOWED_DOMAIN: '"https://Example.org/"' }
  });

  // Unauthorized domain gets structured response with public branding only (no lists, no secrets)
  h.setActiveUser('stranger@gmail.com');
  const blocked = h.api.getAppBootstrap();
  assert.equal(blocked.authorized, false);
  assert.ok(/stranger@gmail\.com/i.test(blocked.error));
  assert.equal('lists' in blocked, false);
  assert.equal('spreadsheetId' in blocked.config, false);
  assert.equal(blocked.config.environment, 'DEV');

  // Authorized user with normalized domain resolves cleanly
  h.setActiveUser('alice@example.org');
  const okBoot = h.api.getAppBootstrap();
  assert.equal(okBoot.authorized, true);
  assert.equal(okBoot.user.email, 'alice@example.org');
  assert.ok(Array.isArray(okBoot.lists['Type of expense']) && okBoot.lists['Type of expense'].length > 0);

  // Email accidentally placed in ALLOWED_DOMAIN normalizes cleanly & diagnostics omit secrets
  h.propsStore.ALLOWED_DOMAIN = 'admin@example.org';
  h.propsStore.OCR_API_KEY = 'super-secret-value';
  const diag = h.api.checkDevSetupDiagnostics();
  assert.deepEqual(Array.from(diag.scriptProperties.ALLOWED_DOMAIN), ['example.org']);
  assert.equal(diag.scriptProperties.OCR_API_KEY, 'SET');
  assert.equal(diag.spreadsheetOk, true);
  assert.equal(diag.rootDriveOk, true);
});

test('26. Template tab creation and case/whitespace-tolerant sheet name matching', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const created = h.api.adminCreateEmployeeTab('Test Employee', 'New Template');
  assert.equal(created.created, true);
  assert.equal(created.sheetName, 'Test Employee');

  const testSheet = h.mainSs.getSheetByName('Test Employee');
  assert.equal(testSheet._getFormula(3, 14), '=SUM(G:G)');

  // User mapped with lowercase + trailing space "test employee " resolves to "Test Employee"
  h.ensureFolder('FOLDER_TEST_EMP', 'Test Employee');
  h.api.adminSaveUser({
    email: 'tester@example.org',
    name: 'Test User',
    sheetName: 'test employee ',
    driveFolderId: 'FOLDER_TEST_EMP',
    role: 'EMPLOYEE',
    active: true,
    defaultProject: 'CAP (all direct & indirect CAP expenses)'
  });

  const mappingCheck = h.api.adminCheckMappings();
  const testerCheck = mappingCheck.users.find(u => u.email === 'tester@example.org');
  assert.equal(testerCheck.sheetOk, true);

  h.setActiveUser('tester@example.org');
  const sub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-CASE-TRIM' }));
  assert.equal(sub.status, 'SYNCED');
  assert.equal(sub.targetRow, 4);
  assert.equal(testSheet._getFormula(3, 14), '=SUM(G:G)');
});

test('27. Concurrent multi-user burst submissions record all entries cleanly with zero overwrites', () => {
  const h = setupStandardEnvironment();

  // Add 2 more users alongside Alice and Bob
  ['carol', 'dave'].forEach(name => {
    h.ensureFolder('FOLDER_' + name.toUpperCase(), name);
    const sh = h.mainSs.insertSheet(name);
    sh.getRange(2, 1, 1, 11).setValues([[
      'Date', 'Type of Expense', 'Location', 'Expense Details', 'Bills',
      'Amount (INR)', 'Total Expense Claim Amount (INR)', 'Comments', 'Project/Admin',
      'Date of Claim', 'Claimed Amount (INR)'
    ]]);
    sh._setFormula(3, 14, 'sum(G:G)', 0);
    h.api.upsertUserRecord_('admin@example.org', {
      email: name + '@example.org',
      name: name.toUpperCase(),
      sheetName: name,
      driveFolderId: 'FOLDER_' + name.toUpperCase(),
      role: 'EMPLOYEE',
      active: true,
      defaultProject: 'CAP (all direct & indirect CAP expenses)'
    });
  });

  const submissions = [
    { email: 'alice@example.org', req: 'BURST-1', amt: 110, cci: 'Aarons Nest', mode: 'App-based' },
    { email: 'bob@example.org', req: 'BURST-2', amt: 220, cci: '', mode: '' },
    { email: 'carol@example.org', req: 'BURST-3', amt: 330, cci: '', mode: '' },
    { email: 'dave@example.org', req: 'BURST-4', amt: 440, cci: '', mode: '' },
    { email: 'alice@example.org', req: 'BURST-5', amt: 550, cci: 'CHILD', mode: 'Local' },
    { email: 'bob@example.org', req: 'BURST-6', amt: 660, cci: '', mode: '' },
    // Immediate duplicate replay in middle of burst
    { email: 'alice@example.org', req: 'BURST-1', amt: 110, cci: 'Aarons Nest', mode: 'App-based' }
  ];

  const results = submissions.map(item => {
    h.setActiveUser(item.email);
    return h.api.submitReimbursement(validPayload({
      clientRequestId: item.req,
      amount: item.amt,
      cciName: item.cci,
      modeOfTransport: item.mode
    }));
  });

  const uniqueIds = new Set(results.map(r => r.reimbursementId));
  assert.equal(uniqueIds.size, 6);
  assert.equal(results[6].duplicate, true);
  assert.equal(results[6].reimbursementId, results[0].reimbursementId);

  // Alice got row 5 then row 6; Bob got row 4 then row 5
  assert.equal(results[0].targetRow, 5);
  assert.equal(results[4].targetRow, 6);
  assert.equal(results[1].targetRow, 4);
  assert.equal(results[5].targetRow, 5);

  // LockService stayed completely balanced
  assert.equal(h.state.lockHeld, false);
  assert.equal(h.state.lockWaitCalls, h.state.lockReleaseCalls);

  // Registry has exact 6 records + 6 uploaded Drive files
  assert.equal(h.mainSs.getSheetByName('SnapNPay_Registry').getLastRow(), 7);
  assert.equal(h.uploadedFiles.length, 6);
});

test('28. Workbook DataValidation list sync works dynamically and enforces Admin-only access', () => {
  const h = createGasHarness();
  h.api.setupSnapNPay();

  h.ensureFolder('FOLDER_EMP', 'Emp Folder');
  h.api.upsertUserRecord_('setup', {
    email: 'admin@example.org',
    name: 'Admin',
    sheetName: 'New Template',
    driveFolderId: 'FOLDER_EMP',
    role: 'ADMIN',
    active: true
  });
  h.api.upsertUserRecord_('setup', {
    email: 'alice@example.org',
    name: 'Alice',
    sheetName: 'New Template',
    driveFolderId: 'FOLDER_EMP',
    role: 'EMPLOYEE',
    active: true
  });

  const tpl = h.mainSs.insertSheet('Template');
  tpl.getRange(3, 20, 2, 1).setValues([['CAP'], ['Fundraising']]);

  const nt = h.mainSs.insertSheet('New Template');
  nt.getRange(2, 1, 1, 11).setValues([[
    'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
    'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
    'Comments', 'Project/Admin'
  ]]);
  nt.getRange(3, 1).setValue('sample');
  nt._setDataValidation(4, 2, new h.MockDataValidation('VALUE_IN_LIST', [['Intracity Travel', 'Intercity Travel']]));
  nt._setDataValidation(4, 3, new h.MockDataValidation('VALUE_IN_LIST', [['BLR', 'CHN']]));
  nt._setDataValidation(4, 4, new h.MockDataValidation('VALUE_IN_LIST', [['Aarons Nest']]));
  nt._setDataValidation(4, 5, new h.MockDataValidation('VALUE_IN_LIST', [['App-based', 'Local']]));
  nt._setDataValidation(4, 11, new h.MockDataValidation('VALUE_IN_RANGE', [tpl.getRange(3, 20, 2, 1)]));

  // Employee cannot trigger admin sync or see admin flags
  h.setActiveUser('alice@example.org');
  const empBoot = h.api.getAppBootstrap();
  assert.equal(empBoot.user.isAdmin, false);
  assert.equal(empBoot.listsConfigured, false);
  assert.throws(() => h.api.adminSyncListsFromWorkbook(), /Administrator authorization/i);

  // Admin syncs lists directly from workbook DataValidations
  h.setActiveUser('admin@example.org');
  const synced = h.api.adminSyncListsFromWorkbook();
  assert.equal(synced.ok, true);
  assert.ok(synced.count >= 9);

  // Employee now receives populated dropdowns + submissions in 1 bootstrap call
  h.setActiveUser('alice@example.org');
  const readyBoot = h.api.getAppBootstrap();
  assert.equal(readyBoot.listsConfigured, true);
  assert.deepEqual(Array.from(readyBoot.lists['Type of expense']), ['Intracity Travel', 'Intercity Travel']);
  assert.deepEqual(Array.from(readyBoot.lists['Project/Admin']), ['CAP', 'Fundraising']);
  assert.ok(Array.isArray(readyBoot.submissions));
});

test('29. Drive folder link extraction, role validation, Drive discovery & folder creation work', () => {
  const h = setupStandardEnvironment();

  // Create Bills root child folder and attach FOLDER_ALICE under Bills
  h.ensureFolder('BILLS_ROOT_ID', 'Bills', 'ROOT_FOLDER_ID');
  h.ensureFolder('FOLDER_ALICE', 'Alice', 'BILLS_ROOT_ID');

  // extractDriveId_ handles various Google Drive & Sheets URL formats + rejects bad URLs
  assert.equal(
    h.api.extractDriveId_('https://drive.google.com/drive/folders/MOCK_DRIVE_FOLDER_ID_SAMPLE_12345?usp=drive_link', true),
    'MOCK_DRIVE_FOLDER_ID_SAMPLE_12345'
  );
  assert.equal(
    h.api.extractDriveId_('https://drive.google.com/drive/u/0/folders/MOCK_DRIVE_FOLDER_ID_SAMPLE_12345', true),
    'MOCK_DRIVE_FOLDER_ID_SAMPLE_12345'
  );
  assert.equal(
    h.api.extractDriveId_('https://drive.google.com/open?id=MOCK_DRIVE_FOLDER_ID_SAMPLE_12345', true),
    'MOCK_DRIVE_FOLDER_ID_SAMPLE_12345'
  );
  assert.equal(
    h.api.extractDriveId_('https://docs.google.com/spreadsheets/d/MOCK_SPREADSHEET_ID_SAMPLE_12345/edit', true),
    'MOCK_SPREADSHEET_ID_SAMPLE_12345'
  );
  assert.throws(
    () => h.api.extractDriveId_('https://drive.google.com/drive/my-drive', true),
    /valid Google Drive ID/i
  );

  // Admin can save a user using a full Drive URL and invalid roles are rejected
  h.setActiveUser('admin@example.org');
  assert.throws(() => {
    h.api.adminSaveUser({
      email: 'alice@example.org',
      name: 'Alice',
      sheetName: 'Alice',
      driveFolderId: 'FOLDER_ALICE',
      role: 'INVALID_ROLE',
      active: true
    });
  }, /EMPLOYEE, FINANCE, or ADMIN/i);

  const saved = h.api.adminSaveUser({
    email: 'alice@example.org',
    name: 'Alice Employee',
    sheetName: 'Alice',
    driveFolderId: 'https://drive.google.com/drive/u/0/folders/FOLDER_ALICE?usp=sharing',
    role: 'EMPLOYEE',
    defaultProject: 'CAP (all direct & indirect CAP expenses)',
    active: true
  });
  assert.equal(saved.ok, true);
  const aliceRec = h.api.getUserRecordByEmail_('alice@example.org', h.mainSs);
  assert.equal(aliceRec.driveFolderId, 'FOLDER_ALICE');

  // Even if someone pastes a Google Drive folder URL directly in SnapNPay_Users, upload succeeds
  const usersSh = h.mainSs.getSheetByName('SnapNPay_Users');
  usersSh.getRange(aliceRec.rowNumber, 4).setValue('https://drive.google.com/drive/folders/FOLDER_ALICE?usp=sharing');
  h.setActiveUser('alice@example.org');
  const sub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-LINK-01' }));
  assert.equal(sub.ok, true);
  assert.equal(sub.status, 'SYNCED');

  // Employees cannot create folders via adminCreateUserDriveFolder
  assert.throws(() => h.api.adminCreateUserDriveFolder('Unauthorized'), /Administrator authorization/i);

  // Admin creates a new Drive folder under Bills idempotently and sees folders + normalized GPay URL
  h.setActiveUser('admin@example.org');
  h.api.adminSaveConfigSection('integrations', {
    gpay_root_folder_id: 'https://drive.google.com/drive/folders/BILLS_ROOT_ID?usp=drive_link'
  });

  const created1 = h.api.adminCreateUserDriveFolder('Priya Nair');
  assert.equal(created1.ok, true);
  assert.equal(created1.created, true);
  assert.equal(created1.path, 'Bills / Priya Nair');

  const created2 = h.api.adminCreateUserDriveFolder('Priya Nair');
  assert.equal(created2.ok, true);
  assert.equal(created2.created, false);
  assert.equal(created2.id, created1.id);

  const dash = h.api.getAdminDashboardData();
  assert.equal(dash.integrations.gpay_root_folder_id, 'BILLS_ROOT_ID');
  assert.ok(dash.allowedDomains.includes('example.org'));
  assert.ok(dash.availableDriveFolders.some(f => f.id === created1.id && f.path === 'Bills / Priya Nair'));
  assert.ok(dash.availableDriveFolders.some(f => f.id === 'FOLDER_ALICE' && f.path === 'Bills / Alice'));
});

test('30. Missing employee tab is auto-created safely under lock, uses View Bill link, and logs SnapNPay_Notes', () => {
  const h = setupStandardEnvironment();
  h.ensureFolder('FOLDER_NEW', 'New Employee');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'newbie@example.org',
    name: 'Newbie',
    sheetName: 'Newbie',
    driveFolderId: 'FOLDER_NEW',
    role: 'EMPLOYEE',
    active: true
  });

  // Tab does not exist yet
  assert.equal(h.mainSs.getSheetByName('Newbie'), null);

  h.setActiveUser('newbie@example.org');
  const res = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-AUTOTAB-1' }));
  assert.equal(res.ok, true);
  assert.equal(res.status, 'SYNCED');
  assert.equal(res.targetRow, 4);

  const createdSh = h.mainSs.getSheetByName('Newbie');
  assert.ok(createdSh, 'Newbie tab should have been created automatically');
  assert.equal(createdSh.getRange(3, 14).getFormula(), '=SUM(G:G)');
  const rtv = createdSh.getRange(4, 5).getRichTextValue();
  assert.equal(rtv.getText(), 'Bill');
  assert.equal(rtv.getRuns().length, 1);

  // Calling ensureEmployeeTabReady_ a second time reuses existing sheet and never duplicates
  const u = h.api.getUserRecordByEmail_('newbie@example.org', h.mainSs);
  const second = h.api.ensureEmployeeTabReady_(u, h.api.getRuntimeSettings_(h.mainSs), h.mainSs);
  assert.equal(second.created, false);
  assert.equal(second.sheetName, 'Newbie');

  const notes = h.api.listNotesRecords_({}, 1, 20, h.mainSs);
  assert.ok(notes.items.some(n => n.category === 'SHEET_CREATED' && n.sheetName === 'Newbie'));
});

test('31. Dry-run vs apply repair: repairs missing header/dropdown/formula without overwriting modified formula or finance data', () => {
  const h = setupStandardEnvironment();
  const aliceSh = h.mainSs.getSheetByName('Alice');
  // Corrupt header B2, remove dropdown on B4, remove formula Q3, and customize formula R3
  aliceSh.getRange(2, 2).setValue('');
  aliceSh._setFormula(3, 17, '', '');

  // Create matching canonical template so expected headers/formulas match Alice layout
  const tpl = h.mainSs.insertSheet('New Template');
  tpl.getRange(2, 1, 1, 19).setValues([[
    'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
    'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
    'Comments', 'Project/Admin', 'Date of Claim / Reimbursement',
    'Claimed / Reimbursed Amount (INR)', 'Date of Advance', 'Advance (INR)', '',
    'Total Expense Claim', 'Total Claimed Amount', 'Difference'
  ]]);
  tpl._setFormula(3, 17, 'sum(I:I)', 0);
  tpl._setFormula(3, 18, 'sum(M:M)', 0);
  tpl._setFormula(3, 19, 'Q3-R3', 0);

  // Unexpected custom formula in R3 should NOT be overwritten when AUTO_REPAIR_FORMULAS=false
  aliceSh._setFormula(3, 18, '=SUM(M4:M100)', 800);

  h.setActiveUser('admin@example.org');
  const dry = h.api.repairEmployeeSheet('alice@example.org', { dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.ok(dry.missingHeaders.some(x => x.header === 'Type of Expense'));
  assert.ok(dry.missingFormulas.length >= 1);
  assert.ok(dry.modifiedFormulas.length >= 1);
  // Dry run did not modify B2
  assert.equal(aliceSh.getRange(2, 2).getValue(), '');

  const applied = h.api.repairEmployeeSheet('alice@example.org', { dryRun: false });
  assert.equal(applied.dryRun, false);
  assert.ok(applied.repairedHeaders.includes('Type of Expense'));
  assert.equal(aliceSh.getRange(2, 2).getValue(), 'Type of Expense');
  assert.equal(aliceSh.getRange(3, 17).getFormula(), '=sum(I:I)');
  // Unexpected formula preserved & finance data in row 4 col 12-13 preserved
  assert.equal(aliceSh.getRange(3, 18).getFormula(), '=SUM(M4:M100)');
  assert.equal(aliceSh.getRange(4, 13).getValue(), 500);
});

test('32. Closed/archive and non-reimbursement sheets are blocked from expense writes', () => {
  const h = setupStandardEnvironment();
  h.mainSs.insertSheet('Alice Closed 2024');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'alice@example.org',
    name: 'Alice Employee',
    sheetName: 'Alice Closed 2024',
    driveFolderId: 'FOLDER_ALICE',
    role: 'EMPLOYEE',
    active: true
  });

  h.setActiveUser('alice@example.org');
  assert.throws(
    () => h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-CLOSED-1' })),
    /CLOSED_ARCHIVE/i
  );
});

test('33. Caching (hit/miss/invalidation), lazy bootstrap, and server-side pagination work', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  // Create 12 submissions so pageSize=10 paginates cleanly
  for (let i = 1; i <= 12; i++) {
    h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-PAGE-' + i, amount: 100 + i }));
  }

  const boot = h.api.getAppBootstrap();
  assert.equal(boot.submissions.length, 5);
  assert.equal(boot.submissionsTotal, 12);
  assert.equal(boot.hasMoreSubmissions, true);

  const page2 = h.api.getMyReimbursements(2, 10, {});
  assert.equal(page2.items.length, 2);
  assert.equal(page2.total, 12);
  assert.equal(page2.totalPages, 2);

  // Cache hit verification on getLists + getFormMetadata
  h.api.invalidateAllSnapNPayCaches_();
  const s0 = h.api.getCacheStats_().misses;
  h.api.getLists();
  const s1 = h.api.getCacheStats_().misses;
  assert.equal(s1, s0 + 1);
  const h0 = h.api.getCacheStats_().hits;
  h.api.getFormMetadata();
  assert.ok(h.api.getCacheStats_().hits > h0);

  // Admin pagination
  h.setActiveUser('admin@example.org');
  const admPage1 = h.api.getReimbursements(1, 5, {});
  assert.equal(admPage1.items.length, 5);
  assert.equal(admPage1.summary.total, 12);
  assert.equal(admPage1.summary.synced, 12);

  const audPage = h.api.getAuditLogs(1, 10, {});
  assert.equal(audPage.items.length, 10);
  assert.ok(audPage.total >= 12);
});

test('34. Staged submission, 10 simultaneous users, and handleError user-safe messaging work', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  // Stage 1: upload
  const stage1 = h.api.uploadSubmissionStage(validPayload({ clientRequestId: 'REQ-STAGE-1' }));
  assert.equal(stage1.ok, true);
  assert.equal(stage1.status, 'BILL_UPLOADED');

  // Stage 2: verify & sync
  const stage2 = h.api.verifyAndSyncSubmissionStage(stage1.reimbursementId);
  assert.equal(stage2.ok, true);
  assert.equal(stage2.status, 'SYNCED');

  // 10 simultaneous users burst across auto-created tabs
  const ids = new Set();
  for (let i = 1; i <= 10; i++) {
    const email = 'user' + i + '@example.org';
    const tab = 'User ' + i;
    const fId = 'FOLDER_U_' + i;
    h.ensureFolder(fId, tab);
    h.api.upsertUserRecord_('admin@example.org', {
      email: email,
      name: tab,
      sheetName: tab,
      driveFolderId: fId,
      role: 'EMPLOYEE',
      active: true
    });
    h.setActiveUser(email);
    const res = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-10U-' + i, amount: 50 + i }));
    assert.equal(res.status, 'SYNCED');
    ids.add(res.reimbursementId);
  }
  assert.equal(ids.size, 10);

  // handleError produces user-safe message without raw stack/secrets and logs SnapNPay_Notes
  const handled = h.api.handleError(new Error('Exception: Cannot call method getRange of null. api_key=SECRET123'), {
    reimbursementId: 'RNP-TEST-ERR',
    clientRequestId: 'REQ-TEST-ERR',
    employeeEmail: 'alice@example.org',
    operation: 'sheetWrite',
    ss: h.mainSs
  });
  assert.equal(handled.ok, false);
  assert.equal(handled.retryable, true);
  assert.ok(!handled.userMessage.includes('getRange'));
  assert.ok(!handled.technicalMessage.includes('SECRET123'));
  assert.ok(handled.userMessage.includes('RNP-TEST-ERR'));
});

test('35. runSystemHealthCheck, analyzeDevWorkbook, and repairAllConfiguredSheets dry-run work', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const health = h.api.runSystemHealthCheck();
  assert.ok(['PASS', 'WARNING', 'FAIL'].includes(health.status));
  assert.equal(health.rootDriveOk, true);

  const analysis = h.api.analyzeDevWorkbook();
  assert.equal(analysis.ok, true);
  assert.ok(analysis.report.employeeSheets.some(s => s.name === 'Alice'));

  const dryAll = h.api.repairAllConfiguredSheets({ dryRun: true });
  assert.equal(dryAll.ok, true);
  assert.equal(dryAll.dryRun, true);
  assert.ok(dryAll.checkedCount >= 1);
});

test('36. Zero-overwrite engine inserts before bottom summary/date-range footer and blocks ambiguous row 4 summary', () => {
  const h = setupStandardEnvironment();
  const aliceSh = h.mainSs.getSheetByName('Alice');
  // Put bottom summary amount (Row 5) and date-range footer (Row 6) directly below existing row 4
  aliceSh.getRange(5, 8).setValue(4779.00);
  aliceSh.getRange(6, 2).setValue('6 May - 8 June');

  h.setActiveUser('alice@example.org');
  const res = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-INSERT-BEFORE-1', amount: 320 }));
  assert.equal(res.status, 'SYNCED');
  assert.equal(res.targetRow, 5);
  // Summary (4779) shifted safely to row 6, date-range shifted safely to row 7!
  assert.equal(aliceSh.getRange(6, 8).getValue(), 4779.00);
  assert.equal(aliceSh.getRange(7, 2).getValue(), '6 May - 8 June');
  assert.equal(aliceSh.getRange(5, 8).getValue(), 320);

  // Ambiguous summary row directly at row 4 blocks write safely
  const bobSh = h.mainSs.getSheetByName('Bob');
  bobSh.getRange(4, 1).setValue('Total Expense');
  h.setActiveUser('bob@example.org');
  assert.throws(
    () => h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-BLOCK-SUM-1' })),
    /SAFE_WRITE_BLOCKED/i
  );
});

test('37. Lazy Admin loading, paginated entries/audit, recipient warning detection, and SNP error codes work', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-LAZY-1' }));

  h.setActiveUser('admin@example.org');
  const overview = h.api.getLazyAdminData('OVERVIEW');
  assert.equal(overview.section, 'OVERVIEW');
  assert.equal(overview.hasAdminRecipient, true);
  assert.equal('users' in overview, false);
  assert.equal('audits' in overview, false);

  const usersSec = h.api.getLazyAdminData('USERS');
  assert.equal(usersSec.section, 'USERS');
  assert.ok(usersSec.users.length >= 3);

  const entriesSec = h.api.getLazyAdminData('ENTRIES', { page: 1, pageSize: 20 });
  assert.equal(entriesSec.section, 'ENTRIES');
  assert.ok(entriesSec.entries.items.length >= 1);
  assert.ok(entriesSec.audits.items.length >= 1);

  const pagEntries = h.api.getPaginatedEntries(1, 20, {});
  assert.ok(pagEntries.items.length >= 1);
  const pagAudit = h.api.getPaginatedAudit(1, 20, {});
  assert.ok(pagAudit.items.length >= 1);

  const errObj = h.api.handleError(new Error('Cannot call method getRange of null'), {
    reimbursementId: 'RNP-999',
    employeeEmail: 'alice@example.org',
    operation: 'sheetWrite',
    ss: h.mainSs
  });
  assert.equal(errObj.errorCode, 'SNP-SHEET-001');
  assert.ok(!errObj.userMessage.includes('getRange'));
});

test('38. Admin can edit, enable/disable, and reorder dropdown options safely', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const listsBefore = h.api.getLazyAdminData('LISTS').lists.filter(x => x.field === 'Location');
  assert.ok(listsBefore.length >= 2);
  const firstLoc = listsBefore[0];
  const secondLoc = listsBefore[1];

  // Rename second location
  const edited = h.api.adminEditListItem(secondLoc.rowNumber, {
    field: 'Location',
    value: secondLoc.value + ' (Updated)',
    active: true
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.value, secondLoc.value + ' (Updated)');

  // Reorder UP swaps with firstLoc
  const moved = h.api.adminReorderListItem(secondLoc.rowNumber, 'UP');
  assert.equal(moved.ok, true);
  assert.equal(moved.swapped, true);

  const listsAfter = h.api.getLazyAdminData('LISTS').lists.filter(x => x.field === 'Location');
  assert.equal(listsAfter[0].value, secondLoc.value + ' (Updated)');
  assert.equal(listsAfter[1].value, firstLoc.value);

  // Employee cannot edit or reorder lists
  h.setActiveUser('alice@example.org');
  assert.throws(() => h.api.adminEditListItem(secondLoc.rowNumber, { value: 'Hack' }), /Administrator authorization/i);
  assert.throws(() => h.api.adminReorderListItem(secondLoc.rowNumber, 'DOWN'), /Administrator authorization/i);
});

test('39. Dropdown usage tracking, historical rename guard, delete guard, import preview & export', () => {
  const h = setupStandardEnvironment();

  // Alice submits an expense using Intracity Travel
  h.setActiveUser('alice@example.org');
  const sub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-LST-USE-1' }));
  assert.equal(sub.ok, true);

  h.setActiveUser('admin@example.org');
  const listItems = h.api.getLazyAdminData('LISTS').lists;
  const travelItem = listItems.find(x => x.field === 'Type of expense' && x.value === 'Intracity Travel');
  assert.ok(travelItem);
  assert.ok(travelItem.usageCount >= 1);

  // Guard prevents accidental rename of used option without explicit confirmation
  assert.throws(
    () => h.api.adminEditListItem(travelItem.rowNumber, { value: 'Commute' }),
    /already used by/i
  );

  // Guard prevents permanent deletion of used option
  assert.throws(
    () => h.api.adminDeleteListItem(travelItem.rowNumber),
    /Cannot permanently delete/i
  );

  // Add an unused option, preview CSV import, export CSV/JSON, and delete unused option
  const added = h.api.adminUpsertListItem({ field: 'Location', value: 'Unused Temp City', displayLabel: 'Temp City', sortOrder: 99, source: 'ADMIN' });
  assert.equal(added.ok, true);

  const preview = h.api.adminPreviewListsImport('Field,Value,Active\nLocation,Unused Temp City,TRUE\nLocation,New Pune Hub,TRUE', 'CSV', '', false);
  assert.equal(preview.newCount, 1);
  assert.equal(preview.alreadyExists, 1);

  const csvExp = h.api.adminExportLists('CSV');
  assert.equal(csvExp.format, 'CSV');
  assert.ok(csvExp.content.includes('Field,Value,DisplayLabel'));

  const jsonExp = h.api.adminExportLists('JSON');
  assert.equal(jsonExp.format, 'JSON');
  assert.ok(JSON.parse(jsonExp.content).count >= 1);

  const unusedRow = h.api.getLazyAdminData('LISTS').lists.find(x => x.value === 'Unused Temp City');
  assert.ok(unusedRow);
  assert.equal(unusedRow.usageCount, 0);
  const delRes = h.api.adminDeleteListItem(unusedRow.rowNumber);
  assert.equal(delRes.ok, true);
});

test('40. Config validation, App Name fallback, color sanitization, legacy branding & PROD dev resource warning', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  assert.equal(h.api.normalizeAppName('.'), 'SnapNPay');
  assert.equal(h.api.normalizeAppName(''), 'SnapNPay');
  assert.equal(h.api.normalizeAppName('undefined'), 'SnapNPay');
  assert.equal(h.api.validateAppName('.').valid, false);
  assert.equal(h.api.sanitizeColor('bad', '#347A3D'), '#347A3D');
  assert.equal(h.api.sanitizeColor('#2563eb'), '#2563EB');

  // Bundle returns all errors at once without saving
  const badRes = h.api.adminSaveBrandingBundle({
    APP_NAME: '.',
    organization_name: 'A',
    brand_primary_color: '2563EB',
    support_email: 'not-an-email'
  });
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.length >= 4);

  // Legacy Learnify AI + personal Gmail in PRODUCTION triggers DEVELOPER_RESOURCE_DETECTED warning
  h.api.setConfigProperty_('ENVIRONMENT', 'PRODUCTION');
  h.api.adminSaveConfigSection('organization', {
    organization_name: 'Learnify AI',
    support_email: 'dev@gmail.com'
  });
  const health = h.api.runSystemHealthCheck();
  assert.equal(health.developerResourceWarning, true);
  assert.ok(health.legacyIssues.some(x => x.code === 'LEGACY_BRANDING'));
  assert.equal(health.categories.length, 12);
});

test('41. validateRegistryRowUniqueness flags duplicate Sheet row mappings as CRITICAL', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');
  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  const rowA = new Array(33).fill('');
  rowA[0] = 'RNP-DUP-1'; rowA[2] = 'alice@example.org'; rowA[4] = 'Alice'; rowA[23] = 'SYNCED'; rowA[31] = 4;
  const rowB = new Array(33).fill('');
  rowB[0] = 'RNP-DUP-2'; rowB[2] = 'alice@example.org'; rowB[4] = 'Alice'; rowB[23] = 'SYNCED'; rowB[31] = 4;
  regSh.appendRow(rowA);
  regSh.appendRow(rowB);

  const check = h.api.validateRegistryRowUniqueness(h.mainSs);
  assert.equal(check.ok, false);
  assert.equal(check.errorCode, 'SNP-REGISTRY-ROW-DUPLICATE');
  assert.equal(check.severity, 'CRITICAL');
  assert.equal(check.duplicates.length, 1);
});

test('42. Notes deduplicate repeated open issues by IssueKey and resolve cleanly', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const key = 'DEV|Alice|FORMULA_MISSING|Difference';
  h.api.appendNote_({ severity: 'WARNING', category: 'FORMULA_MISSING', sheetName: 'Alice', field: 'Difference', message: 'Formula missing', issueKey: key }, h.mainSs);
  h.api.appendNote_({ severity: 'WARNING', category: 'FORMULA_MISSING', sheetName: 'Alice', field: 'Difference', message: 'Formula missing', issueKey: key }, h.mainSs);

  const notes = h.api.listNotesRecords_({ status: 'OPEN' }, 1, 20, h.mainSs);
  const matching = notes.items.filter(x => x.issueKey === key);
  assert.equal(matching.length, 1);
  assert.equal(matching[0].occurrenceCount, 2);

  const resolvedCount = h.api.resolveNotesByIssueKey_(key, 'admin@example.org', h.mainSs);
  assert.equal(resolvedCount, 1);
  const after = h.api.listNotesRecords_({ status: 'RESOLVED' }, 1, 20, h.mainSs);
  assert.ok(after.items.some(x => x.issueKey === key && x.status === 'RESOLVED'));
});

test('43. Security isolation: employee blocked from all admin endpoints and peer claims', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('bob@example.org');
  const bobSub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-SEC-BOB-1' }));
  assert.equal(bobSub.ok, true);

  h.setActiveUser('alice@example.org');
  [
    () => h.api.analyzeDevWorkbook(),
    () => h.api.runDataIntegrityAudit(),
    () => h.api.runSystemHealthCheck(),
    () => h.api.getLazyAdminData('OVERVIEW'),
    () => h.api.adminSaveBrandingBundle({ APP_NAME: 'Hack' }),
    () => h.api.adminResetBrandingDefaults(),
    () => h.api.adminExportLists('CSV'),
    () => h.api.adminSendTestEmail(),
    () => h.api.retryReimbursement(bobSub.reimbursementId),
    () => h.api.updateJustification(bobSub.reimbursementId, 'Trying peer edit', null)
  ].forEach(fn => assert.throws(fn, /Administrator authorization|not allowed/i));
});

test('44. Concurrency: 20 simultaneous submissions across 2 employees produce 20 unique IDs and rows', async () => {
  const h = setupStandardEnvironment();
  const tasks = [];
  for (let i = 0; i < 20; i++) {
    tasks.push((async idx => {
      h.setActiveUser(idx % 2 === 0 ? 'alice@example.org' : 'bob@example.org');
      return h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-CONC20-' + idx, amount: 100 + idx }));
    })(i));
  }
  const results = await Promise.all(tasks);
  assert.equal(results.length, 20);
  results.forEach(r => assert.equal(r.ok, true));
  const ids = new Set(results.map(r => r.reimbursementId));
  assert.equal(ids.size, 20);

  h.setActiveUser('admin@example.org');
  const integrity = h.api.runDataIntegrityAudit();
  assert.equal(integrity.ok, true);
  assert.equal(integrity.rowCheck.ok, true);
  assert.equal(integrity.anomalies.length, 0);
});

test('45. Stress & Pagination: 1,000 registry records paginate in bounded 20-item pages', () => {
  const h = setupStandardEnvironment();
  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  const batch = [];
  for (let i = 0; i < 1000; i++) {
    const r = new Array(33).fill('');
    r[0] = 'RNP-STRESS-' + i;
    r[1] = 'REQ-STRESS-' + i;
    r[2] = i % 2 === 0 ? 'alice@example.org' : 'bob@example.org';
    r[3] = i % 2 === 0 ? 'Alice' : 'Bob';
    r[4] = i % 2 === 0 ? 'Alice' : 'Bob';
    r[5] = 'DRV-' + i;
    r[16] = 250;
    r[23] = 'SYNCED';
    r[26] = '2026-12-03T10:00:00Z';
    r[31] = 10 + i;
    batch.push(r);
  }
  regSh.getRange(2, 1, batch.length, 33).setValues(batch);

  h.setActiveUser('admin@example.org');
  const t0 = Date.now();
  const page1 = h.api.getReimbursements(1, 20, {});
  const elapsedMs = Date.now() - t0;
  assert.equal(page1.items.length, 20);
  assert.equal(page1.total, 1000);
  assert.equal(page1.totalPages, 50);
  assert.ok(elapsedMs < 2000, 'Expected fast pagination, got ' + elapsedMs + 'ms');
});

test('46. OCR modes: MANUAL and OFF stay PENDING; adminResolveManualAmount completes verification', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const s1 = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-OCR-MAN-1' }));
  assert.equal(s1.ok, true);
  assert.equal(s1.amountCheck.status, 'PENDING');
  const aliceSheet = h.mainSs.getSheetByName('Alice');
  const commentsCol = aliceSheet.getRange(2, 1, 1, 12).getValues()[0].indexOf('Comments') + 1;
  const manComment = String(aliceSheet.getRange(s1.targetRow, commentsCol).getValue());
  const manNote = String(aliceSheet.getRange(s1.targetRow, commentsCol).getNote());
  assert.doesNotMatch(manComment, /\[SnapNPay /);
  assert.match(manNote, /Bill File: Attached/);
  assert.match(manNote, /OCR Amount: Manual Review/);
  assert.doesNotMatch(manNote, /Bill: unavailable/);

  h.setActiveUser('admin@example.org');
  h.api.setConfigProperty_('OCR_MODE', 'OFF');
  h.api.adminSaveConfigSection('config', { OCR_MODE: 'OFF' });
  h.setActiveUser('alice@example.org');
  const s2 = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-OCR-OFF-1' }));
  assert.equal(s2.ok, true);
  assert.equal(s2.amountCheck.status, 'PENDING');
  const offNote = String(aliceSheet.getRange(s2.targetRow, commentsCol).getNote());
  assert.match(offNote, /Bill File: Attached/);
  assert.match(offNote, /OCR Amount: Disabled/);

  h.setActiveUser('admin@example.org');
  const resolved = h.api.adminResolveManualAmount(s1.reimbursementId, 250, 'Verified manually');
  assert.equal(resolved.ok, true);
  assert.equal(resolved.amountCheck, 'MATCH');
});

test('47. Mobile Apps Script bridge enforces HMAC signature, replay window, RBAC, and idempotent sheet writes', () => {
  const crypto = require('crypto');
  const h = setupStandardEnvironment();
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-key');

  const signCall = (action, payload, actorEmail, ts = Date.now(), secret = 'bridge-test-secret-key') => {
    const nonce = 'nonce-' + Math.random().toString(36).slice(2);
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${String(actorEmail || '').toLowerCase()}`;
    const sig = crypto.createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
    return {
      postData: { contents: JSON.stringify({ action, payload, actorEmail, ts, nonce, sig }) }
    };
  };

  // 1. Bad signature rejected
  const badRes = JSON.parse(h.api.doPost(signCall('ping', {}, 'alice@example.org', Date.now(), 'wrong-secret')).getContent());
  assert.equal(badRes.ok, false);
  assert.match(badRes.error, /SNP-BRIDGE-AUTH/);

  // 2. Expired timestamp (>5 min) rejected
  const oldRes = JSON.parse(h.api.doPost(signCall('ping', {}, 'alice@example.org', Date.now() - 400000)).getContent());
  assert.equal(oldRes.ok, false);
  assert.match(oldRes.error, /expired/i);

  // 3. Employee blocked from admin healthCheck via bridge
  const empAdminRes = JSON.parse(h.api.doPost(signCall('healthCheck', {}, 'alice@example.org')).getContent());
  assert.equal(empAdminRes.ok, false);
  assert.match(empAdminRes.error, /Administrator/i);

  // 4. Valid signed createRecord writes idempotently via zero-overwrite engine
  const recPayload = {
    record: {
      clientRequestId: 'MOB-BRG-001',
      expenseDate: '2026-12-03',
      expenseType: 'Intracity Travel',
      location: 'BLR',
      expenseDetails: 'Bus ticket from bridge',
      enteredAmount: 180
    }
  };
  const r1 = JSON.parse(h.api.doPost(signCall('createRecord', recPayload, 'alice@example.org')).getContent());
  assert.equal(r1.ok, true, r1.error);
  const r2 = JSON.parse(h.api.doPost(signCall('createRecord', recPayload, 'alice@example.org')).getContent());
  assert.equal(r2.ok, true, r2.error);
  assert.equal(r1.data.reimbursementId, r2.data.reimbursementId);

  // 5. Replayed nonce & unknown bridge action rejected; Drive ID parser strips trailing punctuation
  const pingSigned = signCall('ping', {}, 'alice@example.org');
  const ping1 = JSON.parse(h.api.doPost(pingSigned).getContent());
  assert.equal(ping1.ok, true);
  const pingReplay = JSON.parse(h.api.doPost(pingSigned).getContent());
  assert.equal(pingReplay.ok, false);
  assert.match(pingReplay.error, /Replayed bridge nonce/i);

  const badAction = JSON.parse(h.api.doPost(signCall('dropDatabase', {}, 'alice@example.org')).getContent());
  assert.equal(badAction.ok, false);
  assert.match(badAction.error, /Unsupported bridge action/i);

  assert.equal(h.api.extractDriveId_('MOCK_DIRTY_FOLDER_ID_SAMPLE_123)'), 'MOCK_DIRTY_FOLDER_ID_SAMPLE_123');
});

test('48. Admin batched config save verifies read-back, invalidates cache post-write, and returns structured lock timeout', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const res = h.api.adminSavePolicyBundle({
    config: { MAX_FILE_MB: '10', MISMATCH_REQUIRE_EXPLICIT_CONFIRM: 'TRUE', OCR_CONFIDENCE_THRESHOLD: '0.70' },
    integrations: { ocr_provider_name: 'MANUAL' },
    environment: { maintenance_mode: 'FALSE' }
  });
  assert.equal(res.ok, true);
  assert.ok(res.requestId);

  // Simulate Google Sheets returning native boolean/float primitives on read-back
  const cfgSheet = h.mainSs.getSheetByName('SnapNPay_Config');
  const cfgVals = cfgSheet.getRange(2, 1, cfgSheet.getLastRow() - 1, 2).getValues();
  const confirmIdx = cfgVals.findIndex(r => r[0] === 'MISMATCH_REQUIRE_EXPLICIT_CONFIRM');
  assert.ok(confirmIdx >= 0);
  cfgSheet.getRange(confirmIdx + 2, 2).setValue(true);

  const unchangedRes = h.api.adminSavePolicyBundle({ config: { MAX_FILE_MB: '10', MISMATCH_REQUIRE_EXPLICIT_CONFIRM: 'TRUE' } });
  assert.equal(unchangedRes.ok, true);
  assert.equal(unchangedRes.unchanged, true);
  assert.equal(h.api.configValuesMatch_(true, 'TRUE'), true);
  assert.equal(h.api.configValuesMatch_(0.7, '0.70'), true);
  assert.equal(h.api.configValuesMatch_(false, 'TRUE'), false);

  const lockErr = h.api.formatStructuredLockError_('saveConfigSections', 'REQ-TEST', 'Lock busy');
  assert.ok(lockErr instanceof Error);
  assert.match(lockErr.message, /SNP-CONFIG-LOCK-TIMEOUT/);
  assert.equal(lockErr.structured.errorCode, 'SNP-CONFIG-LOCK-TIMEOUT');
  assert.equal(lockErr.structured.retryable, true);
  assert.equal(lockErr.structured.requestId, 'REQ-TEST');

  h.state.lockShouldFail = true;
  try {
    assert.equal(h.api.appendNote_({ message: 'Best-effort note while lock busy' }, h.mainSs), false);
    assert.throws(
      () => h.api.adminSavePolicyBundle({ config: { MAX_FILE_MB: '12' } }),
      /SNP-CONFIG-LOCK-TIMEOUT/
    );
  } finally {
    h.state.lockShouldFail = false;
  }
});

test('49. Drive upload verification produces canonical https://drive.google.com/open?id= URL and rejects inaccessible IDs', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const sub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-DRV-CANON-1' }));
  assert.equal(sub.ok, true);
  assert.match(sub.billUrls[0], /^https:\/\/drive\.google\.com\/open\?id=/);

  const reg = h.api.findRegistryById_(sub.reimbursementId, h.mainSs);
  assert.equal(reg.driveUrl, sub.billUrls[0]);

  assert.throws(
    () => h.api.verifyUploadedDriveFile_('MISSING_FILE_ID', 'test.pdf', 'FOLDER_ALICE'),
    /SNP-DRIVE-VERIFY-001/
  );
});

test('50. Comments (optional) writes both text and clickable rich-text attachment link in Sheet', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const sub = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-COMMENT-ATTACH-1',
    comments: 'Paid via UPI at counter',
    gpayProof: { name: 'upi.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL }
  }));
  assert.equal(sub.ok, true);
  assert.match(sub.gpayUrl, /^https:\/\/drive\.google\.com\/open\?id=/);

  const aliceSheet = h.mainSs.getSheetByName('Alice');
  const headers = aliceSheet.getRange(2, 1, 1, 12).getValues()[0];
  const commentsCol = headers.indexOf('Comments') + 1;
  const billsCol = headers.indexOf('Bills') + 1;

  const commentCell = aliceSheet.getRange(sub.targetRow, commentsCol);
  const commentText = String(commentCell.getValue());
  const commentNote = String(commentCell.getNote());
  assert.equal(commentText, 'Paid via UPI at counter');
  assert.ok(commentNote.includes(sub.reimbursementId), 'Cell note must retain system Reimbursement ID');
  assert.ok(commentNote.includes('Payment Proof: ' + sub.gpayUrl), 'Cell note must carry attachment URL');

  const billRich = aliceSheet.getRange(sub.targetRow, billsCol).getRichTextValue();
  assert.ok(billRich, 'Bills cell should store clickable RichTextValue');
  assert.equal(billRich.getLinkUrl(), sub.billUrls[0]);
});

test('51. Organization branding accepts safe uploaded PNG/SVG data URIs and rejects unsafe URLs', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const okPng = h.api.adminSaveBrandingBundle({
    organization_name: 'Guardians of Dreams',
    organization_logo: VALID_PNG_DATAURL
  });
  assert.equal(okPng.ok, true);

  const badJs = h.api.adminSaveBrandingBundle({
    organization_logo: 'javascript:alert(1)'
  });
  assert.equal(badJs.ok, false);
  assert.ok(badJs.errors.some(e => e.field === 'organization_logo'));
});

test('52. Branded HTML email includes organization colors, godreams.org link, Sheet/Drive/Bill links, and escapes HTML', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const prevCount = h.sentEmails.length;
  const sub = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-HTML-EMAIL-1',
    comments: 'Lunch <script>alert(1)</script>',
    gpayProof: { name: 'gpay.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL }
  }));
  assert.equal(sub.ok, true);
  assert.match(sub.sheetUrl, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/MOCK_SS_ID\/edit#range=A\d+$/);
  const mySubs = h.api.getMyReimbursements(1, 20, {});
  assert.equal(mySubs.items[0].sheetUrl, sub.sheetUrl);
  assert.ok(h.sentEmails.length > prevCount);

  const lastEmail = h.sentEmails[h.sentEmails.length - 1];
  assert.ok(lastEmail.htmlBody, 'Email should include branded htmlBody');
  assert.match(lastEmail.htmlBody, /#142847/);
  assert.match(lastEmail.htmlBody, /Guardians of Dreams/);
  assert.match(lastEmail.htmlBody, /https:\/\/godreams\.org\//);
  assert.match(lastEmail.htmlBody, /https:\/\/docs\.google\.com\/spreadsheets\/d\/MOCK_SS_ID/);
  assert.match(lastEmail.htmlBody, /https:\/\/drive\.google\.com\/drive\/folders\/FOLDER_ALICE/);
  assert.match(lastEmail.htmlBody, /View Uploaded Bill/);
  assert.match(lastEmail.htmlBody, /View Comment Attachment/);
  assert.equal(lastEmail.htmlBody.includes('<script>alert(1)</script>'), false);
});

test('53. Retry/submit skips blank row 4 occupied in Registry without SNP-REGISTRY-ROW-DUPLICATE and verifies multi-run comment links', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  // Seed Registry with Row 4 assigned to an earlier reimbursement while Alice sheet Row 4 is blank
  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  const existingRow = new Array(33).fill('');
  existingRow[0] = 'RNP-20261202-B764BB7C';
  existingRow[2] = 'alice@example.org';
  existingRow[4] = 'Alice';
  existingRow[23] = 'SYNCED';
  existingRow[31] = 4;
  regSh.appendRow(existingRow);

  const sub = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-SKIP-REG-ROW4',
    comments: 'Paid via UPI',
    gpayProof: { name: 'gpay.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATAURL }
  }));
  assert.equal(sub.ok, true);
  assert.equal(sub.targetRow, 5, 'Should advance from blank row 4 to row 5 when Registry already owns row 4');

  const aliceSh = h.mainSs.getSheetByName('Alice');
  const headers = aliceSh.getRange(2, 1, 1, 12).getValues()[0];
  const commentsCol = headers.indexOf('Comments') + 1;
  const billsCol = headers.indexOf('Bills') + 1;
  const commentCell = aliceSh.getRange(5, commentsCol);
  assert.equal(String(commentCell.getValue()), 'Paid via UPI');
  const commentNote = String(commentCell.getNote());
  assert.ok(commentNote.includes(sub.reimbursementId), 'Row note must record Reimbursement ID');
  assert.ok(commentNote.includes(sub.gpayUrl), 'Row note must record attachment URL');
  const billRich = aliceSh.getRange(5, billsCol).getRichTextValue();
  assert.ok(billRich, 'Bills cell must retain clickable RichTextValue');
  assert.ok(billRich.getLinkUrl() === sub.billUrls[0] || billRich.getRuns().some(r => r.getLinkUrl() === sub.billUrls[0]));
});

test('54. Duplicate verification detects Web-vs-Excel conflicts, fixes displaced row safely, and emails detailed failure alerts to Employee & Admin', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  // 1) Normal first sync lands on next blank row (Row 5 on seeded Alice sheet) in both Registry & Excel
  const first = h.api.submitReimbursement(validPayload({
    clientRequestId: 'REQ-DUP-FIRST',
    comments: 'First entry'
  }));
  assert.equal(first.ok, true);
  const sharedRow = first.targetRow;
  assert.equal(sharedRow, 5);

  // 2) Inject legacy duplicate row in Registry also pointing to Alice same row (in Web, missing from Excel)
  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  const dupRec = new Array(33).fill('');
  dupRec[0] = 'RNP-20261202-F9F3F456';
  dupRec[1] = 'REQ-DUP-SECOND';
  dupRec[2] = 'alice@example.org';
  dupRec[3] = 'Alice';
  dupRec[4] = 'Alice';
  dupRec[5] = 'FILE_DUP_2';
  dupRec[6] = 'https://drive.google.com/open?id=FILE_DUP_2';
  dupRec[9] = '2026-12-02';
  dupRec[10] = 'Food Allowance';
  dupRec[11] = 'BLR';
  dupRec[14] = 'Displaced lunch';
  dupRec[15] = 'CAP';
  dupRec[16] = 1000;
  dupRec[19] = 'PENDING';
  dupRec[22] = 'Lunch note';
  dupRec[23] = 'SYNCED';
  dupRec[28] = 'DEV';
  dupRec[31] = sharedRow;
  regSh.appendRow(dupRec);

  // User bootstrap & My Submissions expose Sheet/Drive URLs and duplicate warning
  const boot = h.api.getAppBootstrap();
  assert.match(boot.user.sheetUrl, /docs\.google\.com\/spreadsheets\/d\/MOCK_SS_ID\/edit/);
  assert.match(boot.user.driveFolderUrl, /drive\.google\.com\/drive\/folders\/FOLDER_ALICE/);
  const mySubs = h.api.getMyReimbursements(1, 20, {});
  const flaggedMine = mySubs.items.find(x => x.reimbursementId === 'RNP-20261202-F9F3F456');
  assert.equal(flaggedMine.duplicateRowConflict, true);
  assert.ok(flaggedMine.duplicateIds.includes(first.reimbursementId));

  // Admin verify + getReimbursements identify keeper vs missing-in-Excel row and expose Excel/Drive links
  h.setActiveUser('admin@example.org');
  const verifiedBefore = h.api.adminVerifyRegistryDuplicates();
  assert.equal(verifiedBefore.ok, false);
  assert.equal(verifiedBefore.duplicates.length, 1);
  assert.equal(verifiedBefore.duplicates[0].keeperId, first.reimbursementId);
  assert.deepEqual(Array.from(verifiedBefore.duplicates[0].displacedIds), ['RNP-20261202-F9F3F456']);

  const adminView = h.api.getReimbursements(1, 25, {});
  assert.match(adminView.links.spreadsheetUrl, /MOCK_SS_ID/);
  assert.match(adminView.links.rootDriveUrl, /ROOT_FOLDER_ID/);
  const itemKeeper = adminView.items.find(x => x.reimbursementId === first.reimbursementId);
  const itemDisplaced = adminView.items.find(x => x.reimbursementId === 'RNP-20261202-F9F3F456');
  assert.equal(itemKeeper.inSheetStatus, 'ON_SHEET');
  assert.equal(itemDisplaced.inSheetStatus, 'DUPLICATE_NOT_IN_ROW');
  assert.match(itemDisplaced.driveFolderUrl, /FOLDER_ALICE/);

  // Fix & re-sync displaced entry to next blank row (Row 6) without touching sharedRow
  const fixed = h.api.adminFixRegistryDuplicatesAndResync();
  assert.equal(fixed.ok, true);
  assert.equal(fixed.detachedCount, 1);
  assert.equal(fixed.reSyncedCount, 1);
  assert.equal(fixed.reSynced[0].oldRow, sharedRow);
  assert.equal(fixed.reSynced[0].newRow, sharedRow + 1);
  assert.equal(fixed.verificationAfter.ok, true);

  const aliceSh = h.mainSs.getSheetByName('Alice');
  const commentsCol = aliceSh.getRange(2, 1, 1, 12).getValues()[0].indexOf('Comments') + 1;
  assert.ok(String(aliceSh.getRange(sharedRow, commentsCol).getNote()).includes(first.reimbursementId));
  assert.ok(String(aliceSh.getRange(sharedRow + 1, commentsCol).getNote()).includes('RNP-20261202-F9F3F456'));

  // 3) Failure email sends detailed error + Sheet/Drive links to BOTH Employee and Admin/Failure recipients
  h.setActiveUser('alice@example.org');
  const beforeFailEmails = h.sentEmails.length;
  aliceSh.throwOnWrite = true;
  assert.throws(() => h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-FAIL-DETAIL-EMAIL' })));
  aliceSh.throwOnWrite = false;
  assert.ok(h.sentEmails.length > beforeFailEmails);
  const failMail = h.sentEmails[h.sentEmails.length - 1];
  assert.ok(failMail.to.includes('alice@example.org'), 'Employee should receive failure details email');
  assert.match(failMail.htmlBody, /What Happened \(Error Details\)/);
  assert.match(failMail.htmlBody, /How to Fix/);
  assert.match(failMail.htmlBody, /Open Google Sheet/);
  assert.match(failMail.htmlBody, /Open Drive Folder/);
});

test('55. adminAutoFixSubmissionIssue fixes duplicate Row mapping and retries failed submission in one call, and submitReimbursement returns instant submissionItem', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');

  const first = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-AUTOFIX-1', comments: 'Food today' }));
  assert.equal(first.ok, true);
  assert.ok(first.submissionItem && first.submissionItem.reimbursementId === first.reimbursementId);
  assert.equal(first.submissionItem.targetRow, first.targetRow);

  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  const dupRow = new Array(33).fill('');
  dupRow[0] = 'RNP-20261202-DUP999';
  dupRow[1] = 'REQ-AUTOFIX-DUP';
  dupRow[2] = 'alice@example.org';
  dupRow[3] = 'Alice';
  dupRow[4] = 'Alice';
  dupRow[5] = 'FILE_DUP_999';
  dupRow[6] = 'https://drive.google.com/open?id=FILE_DUP_999';
  dupRow[9] = '2026-12-02';
  dupRow[10] = 'Food Allowance';
  dupRow[11] = 'BLR';
  dupRow[14] = 'Food';
  dupRow[15] = 'CAP';
  dupRow[16] = 1000;
  dupRow[19] = 'PENDING';
  dupRow[23] = 'SYNCED';
  dupRow[31] = first.targetRow;
  regSh.appendRow(dupRow);

  const failedRow = new Array(33).fill('');
  failedRow[0] = 'RNP-20261204-FAIL1';
  failedRow[1] = 'REQ-AUTOFIX-FAIL';
  failedRow[2] = 'alice@example.org';
  failedRow[3] = 'Alice';
  failedRow[4] = 'Alice';
  failedRow[5] = 'FILE_FAIL_1';
  failedRow[6] = 'https://drive.google.com/open?id=FILE_FAIL_1';
  failedRow[9] = '2026-12-04';
  failedRow[10] = 'Food Allowance';
  failedRow[11] = 'BLR';
  failedRow[14] = 'food';
  failedRow[15] = 'CAP';
  failedRow[16] = 100;
  failedRow[19] = 'PENDING';
  failedRow[23] = 'FAILED_RETRYABLE';
  failedRow[24] = 'SUBMISSION_ERROR';
  failedRow[25] = 'SNP-REGISTRY-ROW-DUPLICATE';
  regSh.appendRow(failedRow);

  h.setActiveUser('admin@example.org');
  const autoRes = h.api.adminAutoFixSubmissionIssue('RNP-20261204-FAIL1');
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.fixResult.reSyncedCount, 1);
  assert.equal(autoRes.retried.length, 1);
  assert.equal(autoRes.retried[0].reimbursementId, 'RNP-20261204-FAIL1');
  assert.equal(autoRes.retried[0].status, 'SYNCED');
  assert.equal(h.api.verifyRegistryAgainstSheets(h.mainSs).ok, true);
});

test('56. Admin AI controls support free Gemini API key (masked), async adminRunAiCheck under MANUAL mode, and safe annual Registry archival', () => {
  const h = setupStandardEnvironment();
  h.state.ocrHandler = (url) => {
    assert.match(String(url), /generativelanguage\.googleapis\.com/);
    return {
      getResponseCode() { return 200; },
      getContentText() {
        return JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ amount: 450, confidence: 0.96 }) }] } }]
        });
      }
    };
  };

  // Admin saves Gemini API key while keeping OCR_MODE=MANUAL for fast everyday submissions
  h.setActiveUser('admin@example.org');
  const aiSaved = h.api.adminSaveAiOcrSettings({
    ocrMode: 'MANUAL',
    geminiApiKey: 'AIzaTestFakeKey9999'
  });
  assert.equal(aiSaved.ok, true);
  assert.equal(aiSaved.aiOcrStatus.ocrMode, 'MANUAL');
  assert.equal(aiSaved.aiOcrStatus.geminiKeyStatus, 'SET (••••9999)');

  // Never leak plaintext key via getLazyAdminData or getAppBootstrap
  const orgSection = h.api.getLazyAdminData('ORG');
  assert.equal(JSON.stringify(orgSection).includes('AIzaTestFakeKey9999'), false);
  const boot = h.api.getAppBootstrap();
  assert.equal(JSON.stringify(boot).includes('AIzaTestFakeKey9999'), false);

  // Employee submits in fast MANUAL mode (stays PENDING, 0 AI calls)
  h.setActiveUser('alice@example.org');
  const sub = h.api.submitReimbursement(validPayload({ clientRequestId: 'REQ-ASYNC-AI-1', amount: 450 }));
  assert.equal(sub.ok, true);
  assert.equal(sub.amountCheck.status, 'PENDING');

  // Admin runs async AI Check using free Gemini API key
  h.setActiveUser('admin@example.org');
  const aiRes = h.api.adminRunAiCheck(sub.reimbursementId);
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.amountResult.status, 'MATCH');
  assert.equal(aiRes.amountResult.provider, 'GEMINI_FREE');
  assert.equal(aiRes.amountResult.billAmount, 450);

  // Annual archive moves ONLY old SYNCED rows, preserving active/failed rows
  const regSh = h.mainSs.getSheetByName('SnapNPay_Registry');
  const oldSynced = new Array(33).fill('');
  oldSynced[0] = 'RNP-20250501-OLD1';
  oldSynced[2] = 'alice@example.org';
  oldSynced[9] = '2025-05-01';
  oldSynced[23] = 'SYNCED';
  regSh.appendRow(oldSynced);

  const oldFailed = new Array(33).fill('');
  oldFailed[0] = 'RNP-20250501-FAIL1';
  oldFailed[2] = 'alice@example.org';
  oldFailed[9] = '2025-05-01';
  oldFailed[23] = 'FAILED_RETRYABLE';
  regSh.appendRow(oldFailed);

  const preview = h.api.adminPreviewRegistryArchive('2026-04-01');
  assert.equal(preview.eligibleCount, 1);

  const arch = h.api.adminArchiveRegistryRows('2026-04-01');
  assert.equal(arch.ok, true);
  assert.equal(arch.archivedCount, 1);
  assert.ok(h.mainSs.getSheetByName('SnapNPay_Registry_Archive'));
  assert.equal(h.api.findRegistryById_('RNP-20250501-OLD1', h.mainSs), null);
  assert.ok(h.api.findRegistryById_('RNP-20250501-FAIL1', h.mainSs), 'Unsynced rows must never be archived');
});

test('57. Admin Email Designer controls colors, layout, custom footer, preview HTML, and attaches raster logos via Gmail inlineImages CID', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  const saved = h.api.adminSaveEmailDesign({
    email_header_color: '#112233',
    email_button_color: '#225544',
    email_accent_color: '#EE6622',
    email_surface_color: '#FAF7F0',
    email_layout_style: 'BANNER_HEADER',
    email_logo_url: VALID_PNG_DATAURL,
    email_show_logo: 'TRUE',
    email_show_quick_links: 'TRUE',
    email_footer_text: 'Custom Finance Desk Footer'
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.integrations.email_header_color, '#112233');
  assert.equal(saved.integrations.email_layout_style, 'BANNER_HEADER');

  const previewFail = h.api.adminPreviewEmailHtml('SUBMISSION_FAILED');
  assert.match(previewFail, /#112233/);
  assert.match(previewFail, /#225544/);
  assert.match(previewFail, /#EE6622/);
  assert.match(previewFail, /Custom Finance Desk Footer/);
  assert.match(previewFail, /What Happened \(Error Details\)/);
  assert.match(previewFail, /How to Fix/);

  h.api.adminSaveConfigSection('integrations', { admin_notification_emails: 'admin@example.org' });
  const mailCountBefore = h.sentEmails.length;
  const sent = h.api.adminSendTestEmail();
  assert.equal(sent.ok, true);
  assert.equal(h.sentEmails.length, mailCountBefore + 1);
  const lastMail = h.sentEmails[h.sentEmails.length - 1];
  assert.match(lastMail.htmlBody, /src="cid:orgLogo"/, 'Gmail requires cid:orgLogo instead of data: URI');
  assert.ok(lastMail.inlineImages && lastMail.inlineImages.orgLogo, 'MailApp must receive inlineImages.orgLogo Blob');
});

test('58. Admin Error Center adminResolveNotes enforces admin RBAC and supports SINGLE, WARNINGS, and ALL resolution', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('admin@example.org');

  h.api.appendNote_({ severity: 'WARNING', category: 'PERFORMANCE', errorCode: 'SLOW_OPERATION', message: 'Uploading bill took 15000 ms', issueKey: 'WARN_SLOW_1' }, h.mainSs);
  h.api.appendNote_({ severity: 'INFO', category: 'INFO_NOTE', errorCode: 'INFO_1', message: 'Informational check', issueKey: 'INFO_KEY_1' }, h.mainSs);
  h.api.appendNote_({ severity: 'ERROR', category: 'VALIDATION', errorCode: 'SNP-VALID-001', message: 'Invalid folder ID', issueKey: 'ERR_FOLDER_1' }, h.mainSs);
  h.api.appendNote_({ severity: 'CRITICAL', category: 'SYSTEM', errorCode: 'SNP-SYS-001', message: 'Temporary outage', issueKey: 'CRIT_SYS_1' }, h.mainSs);

  // Non-admin must be blocked
  h.setActiveUser('alice@example.org');
  assert.throws(() => h.api.adminResolveNotes({ mode: 'ALL' }), /Administrator authorization is required/i);

  // Admin resolves warnings + non-error info notices only, keeping ERROR and CRITICAL open
  h.setActiveUser('admin@example.org');
  const warnRes = h.api.adminResolveNotes({ mode: 'WARNINGS' });
  assert.equal(warnRes.ok, true);
  assert.equal(warnRes.resolvedCount, 2);
  assert.equal(warnRes.notes.summary.warnings, 0);
  assert.equal(warnRes.notes.summary.errors, 1);
  assert.equal(warnRes.notes.summary.critical, 1);
  assert.equal(warnRes.notes.summary.open, 2);

  // Resolve single ERROR item by issueKey
  const singleRes = h.api.adminResolveNotes({ mode: 'SINGLE', issueKey: 'ERR_FOLDER_1' });
  assert.equal(singleRes.ok, true);
  assert.equal(singleRes.resolvedCount, 1);
  assert.equal(singleRes.notes.summary.errors, 0);
  assert.equal(singleRes.notes.summary.critical, 1);
  assert.equal(singleRes.notes.summary.open, 1);

  // Clear remaining open CRITICAL item with ALL
  const allRes = h.api.adminResolveNotes({ mode: 'ALL' });
  assert.equal(allRes.ok, true);
  assert.equal(allRes.resolvedCount, 1);
  assert.equal(allRes.notes.summary.open, 0);
  assert.equal(allRes.notes.summary.resolved, 4);
});

test('59. Bridge storeDocument returns driveFileId/fileSize, records include userId, headless admin healthCheck works, and dropdown mutations clear cache', () => {
  const crypto = require('crypto');
  const h = setupStandardEnvironment();
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-59');

  const signCall = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'nonce-' + Math.random().toString(36).slice(2);
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${String(actorEmail || '').toLowerCase()}`;
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-59').update(canonical, 'utf8').digest('hex');
    return { postData: { contents: JSON.stringify({ action, payload, actorEmail, ts, nonce, sig }) } };
  };

  // Simulate anonymous Web App doPost where Session.getActiveUser() returns ''
  h.setActiveUser('');

  // 1. storeDocument strips optional data: prefix and returns real driveFileId + fileSize
  const b64 = VALID_PNG_DATAURL.split(',')[1];
  const docRes = JSON.parse(h.api.doPost(signCall('storeDocument', {
    file: {
      recordId: 'RNP-TMP-1',
      originalFilename: 'receipt.png',
      mimeType: 'image/png',
      base64Content: b64,
      kind: 'BILL'
    }
  }, 'alice@example.org')).getContent());
  assert.equal(docRes.ok, true, docRes.error);
  assert.ok(docRes.data.driveFileId, 'driveFileId must be mapped from uploaded.id');
  assert.ok(docRes.data.driveUrl.includes(docRes.data.driveFileId));
  assert.ok(docRes.data.fileSize > 0, 'fileSize must be populated');

  // 2. createRecord validates & returns userId + targetRow; getRecord returns userId
  const recRes = JSON.parse(h.api.doPost(signCall('createRecord', {
    record: {
      clientRequestId: 'REQ-BRG-59',
      expenseDate: '2026-12-03',
      expenseType: 'Food Allowance',
      location: 'BLR',
      expenseDetails: 'Team lunch',
      enteredAmount: 220,
      driveFileId: docRes.data.driveFileId,
      driveUrl: docRes.data.driveUrl
    }
  }, 'alice@example.org')).getContent());
  assert.equal(recRes.ok, true, recRes.error);
  assert.equal(recRes.data.userId, 'alice@example.org');
  assert.ok(Number(recRes.data.targetRow) >= 4);

  const got = JSON.parse(h.api.doPost(signCall('getRecord', { reimbursementId: recRes.data.reimbursementId }, 'alice@example.org')).getContent());
  assert.equal(got.ok, true, got.error);
  assert.equal(got.data.userId, 'alice@example.org');

  // 3. Headless admin healthCheck + fixDuplicates work without Session.getActiveUser()
  const hRes = JSON.parse(h.api.doPost(signCall('healthCheck', {}, 'admin@example.org')).getContent());
  assert.equal(hRes.ok, true, hRes.error);
  assert.ok(Array.isArray(hRes.data.categories));

  const fixRes = JSON.parse(h.api.doPost(signCall('fixDuplicates', {}, 'admin@example.org')).getContent());
  assert.equal(fixRes.ok, true, fixRes.error);

  // 4. Bridge upsertDropdown invalidates CACHE_KEYS_.LISTS immediately
  const beforeLists = h.api.getLists(h.mainSs);
  assert.equal((beforeLists.lists['Location'] || []).includes('COK-TEST'), false);
  const upRes = JSON.parse(h.api.doPost(signCall('upsertDropdown', {
    item: { field: 'Location', value: 'COK-TEST', displayLabel: 'Kochi Test', active: true }
  }, 'admin@example.org')).getContent());
  assert.equal(upRes.ok, true, upRes.error);
  const afterLists = h.api.getLists(h.mainSs);
  assert.equal((afterLists.lists['Location'] || []).includes('COK-TEST'), true);

  // 5. Bridge sendPasswordResetEmail validates https resetUrl & sends branded HTML email
  const badReset = JSON.parse(h.api.doPost(signCall('sendPasswordResetEmail', {
    email: 'alice@example.org',
    resetUrl: 'http://insecure.example.org/reset'
  }, 'admin@example.org')).getContent());
  assert.equal(badReset.ok, false);

  const okReset = JSON.parse(h.api.doPost(signCall('sendPasswordResetEmail', {
    email: 'alice@example.org',
    name: 'Alice',
    resetUrl: 'https://snapnpay-30e78.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=TEST'
  }, 'admin@example.org')).getContent());
  assert.equal(okReset.ok, true, okReset.error);
});

test('60. Bridge AI Operations tools enforce Admin RBAC, workbook read-back, trace, and SAFE_WRITE_BLOCKED formula guard', () => {
  const crypto = require('crypto');
  const h = setupStandardEnvironment();
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-60');
  h.setActiveUser('');

  const signCall = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'ai-' + Math.random().toString(36).slice(2);
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${String(actorEmail || '').toLowerCase()}`;
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-60').update(canonical, 'utf8').digest('hex');
    return { postData: { contents: JSON.stringify({ action, payload, actorEmail, ts, nonce, sig }) } };
  };

  // Non-admin blocked from AI workbook inspect
  const empAttempt = JSON.parse(h.api.doPost(signCall('aiInspectWorkbook', {}, 'alice@example.org')).getContent());
  assert.equal(empAttempt.ok, false);
  assert.match(empAttempt.error, /SNP-AUTH-005|Admin/i);

  // Admin workbook inspect works cleanly without disclosing secrets
  const wbRes = JSON.parse(h.api.doPost(signCall('aiInspectWorkbook', {}, 'admin@example.org')).getContent());
  assert.equal(wbRes.ok, true, wbRes.error);
  assert.ok(wbRes.data.sheetCount >= 1);

  const scriptRes = JSON.parse(h.api.doPost(signCall('aiInspectScript', {}, 'admin@example.org')).getContent());
  assert.equal(scriptRes.ok, true, scriptRes.error);
  assert.doesNotMatch(JSON.stringify(scriptRes.data), /bridge-test-secret-60/);

  // SAFE_WRITE_BLOCKED protects summary/formula rows (< 4) and formula cells
  const blockedSummary = JSON.parse(h.api.doPost(signCall('aiAdminCellPatch', {
    sheetName: 'Alice',
    targetRow: 3,
    columnHeader: 'Amount',
    newValue: '9999'
  }, 'admin@example.org')).getContent());
  assert.equal(blockedSummary.ok, false);
  assert.match(blockedSummary.error, /SAFE_WRITE_BLOCKED/);

  // AI Vault ciphertext persistence works via ScriptProperties
  const putRes = JSON.parse(h.api.doPost(signCall('aiOpsStatePut', {
    state: { testCipher: 'enc_v1_blob' }
  }, 'admin@example.org')).getContent());
  assert.equal(putRes.ok, true, putRes.error);
  const getRes = JSON.parse(h.api.doPost(signCall('aiOpsStateGet', {}, 'admin@example.org')).getContent());
  assert.equal(getRes.ok, true, getRes.error);
  assert.equal(getRes.data.state.testCipher, 'enc_v1_blob');
});

test('Test 61: Excel row deletion sync removes deleted claims, heals shifted rows, and extracts commentUrl', () => {
  const crypto = require('node:crypto');
  const h = setupStandardEnvironment();
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-61');
  h.setActiveUser('');

  const signCall = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'del-' + Math.random().toString(36).slice(2);
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${String(actorEmail || '').toLowerCase()}`;
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-61').update(canonical, 'utf8').digest('hex');
    return { postData: { contents: JSON.stringify({ action, payload, actorEmail, ts, nonce, sig }) } };
  };

  // Upload two sample bills for alice@example.org
  const up1 = JSON.parse(h.api.doPost(signCall('storeDocument', {
    file: { originalFilename: 'bill1.jpg', mimeType: 'image/jpeg', base64Content: VALID_JPEG_DATAURL, kind: 'BILL' }
  }, 'alice@example.org')).getContent());
  assert.equal(up1.ok, true, up1.error);

  const up2 = JSON.parse(h.api.doPost(signCall('storeDocument', {
    file: { originalFilename: 'bill2.jpg', mimeType: 'image/jpeg', base64Content: VALID_JPEG_DATAURL, kind: 'BILL' }
  }, 'alice@example.org')).getContent());
  assert.equal(up2.ok, true, up2.error);

  const c1 = JSON.parse(h.api.doPost(signCall('createRecord', {
    clientRequestId: 'CLI-DEL-SYNC-1',
    expenseDate: '2026-12-10',
    expenseType: 'Food Allowance',
    location: 'BLR',
    cciName: 'BLR Office',
    modeOfTransport: 'Local',
    expenseDetails: 'Lunch with team',
    projectAdmin: 'CAP',
    enteredAmount: 180,
    driveFileId: up1.data.driveFileId,
    driveUrl: up1.data.driveUrl,
    comments: 'team meal',
    commentUrl: 'https://drive.google.com/open?id=1Xp29TcCmHwUpJecZx67p5NRVeQ7Z7F9w'
  }, 'alice@example.org')).getContent());
  assert.equal(c1.ok, true, c1.error);
  const id1 = c1.data.reimbursementId;
  const row1 = c1.data.targetRow;
  assert.equal(c1.data.commentUrl, 'https://drive.google.com/open?id=1Xp29TcCmHwUpJecZx67p5NRVeQ7Z7F9w');

  const c2 = JSON.parse(h.api.doPost(signCall('createRecord', {
    clientRequestId: 'CLI-DEL-SYNC-2',
    expenseDate: '2026-12-11',
    expenseType: 'Accommodation',
    location: 'HYD',
    cciName: 'BLR Office',
    modeOfTransport: 'App-based',
    expenseDetails: 'Hotel stay',
    projectAdmin: 'CAP',
    enteredAmount: 560,
    driveFileId: up2.data.driveFileId,
    driveUrl: up2.data.driveUrl,
    comments: 'stay note'
  }, 'alice@example.org')).getContent());
  assert.equal(c2.ok, true, c2.error);
  const id2 = c2.data.reimbursementId;
  const row2 = c2.data.targetRow;
  assert.equal(row2, row1 + 1);

  // Move Registry UpdatedAt back 60s so Excel sync grace window is active
  const ss = h.api.getMainSpreadsheet_();
  const regSh = ss.getSheetByName('SnapNPay_Registry');
  const regHeaders = regSh.getRange(1, 1, 1, regSh.getLastColumn()).getValues()[0];
  const updatedCol = regHeaders.indexOf('UpdatedAt') + 1;
  const idCol = regHeaders.indexOf('ReimbursementId') + 1;
  const oldIso = new Date(Date.now() - 60000).toISOString();
  for (let r = 2; r <= regSh.getLastRow(); r++) {
    const rid = String(regSh.getRange(r, idCol).getValue() || '');
    if (rid === id1 || rid === id2) regSh.getRange(r, updatedCol).setValue(oldIso);
  }

  // Delete row1 from Alice's Sheet tab & shift row2 up into row1 slot (simulating Sheet "Delete Row")
  const empSh = h.api.findSheetByNameCompat_(ss, 'Alice');
  const empLastCol = empSh.getLastColumn();
  const row2Vals = empSh.getRange(row2, 1, 1, empLastCol).getValues()[0];
  const row2Notes = empSh.getRange(row2, 1, 1, empLastCol).getNotes()[0];
  empSh.getRange(row1, 1, 1, empLastCol).setValues([row2Vals]);
  for (let c = 0; c < empLastCol; c++) {
    empSh.getRange(row1, c + 1).setNote(row2Notes[c] || '');
    empSh.getRange(row2, c + 1).setNote('');
  }
  empSh.getRange(row2, 1, 1, empLastCol).clearContent();

  // listRecords should automatically hide deleted id1, mark Registry DELETED_IN_SHEET, and heal id2 -> row1
  const listRes = JSON.parse(h.api.doPost(signCall('listRecords', {}, 'alice@example.org')).getContent());
  assert.equal(listRes.ok, true, listRes.error);
  const items = listRes.data.items;
  assert.equal(items.some((x) => x.reimbursementId === id1), false);
  const kept = items.find((x) => x.reimbursementId === id2);
  assert.ok(kept, 'Shifted second claim must still remain active');
  assert.equal(kept.targetRow, row1, 'Shifted claim targetRow must self-heal from row2 to row1');

  const regArchived = h.api.findRegistryById_(id1, ss);
  assert.equal(regArchived.status, 'DELETED_IN_SHEET');

  // Non-admin user cannot preview a Drive file they do not own
  const deniedPreview = JSON.parse(h.api.doPost(signCall('getDriveFilePreview', {
    fileId: up1.data.driveFileId
  }, 'bob@example.org')).getContent());
  assert.equal(deniedPreview.ok, false);
  assert.match(deniedPreview.error, /SNP-AUTH-006/);
});

test('Test 62: admin deletion removes the exact claim, all linked files, and heals shifted row mappings', () => {
  const crypto = require('node:crypto');
  const h = setupStandardEnvironment();
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-62');
  h.setActiveUser('');

  const signCall = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'admin-del-' + Math.random().toString(36).slice(2);
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${String(actorEmail || '').toLowerCase()}`;
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-62').update(canonical, 'utf8').digest('hex');
    return { postData: { contents: JSON.stringify({ action, payload, actorEmail, ts, nonce, sig }) } };
  };

  h.setActiveUser('alice@example.org');
  const first = h.api.submitReimbursement(validPayload({
    clientRequestId: 'CLI-ADMIN-DELETE-1',
    files: [
      { name: 'first.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
      { name: 'second.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }
    ]
  }));
  const second = h.api.submitReimbursement(validPayload({
    clientRequestId: 'CLI-ADMIN-DELETE-2',
    files: [{ name: 'keep.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }]
  }));
  assert.equal(first.ok, true, first.error);
  assert.equal(second.ok, true, second.error);

  const ss = h.mainSs;
  const firstRecord = h.api.findRegistryById_(first.reimbursementId, ss);
  const secondRecord = h.api.findRegistryById_(second.reimbursementId, ss);
  const alice = h.api.getUserRecordByEmail_('alice@example.org', ss);
  const runtime = h.api.getRuntimeSettings_(ss);
  const gpay = h.api.uploadSubmissionFile_(alice, first.reimbursementId, {
    name: 'payment.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL
  }, 'GPAY', runtime);
  const comment = h.api.uploadSubmissionFile_(alice, first.reimbursementId, {
    name: 'note.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL
  }, 'COMMENT', runtime);
  const unrelated = h.api.uploadSubmissionFile_(alice, 'UNRELATED-REQUEST', {
    name: 'other.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL
  }, 'BILL', runtime);
  h.api.updateRegistryById_(first.reimbursementId, {
    GPayFileId: gpay.id,
    GPayURL: gpay.url,
    CommentFileId: comment.id,
    CommentURL: comment.url,
    Comments: '[Photo: ' + comment.url + ']'
  }, ss);

  const denied = JSON.parse(h.api.doPost(signCall('deleteRecord', {
    reimbursementId: first.reimbursementId
  }, 'alice@example.org')).getContent());
  assert.equal(denied.ok, false);
  assert.match(denied.error, /Admin|SNP-AUTH-005/i);

  const deleted = JSON.parse(h.api.doPost(signCall('deleteRecord', {
    reimbursementId: first.reimbursementId
  }, 'admin@example.org')).getContent());
  assert.equal(deleted.ok, true, deleted.error);
  assert.equal(deleted.data.ok, true);

  const firstIds = [
    ...String(firstRecord.driveFileId).split(/[\s,]+/).filter(Boolean),
    gpay.id,
    comment.id
  ];
  firstIds.forEach((fileId) => {
    assert.equal(h.uploadedFiles.find((file) => file.id === fileId).isTrashed(), true, fileId);
  });
  assert.equal(h.uploadedFiles.find((file) => file.id === unrelated.id).isTrashed(), false);
  assert.equal(h.api.findRegistryById_(first.reimbursementId, ss).status, 'DELETED_BY_ADMIN');
  assert.equal(h.api.findRegistryById_(first.reimbursementId, ss).email, '');
  assert.equal(h.api.findRegistryById_(first.reimbursementId, ss).commentFileId, '');
  assert.equal(h.api.findRegistryById_(second.reimbursementId, ss).targetRow, firstRecord.targetRow);
  assert.equal(h.api.findSheetByNameCompat_(ss, 'Alice').getLastRow(), firstRecord.targetRow);
});

test('Test 63: failed Drive cleanup is reported and deletion can be retried safely', () => {
  const h = setupStandardEnvironment();
  h.setActiveUser('alice@example.org');
  const submitted = h.api.submitReimbursement(validPayload({
    clientRequestId: 'CLI-ADMIN-DELETE-RETRY'
  }));
  assert.equal(submitted.ok, true, submitted.error);

  const record = h.api.findRegistryById_(submitted.reimbursementId, h.mainSs);
  const fileId = String(record.driveFileId).split(/[\s,]+/)[0];
  const file = h.uploadedFiles.find((item) => item.id === fileId);
  file.throwOnTrash = true;
  assert.throws(
    () => h.api.adminDeleteReimbursement_('admin@example.org', submitted.reimbursementId, h.mainSs),
    /SNP-DELETE-DRIVE-001/
  );
  assert.equal(h.api.findRegistryById_(submitted.reimbursementId, h.mainSs).status, 'DELETE_FAILED');
  assert.equal(h.api.findSheetByNameCompat_(h.mainSs, 'Alice').getLastRow() >= record.targetRow, true);
  assert.equal(file.isTrashed(), false);

  file.throwOnTrash = false;
  const retried = h.api.adminDeleteReimbursement_('admin@example.org', submitted.reimbursementId, h.mainSs);
  assert.equal(retried.ok, true);
  assert.equal(file.isTrashed(), true);
  assert.equal(h.api.findRegistryById_(submitted.reimbursementId, h.mainSs).status, 'DELETED_BY_ADMIN');
});

test('Test 64: missing tab copied from New Template clears non-formula sample Row 3 data and replaces template Bills/Comments Drive links', () => {
  const h = setupStandardEnvironment({
    properties: { TEMPLATE_SHEET_NAME: 'New Template' }
  });
  const ss = h.mainSs;
  const aliceTpl = ss.getSheetByName('Alice');
  const tpl = aliceTpl.copyTo(ss);
  tpl.setName('New Template');

  // Put foreign template Bills link (Liya) and Row 3 sample non-formula data + Row 3 summary formula
  const foreignRt = h.api.SpreadsheetApp.newRichTextValue()
    .setText('Bills')
    .setLinkUrl('https://drive.google.com/drive/folders/FOREIGN_LIYA_FOLDER')
    .build();
  tpl.getRange(2, 7).setRichTextValue(foreignRt);
  tpl.getRange(3, 13).setValue('Apr 7, 2026');
  tpl.getRange(3, 14).setValue(8000);
  tpl._setFormula(3, 17, '=SUM(I:I)', 0);

  h.ensureFolder('BILLS_NEW_USER', 'NewUser');
  h.ensureFolder('NOTES_NEW_USER', 'NewUser Notes');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'newuser@example.org',
    name: 'NewUser',
    sheetName: 'NewUser',
    driveFolderId: 'BILLS_NEW_USER',
    notesFolderId: 'NOTES_NEW_USER',
    role: 'EMPLOYEE',
    active: true
  });

  const userRec = h.api.getUserRecordByEmail_('newuser@example.org', ss);
  const res = h.api.ensureEmployeeTabReady_(userRec, h.api.getRuntimeSettings_(ss), ss);
  assert.equal(res.created, true);

  const createdSh = h.api.findSheetByNameCompat_(ss, 'NewUser');
  // Row 3 sample non-formula values cleared while formula preserved
  assert.equal(createdSh.getRange(3, 13).getValue(), '');
  assert.equal(createdSh.getRange(3, 14).getValue(), '');
  assert.equal(createdSh.getRange(3, 17).getFormulas()[0][0], '=SUM(I:I)');
  // Bills & Comments header links point to NewUser's own folders, never Liya's
  assert.match(createdSh.getRange(2, 7).getRichTextValue().getLinkUrl(), /BILLS_NEW_USER/);
  assert.match(createdSh.getRange(2, 10).getRichTextValue().getLinkUrl(), /NOTES_NEW_USER/);
});

test('Test 65: confirmation emails go ONLY to submitting employee (never Admin), and employee edits are blocked after MATCH approval', () => {
  const crypto = require('node:crypto');
  const h = setupStandardEnvironment();
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-65');
  h.setActiveUser('admin@example.org');
  h.api.adminSaveConfigSection('integrations', { admin_notification_emails: 'admin@example.org' });
  const beforeEmails = h.sentEmails.length;

  const signCall = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'test65-' + Math.random().toString(36).slice(2);
    const canonical = `${ts}:${nonce}:${action}:${JSON.stringify(payload || {})}:${String(actorEmail || '').toLowerCase()}`;
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-65').update(canonical, 'utf8').digest('hex');
    return { postData: { contents: JSON.stringify({ action, payload, actorEmail, ts, nonce, sig }) } };
  };

  h.setActiveUser('alice@example.org');
  const submitted = h.api.submitReimbursement(validPayload({ clientRequestId: 'CLI-EMAIL-LOCK-1' }));
  assert.equal(submitted.ok, true, submitted.error);

  const syncEmails = h.sentEmails.slice(beforeEmails).filter(m => /SYNCED|CLI-EMAIL-LOCK-1|RNP-/.test(m.subject));
  assert.ok(syncEmails.length >= 1);
  syncEmails.forEach(m => {
    assert.equal(String(m.to).toLowerCase(), 'alice@example.org');
  });

  // Before approval (PENDING): employee can edit via bridge
  h.setActiveUser('');
  const preEdit = JSON.parse(h.api.doPost(signCall('updateRecord', {
    reimbursementId: submitted.reimbursementId,
    patch: { expenseDetails: 'Updated before approval' }
  }, 'alice@example.org')).getContent());
  assert.equal(preEdit.ok, true, preEdit.error);
  assert.equal(preEdit.data.expenseDetails, 'Updated before approval');

  // Admin approves (amountCheck = MATCH)
  const approveRes = JSON.parse(h.api.doPost(signCall('updateRecord', {
    reimbursementId: submitted.reimbursementId,
    patch: { amountCheck: 'MATCH', status: 'SYNCED' }
  }, 'admin@example.org')).getContent());
  assert.equal(approveRes.ok, true, approveRes.error);

  // After approval: both employee and admin edits to expense content fields must be rejected
  const blockedEdit = JSON.parse(h.api.doPost(signCall('updateRecord', {
    reimbursementId: submitted.reimbursementId,
    patch: { expenseDetails: 'Try edit after approval' }
  }, 'alice@example.org')).getContent());
  assert.equal(blockedEdit.ok, false);
  assert.match(blockedEdit.error, /SNP-RECORD-LOCKED|Approved expenses/i);

  const blockedAdminEdit = JSON.parse(h.api.doPost(signCall('updateRecord', {
    reimbursementId: submitted.reimbursementId,
    patch: { enteredAmount: 999, comments: 'Admin try edit' }
  }, 'admin@example.org')).getContent());
  assert.equal(blockedAdminEdit.ok, false);
  assert.match(blockedAdminEdit.error, /SNP-RECORD-LOCKED|Approved expenses/i);
});

test('Test 66: Saturday Raised-on weekly summary skips empty tabs, sums unclosed rows, and next week writes below Raised-on', () => {
  const h = setupStandardEnvironment();
  const ss = h.mainSs;

  // Alice has historical Row 4 (500) + submits 2 new expenses -> Rows 5 & 6
  h.setActiveUser('alice@example.org');
  const r1 = h.api.submitReimbursement(validPayload({ clientRequestId: 'CLI-SAT-1', amount: 300 }));
  const r2 = h.api.submitReimbursement(validPayload({ clientRequestId: 'CLI-SAT-2', amount: 450 }));
  assert.equal(r1.targetRow, 5);
  assert.equal(r2.targetRow, 6);

  // Friday -> skipped
  const friday = new Date('2026-12-25T12:00:00Z');
  const friRes = h.api.runWeeklySaturdayReimbursementSummary({ spreadsheet: ss, now: friday });
  assert.equal(friRes.skipped, true);

  // Saturday -> writes "Raised on 26/12/2026" and "=SUM(H4:H6)" on Alice (row 7), skips Bob (0 expenses)
  const saturday = new Date('2026-12-26T12:00:00Z');
  const satRes = h.api.runWeeklySaturdayReimbursementSummary({ spreadsheet: ss, now: saturday });
  assert.equal(satRes.ok, true);
  assert.equal(satRes.label, 'Raised on 26/12/2026');
  const aliceResult = satRes.results.find(x => x.sheetName === 'Alice');
  const bobResult = satRes.results.find(x => x.sheetName === 'Bob');
  assert.equal(aliceResult.action, 'RAISED');
  assert.equal(aliceResult.targetRow, 7);
  assert.equal(aliceResult.formula, '=SUM(H4:H6)');
  assert.equal(bobResult.action, 'SKIPPED_NO_EXPENSES');

  const aliceSh = h.api.findSheetByNameCompat_(ss, 'Alice');
  assert.equal(aliceSh.getRange(7, 6).getValue(), 'Raised on 26/12/2026');
  assert.equal(aliceSh.getRange(7, 9).getFormulas()[0][0], '=SUM(H4:H6)');

  // Idempotent if triggered twice on same Saturday
  const satDup = h.api.runWeeklySaturdayReimbursementSummary({ spreadsheet: ss, now: saturday });
  assert.equal(satDup.results.find(x => x.sheetName === 'Alice').action, 'SKIPPED_ALREADY_RAISED');

  // Next week submission MUST go BELOW Row 7 (to Row 8), keeping Row 7 intact above!
  const r3 = h.api.submitReimbursement(validPayload({ clientRequestId: 'CLI-SAT-3', amount: 220 }));
  assert.equal(r3.targetRow, 8);
  assert.equal(aliceSh.getRange(7, 6).getValue(), 'Raised on 26/12/2026');

  // Next Saturday sums ONLY new week row (Row 8) onto Row 9
  const nextSaturday = new Date('2027-01-02T12:00:00Z');
  const sat2Res = h.api.runWeeklySaturdayReimbursementSummary({ spreadsheet: ss, now: nextSaturday });
  const alice2 = sat2Res.results.find(x => x.sheetName === 'Alice');
  assert.equal(alice2.action, 'RAISED');
  assert.equal(alice2.targetRow, 9);
  assert.equal(alice2.formula, '=SUM(H8:H8)');
  assert.equal(aliceSh.getRange(9, 6).getValue(), 'Raised on 02/01/2027');
});

test('Test 67: repair/provision cleans sample Row 3 data & replaces Liya link on empty existing tab while preserving tabs with real data', () => {
  const h = setupStandardEnvironment({
    properties: { TEMPLATE_SHEET_NAME: 'New Template' }
  });
  const ss = h.mainSs;
  const tpl = ss.getSheetByName('Alice').copyTo(ss);
  tpl.setName('New Template');

  // Simulate Vishwajeet tab created earlier from New Template (has Liya link + sample "Apr 7, 2026 | 8000" in Row 3, 0 expenses in Row 4+)
  const vishSh = tpl.copyTo(ss);
  vishSh.setName('Vishwajeet');
  vishSh.getRange(4, 1, 1, 15).clearContent();
  vishSh.getRange(3, 13).setValue('Apr 7, 2026');
  vishSh.getRange(3, 14).setValue(8000);
  vishSh._setFormula(3, 17, '=SUM(I:I)', 0);
  const liyaRt = h.api.SpreadsheetApp.newRichTextValue()
    .setText('Bills')
    .setLinkUrl('https://drive.google.com/drive/folders/FOREIGN_LIYA_OLD_LINK')
    .build();
  vishSh.getRange(2, 7).setRichTextValue(liyaRt);

  h.ensureFolder('VISH_BILLS_ID', 'Vishwajeet');
  h.ensureFolder('VISH_NOTES_ID', 'Vishwajeet Notes');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'vishwajeet@example.org',
    name: 'Vishwajeet',
    sheetName: 'Vishwajeet',
    driveFolderId: 'VISH_BILLS_ID',
    notesFolderId: 'VISH_NOTES_ID',
    role: 'EMPLOYEE',
    active: true
  });

  // 1. Repair / ensure tab ready on existing empty Vishwajeet tab cleans sample Row 3 & sets Vishwajeet's own Drive links
  const vishUser = h.api.getUserRecordByEmail_('vishwajeet@example.org', ss);
  h.api.ensureEmployeeTabReady_(vishUser, h.api.getRuntimeSettings_(ss), ss);
  assert.equal(vishSh.getRange(3, 13).getValue(), '');
  assert.equal(vishSh.getRange(3, 14).getValue(), '');
  assert.equal(vishSh.getRange(3, 17).getFormulas()[0][0], '=SUM(I:I)');
  assert.match(vishSh.getRange(2, 7).getRichTextValue().getLinkUrl(), /VISH_BILLS_ID/);
  assert.match(vishSh.getRange(2, 10).getRichTextValue().getLinkUrl(), /VISH_NOTES_ID/);

  // 2. Existing tab WITH real data (Alice Row 4 = 'Old trip', 500) NEVER gets Row 3 or Row 4+ cleared!
  const aliceSh = ss.getSheetByName('Alice');
  aliceSh.getRange(3, 13).setValue('Keep-Note');
  h.ensureFolder('ALICE_BILLS_2', 'Alice');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'alice@example.org',
    name: 'Alice',
    sheetName: 'Alice',
    driveFolderId: 'ALICE_BILLS_2',
    role: 'EMPLOYEE',
    active: true
  });
  h.api.ensureEmployeeTabReady_(h.api.getUserRecordByEmail_('alice@example.org', ss), h.api.getRuntimeSettings_(ss), ss);
  assert.equal(aliceSh.getRange(3, 13).getValue(), 'Keep-Note');
  assert.equal(aliceSh.getRange(4, 6).getValue(), 'Old trip');
  assert.match(aliceSh.getRange(2, 7).getRichTextValue().getLinkUrl(), /ALICE_BILLS_2/);
});

test('Test 68: bridgeCreateRecordForUser_ handles CRLF comments, FAILED_RETRYABLE reuse without duplicate Registry rows, and SAFE_WRITE_BLOCKED logging', () => {
  const h = setupStandardEnvironment();
  const ss = h.mainSs;
  const runtime = h.api.getRuntimeSettings_(ss);
  const alice = h.api.getUserRecordByEmail_('alice@example.org', ss);

  // 1. Seed a stale FAILED_RETRYABLE row with the same clientRequestId (e.g. bills uploaded, first attempt failed)
  const regSh = ss.getSheetByName('SnapNPay_Registry');
  const regHeaders = regSh.getRange(1, 1, 1, regSh.getLastColumn()).getValues()[0];
  const reqIdx = regHeaders.indexOf('ClientRequestId');
  const idIdx = regHeaders.indexOf('ReimbursementId');
  const statusIdx = regHeaders.indexOf('Status');
  const seedRow = new Array(regHeaders.length).fill('');
  seedRow[idIdx] = 'RNP-RETRY-TEST-01';
  seedRow[reqIdx] = 'EXP-RETRY-001';
  seedRow[statusIdx] = 'FAILED_RETRYABLE';
  regSh.appendRow(seedRow);
  const beforeCount = regSh.getLastRow();

  // 2. Retry via bridgeCreateRecordForUser_ with CRLF comment & pre-uploaded Drive URLs -> reuses row, no duplicate Registry row
  const retried = h.api.bridgeCreateRecordForUser_(
    alice,
    {
      clientRequestId: 'EXP-RETRY-001',
      expenseDate: '2026-12-20',
      expenseType: 'Food Allowance',
      location: 'BLR',
      expenseDetails: 'Team lunch retry test',
      enteredAmount: 350,
      comments: 'Line 1\r\nLine 2',
      driveFileId: 'DRV_BILL_1',
      driveUrl: 'https://drive.google.com/open?id=DRV_BILL_1',
    },
    runtime,
    ss
  );
  assert.equal(retried.reimbursementId, 'RNP-RETRY-TEST-01');
  assert.equal(retried.status, 'SYNCED');
  assert.equal(regSh.getLastRow(), beforeCount);

  // 3. When a tab has a blocking summary formula at floorRow (Row 4), SAFE_WRITE_BLOCKED is recorded in Registry & Notes
  const bob = h.api.upsertUserRecord_('admin@example.org', {
    email: 'bobblock@example.org',
    name: 'Bob Block',
    sheetName: 'BobBlock',
    driveFolderId: 'BOB_BILLS',
    role: 'EMPLOYEE',
    active: true
  });
  h.ensureFolder('BOB_BILLS', 'BobBlock');
  const bobSh = ss.getSheetByName('Alice').copyTo(ss);
  bobSh.setName('BobBlock');
  if (bobSh.getLastRow() >= 4) {
    const clearRng = bobSh.getRange(4, 1, bobSh.getLastRow() - 3, 20);
    clearRng.clearContent();
    if (typeof clearRng.clearNote === 'function') clearRng.clearNote();
  }
  bobSh._setFormula(4, 8, '=SUM(H4:H4)', 0);

  assert.throws(
    () =>
      h.api.bridgeCreateRecordForUser_(
        h.api.getUserRecordByEmail_('bobblock@example.org', ss),
        {
          clientRequestId: 'EXP-BLOCK-001',
          expenseDate: '2026-12-20',
          expenseType: 'Food Allowance',
          location: 'BLR',
          expenseDetails: 'Blocked summary test',
          enteredAmount: 100,
          driveFileId: 'DRV_BILL_2',
          driveUrl: 'https://drive.google.com/open?id=DRV_BILL_2',
        },
        runtime,
        ss
      ),
    /SAFE_WRITE_BLOCKED/
  );
  const blockedReg = h.api.findRegistryByClientRequestId_('EXP-BLOCK-001', ss);
  assert.equal(blockedReg.status, 'FAILED_RETRYABLE');
  assert.equal(blockedReg.errorCode, 'SAFE_WRITE_BLOCKED');
});

test('Test 69: switching Main Google Sheet & Root Drive Folder migrates users and lists, and auto-resolves blank user Drive folder IDs', () => {
  const h = setupStandardEnvironment();
  const oldSs = h.mainSs;

  // Create a brand new blank destination spreadsheet (simulates Admin switching to a fresh sheet)
  const newSs = new oldSs.constructor('NEW_MASTER_SS_ID');
  oldSs.getId = oldSs.getId || (() => oldSs.id);
  newSs.getId = () => newSs.id;
  const origOpenById = h.api.SpreadsheetApp.openById;
  h.api.SpreadsheetApp.openById = (id) => (id === 'NEW_MASTER_SS_ID' ? newSs : origOpenById(id));
  const newTpl = oldSs.getSheetByName('Alice').copyTo(newSs);
  newTpl.setName('New Template');
  const newRoot = h.ensureFolder('NEW_CUSTOM_ROOT', 'New Custom Root Drive');

  const sign = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'n-' + Math.random().toString(36).slice(2);
    const payloadString = JSON.stringify(payload || {});
    const canonical = `${ts}:${nonce}:${action}:${payloadString}:${actorEmail}`;
    const crypto = require('node:crypto');
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-60').update(canonical).digest('hex');
    return {
      postData: { contents: JSON.stringify({ action, payload, payloadString, actorEmail, ts, nonce, sig }) }
    };
  };

  h.api.PropertiesService.getScriptProperties().setProperty('BRIDGE_SHARED_SECRET', 'bridge-test-secret-60');
  const swRes = JSON.parse(h.api.doPost(sign('updateBranding', {
    patch: {
      workspaceSpreadsheetId: newSs.getId(),
      workspaceDriveFolderId: newRoot.getId()
    }
  }, 'admin@example.org')).getContent());
  assert.equal(swRes.ok, true, swRes.error);

  // Active users & active dropdown lists are preserved/carried into the new sheet
  const newUsers = h.api.getAllUsers_(newSs);
  assert.ok(newUsers.some((u) => u.email === 'alice@example.org'));
  const newLists = h.api.readListRowsWithMeta_(newSs, false).filter((x) => x.active);
  assert.ok(newLists.length > 0);

  // New user with blank driveFolderId gets auto-provisioned under the NEW custom Root Drive folder instead of failing Validation
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'freshuser@example.org',
    name: 'Fresh User',
    sheetName: 'Fresh User',
    driveFolderId: '',
    role: 'EMPLOYEE',
    active: true
  }, newSs);
  const freshUser = h.api.getUserRecordByEmail_('freshuser@example.org', newSs);
  const createdRec = h.api.bridgeCreateRecordForUser_(
    freshUser,
    {
      clientRequestId: 'EXP-NEWROOT-001',
      expenseDate: '2026-12-20',
      expenseType: 'Food Allowance',
      location: 'BLR',
      expenseDetails: 'Coffee after switching sheet',
      enteredAmount: 180
    },
    h.api.getRuntimeSettings_(newSs, true),
    newSs
  );
  assert.equal(createdRec.status, 'SYNCED');
  const refreshedFresh = h.api.getUserRecordByEmail_('freshuser@example.org', newSs);
  assert.ok(refreshedFresh.driveFolderId);
});

test('Test 70: bridge updateRecord syncs edited fields directly into the Employee Sheet row cells and note cleanly', () => {
  const h = setupStandardEnvironment();
  const ss = h.mainSs;
  h.api.PropertiesService.getScriptProperties().setProperty('BRIDGE_SHARED_SECRET', 'bridge-test-secret-70');

  const alice = h.api.getUserRecordByEmail_('alice@example.org', ss);
  const created = h.api.bridgeCreateRecordForUser_(
    alice,
    {
      clientRequestId: 'EXP-EDIT-SHEET-001',
      expenseDate: '2026-12-20',
      expenseType: 'Intercity travel',
      location: 'KOL',
      cciName: 'Home of Faith Charitable Trust',
      modeOfTransport: 'Scooter',
      expenseDetails: 'Home to CCI',
      enteredAmount: 125,
      comments: 'Original comment',
      projectAdmin: 'CAP (all direct & indirect CAP expenses)',
    },
    h.api.getRuntimeSettings_(ss, true),
    ss
  );
  assert.ok(Number(created.targetRow) >= 4);

  const sign = (action, payload, actorEmail) => {
    const ts = Date.now();
    const nonce = 'n-' + Math.random().toString(36).slice(2);
    const payloadString = JSON.stringify(payload || {});
    const canonical = `${ts}:${nonce}:${action}:${payloadString}:${actorEmail}`;
    const crypto = require('node:crypto');
    const sig = crypto.createHmac('sha256', 'bridge-test-secret-70').update(canonical).digest('hex');
    return {
      postData: { contents: JSON.stringify({ action, payload, payloadString, actorEmail, ts, nonce, sig }) }
    };
  };

  const updRes = JSON.parse(h.api.doPost(sign('updateRecord', {
    reimbursementId: created.reimbursementId,
    patch: {
      expenseType: 'Food Allowance',
      location: 'BLR',
      cciName: 'BLR Office',
      modeOfTransport: 'App-based',
      expenseDetails: 'Updated travel & meal',
      enteredAmount: 245,
      projectAdmin: 'Project Ops (Scholastic, Financial Aid, Ops Lite)',
      comments: 'Extra 20 rupee adjusted',
    }
  }, 'alice@example.org')).getContent());

  assert.equal(updRes.ok, true, updRes.error);
  const aliceSh = ss.getSheetByName('Alice');
  const rowVals = aliceSh.getRange(Number(created.targetRow), 1, 1, 12).getValues()[0];
  assert.equal(rowVals[1], 'Food Allowance');
  assert.equal(rowVals[2], 'BLR');
  assert.equal(rowVals[3], 'BLR Office');
  assert.equal(rowVals[4], 'App-based');
  assert.equal(rowVals[5], 'Updated travel & meal');
  assert.equal(Number(rowVals[7]), 245);
  assert.equal(rowVals[9], 'Extra 20 rupee adjusted');
  assert.equal(rowVals[10], 'Project Ops (Scholastic, Financial Aid, Ops Lite)');
});

test('Test 71: repairEmployeeSheet inserts missing Project/Admin column, preserves Row 3 design/formulas, and resyncs stale Sheet cells from Registry', () => {
  const h = setupStandardEnvironment();
  const ss = h.mainSs;
  const rt = h.api.getRuntimeSettings_(ss, true);

  // Create a canonical New Template WITH all 11 Team columns including Project/Admin at Col 11 (K)
  const tpl = ss.insertSheet('New Template');
  tpl.getRange(1, 1, 2, 15).setValues([
    ['To be filled by the Team', '', '', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', ''],
    [
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Project/Admin', 'Date of Claim / Reimbursement', 'Claimed / Reimbursed Amount (INR)',
      'Date of Advance', 'Advance (INR)'
    ]
  ]);
  tpl.getRange(3, 9).setFormula('=SUM(H4:H)');

  // Simulate Vishwajeet tab missing Project/Admin (Col 10 = Comments, Col 11 = Date of Claim / Reimbursement)
  const vishSh = ss.insertSheet('Vishwajeet');
  vishSh.getRange(1, 1, 2, 14).setValues([
    ['To be filled by the Team', '', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', ''],
    [
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Date of Claim / Reimbursement', 'Claimed / Reimbursed Amount (INR)',
      'Date of Advance', 'Advance (INR)'
    ]
  ]);
  vishSh.getRange(4, 1, 1, 10).setValues([['2026-12-22', 'Intercity travel', 'KOL', 'Home of Faith Charitable Trust', 'Scooter', 'Home to CCI', 'Bill', 125, '', 'Extra 20 ruppe']]);
  vishSh.getRange(4, 10).setNote('[SnapNPay RNP-20261222-VISH01]\nUpdated: 2026-12-22');

  h.api.upsertUserRecord_('admin@example.org', {
    email: 'vish@example.org',
    name: 'Vishwajeet',
    sheetName: 'Vishwajeet',
    driveFolderId: 'DRV_VISH',
    role: 'ADMIN',
    active: true
  }, ss);

  // Simulate Registry already containing edited values (₹180 + Extra 50 ruppe + Project/Admin)
  h.api.registerSubmissionIfNew_({
    reimbursementId: 'RNP-20261222-VISH01',
    clientRequestId: 'CLI-VISH-01',
    email: 'vish@example.org',
    name: 'Vishwajeet',
    sheetName: 'Vishwajeet',
    targetRow: 4,
    expenseDate: '2026-12-22',
    expenseType: 'Intercity travel',
    location: 'KOL',
    cciName: 'Home of Faith Charitable Trust',
    modeOfTransport: 'Scooter',
    expenseDetails: 'Home to CCI',
    enteredAmount: 180,
    comments: 'Extra 50 ruppe',
    projectAdmin: 'CAP (all direct & indirect CAP expenses)',
    status: 'SYNCED',
    amountCheck: 'PENDING',
    driveUrl: 'https://drive.google.com/open?id=1BILLVISH'
  }, ss);

  h.setActiveUser('admin@example.org');
  const repRes = h.api.repairEmployeeSheet('vish@example.org', { dryRun: false });
  assert.equal(repRes.ok, true);
  assert.ok(repRes.repairedHeaders.includes('Project/Admin'));

  const headersAfter = vishSh.getRange(2, 1, 1, 15).getValues()[0];
  assert.equal(headersAfter[9], 'Comments');
  assert.equal(headersAfter[10], 'Project/Admin');
  assert.equal(headersAfter[11], 'Date of Claim / Reimbursement');

  const row4After = vishSh.getRange(4, 1, 1, 12).getValues()[0];
  assert.equal(Number(row4After[7]), 180);
  assert.equal(row4After[9], 'Extra 50 ruppe');
  assert.equal(row4After[10], 'CAP (all direct & indirect CAP expenses)');

  // New user created after template detection gets Project/Admin & Row 3 formula automatically
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'newstaff@example.org',
    name: 'New Staff',
    sheetName: 'New Staff',
    driveFolderId: 'DRV_NEWSTAFF',
    role: 'EMPLOYEE',
    active: true
  }, ss);
  const newTabRes = h.api.ensureEmployeeTabReady_(h.api.getUserRecordByEmail_('newstaff@example.org', ss), rt, ss);
  assert.equal(newTabRes.created, true);
  const newTabHeaders = newTabRes.sheet.getRange(2, 1, 1, 15).getValues()[0];
  assert.equal(newTabHeaders[10], 'Project/Admin');
  assert.equal(newTabRes.sheet.getRange(3, 9).getFormula(), '=SUM(H4:H)');
});

test('Test 72: repairAllConfiguredSheets / provisionWorkspace upgrades New Template lacking Project/Admin, keeps Summary at Q:S (=SUM(M:M)), and repairs Vishwajeet + new tabs', () => {
  const h = setupStandardEnvironment({ properties: { TEMPLATE_SHEET_NAME: 'New Template' } });
  const ss = h.mainSs;
  const rt = h.api.getRuntimeSettings_(ss, true);

  // Build canonical sibling sheet (Liya) WITH Project/Admin at Col K (11), Finance L:O (12..15), Summary Q:S (17..19)
  const liyaSh = ss.insertSheet('Liya');
  liyaSh.getRange(1, 1, 2, 19).setValues([
    ['To be filled by the Team', '', '', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', '', '', '', '', ''],
    [
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Project/Admin', 'Date of Claim / Reimbursement', 'Claimed / Reimbursed Amount (INR)',
      'Date of Advance', 'Advance (INR)', '', 'Total Expense Claim', 'Total Claimed Amount', 'Difference'
    ]
  ]);
  liyaSh.getRange(3, 17).setFormula('=SUM(I:I)');
  liyaSh.getRange(3, 18).setFormula('=SUM(M:M)');
  liyaSh.getRange(3, 19).setFormula('=Q3-R3');
  liyaSh.getRange(4, 11).setValue('CAP (all direct & indirect CAP expenses)');
  liyaSh.getRange(4, 11).setDataValidation({
    getCriteriaType: () => 'VALUE_IN_LIST',
    getCriteriaValues: () => [['CAP (all direct & indirect CAP expenses)', 'Fundraising & Partnerships'], true],
    getAllowInvalid: () => false
  });

  // Hidden legacy 2025 "Template" tab that has Finance "Date" + "Project/Admin" (must NOT override modern "New Template")
  const legacyTpl = ss.insertSheet('Template');
  legacyTpl.getRange(2, 1, 1, 12).setValues([[
    'Date of Advance', 'Advance amount', 'Date of Spent', 'Header', '', 'Transaction Details',
    'Notes', 'Debit Amount', 'Total Amount Raised', 'Bills', 'Project/Admin', 'Date'
  ]]);

  // Reproduce live New Template missing Project/Admin (Finance at K:N, two spacer cols O:P, Summary Q:S with =SUM(L:L), plus Row 3 & Row 23 sample garbage)
  const nt = ss.insertSheet('New Template');
  nt.getRange(1, 1, 2, 19).setValues([
    ['To be filled by the Team', '', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', '', '', '', '', '', ''],
    [
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Date of Claim / Reimbursement', 'Claimed / Reimbursed Amount (INR)',
      'Date of Advance', 'Advance (INR)', '', '', 'Total Expense Claim', 'Total Claimed Amount', 'Difference'
    ]
  ]);
  nt.getRange(3, 13).setValue('2026-04-06');
  nt.getRange(3, 14).setValue(8000);
  nt.getRange(3, 17).setFormula('=SUM(I:I)');
  nt.getRange(3, 18).setFormula('=SUM(L:L)');
  nt.getRange(3, 19).setFormula('=Q3-R3');
  nt.getRange(23, 4).setValue('BETHEL MISSION TRUST');

  // Reproduce live Vishwajeet tab missing Project/Admin with stale Row 6 amount 125 vs Registry 180
  const vishSh = ss.insertSheet('Vishwajeet');
  vishSh.getRange(1, 1, 2, 19).setValues([
    ['To be filled by the Team', '', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', '', '', '', '', '', ''],
    [
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Date of Claim / Reimbursement', 'Claimed / Reimbursed Amount (INR)',
      'Date of Advance', 'Advance (INR)', '', '', 'Total Expense Claim', 'Total Claimed Amount', 'Difference'
    ]
  ]);
  vishSh.getRange(3, 14).setFormula('=SUM(G:G)');
  vishSh.getRange(3, 17).setFormula('=SUM(I:I)');
  vishSh.getRange(3, 18).setFormula('=SUM(L:L)');
  vishSh.getRange(3, 19).setFormula('=Q3-R3');
  vishSh.getRange(6, 1, 1, 10).setValues([['2026-12-22', 'Intercity', 'KOL', 'Home of Faith Charitable Trust', 'Scooter', 'Home to CCI', 'Bill', 125, '', 'Extra 20 ruppe']]);

  h.ensureFolder('FOLDER_VISH', 'Vishwajeet');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'vish@example.org',
    name: 'Vishwajeet',
    sheetName: 'Vishwajeet',
    driveFolderId: 'FOLDER_VISH',
    role: 'ADMIN',
    active: true
  }, ss);
  h.api.registerSubmissionIfNew_({
    reimbursementId: 'RNP-20261222-C575B3D2',
    clientRequestId: 'EXP-20261222-NLDM',
    email: 'vish@example.org',
    name: 'Vishwajeet',
    sheetName: 'Vishwajeet',
    targetRow: 6,
    expenseDate: '2026-12-22',
    expenseType: 'Intercity',
    location: 'KOL',
    cciName: 'Home of Faith Charitable Trust',
    modeOfTransport: 'Scooter',
    expenseDetails: 'Home to CCI',
    enteredAmount: 180,
    comments: 'Extra 50 ruppe',
    commentUrl: 'https://drive.google.com/open?id=1COMMENT_PHOTO',
    status: 'SYNCED',
    amountCheck: 'PENDING',
    driveUrl: 'https://drive.google.com/open?id=1BILL_PHOTO'
  }, ss);

  // Add a brand-new user and provision via provisionWorkspaceStructure_ (which repairs New Template + Vishwajeet + creates new tab)
  h.ensureFolder('FOLDER_FRESH', 'FreshUser');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'fresh@example.org',
    name: 'Fresh User',
    sheetName: 'Fresh User',
    driveFolderId: 'FOLDER_FRESH',
    role: 'EMPLOYEE',
    active: true
  }, ss);
  h.api.provisionWorkspaceStructure_('admin@example.org', { dryRun: false }, rt, ss);

  // 1. New Template itself is upgraded cleanly: Col K = Project/Admin, Cols Q:S stay Summary with =SUM(M:M), sample garbage cleared
  const ntH = nt.getRange(2, 1, 1, 19).getValues()[0];
  assert.equal(ntH[10], 'Project/Admin');
  assert.equal(ntH[11], 'Date of Claim / Reimbursement');
  assert.equal(ntH[16], 'Total Expense Claim');
  assert.equal(ntH[17], 'Total Claimed Amount');
  assert.equal(nt.getRange(3, 13).getValue(), '');
  assert.equal(nt.getRange(3, 14).getValue(), '');
  assert.equal(nt.getRange(23, 4).getValue(), '');
  assert.equal(nt.getRange(3, 18).getFormula(), '=SUM(M:M)');

  // 2. Vishwajeet tab got Project/Admin in Col K, Summary stayed Q:S, and Row 6 resynced 125 -> 180 & Extra 50 ruppe + Comment link
  const vH = vishSh.getRange(2, 1, 1, 19).getValues()[0];
  assert.equal(vH[10], 'Project/Admin');
  assert.equal(vH[16], 'Total Expense Claim');
  assert.equal(vishSh.getRange(3, 14).getFormula(), '');
  assert.equal(vishSh.getRange(3, 18).getFormula(), '=SUM(M:M)');
  assert.equal(Number(vishSh.getRange(6, 8).getValue()), 180);
  assert.equal(vishSh.getRange(6, 10).getRichTextValue().getText(), 'Extra 50 ruppe');
  assert.equal(vishSh.getRange(6, 10).getRichTextValue().getLinkUrl(), 'https://drive.google.com/open?id=1COMMENT_PHOTO');
  assert.ok(vishSh.getRange(4, 11).getDataValidation(), 'Vishwajeet Row 4+ Project/Admin should have dropdown validation');

  // 3. Brand-new user tab "Fresh User" inherited clean layout with Project/Admin at Col K, zero Row 3 garbage, and Q:S summary formulas
  const freshSh = ss.getSheetByName('Fresh User');
  assert.ok(freshSh);
  const fH = freshSh.getRange(2, 1, 1, 19).getValues()[0];
  assert.equal(fH[10], 'Project/Admin');
  assert.equal(fH[16], 'Total Expense Claim');
  assert.equal(freshSh.getRange(3, 13).getValue(), '');
  assert.equal(freshSh.getRange(3, 18).getFormula(), '=SUM(M:M)');

  // 4. Also verify bridge doPost({ action: 'repairSheets' }) executes end-to-end (never rejected by allowlist)
  const crypto = require('node:crypto');
  h.api.setConfigProperty_('BRIDGE_SHARED_SECRET', 'bridge-test-secret-72');
  const ts = Date.now();
  const nonce = 'test72-' + Math.random().toString(36).slice(2);
  const payload = { dryRun: true };
  const actorEmail = 'admin@example.org';
  const sig = crypto.createHmac('sha256', 'bridge-test-secret-72').update(`${ts}:${nonce}:repairSheets:${JSON.stringify(payload)}:${actorEmail}`, 'utf8').digest('hex');
  const bridgeRes = JSON.parse(h.api.doPost({ postData: { contents: JSON.stringify({ action: 'repairSheets', payload, actorEmail, ts, nonce, sig }) } }).getContent());
  assert.equal(bridgeRes.ok, true, JSON.stringify(bridgeRes));
  assert.equal(bridgeRes.data.ok, true);
});

test('Test 73: new expense writes Project/Admin to Col K and formats Excel Date as MMM d, yyyy across submit and new user tab', () => {
  const h = setupStandardEnvironment({ properties: { TEMPLATE_SHEET_NAME: 'New Template' } });
  const ss = h.mainSs;
  const rt = h.api.getRuntimeSettings_(ss, true);

  // Create canonical New Template with Project/Admin + Q:S formulas
  const nt = ss.insertSheet('New Template');
  nt.getRange(1, 1, 2, 19).setValues([
    ['To be filled by the Team', '', '', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', '', '', '', '', ''],
    [
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Project/Admin', 'Date of Claim / Reimbursement', 'Claimed / Reimbursed Amount (INR)',
      'Date of Advance', 'Advance (INR)', '', 'Total Expense Claim', 'Total Claimed Amount', 'Difference'
    ]
  ]);
  nt.getRange(3, 17).setFormula('=SUM(I:I)');
  nt.getRange(3, 18).setFormula('=SUM(M:M)');
  nt.getRange(3, 19).setFormula('=Q3-R3');

  // Provision brand-new employee
  h.ensureFolder('DRV_PROVA', 'Prova');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'prova@example.org',
    name: 'Prova',
    sheetName: 'Prova',
    driveFolderId: 'DRV_PROVA',
    role: 'EMPLOYEE',
    active: true
  }, ss);
  const provaUser = h.api.getUserRecordByEmail_('prova@example.org', ss);
  const tabRes = h.api.ensureEmployeeTabReady_(provaUser, rt, ss);
  assert.equal(tabRes.created, true);

  const provaSh = ss.getSheetByName('Prova');
  assert.equal(provaSh.getRange(4, 1, 1, 1).getNumberFormats()[0][0], 'MMM d, yyyy');
  assert.equal(provaSh.getRange(3, 17).getFormula(), '=SUM(I:I)');
  assert.equal(provaSh.getRange(3, 18).getFormula(), '=SUM(M:M)');
  assert.equal(provaSh.getRange(3, 19).getFormula(), '=Q3-R3');

  // Submit a new expense WITH Project/Admin selected
  const created = h.api.bridgeCreateRecordForUser_(provaUser, {
    clientRequestId: 'CLI-PROJ-MMM-73',
    expenseDate: '2026-04-01',
    expenseType: 'Food Allowance',
    location: 'BLR',
    cciName: 'Aarons Nest',
    modeOfTransport: 'Local',
    expenseDetails: 'Lunch with Project Admin selected',
    projectAdmin: 'CAP (all direct & indirect CAP expenses)',
    enteredAmount: 220,
    driveFileId: 'FILE_73',
    driveUrl: 'https://drive.google.com/open?id=FILE_73'
  }, rt, ss);

  assert.equal(created.status, 'SYNCED');
  assert.equal(created.projectAdmin, 'CAP (all direct & indirect CAP expenses)');
  const rowVals = provaSh.getRange(Number(created.targetRow), 1, 1, 12).getValues()[0];
  assert.equal(rowVals[10], 'CAP (all direct & indirect CAP expenses)');
  assert.equal(provaSh.getRange(Number(created.targetRow), 1, 1, 1).getNumberFormats()[0][0], 'MMM d, yyyy');
});
