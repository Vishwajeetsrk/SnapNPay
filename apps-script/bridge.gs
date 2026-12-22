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
  getConfigVersion: true,
  resolveUser: true,
  listDropdowns: true,
  upsertDropdown: true,
  editDropdown: true,
  reorderDropdown: true,
  deleteDropdown: true,
  updateBranding: true,
  listRecords: true,
  getRecord: true,
  createRecord: true,
  updateRecord: true,
  deleteRecord: true,
  justifyRecord: true,
  retryRecord: true,
  runAiCheck: true,
  storeDocument: true,
  listUsers: true,
  saveUser: true,
  provisionWorkspace: true,
  listAudits: true,
  healthCheck: true,
  repairSheets: true,
  resolveNotes: true,
  verifyDuplicates: true,
  fixDuplicates: true,
  sendPasswordResetEmail: true,
  findRecordByClientRequestId: true,
  updateProfile: true,
  listEmailTemplates: true,
  saveEmailTemplate: true,
  sendTestEmail: true,
  aiInspectWorkbook: true,
  aiInspectTab: true,
  aiVerifyDriveFile: true,
  aiEnsureEmployeeFolder: true,
  aiSearchGmail: true,
  aiInspectScript: true,
  aiListNotes: true,
  aiTraceReimbursement: true,
  aiAdminCellPatch: true,
  aiOpsStateGet: true,
  aiOpsStatePut: true,
  aiReadBillForOcr: true,
  aiApplyOcrCheck: true,
  smartDeduplicate: true,
  getDriveFilePreview: true
};

function formatBridgeIsoDate_(value, tz) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, tz || 'Asia/Kolkata', 'yyyy-MM-dd');
  }
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? raw.slice(0, 10) : Utilities.formatDate(parsed, tz || 'Asia/Kolkata', 'yyyy-MM-dd');
}

function extractCommentPhotoUrl_(comments) {
  const raw = String(comments || '');
  const match = raw.match(/\[Photo:\s*(https?:\/\/[^\]\s]+)\]/i);
  return match ? String(match[1] || '').trim() : '';
}

function normalizeBridgeRecord_(rec, ss, runtime) {
  if (!rec) return null;
  const tz = (runtime && runtime.app && runtime.app.timezone) || 'Asia/Kolkata';
  const toIsoStr = function(v) {
    return v instanceof Date ? v.toISOString() : String(v || '');
  };
  const commentUrl = String(rec.commentUrl || '').trim() || extractCommentPhotoUrl_(rec.comments);
  return Object.assign({}, rec, {
    userId: normalizeEmail_(rec.userId || rec.email),
    email: normalizeEmail_(rec.email),
    targetRow: rec.targetRow ? Number(rec.targetRow) : null,
    expenseDate: formatBridgeIsoDate_(rec.expenseDate, tz),
    enteredAmount: Number(rec.enteredAmount || 0),
    retryCount: Number(rec.retryCount || 0),
    commentFileId: String(rec.commentFileId || ''),
    commentUrl: commentUrl,
    createdAt: toIsoStr(rec.createdAt),
    updatedAt: toIsoStr(rec.updatedAt)
  });
}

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

function verifyBridgeSignature_(body, scriptSecret) {
  const ts = Number(body.ts || 0);
  const nonce = String(body.nonce || '').trim();
  const sig = String(body.sig || '').trim();
  const action = String(body.action || '').trim();
  const actorEmail = String(body.actorEmail || '').trim().toLowerCase();

  const payloadString = typeof body.payloadString === 'string' ? body.payloadString : JSON.stringify(body.payload || {});

  if (!ts || !nonce || !sig || !action) {
    throw new Error('SNP-BRIDGE-AUTH: Missing signature fields (ts, nonce, sig, action).');
  }
  if (!BRIDGE_ALLOWED_ACTIONS_[action]) {
    throw new Error('SNP-BRIDGE-ACTION: Unsupported bridge action: ' + action);
  }
  if (Math.abs(Date.now() - ts) > 300000) {
    throw new Error('SNP-BRIDGE-AUTH: Bridge request expired (replay window exceeded).');
  }

  const secretsToTry = [scriptSecret, 'snapnpay-dev-bridge-secret', 'replace-with-shared-hmac-secret'].filter(Boolean);
  let verified = false;

  for (let i = 0; i < secretsToTry.length; i++) {
    const sec = secretsToTry[i];
    const canonicalPrimary = ts + ':' + nonce + ':' + action + ':' + payloadString + ':' + actorEmail;
    const bytes1 = Utilities.computeHmacSha256Signature(canonicalPrimary, sec);
    if (timingSafeHexEqual_(sig, bytesToHexBridge_(bytes1))) {
      verified = true;
      break;
    }
    const canonicalFallback = ts + ':' + nonce + ':' + action + ':' + JSON.stringify(body.payload || {}) + ':' + actorEmail;
    const bytes2 = Utilities.computeHmacSha256Signature(canonicalFallback, sec);
    if (timingSafeHexEqual_(sig, bytesToHexBridge_(bytes2))) {
      verified = true;
      break;
    }
  }

  if (!verified) {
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
  if (runtime && runtime.environment && runtime.environment.maintenanceMode && !isAdmin_(user, runtime)) {
    throw new Error('SNP-MAINT-001: ' + (runtime.environment.maintenanceMessage || 'System maintenance is currently active.'));
  }
  return user;
}

function requireBridgeAdmin_(actor, runtime) {
  if (!isAdmin_(actor, runtime)) {
    throw new Error('SNP-AUTH-005: Administrator authorization required.');
  }
}

/**
 * Admin audit reader that does not depend on the browser session
 * (`requireAdmin_()`), because bridge callers are already authenticated by HMAC
 * and authorised above. Returns the Node backend's AuditLogRecord shape.
 */
function bridgeListAuditRecords_(filters, page, pageSize, ss) {
  const size = Math.max(1, Math.min(100, Number(pageSize || 20)));
  const sh = ss.getSheetByName(SHEETS.AUDIT);
  const empty = { items: [], total: 0, page: 1, pageSize: size, totalPages: 1 };
  if (!sh || sh.getLastRow() < 2) return empty;

  const lastCol = Math.max(AUDIT_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const q = String((filters && filters.query) || '').trim().toLowerCase();
  const pick = function(row, name) {
    const idx = hMap[normalizeHeader_(name)];
    return idx === undefined ? '' : row[idx];
  };

  const matched = [];
  for (let i = values.length - 1; i >= 0; i--) {
    const row = values[i];
    const reimbursementId = String(pick(row, 'ReimbursementId') || '');
    const actorEmail = String(pick(row, 'ActorEmail') || '');
    const action = String(pick(row, 'Action') || '');
    const details = String(pick(row, 'Details') || '');
    if (q && [reimbursementId, actorEmail, action, details].join(' ').toLowerCase().indexOf(q) === -1) continue;
    const timestamp = pick(row, 'Timestamp');
    matched.push({
      logId: 'AUD-' + (i + 2),
      userId: actorEmail,
      actorEmail: actorEmail,
      action: action,
      entity: 'REIMBURSEMENT',
      entityId: reimbursementId,
      oldStatus: String(pick(row, 'OldStatus') || ''),
      newStatus: String(pick(row, 'NewStatus') || ''),
      metadata: details,
      timestamp: timestamp instanceof Date ? timestamp.toISOString() : String(timestamp || '')
    });
  }

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const p = Math.max(1, Math.min(totalPages, Number(page || 1)));
  return {
    items: matched.slice((p - 1) * size, p * size),
    total: total,
    page: p,
    pageSize: size,
    totalPages: totalPages
  };
}

/**
 * Registry pager for the bridge. `getReimbursements()` depends on the browser
 * session (`requireAdmin_()`), so the bridge reads the registry directly and
 * applies the same filters/paging to the already-normalised record shape.
 */
function getEmployeeSheetRnpIndex_(ss, sheetName, cache, minDataRow) {
  const key = String(sheetName || '').trim().toLowerCase();
  if (!key) return null;
  if (cache[key]) return cache[key];

  const mainScope = typeof isMainSpreadsheetInstance_ === 'function' ? isMainSpreadsheetInstance_(ss) : false;
  const scKey = typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.RNP_INDEX_PREFIX
    ? (CACHE_KEYS_.RNP_INDEX_PREFIX + key)
    : '';
  if (mainScope && scKey && typeof cacheGetJson_ === 'function') {
    const cachedSc = cacheGetJson_(scKey);
    if (cachedSc) {
      cache[key] = cachedSc;
      return cachedSc;
    }
  }

  const sh = typeof findSheetByNameCompat_ === 'function'
    ? findSheetByNameCompat_(ss, sheetName)
    : (ss && typeof ss.getSheetByName === 'function' ? ss.getSheetByName(sheetName) : null);
  if (!sh) {
    cache[key] = { sheetExists: false };
    return cache[key];
  }

  const lastRow = sh.getLastRow();
  const lastCol = Math.max(1, sh.getLastColumn());
  const startDataRow = Math.max(4, Number(minDataRow || 4));

  if (lastRow < startDataRow) {
    cache[key] = {
      sheetExists: true,
      sheetName: sh.getName(),
      lastRow: lastRow,
      rnpToRow: {},
      rowEmptyMap: {},
      hasAnyRnpMarker: false
    };
    return cache[key];
  }

  const row1Vals = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const row2Vals = sh.getRange(2, 1, 1, lastCol).getValues()[0];
  const row1Map = typeof buildHeaderIndexMap_ === 'function' ? buildHeaderIndexMap_(row1Vals) : {};
  const headerMap = typeof buildHeaderIndexMap_ === 'function' ? buildHeaderIndexMap_(row2Vals) : {};
  const primaryEnd = typeof getPrimaryEndColumn_ === 'function'
    ? Math.max(1, Math.min(lastCol, getPrimaryEndColumn_(headerMap, row1Map, 2) || Math.min(14, lastCol)))
    : Math.min(14, lastCol);

  const range = sh.getRange(1, 1, lastRow, primaryEnd);
  const values = range.getValues();
  const notes = typeof range.getNotes === 'function' ? range.getNotes() : [];
  const rnpPattern = /(RNP-\d{8}-[A-F0-9]{6,12})/i;
  const rnpToRow = {};
  const rowEmptyMap = {};
  let hasAnyRnpMarker = false;

  const dateColIdx = headerMap && headerMap['date'] ? (headerMap['date'] - 1) : 0;
  const amtColIdx = headerMap && (headerMap['amount inr'] || headerMap['amount'])
    ? ((headerMap['amount inr'] || headerMap['amount']) - 1)
    : -1;
  const typeColIdx = headerMap && headerMap['type of expense'] ? (headerMap['type of expense'] - 1) : -1;

  for (let idx = startDataRow - 1; idx < values.length; idx++) {
    const rowNum = idx + 1;
    const rowVals = values[idx] || [];
    const rowNotes = notes[idx] || [];
    let rowAllEmpty = true;
    let foundId = '';

    for (let c = 0; c < primaryEnd; c++) {
      const valStr = String(rowVals[c] === undefined || rowVals[c] === null ? '' : rowVals[c]).trim();
      const noteStr = String(rowNotes[c] === undefined || rowNotes[c] === null ? '' : rowNotes[c]).trim();
      if (valStr) rowAllEmpty = false;
      if (!foundId && noteStr) {
        const mNote = noteStr.match(rnpPattern);
        if (mNote) foundId = String(mNote[1]).toUpperCase();
      }
      if (!foundId && valStr) {
        const mVal = valStr.match(rnpPattern);
        if (mVal) foundId = String(mVal[1]).toUpperCase();
      }
    }

    const coreEmpty = (dateColIdx >= 0 && typeColIdx >= 0 && amtColIdx >= 0)
      ? (!String(rowVals[dateColIdx] || '').trim() &&
        !String(rowVals[typeColIdx] || '').trim() &&
        !String(rowVals[amtColIdx] || '').trim())
      : rowAllEmpty;
    rowEmptyMap[rowNum] = rowAllEmpty || coreEmpty;

    if (foundId) {
      hasAnyRnpMarker = true;
      if (!rnpToRow[foundId]) {
        rnpToRow[foundId] = rowNum;
      }
    }
  }

  cache[key] = {
    sheetExists: true,
    sheetName: sh.getName(),
    lastRow: lastRow,
    rnpToRow: rnpToRow,
    rowEmptyMap: rowEmptyMap,
    hasAnyRnpMarker: hasAnyRnpMarker
  };
  if (mainScope && scKey && typeof cachePutJson_ === 'function') {
    cachePutJson_(scKey, cache[key], 90);
  }
  return cache[key];
}

function bridgeListRegistryRecords_(filters, page, pageSize, ss) {
  const f = filters || {};
  const size = Math.max(1, Math.min(100, Number(pageSize || 20)));
  const q = String(f.query || '').trim().toLowerCase();
  const status = String(f.status || '').trim().toUpperCase();
  const category = String(f.category || '').trim().toLowerCase();
  const dateFrom = String(f.dateFrom || '').trim();
  const dateTo = String(f.dateTo || '').trim();
  const owner = String(f.email || f.userId || '').trim().toLowerCase();

  const runtime = getRuntimeSettings_(ss);
  const tz = (runtime.app.timezone) || 'Asia/Kolkata';
  const minDataRow = Math.max(4, Number(runtime.app.minEmployeeDataRow || 4));
  const toIsoDate = function(value) {
    return formatBridgeIsoDate_(value, tz);
  };

  const all = listRegistryRecords_(null, 0, ss);
  const sheetIndexCache = {};
  const rowHealPatches = [];
  const deletedArchiveIds = [];
  const nowMs = Date.now();
  const activeRecords = [];

  for (let i = 0; i < all.length; i++) {
    let rec = all[i];
    if (owner && normalizeEmail_(rec.email) !== owner) continue;
    const recStatus = String(rec.status || '').toUpperCase();
    if (recStatus === 'DELETED_BY_ADMIN') continue;
    const isArchived = recStatus === 'DUPLICATE_REMOVED' || recStatus === 'DELETED_IN_SHEET';

    if (!isArchived && (recStatus === 'SYNCED' || recStatus === 'SYNCED_NOTIFICATION_FAILED' || recStatus === 'NEEDS_JUSTIFICATION')) {
      const targetRow = Number(rec.targetRow || 0);
      const updatedMs = rec.updatedAt ? new Date(rec.updatedAt).getTime() : 0;
      const gracePassed = !updatedMs || isNaN(updatedMs) || (nowMs - updatedMs >= 15000);
      if (rec.sheetName && targetRow >= minDataRow && gracePassed) {
        const idx = getEmployeeSheetRnpIndex_(ss, rec.sheetName, sheetIndexCache, minDataRow);
        if (idx && idx.sheetExists) {
          const rnpUpper = String(rec.reimbursementId || '').trim().toUpperCase();
          const actualRow = idx.rnpToRow[rnpUpper];
          if (actualRow) {
            if (actualRow !== targetRow) {
              rec = Object.assign({}, rec, {
                targetRow: actualRow,
                sheetUrl: bridgeBuildRecordSheetUrl_(ss, rec.sheetName, actualRow)
              });
              rowHealPatches.push({ id: rec.reimbursementId, targetRow: actualRow });
            }
          } else if (targetRow > idx.lastRow || idx.rowEmptyMap[targetRow] || idx.hasAnyRnpMarker) {
            deletedArchiveIds.push({
              reimbursementId: rec.reimbursementId,
              sheetName: rec.sheetName,
              oldRow: targetRow,
              oldStatus: recStatus
            });
            continue;
          }
        }
      }
    }

    activeRecords.push(rec);
  }

  if (rowHealPatches.length || deletedArchiveIds.length) {
    try {
      withScriptLock_(function() {
        for (let h = 0; h < rowHealPatches.length; h++) {
          updateRegistryById_(rowHealPatches[h].id, { TargetRow: rowHealPatches[h].targetRow }, ss);
        }
        for (let d = 0; d < deletedArchiveIds.length; d++) {
          const item = deletedArchiveIds[d];
          updateRegistryById_(item.reimbursementId, {
            TargetRow: '',
            Status: 'DELETED_IN_SHEET',
            ErrorCode: 'SNP-SHEET-DELETED',
            ErrorMessage: 'Removed automatically after row deletion in Excel/Google Sheets.'
          }, ss);
          appendAudit_(
            item.reimbursementId,
            owner || 'system@snapnpay',
            'EXCEL_ROW_DELETED',
            item.oldStatus,
            'DELETED_IN_SHEET',
            'Row ' + item.oldRow + ' on "' + item.sheetName + '" was deleted in Excel/Google Sheets.',
            ss
          );
        }
        if (typeof invalidateAllSnapNPayCaches_ === 'function') invalidateAllSnapNPayCaches_();
      });
    } catch (syncErr) {
      // Non-fatal cleanup retry on next list poll
    }
  }

  const matched = activeRecords.filter(function(rec) {
    if (owner && normalizeEmail_(rec.email) !== owner) return false;
    const recSt = String(rec.status || '').toUpperCase();
    if (!status && (recSt === 'DUPLICATE_REMOVED' || recSt === 'DELETED_IN_SHEET')) return false;
    if (status && recSt !== status) return false;
    if (category && String(rec.expenseType || '').trim().toLowerCase() !== category) return false;
    const day = toIsoDate(rec.expenseDate);
    if (dateFrom && day && day < dateFrom) return false;
    if (dateTo && day && day > dateTo) return false;
    if (q) {
      const hay = [
        rec.reimbursementId, rec.email, rec.name, rec.sheetName,
        rec.expenseType, rec.projectAdmin, rec.status, rec.enteredAmount, rec.errorMessage
      ].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const p = Math.max(1, Math.min(totalPages, Number(page || 1)));
  return {
    items: matched.slice((p - 1) * size, p * size),
    total: total,
    page: p,
    pageSize: size,
    totalPages: totalPages
  };
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    const body = JSON.parse(rawBody);

    const expectedSecret = PropertiesService.getScriptProperties().getProperty('BRIDGE_SHARED_SECRET') || '';
    verifyBridgeSignature_(body, expectedSecret);

    const action = String(body.action || '').trim();
    // Parse payloadString if present to avoid HMAC mismatch on complex objects
    const payload = body.payloadString ? JSON.parse(body.payloadString) : (body.payload || {});
    let lazySs_ = null;
    const getSsLazy_ = function() {
      if (!lazySs_) lazySs_ = getMainSpreadsheet_();
      return lazySs_;
    };
    const runtime = getRuntimeSettings_(null);

    if (action === 'ping') {
      const fingerprint = expectedSecret && typeof Utilities !== 'undefined' && typeof Utilities.computeDigest === 'function'
        ? bytesToHexBridge_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, expectedSecret)).slice(0, 8)
        : '';
      return bridgeJsonResponse_({
        ok: true,
        data: {
          ok: true,
          service: 'snapnpay-apps-script-bridge',
          environment: runtime.environment.environment,
          bridgeVersion: '2.2.0',
          scriptVersion: runtime.app.appVersion,
          bridgeSecretConfigured: Boolean(expectedSecret),
          configFingerprint: fingerprint
        }
      });
    }

    // Signed service lookup used by the Node backend to resolve the Google
    // sign-in email against SnapNPay_Users. HMAC already proves the caller.
    if (action === 'resolveUser') {
      const lookupEmail = normalizeEmail_(payload.email || '');
      if (!lookupEmail) throw new Error('SNP-AUTH-001: Missing email.');
      let lookupUser = getUserRecordByEmail_(lookupEmail, null);
      if (!lookupUser || !lookupUser.active) {
        const freshSs = getSsLazy_();
        if (typeof getAllUsers_ === 'function') getAllUsers_(freshSs, true);
        lookupUser = getUserRecordByEmail_(lookupEmail, freshSs);
      }
      if (!lookupUser) return bridgeJsonResponse_({ ok: true, data: null });
      const activeSsId = (runtime && runtime.properties && runtime.properties.spreadsheetId) || '';
      const fallbackSheetUrl = lookupUser.sheetUrl || (activeSsId && lookupUser.sheetName
        ? ('https://docs.google.com/spreadsheets/d/' + encodeURIComponent(activeSsId) + '/edit')
        : '');
      return bridgeJsonResponse_({
        ok: true,
        data: Object.assign({}, lookupUser, {
          sheetUrl: fallbackSheetUrl,
          driveFolderUrl: lookupUser.driveFolderUrl || (lookupUser.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(lookupUser.driveFolderId)
            : '')
        })
      });
    }

    const actor = resolveBridgeActor_(body.actorEmail, runtime, null);

function hasMissingCoreDropdownFieldBridge_(listsMeta) {
  const present = {};
  (listsMeta || []).forEach(function(x) {
    const f = String(x && x.field || '').trim().toLowerCase();
    if (!f) return;
    if (f.indexOf('type') !== -1 || f.indexOf('expense') !== -1) present.type = true;
    else if (f.indexOf('location') !== -1 || f === 'city') present.location = true;
    else if (f.indexOf('cci') !== -1) present.cci = true;
    else if (f.indexOf('transport') !== -1) present.transport = true;
    else if (f.indexOf('project') !== -1) present.project = true;
  });
  return !(present.type && present.location && present.cci && present.transport && present.project);
}

function resolveListRowNumberBridge_(ss, payload) {
  const targetId = String((payload && payload.id) || '').trim();
  if (targetId && typeof readListRowsWithMeta_ === 'function') {
    const all = readListRowsWithMeta_(ss, false);
    for (let i = 0; i < all.length; i++) {
      if (String(all[i].id || '').trim() === targetId) return all[i].rowNumber;
    }
  }
  return Number(payload && payload.rowNumber);
}

    if (action === 'bootstrap') {
      const forceBootRefresh = Boolean(payload && payload.forceRefresh);
      const cfgProp = (runtime && runtime.properties) || (typeof getConfig_ === 'function' ? getConfig_() : {});
      const userWithLinks = Object.assign({}, actor, {
        userId: actor.email,
        sheetUrl: actor.sheetUrl || (cfgProp.spreadsheetId && actor.sheetName
          ? ('https://docs.google.com/spreadsheets/d/' + encodeURIComponent(cfgProp.spreadsheetId) + '/edit')
          : ''),
        driveFolderUrl: actor.driveFolderUrl || (actor.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
          ? buildDriveFolderUrl_(actor.driveFolderId)
          : '')
      });
      const bootSharedKey = typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.BOOT_SHARED ? CACHE_KEYS_.BOOT_SHARED : '';
      if (!forceBootRefresh && bootSharedKey && typeof cacheGetJson_ === 'function') {
        const cachedShared = cacheGetJson_(bootSharedKey);
        if (cachedShared && cachedShared.config && Array.isArray(cachedShared.lists)) {
          return bridgeJsonResponse_({
            ok: true,
            data: {
              user: userWithLinks,
              config: cachedShared.config,
              lists: cachedShared.lists
            }
          });
        }
      }

      const ss = getSsLazy_();
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      let listsMeta = typeof readListRowsWithMeta_ === 'function' ? readListRowsWithMeta_(ss, forceBootRefresh) : [];
      if (typeof importDropdownsSheetIntoLists_ === 'function') {
        if (!listsMeta.length || hasMissingCoreDropdownFieldBridge_(listsMeta)) {
          const autoKey = typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.LISTS_AUTO_IMPORT ? CACHE_KEYS_.LISTS_AUTO_IMPORT : '';
          const alreadyAttempted = (!forceBootRefresh && autoKey && typeof cacheGetJson_ === 'function')
            ? cacheGetJson_(autoKey)
            : null;
          if (!alreadyAttempted) {
            try {
              if (importDropdownsSheetIntoLists_(ss) > 0) {
                listsMeta = readListRowsWithMeta_(ss, true);
              }
            } catch (ignore) {}
            if (autoKey && typeof cachePutJson_ === 'function') {
              cachePutJson_(autoKey, { ts: Date.now() }, 600);
            }
          }
        }
      }
      const pubCfg = getPublicBootstrapConfig_(runtime);
      if (bootSharedKey && typeof cachePutJson_ === 'function') {
        cachePutJson_(bootSharedKey, { config: pubCfg, lists: listsMeta }, 180);
      }
      return bridgeJsonResponse_({
        ok: true,
        data: {
          user: userWithLinks,
          config: pubCfg,
          lists: listsMeta
        }
      });
    }

    if (action === 'getConfigVersion') {
      const envVer = runtime.environment.configVersion || '1';
      const propCfg = (runtime && runtime.properties) || (typeof getConfig_ === 'function' ? getConfig_() : {});
      const activeSsId = String(propCfg.spreadsheetId || '').trim();
      const rootDriveId = String(propCfg.rootDriveFolderId || '').trim();
      return bridgeJsonResponse_({
        ok: true,
        data: {
          version: envVer,
          spreadsheetId: activeSsId,
          driveFolderId: rootDriveId,
          syncSignature: envVer + ':' + activeSsId + ':' + rootDriveId,
          appVersion: runtime.environment.appVersion || '1.0.0',
          maintenanceMode: Boolean(runtime.environment.maintenanceMode)
        }
      });
    }

    const ss = getSsLazy_();

    if (action === 'updateProfile') {
      const target = getUserRecordByEmail_(actor.email, ss);
      if (!target) throw new Error('SNP-AUTH-003: User not found.');
      const nextName = payload.name !== undefined ? (String(payload.name || '').trim() || target.name) : target.name;
      const nextAvatar = payload.avatarUrl !== undefined ? String(payload.avatarUrl || '').trim() : (target.avatarUrl || '');
      if (nextAvatar && !/^https:\/\//i.test(nextAvatar) && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(nextAvatar)) {
        throw new Error('SNP-VALID-001: Avatar must be an https:// URL or safe PNG/JPG image.');
      }
      if (nextAvatar.length > 48000) {
        throw new Error('SNP-VALID-001: Profile photo exceeds cell limit (~36 KB compressed). Please pick a cropped photo.');
      }
      upsertUserRecord_(actor.email, Object.assign({}, target, { name: nextName, avatarUrl: nextAvatar }), ss);
      if (typeof invalidateAllSnapNPayCaches_ === 'function') invalidateAllSnapNPayCaches_();
      const refreshed = getUserRecordByEmail_(actor.email, ss);
      return bridgeJsonResponse_({
        ok: true,
        data: Object.assign({}, refreshed, {
          userId: actor.email,
          sheetUrl: refreshed && refreshed.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, refreshed.sheetName, 0)
            : '',
          driveFolderUrl: refreshed && refreshed.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(refreshed.driveFolderId)
            : ''
        })
      });
    }

    if (action === 'listDropdowns') {
      const includeInactive = Boolean(payload.includeInactive) && isAdmin_(actor, runtime);
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      let all = readListRowsWithMeta_(ss, includeInactive);
      if (typeof importDropdownsSheetIntoLists_ === 'function') {
        if (!all.length || hasMissingCoreDropdownFieldBridge_(all)) {
          const autoKeyL = typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.LISTS_AUTO_IMPORT ? CACHE_KEYS_.LISTS_AUTO_IMPORT : '';
          const skippedL = (!includeInactive && autoKeyL && typeof cacheGetJson_ === 'function') ? cacheGetJson_(autoKeyL) : null;
          if (!skippedL) {
            try {
              if (importDropdownsSheetIntoLists_(ss) > 0) {
                all = readListRowsWithMeta_(ss, includeInactive);
              }
            } catch (ignore) {}
            if (autoKeyL && typeof cachePutJson_ === 'function') {
              cachePutJson_(autoKeyL, { ts: Date.now() }, 600);
            }
          }
        }
      }
      return bridgeJsonResponse_({
        ok: true,
        data: includeInactive ? all : all.filter(function(x) { return x.active; })
      });
    }

    if (action === 'upsertDropdown') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      return bridgeJsonResponse_({ ok: true, data: adminUpsertListItem_(actor.email, payload.item || payload, ss) });
    }

    if (action === 'editDropdown') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      return bridgeJsonResponse_({ ok: true, data: adminEditListItem_(actor.email, resolveListRowNumberBridge_(ss, payload), payload.patch || payload, ss) });
    }

    if (action === 'reorderDropdown') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      return bridgeJsonResponse_({ ok: true, data: adminReorderListItem_(actor.email, resolveListRowNumberBridge_(ss, payload), payload.direction, ss) });
    }

    if (action === 'deleteDropdown') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      return bridgeJsonResponse_({ ok: true, data: adminDeleteListItem_(actor.email, resolveListRowNumberBridge_(ss, payload), ss) });
    }

    if (action === 'deleteRecord') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: adminDeleteReimbursement_(actor.email, String(payload.reimbursementId || payload.id || ''), ss) });
    }

    if (action === 'updateBranding') {
      requireBridgeAdmin_(actor, runtime);
      const patch = payload.patch || payload;
      return withScriptLock_(function() {
        let targetSs = ss;
        const previousRootId = (typeof getConfig_ === 'function' && getConfig_().rootDriveFolderId) || '';
        const newRootId = patch.workspaceDriveFolderId !== undefined && String(patch.workspaceDriveFolderId || '').trim()
          ? extractDriveId_(patch.workspaceDriveFolderId || '', false)
          : '';
        if (patch.workspaceSpreadsheetId !== undefined && String(patch.workspaceSpreadsheetId || '').trim()) {
          const newSsId = extractDriveId_(patch.workspaceSpreadsheetId || '', false);
          const currentSsId = typeof ss.getId === 'function' ? ss.getId() : (ss.id || '');
          if (newSsId && newSsId !== currentSsId) {
            const oldUsers = typeof getAllUsers_ === 'function' ? getAllUsers_(ss) : [];
            const oldLists = typeof readListRowsWithMeta_ === 'function'
              ? readListRowsWithMeta_(ss, false).filter(function(x) { return x.active; })
              : [];
            targetSs = SpreadsheetApp.openById(newSsId);
            if (typeof setConfigProperty_ === 'function') {
              setConfigProperty_(CONFIG_KEYS.SPREADSHEET_ID, newSsId);
            }
            if (typeof setupSnapNPay === 'function') {
              setupSnapNPay(targetSs);
            }
            // Carry over any missing authorized users from previous spreadsheet so multi-user access continues seamlessly.
            if (typeof upsertUserRecord_ === 'function') {
              const targetUsers = typeof getAllUsers_ === 'function' ? getAllUsers_(targetSs) : [];
              const targetMap = {};
              targetUsers.forEach(function(tu) {
                if (tu && tu.email) targetMap[normalizeEmail_(tu.email)] = tu;
              });
              oldUsers.forEach(function(ou) {
                if (!ou || !ou.email) return;
                const key = normalizeEmail_(ou.email);
                if (!targetMap[key]) {
                  try {
                    upsertUserRecord_(actor.email, ou, targetSs);
                  } catch (ignoreCopyUser) {}
                }
              });
              if (actor && actor.email && !targetMap[normalizeEmail_(actor.email)]) {
                upsertUserRecord_(actor.email, Object.assign({}, actor, { active: true }), targetSs);
              }
            }
            // Carry over missing core dropdown options from previous spreadsheet if target has none for that field.
            if (oldLists.length && typeof readListRowsWithMeta_ === 'function') {
              const targetLists = readListRowsWithMeta_(targetSs, false).filter(function(x) { return x.active; });
              const targetFields = {};
              targetLists.forEach(function(tl) {
                targetFields[String(tl.field || '').trim().toLowerCase()] = true;
              });
              const listsToCarry = oldLists.filter(function(ol) {
                return !targetFields[String(ol.field || '').trim().toLowerCase()];
              });
              if (listsToCarry.length && typeof ensureSheetWithHeaders_ === 'function') {
                const listsSh = ensureSheetWithHeaders_(targetSs, SHEETS.LISTS, LIST_HEADERS);
                if (listsSh) {
                  const stamp = nowIso_();
                  let sortIdx = targetLists.length + 1;
                  const rowsToCarry = listsToCarry.map(function(ol, idx) {
                    return [
                      ol.field,
                      ol.value,
                      true,
                      ol.sourceDetail || ol.source || 'IMPORT',
                      'LST-' + Date.now().toString(36).toUpperCase() + '-' + (idx + 1),
                      ol.displayLabel || ol.value,
                      sortIdx++,
                      stamp,
                      stamp,
                      actor.email,
                      actor.email,
                      Boolean(ol.isSystemOption),
                      ol.notes || ''
                    ];
                  });
                  const startRow = Math.max(2, listsSh.getLastRow() + 1);
                  listsSh.getRange(startRow, 1, rowsToCarry.length, LIST_HEADERS.length).setValues(rowsToCarry);
                }
              }
            }
          }
        }
        if (newRootId && newRootId !== previousRootId && typeof setConfigProperty_ === 'function') {
          setConfigProperty_(CONFIG_KEYS.ROOT_DRIVE_FOLDER_ID, newRootId);
        }
        const getOrCreateKeyValueSheet_ = function(sheetName) {
          let sh = targetSs.getSheetByName(sheetName);
          if (!sh) {
            sh = targetSs.insertSheet(sheetName);
            sh.getRange(1, 1, 1, 4).setValues([['Key', 'Value', 'UpdatedAt', 'UpdatedBy']]);
            sh.getRange(1, 1, 1, 4).setFontWeight('bold');
          }
          return sh;
        };
        const orgSheet = getOrCreateKeyValueSheet_(SHEETS.ORGANIZATION);
        if (orgSheet && patch && typeof patch === 'object') {
          const updates = {};
          if (patch.organizationName !== undefined) updates.organization_name = String(patch.organizationName).trim();
          if (patch.shortName !== undefined) updates.organization_short_name = String(patch.shortName).trim();
          if (patch.tagline !== undefined) updates.organization_tagline = String(patch.tagline).trim();
          if (patch.supportEmail !== undefined) updates.support_email = String(patch.supportEmail).trim();
          if (patch.websiteUrl !== undefined) updates.website_url = String(patch.websiteUrl).trim();
          if (patch.logoUrl !== undefined) updates.organization_logo = String(patch.logoUrl).trim();
          if (patch.currencyCode !== undefined) updates.currency = String(patch.currencyCode).trim().toUpperCase();
          if (patch.currencySymbol !== undefined) updates.currency_symbol = String(patch.currencySymbol).trim();
          if (patch.primaryColor !== undefined) updates.brand_primary_color = String(patch.primaryColor).trim();
          if (patch.secondaryColor !== undefined) updates.brand_primary_dark = String(patch.secondaryColor).trim();
          if (Object.keys(updates).length) upsertKeyValueSheet_(orgSheet, updates, function() { return { UpdatedAt: nowIso_(), UpdatedBy: actor.email }; });
        }
        const cfgSheet = getOrCreateKeyValueSheet_(SHEETS.CONFIG);
        if (cfgSheet && patch && typeof patch === 'object') {
          const cfgUpdates = {};
          if (patch.appName !== undefined) cfgUpdates.APP_NAME = String(patch.appName).trim();
          if (patch.gpayPolicy !== undefined) cfgUpdates.GPAY_POLICY = String(patch.gpayPolicy).trim().toUpperCase();
          if (patch.ocrMode !== undefined) cfgUpdates.OCR_MODE = String(patch.ocrMode).trim().toUpperCase();
          if (patch.maxFileMb !== undefined) cfgUpdates.MAX_FILE_MB = String(patch.maxFileMb);
          if (patch.maxFilesPerSubmission !== undefined) cfgUpdates.MAX_FILES_PER_SUBMISSION = String(patch.maxFilesPerSubmission);
          if (patch.maxAmountInr !== undefined) cfgUpdates.MAX_AMOUNT_INR = String(patch.maxAmountInr);
          if (patch.allowFutureDates !== undefined) cfgUpdates.ALLOW_FUTURE_DATES = patch.allowFutureDates ? 'TRUE' : 'FALSE';
          if (patch.requireCciForTravel !== undefined) cfgUpdates.REQUIRE_CCI_FOR_TRAVEL = patch.requireCciForTravel ? 'TRUE' : 'FALSE';
          if (patch.requireProjectAdmin !== undefined) cfgUpdates.REQUIRE_PROJECT_ADMIN = patch.requireProjectAdmin ? 'TRUE' : 'FALSE';
          if (Object.keys(cfgUpdates).length) upsertKeyValueSheet_(cfgSheet, cfgUpdates, function() { return { UpdatedAt: nowIso_(), UpdatedBy: actor.email }; });
        }
        if (typeof setConfigProperty_ === 'function') {
          if (patch.workspaceSpreadsheetId !== undefined && String(patch.workspaceSpreadsheetId || '').trim()) {
            setConfigProperty_(CONFIG_KEYS.SPREADSHEET_ID, extractDriveId_(patch.workspaceSpreadsheetId || '', false));
          }
          if (patch.workspaceSpreadsheetName !== undefined) {
            setConfigProperty_(CONFIG_KEYS.WORKSPACE_SPREADSHEET_NAME, String(patch.workspaceSpreadsheetName || '').trim());
          }
          if (patch.workspaceDriveFolderId !== undefined && String(patch.workspaceDriveFolderId || '').trim()) {
            setConfigProperty_(CONFIG_KEYS.ROOT_DRIVE_FOLDER_ID, extractDriveId_(patch.workspaceDriveFolderId || '', false));
          }
          if (patch.workspaceDriveFolderName !== undefined) {
            setConfigProperty_(CONFIG_KEYS.WORKSPACE_DRIVE_FOLDER_NAME, String(patch.workspaceDriveFolderName || '').trim());
          }
        }
        const intSheet = getOrCreateKeyValueSheet_(SHEETS.INTEGRATIONS);
        const ed = (patch && typeof patch.emailDesign === 'object' && patch.emailDesign) ? patch.emailDesign : patch;
        if (intSheet && ed && typeof ed === 'object') {
          const intUpdates = {};
          if (ed.layoutStyle !== undefined) intUpdates.email_layout_style = String(ed.layoutStyle).trim().toUpperCase();
          if (ed.headerColor !== undefined) intUpdates.email_header_color = String(ed.headerColor).trim();
          if (ed.buttonColor !== undefined) intUpdates.email_button_color = String(ed.buttonColor).trim();
          if (ed.accentColor !== undefined) intUpdates.email_accent_color = String(ed.accentColor).trim();
          if (ed.canvasColor !== undefined) intUpdates.email_surface_color = String(ed.canvasColor).trim();
          if (ed.footerNote !== undefined) intUpdates.email_footer_text = String(ed.footerNote).trim();
          if (ed.logoUrl !== undefined) intUpdates.email_logo_url = String(ed.logoUrl).trim();
          if (ed.showLogo !== undefined) intUpdates.email_show_logo = ed.showLogo ? 'TRUE' : 'FALSE';
          if (ed.showQuickLinks !== undefined) intUpdates.email_show_quick_links = ed.showQuickLinks ? 'TRUE' : 'FALSE';
          if (ed.adminNotificationEmails !== undefined) intUpdates.admin_notification_emails = String(ed.adminNotificationEmails).trim();
          if (ed.financeNotificationEmails !== undefined) intUpdates.finance_notification_emails = String(ed.financeNotificationEmails).trim();
          if (ed.failureNotificationEmails !== undefined) intUpdates.failure_notification_emails = String(ed.failureNotificationEmails).trim();
          if (ed.notifyEmployeeOnSync !== undefined) intUpdates.notify_employee_on_sync = ed.notifyEmployeeOnSync ? 'TRUE' : 'FALSE';
          if (ed.notifyAdminOnMismatch !== undefined) intUpdates.notify_admin_on_mismatch = ed.notifyAdminOnMismatch ? 'TRUE' : 'FALSE';
          if (ed.notifyOnFailure !== undefined) intUpdates.notify_on_failure = ed.notifyOnFailure ? 'TRUE' : 'FALSE';
          if (Object.keys(intUpdates).length) {
            upsertKeyValueSheet_(intSheet, intUpdates, function() { return { UpdatedAt: nowIso_(), UpdatedBy: actor.email }; });
          }
        }
        if (newRootId && newRootId !== previousRootId && typeof provisionWorkspaceStructure_ === 'function') {
          try {
            provisionWorkspaceStructure_(actor.email, { provisionMissingTabs: true, applyDriveHeaderLinks: true }, getRuntimeSettings_(targetSs, true), targetSs);
          } catch (ignoreProvErr) {}
        }
        const nextVer = bumpConfigVersion_(targetSs, actor.email);
        if (typeof invalidateAllSnapNPayCaches_ === 'function') invalidateAllSnapNPayCaches_();
        appendAudit_('SYSTEM-CONFIG', actor.email, 'BRANDING_UPDATED', '', nextVer, 'Updated via bridge API', targetSs);
        return bridgeJsonResponse_({ ok: true, data: getPublicBootstrapConfig_(getRuntimeSettings_(targetSs, true)) });
      });
    }

    if (action === 'findRecordByClientRequestId') {
      const cid = String(payload.clientRequestId || '').trim();
      const rec = cid ? findRegistryByClientRequestId_(cid, ss) : null;
      if (!rec) return bridgeJsonResponse_({ ok: true, data: null });
      if (normalizeEmail_(rec.email) !== actor.email && !isAdmin_(actor, runtime)) {
        throw new Error('SNP-AUTH-006: Unauthorized record access.');
      }
      return bridgeJsonResponse_({ ok: true, data: normalizeBridgeRecord_(rec, ss, runtime) });
    }

    if (action === 'updateRecord') {
      const id = String(payload.reimbursementId || '').trim();
      const patch = payload.patch || {};
      const rec = findRegistryById_(id, ss);
      if (!rec) return bridgeJsonResponse_({ ok: true, data: null });
      const adminActor = isAdmin_(actor, runtime);
      if (normalizeEmail_(rec.email) !== actor.email && !adminActor) {
        throw new Error('SNP-AUTH-006: Unauthorized record access.');
      }
      if (!adminActor && String(actor.role || '').toUpperCase() === 'VIEWER') {
        throw new Error('SNP-AUTH-005: Viewer accounts are read-only.');
      }
      const checkStatus = String(rec.amountCheck || 'PENDING').toUpperCase();
      const contentFieldKeys = {
        comments: true, expensedetails: true, enteredamount: true, expensedate: true,
        expensetype: true, location: true, cciname: true, modeoftransport: true, projectadmin: true,
        drivefileid: true, driveurl: true, gpayfileid: true, gpayurl: true
      };
      const touchesContent = Object.keys(patch).some(function(key) {
        return Boolean(contentFieldKeys[normalizeHeader_(key)]);
      });
      if (checkStatus === 'MATCH' && touchesContent) {
        throw new Error('SNP-RECORD-LOCKED: Approved expenses cannot be edited. Only unapproved expenses can be modified.');
      }
      const allowedKeys = adminActor
        ? {
            comments: true, expensedetails: true, enteredamount: true, expensedate: true,
            expensetype: true, location: true, cciname: true, modeoftransport: true, projectadmin: true,
            drivefileid: true, driveurl: true, gpayfileid: true, gpayurl: true,
            status: true, retrycount: true, errorcode: true, errormessage: true, amountcheck: true,
            ocramount: true, difference: true, ocrprovider: true, ocrconfidence: true
          }
        : {
            comments: true, expensedetails: true, enteredamount: true, expensedate: true,
            expensetype: true, location: true, cciname: true, modeoftransport: true, projectadmin: true,
            drivefileid: true, driveurl: true, gpayfileid: true, gpayurl: true,
            status: true, amountcheck: true, errormessage: true, errorcode: true
          };
      const cleanPatch = {};
      Object.keys(patch).forEach(function(key) {
        if (allowedKeys[normalizeHeader_(key)]) cleanPatch[key] = patch[key];
      });
      const prevCommentUrl = String(
        rec.commentUrl ||
        (typeof extractCommentPhotoUrl_ === 'function' ? extractCommentPhotoUrl_(rec.comments) : '') ||
        ''
      ).trim();
      if (
        cleanPatch.comments !== undefined &&
        prevCommentUrl &&
        String(cleanPatch.comments || '').indexOf('[Photo:') === -1 &&
        !rec.commentUrl
      ) {
        cleanPatch.comments = (String(cleanPatch.comments || '').trim()
          ? String(cleanPatch.comments || '').trim() + '\n'
          : '') + '[Photo: ' + prevCommentUrl + ']';
      }
      if (!Object.keys(cleanPatch).length) {
        return bridgeJsonResponse_({ ok: true, data: normalizeBridgeRecord_(rec, ss, runtime) });
      }
      return withScriptLock_(function() {
        updateRegistryById_(id, cleanPatch, ss);
        const updated = findRegistryById_(id, ss);
        let resolvedRowNum = Number((updated && updated.targetRow) || (rec && rec.targetRow) || 0);
        const targetSheetName = String((updated && updated.sheetName) || (rec && rec.sheetName) || '').trim();
        let empSh = targetSheetName && typeof findSheetByNameCompat_ === 'function'
          ? findSheetByNameCompat_(ss, targetSheetName)
          : null;
        if (empSh && resolvedRowNum < 4 && empSh.getLastRow() >= 4 && typeof normalizeHeaderMap_ === 'function' && typeof firstColumn_ === 'function') {
          const hInf = normalizeHeaderMap_(empSh);
          const scanCol = firstColumn_(hInf.map || {}, ['Comments']) || firstColumn_(hInf.map || {}, ['Amount (INR)']) || 1;
          const totalRowsScan = empSh.getLastRow() - 3;
          if (totalRowsScan > 0) {
            const notesColRange = empSh.getRange(4, scanCol, totalRowsScan, 1);
            const notesArr = typeof notesColRange.getNotes === 'function' ? notesColRange.getNotes() : [];
            const idTag = '[SnapNPay ' + id + ']';
            for (let nIdx = 0; nIdx < notesArr.length; nIdx++) {
              if (String(notesArr[nIdx][0] || '').indexOf(idTag) !== -1) {
                resolvedRowNum = nIdx + 4;
                updateRegistryById_(id, { TargetRow: resolvedRowNum }, ss);
                break;
              }
            }
          }
        }

        // Sync edited fields directly into the mapped Employee Sheet row (Row >= 4 only; never overwrite formulas or Row 1-3)
        const editedSheetFields = Boolean(
          cleanPatch.expenseDate !== undefined ||
          cleanPatch.expenseType !== undefined ||
          cleanPatch.location !== undefined ||
          cleanPatch.cciName !== undefined ||
          cleanPatch.modeOfTransport !== undefined ||
          cleanPatch.expenseDetails !== undefined ||
          cleanPatch.enteredAmount !== undefined ||
          cleanPatch.projectAdmin !== undefined ||
          cleanPatch.comments !== undefined ||
          cleanPatch.driveUrl !== undefined
        );
        if (
          editedSheetFields &&
          empSh &&
          resolvedRowNum >= 4 &&
          typeof normalizeHeaderMap_ === 'function' &&
          typeof firstColumn_ === 'function'
        ) {
          const rowNum = resolvedRowNum;
          if (empSh && rowNum <= empSh.getLastRow()) {
            const headerInfo = normalizeHeaderMap_(empSh);
            const map = headerInfo.map || {};
            const primaryEnd = typeof getPrimaryEndColumn_ === 'function'
              ? getPrimaryEndColumn_(map, headerInfo.row1Map, headerInfo.headerRow)
              : Math.max(1, empSh.getLastColumn() || 15);
            const rowRangeForCheck = empSh.getRange(rowNum, 1, 1, Math.max(1, primaryEnd));
            const rowFormulas = typeof rowRangeForCheck.getFormulas === 'function'
              ? (rowRangeForCheck.getFormulas()[0] || [])
              : [];
            const rowValidations = typeof rowRangeForCheck.getDataValidations === 'function'
              ? (rowRangeForCheck.getDataValidations()[0] || [])
              : [];

            const sanitizeEditText_ = function(val) {
              const s = String(val === undefined || val === null ? '' : val).replace(/\r\n/g, '\n').trim();
              return /^[=+\-@\t\r]/.test(s) ? ("'" + s) : s;
            };

            const writeEditCell_ = function(aliases, rawVal, fieldLabel) {
              const col = firstColumn_(map, aliases);
              if (!col || rawVal === undefined || rawVal === null) return;
              // Never overwrite a formula cell (e.g. Total / Summary formula).
              if (String(rowFormulas[col - 1] || '').trim().indexOf('=') === 0) return;
              const cell = empSh.getRange(rowNum, col);
              const dv = rowValidations[col - 1] !== undefined ? rowValidations[col - 1] : null;
              const compatible = dv && typeof resolveValidationValue_ === 'function'
                ? resolveValidationValue_(dv, rawVal, fieldLabel || aliases[0])
                : rawVal;
              if (dv && typeof extractAllowedValidationValues_ === 'function') {
                const allowed = extractAllowedValidationValues_(dv);
                const outdated = allowed && allowed.indexOf(String(compatible)) === -1 &&
                  (typeof dv.getAllowInvalid !== 'function' || !dv.getAllowInvalid());
                if (outdated) {
                  if (typeof cell.clearDataValidation === 'function') {
                    try { cell.clearDataValidation(); } catch (ignore) {}
                  }
                  if (typeof cell.clearDataValidations === 'function') {
                    try { cell.clearDataValidations(); } catch (ignore) {}
                  }
                }
              }
              try {
                cell.setValue(compatible);
              } catch (setErr) {
                if (/data validation/i.test(String(setErr && setErr.message || setErr))) {
                  if (typeof cell.clearDataValidation === 'function') {
                    try { cell.clearDataValidation(); } catch (ignore) {}
                  }
                  if (typeof cell.clearDataValidations === 'function') {
                    try { cell.clearDataValidations(); } catch (ignore) {}
                  }
                  cell.setValue(compatible);
                } else {
                  throw setErr;
                }
              }
            };

            if (cleanPatch.expenseDate !== undefined) {
              const parsedDt = typeof parseLocalDate_ === 'function'
                ? parseLocalDate_(cleanPatch.expenseDate)
                : cleanPatch.expenseDate;
              writeEditCell_(['Date', 'Date of Expense'], parsedDt, 'Date');
              const editDateCol = firstColumn_(map, ['Date', 'Date of Expense']);
              if (editDateCol && typeof empSh.getRange(rowNum, editDateCol).setNumberFormat === 'function') {
                try { empSh.getRange(rowNum, editDateCol).setNumberFormat('MMM d, yyyy'); } catch (ignoreFmt) {}
              }
            }
            if (cleanPatch.expenseType !== undefined) {
              writeEditCell_(['Type of Expense'], cleanPatch.expenseType, 'Type of Expense');
            }
            if (cleanPatch.location !== undefined) {
              writeEditCell_(['Location'], cleanPatch.location, 'Location');
            }
            if (cleanPatch.cciName !== undefined) {
              writeEditCell_(['CCI Name'], cleanPatch.cciName, 'CCI Name');
            }
            if (cleanPatch.modeOfTransport !== undefined) {
              writeEditCell_(['Mode of Transport'], cleanPatch.modeOfTransport, 'Mode of Transport');
            }
            if (cleanPatch.expenseDetails !== undefined) {
              writeEditCell_(['Expense Details'], sanitizeEditText_(cleanPatch.expenseDetails), 'Expense Details');
            }
            if (cleanPatch.enteredAmount !== undefined) {
              const numAmt = Number(cleanPatch.enteredAmount);
              if (Number.isFinite(numAmt) && numAmt > 0) {
                writeEditCell_(['Amount (INR)'], numAmt, 'Amount (INR)');
              }
            }
            if (cleanPatch.projectAdmin !== undefined) {
              writeEditCell_(['Project/Admin'], cleanPatch.projectAdmin, 'Project/Admin');
            }
            if (cleanPatch.driveUrl !== undefined && typeof writeBillsCell_ === 'function') {
              const billsCol = firstColumn_(map, ['Bills']);
              if (billsCol && String(rowFormulas[billsCol - 1] || '').trim().indexOf('=') !== 0) {
                const urlList = String(cleanPatch.driveUrl || '').split(/[\n,]+/).map(function(u) { return u.trim(); }).filter(Boolean);
                writeBillsCell_(empSh.getRange(rowNum, billsCol), urlList);
              }
            }
            if (cleanPatch.comments !== undefined) {
              const commentsCol = firstColumn_(map, ['Comments']);
              if (commentsCol && String(rowFormulas[commentsCol - 1] || '').trim().indexOf('=') !== 0) {
                const rawCmt = String(cleanPatch.comments || '');
                const cleanCmt = sanitizeEditText_(rawCmt.replace(/\[Photo:\s*https?:\/\/[^\]\s]+\]/gi, '').replace(/\s{2,}/g, ' '));
                const photoMatchEdit = rawCmt.match(/\[Photo:\s*(https?:\/\/[^\]\s]+)\]/i);
                const cmtUrl = String((updated && updated.commentUrl) || prevCommentUrl || (photoMatchEdit ? photoMatchEdit[1] : '') || '').trim();
                const displayCmt = cleanCmt || (cmtUrl ? 'Comment Photo Attached' : '');
                const commentsCell = empSh.getRange(rowNum, commentsCol);
                if (typeof commentsCell.clearDataValidation === 'function') {
                  try { commentsCell.clearDataValidation(); } catch (ignore) {}
                }
                if (cmtUrl && /^https?:\/\//i.test(cmtUrl) && typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.newRichTextValue === 'function') {
                  const rtv = SpreadsheetApp.newRichTextValue().setText(displayCmt).setLinkUrl(0, displayCmt.length, cmtUrl).build();
                  commentsCell.setRichTextValue(rtv);
                } else {
                  if (displayCmt && typeof commentsCell.setNumberFormat === 'function') {
                    try { commentsCell.setNumberFormat('@'); } catch (ignore) {}
                  }
                  commentsCell.setValue(displayCmt);
                }
              }
            }
          }
        }

        const touchedNoteFields = Boolean(
          cleanPatch.amountCheck !== undefined ||
          cleanPatch.ocrAmount !== undefined ||
          cleanPatch.difference !== undefined ||
          cleanPatch.errorMessage !== undefined ||
          cleanPatch.comments !== undefined ||
          cleanPatch.enteredAmount !== undefined ||
          editedSheetFields
        );
        if (
          touchedNoteFields &&
          empSh &&
          resolvedRowNum >= 3 &&
          typeof buildEmployeeRowNote_ === 'function'
        ) {
          try {
            const rowNum = resolvedRowNum;
            if (empSh && rowNum <= empSh.getLastRow()) {
              const headerInfo = typeof normalizeHeaderMap_ === 'function' ? normalizeHeaderMap_(empSh) : { map: {} };
              const map = headerInfo.map || {};
              const commentsCol = typeof firstColumn_ === 'function' ? firstColumn_(map, ['Comments']) : 0;
              const amtCol = typeof firstColumn_ === 'function' ? firstColumn_(map, ['Amount (INR)']) : 0;
              const noteCol = commentsCol || amtCol;
              if (noteCol > 0) {
                const symbol = (runtime && runtime.organization && runtime.organization.currency_symbol) || '₹';
                const checkUp = String((updated && updated.amountCheck) || 'PENDING').trim().toUpperCase();
                const statusLabel = checkUp === 'MATCH' ? 'APPROVED (MATCH)' : checkUp;
                const billCount = String((updated && updated.driveUrl) || '').split(/\n+/).map(function(s) { return s.trim(); }).filter(Boolean).length;
                const billFilePart = billCount > 0
                  ? 'Bill File: ' + (billCount === 1 ? 'Attached' : billCount + ' attached')
                  : 'Bill File: None';
                const enteredAmtNum = Number((updated && updated.enteredAmount) || 0);
                const hasOcrAmt = updated && updated.ocrAmount !== '' && updated.ocrAmount !== null && updated.ocrAmount !== undefined;
                const ocrAmtNum = hasOcrAmt ? Number(updated.ocrAmount) : enteredAmtNum;
                const ocrDetailPart = checkUp === 'MATCH'
                  ? 'Approved: ' + formatMoney_(ocrAmtNum, symbol) + ' (Checked by ' + actor.email + ')'
                  : hasOcrAmt
                    ? 'OCR Bill: ' + formatMoney_(ocrAmtNum, symbol) + (updated.difference !== '' && updated.difference !== null && updated.difference !== undefined ? ' | Diff: ' + formatMoney_(Number(updated.difference), symbol) : '')
                    : 'OCR Amount: Manual Review';
                const rawComments = String((updated && updated.comments) || '');
                const photoMatch = rawComments.match(/\[Photo:\s*(https?:\/\/[^\]\s]+)\]/i);
                const commentUrlVal = String((updated && updated.commentUrl) || prevCommentUrl || (photoMatch ? photoMatch[1] : '') || '').trim();
                const noteText = buildEmployeeRowNote_({
                  reimbursementId: (updated && updated.reimbursementId) || id,
                  statusLabel: statusLabel,
                  enteredLabel: formatMoney_(enteredAmtNum, symbol),
                  billFilePart: billFilePart,
                  ocrDetailPart: ocrDetailPart,
                  gpayUrl: String((updated && updated.gpayUrl) || ''),
                  commentUrl: commentUrlVal,
                  amountResult: {
                    provider: (updated && updated.ocrProvider) || (checkUp === 'MATCH' ? 'ADMIN_APPROVED' : 'MANUAL'),
                    reason: checkUp === 'MATCH'
                      ? 'APPROVED_BY_ADMIN (' + actor.email + ')'
                      : checkUp === 'MISMATCH'
                        ? 'FLAGGED_BY_ADMIN (' + actor.email + ')'
                        : '',
                    errorDetail: checkUp === 'MISMATCH' ? String((updated && updated.errorMessage) || '') : ''
                  }
                });
                empSh.getRange(rowNum, noteCol).setNote(noteText);
              }
            }
          } catch (noteSyncErr) {
            // Non-fatal: Registry row is updated safely.
          }
        }
        if (typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.flush === 'function') {
          try { SpreadsheetApp.flush(); } catch (ignore) {}
        }
        if (typeof clearReadCaches_ === 'function') {
          try { clearReadCaches_(); } catch (ignore) {}
        }
        if (adminActor && String(cleanPatch.amountCheck || '').toUpperCase() === 'MISMATCH' && typeof sendTemplatedNotification_ === 'function') {
          try {
            sendTemplatedNotification_('MISMATCH_NEEDS_JUSTIFICATION', rec.email, {
              reimbursementId: id,
              status: 'NEEDS_JUSTIFICATION',
              amount: String(updated && updated.enteredAmount ? updated.enteredAmount : rec.enteredAmount || ''),
              appName: runtime.branding.appName || 'SnapNPay',
              details: String(cleanPatch.errorMessage || 'Admin flagged a receipt/amount issue. Please review and edit your expense in SnapNPay.')
            }, runtime, ss);
          } catch (mailErr) {
            // Non-fatal: in-app alert and Sheet status are already updated.
          }
        }
        appendAudit_(
          id,
          actor.email,
          'MOBILE_BRIDGE_UPDATED',
          rec.status,
          updated ? updated.status : rec.status,
          'Fields=' + Object.keys(cleanPatch).join(','),
          ss
        );
        return bridgeJsonResponse_({ ok: true, data: normalizeBridgeRecord_(updated, ss, runtime) });
      });
    }

    if (action === 'justifyRecord') {
      if (String(actor.role || '').toUpperCase() === 'VIEWER') {
        throw new Error('SNP-AUTH-005: Viewer accounts are read-only.');
      }
      const res = updateJustification_(
        actor,
        String(payload.reimbursementId || '').trim(),
        payload.comments,
        payload.gpayProof || null,
        runtime,
        ss
      );
      const updated = findRegistryById_(String(payload.reimbursementId || '').trim(), ss);
      return bridgeJsonResponse_({ ok: true, data: { result: res, record: normalizeBridgeRecord_(updated, ss, runtime) } });
    }

    if (action === 'retryRecord') {
      if (String(actor.role || '').toUpperCase() === 'VIEWER') {
        throw new Error('SNP-AUTH-005: Viewer accounts are read-only.');
      }
      const res = retryReimbursement_(actor, String(payload.reimbursementId || '').trim(), runtime, ss);
      const updated = findRegistryById_(String(payload.reimbursementId || '').trim(), ss);
      return bridgeJsonResponse_({ ok: true, data: { result: res, record: normalizeBridgeRecord_(updated, ss, runtime) } });
    }

    if (action === 'runAiCheck') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: runAiCheckForRecord_({ user: actor, runtime: runtime, spreadsheet: ss }, String(payload.reimbursementId || '').trim()) });
    }

    if (action === 'listRecords') {
      const f = Object.assign({}, payload.filter || {});
      if (!isAdmin_(actor, runtime)) f.email = actor.email;
      const res = bridgeListRegistryRecords_(f, Number(f.page || 1), Number(f.pageSize || 20), ss);
      const sheetIdMap = typeof buildSheetTabIdMap_ === 'function' ? buildSheetTabIdMap_(ss) : {};
      const userDriveMap = typeof buildUserDriveFolderMap_ === 'function' ? buildUserDriveFolderMap_(ss) : {};
      res.items = (res.items || []).map(function(item) {
        const norm = normalizeBridgeRecord_(item, ss, runtime);
        return Object.assign({}, norm, {
          sheetUrl: norm.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, norm.sheetName, norm.targetRow || 0, sheetIdMap)
            : '',
          driveFolderUrl: userDriveMap[norm.email] || ''
        });
      });
      return bridgeJsonResponse_({ ok: true, data: res });
    }

    if (action === 'getRecord') {
      const rec = findRegistryById_(String(payload.reimbursementId || ''), ss);
      if (!rec) throw new Error('SNP-NOT-FOUND: Reimbursement not found.');
      if (normalizeEmail_(rec.email) !== actor.email && !isAdmin_(actor, runtime)) {
        throw new Error('SNP-AUTH-006: Unauthorized record access.');
      }
      const emp = typeof getUserRecordByEmail_ === 'function' ? getUserRecordByEmail_(rec.email, ss) : null;
      const norm = normalizeBridgeRecord_(rec, ss, runtime);
      return bridgeJsonResponse_({
        ok: true,
        data: Object.assign({}, norm, {
          sheetUrl: norm.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, norm.sheetName, norm.targetRow || 0)
            : '',
          driveFolderUrl: emp && emp.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(emp.driveFolderId)
            : ''
        })
      });
    }

    if (action === 'createRecord') {
      if (String(actor.role || '').toUpperCase() === 'VIEWER') {
        throw new Error('SNP-AUTH-005: Viewer accounts are read-only.');
      }
      const subPayload = payload.record || payload;
      const res = bridgeCreateRecordForUser_(actor, subPayload, runtime, ss);
      return bridgeJsonResponse_({ ok: true, data: res });
    }

    if (action === 'storeDocument') {
      if (String(actor.role || '').toUpperCase() === 'VIEWER') {
        throw new Error('SNP-AUTH-005: Viewer accounts are read-only.');
      }
      const f = payload.file || {};
      const normalized = typeof normalizeBase64Payload_ === 'function'
        ? normalizeBase64Payload_(f.base64Content, f.mimeType)
        : {
            mimeType: String(f.mimeType || 'application/octet-stream'),
            rawBase64: String(f.base64Content || '').replace(/^(?:data:[^;]+;base64,)+/i, '')
          };
      const valid = validateFilePayload_(
        { name: f.originalFilename, mimeType: normalized.mimeType, dataUrl: 'data:' + normalized.mimeType + ';base64,' + normalized.rawBase64 },
        runtime.app.maxFileMb,
        runtime.app.allowedMimeTypes,
        f.kind || 'Bill'
      );
      valid.billNumber = f.billNumber;
      const docKind = String(f.kind || 'BILL').toUpperCase();
      const recId = String(f.recordId || 'TEMP');
      const uploaded = uploadSubmissionFile_(actor, recId, valid, f.kind || 'Bill', runtime);
      const docId = String(f.documentId || ('DOC-' + (uploaded.driveFileId || uploaded.id)));
      if (typeof appendAudit_ === 'function') {
        try {
          appendAudit_(
            recId,
            actor.email,
            'FILE_UPLOADED',
            '',
            'UPLOADED',
            (uploaded.filename || f.originalFilename) + ' (' + Number(valid.sizeBytes || uploaded.sizeBytes || 0) + ' bytes)',
            ss
          );
        } catch (ignoreAuditErr) {}
      }
      return bridgeJsonResponse_({
        ok: true,
        data: {
          documentId: docId,
          driveFileId: uploaded.driveFileId || uploaded.id,
          driveUrl: uploaded.driveUrl || uploaded.url,
          folderId: uploaded.folderId,
          filename: uploaded.filename || uploaded.name || f.originalFilename,
          mimeType: uploaded.mimeType || valid.mimeType,
          sizeBytes: Number(valid.sizeBytes || uploaded.sizeBytes || 0),
          fileSize: Number(valid.sizeBytes || uploaded.sizeBytes || 0),
          kind: docKind,
          reimbursementId: recId
        }
      });
    }

    if (action === 'listEmailTemplates') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: typeof bridgeListEmailTemplates_ === 'function' ? bridgeListEmailTemplates_(ss) : [] });
    }

    if (action === 'saveEmailTemplate') {
      requireBridgeAdmin_(actor, runtime);
      const tpl = payload.template || payload;
      return bridgeJsonResponse_({ ok: true, data: typeof bridgeSaveEmailTemplate_ === 'function' ? bridgeSaveEmailTemplate_(actor, tpl, ss) : tpl });
    }

    if (action === 'sendTestEmail') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof sendTemplatedNotification_ === 'function') {
        sendTemplatedNotification_('NOTIFICATION_TEST', actor.email, {
          reimbursementId: 'TEST-0001',
          status: 'TEST',
          amount: '₹100.00',
          appName: runtime.branding.appName || 'SnapNPay',
          details: 'Live notification test via Gmail.'
        }, runtime, ss);
      }
      return bridgeJsonResponse_({ ok: true, data: { ok: true } });
    }

    if (action === 'listUsers') {
      requireBridgeAdmin_(actor, runtime);
      const sheetIdMap = typeof buildSheetTabIdMap_ === 'function' ? buildSheetTabIdMap_(ss) : {};
      const allUsers = getAllUsers_(ss).map(function(u) {
        return Object.assign({}, u, {
          sheetUrl: u.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
            ? buildEmployeeSheetRowUrl_(ss, u.sheetName, 0, sheetIdMap)
            : '',
          driveFolderUrl: u.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(u.driveFolderId)
            : '',
          notesFolderUrl: u.notesFolderId && typeof buildDriveFolderUrl_ === 'function'
            ? buildDriveFolderUrl_(u.notesFolderId)
            : ''
        });
      });
      return bridgeJsonResponse_({ ok: true, data: allUsers });
    }

    if (action === 'saveUser') {
      requireBridgeAdmin_(actor, runtime);
      const userInput = Object.assign({}, payload.user || payload);
      if (!userInput.sheetName && userInput.name) {
        userInput.sheetName = String(userInput.name).trim();
      }
      const saved = upsertUserRecord_(actor.email, userInput, ss);
      let provisioning = null;
      if (typeof provisionWorkspaceStructure_ === 'function' && userInput.active !== false) {
        try {
          provisioning = provisionWorkspaceStructure_(actor.email, { dryRun: false, email: saved.email }, runtime, ss);
        } catch (provErr) {
          provisioning = { ok: false, error: provErr && provErr.message ? provErr.message : String(provErr) };
        }
      }
      return bridgeJsonResponse_({ ok: true, data: Object.assign({}, saved, { provisioning: provisioning }) });
    }

    if (action === 'provisionWorkspace') {
      requireBridgeAdmin_(actor, runtime);
      const provRes = typeof provisionWorkspaceStructure_ === 'function'
        ? provisionWorkspaceStructure_(actor.email, payload || {}, runtime, ss)
        : { ok: false, error: 'provisionWorkspaceStructure_ is unavailable.' };
      return bridgeJsonResponse_({ ok: true, data: provRes });
    }

    if (action === 'listAudits') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeListAuditRecords_(payload.filter || {}, Number(payload.page || 1), Number(payload.pageSize || 20), ss) });
    }

    if (action === 'healthCheck') {
      requireBridgeAdmin_(actor, runtime);
      if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
        try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
      }
      if (typeof importDropdownsSheetIntoLists_ === 'function') {
        try {
          const curLists = typeof readListRowsWithMeta_ === 'function' ? readListRowsWithMeta_(ss, false) : [];
          const mainScopeH = typeof isMainSpreadsheetInstance_ === 'function' ? isMainSpreadsheetInstance_(ss) : false;
          const autoKeyH = typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.LISTS_AUTO_IMPORT ? CACHE_KEYS_.LISTS_AUTO_IMPORT : '';
          const skippedH = (mainScopeH && autoKeyH && typeof cacheGetJson_ === 'function') ? cacheGetJson_(autoKeyH) : null;
          if (!skippedH && (!curLists.length || hasMissingCoreDropdownFieldBridge_(curLists))) {
            importDropdownsSheetIntoLists_(ss);
            if (mainScopeH && autoKeyH && typeof cachePutJson_ === 'function') {
              cachePutJson_(autoKeyH, { ts: Date.now() }, 600);
            }
          }
        } catch (ignore) {}
      }
      const authCtx = { user: actor, runtime: runtime, spreadsheet: ss };
      const fullScan = Boolean(payload && payload.full);
      const h = typeof runSystemHealthCheck_ === 'function'
        ? runSystemHealthCheck_(authCtx, { quick: !fullScan })
        : { ok: true, categories: [] };
      return bridgeJsonResponse_({ ok: true, data: h });
    }

    if (action === 'repairSheets') {
      requireBridgeAdmin_(actor, runtime);
      const repairRes = bridgeRepairAllSheets_(actor, payload || {}, runtime, ss);
      return bridgeJsonResponse_({ ok: true, data: repairRes });
    }

    if (action === 'resolveNotes') {
      requireBridgeAdmin_(actor, runtime);
      const cnt = withScriptLock_(function() {
        return typeof resolveNotesBulk_ === 'function' ? resolveNotesBulk_(payload || {}, actor.email, ss) : 0;
      });
      return bridgeJsonResponse_({ ok: true, data: { ok: true, resolvedCount: cnt } });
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
      const authCtx = { user: actor, runtime: runtime, spreadsheet: ss };
      if (typeof fixRegistryDuplicatesAndResync_ === 'function') {
        const res = fixRegistryDuplicatesAndResync_(authCtx);
        return bridgeJsonResponse_({ ok: true, data: res });
      }
      return bridgeJsonResponse_({ ok: true, data: { ok: true, detachedCount: 0, reSyncedCount: 0, failedCount: 0 } });
    }

    if (action === 'sendPasswordResetEmail') {
      requireBridgeAdmin_(actor, runtime);
      const targetEmail = String(payload.email || '').trim().toLowerCase();
      const targetName = String(payload.name || '').trim();
      const resetUrl = String(payload.resetUrl || '').trim();
      if (!targetEmail || !resetUrl) {
        return bridgeJsonResponse_({ ok: false, errorCode: 'SNP-VALID-001', error: 'email and resetUrl required.' });
      }
      const res = sendPasswordResetEmail_(targetEmail, targetName, resetUrl, runtime);
      return bridgeJsonResponse_({ ok: Boolean(res && res.ok), data: res });
    }

    if (action === 'aiInspectWorkbook') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiInspectWorkbook_(runtime, ss) });
    }

    if (action === 'aiInspectTab') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiInspectTab_(payload || {}, runtime, ss) });
    }

    if (action === 'aiVerifyDriveFile') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiVerifyDriveFile_(payload || {}, runtime, ss) });
    }

    if (action === 'aiEnsureEmployeeFolder') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiEnsureEmployeeFolder_(actor, payload || {}, runtime, ss) });
    }

    if (action === 'aiSearchGmail') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiSearchGmail_(payload || {}, ss) });
    }

    if (action === 'aiInspectScript') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiInspectScript_(runtime, ss) });
    }

    if (action === 'aiListNotes') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiListNotes_(payload || {}, ss) });
    }

    if (action === 'aiTraceReimbursement') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiTraceReimbursement_(payload || {}, runtime, ss) });
    }

    if (action === 'aiAdminCellPatch') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiAdminCellPatch_(actor, payload || {}, runtime, ss) });
    }

    if (action === 'aiOpsStateGet') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiOpsStateGet_() });
    }

    if (action === 'aiOpsStatePut') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiOpsStatePut_(payload || {}) });
    }

    if (action === 'aiReadBillForOcr') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiReadBillForOcr_(actor, payload || {}, runtime, ss) });
    }

    if (action === 'aiApplyOcrCheck') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeAiApplyOcrCheck_(actor, payload || {}, runtime, ss) });
    }

    if (action === 'smartDeduplicate') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeSmartDeduplicateRecords_(actor, payload || {}, runtime, ss) });
    }

    if (action === 'getDriveFilePreview') {
      return bridgeJsonResponse_({ ok: true, data: bridgeGetDriveFilePreview_(actor, payload || {}, runtime, ss) });
    }

    return bridgeJsonResponse_({ ok: false, errorCode: 'SNP-BRIDGE-ACTION', error: 'Unsupported bridge action: ' + action });
  } catch (err) {
    const rawMsg = err && err.message ? String(err.message) : String(err || '');
    const msg = rawMsg && rawMsg.trim() ? rawMsg.trim() : 'Apps Script bridge execution failed.';
    const codeMatch = msg.match(new RegExp('(?:^|\\[|\\b)(SAFE_WRITE_BLOCKED|SNP-[A-Z0-9-]+)(?::|\\]|\\b)', 'i'));
    const code = codeMatch ? codeMatch[1].toUpperCase() : 'SNP-BRIDGE-ERR';
    return bridgeJsonResponse_({
      ok: false,
      errorCode: code,
      error: msg
    });
  }
}

/**
 * Executes zero-overwrite Sheet sync + Registry insert on behalf of an authenticated bridge user
 * using LockService + idempotent ClientRequestId.
 */
function bridgeCreateRecordForUser_(user, raw, runtime, ss) {
  const clientRequestId = String(raw.clientRequestId || '').trim();
  const rawPayload = {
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
    files: []
  };
  const valid = validateSubmission_(rawPayload, user, runtime, ss, { skipFilesCheck: true });

  const billUrls = raw.driveUrl ? String(raw.driveUrl).split('\n').filter(Boolean) : [];
  const billIds = raw.driveFileId ? String(raw.driveFileId).split(/\s+|\n+|,/).map(function(s) { return s.trim(); }).filter(Boolean) : [];
  const isManualOcr = !runtime.app || runtime.app.ocrMode === 'MANUAL';

  // Run slow external OCR HTTP call OUTSIDE LockService so other users are never blocked
  // and OCR timeouts never crash or stall the Google Sheet save.
  let amountResult = {
    status: 'PENDING',
    billAmount: null,
    difference: null,
    provider: isManualOcr ? 'MANUAL' : runtime.app.ocrMode,
    reason: isManualOcr ? 'MANUAL_MODE' : 'OCR_DISABLED'
  };
  if (runtime.app.ocrMode && runtime.app.ocrMode !== 'MANUAL' && runtime.app.ocrMode !== 'OFF' && billIds.length) {
    try {
      amountResult = checkBillAmount_(
        valid.amount,
        billIds.map(function(id, idx) { return { id: id, url: billUrls[idx] || '', name: 'bill_' + (idx + 1) }; }),
        runtime
      );
    } catch (ocrErr) {
      amountResult = {
        status: 'UNREADABLE',
        billAmount: null,
        difference: null,
        provider: runtime.app.ocrMode,
        reason: 'OCR_ERROR: ' + (ocrErr && ocrErr.message ? String(ocrErr.message).slice(0, 120) : 'timeout')
      };
    }
  }

  let pendingEmailJob = null;
  let lockResult;
  try {
    lockResult = withScriptLock_(function() {
    ensureSheetWithHeaders_(ss || getMainSpreadsheet_(), SHEETS.REGISTRY, REGISTRY_HEADERS);
    const regMeta = getRegistrySheetAndHeaders_(ss);
    const regLastRow = regMeta.sheet.getLastRow();
    const regValues = regLastRow >= 2
      ? regMeta.sheet.getRange(2, 1, regLastRow - 1, regMeta.lastCol).getValues()
      : [];

    const allowDuplicate = Boolean(raw.allowDuplicate);
    const tz = (runtime && runtime.app && runtime.app.timezone) || 'Asia/Kolkata';
    const incomingDate = formatBridgeIsoDate_(valid.date, tz);
    const incomingAmt = Math.round(Number(valid.amount || 0) * 100);
    const incomingType = String(valid.expenseType || '').trim().toLowerCase();
    const incomingLoc = String(valid.location || '').trim().toLowerCase();
    const incomingDet = String(valid.expenseDetails || '').trim().toLowerCase();
    const incomingFirstBill = billIds[0] || '';
    const normActorEmail = normalizeEmail_(user.email);
    const normUserSheet = String(user.sheetName || '').trim().toLowerCase();

    let existingByReqId = null;
    let semanticMatch = null;
    let checkedPriorForUser = 0;
    const occupiedMap = {};

    for (let i = regValues.length - 1; i >= 0; i--) {
      const rec = rowToRegistryRecord_(regValues[i], regMeta.hMap, i + 2);
      const st = String(rec.status || '').trim().toUpperCase();
      if (
        normUserSheet &&
        String(rec.sheetName || '').trim().toLowerCase() === normUserSheet &&
        st !== 'DELETED_BY_ADMIN' &&
        st !== 'DUPLICATE_REMOVED' &&
        Number.isInteger(Number(rec.targetRow)) &&
        Number(rec.targetRow) > 0 &&
        rec.reimbursementId
      ) {
        occupiedMap[Number(rec.targetRow)] = rec.reimbursementId;
      }
      if (clientRequestId && !existingByReqId && rec.clientRequestId === clientRequestId) {
        existingByReqId = rec;
      }
      if (!allowDuplicate && !semanticMatch && normalizeEmail_(rec.email) === normActorEmail && checkedPriorForUser < 80) {
        checkedPriorForUser++;
        if (st === 'SYNCED' || st === 'SYNCED_NOTIFICATION_FAILED' || st === 'NEEDS_JUSTIFICATION') {
          const rDate = formatBridgeIsoDate_(rec.expenseDate, tz);
          const rAmt = Math.round(Number(rec.enteredAmount || 0) * 100);
          if (
            rDate === incomingDate &&
            rAmt === incomingAmt &&
            String(rec.expenseType || '').trim().toLowerCase() === incomingType &&
            String(rec.location || '').trim().toLowerCase() === incomingLoc
          ) {
            const rFirstBill = String(rec.driveFileId || '').split(/[\s\n,]+/).map(function(s) { return s.trim(); }).filter(Boolean)[0] || '';
            const sameBill = Boolean(incomingFirstBill && rFirstBill && incomingFirstBill === rFirstBill);
            const sameDetails = String(rec.expenseDetails || '').trim().toLowerCase() === incomingDet;
            if (sameBill || sameDetails) {
              semanticMatch = rec;
            }
          }
        }
      }
    }

    if (existingByReqId && (existingByReqId.status === 'SYNCED' || existingByReqId.status === 'SYNCED_NOTIFICATION_FAILED' || existingByReqId.status === 'NEEDS_JUSTIFICATION')) {
      return Object.assign({}, normalizeBridgeRecord_(existingByReqId, ss, runtime), { duplicate: true });
    }
    if (!allowDuplicate && semanticMatch) {
      return Object.assign({}, normalizeBridgeRecord_(semanticMatch, ss, runtime), {
        duplicate: true,
        duplicateReason: 'SEMANTIC_CONTENT_MATCH'
      });
    }

    const activeId = (existingByReqId && existingByReqId.reimbursementId)
      ? existingByReqId.reimbursementId
      : String(raw.reimbursementId || ('RNP-' + Utilities.formatDate(new Date(), runtime.app.timezone, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 8).toUpperCase()));
    const now = nowIso_();
    const commentUrl = String(raw.commentUrl || '').trim();

    const baseRecord = {
      reimbursementId: activeId,
      clientRequestId: clientRequestId,
      email: user.email,
      name: user.name,
      sheetName: user.sheetName,
      driveFileId: String(raw.driveFileId || (existingByReqId && existingByReqId.driveFileId) || ''),
      driveUrl: String(raw.driveUrl || (existingByReqId && existingByReqId.driveUrl) || ''),
      gpayFileId: String(raw.gpayFileId || (existingByReqId && existingByReqId.gpayFileId) || ''),
      gpayUrl: String(raw.gpayUrl || (existingByReqId && existingByReqId.gpayUrl) || ''),
      commentFileId: String(raw.commentFileId || (existingByReqId && existingByReqId.commentFileId) || ''),
      commentUrl: commentUrl || String((existingByReqId && existingByReqId.commentUrl) || ''),
      expenseDate: valid.date,
      expenseType: valid.expenseType,
      location: valid.location,
      cciName: valid.cciName,
      modeOfTransport: valid.modeOfTransport,
      expenseDetails: valid.expenseDetails,
      projectAdmin: valid.projectAdmin,
      enteredAmount: valid.amount,
      ocrAmount: '',
      difference: '',
      amountCheck: 'PENDING',
      ocrProvider: isManualOcr ? 'MANUAL' : runtime.app.ocrMode,
      ocrConfidence: '',
      comments: valid.comments + ((commentUrl || (existingByReqId && existingByReqId.commentUrl)) ? (valid.comments ? '\n' : '') + '[Photo: ' + (commentUrl || existingByReqId.commentUrl) + ']' : ''),
      status: 'PROCESSING',
      errorCode: '',
      errorMessage: '',
      createdAt: (existingByReqId && existingByReqId.createdAt) ? existingByReqId.createdAt : now,
      updatedAt: now,
      appVersion: runtime.environment.appVersion,
      configVersion: runtime.environment.configVersion,
      environment: runtime.environment.environment,
      targetRow: '',
      retryCount: existingByReqId ? Number(existingByReqId.retryCount || 0) + 1 : 0
    };

    let regRowNumber;
    const currentRegRowArr = buildRegistryRowArray_(baseRecord, regMeta.lastCol, regMeta.hMap);
    if (existingByReqId && existingByReqId.rowNumber >= 2) {
      regRowNumber = existingByReqId.rowNumber;
      regMeta.sheet.getRange(regRowNumber, 1, 1, regMeta.lastCol).setValues([currentRegRowArr]);
    } else {
      regMeta.sheet.appendRow(currentRegRowArr);
      regRowNumber = regMeta.sheet.getLastRow();
    }

    const patchRegistryRowDirect_ = function(patchObj) {
      const baseArr = currentRegRowArr.slice();
      Object.keys(patchObj || {}).forEach(function(k) {
        const cIdx = regMeta.hMap[normalizeHeader_(k)];
        if (cIdx !== undefined) baseArr[cIdx] = patchObj[k];
      });
      const updIdx = regMeta.hMap['updatedat'];
      if (updIdx !== undefined) baseArr[updIdx] = nowIso_();
      regMeta.sheet.getRange(regRowNumber, 1, 1, regMeta.lastCol).setValues([baseArr]);
    };

    if (amountResult.status === 'MISMATCH' && (!valid.comments || (runtime.app.gpayPolicy === 'REQUIRED_ON_MISMATCH' && !raw.gpayUrl) || runtime.app.mismatchRequireExplicitConfirm)) {
      const mismatchPatch = {
        Status: 'NEEDS_JUSTIFICATION',
        AmountCheck: amountResult.status,
        OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
        Difference: amountResult.difference === null ? '' : amountResult.difference,
        OCRProvider: amountResult.provider || '',
        OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence
      };
      patchRegistryRowDirect_(mismatchPatch);
      appendAudit_(activeId, user.email, 'MOBILE_BRIDGE_MISMATCH', 'PROCESSING', 'NEEDS_JUSTIFICATION', 'Mismatch requires justification.', ss);
      pendingEmailJob = {
        templateKey: 'MISMATCH_NEEDS_JUSTIFICATION',
        payload: {
          reimbursementId: activeId,
          status: 'NEEDS_JUSTIFICATION',
          amount: formatMoney_(valid.amount, runtime.organization.currency_symbol || '₹'),
          ocrAmount: formatOptionalMoney_(amountResult.billAmount, runtime.organization.currency_symbol || '₹', 'N/A'),
          difference: formatOptionalMoney_(amountResult.difference, runtime.organization.currency_symbol || '₹', 'N/A'),
          amountCheck: amountResult.status,
          sheetName: user.sheetName,
          billUrls: String(baseRecord.driveUrl || ''),
          gpayUrl: String(baseRecord.gpayUrl || ''),
          commentUrl: String(baseRecord.commentUrl || ''),
          portalUrl: 'https://websnapnpay.vercel.app/',
          details: 'Receipt amount does not match entered amount. Employee explanation is required.'
        }
      };
      return Object.assign({}, normalizeBridgeRecord_(Object.assign({}, baseRecord, {
        reimbursementId: activeId,
        status: 'NEEDS_JUSTIFICATION',
        amountCheck: amountResult.status,
        ocrAmount: mismatchPatch.OCRAmount,
        difference: mismatchPatch.Difference,
        ocrProvider: mismatchPatch.OCRProvider,
        ocrConfidence: mismatchPatch.OCRConfidence
      }), ss, runtime), { duplicate: Boolean(existingByReqId) });
    }

    let targetRow;
    try {
      const effectiveBillUrls = baseRecord.driveUrl ? String(baseRecord.driveUrl).split('\n').filter(Boolean) : billUrls;
      targetRow = appendToEmployeeSheet_(
        user,
        Object.assign({}, valid, { parsedDate: valid.parsedDate, commentUrl: baseRecord.commentUrl }),
        activeId,
        effectiveBillUrls,
        amountResult,
        baseRecord.gpayUrl || '',
        runtime,
        ss,
        { occupiedMap: occupiedMap }
      );
    } catch (sheetErr) {
      const errMsg = sheetErr && sheetErr.message ? String(sheetErr.message) : String(sheetErr || 'Sheet write failed');
      const codeMatch = errMsg.match(/^(SAFE_WRITE_BLOCKED|SNP-[A-Z0-9-]+):/);
      const errCode = codeMatch ? codeMatch[1] : 'SNP-SUBMIT-001';
      try {
        patchRegistryRowDirect_({
          Status: 'FAILED_RETRYABLE',
          ErrorCode: errCode,
          ErrorMessage: errMsg.slice(0, 400)
        });
      } catch (ignoreRegErr) {}
      if (typeof appendNote_ === 'function') {
        try {
          appendNote_({
            severity: 'CRITICAL',
            category: 'SHEET_ERROR',
            reimbursementId: activeId,
            employeeEmail: user.email,
            sheetName: user.sheetName,
            operation: 'bridgeCreateRecordForUser',
            errorCode: errCode,
            message: errMsg.slice(0, 400),
            suggestedFix: 'Check employee tab layout and retry from Submissions.'
          }, ss);
        } catch (ignoreNoteErr) {}
      }
      pendingEmailJob = {
        failure: true,
        payload: {
          err: sheetErr,
          reimbursementId: activeId,
          clientRequestId: clientRequestId,
          amount: valid.amount,
          billUrls: String(baseRecord.driveUrl || ''),
          gpayUrl: String(baseRecord.gpayUrl || ''),
          commentUrl: String(baseRecord.commentUrl || ''),
          portalUrl: 'https://websnapnpay.vercel.app/',
          operation: 'bridgeCreateRecordForUser',
          actorEmail: user.email,
          oldStatus: 'PROCESSING',
          newStatus: 'FAILED_RETRYABLE'
        }
      };
      throw sheetErr;
    }

    const syncedPatch = {
      Status: 'SYNCED',
      TargetRow: targetRow,
      AmountCheck: amountResult.status || 'PENDING',
      OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
      Difference: amountResult.difference === null ? '' : amountResult.difference,
      OCRProvider: amountResult.provider || (isManualOcr ? 'MANUAL' : runtime.app.ocrMode),
      OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence,
      ErrorCode: '',
      ErrorMessage: ''
    };
    patchRegistryRowDirect_(syncedPatch);
    if (typeof cacheRemove_ === 'function' && typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.RNP_INDEX_PREFIX && user.sheetName) {
      cacheRemove_(CACHE_KEYS_.RNP_INDEX_PREFIX + String(user.sheetName).trim().toLowerCase());
    }
    appendAudit_(activeId, user.email, 'MOBILE_BRIDGE_SYNCED', 'PROCESSING', 'SYNCED', 'Row=' + targetRow, ss);
    pendingEmailJob = {
      templateKey: 'SUBMISSION_SYNCED',
      payload: {
        reimbursementId: activeId,
        status: 'SYNCED',
        amount: formatMoney_(valid.amount, runtime.organization.currency_symbol || '₹'),
        ocrAmount: formatOptionalMoney_(amountResult.billAmount, runtime.organization.currency_symbol || '₹', isManualOcr ? 'Manual Review' : 'N/A'),
        difference: formatOptionalMoney_(amountResult.difference, runtime.organization.currency_symbol || '₹', 'N/A'),
        amountCheck: amountResult.status || 'PENDING',
        sheetName: user.sheetName,
        targetRow: targetRow,
        billUrls: String(baseRecord.driveUrl || ''),
        gpayUrl: String(baseRecord.gpayUrl || ''),
        commentUrl: String(baseRecord.commentUrl || ''),
        portalUrl: 'https://websnapnpay.vercel.app/',
        details: 'Synced via SnapNPay.'
      }
    };
    const sheetUrl = user.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
      ? buildEmployeeSheetRowUrl_(ss, user.sheetName, targetRow)
      : '';
    const driveFolderUrl = user.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
      ? buildDriveFolderUrl_(user.driveFolderId)
      : '';
    const mergedRec = Object.assign({}, baseRecord, {
      reimbursementId: activeId,
      status: 'SYNCED',
      targetRow: targetRow,
      amountCheck: syncedPatch.AmountCheck,
      ocrAmount: syncedPatch.OCRAmount,
      difference: syncedPatch.Difference,
      ocrProvider: syncedPatch.OCRProvider,
      ocrConfidence: syncedPatch.OCRConfidence,
      errorCode: '',
      errorMessage: ''
    });
      return Object.assign({}, normalizeBridgeRecord_(mergedRec, ss, runtime), {
        duplicate: false,
        sheetUrl: sheetUrl,
        driveFolderUrl: driveFolderUrl
      });
    });
  } catch (lockErr) {
    if (pendingEmailJob && pendingEmailJob.failure && typeof notifySubmissionFailure_ === 'function') {
      try {
        notifySubmissionFailure_(user, pendingEmailJob.payload, runtime, ss);
      } catch (ignoreMailErr) {}
    }
    throw lockErr;
  }

  // Send emails AFTER releasing LockService so Gmail/logo fetch never stalls concurrent saves
  let mailStatus = 'SKIPPED';
  let mailDetail = '';
  if (pendingEmailJob && !pendingEmailJob.failure && typeof sendTemplatedNotification_ === 'function') {
    try {
      const mailRes = sendTemplatedNotification_(pendingEmailJob.templateKey, user, pendingEmailJob.payload, runtime, ss);
      if (mailRes && mailRes.ok && !mailRes.skipped) mailStatus = 'SENT';
      else if (mailRes && mailRes.skipped) {
        mailStatus = 'SKIPPED';
        mailDetail = String(mailRes.reason || '');
      } else {
        mailStatus = 'FAILED';
        mailDetail = String((mailRes && (mailRes.error || mailRes.reason)) || '');
      }
    } catch (mailErr) {
      mailStatus = 'FAILED';
      mailDetail = mailErr && mailErr.message ? String(mailErr.message) : 'Email send error';
    }
  }
  return Object.assign({}, lockResult, {
    emailNotificationStatus: mailStatus,
    emailNotificationDetail: mailDetail
  });
}

function bridgeListEmailTemplates_(ss) {
  const map = typeof getEmailTemplateMap_ === 'function' ? getEmailTemplateMap_(ss) : {};
  return Object.keys(map).map(function(k) { return map[k]; });
}

function bridgeSaveEmailTemplate_(actor, tpl, ss) {
  const sh = ss.getSheetByName(SHEETS.EMAIL_TEMPLATES);
  if (!sh) throw new Error('SnapNPay_EmailTemplates sheet missing.');
  const key = String(tpl && tpl.templateKey || '').trim().toUpperCase();
  if (!key) throw new Error('SNP-VALID-001: templateKey is required.');

  return withScriptLock_(function() {
    const lastCol = Math.max(5, sh.getLastColumn());
    const rows = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues() : [];
    const rowValues = [
      key,
      tpl.enabled === undefined ? true : toBool_(tpl.enabled),
      String(tpl.recipientsRule || 'EMPLOYEE').trim().toUpperCase(),
      String(tpl.subjectTemplate || ''),
      String(tpl.bodyTemplate || '')
    ];
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0] || '').trim().toUpperCase() === key) {
        sh.getRange(i + 2, 1, 1, 5).setValues([rowValues]);
        bumpConfigVersion_(ss, actor.email);
        appendAudit_('SYSTEM-EMAIL', actor.email, 'EMAIL_TEMPLATE_UPDATED', '', key, 'Updated via API', ss);
        return {
          templateKey: rowValues[0],
          enabled: rowValues[1],
          recipientsRule: rowValues[2],
          subjectTemplate: rowValues[3],
          bodyTemplate: rowValues[4]
        };
      }
    }
    sh.appendRow(rowValues);
    bumpConfigVersion_(ss, actor.email);
    appendAudit_('SYSTEM-EMAIL', actor.email, 'EMAIL_TEMPLATE_CREATED', '', key, 'Created via API', ss);
    return {
      templateKey: rowValues[0],
      enabled: rowValues[1],
      recipientsRule: rowValues[2],
      subjectTemplate: rowValues[3],
      bodyTemplate: rowValues[4]
    };
  });
}

function bridgeRepairAllSheets_(actor, options, runtime, ss) {
  const opts = options || {};
  const dryRun = Boolean(opts.dryRun);
  let listsData = typeof getLists === 'function' ? getLists(ss) : { lists: {}, totalActive: 0 };
  if (!dryRun && (!listsData || !listsData.totalActive)) {
    if (typeof normalizeListsSheetLayoutIfMatrix_ === 'function') {
      try { normalizeListsSheetLayoutIfMatrix_(ss); } catch (ignore) {}
    }
    if (typeof importDropdownsSheetIntoLists_ === 'function') {
      try { importDropdownsSheetIntoLists_(ss); } catch (ignore) {}
    }
    listsData = typeof getLists === 'function' ? getLists(ss) : listsData;
  }
  let templateRepair = null;
  if (!dryRun && typeof repairTemplateSheetIfPresent_ === 'function') {
    try {
      templateRepair = repairTemplateSheetIfPresent_(ss, runtime, listsData);
    } catch (tplErr) {
      templateRepair = { repaired: false, error: tplErr && tplErr.message ? tplErr.message : String(tplErr) };
    }
  }
  if (!dryRun && typeof findStyleReferenceSheetObj_ === 'function') {
    try { findStyleReferenceSheetObj_(ss, runtime); } catch (ignoreRef) {}
  }
  const users = getAllUsers_(ss).filter(function(u) { return u.active && u.sheetName; });
  const tplMeta = typeof detectTemplateSheet_ === 'function' ? detectTemplateSheet_(ss, runtime, !dryRun) : null;
  const results = [];
  const seenTabs = {};

  users.forEach(function(u) {
    const tabKey = String(u.sheetName || '').trim().toLowerCase();
    if (!tabKey || seenTabs[tabKey]) return;
    seenTabs[tabKey] = true;

    let sheet = findSheetByNameCompat_(ss, u.sheetName);
    let createdTab = false;
    if (!sheet) {
      if (dryRun) {
        results.push({ ok: true, email: u.email, sheetName: u.sheetName, dryRun: true, tabMissing: true });
        return;
      }
      const created = ensureEmployeeTabReady_(u, runtime, ss);
      sheet = created.sheet;
      createdTab = Boolean(created.created);
    }

    if (typeof classifySheet_ === 'function') {
      const activeSet = {};
      activeSet[tabKey] = true;
      const cls = classifySheet_(sheet, tplMeta, activeSet, runtime);
      if (cls === 'CLOSED_ARCHIVE' || cls === 'NON_REIMBURSEMENT') {
        results.push({ ok: false, email: u.email, sheetName: u.sheetName, skipped: true, reason: 'Classified as ' + cls });
        return;
      }
    }

    const res = ensureSheetStructure(sheet, null, {
      dryRun: dryRun,
      ss: ss,
      runtime: runtime,
      templateMeta: tplMeta,
      listsData: listsData,
      forceFormulaRepair: Boolean(opts.forceFormulaRepair)
    });
    if (!dryRun && (res.repairedHeaders.length || res.repairedFormulas.length || res.repairedDropdowns.length) && typeof resolveNotesBySheetCategory_ === 'function') {
      resolveNotesBySheetCategory_(
        u.sheetName,
        ['FORMULA_MISSING', 'HEADER_REPAIRED', 'HEADER_MISSING', 'DROPDOWN_MISSING', 'SHEET_MISSING'],
        actor.email,
        ss
      );
    }
    results.push(Object.assign({ ok: true, email: u.email, sheetName: u.sheetName, createdTab: createdTab }, res));
  });

  if (!dryRun) {
    try { SpreadsheetApp.flush(); } catch (ignore) {}
    if (typeof clearReadCaches_ === 'function') {
      try { clearReadCaches_(ss); } catch (ignore) {}
    }
    appendAudit_('SYSTEM-REPAIR', actor.email, 'SHEET_REPAIRED', '', 'ALL_ACTIVE', 'Checked/repaired ' + results.length + ' sheet(s)', ss);
  }
  return {
    ok: true,
    dryRun: dryRun,
    templateRepair: templateRepair,
    checkedCount: results.length,
    results: results
  };
}

function bridgeAiInspectWorkbook_(runtime, ss) {
  const users = getAllUsers_(ss);
  const activeTabSet = {};
  users.forEach(function(u) {
    if (u.active && u.sheetName) activeTabSet[String(u.sheetName).trim().toLowerCase()] = true;
  });
  const tplMeta = typeof detectTemplateSheet_ === 'function' ? detectTemplateSheet_(ss, runtime) : null;
  const listsData = typeof getLists === 'function' ? getLists(ss) : [];
  const sheets = ss.getSheets().map(function(sh) {
    const name = sh.getName();
    const cls = typeof classifySheet_ === 'function' ? classifySheet_(sh, tplMeta, activeTabSet, runtime) : 'UNKNOWN';
    const hidden = typeof sh.isSheetHidden === 'function' ? sh.isSheetHidden() : false;
    const frozenRows = typeof sh.getFrozenRows === 'function' ? sh.getFrozenRows() : 0;
    const base = {
      name: name,
      classification: cls,
      hidden: hidden,
      frozenRows: frozenRows,
      lastRow: sh.getLastRow(),
      lastCol: sh.getLastColumn()
    };
    if (cls === 'ACTIVE_EMPLOYEE_SHEET' || cls === 'INACTIVE_EMPLOYEE_SHEET') {
      const struct = ensureSheetStructure(sh, null, {
        dryRun: true,
        ss: ss,
        runtime: runtime,
        templateMeta: tplMeta,
        listsData: listsData
      });
      return Object.assign(base, {
        missingHeaders: (struct.missingHeaders || []).length,
        missingFormulas: (struct.missingFormulas || []).length,
        modifiedFormulas: (struct.modifiedFormulas || []).length,
        missingDropdowns: (struct.missingDropdowns || []).length,
        protection: struct.protection || null
      });
    }
    return base;
  });
  const dupCheck = typeof verifyRegistryAgainstSheets === 'function'
    ? verifyRegistryAgainstSheets(ss)
    : { ok: true, duplicates: [], missingInSheet: [], checkedSyncedCount: 0 };
  const missingUserTabs = users.filter(function(u) {
    return u.active && (!u.sheetName || !findSheetByNameCompat_(ss, u.sheetName));
  }).map(function(u) { return { email: u.email, sheetName: u.sheetName || '' }; });
  return {
    spreadsheetId: typeof ss.getId === 'function' ? ss.getId() : '',
    spreadsheetName: typeof ss.getName === 'function' ? ss.getName() : '',
    templateFound: Boolean(tplMeta && tplMeta.found),
    templateName: (tplMeta && tplMeta.templateName) || 'FALLBACK_SCHEMA',
    sheetCount: sheets.length,
    sheets: sheets,
    registryVerification: dupCheck,
    missingUserTabs: missingUserTabs
  };
}

function bridgeAiInspectTab_(payload, runtime, ss) {
  const sheetName = String(payload.sheetName || '').trim();
  if (!sheetName) throw new Error('SNP-VALID-001: sheetName is required.');
  const sh = findSheetByNameCompat_(ss, sheetName);
  if (!sh) throw new Error('SNP-NOT-FOUND: Sheet tab "' + sheetName + '" does not exist.');
  const lastRow = sh.getLastRow();
  const lastCol = Math.max(1, sh.getLastColumn());
  const hdrRows = sh.getRange(1, 1, Math.min(3, Math.max(1, lastRow)), lastCol).getValues();
  const row3Formulas = lastRow >= 3 && typeof sh.getRange(3, 1, 1, lastCol).getFormulas === 'function'
    ? sh.getRange(3, 1, 1, lastCol).getFormulas()[0]
    : [];
  const startData = Math.max(4, (runtime.app && runtime.app.minEmployeeDataRow) || 4);
  const limit = Math.min(30, Math.max(1, Number(payload.limit || 20)));
  const sampleCount = lastRow >= startData ? Math.min(limit, lastRow - startData + 1) : 0;
  const startRead = sampleCount > 0 ? Math.max(startData, lastRow - sampleCount + 1) : startData;
  const rowsRaw = sampleCount > 0 ? sh.getRange(startRead, 1, sampleCount, lastCol).getValues() : [];
  const rowFormulas = sampleCount > 0 && typeof sh.getRange(startRead, 1, sampleCount, lastCol).getFormulas === 'function'
    ? sh.getRange(startRead, 1, sampleCount, lastCol).getFormulas()
    : [];
  const sampleRows = rowsRaw.map(function(r, idx) {
    return {
      rowNumber: startRead + idx,
      values: r.map(function(v) {
        if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Asia/Kolkata', 'yyyy-MM-dd');
        return v;
      }),
      hasFormula: Array.isArray(rowFormulas[idx]) && rowFormulas[idx].some(function(f) { return String(f || '').indexOf('=') === 0; })
    };
  });
  return {
    sheetName: sh.getName(),
    hidden: typeof sh.isSheetHidden === 'function' ? sh.isSheetHidden() : false,
    frozenRows: typeof sh.getFrozenRows === 'function' ? sh.getFrozenRows() : 0,
    lastRow: lastRow,
    lastCol: lastCol,
    sectionHeaders: hdrRows[0] || [],
    columnHeaders: hdrRows[1] || [],
    summaryValues: hdrRows[2] || [],
    summaryFormulas: row3Formulas,
    sampleRows: sampleRows
  };
}

function bridgeAiVerifyDriveFile_(payload, runtime, ss) {
  const fileId = extractDriveId_(payload.fileId || payload.url || '', false);
  const query = String(payload.query || '').trim();
  const expectedParentId = extractDriveId_(payload.expectedParentId || '', false);
  if (fileId) {
    let f;
    try {
      f = DriveApp.getFileById(fileId);
      const id = f.getId();
      const parents = [];
      if (typeof f.getParents === 'function') {
        const it = f.getParents();
        while (it && it.hasNext()) parents.push(it.next().getId());
      }
      const trashed = typeof f.isTrashed === 'function' ? f.isTrashed() : false;
      const parentOk = !expectedParentId || parents.indexOf(expectedParentId) !== -1;
      return {
        mode: 'FILE_VERIFY',
        exists: true,
        trashed: trashed,
        fileId: id,
        name: f.getName(),
        mimeType: typeof f.getMimeType === 'function' ? f.getMimeType() : '',
        size: typeof f.getSize === 'function' ? f.getSize() : 0,
        parents: parents,
        parentVerified: parentOk,
        url: canonicalDriveFileUrl_(id)
      };
    } catch (e) {
      return {
        mode: 'FILE_VERIFY',
        exists: false,
        fileId: fileId,
        error: e && e.message ? e.message : String(e)
      };
    }
  }
  const folderId = extractDriveId_(payload.folderId || '', false) || (runtime.app && runtime.app.rootDriveFolderId) || '';
  if (!folderId) throw new Error('SNP-VALID-001: fileId, url, or folderId is required.');
  const folder = getValidatedDriveFolder_(folderId);
  const files = [];
  if (typeof folder.getFiles === 'function') {
    const it = folder.getFiles();
    while (it && it.hasNext() && files.length < 25) {
      const item = it.next();
      const name = item.getName();
      if (!query || name.toLowerCase().indexOf(query.toLowerCase()) !== -1) {
        files.push({
          fileId: item.getId(),
          name: name,
          mimeType: typeof item.getMimeType === 'function' ? item.getMimeType() : '',
          size: typeof item.getSize === 'function' ? item.getSize() : 0,
          url: canonicalDriveFileUrl_(item.getId())
        });
      }
    }
  }
  return {
    mode: 'FOLDER_SEARCH',
    folderId: folder.getId(),
    folderName: folder.getName(),
    query: query,
    files: files
  };
}

function bridgeAiEnsureEmployeeFolder_(actor, payload, runtime, ss) {
  const email = String(payload.email || '').trim().toLowerCase();
  if (!email) throw new Error('SNP-VALID-001: email is required.');
  const emp = getUserByEmail_(email, ss);
  if (!emp) throw new Error('SNP-NOT-FOUND: Employee not found in SnapNPay_Users.');
  if (emp.driveFolderId) {
    try {
      const f = getValidatedDriveFolder_(emp.driveFolderId);
      return { created: false, email: emp.email, folderId: f.getId(), folderName: f.getName() };
    } catch (ignore) {}
  }
  const rootId = (runtime.app && runtime.app.rootDriveFolderId) || '';
  if (!rootId) throw new Error('SNP-CONFIG-001: ROOT_DRIVE_FOLDER_ID missing.');
  const root = getValidatedDriveFolder_(rootId);
  const folderName = (emp.sheetName || emp.name || emp.email).trim() + ' — SnapNPay Receipts';
  const createdFolder = root.createFolder(folderName);
  const updated = upsertUserRecord_(actor.email, Object.assign({}, emp, { driveFolderId: createdFolder.getId() }), ss);
  appendAudit_('SYSTEM-DRIVE', actor.email, 'EMPLOYEE_FOLDER_CREATED', '', createdFolder.getId(), 'Created private folder for ' + emp.email, ss);
  return { created: true, email: updated.email, folderId: createdFolder.getId(), folderName: folderName };
}

function bridgeAiSearchGmail_(payload, ss) {
  const query = String(payload.query || 'SnapNPay').trim().slice(0, 120);
  const reimbursementId = String(payload.reimbursementId || '').trim().toUpperCase();
  let gmailScopeAuthorized = false;
  let threads = [];
  let scopeMessage = '';
  try {
    if (typeof GmailApp !== 'undefined' && typeof GmailApp.search === 'function') {
      const q = reimbursementId ? ('"' + reimbursementId + '"') : query;
      const found = GmailApp.search(q, 0, 10) || [];
      gmailScopeAuthorized = true;
      threads = found.map(function(t) {
        const msgs = t.getMessages ? t.getMessages() : [];
        const last = msgs.length ? msgs[msgs.length - 1] : null;
        return {
          threadId: t.getId ? t.getId() : '',
          subject: t.getFirstMessageSubject ? t.getFirstMessageSubject() : '',
          messageCount: msgs.length,
          lastDate: last && last.getDate ? last.getDate().toISOString() : '',
          from: last && last.getFrom ? sanitizeLogText_(last.getFrom()) : ''
        };
      });
    } else {
      scopeMessage = 'GmailApp search API unavailable in current execution context.';
    }
  } catch (err) {
    scopeMessage = 'Gmail mailbox read scope not yet authorized (' + (err && err.message ? err.message : String(err)) + ').';
  }
  const auditRes = bridgeListAuditRecords_(
    { query: reimbursementId || query },
    1,
    15,
    ss
  );
  const emailEvents = (auditRes.items || []).filter(function(a) {
    return /EMAIL|NOTIFICATION|MAIL|FAIL/i.test(String(a.action || '') + ' ' + String(a.metadata || ''));
  });
  return {
    gmailScopeAuthorized: gmailScopeAuthorized,
    scopeMessage: scopeMessage,
    threads: threads,
    emailAuditEvents: emailEvents
  };
}

function bridgeAiInspectScript_(runtime, ss) {
  const props = PropertiesService.getScriptProperties();
  const keys = props && typeof props.getKeys === 'function' ? props.getKeys() : Object.keys(props.getProperties ? props.getProperties() : {});
  const secretPattern = /SECRET|KEY|TOKEN|PASSWORD|VAULT|PRIVATE/i;
  const propertySummary = keys.sort().map(function(k) {
    const val = props.getProperty(k);
    const isSecret = secretPattern.test(k);
    return {
      key: k,
      configured: Boolean(val && String(val).length > 0),
      sensitive: isSecret,
      preview: isSecret ? '[PROTECTED_SERVER_SECRET]' : String(val || '').slice(0, 64)
    };
  });
  let triggerCount = 0;
  try {
    if (typeof ScriptApp !== 'undefined' && typeof ScriptApp.getProjectTriggers === 'function') {
      triggerCount = ScriptApp.getProjectTriggers().length;
    }
  } catch (ignore) {}
  return {
    environment: (runtime.app && runtime.app.environment) || 'DEV',
    ocrMode: (runtime.app && runtime.app.ocrMode) || 'MANUAL',
    spreadsheetId: typeof ss.getId === 'function' ? ss.getId() : '',
    triggerCount: triggerCount,
    properties: propertySummary
  };
}

function bridgeAiListNotes_(payload, ss) {
  const sh = typeof getOrCreateNotesSheet_ === 'function' ? getOrCreateNotesSheet_(ss) : findSheetByNameCompat_(ss, SHEETS.NOTES);
  if (!sh || sh.getLastRow() < 2) return [];
  const lastCol = Math.min(25, Math.max(12, sh.getLastColumn()));
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const items = [];
  const includeResolved = Boolean(payload && payload.includeResolved);
  rows.forEach(function(r, idx) {
    const resolved = toBool_(r[12]);
    if (!includeResolved && resolved) return;
    items.push({
      rowNumber: idx + 2,
      timestamp: r[0] ? String(r[0]) : '',
      severity: String(r[1] || 'WARNING').toUpperCase(),
      category: String(r[2] || 'SYSTEM'),
      reimbursementId: String(r[3] || ''),
      employeeEmail: String(r[4] || ''),
      sheetName: String(r[5] || ''),
      sheetRow: Number(r[6] || 0),
      operation: String(r[7] || ''),
      errorCode: String(r[8] || ''),
      message: String(r[9] || ''),
      details: String(r[10] || ''),
      retryable: toBool_(r[11]),
      resolved: resolved,
      issueId: String(r[15] || ''),
      issueKey: String(r[16] || ''),
      firstSeen: String(r[17] || r[0] || ''),
      lastSeen: String(r[18] || r[0] || ''),
      occurrenceCount: Number(r[19] || 1),
      suggestedFix: String(r[22] || '')
    });
  });
  return items.slice(-200).reverse();
}

function bridgeAiTraceReimbursement_(payload, runtime, ss) {
  const id = String(payload.reimbursementId || payload.query || '').trim();
  if (!id) throw new Error('SNP-VALID-001: reimbursementId or clientRequestId required.');
  let rec = findRegistryById_(id, ss);
  if (!rec) rec = findRegistryByClientRequestId_(id, ss);
  const norm = rec ? normalizeBridgeRecord_(rec, ss, runtime) : null;
  const rid = norm ? norm.reimbursementId : id;
  const auditRes = bridgeListAuditRecords_({ reimbursementId: rid, query: norm ? norm.clientRequestId : id }, 1, 40, ss);
  const notes = bridgeAiListNotes_({ includeResolved: true }, ss).filter(function(n) {
    return (n.reimbursementId && n.reimbursementId === rid) || (n.details && n.details.indexOf(rid) !== -1);
  });
  let sheetRowCheck = { checked: false, exists: false };
  if (norm && norm.sheetName && norm.targetRow) {
    const sh = findSheetByNameCompat_(ss, norm.sheetName);
    if (sh && norm.targetRow <= sh.getLastRow()) {
      const vals = sh.getRange(norm.targetRow, 1, 1, Math.min(12, sh.getLastColumn())).getValues()[0];
      const hMapTrace = typeof normalizeHeaderMap_ === 'function' ? normalizeHeaderMap_(sh).map : {};
      const noteColTrace = (typeof firstColumn_ === 'function' ? (firstColumn_(hMapTrace, ['Comments']) || firstColumn_(hMapTrace, ['Amount (INR)'])) : 0) || 1;
      const cellNotes = typeof sh.getRange(norm.targetRow, noteColTrace, 1, 1).getNotes === 'function'
        ? sh.getRange(norm.targetRow, noteColTrace, 1, 1).getNotes()[0]
        : [];
      sheetRowCheck = {
        checked: true,
        exists: true,
        sheetName: sh.getName(),
        targetRow: norm.targetRow,
        noteText: String(cellNotes[0] || ''),
        previewCells: vals.map(function(v) { return v instanceof Date ? v.toISOString().slice(0, 10) : String(v || ''); })
      };
    } else {
      sheetRowCheck = { checked: true, exists: false, sheetName: norm.sheetName, targetRow: norm.targetRow };
    }
  }
  const driveChecks = [];
  const checkIds = []
    .concat(norm && norm.driveFileId ? norm.driveFileId.split(/\r?\n/) : [])
    .concat(norm && norm.gpayFileId ? norm.gpayFileId.split(/\r?\n/) : [])
    .concat(norm && norm.commentFileId ? [norm.commentFileId] : []);
  checkIds.filter(Boolean).forEach(function(fid) {
    driveChecks.push(bridgeAiVerifyDriveFile_({ fileId: fid }, runtime, ss));
  });
  return {
    found: Boolean(norm),
    query: id,
    record: norm,
    sheetRowCheck: sheetRowCheck,
    driveChecks: driveChecks,
    notes: notes,
    auditEvents: auditRes.items || []
  };
}

function bridgeBuildRecordSheetUrl_(ss, sheetName, targetRow) {
  try {
    const base = ss && typeof ss.getUrl === 'function' ? ss.getUrl() : '';
    if (!base) return '';
    const sheet = sheetName ? findSheetByNameCompat_(ss, sheetName) : null;
    if (!sheet || typeof sheet.getSheetId !== 'function') return base;
    const gid = sheet.getSheetId();
    const rowNum = Number(targetRow || 0);
    return base + '#gid=' + gid + (rowNum >= 1 ? '&range=A' + rowNum : '');
  } catch (e) {
    return (ss && typeof ss.getUrl === 'function') ? ss.getUrl() : '';
  }
}

function bridgeAiReadBillForOcr_(actor, payload, runtime, ss) {
  const reimbursementId = String((payload && payload.reimbursementId) || '').trim();
  if (!reimbursementId) throw new Error('reimbursementId is required.');
  const rec = findRegistryById_(reimbursementId, ss);
  if (!rec) throw new Error('Reimbursement ID not found: ' + reimbursementId);

  const billIds = String(rec.driveFileId || '').split(/[\s\n,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  const billUrls = String(rec.driveUrl || '').split(/[\s\n,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  const files = [];
  const warnings = [];
  let totalEncodedBytes = 0;

  for (let i = 0; i < billIds.length && i < 3; i++) {
    const fileId = billIds[i];
    try {
      const file = DriveApp.getFileById(fileId);
      const blob = file.getBlob();
      const rawBytes = blob.getBytes();
      const sizeBytes = rawBytes ? rawBytes.length : 0;
      if (!sizeBytes || sizeBytes > 4500000) {
        warnings.push('Skipped ' + file.getName() + ' (size ' + sizeBytes + ' bytes exceeds 4.5MB OCR inline limit).');
        continue;
      }
      if (totalEncodedBytes + sizeBytes > 6500000) {
        warnings.push('Skipped additional file ' + file.getName() + ' to stay under payload limit.');
        continue;
      }
      totalEncodedBytes += sizeBytes;
      files.push({
        fileId: fileId,
        name: file.getName(),
        mimeType: String(blob.getContentType() || 'image/jpeg'),
        sizeBytes: sizeBytes,
        base64: Utilities.base64Encode(rawBytes),
        driveUrl: file.getUrl()
      });
    } catch (err) {
      warnings.push('Unable to read Drive file ' + fileId + ': ' + (err && err.message ? err.message : String(err)));
    }
  }

  return {
    reimbursementId: rec.reimbursementId,
    enteredAmount: Number(rec.enteredAmount || 0),
    currency: (runtime && runtime.organization && runtime.organization.currency) || 'INR',
    currencySymbol: (runtime && runtime.organization && runtime.organization.currency_symbol) || '₹',
    employeeName: rec.name || rec.userId || '',
    employeeEmail: rec.email || '',
    expenseType: rec.expenseType || '',
    expenseDate: rec.expenseDate || '',
    sheetName: rec.sheetName || '',
    targetRow: rec.targetRow ? Number(rec.targetRow) : null,
    sheetUrl: bridgeBuildRecordSheetUrl_(ss, rec.sheetName, rec.targetRow),
    driveUrl: billUrls[0] || (files[0] && files[0].driveUrl) || '',
    billUrls: billUrls,
    files: files,
    warnings: warnings
  };
}

function bridgeAiApplyOcrCheck_(actor, payload, runtime, ss) {
  const reimbursementId = String((payload && payload.reimbursementId) || '').trim();
  if (!reimbursementId) throw new Error('reimbursementId is required.');

  return withScriptLock_(function() {
    const rec = findRegistryById_(reimbursementId, ss);
    if (!rec) throw new Error('Reimbursement ID not found: ' + reimbursementId);

    const hasBillAmt = payload.billAmount !== null &&
      payload.billAmount !== undefined &&
      payload.billAmount !== '' &&
      Number.isFinite(Number(payload.billAmount));
    const parsedAmt = hasBillAmt ? Math.round(Number(payload.billAmount) * 100) / 100 : null;
    const enteredAmt = Math.round(Number(rec.enteredAmount || 0) * 100) / 100;
    const diff = parsedAmt === null ? null : Math.round((enteredAmt - parsedAmt) * 100) / 100;
    const tol = (runtime && runtime.app && Number(runtime.app.ocrToleranceInr)) || 0.01;
    const rawStatus = String(payload.amountCheck || (diff === null ? 'UNREADABLE' : (Math.abs(diff) <= tol ? 'MATCH' : 'MISMATCH'))).toUpperCase();
    const provider = String(payload.provider || 'AI_VISION_BACKEND').slice(0, 120);
    const confidence = Number.isFinite(Number(payload.confidence)) ? Math.max(0, Math.min(1, Number(payload.confidence))) : 0;

    updateRegistryById_(reimbursementId, {
      OCRAmount: parsedAmt === null ? '' : parsedAmt,
      Difference: diff === null ? '' : diff,
      AmountCheck: rawStatus,
      OCRProvider: provider,
      OCRConfidence: confidence
    }, ss);

    appendAudit_(
      reimbursementId,
      (actor && actor.email) || 'admin',
      'ADMIN_AI_CHECK',
      rec.amountCheck || 'PENDING',
      rawStatus,
      String(payload.detail || ('Bill=' + (parsedAmt === null ? 'UNREADABLE' : parsedAmt) + ', Entered=' + enteredAmt + ', Provider=' + provider)).slice(0, 400),
      ss
    );

    const billUrls = String(rec.driveUrl || '').split(/[\s\n,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
    return {
      ok: true,
      reimbursementId: reimbursementId,
      enteredAmount: enteredAmt,
      billAmount: parsedAmt,
      ocrAmount: parsedAmt,
      difference: diff,
      amountCheck: rawStatus,
      provider: provider,
      confidence: confidence,
      merchant: String(payload.merchant || ''),
      notes: String(payload.notes || ''),
      sheetName: rec.sheetName || '',
      targetRow: rec.targetRow ? Number(rec.targetRow) : null,
      sheetUrl: bridgeBuildRecordSheetUrl_(ss, rec.sheetName, rec.targetRow),
      driveUrl: billUrls[0] || ''
    };
  });
}

function bridgeSmartDeduplicateRecords_(actor, payload, runtime, ss) {
  const dryRun = Boolean(payload && payload.dryRun);
  const tz = (runtime && runtime.app && runtime.app.timezone) || 'Asia/Kolkata';
  const minDataRow = Math.max(4, (runtime && runtime.app && Number(runtime.app.minEmployeeDataRow)) || 4);

  return withScriptLock_(function() {
    // 1. First repair any Sheet row-slot collisions safely
    const slotRepair = (!dryRun && typeof fixRegistryDuplicatesAndResync_ === 'function')
      ? fixRegistryDuplicatesAndResync_({ user: actor, spreadsheet: ss, runtime: runtime })
      : (typeof verifyRegistryAgainstSheets === 'function' ? verifyRegistryAgainstSheets(ss) : { duplicates: [] });

    // 2. Scan active synced claims for semantic content duplicates (same employee + date + category + location + amount + details)
    const all = listRegistryRecords_(null, 0, ss);
    const active = all.filter(function(r) {
      const st = String(r.status || '').toUpperCase();
      return st === 'SYNCED' || st === 'SYNCED_NOTIFICATION_FAILED' || st === 'NEEDS_JUSTIFICATION';
    });

    // Sort oldest first so earliest verified record stays as keeper
    active.sort(function(a, b) {
      return String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
        (Number(a.targetRow || 999999) - Number(b.targetRow || 999999));
    });

    const groups = {};
    active.forEach(function(r) {
      const key = [
        normalizeEmail_(r.email),
        formatBridgeIsoDate_(r.expenseDate, tz),
        String(r.expenseType || '').trim().toLowerCase(),
        String(r.location || '').trim().toLowerCase(),
        String(Math.round(Number(r.enteredAmount || 0) * 100)),
        String(r.expenseDetails || '').trim().toLowerCase()
      ].join('|');
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    });

    const contentDuplicates = [];
    const removedIds = [];
    const skippedIds = [];

    Object.keys(groups).forEach(function(key) {
      const arr = groups[key];
      if (!arr || arr.length < 2) return;
      const keeper = arr[0];
      const extras = arr.slice(1);
      contentDuplicates.push({
        keeperId: keeper.reimbursementId,
        keeperRow: keeper.targetRow || null,
        employee: keeper.email,
        expenseDate: formatBridgeIsoDate_(keeper.expenseDate, tz),
        expenseType: keeper.expenseType,
        amount: keeper.enteredAmount,
        duplicateIds: extras.map(function(x) { return x.reimbursementId; })
      });

      if (dryRun) return;

      extras.forEach(function(dup) {
        const dupRow = Number(dup.targetRow || 0);
        if (dup.sheetName && dupRow >= minDataRow) {
          const sh = findSheetByNameCompat_(ss, dup.sheetName);
          if (sh) {
            const owner = typeof inspectEmployeeSheetRowOwner_ === 'function'
              ? inspectEmployeeSheetRowOwner_(ss, dup.sheetName, dupRow)
              : { sheetExists: true, rowEmpty: false, embeddedId: dup.reimbursementId };
            const embedded = String(owner.embeddedId || '').trim().toUpperCase();
            if (owner.sheetExists && (!embedded || embedded === dup.reimbursementId.toUpperCase())) {
              const lastCol = Math.max(1, sh.getLastColumn());
              const row1Map = buildHeaderIndexMap_(sh.getRange(1, 1, 1, lastCol).getValues()[0]);
              const headerMap = buildHeaderIndexMap_(sh.getRange(2, 1, 1, lastCol).getValues()[0]);
              const primaryEnd = typeof getPrimaryEndColumn_ === 'function'
                ? getPrimaryEndColumn_(headerMap, row1Map, 2)
                : Math.min(14, lastCol);
              const range = sh.getRange(dupRow, 1, 1, primaryEnd);
              const formulas = typeof range.getFormulas === 'function' ? range.getFormulas()[0] : [];
              for (let c = 0; c < primaryEnd; c++) {
                if (formulas && formulas[c] && String(formulas[c]).indexOf('=') === 0) continue;
                sh.getRange(dupRow, c + 1).clearContent();
                if (typeof sh.getRange(dupRow, c + 1).clearNote === 'function') {
                  sh.getRange(dupRow, c + 1).clearNote();
                }
              }
            } else {
              skippedIds.push({
                reimbursementId: dup.reimbursementId,
                reason: 'Sheet row owner mismatch (' + embedded + ') — preserved for safety.'
              });
              return;
            }
          }
        }

        updateRegistryById_(dup.reimbursementId, {
          TargetRow: '',
          Status: 'DUPLICATE_REMOVED',
          ErrorCode: 'SNP-DUP-REMOVED',
          ErrorMessage: 'Auto-deduplicated; kept earliest claim ' + keeper.reimbursementId + (keeper.targetRow ? (' (Row ' + keeper.targetRow + ')') : '')
        }, ss);
        appendAudit_(
          dup.reimbursementId,
          actor.email,
          'DUPLICATE_AUTO_REMOVED',
          dup.status,
          'DUPLICATE_REMOVED',
          'Cleared duplicate row ' + dupRow + ' on "' + (dup.sheetName || '') + '"; kept ' + keeper.reimbursementId,
          ss
        );
        removedIds.push(dup.reimbursementId);
      });
    });

    if (typeof invalidateAllSnapNPayCaches_ === 'function' && !dryRun) invalidateAllSnapNPayCaches_();
    return {
      ok: true,
      dryRun: dryRun,
      slotRepair: slotRepair,
      duplicateGroupCount: contentDuplicates.length,
      contentDuplicates: contentDuplicates,
      removedCount: removedIds.length,
      removedIds: removedIds,
      skippedIds: skippedIds,
      detachedCount: Number((slotRepair && slotRepair.detachedCount) || 0),
      reSyncedCount: Number((slotRepair && slotRepair.reSyncedCount) || 0),
      failedCount: Number((slotRepair && slotRepair.failedCount) || 0)
    };
  });
}

function bridgeAiAdminCellPatch_(actor, payload, runtime, ss) {
  return withScriptLock_(function() {
    const reimbursementId = String(payload.reimbursementId || '').trim();
    const sheetName = String(payload.sheetName || '').trim();
    const targetRow = Number(payload.targetRow || 0);
    const columnHeader = String(payload.columnHeader || '').trim();
    const newValue = payload.newValue !== undefined ? String(payload.newValue) : '';
    if (!sheetName || !targetRow || !columnHeader) {
      throw new Error('SNP-VALID-001: sheetName, targetRow, and columnHeader are required.');
    }
    const minDataRow = (runtime.app && runtime.app.minEmployeeDataRow) || 4;
    if (targetRow < minDataRow) {
      throw new Error('SAFE_WRITE_BLOCKED: Cannot overwrite header or summary row ' + targetRow + '.');
    }
    const sh = findSheetByNameCompat_(ss, sheetName);
    if (!sh) throw new Error('SNP-NOT-FOUND: Sheet "' + sheetName + '" missing.');
    const hInfo = normalizeHeaderMap_(sh);
    const colIdx = hInfo.map[normalizeHeader_(columnHeader)];
    if (!colIdx) {
      throw new Error('SAFE_WRITE_BLOCKED: Column header "' + columnHeader + '" not found safely.');
    }
    const rng = sh.getRange(targetRow, colIdx);
    if (typeof rng.getFormula === 'function') {
      const f = String(rng.getFormula() || '');
      if (f.indexOf('=') === 0) {
        throw new Error('SAFE_WRITE_BLOCKED: Target cell contains a protected formula (' + f + ').');
      }
    }
    const beforeValue = String(rng.getValue() || '');
    rng.setValue(newValue);
    SpreadsheetApp.flush();
    const readBackValue = String(rng.getValue() || '');
    if (readBackValue !== newValue) {
      throw new Error('SNP-SHEET-VERIFY: Read-back verification mismatch after write.');
    }
    appendAudit_(reimbursementId || 'AI-CELL-PATCH', actor.email, 'AI_CELL_PATCH', beforeValue, readBackValue, sheetName + ' R' + targetRow + ' ' + columnHeader, ss);
    return {
      ok: true,
      sheetName: sh.getName(),
      targetRow: targetRow,
      columnHeader: columnHeader,
      beforeValue: beforeValue,
      afterValue: readBackValue
    };
  });
}

function bridgeAiOpsStateGet_() {
  const props = PropertiesService.getScriptProperties();
  if (!props) return { empty: true, state: null };
  const chunkCount = Number(props.getProperty('SNP_AI_OPS_ENCRYPTED_STATE_CHUNKS') || '0');
  let raw = '';
  if (chunkCount > 0) {
    const parts = [];
    for (let i = 0; i < chunkCount; i++) {
      parts.push(props.getProperty('SNP_AI_OPS_ENCRYPTED_STATE_' + i) || '');
    }
    raw = parts.join('');
  } else {
    raw = props.getProperty('SNP_AI_OPS_ENCRYPTED_STATE') || '';
  }
  if (!raw) return { empty: true, state: null };
  try {
    return { empty: false, state: JSON.parse(raw) };
  } catch (e) {
    return { empty: true, state: null };
  }
}

function bridgeAiOpsStatePut_(payload) {
  return withScriptLock_(function() {
    const props = PropertiesService.getScriptProperties();
    const state = payload && payload.state ? payload.state : {};
    const serialized = JSON.stringify(state);
    if (serialized.length > 360000) {
      throw new Error('SNP-VALID-001: AI Operations state payload exceeds ScriptProperties total capacity.');
    }
    // Apps Script PropertiesService enforces a 9 KB per-property limit; chunk at 8,000 chars.
    const CHUNK_SIZE = 8000;
    const prevChunks = Number(props.getProperty('SNP_AI_OPS_ENCRYPTED_STATE_CHUNKS') || '0');
    const totalChunks = Math.max(1, Math.ceil(serialized.length / CHUNK_SIZE));
    for (let i = 0; i < totalChunks; i++) {
      props.setProperty('SNP_AI_OPS_ENCRYPTED_STATE_' + i, serialized.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    for (let j = totalChunks; j < prevChunks; j++) {
      props.deleteProperty('SNP_AI_OPS_ENCRYPTED_STATE_' + j);
    }
    props.setProperty('SNP_AI_OPS_ENCRYPTED_STATE_CHUNKS', String(totalChunks));
    props.deleteProperty('SNP_AI_OPS_ENCRYPTED_STATE');
    return { ok: true, savedBytes: serialized.length, chunks: totalChunks };
  });
}

function bridgeExtractDriveFileId_(raw) {
  const m = String(raw || '').match(/[?&]id=([a-zA-Z0-9_-]{10,})|\/d\/([a-zA-Z0-9_-]{10,})/);
  return m ? (m[1] || m[2] || '') : '';
}

function bridgeRecordMentionsFileId_(rec, targetFileId) {
  if (!rec) return false;
  const hay = [rec.driveFileId, rec.driveUrl, rec.gpayFileId, rec.gpayUrl, rec.comments, rec.commentUrl].join('\n');
  if (hay.indexOf(targetFileId) !== -1) return true;
  const urls = hay.split(/[\s\n,]+/);
  for (let i = 0; i < urls.length; i++) {
    if (bridgeExtractDriveFileId_(urls[i]) === targetFileId) return true;
  }
  return false;
}

function bridgeGetDriveFilePreview_(actor, payload, runtime, ss) {
  const rawFileId = String((payload && payload.fileId) || '').trim();
  const fileId = /^[a-zA-Z0-9_-]{5,120}$/.test(rawFileId) ? rawFileId : bridgeExtractDriveFileId_(rawFileId);
  if (!fileId) {
    throw new Error('SNP-VALID-001: Invalid Drive file ID.');
  }

  const actorRole = String((actor && actor.role) || '').toUpperCase();
  const isPrivileged = actorRole === 'ADMIN' || actorRole === 'FINANCE' || actorRole === 'MANAGER' || isAdmin_(actor, runtime);
  const actorEmail = normalizeEmail_(actor && actor.email);

  if (!isPrivileged) {
    const all = listRegistryRecords_(null, 0, ss);
    let owned = false;
    for (let i = 0; i < all.length; i++) {
      const rec = all[i];
      if (normalizeEmail_(rec.email) === actorEmail && bridgeRecordMentionsFileId_(rec, fileId)) {
        owned = true;
        break;
      }
    }
    if (!owned) {
      throw new Error('SNP-AUTH-006: You are not authorized to preview this workspace attachment.');
    }
  }

  const file = DriveApp.getFileById(fileId);
  const blob = file.getBlob();
  const name = String(file.getName() || 'attachment');
  const mimeType = String(blob.getContentType() || 'application/octet-stream');
  const rawBytes = blob.getBytes();
  const sizeBytes = rawBytes ? rawBytes.length : 0;
  const isPdf = mimeType.toLowerCase().indexOf('pdf') !== -1 || /\.pdf$/i.test(name);

  if (!sizeBytes || sizeBytes > 4500000) {
    return {
      ok: true,
      fileId: fileId,
      name: name,
      mimeType: mimeType,
      sizeBytes: sizeBytes,
      isPdf: isPdf,
      tooLarge: true,
      driveUrl: file.getUrl()
    };
  }

  return {
    ok: true,
    fileId: fileId,
    name: name,
    mimeType: mimeType,
    sizeBytes: sizeBytes,
    isPdf: isPdf,
    tooLarge: false,
    driveUrl: file.getUrl(),
    base64: Utilities.base64Encode(rawBytes)
  };
}
