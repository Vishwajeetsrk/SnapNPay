/**
 * SnapNPay Mobile Backend Bridge (Signed HMAC Webhook Adapter)
 *
 * Bridges requests from backend/src/repositories/appsScriptBridgeRepository.ts
 * directly into the existing modular SnapNPay Apps Script services (app/*.gs).
 *
 * Security:
 * - Google Apps Script strips custom HTTP headers from doPost(e), so HMAC metadata
 *   ({ ts, nonce, sig }) is transmitted inside the signed JSON payload.
 * - Verifies HMAC-SHA256 using Script Property BRIDGE_SHARED_SECRET and a 5-minute replay window.
 * - Never permits anonymous access; resolves actorEmail from SnapNPay_Users + ALLOWED_DOMAIN.
 */

function bridgeJsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function bytesToHexBridge_(bytes) {
  return (bytes || []).map(function(b) {
    const unsigned = b < 0 ? b + 256 : b;
    return ('0' + unsigned.toString(16)).slice(-2);
  }).join('');
}

function timingSafeHexEqual_(a, b) {
  const sa = String(a || '').toLowerCase();
  const sb = String(b || '').toLowerCase();
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

const BRIDGE_ALLOWED_ACTIONS_ = {
  ping: true,
  bootstrap: true,
  listDropdowns: true,
  listRecords: true,
  getRecord: true,
  createRecord: true,
  storeDocument: true,
  listUsers: true,
  saveUser: true,
  listAudits: true,
  healthCheck: true,
  verifyDuplicates: true,
  fixDuplicates: true
};

function checkAndRememberBridgeNonce_(nonce) {
  try {
    if (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function') {
      const sc = CacheService.getScriptCache();
      if (sc) {
        const key = 'SNP_BRIDGE_NONCE_' + String(nonce).slice(0, 120);
        if (sc.get(key)) {
          throw new Error('SNP-BRIDGE-AUTH: Replayed bridge nonce detected.');
        }
        sc.put(key, '1', 360);
      }
    }
  } catch (err) {
    if (err && String(err.message || err).indexOf('SNP-BRIDGE-AUTH') !== -1) throw err;
  }
}

function verifyBridgeSignature_(body, secret) {
  if (!secret) throw new Error('BRIDGE_SHARED_SECRET is not configured in Script Properties.');
  const ts = Number(body.ts || 0);
  const nonce = String(body.nonce || '').trim();
  const sig = String(body.sig || '').trim();
  const action = String(body.action || '').trim();
  const actorEmail = String(body.actorEmail || '').trim().toLowerCase();

  if (!ts || !nonce || !sig || !action) {
    throw new Error('SNP-BRIDGE-AUTH: Missing signature fields (ts, nonce, sig, action).');
  }
  if (!BRIDGE_ALLOWED_ACTIONS_[action]) {
    throw new Error('SNP-BRIDGE-ACTION: Unsupported bridge action: ' + action);
  }
  if (Math.abs(Date.now() - ts) > 300000) {
    throw new Error('SNP-BRIDGE-AUTH: Bridge request expired (replay window exceeded).');
  }

  const canonical = ts + ':' + nonce + ':' + action + ':' + JSON.stringify(body.payload || {}) + ':' + actorEmail;
  const computedBytes = Utilities.computeHmacSha256Signature(canonical, secret);
  const expectedHex = bytesToHexBridge_(computedBytes);
  if (!timingSafeHexEqual_(sig, expectedHex)) {
    throw new Error('SNP-BRIDGE-AUTH: Invalid bridge HMAC signature.');
  }
  checkAndRememberBridgeNonce_(nonce);
}

function resolveBridgeActor_(actorEmail, runtime, ss) {
  const email = String(actorEmail || '').trim().toLowerCase();
  if (!email) throw new Error('SNP-AUTH-001: Missing actorEmail.');
  const domains = runtime && runtime.properties && runtime.properties.allowedDomains ? runtime.properties.allowedDomains : [];
  const dom = email.split('@')[1] || '';
  if (domains.length && domains.indexOf(dom) === -1) {
    throw new Error('SNP-AUTH-003: Only official work email accounts are allowed.');
  }
  const user = getUserRecordByEmail_(email, ss);
  if (!user || !user.active) {
    throw new Error('SNP-AUTH-004: User account missing or inactive.');
  }
  return user;
}

function requireBridgeAdmin_(actor, runtime) {
  if (!isAdmin_(actor, runtime)) {
    throw new Error('SNP-AUTH-005: Administrator authorization required.');
  }
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    const body = JSON.parse(rawBody);

    const expectedSecret = PropertiesService.getScriptProperties().getProperty('BRIDGE_SHARED_SECRET') || '';
    verifyBridgeSignature_(body, expectedSecret);

    const action = String(body.action || '').trim();
    const payload = body.payload || {};
    const ss = getMainSpreadsheet_();
    const runtime = getRuntimeSettings_(ss);

    if (action === 'ping') {
      return bridgeJsonResponse_({ ok: true, data: { service: 'snapnpay-apps-script-bridge', env: runtime.environment.environment } });
    }

    // Signed service lookup used by the Node backend to resolve the Google
    // sign-in email against SnapNPay_Users. HMAC already proves the caller.
    if (action === 'resolveUser') {
      const lookupEmail = normalizeEmail_(payload.email || '');
      if (!lookupEmail) throw new Error('SNP-AUTH-001: Missing email.');
      const lookupUser = getUserRecordByEmail_(lookupEmail, ss);
      if (!lookupUser) return bridgeJsonResponse_({ ok: true, data: null });
      return bridgeJsonResponse_({
        ok: true,
        data: Object.assign({}, lookupUser, {
          sheetUrl: lookupUser.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, lookupUser.sheetName, 0)
            : '',
          driveFolderUrl: lookupUser.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(lookupUser.driveFolderId)
            : ''
        })
      });
    }

    const actor = resolveBridgeActor_(body.actorEmail, runtime, ss);

    if (action === 'bootstrap') {
      const listsMeta = typeof readListRowsWithMeta_ === 'function' ? readListRowsWithMeta_(ss, false) : [];
      const userWithLinks = Object.assign({}, actor, {
        sheetUrl: actor.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
          ? buildEmployeeSheetRowUrl_(ss, actor.sheetName, 0)
          : '',
        driveFolderUrl: actor.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
          ? buildDriveFolderUrl_(actor.driveFolderId)
          : ''
      });
      return bridgeJsonResponse_({
        ok: true,
        data: {
          user: userWithLinks,
          config: getPublicBootstrapConfig_(runtime),
          lists: listsMeta
        }
      });
    }

    if (action === 'listDropdowns') {
      const includeInactive = Boolean(payload.includeInactive) && isAdmin_(actor, runtime);
      const all = readListRowsWithMeta_(ss, true);
      return bridgeJsonResponse_({
        ok: true,
        data: includeInactive ? all : all.filter(function(x) { return x.active; })
      });
    }

    if (action === 'listRecords') {
      const f = Object.assign({}, payload.filter || {});
      if (!isAdmin_(actor, runtime)) f.email = actor.email;
      const res = listRegistryRecordsPaginated_(f, Number(f.page || 1), Number(f.pageSize || 20), ss);
      const sheetIdMap = typeof buildSheetTabIdMap_ === 'function' ? buildSheetTabIdMap_(ss) : {};
      const userDriveMap = typeof buildUserDriveFolderMap_ === 'function' ? buildUserDriveFolderMap_(ss) : {};
      res.items = (res.items || []).map(function(item) {
        return Object.assign({}, item, {
          sheetUrl: item.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, item.sheetName, item.targetRow || 0, sheetIdMap)
            : '',
          driveFolderUrl: userDriveMap[normalizeEmail_(item.email)] || ''
        });
      });
      return bridgeJsonResponse_({ ok: true, data: res });
    }

    if (action === 'getRecord') {
      const rec = findRegistryById_(String(payload.reimbursementId || ''), ss);
      if (!rec) throw new Error('Reimbursement not found.');
      if (rec.email !== actor.email && !isAdmin_(actor, runtime)) {
        throw new Error('SNP-AUTH-006: Unauthorized record access.');
      }
      const emp = typeof getUserRecordByEmail_ === 'function' ? getUserRecordByEmail_(rec.email, ss) : null;
      return bridgeJsonResponse_({
        ok: true,
        data: Object.assign({}, rec, {
          sheetUrl: rec.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, rec.sheetName, rec.targetRow || 0)
            : '',
          driveFolderUrl: emp && emp.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(emp.driveFolderId)
            : ''
        })
      });
    }

    if (action === 'createRecord') {
      const subPayload = payload.record || payload;
      const res = bridgeCreateRecordForUser_(actor, subPayload, runtime, ss);
      return bridgeJsonResponse_({ ok: true, data: res });
    }

    if (action === 'storeDocument') {
      const f = payload.file || {};
      const valid = validateFilePayload_(
        { name: f.originalFilename, mimeType: f.mimeType, dataUrl: 'data:' + f.mimeType + ';base64,' + f.base64Content },
        runtime.app.maxFileMb,
        runtime.app.allowedMimeTypes,
        f.kind || 'Bill'
      );
      const uploaded = uploadSubmissionFile_(actor, String(f.recordId || 'TEMP'), valid, f.kind || 'Bill', runtime);
      return bridgeJsonResponse_({
        ok: true,
        data: {
          driveFileId: uploaded.fileId,
          driveUrl: uploaded.url,
          folderId: uploaded.folderId,
          fileSize: uploaded.sizeBytes
        }
      });
    }

    if (action === 'listUsers') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: getAllUsers_(ss) });
    }

    if (action === 'saveUser') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: upsertUserRecord_(actor.email, payload.user || payload, ss) });
    }

    if (action === 'listAudits') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: listAuditRecordsPaginated_(payload.filter || {}, Number(payload.page || 1), Number(payload.pageSize || 20), ss) });
    }

    if (action === 'healthCheck') {
      requireBridgeAdmin_(actor, runtime);
      const h = runSystemHealthCheck({ quick: true });
      return bridgeJsonResponse_({ ok: true, data: h });
    }

    if (action === 'verifyDuplicates') {
      requireBridgeAdmin_(actor, runtime);
      const check = typeof verifyRegistryAgainstSheets === 'function'
        ? verifyRegistryAgainstSheets(ss)
        : { ok: true, duplicates: [], missingInSheet: [], checkedSyncedCount: 0 };
      return bridgeJsonResponse_({ ok: true, data: check });
    }

    if (action === 'fixDuplicates') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof adminFixRegistryDuplicatesAndResync === 'function') {
        const res = adminFixRegistryDuplicatesAndResync();
        return bridgeJsonResponse_({ ok: true, data: res });
      }
      return bridgeJsonResponse_({ ok: true, data: { ok: true, detachedCount: 0, reSyncedCount: 0, failedCount: 0 } });
    }

    return bridgeJsonResponse_({ ok: false, error: 'Unsupported bridge action: ' + action });
  } catch (err) {
    return bridgeJsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

/**
 * Executes zero-overwrite Sheet sync + Registry insert on behalf of an authenticated bridge user
 * using LockService + idempotent ClientRequestId.
 */
function bridgeCreateRecordForUser_(user, raw, runtime, ss) {
  const clientRequestId = String(raw.clientRequestId || '').trim();
  const validPayload = {
    clientRequestId: clientRequestId,
    date: String(raw.expenseDate || raw.date || '').trim(),
    amount: Number(raw.enteredAmount !== undefined ? raw.enteredAmount : raw.amount),
    expenseType: String(raw.expenseType || '').trim(),
    location: String(raw.location || '').trim(),
    cciName: String(raw.cciName || '').trim(),
    modeOfTransport: String(raw.modeOfTransport || '').trim(),
    projectAdmin: String(raw.projectAdmin || '').trim(),
    expenseDetails: String(raw.expenseDetails || '').trim(),
    comments: String(raw.comments || '').trim(),
    bills: []
  };

  return withScriptLock_(function() {
    if (clientRequestId) {
      const existing = findRegistryByClientRequestId_(clientRequestId, ss);
      if (existing) return existing;
    }

    const reimbursementId = String(raw.reimbursementId || ('RNP-' + Utilities.formatDate(new Date(), runtime.app.timezone, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 8).toUpperCase()));
    const now = nowIso_();
    const billUrls = raw.driveUrl ? String(raw.driveUrl).split('\n').filter(Boolean) : [];
    const isManualOcr = !runtime.app || runtime.app.ocrMode === 'MANUAL';
    const targetRow = appendToEmployeeSheet_(
      user,
      Object.assign({}, validPayload, { parsedDate: parseLocalDate_(validPayload.date) }),
      reimbursementId,
      billUrls,
      {
        status: 'PENDING',
        billAmount: null,
        difference: null,
        provider: isManualOcr ? 'MANUAL' : runtime.app.ocrMode,
        reason: isManualOcr ? 'MANUAL_MODE' : 'OCR_DISABLED'
      },
      raw.gpayUrl || '',
      runtime,
      ss
    );

    const record = {
      reimbursementId: reimbursementId,
      clientRequestId: clientRequestId,
      email: user.email,
      name: user.name,
      sheetName: user.sheetName,
      driveFileId: String(raw.driveFileId || ''),
      driveUrl: String(raw.driveUrl || ''),
      gpayFileId: String(raw.gpayFileId || ''),
      gpayUrl: String(raw.gpayUrl || ''),
      expenseDate: validPayload.date,
      expenseType: validPayload.expenseType,
      location: validPayload.location,
      cciName: validPayload.cciName,
      modeOfTransport: validPayload.modeOfTransport,
      expenseDetails: validPayload.expenseDetails,
      projectAdmin: validPayload.projectAdmin,
      enteredAmount: validPayload.amount,
      ocrAmount: '',
      difference: '',
      amountCheck: 'PENDING',
      ocrProvider: runtime.app.ocrMode,
      ocrConfidence: '',
      comments: validPayload.comments,
      status: 'SYNCED',
      errorCode: '',
      errorMessage: '',
      createdAt: now,
      updatedAt: now,
      appVersion: runtime.environment.appVersion,
      configVersion: runtime.environment.configVersion,
      environment: runtime.environment.environment,
      targetRow: targetRow,
      retryCount: 0
    };
    registerSubmissionIfNew_(record, ss);
    appendAudit_(reimbursementId, user.email, 'MOBILE_BRIDGE_SYNCED', 'PROCESSING', 'SYNCED', 'Row=' + targetRow, ss);
    const sheetUrl = user.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
      ? buildEmployeeSheetRowUrl_(ss, user.sheetName, targetRow)
      : '';
    const driveFolderUrl = user.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
      ? buildDriveFolderUrl_(user.driveFolderId)
      : '';
    return {
      reimbursementId: reimbursementId,
      targetRow: targetRow,
      sheetUrl: sheetUrl,
      driveFolderUrl: driveFolderUrl,
      status: 'SYNCED',
      amountCheck: 'PENDING',
      createdAt: now,
      updatedAt: now
    };
  });
}
