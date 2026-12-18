const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createGasHarness } = require('./gas_harness');

const JPEG_B64 = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46]).toString('base64');
const PDF_B64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');

const VALID_JPEG_DATAURL = `data:image/jpeg;base64,${JPEG_B64}`;
const VALID_PDF_DATAURL = `data:application/pdf;base64,${PDF_B64}`;

function setupConcurrentEnv(userCount = 10, overrides = {}) {
  const h = createGasHarness(overrides);
  h.api.setupSnapNPay();

  const seedJson = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '..', 'config', 'seed_lists.guardians.example.json'), 'utf8')
  );
  h.api.importListsData_(seedJson.lists, true, 'setup-concurrent');

  h.ensureFolder('FOLDER_ADMIN', 'Admin Bills');
  h.api.upsertUserRecord_('admin@example.org', {
    email: 'admin@example.org',
    name: 'Admin User',
    sheetName: 'Emp1',
    driveFolderId: 'FOLDER_ADMIN',
    role: 'ADMIN',
    active: true,
    defaultProject: 'CAP (all direct & indirect CAP expenses)',
  });

  const users = [];
  for (let i = 1; i <= userCount; i++) {
    const email = `emp${i}@example.org`;
    const name = `Employee ${i}`;
    const sheetName = `Emp${i}`;
    const driveFolderId = `FOLDER_EMP_${i}`;

    h.ensureFolder(driveFolderId, `${name} Bills`);
    h.api.upsertUserRecord_('admin@example.org', {
      email,
      name,
      sheetName,
      driveFolderId,
      role: 'EMPLOYEE',
      active: true,
      defaultProject: 'CAP (all direct & indirect CAP expenses)',
    });

    const sh = h.mainSs.insertSheet(sheetName);
    sh.getRange(1, 1, 1, 12).setValues([
      ['To be filled by the Team', '', '', '', '', '', '', '', '', '', '', 'To be filled by Finance'],
    ]);
    sh.getRange(2, 1, 1, 19).setValues([[
      'Date', 'Type of Expense', 'Location', 'CCI Name', 'Mode of Transport',
      'Expense Details', 'Bills', 'Amount (INR)', 'Total Expense Claim Amount (INR)',
      'Comments', 'Project/Admin', 'Date of Claim / Reimbursement',
      'Claimed / Reimbursed Amount (INR)', 'Date of Advance', 'Advance (INR)', '',
      'Total Expense Claim', 'Total Claimed Amount', 'Difference',
    ]]);
    sh._setFormula(3, 17, 'sum(I:I)', 500);
    sh._setFormula(3, 18, 'sum(M:M)', 500);
    sh._setFormula(3, 19, 'Q3-R3', 0);
    sh.getRange(4, 1, 1, 8).setValues([
      ['2026-11-01', 'Intracity Travel', 'BLR', 'Aarons Nest', 'App-based', 'Historical', 'https://drive.google.com/hist', 500],
    ]);

    users.push({ email, name, sheetName, driveFolderId });
  }

  return { h, users };
}

function makePayload(idx, files, overrides = {}) {
  return {
    clientRequestId: overrides.clientRequestId || `CLI-CONC-${idx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: '2026-12-15',
    expenseType: 'Intracity Travel',
    location: 'BLR',
    cciName: 'Aarons Nest',
    modeOfTransport: 'App-based',
    expenseDetails: `Concurrent claim #${idx}`,
    amount: 250 + idx,
    comments: `Test comment #${idx}`,
    projectAdmin: 'CAP (all direct & indirect CAP expenses)',
    files,
    ...overrides,
  };
}

test('Section 30.1 & 30.2 & 30.3: Single user 1 bill, 5 bills, and mixed image+PDF with -B1..-B5 Drive naming', () => {
  const { h, users } = setupConcurrentEnv(2);
  h.setActiveUser(users[0].email);

  // 1 bill upload via uploadSubmissionFile_
  const f1 = h.api.uploadSubmissionFile_(
    users[0],
    'RNP-20261215-TEST01',
    { name: 'uber_receipt.pdf', mimeType: 'application/pdf', dataUrl: VALID_PDF_DATAURL, kind: 'BILL', billNumber: 1 },
    'BILL'
  );
  assert.match(h.uploadedFiles[h.uploadedFiles.length - 1].name, /^RNP-20261215-TEST01-B1_uber_receipt\.pdf$/);
  assert.ok(String((f1 && (f1.driveUrl || f1.url)) || '').includes('https://drive.google.com/'));

  // 5 bills mixed image + PDF submission
  const res = h.api.submitReimbursement(
    makePayload(1, [
      { name: 'bill1.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
      { name: 'bill2.pdf', mimeType: 'application/pdf', dataUrl: VALID_PDF_DATAURL },
      { name: 'bill3.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
      { name: 'bill4.pdf', mimeType: 'application/pdf', dataUrl: VALID_PDF_DATAURL },
      { name: 'bill5.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
    ])
  );
  assert.equal(res.ok, true);
  assert.equal(res.targetRow, 5);
  assert.equal(h.uploadedFiles.length, 6);
  assert.equal(h.mainSs.getSheetByName(users[0].sheetName).getRange(4, 1, 1, 8).getValues()[0][5], 'Historical');
});

test('Section 30.4 & 30.5 & 30.6: 10 distinct simultaneous users + same-user concurrent + idempotency', async () => {
  const { h, users } = setupConcurrentEnv(10);

  // 10 simultaneous users
  const results = await Promise.all(
    users.map((u, idx) =>
      Promise.resolve().then(() => {
        h.setActiveUser(u.email);
        return h.api.submitReimbursement(
          makePayload(idx + 1, [
            { name: `u${idx + 1}_receipt.jpg`, mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL },
          ])
        );
      })
    )
  );

  assert.equal(results.length, 10);
  results.forEach((r, idx) => {
    assert.equal(r.ok, true, `User ${idx + 1} failed`);
    assert.equal(r.targetRow, 5);
    assert.equal(h.mainSs.getSheetByName(`Emp${idx + 1}`).getRange(4, 1, 1, 8).getValues()[0][5], 'Historical');
    assert.equal(h.mainSs.getSheetByName(`Emp${idx + 1}`).getRange(5, 1, 1, 8).getValues()[0][5], `Concurrent claim #${idx + 1}`);
  });

  // Same user 2 concurrent distinct submissions
  h.setActiveUser(users[0].email);
  const sameUserResults = await Promise.all([
    Promise.resolve().then(() =>
      h.api.submitReimbursement(
        makePayload(101, [{ name: 'same1.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }])
      )
    ),
    Promise.resolve().then(() =>
      h.api.submitReimbursement(
        makePayload(102, [{ name: 'same2.pdf', mimeType: 'application/pdf', dataUrl: VALID_PDF_DATAURL }])
      )
    ),
  ]);
  assert.equal(sameUserResults[0].ok, true);
  assert.equal(sameUserResults[1].ok, true);
  assert.notEqual(sameUserResults[0].reimbursementId, sameUserResults[1].reimbursementId);
  assert.equal(sameUserResults[0].targetRow, 6);
  assert.equal(sameUserResults[1].targetRow, 7);

  // Double-click duplicate clientRequestId -> idempotent replay
  const fixedReqId = 'CLI-DOUBLE-CLICK-1';
  const first = h.api.submitReimbursement(
    makePayload(103, [{ name: 'dc.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }], { clientRequestId: fixedReqId })
  );
  const second = h.api.submitReimbursement(
    makePayload(103, [{ name: 'dc.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }], { clientRequestId: fixedReqId })
  );
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.reimbursementId, second.reimbursementId);
  assert.equal(first.targetRow, 8);
  assert.equal(second.targetRow, 8);
});

test('Section 30.8 & 30.9: Unauthorized user rejected and client identity spoofing ignored', () => {
  const { h, users } = setupConcurrentEnv(2);

  h.setActiveUser('intruder@example.org');
  assert.throws(
    () =>
      h.api.submitReimbursement(
        makePayload(1, [{ name: 'b.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }])
      ),
    /not authorized/i
  );

  // Logged in as Emp1, tries to spoof Emp2's name/sheet/folder
  h.setActiveUser(users[0].email);
  const spoofRes = h.api.submitReimbursement(
    makePayload(99, [{ name: 'spoof.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }], {
      employeeName: 'Employee 2',
      employeeEmail: 'emp2@example.org',
      sheetName: 'Emp2',
      driveFolderId: 'FOLDER_EMP_2',
    })
  );
  assert.equal(spoofRes.ok, true);
  assert.equal(h.mainSs.getSheetByName('Emp1').getRange(5, 1, 1, 8).getValues()[0][5], 'Concurrent claim #99');
  assert.equal(h.mainSs.getSheetByName('Emp2').getRange(5, 1, 1, 8).getValues()[0][0] || '', '');
});

test('Section 30.7: Drive upload succeeds, Sheet write fails -> retry recovers cleanly', () => {
  const { h, users } = setupConcurrentEnv(1);
  h.setActiveUser(users[0].email);

  const reqId = 'CLI-RECOVERY-1';
  h.mainSs.getSheetByName('Emp1').throwOnWrite = true;
  assert.throws(
    () =>
      h.api.submitReimbursement(
        makePayload(55, [{ name: 'rec.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATAURL }], { clientRequestId: reqId })
      ),
    /Simulated Sheet write failure/i
  );

  const failedRec = h.api.findRegistryByClientRequestId_(reqId);
  assert.equal(failedRec.status, 'FAILED_RETRYABLE');
  assert.ok(h.uploadedFiles.length >= 1);
  const uploadedCountBeforeRetry = h.uploadedFiles.length;

  h.mainSs.getSheetByName('Emp1').throwOnWrite = false;
  const retried = h.api.retryReimbursement(failedRec.reimbursementId);
  assert.equal(retried.ok, true);
  assert.equal(retried.reimbursementId, failedRec.reimbursementId);
  assert.equal(retried.targetRow, 5);
  assert.equal(h.uploadedFiles.length, uploadedCountBeforeRetry, 'Retry should reuse already uploaded Drive bills without re-uploading');
});
