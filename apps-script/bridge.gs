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
  justifyRecord: true,
  retryRecord: true,
  runAiCheck: true,
  storeDocument: true,
  listUsers: true,
  saveUser: true,
  listAudits: true,
  healthCheck: true,
  resolveNotes: true,
  verifyDuplicates: true,
  fixDuplicates: true,
  sendPasswordResetEmail: true,
  findRecordByClientRequestId: true,
  updateProfile: true,
  listEmailTemplates: true,
  saveEmailTemplate: true,
  sendTestEmail: true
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

function normalizeBridgeRecord_(rec, ss, runtime) {
  if (!rec) return null;
  const tz = (runtime && runtime.app && runtime.app.timezone) || 'Asia/Kolkata';
  const toIsoStr = function(v) {
    return v instanceof Date ? v.toISOString() : String(v || '');
  };
  return Object.assign({}, rec, {
    userId: normalizeEmail_(rec.userId || rec.email),
    email: normalizeEmail_(rec.email),
    targetRow: rec.targetRow ? Number(rec.targetRow) : null,
    expenseDate: formatBridgeIsoDate_(rec.expenseDate, tz),
    enteredAmount: Number(rec.enteredAmount || 0),
    retryCount: Number(rec.retryCount || 0),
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

function verifyBridgeSignature_(body, secret) {
  if (!secret) throw new Error('BRIDGE_SHARED_SECRET is not configured in Script Properties.');
  const ts = Number(body.ts || 0);
  const nonce = String(body.nonce || '').trim();
  const sig = String(body.sig || '').trim();
  const action = String(body.action || '').trim();
  const actorEmail = String(body.actorEmail || '').trim().toLowerCase();

  // Use payloadString if provided, otherwise fallback to object stringification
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

  const canonical = ts + ':' + nonce + ':' + action + ':' + payloadString + ':' + actorEmail;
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
function bridgeListRegistryRecords_(filters, page, pageSize, ss) {
  const f = filters || {};
  const size = Math.max(1, Math.min(100, Number(pageSize || 20)));
  const q = String(f.query || '').trim().toLowerCase();
  const status = String(f.status || '').trim().toUpperCase();
  const category = String(f.category || '').trim().toLowerCase();
  const dateFrom = String(f.dateFrom || '').trim();
  const dateTo = String(f.dateTo || '').trim();
  const owner = String(f.email || f.userId || '').trim().toLowerCase();

  const tz = (getRuntimeSettings_(ss).app.timezone) || 'Asia/Kolkata';
  const toIsoDate = function(value) {
    return formatBridgeIsoDate_(value, tz);
  };

  const all = listRegistryRecords_(null, 0, ss);
  const matched = all.filter(function(rec) {
    if (owner && normalizeEmail_(rec.email) !== owner) return false;
    if (status && String(rec.status || '').toUpperCase() !== status) return false;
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
        userId: actor.email,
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

    if (action === 'updateProfile') {
      const target = getUserRecordByEmail_(actor.email, ss);
      if (!target) throw new Error('SNP-AUTH-003: User not found.');
      const nextName = payload.name !== undefined ? (String(payload.name || '').trim() || target.name) : target.name;
      const nextAvatar = payload.avatarUrl !== undefined ? String(payload.avatarUrl || '').trim() : (target.avatarUrl || '');
      if (nextAvatar && !/^https:\/\//i.test(nextAvatar) && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(nextAvatar)) {
        throw new Error('SNP-VALID-001: Avatar must be an https:// URL or safe PNG/JPG image.');
      }
      if (nextAvatar.length > 120000) {
        throw new Error('SNP-VALID-001: Profile photo exceeds 90 KB limit. Choose a smaller image.');
      }
      upsertUserRecord_(actor.email, Object.assign({}, target, { name: nextName, avatarUrl: nextAvatar }), ss);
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

    if (action === 'getConfigVersion') {
      return bridgeJsonResponse_({
        ok: true,
        data: {
          version: runtime.environment.configVersion || '1',
          appVersion: runtime.environment.appVersion || '1.0.0',
          maintenanceMode: Boolean(runtime.environment.maintenanceMode)
        }
      });
    }

    if (action === 'listDropdowns') {
      const includeInactive = Boolean(payload.includeInactive) && isAdmin_(actor, runtime);
      const all = readListRowsWithMeta_(ss, includeInactive);
      return bridgeJsonResponse_({
        ok: true,
        data: includeInactive ? all : all.filter(function(x) { return x.active; })
      });
    }

    if (action === 'upsertDropdown') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: adminUpsertListItem_(actor.email, payload.item || payload, ss) });
    }

    if (action === 'editDropdown') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: adminEditListItem_(actor.email, Number(payload.rowNumber), payload.patch || payload, ss) });
    }

    if (action === 'reorderDropdown') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: adminReorderListItem_(actor.email, Number(payload.rowNumber), payload.direction, ss) });
    }

    if (action === 'deleteDropdown') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: adminDeleteListItem_(actor.email, Number(payload.rowNumber), ss) });
    }

    if (action === 'updateBranding') {
      requireBridgeAdmin_(actor, runtime);
      const patch = payload.patch || payload;
      return withScriptLock_(function() {
        const getOrCreateKeyValueSheet_ = function(sheetName) {
          let sh = ss.getSheetByName(sheetName);
          if (!sh) {
            sh = ss.insertSheet(sheetName);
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
          if (patch.workspaceSpreadsheetId !== undefined) {
            setConfigProperty_(CONFIG_KEYS.SPREADSHEET_ID, String(patch.workspaceSpreadsheetId || '').trim());
          }
          if (patch.workspaceSpreadsheetName !== undefined) {
            setConfigProperty_(CONFIG_KEYS.WORKSPACE_SPREADSHEET_NAME, String(patch.workspaceSpreadsheetName || '').trim());
          }
          if (patch.workspaceDriveFolderId !== undefined) {
            setConfigProperty_(CONFIG_KEYS.ROOT_DRIVE_FOLDER_ID, String(patch.workspaceDriveFolderId || '').trim());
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
        const nextVer = bumpConfigVersion_(ss, actor.email);
        if (typeof invalidateAllSnapNPayCaches_ === 'function') invalidateAllSnapNPayCaches_();
        appendAudit_('SYSTEM-CONFIG', actor.email, 'BRANDING_UPDATED', '', nextVer, 'Updated via bridge API', ss);
        return bridgeJsonResponse_({ ok: true, data: getPublicBootstrapConfig_(getRuntimeSettings_(ss, true)) });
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
      const allowedKeys = adminActor
        ? {
            comments: true, expensedetails: true, enteredamount: true, gpayfileid: true, gpayurl: true,
            status: true, retrycount: true, errorcode: true, errormessage: true, amountcheck: true,
            ocramount: true, difference: true, ocrprovider: true, ocrconfidence: true
          }
        : { comments: true, expensedetails: true, gpayfileid: true, gpayurl: true };
      const cleanPatch = {};
      Object.keys(patch).forEach(function(key) {
        if (allowedKeys[normalizeHeader_(key)]) cleanPatch[key] = patch[key];
      });
      if (!Object.keys(cleanPatch).length) {
        return bridgeJsonResponse_({ ok: true, data: normalizeBridgeRecord_(rec, ss, runtime) });
      }
      return withScriptLock_(function() {
        updateRegistryById_(id, cleanPatch, ss);
        const updated = findRegistryById_(id, ss);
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
      const cleanB64 = String(f.base64Content || '').replace(/^data:[^;]+;base64,/i, '');
      const valid = validateFilePayload_(
        { name: f.originalFilename, mimeType: f.mimeType, dataUrl: 'data:' + f.mimeType + ';base64,' + cleanB64 },
        runtime.app.maxFileMb,
        runtime.app.allowedMimeTypes,
        f.kind || 'Bill'
      );
      const uploaded = uploadSubmissionFile_(actor, String(f.recordId || 'TEMP'), valid, f.kind || 'Bill', runtime);
      return bridgeJsonResponse_({
        ok: true,
        data: {
          driveFileId: uploaded.id,
          driveUrl: uploaded.url,
          folderId: uploaded.folderId,
          fileSize: valid.sizeBytes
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
            : ''
        });
      });
      return bridgeJsonResponse_({ ok: true, data: allUsers });
    }

    if (action === 'saveUser') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: upsertUserRecord_(actor.email, payload.user || payload, ss) });
    }

    if (action === 'listAudits') {
      requireBridgeAdmin_(actor, runtime);
      return bridgeJsonResponse_({ ok: true, data: bridgeListAuditRecords_(payload.filter || {}, Number(payload.page || 1), Number(payload.pageSize || 20), ss) });
    }

    if (action === 'healthCheck') {
      requireBridgeAdmin_(actor, runtime);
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

    return bridgeJsonResponse_({ ok: false, errorCode: 'SNP-BRIDGE-ACTION', error: 'Unsupported bridge action: ' + action });
  } catch (err) {
    const msg = err && err.message ? String(err.message) : String(err);
    const codeMatch = msg.match(/^(SNP-[A-Z0-9-]+):/);
    return bridgeJsonResponse_({
      ok: false,
      errorCode: codeMatch ? codeMatch[1] : 'SNP-BRIDGE-ERR',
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

  return withScriptLock_(function() {
    if (clientRequestId) {
      const existing = findRegistryByClientRequestId_(clientRequestId, ss);
      if (existing && (existing.status === 'SYNCED' || existing.status === 'SYNCED_NOTIFICATION_FAILED' || existing.status === 'NEEDS_JUSTIFICATION')) {
        return normalizeBridgeRecord_(existing, ss, runtime);
      }
    }

    const reimbursementId = String(raw.reimbursementId || ('RNP-' + Utilities.formatDate(new Date(), runtime.app.timezone, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 8).toUpperCase()));
    const now = nowIso_();
    const billUrls = raw.driveUrl ? String(raw.driveUrl).split('\n').filter(Boolean) : [];
    const billIds = raw.driveFileId ? String(raw.driveFileId).split(/\s+|\n+|,/).map(function(s) { return s.trim(); }).filter(Boolean) : [];
    const commentUrl = String(raw.commentUrl || '').trim();
    const isManualOcr = !runtime.app || runtime.app.ocrMode === 'MANUAL';

    const baseRecord = {
      reimbursementId: reimbursementId,
      clientRequestId: clientRequestId,
      email: user.email,
      name: user.name,
      sheetName: user.sheetName,
      driveFileId: String(raw.driveFileId || ''),
      driveUrl: String(raw.driveUrl || ''),
      gpayFileId: String(raw.gpayFileId || ''),
      gpayUrl: String(raw.gpayUrl || ''),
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
      comments: valid.comments + (commentUrl ? (valid.comments ? '\n' : '') + '[Photo: ' + commentUrl + ']' : ''),
      status: 'PROCESSING',
      errorCode: '',
      errorMessage: '',
      createdAt: now,
      updatedAt: now,
      appVersion: runtime.environment.appVersion,
      configVersion: runtime.environment.configVersion,
      environment: runtime.environment.environment,
      targetRow: '',
      retryCount: 0
    };
    const reg = registerSubmissionIfNew_(baseRecord, ss);
    const activeId = reg.duplicate ? reg.record.reimbursementId : reimbursementId;
    if (reg.duplicate && reg.record && reg.record.status === 'SYNCED') {
      return normalizeBridgeRecord_(reg.record, ss, runtime);
    }

    const amountResult = (runtime.app.ocrMode && runtime.app.ocrMode !== 'MANUAL' && runtime.app.ocrMode !== 'OFF' && billIds.length)
      ? checkBillAmount_(valid.amount, billIds.map(function(id, idx) { return { id: id, url: billUrls[idx] || '', name: 'bill_' + (idx + 1) }; }), runtime)
      : {
          status: 'PENDING',
          billAmount: null,
          difference: null,
          provider: isManualOcr ? 'MANUAL' : runtime.app.ocrMode,
          reason: isManualOcr ? 'MANUAL_MODE' : 'OCR_DISABLED'
        };

    if (amountResult.status === 'MISMATCH' && (!valid.comments || (runtime.app.gpayPolicy === 'REQUIRED_ON_MISMATCH' && !raw.gpayUrl) || runtime.app.mismatchRequireExplicitConfirm)) {
      updateRegistryById_(activeId, {
        Status: 'NEEDS_JUSTIFICATION',
        AmountCheck: amountResult.status,
        OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
        Difference: amountResult.difference === null ? '' : amountResult.difference,
        OCRProvider: amountResult.provider || '',
        OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence
      }, ss);
      appendAudit_(activeId, user.email, 'MOBILE_BRIDGE_MISMATCH', 'PROCESSING', 'NEEDS_JUSTIFICATION', 'Mismatch requires justification.', ss);
      let mailStatus = 'SKIPPED';
      let mailDetail = '';
      if (typeof sendTemplatedNotification_ === 'function') {
        const symbol = runtime.organization.currency_symbol || '₹';
        const mailRes = sendTemplatedNotification_('MISMATCH_NEEDS_JUSTIFICATION', user, {
          reimbursementId: activeId,
          status: 'NEEDS_JUSTIFICATION',
          amount: formatMoney_(valid.amount, symbol),
          ocrAmount: formatOptionalMoney_(amountResult.billAmount, symbol, 'N/A'),
          difference: formatOptionalMoney_(amountResult.difference, symbol, 'N/A'),
          amountCheck: amountResult.status,
          sheetName: user.sheetName,
          billUrls: String(raw.driveUrl || ''),
          gpayUrl: String(raw.gpayUrl || ''),
          commentUrl: commentUrl,
          portalUrl: 'https://websnapnpay.vercel.app/',
          details: 'Receipt amount does not match entered amount. Employee explanation is required.'
        }, runtime, ss);
        if (mailRes && mailRes.ok && !mailRes.skipped) mailStatus = 'SENT';
        else if (mailRes && mailRes.skipped) {
          mailStatus = 'SKIPPED';
          mailDetail = String(mailRes.reason || '');
        } else {
          mailStatus = 'FAILED';
          mailDetail = String((mailRes && (mailRes.error || mailRes.reason)) || '');
        }
      }
      return Object.assign({}, normalizeBridgeRecord_(findRegistryById_(activeId, ss), ss, runtime), {
        emailNotificationStatus: mailStatus,
        emailNotificationDetail: mailDetail
      });
    }

    let targetRow;
    try {
      targetRow = appendToEmployeeSheet_(
        user,
        Object.assign({}, valid, { parsedDate: valid.parsedDate, commentUrl: commentUrl }),
        activeId,
        billUrls,
        amountResult,
        raw.gpayUrl || '',
        runtime,
        ss
      );
    } catch (sheetErr) {
      if (typeof notifySubmissionFailure_ === 'function') {
        notifySubmissionFailure_(user, {
          err: sheetErr,
          reimbursementId: activeId,
          clientRequestId: clientRequestId,
          amount: valid.amount,
          billUrls: String(raw.driveUrl || ''),
          gpayUrl: String(raw.gpayUrl || ''),
          commentUrl: commentUrl,
          portalUrl: 'https://websnapnpay.vercel.app/',
          operation: 'bridgeCreateRecordForUser',
          actorEmail: user.email,
          oldStatus: 'PROCESSING',
          newStatus: 'FAILED_RETRYABLE'
        }, runtime, ss);
      }
      throw sheetErr;
    }

    updateRegistryById_(activeId, {
      Status: 'SYNCED',
      TargetRow: targetRow,
      AmountCheck: amountResult.status || 'PENDING',
      OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
      Difference: amountResult.difference === null ? '' : amountResult.difference,
      OCRProvider: amountResult.provider || (isManualOcr ? 'MANUAL' : runtime.app.ocrMode),
      OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence,
      ErrorCode: '',
      ErrorMessage: ''
    }, ss);
    appendAudit_(activeId, user.email, 'MOBILE_BRIDGE_SYNCED', 'PROCESSING', 'SYNCED', 'Row=' + targetRow, ss);
    let mailStatus = 'SKIPPED';
    let mailDetail = '';
    if (typeof sendTemplatedNotification_ === 'function') {
      const symbol = runtime.organization.currency_symbol || '₹';
      const mailRes = sendTemplatedNotification_('SUBMISSION_SYNCED', user, {
        reimbursementId: activeId,
        status: 'SYNCED',
        amount: formatMoney_(valid.amount, symbol),
        ocrAmount: formatOptionalMoney_(amountResult.billAmount, symbol, isManualOcr ? 'Manual Review' : 'N/A'),
        difference: formatOptionalMoney_(amountResult.difference, symbol, 'N/A'),
        amountCheck: amountResult.status || 'PENDING',
        sheetName: user.sheetName,
        targetRow: targetRow,
        billUrls: String(raw.driveUrl || ''),
        gpayUrl: String(raw.gpayUrl || ''),
        commentUrl: commentUrl,
        portalUrl: 'https://websnapnpay.vercel.app/',
        details: 'Synced via SnapNPay.'
      }, runtime, ss);
      if (mailRes && mailRes.ok && !mailRes.skipped) mailStatus = 'SENT';
      else if (mailRes && mailRes.skipped) {
        mailStatus = 'SKIPPED';
        mailDetail = String(mailRes.reason || '');
      } else {
        mailStatus = 'FAILED';
        mailDetail = String((mailRes && (mailRes.error || mailRes.reason)) || '');
      }
    }
    const sheetUrl = user.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function'
      ? buildEmployeeSheetRowUrl_(ss, user.sheetName, targetRow)
      : '';
    const driveFolderUrl = user.driveFolderId && typeof buildDriveFolderUrl_ === 'function'
      ? buildDriveFolderUrl_(user.driveFolderId)
      : '';
    const finalRec = normalizeBridgeRecord_(findRegistryById_(activeId, ss), ss, runtime);
    return Object.assign({}, finalRec, {
      sheetUrl: sheetUrl,
      driveFolderUrl: driveFolderUrl,
      emailNotificationStatus: mailStatus,
      emailNotificationDetail: mailDetail
    });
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
  const users = getAllUsers_(ss).filter(function(u) { return u.active && u.sheetName; });
  const tplMeta = typeof detectTemplateSheet_ === 'function' ? detectTemplateSheet_(ss, runtime) : null;
  const listsData = typeof getLists === 'function' ? getLists(ss) : [];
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
    if (!dryRun && typeof resolveNotesBySheetCategory_ === 'function') {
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
    appendAudit_('SYSTEM-REPAIR', actor.email, 'SHEET_REPAIRED', '', 'ALL_ACTIVE', 'Checked/repaired ' + results.length + ' sheet(s)', ss);
  }
  return {
    ok: true,
    dryRun: dryRun,
    checkedCount: results.length,
    results: results
  };
}
