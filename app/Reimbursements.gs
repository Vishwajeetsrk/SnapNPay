/**
 * SnapNPay - Main Orchestration, Retry & Admin Endpoints
 */

function doGet() {
  const paths = ['apps-script/Index', 'Index', 'web/Index'];
  let output = null;
  for (let i = 0; i < paths.length; i++) {
    try {
      output = HtmlService.createHtmlOutputFromFile(paths[i]);
      break;
    } catch (e) {
      // Try next file location (clasp subpath vs flat Apps Script editor).
    }
  }
  if (!output) {
    throw new Error('Frontend UI template (Index.html) not found.');
  }

  let title = 'SnapNPay';
  try {
    const rt = getRuntimeSettings_();
    title = rt.app.appName + ' — ' + rt.organization.organization_short_name;
  } catch (e) {
    // Allow initial unconfigured load to render setup guidance cleanly.
  }

  return output
    .setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function getAppBootstrap() {
  let publicConfig = null;
  let ss = null;
  let runtime = null;

  try {
    ss = getMainSpreadsheet_();
    runtime = getRuntimeSettings_(ss);
    publicConfig = getPublicBootstrapConfig_(runtime);
  } catch (cfgErr) {
    const propCfg = getConfig_();
    publicConfig = {
      appName: DEFAULTS.APP_NAME,
      environment: propCfg.environment || DEFAULTS.ENVIRONMENT,
      appVersion: propCfg.appVersion || DEFAULTS.APP_VERSION,
      organization: {
        name: ORG_DEFAULTS.organization_name,
        shortName: ORG_DEFAULTS.organization_short_name,
        tagline: ORG_DEFAULTS.organization_tagline
      }
    };
    return {
      authorized: false,
      error: cfgErr && cfgErr.message ? cfgErr.message : String(cfgErr),
      config: publicConfig
    };
  }

  try {
    const user = getCurrentUser(runtime, ss);
    let lists = {};
    let displayLabels = {};
    let listsFromFallbackCache = false;
    let listsConfigured = false;
    try {
      const lm = getActiveListsMap_(ss);
      lists = lm.lists || {};
      displayLabels = lm.displayLabels || {};
      listsFromFallbackCache = Boolean(lm.fromFallbackCache);
      listsConfigured = Object.keys(lists).length > 0;
    } catch (listErr) {
      listsConfigured = false;
    }

    const page1 = listUserSubmissionsPaginated_(user.email, 1, 5, {}, runtime, ss);
    return {
      authorized: true,
      listsConfigured: listsConfigured,
      listsFromFallbackCache: listsFromFallbackCache,
      user: {
        email: user.email,
        name: user.name,
        role: user.role,
        isAdmin: isAdmin_(user, runtime),
        defaultProject: user.defaultProject,
        sheetName: user.sheetName || '',
        sheetUrl: user.sheetName ? buildEmployeeSheetRowUrl_(ss, user.sheetName, 0) : '',
        driveFolderUrl: user.driveFolderId ? buildDriveFolderUrl_(user.driveFolderId) : '',
        sheetMapped: Boolean(user.sheetName),
        driveMapped: Boolean(user.driveFolderId)
      },
      config: publicConfig,
      lists: lists,
      displayLabels: displayLabels,
      submissions: page1.items,
      submissionsTotal: page1.total,
      hasMoreSubmissions: page1.page < page1.totalPages
    };
  } catch (authErr) {
    return {
      authorized: false,
      error: authErr && authErr.message ? authErr.message : String(authErr),
      config: publicConfig
    };
  }
}

function getFormOptions() {
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  const listsData = getActiveListsMap_(ss);

  return {
    user: {
      email: user.email,
      name: user.name,
      role: user.role,
      isAdmin: isAdmin_(user, runtime),
      defaultProject: user.defaultProject,
      sheetMapped: Boolean(user.sheetName),
      driveMapped: Boolean(user.driveFolderId)
    },
    config: getPublicBootstrapConfig_(runtime),
    lists: listsData.lists
  };
}

function buildSheetTabIdMap_(ss, forceRefresh) {
  if (!forceRefresh && typeof cacheGetJson_ === 'function' && typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.TAB_IDS) {
    const cached = cacheGetJson_(CACHE_KEYS_.TAB_IDS);
    if (cached && typeof cached === 'object') return cached;
  }
  const map = {};
  if (!ss || typeof ss.getSheets !== 'function') return map;
  ss.getSheets().forEach(function(sh) {
    const name = String(sh.getName() || '').trim().toLowerCase();
    if (!name) return;
    const gid = typeof sh.getSheetId === 'function' ? sh.getSheetId() : null;
    map[name] = gid !== null && gid !== undefined ? gid : '';
  });
  if (typeof cachePutJson_ === 'function' && typeof CACHE_KEYS_ !== 'undefined' && CACHE_KEYS_.TAB_IDS) {
    cachePutJson_(CACHE_KEYS_.TAB_IDS, map, 300);
  }
  return map;
}

function buildDriveFolderUrl_(rawFolderId) {
  const cleanId = rawFolderId && typeof extractDriveId_ === 'function' ? extractDriveId_(rawFolderId) : String(rawFolderId || '').trim();
  return cleanId ? ('https://drive.google.com/drive/folders/' + encodeURIComponent(cleanId)) : '';
}

function buildMasterSpreadsheetUrl_(ss) {
  const ssId = (typeof getConfig_ === 'function' ? getConfig_().spreadsheetId : '') || (ss && typeof ss.getId === 'function' ? ss.getId() : '') || '';
  return ssId ? ('https://docs.google.com/spreadsheets/d/' + encodeURIComponent(ssId) + '/edit') : '';
}

function buildUserDriveFolderMap_(ss) {
  const map = {};
  if (typeof getAllUsers_ !== 'function') return map;
  getAllUsers_(ss).forEach(function(u) {
    if (u && u.email && u.driveFolderId) {
      map[normalizeEmail_(u.email)] = buildDriveFolderUrl_(u.driveFolderId);
    }
  });
  return map;
}

function inferFailureContext_(err, operationLabel) {
  const msg = err && err.message ? err.message : String(err || 'Unknown error');
  const codeMatch = msg.match(/\b(SNP-[A-Z0-9-]+|SAFE_WRITE_BLOCKED|OCR_[A-Z0-9_]+)\b/);
  const errorCode = codeMatch ? codeMatch[1] : 'SUBMISSION_ERROR';
  let howToFix = 'Open SnapNPay Portal and click Retry on this entry. Your uploaded bill(s) are already saved in Google Drive, so retrying will not create duplicate rows or duplicate uploads.';
  if (/SNP-REGISTRY-ROW-DUPLICATE/i.test(msg)) {
    howToFix = 'Admin: Open Entries & Audit in SnapNPay and click "Fix & Re-sync Duplicates" to detach any duplicate row mapping and write missing entries onto their own safe Excel row.';
  } else if (/Drive folder|ROOT_DRIVE_FOLDER_ID/i.test(msg)) {
    howToFix = 'Admin: Open Admin Center -> Users, pick this employee, verify or re-select their Google Drive Folder ID/link, then Retry this entry.';
  } else if (/SHEET_.*VERIFICATION_FAILED|SHEET_COMMENT_ATTACHMENT_LINK_FAILED/i.test(msg)) {
    howToFix = 'Open the employee Excel/Google Sheet tab to check the row, then click Retry from SnapNPay Portal or Entries & Audit.';
  } else if (/SAFE_WRITE_BLOCKED|summary|footer/i.test(msg)) {
    howToFix = 'Check the employee Google Sheet tab for unexpected text/totals in the data block starting row 4, then click Retry.';
  }
  return {
    errMsg: msg,
    errorCode: errorCode,
    failedStage: operationLabel || 'Submission / Sync',
    howToFix: howToFix
  };
}

function notifySubmissionFailure_(user, info, runtime, ss) {
  const opts = info || {};
  const errCtx = inferFailureContext_(opts.err, opts.operation);
  const recId = opts.reimbursementId || '';
  if (recId) {
    try {
      updateRegistryById_(recId, {
        Status: opts.newStatus || 'FAILED_RETRYABLE',
        ErrorCode: errCtx.errorCode,
        ErrorMessage: errCtx.errMsg
      }, ss);
    } catch (ignore) {}
  }
  if (typeof handleError === 'function') {
    handleError(opts.err, {
      reimbursementId: recId,
      clientRequestId: opts.clientRequestId || '',
      employeeEmail: user ? user.email : '',
      sheetName: user ? user.sheetName : '',
      operation: opts.operation || 'submitOrRetry',
      oldStatus: opts.oldStatus || 'PROCESSING',
      newStatus: opts.newStatus || 'FAILED_RETRYABLE',
      ss: ss
    });
  } else if (recId) {
    appendAudit_(recId, opts.actorEmail || (user ? user.email : ''), 'FAILED', opts.oldStatus || 'PROCESSING', opts.newStatus || 'FAILED_RETRYABLE', errCtx.errMsg, ss);
  }
  const symbol = (runtime && runtime.organization && runtime.organization.currency_symbol) || '₹';
  sendTemplatedNotification_('SUBMISSION_FAILED', user, {
    reimbursementId: recId,
    status: opts.newStatus || 'FAILED_RETRYABLE',
    amount: opts.amount !== undefined && opts.amount !== '' ? formatMoney_(opts.amount, symbol) : '',
    sheetName: (user && user.sheetName) || opts.sheetName || '',
    targetRow: opts.targetRow || '',
    driveFolderId: (user && user.driveFolderId) || opts.driveFolderId || '',
    billUrls: opts.billUrls || '',
    gpayUrl: opts.gpayUrl || '',
    errorCode: errCtx.errorCode,
    failedStage: errCtx.failedStage,
    howToFix: errCtx.howToFix,
    details: errCtx.errMsg
  }, runtime, ss);
}

function buildEmployeeSheetRowUrl_(ss, sheetName, targetRow, sheetIdMapOpt) {
  const ssId = (typeof getConfig_ === 'function' ? getConfig_().spreadsheetId : '') || '';
  if (!ssId) return '';
  let url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(ssId) + '/edit';
  const cleanName = String(sheetName || '').trim().toLowerCase();
  let gid = '';
  if (cleanName) {
    if (sheetIdMapOpt && sheetIdMapOpt[cleanName] !== undefined) {
      gid = sheetIdMapOpt[cleanName];
    } else if (ss && typeof findSheetByNameCompat_ === 'function') {
      const sh = findSheetByNameCompat_(ss, sheetName);
      if (sh && typeof sh.getSheetId === 'function') gid = sh.getSheetId();
    }
  }
  const hashParts = [];
  if (gid !== '' && gid !== null && gid !== undefined) hashParts.push('gid=' + gid);
  const rowNum = Number(targetRow || 0);
  if (rowNum > 0) hashParts.push('range=A' + rowNum);
  if (hashParts.length) url += '#' + hashParts.join('&');
  return url;
}

function formatDuplicateResult_(existing, ssOpt) {
  const billUrls = String(existing.driveUrl || '').split('\n').filter(Boolean);
  const ss = ssOpt || (typeof getMainSpreadsheet_ === 'function' ? getMainSpreadsheet_() : null);
  return {
    ok: true,
    duplicate: true,
    reimbursementId: existing.reimbursementId,
    status: existing.status,
    sheetName: existing.sheetName,
    targetRow: existing.targetRow || null,
    sheetUrl: buildEmployeeSheetRowUrl_(ss, existing.sheetName, existing.targetRow),
    billUrls: billUrls,
    gpayUrl: existing.gpayUrl || '',
    amountCheck: {
      status: existing.amountCheck || 'PENDING',
      billAmount: existing.ocrAmount,
      difference: existing.difference,
      confidence: existing.ocrConfidence,
      provider: existing.ocrProvider || ''
    }
  };
}

function finalizeSyncToEmployeeSheet_(user, reimbursementId, payloadForSheet, amountResult, gpayFile, oldStatus, actorEmail, runtime, ss, extraRegistryPatchOpt) {
  const syncRes = withScriptLock_(function() {
    const fresh = findRegistryById_(reimbursementId, ss);
    if (!fresh) throw new Error('Reimbursement record disappeared: ' + reimbursementId);

    if (fresh.targetRow && (fresh.status === 'SYNCED' || fresh.status === 'SYNCED_NOTIFICATION_FAILED')) {
      return {
        alreadySynced: true,
        targetRow: fresh.targetRow,
        status: fresh.status,
        billUrls: String(fresh.driveUrl || '').split('\n').filter(Boolean),
        gpayUrl: fresh.gpayUrl || ''
      };
    }

    const billUrls = String(fresh.driveUrl || '').split('\n').filter(Boolean);
    const gpayUrl = gpayFile ? gpayFile.url : (fresh.gpayUrl || '');
    const targetRow = appendToEmployeeSheet_(
      user,
      payloadForSheet,
      reimbursementId,
      billUrls,
      amountResult,
      gpayUrl,
      runtime,
      ss
    );

    const patch = Object.assign({}, extraRegistryPatchOpt || {}, {
      Status: 'SYNCED',
      TargetRow: targetRow,
      ErrorCode: '',
      ErrorMessage: ''
    });
    if (payloadForSheet.comments !== undefined) patch.Comments = payloadForSheet.comments;
    if (gpayFile) {
      patch.GPayFileId = gpayFile.id;
      patch.GPayURL = gpayFile.url;
    }

    updateRegistryById_(reimbursementId, patch, ss);
    appendAudit_(
      reimbursementId,
      actorEmail,
      'SHEET_SYNCED',
      oldStatus,
      'SYNCED',
      'Sheet=' + user.sheetName + ', Row=' + targetRow +
        (amountResult && amountResult.status ? ', Check=' + amountResult.status : ''),
      ss
    );

    return {
      alreadySynced: false,
      targetRow: targetRow,
      status: 'SYNCED',
      billUrls: billUrls,
      gpayUrl: gpayUrl
    };
  });

  const sheetUrl = buildEmployeeSheetRowUrl_(ss, user.sheetName, syncRes.targetRow);

  if (syncRes.alreadySynced) {
    return {
      ok: true,
      duplicate: true,
      reimbursementId: reimbursementId,
      status: syncRes.status,
      sheetName: user.sheetName,
      targetRow: syncRes.targetRow,
      sheetUrl: sheetUrl,
      billUrls: syncRes.billUrls,
      gpayUrl: syncRes.gpayUrl,
      amountCheck: amountResult
    };
  }

  const symbol = runtime.organization.currency_symbol || '₹';
  const ocrFallback = (amountResult && (amountResult.provider === 'MANUAL' || amountResult.reason === 'MANUAL_MODE')) ||
    (runtime && runtime.app && runtime.app.ocrMode === 'MANUAL')
    ? 'Manual Review'
    : 'N/A';
  let mailRes = { ok: true, recipients: [user.email] };
  try {
    const detailSummary = [
      'Date: ' + formatDateValueForSheet_(payloadForSheet.expenseDate, runtime.app.timezone),
      'Type: ' + (payloadForSheet.expenseType || '-'),
      'Location: ' + (payloadForSheet.location || '-'),
      payloadForSheet.cciName ? ('CCI: ' + payloadForSheet.cciName) : '',
      payloadForSheet.modeOfTransport ? ('Transport: ' + payloadForSheet.modeOfTransport) : '',
      payloadForSheet.projectAdmin ? ('Project: ' + payloadForSheet.projectAdmin) : '',
      payloadForSheet.expenseDetails ? ('Details: ' + payloadForSheet.expenseDetails) : '',
      payloadForSheet.comments ? ('Comments: ' + payloadForSheet.comments) : '',
      'Recorded in sheet "' + user.sheetName + '" at row ' + syncRes.targetRow + '.'
    ].filter(Boolean).join(' • ');
    mailRes = sendTemplatedNotification_('SUBMISSION_SYNCED', user, {
      reimbursementId: reimbursementId,
      status: 'SYNCED',
      amount: formatMoney_(payloadForSheet.amount, symbol),
      ocrAmount: formatOptionalMoney_(amountResult && amountResult.billAmount, symbol, ocrFallback),
      difference: formatOptionalMoney_(amountResult && amountResult.difference, symbol, 'N/A'),
      amountCheck: amountResult ? amountResult.status : 'PENDING',
      sheetName: user.sheetName,
      targetRow: syncRes.targetRow,
      billUrls: syncRes.billUrls.join('\n'),
      gpayUrl: syncRes.gpayUrl || '',
      commentUrl: syncRes.commentUrl || '',
      details: detailSummary
    }, runtime, ss);
  } catch (mailErr) {
    console.warn('[Reimbursements] Email dispatch deferred:', mailErr);
  }

  let finalStatus = 'SYNCED';
  if (!mailRes.ok) {
    finalStatus = 'SYNCED_NOTIFICATION_FAILED';
    updateRegistryById_(reimbursementId, {
      Status: finalStatus,
      ErrorCode: 'EMAIL_ERROR',
      ErrorMessage: mailRes.error || 'Notification send failed.'
    }, ss);
    appendAudit_(reimbursementId, actorEmail, 'EMAIL_FAILED', 'SYNCED', finalStatus, mailRes.error || 'Mail send failed.', ss);
  }

  const empDriveUrl = user && user.driveFolderId ? buildDriveFolderUrl_(user.driveFolderId) : '';
  return {
    ok: true,
    reimbursementId: reimbursementId,
    status: finalStatus,
    sheetName: user.sheetName,
    targetRow: syncRes.targetRow,
    sheetUrl: sheetUrl,
    billUrls: syncRes.billUrls,
    gpayUrl: syncRes.gpayUrl,
    amountCheck: amountResult,
    submissionItem: {
      reimbursementId: reimbursementId,
      date: formatDateValueForSheet_(payloadForSheet.parsedDate || payloadForSheet.date, runtime.app.timezone),
      type: payloadForSheet.expenseType,
      location: payloadForSheet.location,
      cciName: payloadForSheet.cciName || '',
      modeOfTransport: payloadForSheet.modeOfTransport || '',
      projectAdmin: payloadForSheet.projectAdmin || '',
      expenseDetails: payloadForSheet.expenseDetails || '',
      comments: payloadForSheet.comments || '',
      amount: Number(payloadForSheet.amount || 0),
      ocrAmount: amountResult ? amountResult.billAmount : null,
      difference: amountResult ? amountResult.difference : null,
      amountCheck: amountResult ? amountResult.status : 'PENDING',
      status: finalStatus,
      driveUrl: (syncRes.billUrls || []).join('\n'),
      gpayUrl: syncRes.gpayUrl || '',
      driveFolderUrl: empDriveUrl,
      sheetName: user.sheetName,
      targetRow: syncRes.targetRow,
      sheetUrl: sheetUrl,
      errorCode: finalStatus === 'SYNCED_NOTIFICATION_FAILED' ? 'EMAIL_ERROR' : '',
      errorMessage: finalStatus === 'SYNCED_NOTIFICATION_FAILED' ? (mailRes.error || 'Notification send failed.') : '',
      duplicateRowConflict: false,
      duplicateIds: [],
      createdAt: nowIso_(),
      updatedAt: nowIso_()
    }
  };
}

function runUploadStage_(payload, user, runtime, ss) {
  const valid = validateSubmission_(payload, user, runtime, ss);
  const reimbursementId = generateReimbursementId_();
  const createdAt = nowIso_();

  const registration = registerSubmissionIfNew_({
    reimbursementId: reimbursementId,
    clientRequestId: valid.clientRequestId,
    email: user.email,
    name: user.name,
    sheetName: user.sheetName,
    expenseDate: valid.date,
    expenseType: valid.expenseType,
    location: valid.location,
    cciName: valid.cciName,
    modeOfTransport: valid.modeOfTransport,
    expenseDetails: valid.expenseDetails,
    projectAdmin: valid.projectAdmin,
    enteredAmount: valid.amount,
    comments: valid.comments,
    commentFileId: String(payload.commentFileId || ''),
    commentUrl: String(payload.commentUrl || ''),
    status: 'PROCESSING',
    createdAt: createdAt,
    updatedAt: createdAt,
    appVersion: runtime.environment.appVersion,
    configVersion: runtime.environment.configVersion,
    environment: runtime.environment.environment,
    retryCount: 0
  }, ss);

  let activeReimbursementId = reimbursementId;
  if (registration.duplicate) {
    const existing = registration.record;
    if (existing.status === 'FAILED_RETRYABLE') {
      if (existing.driveUrl) {
        return {
          alreadyUploaded: true,
          duplicateRetry: true,
          reimbursementId: existing.reimbursementId,
          valid: valid,
          existing: existing
        };
      }
      activeReimbursementId = existing.reimbursementId;
      updateRegistryById_(activeReimbursementId, {
        Status: 'PROCESSING',
        ErrorCode: '',
        ErrorMessage: '',
        RetryCount: (existing.retryCount || 0) + 1
      }, ss);
      appendAudit_(activeReimbursementId, user.email, 'RETRY_RESUMED', 'FAILED_RETRYABLE', 'PROCESSING', 'Resuming failed submission before Drive upload.', ss);
    } else {
      return {
        alreadyDone: true,
        duplicateResult: formatDuplicateResult_(existing)
      };
    }
  } else {
    appendAudit_(activeReimbursementId, user.email, 'SUBMITTED', '', 'PROCESSING', 'Submission accepted.', ss);
  }

  const billUploads = [];
  try {
    valid.validatedFiles.forEach(function(vFile) {
      billUploads.push(uploadSubmissionFile_(user, activeReimbursementId, vFile, 'BILL', runtime));
    });

    const billIdsCsv = billUploads.map(function(x) { return x.id; }).join(',');
    const billUrls = billUploads.map(function(x) { return x.url; });
    updateRegistryById_(activeReimbursementId, {
      DriveFileId: billIdsCsv,
      DriveURL: billUrls.join('\n'),
      Status: 'BILL_UPLOADED'
    }, ss);
    const verifiedReg = findRegistryById_(activeReimbursementId, ss);
    if (!verifiedReg || verifiedReg.driveFileId !== billIdsCsv || verifiedReg.driveUrl !== billUrls.join('\n')) {
      throw new Error('SNP-DRIVE-VERIFY-001: Stored Registry Drive link read-back verification failed.');
    }
    appendAudit_(activeReimbursementId, user.email, 'BILL_UPLOADED', 'PROCESSING', 'BILL_UPLOADED', billUrls.join('\n'), ss);

    let gpayUpload = null;
    if (valid.validatedGpayProof) {
      gpayUpload = uploadSubmissionFile_(user, activeReimbursementId, valid.validatedGpayProof, 'GPAY', runtime);
      updateRegistryById_(activeReimbursementId, {
        GPayFileId: gpayUpload.id,
        GPayURL: gpayUpload.url
      }, ss);
      appendAudit_(activeReimbursementId, user.email, 'GPAY_UPLOADED', 'BILL_UPLOADED', 'BILL_UPLOADED', gpayUpload.url, ss);
    }

    return {
      alreadyDone: false,
      reimbursementId: activeReimbursementId,
      valid: valid,
      billUploads: billUploads,
      billUrls: billUrls,
      gpayUpload: gpayUpload
    };
  } catch (err) {
    notifySubmissionFailure_(user, {
      err: err,
      reimbursementId: activeReimbursementId,
      clientRequestId: valid.clientRequestId,
      amount: valid.amount,
      billUrls: typeof billUrls !== 'undefined' && Array.isArray(billUrls) ? billUrls.join('\n') : '',
      gpayUrl: typeof gpayUpload !== 'undefined' && gpayUpload ? gpayUpload.url : '',
      operation: 'uploadSubmissionStage',
      oldStatus: 'PROCESSING',
      newStatus: 'FAILED_RETRYABLE'
    }, runtime, ss);
    throw err;
  }
}

function runVerifyAndSyncStage_(reimbursementId, user, validOpt, billUploadsOpt, gpayUploadOpt, runtime, ss) {
  let rec = null;
  let valid = validOpt;
  let billUploads = billUploadsOpt;
  let gpayUpload = gpayUploadOpt;

  if (!valid || !billUploads) {
    rec = findRegistryById_(reimbursementId, ss);
    if (!rec) throw new Error('Reimbursement ID not found: ' + reimbursementId);
    if (rec.email !== user.email && !isAdmin_(user, runtime)) {
      throw new Error('You are not allowed to process this reimbursement.');
    }
    if (rec.status === 'SYNCED' || rec.status === 'SYNCED_NOTIFICATION_FAILED') {
      return formatDuplicateResult_(rec);
    }
    const billIds = String(rec.driveFileId || '').split(',').filter(Boolean);
    const billUrls = String(rec.driveUrl || '').split('\n').filter(Boolean);
    billUploads = billIds.map(function(id, idx) {
      return { id: id, url: billUrls[idx] || '', name: 'bill_' + (idx + 1) };
    });
    gpayUpload = rec.gpayUrl ? { id: rec.gpayFileId, url: rec.gpayUrl } : null;
    valid = {
      amount: rec.enteredAmount,
      clientRequestId: rec.clientRequestId,
      date: formatDateValueForSheet_(rec.expenseDate, runtime.app.timezone),
      expenseType: rec.expenseType,
      location: rec.location,
      cciName: rec.cciName,
      modeOfTransport: rec.modeOfTransport,
      expenseDetails: rec.expenseDetails,
      projectAdmin: rec.projectAdmin,
      comments: rec.comments
    };
  }

  try {
    const billUrls = billUploads.map(function(x) { return x.url; });
    const amountResult = checkBillAmount_(valid.amount, billUploads, runtime);
    const nextStatus = amountResult.status === 'MISMATCH'
      ? 'NEEDS_JUSTIFICATION'
      : amountResult.status === 'MATCH'
        ? 'READY_FOR_SHEET_SYNC'
        : 'PENDING_AMOUNT_CHECK';

    const ocrPatch = {
      OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
      Difference: amountResult.difference === null ? '' : amountResult.difference,
      AmountCheck: amountResult.status,
      OCRProvider: amountResult.provider || '',
      OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence,
      Status: nextStatus
    };
    if (amountResult.errorDetail) {
      ocrPatch.ErrorCode = amountResult.reason || 'OCR_PENDING';
      ocrPatch.ErrorMessage = amountResult.errorDetail;
    }

    const gpayRequiredOnMismatch = runtime.app.gpayPolicy === 'REQUIRED_ON_MISMATCH';
    const needsExplicitJustification = amountResult.status === 'MISMATCH' && (
      !valid.comments ||
      runtime.app.mismatchRequireExplicitConfirm ||
      (gpayRequiredOnMismatch && !gpayUpload)
    );

    if (needsExplicitJustification) {
      updateRegistryById_(reimbursementId, ocrPatch, ss);
      appendAudit_(
        reimbursementId,
        user.email,
        'AMOUNT_CHECKED',
        'BILL_UPLOADED',
        nextStatus,
        amountResult.status + (amountResult.reason ? ' (' + amountResult.reason + ')' : ''),
        ss
      );
      const symbol = runtime.organization.currency_symbol || '₹';
      const ocrFallback = (amountResult && (amountResult.provider === 'MANUAL' || amountResult.reason === 'MANUAL_MODE')) ||
        (runtime && runtime.app && runtime.app.ocrMode === 'MANUAL')
        ? 'Manual Review'
        : 'N/A';
      if (toBool_(runtime.integrations.notify_admin_on_mismatch)) {
        sendTemplatedNotification_('MISMATCH_NEEDS_JUSTIFICATION', user, {
          reimbursementId: reimbursementId,
          status: 'NEEDS_JUSTIFICATION',
          amount: formatMoney_(valid.amount, symbol),
          ocrAmount: formatOptionalMoney_(amountResult.billAmount, symbol, ocrFallback),
          difference: formatOptionalMoney_(amountResult.difference, symbol, 'N/A'),
          amountCheck: amountResult.status,
          billUrls: billUrls.join('\n'),
          gpayUrl: gpayUpload ? gpayUpload.url : ''
        }, runtime, ss);
      }

      return {
        ok: true,
        reimbursementId: reimbursementId,
        status: 'NEEDS_JUSTIFICATION',
        message: gpayRequiredOnMismatch && !gpayUpload
          ? 'Amount mismatch detected. Add justification comments and attach GPay proof before final sheet sync.'
          : 'Amount mismatch detected. Please review and confirm justification comments before final sheet sync.',
        driveUrls: billUrls,
        gpayUrl: gpayUpload ? gpayUpload.url : '',
        amountCheck: amountResult,
        gpayRequired: gpayRequiredOnMismatch
      };
    }

    return finalizeSyncToEmployeeSheet_(
      user,
      reimbursementId,
      valid,
      amountResult,
      gpayUpload,
      'BILL_UPLOADED',
      user.email,
      runtime,
      ss,
      ocrPatch
    );
  } catch (err) {
    notifySubmissionFailure_(user, {
      err: err,
      reimbursementId: reimbursementId,
      clientRequestId: valid ? valid.clientRequestId : '',
      amount: valid ? valid.amount : '',
      billUrls: (billUploads || []).map(function(u) { return u && u.url ? u.url : ''; }).filter(Boolean).join('\n'),
      gpayUrl: gpayUpload ? gpayUpload.url : '',
      operation: 'verifyAndSyncSubmissionStage',
      oldStatus: 'BILL_UPLOADED',
      newStatus: 'FAILED_RETRYABLE'
    }, runtime, ss);
    throw err;
  }
}

function uploadSubmissionStage(payload) {
  const startMs = Date.now();
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  try {
    const res = runUploadStage_(payload, user, runtime, ss);
    if (res.alreadyDone) {
      return Object.assign({}, res.duplicateResult, { stageCompleted: 'DONE' });
    }
    if (res.duplicateRetry) {
      const retried = retryReimbursement(res.reimbursementId);
      return Object.assign({}, retried, { duplicate: true, stageCompleted: 'DONE' });
    }
    if (typeof recordPerfTiming_ === 'function') {
      recordPerfTiming_('uploadSubmissionStage', startMs, user.email, 'OK', res.reimbursementId, ss);
    }
    return {
      ok: true,
      reimbursementId: res.reimbursementId,
      status: 'BILL_UPLOADED',
      stageCompleted: 'UPLOADED',
      billUrls: res.billUrls,
      gpayUrl: res.gpayUpload ? res.gpayUpload.url : ''
    };
  } catch (err) {
    const handled = typeof handleError === 'function'
      ? handleError(err, { employeeEmail: user.email, sheetName: user.sheetName, operation: 'uploadSubmissionStage', clientRequestId: payload && payload.clientRequestId, ss: ss })
      : { userMessage: err && err.message ? err.message : String(err) };
    throw new Error(handled.userMessage);
  }
}

function verifyAndSyncSubmissionStage(reimbursementId) {
  const startMs = Date.now();
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  try {
    const out = runVerifyAndSyncStage_(reimbursementId, user, null, null, null, runtime, ss);
    if (typeof recordPerfTiming_ === 'function') {
      recordPerfTiming_('verifyAndSyncSubmissionStage', startMs, user.email, out.status, reimbursementId, ss);
    }
    return out;
  } catch (err) {
    const handled = typeof handleError === 'function'
      ? handleError(err, { reimbursementId: reimbursementId, employeeEmail: user.email, sheetName: user.sheetName, operation: 'verifyAndSyncSubmissionStage', ss: ss })
      : { userMessage: err && err.message ? err.message : String(err) };
    throw new Error(handled.userMessage);
  }
}

function submitReimbursement(payload) {
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  const stage1 = runUploadStage_(payload, user, runtime, ss);
  if (stage1.alreadyDone) return stage1.duplicateResult;
  if (stage1.duplicateRetry) {
    const retried = retryReimbursement(stage1.reimbursementId);
    return Object.assign({}, retried, { duplicate: true });
  }
  return runVerifyAndSyncStage_(
    stage1.reimbursementId,
    user,
    stage1.valid,
    stage1.billUploads,
    stage1.gpayUpload,
    runtime,
    ss
  );
}

function updateJustification(reimbursementId, comments, gpayProof) {
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  return updateJustification_(user, reimbursementId, comments, gpayProof, runtime, ss);
}

function updateJustification_(user, reimbursementId, comments, gpayProof, runtime, ss) {
  if (!comments || !String(comments).trim()) {
    throw new Error('Comments are required for an amount mismatch.');
  }
  const cleanComments = String(comments).trim();

  let validatedGpay = null;
  if (gpayProof && gpayProof.dataUrl) {
    validatedGpay = validateFilePayload_(gpayProof, runtime.app.maxFileMb, runtime.app.allowedMimeTypes, 'GPay proof');
  }

  return withScriptLock_(function() {
    const record = findRegistryById_(reimbursementId, ss);
    if (!record) throw new Error('Reimbursement ID not found.');

    if (record.email !== user.email && !isAdmin_(user, runtime)) {
      throw new Error('You are not allowed to modify this reimbursement.');
    }

    if (record.status === 'SYNCED' || record.status === 'SYNCED_NOTIFICATION_FAILED') {
      return formatDuplicateResult_(record);
    }
    if (record.status !== 'NEEDS_JUSTIFICATION') {
      throw new Error('Reimbursement is not awaiting justification (status: ' + (record.status || 'UNKNOWN') + ').');
    }

    const employeeUser = getUserRecordByEmail_(record.email, ss);
    if (!employeeUser || !employeeUser.active) {
      throw new Error('Original employee mapping is unavailable.');
    }

    let gpayUpload = null;
    if (validatedGpay) {
      gpayUpload = uploadSubmissionFile_(employeeUser, reimbursementId, validatedGpay, 'GPAY', runtime);
      updateRegistryById_(reimbursementId, {
        GPayFileId: gpayUpload.id,
        GPayURL: gpayUpload.url,
        Comments: cleanComments
      }, ss);
    } else if (cleanComments !== record.comments) {
      updateRegistryById_(reimbursementId, { Comments: cleanComments }, ss);
    }

    const hasGpayProof = Boolean(gpayUpload || record.gpayUrl);
    if (runtime.app.gpayPolicy === 'REQUIRED_ON_MISMATCH' && !hasGpayProof) {
      throw new Error('GPay proof is required by organization policy for amount mismatches.');
    }

    const amountResult = {
      status: record.amountCheck || 'MISMATCH',
      billAmount: record.ocrAmount,
      difference: record.difference,
      confidence: record.ocrConfidence,
      provider: record.ocrProvider
    };

    const payloadForSheet = {
      date: formatDateValueForSheet_(record.expenseDate, runtime.app.timezone),
      expenseType: record.expenseType,
      location: record.location,
      cciName: record.cciName,
      modeOfTransport: record.modeOfTransport,
      expenseDetails: record.expenseDetails,
      projectAdmin: record.projectAdmin || employeeUser.defaultProject || '',
      amount: record.enteredAmount,
      comments: cleanComments
    };

    appendAudit_(reimbursementId, user.email, 'JUSTIFICATION_ADDED', 'NEEDS_JUSTIFICATION', 'READY_FOR_SHEET_SYNC', 'Comments recorded.', ss);

    try {
      return finalizeSyncToEmployeeSheet_(
        employeeUser,
        reimbursementId,
        payloadForSheet,
        amountResult,
        gpayUpload,
        'NEEDS_JUSTIFICATION',
        user.email,
        runtime,
        ss
      );
    } catch (syncErr) {
      notifySubmissionFailure_(employeeUser, {
        err: syncErr,
        reimbursementId: reimbursementId,
        clientRequestId: record.clientRequestId,
        amount: record.enteredAmount,
        billUrls: record.driveUrl || '',
        gpayUrl: (gpayUpload && gpayUpload.url) || record.gpayUrl || '',
        operation: 'updateJustification',
        actorEmail: user.email,
        oldStatus: 'NEEDS_JUSTIFICATION',
        newStatus: 'FAILED_RETRYABLE'
      }, runtime, ss);
      throw syncErr;
    }
  });
}

function retryReimbursement(reimbursementId) {
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  return retryReimbursement_(user, reimbursementId, runtime, ss);
}

function retryReimbursement_(user, reimbursementId, runtime, ss) {

  return withScriptLock_(function() {
    const record = findRegistryById_(reimbursementId, ss);
    if (!record) throw new Error('Reimbursement ID not found.');

    if (record.email !== user.email && !isAdmin_(user, runtime)) {
      throw new Error('You are not allowed to retry this reimbursement.');
    }

    if (record.status === 'SYNCED') {
      return formatDuplicateResult_(record);
    }

    const employeeUser = getUserRecordByEmail_(record.email, ss);
    if (!employeeUser || !employeeUser.active) {
      throw new Error('Employee mapping is inactive or missing.');
    }

    const nextRetryCount = (record.retryCount || 0) + 1;
    updateRegistryById_(reimbursementId, { RetryCount: nextRetryCount }, ss);

    // If sheet row already exists (e.g. email notification failed), ONLY retry email notification.
    if (record.targetRow || record.status === 'SYNCED_NOTIFICATION_FAILED') {
      const symbol = runtime.organization.currency_symbol || '₹';
      const ocrFallback = record.ocrProvider === 'MANUAL' || (runtime && runtime.app && runtime.app.ocrMode === 'MANUAL')
        ? 'Manual Review'
        : 'N/A';
      const mailRes = sendTemplatedNotification_('SUBMISSION_SYNCED', employeeUser, {
        reimbursementId: reimbursementId,
        status: 'SYNCED',
        amount: formatMoney_(record.enteredAmount, symbol),
        ocrAmount: formatOptionalMoney_(record.ocrAmount, symbol, ocrFallback),
        difference: formatOptionalMoney_(record.difference, symbol, 'N/A'),
        amountCheck: record.amountCheck || 'PENDING',
        sheetName: record.sheetName,
        targetRow: record.targetRow,
        billUrls: record.driveUrl,
        gpayUrl: record.gpayUrl || '',
        details: 'Notification retry #' + nextRetryCount + '.'
      }, runtime, ss);

      if (!mailRes.ok) {
        appendAudit_(reimbursementId, user.email, 'RETRY_EMAIL_FAILED', record.status, record.status, mailRes.error || 'Email error', ss);
        throw new Error('Email retry failed: ' + (mailRes.error || 'Unknown error'));
      }

      updateRegistryById_(reimbursementId, {
        Status: 'SYNCED',
        ErrorCode: '',
        ErrorMessage: ''
      }, ss);
      appendAudit_(reimbursementId, user.email, 'RETRY_EMAIL_SENT', record.status, 'SYNCED', 'Retry #' + nextRetryCount, ss);
      return formatDuplicateResult_(Object.assign({}, record, { status: 'SYNCED' }));
    }

    if (!record.driveUrl) {
      throw new Error('Bill upload never completed for ' + reimbursementId + '. Please submit a fresh entry with your bill file.');
    }

    if (record.status === 'NEEDS_JUSTIFICATION') {
      throw new Error('Reimbursement requires mismatch justification comments before syncing.');
    }

    const billIds = String(record.driveFileId || '').split(',').filter(Boolean);
    const billUrls = String(record.driveUrl || '').split('\n').filter(Boolean);
    let amountResult = {
      status: record.amountCheck || 'PENDING',
      billAmount: record.ocrAmount,
      difference: record.difference,
      confidence: record.ocrConfidence,
      provider: record.ocrProvider
    };

    const ranFreshOcr = !record.amountCheck && billIds.length > 0;
    if (ranFreshOcr) {
      amountResult = checkBillAmount_(record.enteredAmount, billIds.map(function(id, idx) {
        return { id: id, url: billUrls[idx] || '', name: 'bill_' + (idx + 1) };
      }), runtime);

      updateRegistryById_(reimbursementId, {
        OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
        Difference: amountResult.difference === null ? '' : amountResult.difference,
        AmountCheck: amountResult.status,
        OCRProvider: amountResult.provider || '',
        OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence
      }, ss);
    }

    const missingGpayOnMismatch = runtime.app.gpayPolicy === 'REQUIRED_ON_MISMATCH' && !record.gpayUrl;
    if (amountResult.status === 'MISMATCH' && (!record.comments || missingGpayOnMismatch || (ranFreshOcr && runtime.app.mismatchRequireExplicitConfirm))) {
      updateRegistryById_(reimbursementId, { Status: 'NEEDS_JUSTIFICATION' }, ss);
      appendAudit_(reimbursementId, user.email, 'RETRY_MISMATCH', record.status, 'NEEDS_JUSTIFICATION', 'Mismatch requires justification.', ss);
      return {
        ok: true,
        reimbursementId: reimbursementId,
        status: 'NEEDS_JUSTIFICATION',
        message: 'Amount mismatch detected. Please provide justification comments before sheet sync.',
        driveUrls: billUrls,
        amountCheck: amountResult
      };
    }

    const payloadForSheet = {
      date: formatDateValueForSheet_(record.expenseDate, runtime.app.timezone),
      expenseType: record.expenseType,
      location: record.location,
      cciName: record.cciName,
      modeOfTransport: record.modeOfTransport,
      expenseDetails: record.expenseDetails,
      projectAdmin: record.projectAdmin || employeeUser.defaultProject || '',
      amount: record.enteredAmount,
      comments: record.comments
    };

    appendAudit_(reimbursementId, user.email, 'RETRY_STARTED', record.status, 'PROCESSING', 'Retry #' + nextRetryCount, ss);

    try {
      return finalizeSyncToEmployeeSheet_(
        employeeUser,
        reimbursementId,
        payloadForSheet,
        amountResult,
        null,
        record.status,
        user.email,
        runtime,
        ss
      );
    } catch (retryErr) {
      notifySubmissionFailure_(employeeUser, {
        err: retryErr,
        reimbursementId: reimbursementId,
        clientRequestId: record.clientRequestId,
        amount: record.enteredAmount,
        billUrls: record.driveUrl || '',
        gpayUrl: record.gpayUrl || '',
        operation: 'retryReimbursement',
        actorEmail: user.email,
        oldStatus: record.status || 'FAILED_RETRYABLE',
        newStatus: 'FAILED_RETRYABLE'
      }, runtime, ss);
      throw retryErr;
    }
  });
}

function formatDateValueForSheet_(val, timezone) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, timezone || 'Asia/Kolkata', 'yyyy-MM-dd');
  }
  const str = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  return str;
}

function serializeSubmissionForUser_(rec, timezone, ss, sheetIdMap, extrasOpt) {
  const ex = extrasOpt || {};
  const sheetUrl = rec.sheetName
    ? buildEmployeeSheetRowUrl_(ss, rec.sheetName, rec.targetRow || 0, sheetIdMap)
    : '';
  return {
    reimbursementId: rec.reimbursementId,
    date: formatDateValueForSheet_(rec.expenseDate, timezone),
    type: rec.expenseType,
    location: rec.location,
    cciName: rec.cciName,
    modeOfTransport: rec.modeOfTransport,
    projectAdmin: rec.projectAdmin,
    expenseDetails: rec.expenseDetails,
    comments: rec.comments,
    amount: rec.enteredAmount,
    ocrAmount: rec.ocrAmount,
    difference: rec.difference,
    amountCheck: rec.amountCheck,
    status: rec.status,
    driveUrl: rec.driveUrl,
    gpayUrl: rec.gpayUrl,
    driveFolderUrl: ex.driveFolderUrl || '',
    sheetName: rec.sheetName,
    targetRow: rec.targetRow,
    sheetUrl: sheetUrl,
    errorCode: rec.errorCode || '',
    errorMessage: rec.errorMessage,
    duplicateRowConflict: Boolean(ex.duplicateIds && ex.duplicateIds.length > 1),
    duplicateIds: ex.duplicateIds || [],
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt
  };
}

function listUserSubmissionsPaginated_(email, page, pageSize, filters, runtime, ss) {
  const f = filters || {};
  const q = String(f.query || '').trim().toLowerCase();
  const statusFilter = String(f.status || '').trim().toUpperCase();

  const allUserRecs = listRegistryRecords_(function(rec) {
    return rec.email === email && String(rec.status || '').toUpperCase() !== 'DELETED_BY_ADMIN';
  }, 0, ss);

  const slotIdsMap = {};
  allUserRecs.forEach(function(rec) {
    if (rec.sheetName && Number(rec.targetRow || 0) > 0) {
      const k = rec.sheetName.trim().toLowerCase() + '||' + Number(rec.targetRow);
      if (!slotIdsMap[k]) slotIdsMap[k] = [];
      slotIdsMap[k].push(rec.reimbursementId);
    }
  });

  const all = allUserRecs.filter(function(rec) {
    if (statusFilter && String(rec.status || '').toUpperCase() !== statusFilter) return false;
    if (q) {
      const hay = [
        rec.reimbursementId, rec.expenseType, rec.location,
        rec.cciName, rec.expenseDetails, rec.status, rec.projectAdmin
      ].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  const pSize = Math.max(1, Math.min(100, Number(pageSize || 20)));
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / pSize));
  const p = Math.max(1, Math.min(totalPages, Number(page || 1)));
  const start = (p - 1) * pSize;
  const sheetIdMap = buildSheetTabIdMap_(ss);
  const empUser = typeof getUserRecordByEmail_ === 'function' ? getUserRecordByEmail_(email, ss) : null;
  const userDriveUrl = empUser && empUser.driveFolderId ? buildDriveFolderUrl_(empUser.driveFolderId) : '';

  return {
    items: all.slice(start, start + pSize).map(function(rec) {
      const slotKey = (rec.sheetName && Number(rec.targetRow || 0) > 0)
        ? (rec.sheetName.trim().toLowerCase() + '||' + Number(rec.targetRow))
        : '';
      return serializeSubmissionForUser_(rec, runtime.app.timezone, ss, sheetIdMap, {
        driveFolderUrl: userDriveUrl,
        duplicateIds: slotKey ? (slotIdsMap[slotKey] || []) : []
      });
    }),
    total: total,
    page: p,
    pageSize: pSize,
    totalPages: totalPages
  };
}

function listUserSubmissionsFor_(email, runtime, ss) {
  return listUserSubmissionsPaginated_(email, 1, 50, {}, runtime, ss).items;
}

function getMySubmissions() {
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  return listUserSubmissionsFor_(user.email, runtime, ss);
}

function getMyReimbursements(page, pageSize, filters) {
  const ss = getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(ss);
  const user = getCurrentUser(runtime, ss);
  return listUserSubmissionsPaginated_(user.email, page || 1, pageSize || 20, filters || {}, runtime, ss);
}

// ======================= ADMIN ENDPOINTS (Server-Gated) =======================

function getAdminDashboardData() {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;

  const users = getAllUsers_(ss);
  const listRows = readListRowsWithMeta_(ss, true);

  const submissions = listRegistryRecords_(null, 100, ss).map(function(rec) {
    if (String(rec.status || '').toUpperCase() === 'DELETED_BY_ADMIN') return null;
    return {
      reimbursementId: rec.reimbursementId,
      email: rec.email,
      name: rec.name,
      sheetName: rec.sheetName,
      date: formatDateValueForSheet_(rec.expenseDate, rt.app.timezone),
      type: rec.expenseType,
      amount: rec.enteredAmount,
      ocrAmount: rec.ocrAmount,
      amountCheck: rec.amountCheck,
      status: rec.status,
      targetRow: rec.targetRow,
      errorMessage: rec.errorMessage,
      driveUrl: rec.driveUrl,
      retryCount: rec.retryCount,
      updatedAt: rec.updatedAt
    };
  });

  const auditSh = ss.getSheetByName(SHEETS.AUDIT);
  let audits = [];
  if (auditSh && auditSh.getLastRow() >= 2) {
    const aCols = Math.max(AUDIT_HEADERS.length, auditSh.getLastColumn());
    const aVals = auditSh.getRange(2, 1, auditSh.getLastRow() - 1, aCols).getValues();
    audits = aVals.slice(-80).reverse().map(function(r) {
      return {
        timestamp: (r[0] instanceof Date) ? r[0].toISOString() : String(r[0] || ''),
        reimbursementId: r[1],
        actorEmail: r[2],
        action: r[3],
        oldStatus: r[4],
        newStatus: r[5],
        details: r[6]
      };
    });
  }

  const emailTemplates = getEmailTemplateMap_(ss);
  const availableTabs = typeof ss.getSheets === 'function'
    ? ss.getSheets().map(function(s) { return s.getName(); }).filter(function(n) { return n.indexOf('SnapNPay_') !== 0; })
    : [];
  const availableDriveFolders = listAvailableDriveFolders_(rt);
  const propCfg = getConfig_();

  return {
    health: getConfigHealthStatus_(),
    allowedDomains: propCfg.allowedDomains,
    environment: rt.environment,
    organization: rt.organization,
    integrations: rt.integrations,
    appConfig: readKeyValueSheet_(ss.getSheetByName(SHEETS.CONFIG), DEFAULTS),
    users: users,
    availableTabs: availableTabs,
    availableDriveFolders: availableDriveFolders,
    lists: listRows,
    submissions: submissions,
    audits: audits,
    emailTemplates: Object.keys(emailTemplates).map(function(k) { return emailTemplates[k]; })
  };
}

function adminSaveUser(userInput) {
  const auth = requireAdmin_();
  return upsertUserRecord_(auth.user.email, userInput, auth.spreadsheet);
}

function adminCreateEmployeeTab(tabName, templateName) {
  const auth = requireAdmin_();
  const res = createEmployeeTabFromTemplate_(tabName, templateName, auth.spreadsheet);
  if (res.created) {
    appendAudit_('SYSTEM-SHEET', auth.user.email, 'TAB_CREATED', '', res.sheetName, 'Created from ' + (templateName || 'New Template'), auth.spreadsheet);
  }
  return res;
}

function adminCreateUserDriveFolder(folderName) {
  const auth = requireAdmin_();
  const res = createEmployeeDriveFolder_(folderName, auth.runtime);
  if (res.created) {
    appendAudit_('SYSTEM-DRIVE', auth.user.email, 'DRIVE_FOLDER_CREATED', '', res.id, res.path, auth.spreadsheet);
  }
  return res;
}

function adminCheckMappings() {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const users = getAllUsers_(ss);
  const propCfg = getConfig_();

  let rootDriveOk = false;
  let rootDriveError = '';
  try {
    getValidatedDriveFolder_(propCfg.rootDriveFolderId);
    rootDriveOk = true;
  } catch (err) {
    rootDriveError = err && err.message ? err.message : String(err);
  }

  const results = users.map(function(u) {
    const sheetOk = Boolean(u.sheetName && findSheetByNameCompat_(ss, u.sheetName));
    let driveOk = false;
    let driveError = '';
    if (u.driveFolderId) {
      try {
        getValidatedDriveFolder_(u.driveFolderId);
        driveOk = true;
      } catch (err) {
        driveError = err && err.message ? err.message : String(err);
      }
    } else {
      driveError = 'Missing DriveFolderId';
    }
    return {
      email: u.email,
      name: u.name,
      active: u.active,
      sheetName: u.sheetName,
      sheetOk: sheetOk,
      driveOk: driveOk,
      driveError: driveError
    };
  });

  return {
    rootDriveOk: rootDriveOk,
    rootDriveError: rootDriveError,
    users: results
  };
}

function adminVerifyRegistryDuplicates() {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const sheetIdMap = buildSheetTabIdMap_(ss);
  const check = verifyRegistryAgainstSheets(ss);
  check.duplicates.forEach(function(dup) {
    dup.sheetUrl = buildEmployeeSheetRowUrl_(ss, dup.sheetName, dup.sheetRow, sheetIdMap);
  });
  check.missingInSheet.forEach(function(m) {
    m.sheetUrl = buildEmployeeSheetRowUrl_(ss, m.sheetName, m.sheetRow, sheetIdMap);
  });
  return {
    ok: check.ok,
    checkedSyncedCount: check.checkedSyncedCount,
    duplicates: check.duplicates,
    missingInSheet: check.missingInSheet,
    spreadsheetUrl: buildMasterSpreadsheetUrl_(ss),
    rootDriveUrl: buildDriveFolderUrl_(getConfig_().rootDriveFolderId)
  };
}

function adminFixRegistryDuplicatesAndResync() {
  const auth = requireAdmin_();
  return fixRegistryDuplicatesAndResync_(auth);
}

function fixRegistryDuplicatesAndResync_(auth) {
  const ss = auth.spreadsheet;
  const rt = auth.runtime;

  return withScriptLock_(function() {
    const verificationBefore = verifyRegistryAgainstSheets(ss);
    const orphanMap = verificationBefore.orphanMap || {};
    const orphanIds = Object.keys(orphanMap);
    const detached = [];
    const reSynced = [];
    const failed = [];

    orphanIds.forEach(function(recId) {
      const info = orphanMap[recId];
      const rec = findRegistryById_(recId, ss);
      if (!rec) return;

      const oldRow = rec.targetRow;
      updateRegistryById_(recId, {
        TargetRow: '',
        Status: 'FAILED_RETRYABLE',
        ErrorCode: 'SNP-REGISTRY-ROW-DUPLICATE',
        ErrorMessage: info.reason
      }, ss);
      appendAudit_(
        recId,
        auth.user.email,
        'REGISTRY_DUPLICATE_DETACHED',
        rec.status,
        'FAILED_RETRYABLE',
        'Detached row ' + oldRow + ' (' + info.reason + ')',
        ss
      );
      detached.push({ reimbursementId: recId, oldRow: oldRow, keeperId: info.keeperId || '' });

      const empUser = getUserRecordByEmail_(rec.email, ss);
      const billUrls = String(rec.driveUrl || '').split('\n').filter(Boolean);
      if (!empUser || !empUser.active || !billUrls.length) {
        failed.push({
          reimbursementId: recId,
          error: !billUrls.length ? 'Bill URL missing; cannot re-sync automatically.' : 'Employee inactive or missing.'
        });
        return;
      }

      const amountResult = {
        status: rec.amountCheck || 'PENDING',
        billAmount: rec.ocrAmount,
        difference: rec.difference,
        confidence: rec.ocrConfidence,
        provider: rec.ocrProvider || ''
      };
      const payloadForSheet = {
        date: formatDateValueForSheet_(rec.expenseDate, rt.app.timezone),
        expenseType: rec.expenseType,
        location: rec.location,
        cciName: rec.cciName,
        modeOfTransport: rec.modeOfTransport,
        expenseDetails: rec.expenseDetails,
        projectAdmin: rec.projectAdmin || empUser.defaultProject || '',
        amount: rec.enteredAmount,
        comments: rec.comments
      };

      try {
        const newRow = appendToEmployeeSheet_(
          empUser,
          payloadForSheet,
          recId,
          billUrls,
          amountResult,
          rec.gpayUrl || '',
          rt,
          ss
        );
        updateRegistryById_(recId, {
          Status: 'SYNCED',
          TargetRow: newRow,
          ErrorCode: '',
          ErrorMessage: ''
        }, ss);
        appendAudit_(
          recId,
          auth.user.email,
          'REGISTRY_DUPLICATE_RESYNCED',
          'FAILED_RETRYABLE',
          'SYNCED',
          'Re-synced displaced entry to Sheet=' + empUser.sheetName + ', Row=' + newRow,
          ss
        );
        reSynced.push({
          reimbursementId: recId,
          oldRow: oldRow,
          newRow: newRow,
          sheetUrl: buildEmployeeSheetRowUrl_(ss, empUser.sheetName, newRow)
        });
      } catch (syncErr) {
        notifySubmissionFailure_(empUser, {
          err: syncErr,
          reimbursementId: recId,
          clientRequestId: rec.clientRequestId,
          amount: rec.enteredAmount,
          billUrls: rec.driveUrl || '',
          gpayUrl: rec.gpayUrl || '',
          operation: 'adminFixRegistryDuplicatesAndResync',
          actorEmail: auth.user.email,
          oldStatus: 'FAILED_RETRYABLE',
          newStatus: 'FAILED_RETRYABLE'
        }, rt, ss);
        failed.push({
          reimbursementId: recId,
          error: syncErr && syncErr.message ? syncErr.message : String(syncErr)
        });
      }
    });

    const verificationAfter = verifyRegistryAgainstSheets(ss);
    if (validateRegistryRowUniqueness(ss).ok && typeof resolveNotesByIssueKey_ === 'function') {
      resolveNotesByIssueKey_(
        rt.environment.environment + '|GLOBAL|REGISTRY|SNP-REGISTRY-ROW-DUPLICATE',
        auth.user.email,
        ss
      );
    }

    return {
      ok: true,
      detachedCount: detached.length,
      reSyncedCount: reSynced.length,
      failedCount: failed.length,
      detached: detached,
      reSynced: reSynced,
      failed: failed,
      verificationAfter: {
        ok: verificationAfter.ok,
        duplicateCount: verificationAfter.duplicates.length,
        missingInSheetCount: verificationAfter.missingInSheet.length
      }
    };
  });
}

function adminAutoFixSubmissionIssue(reimbursementId) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;

  return withScriptLock_(function() {
    const fixResult = adminFixRegistryDuplicatesAndResync();
    const targetRec = reimbursementId ? findRegistryById_(reimbursementId, ss) : null;
    const ownerEmail = targetRec ? targetRec.email : auth.user.email;

    const allFailedForOwner = listRegistryRecords_(function(rec) {
      if (rec.email !== ownerEmail) return false;
      const st = String(rec.status || '').toUpperCase();
      return st === 'FAILED_RETRYABLE' || st === 'SYNCED_NOTIFICATION_FAILED';
    }, 0, ss);

    const candidateIds = {};
    if (targetRec && (targetRec.status === 'FAILED_RETRYABLE' || targetRec.status === 'SYNCED_NOTIFICATION_FAILED')) {
      candidateIds[targetRec.reimbursementId] = true;
    }
    allFailedForOwner.forEach(function(r) {
      if (r && r.reimbursementId) candidateIds[r.reimbursementId] = true;
    });

    const retried = [];
    const failed = [];
    Object.keys(candidateIds).forEach(function(id) {
      try {
        const res = retryReimbursement(id);
        retried.push({
          reimbursementId: id,
          status: res && res.status ? res.status : 'SYNCED',
          targetRow: res && res.targetRow ? res.targetRow : null
        });
      } catch (err) {
        failed.push({
          reimbursementId: id,
          error: err && err.message ? err.message : String(err)
        });
      }
    });

    const latestSubs = listUserSubmissionsPaginated_(auth.user.email, 1, 20, {}, rt, ss);
    return {
      ok: true,
      fixResult: fixResult,
      retried: retried,
      failed: failed,
      latestSubmissions: latestSubs
    };
  });
}

function getReimbursements(page, pageSize, filters) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const f = filters || {};
  const q = String(f.query || '').trim().toLowerCase();
  const statusFilter = String(f.status || '').trim().toUpperCase();
  const checkFilter = String(f.amountCheck || '').trim().toUpperCase();

  const all = listRegistryRecords_(null, 0, ss);
  const sheetIdMap = buildSheetTabIdMap_(ss);
  const userDriveMap = buildUserDriveFolderMap_(ss);

  const slotRecordsMap = {};
  all.forEach(function(rec) {
    const rNum = Number(rec.targetRow || 0);
    if (rec.sheetName && Number.isInteger(rNum) && rNum > 0) {
      const slotKey = rec.sheetName.trim().toLowerCase() + '||' + rNum;
      if (!slotRecordsMap[slotKey]) slotRecordsMap[slotKey] = [];
      slotRecordsMap[slotKey].push(rec);
    }
  });

  const duplicateAuditList = [];
  const slotInspectionCache = {};
  const slotOwnerByKey = {};
  Object.keys(slotRecordsMap).forEach(function(slotKey) {
    const group = slotRecordsMap[slotKey];
    if (group.length < 2) return;
    const sample = group[0];
    const insp = inspectEmployeeSheetRowOwner_(ss, sample.sheetName, sample.targetRow, slotInspectionCache);
    let keeperId = insp.embeddedId || '';
    if (!keeperId && !insp.rowEmpty) {
      const byAmt = group.find(function(r) {
        return insp.amount !== null && Math.abs(Number(r.enteredAmount || 0) - insp.amount) < 0.01;
      });
      keeperId = (byAmt || group[0]).reimbursementId;
    }
    slotOwnerByKey[slotKey] = {
      keeperId: keeperId,
      rowEmpty: insp.rowEmpty,
      sheetExists: insp.sheetExists,
      ids: group.map(function(r) { return r.reimbursementId; })
    };
    duplicateAuditList.push({
      sheetName: sample.sheetName,
      sheetRow: sample.targetRow,
      sheetUrl: buildEmployeeSheetRowUrl_(ss, sample.sheetName, sample.targetRow, sheetIdMap),
      keeperId: keeperId,
      rowEmpty: insp.rowEmpty,
      records: group.map(function(r) {
        return {
          reimbursementId: r.reimbursementId,
          email: r.email,
          name: r.name,
          amount: r.enteredAmount,
          status: r.status,
          inExcel: Boolean(keeperId && r.reimbursementId.toUpperCase() === keeperId.toUpperCase() && !insp.rowEmpty)
        };
      })
    });
  });

  const summary = {
    total: all.length,
    synced: 0,
    needsReview: 0,
    failed: 0,
    duplicates: duplicateAuditList.length
  };
  const matched = [];
  all.forEach(function(rec) {
    if (rec.status === 'SYNCED') summary.synced++;
    if (rec.amountCheck === 'PENDING' || rec.amountCheck === 'UNREADABLE' || rec.status === 'NEEDS_JUSTIFICATION') summary.needsReview++;
    if (rec.status === 'FAILED_RETRYABLE' || rec.status === 'SYNCED_NOTIFICATION_FAILED') summary.failed++;

    if (statusFilter === 'VERIFY') {
      if (rec.amountCheck !== 'PENDING' && rec.amountCheck !== 'UNREADABLE') return;
    } else if (statusFilter === 'DUPLICATES') {
      const sk = (rec.sheetName && Number(rec.targetRow || 0) > 0)
        ? (rec.sheetName.trim().toLowerCase() + '||' + Number(rec.targetRow))
        : '';
      if (!sk || !slotOwnerByKey[sk]) return;
    } else if (statusFilter && String(rec.status || '').toUpperCase() !== statusFilter) {
      return;
    }
    if (checkFilter && String(rec.amountCheck || '').toUpperCase() !== checkFilter) return;
    if (q) {
      const hay = [
        rec.reimbursementId, rec.email, rec.name, rec.sheetName,
        rec.expenseType, rec.projectAdmin, rec.status, rec.enteredAmount, rec.errorMessage
      ].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return;
    }

    const rNum = Number(rec.targetRow || 0);
    const slotKey = (rec.sheetName && rNum > 0) ? (rec.sheetName.trim().toLowerCase() + '||' + rNum) : '';
    const slotInfo = slotKey ? slotOwnerByKey[slotKey] : null;
    const isDuplicate = Boolean(slotInfo);
    const inSheetStatus = !isDuplicate
      ? (rNum > 0 ? 'OK' : 'PENDING')
      : (slotInfo.rowEmpty
        ? 'MISSING_IN_SHEET'
        : (slotInfo.keeperId && slotInfo.keeperId.toUpperCase() === rec.reimbursementId.toUpperCase()
          ? 'ON_SHEET'
          : 'DUPLICATE_NOT_IN_ROW'));

    matched.push({
      reimbursementId: rec.reimbursementId,
      email: rec.email,
      name: rec.name,
      sheetName: rec.sheetName,
      date: formatDateValueForSheet_(rec.expenseDate, rt.app.timezone),
      type: rec.expenseType,
      projectAdmin: rec.projectAdmin,
      amount: rec.enteredAmount,
      ocrAmount: rec.ocrAmount,
      amountCheck: rec.amountCheck,
      status: rec.status,
      targetRow: rec.targetRow,
      sheetUrl: rec.sheetName ? buildEmployeeSheetRowUrl_(ss, rec.sheetName, rec.targetRow || 0, sheetIdMap) : '',
      driveFolderUrl: userDriveMap[normalizeEmail_(rec.email)] || '',
      gpayUrl: rec.gpayUrl || '',
      errorCode: rec.errorCode || '',
      errorMessage: rec.errorMessage,
      driveUrl: rec.driveUrl,
      duplicateRowConflict: isDuplicate,
      duplicateIds: slotInfo ? slotInfo.ids : [],
      excelKeeperId: slotInfo ? slotInfo.keeperId : '',
      inSheetStatus: inSheetStatus,
      retryCount: rec.retryCount,
      updatedAt: rec.updatedAt
    });
  });

  const pSize = Math.max(1, Math.min(100, Number(pageSize || 25)));
  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / pSize));
  const p = Math.max(1, Math.min(totalPages, Number(page || 1)));
  const start = (p - 1) * pSize;

  return {
    items: matched.slice(start, start + pSize),
    total: total,
    page: p,
    pageSize: pSize,
    totalPages: totalPages,
    summary: summary,
    duplicateAudit: {
      count: duplicateAuditList.length,
      duplicates: duplicateAuditList
    },
    links: {
      spreadsheetUrl: buildMasterSpreadsheetUrl_(ss),
      rootDriveUrl: buildDriveFolderUrl_(getConfig_().rootDriveFolderId)
    }
  };
}

function getAuditLogs(page, pageSize, filters) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const auditSh = ss.getSheetByName(SHEETS.AUDIT);
  if (!auditSh || auditSh.getLastRow() < 2) {
    return { items: [], total: 0, page: 1, pageSize: pageSize || 25, totalPages: 1 };
  }
  const aCols = Math.max(AUDIT_HEADERS.length, auditSh.getLastColumn());
  const aVals = auditSh.getRange(2, 1, auditSh.getLastRow() - 1, aCols).getValues();
  const q = String((filters && filters.query) || '').trim().toLowerCase();

  const matched = [];
  for (let i = aVals.length - 1; i >= 0; i--) {
    const r = aVals[i];
    const item = {
      timestamp: (r[0] instanceof Date) ? r[0].toISOString() : String(r[0] || ''),
      reimbursementId: r[1],
      actorEmail: r[2],
      action: r[3],
      oldStatus: r[4],
      newStatus: r[5],
      details: r[6]
    };
    if (q) {
      const hay = [item.reimbursementId, item.actorEmail, item.action, item.details].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) continue;
    }
    matched.push(item);
  }

  const pSize = Math.max(1, Math.min(100, Number(pageSize || 25)));
  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / pSize));
  const p = Math.max(1, Math.min(totalPages, Number(page || 1)));
  const start = (p - 1) * pSize;

  return {
    items: matched.slice(start, start + pSize),
    total: total,
    page: p,
    pageSize: pSize,
    totalPages: totalPages
  };
}

function getSystemNotes(page, pageSize, filters) {
  const auth = requireAdmin_();
  return listNotesRecords_(filters || {}, page || 1, pageSize || 25, auth.spreadsheet);
}

function getPaginatedEntries(page, pageSize, filters) {
  return getReimbursements(page, pageSize, filters);
}

function getPaginatedAudit(page, pageSize, filters) {
  return getAuditLogs(page, pageSize, filters);
}

function hasValidNotificationRecipient_(rt, ss) {
  const integ = (rt && rt.integrations) || {};
  const adminEmails = parseEmailList_(integ.admin_notification_emails || '');
  const supportEmail = parseEmailList_((rt && rt.organization && rt.organization.support_email) || '');
  if (adminEmails.length > 0 || supportEmail.length > 0) return true;
  const users = getAllUsers_(ss);
  return users.some(function(u) { return u.active && isAdmin_(u, rt); });
}

function getLazyAdminData(section, options) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const sec = String(section || 'OVERVIEW').trim().toUpperCase();
  const opts = options || {};

  if (sec === 'USERS') {
    const users = getAllUsers_(ss);
    const availableTabs = typeof ss.getSheets === 'function'
      ? ss.getSheets().map(function(s) { return s.getName(); }).filter(function(n) { return n.indexOf('SnapNPay_') !== 0; })
      : [];
    let lists = [];
    try {
      const listsSh = ss.getSheetByName(SHEETS.LISTS);
      if (listsSh && listsSh.getLastRow() >= 2) {
        lists = listsSh.getRange(2, 1, listsSh.getLastRow() - 1, 4).getValues().map(function(r) {
          return { field: String(r[0] || '').trim(), value: String(r[1] || '').trim(), active: toBool_(r[2]) };
        }).filter(function(x) { return x.field && x.value; });
      }
    } catch (ignore) {}
    return {
      section: 'USERS',
      users: users,
      availableTabs: availableTabs,
      availableDriveFolders: listAvailableDriveFolders_(rt),
      allowedDomains: getConfig_().allowedDomains,
      lists: lists
    };
  }

  if (sec === 'LISTS') {
    return { section: 'LISTS', lists: readListRowsWithMeta_(ss, true) };
  }

  if (sec === 'ORG') {
    return {
      section: 'ORG',
      environment: rt.environment,
      organization: rt.organization,
      integrations: rt.integrations,
      appConfig: readKeyValueSheet_(ss.getSheetByName(SHEETS.CONFIG), DEFAULTS),
      availableDriveFolders: listAvailableDriveFolders_(rt),
      aiOcrStatus: getAdminAiOcrMaskedStatus_(rt)
    };
  }

  if (sec === 'TEMPLATES') {
    const emailTemplates = getEmailTemplateMap_(ss);
    return {
      section: 'TEMPLATES',
      emailTemplates: Object.keys(emailTemplates).map(function(k) { return emailTemplates[k]; }),
      organization: rt.organization,
      integrations: rt.integrations,
      environment: rt.environment,
      hasAdminRecipient: hasValidNotificationRecipient_(rt, ss)
    };
  }

  if (sec === 'ENTRIES') {
    return {
      section: 'ENTRIES',
      entries: getReimbursements(opts.page || 1, opts.pageSize || 20, opts.filters || {}),
      audits: getAuditLogs(opts.auditPage || 1, opts.auditPageSize || 20, opts.auditFilters || {}),
      notes: listNotesRecords_({}, 1, 20, ss)
    };
  }

  if (sec === 'HEALTH') {
    const h = runSystemHealthCheck({ quick: !opts.deepScan });
    return {
      section: 'HEALTH',
      health: h,
      notes: h.notesPage || listNotesRecords_(opts.filters || {}, opts.page || 1, opts.pageSize || 20, ss),
      registryCheck: h.registryCheck || { ok: true, duplicates: [] }
    };
  }

  // OVERVIEW: ultra-lightweight shell metadata only (no full tables!)
  return {
    section: 'OVERVIEW',
    health: getConfigHealthStatus_(),
    environment: rt.environment,
    hasAdminRecipient: hasValidNotificationRecipient_(rt, ss),
    cacheStats: getCacheStats_()
  };
}

function runSystemHealthCheck(options) {
  const auth = requireAdmin_();
  return runSystemHealthCheck_(auth, options);
}

function runSystemHealthCheck_(auth, options) {
  const opts = options || {};
  const quick = Boolean(opts.quick);
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const propHealth = getConfigHealthStatus_();
  const recentNotes = listNotesRecords_({}, 1, 20, ss);
  const warnings = [];
  const failures = [];
  const categories = [];

  const regCheck = typeof validateRegistryRowUniqueness === 'function' ? validateRegistryRowUniqueness(ss) : { ok: true, duplicates: [] };
  const sheetSyncCheck = (!quick && typeof verifyRegistryAgainstSheets === 'function') ? verifyRegistryAgainstSheets(ss) : null;
  const legacyIssues = detectLegacyBranding_(rt.organization, { APP_NAME: rt.app.rawAppName || rt.app.appName });
  const supportCheck = validateSupportEmail_(rt.organization.support_email, rt.environment.environment);
  const activeUsers = getAllUsers_(ss).filter(function(u) { return u.active; });
  const listRows = readListRowsWithMeta_(ss, false).filter(function(x) { return x.active; });
  const hasRecip = hasValidNotificationRecipient_(rt, ss);

  let analysis;
  if (quick) {
    const sheetNames = typeof ss.getSheets === 'function' ? ss.getSheets().map(function(s) { return String(s.getName() || '').trim().toLowerCase(); }) : [];
    const missingTabs = activeUsers
      .filter(function(u) { return !u.sheetName || sheetNames.indexOf(String(u.sheetName).trim().toLowerCase()) === -1; })
      .map(function(u) { return { email: u.email, name: u.name, expectedSheetName: u.sheetName || '(blank)' }; });
    const tplMeta = typeof detectTemplateSheet_ === 'function' ? detectTemplateSheet_(ss, rt) : { found: true };
    analysis = {
      quickMode: true,
      detectedTemplate: tplMeta,
      listsOk: listRows.length > 0,
      employeeSheets: [],
      missingTabs: missingTabs
    };
  } else {
    analysis = analyzeWorkbookReport_(ss, rt);
  }

  const sheetsMissingFormulas = (analysis.employeeSheets || []).filter(function(s) { return s.missingFormulas && s.missingFormulas.length; });
  const sheetsWithIssues = (analysis.employeeSheets || []).filter(function(s) {
    return (s.missingHeaders && s.missingHeaders.length) ||
      (s.missingFormulas && s.missingFormulas.length) ||
      (s.missingDropdowns && s.missingDropdowns.length);
  });

  let rootDriveOk = false;
  try {
    getValidatedDriveFolder_(getConfig_().rootDriveFolderId);
    rootDriveOk = true;
  } catch (e) {
    failures.push('Root Drive inaccessible: ' + (e && e.message ? e.message : e));
  }

  if (!propHealth.spreadsheetConfigured) failures.push('SPREADSHEET_ID missing');
  if (!propHealth.rootDriveConfigured) failures.push('ROOT_DRIVE_FOLDER_ID missing');
  if (!analysis.detectedTemplate || !analysis.detectedTemplate.found) failures.push('Canonical template missing and fallback disabled');
  if (!regCheck.ok) {
    failures.push('SNP-REGISTRY-ROW-DUPLICATE: ' + regCheck.message);
    appendNote_({
      severity: 'CRITICAL',
      category: 'REGISTRY',
      errorCode: 'SNP-REGISTRY-ROW-DUPLICATE',
      operation: 'validateRegistryRowUniqueness',
      message: regCheck.message,
      details: JSON.stringify(regCheck.duplicates),
      suggestedFix: 'Review affected employee sheet rows and SnapNPay_Registry before syncing.',
      issueKey: rt.environment.environment + '|GLOBAL|REGISTRY|SNP-REGISTRY-ROW-DUPLICATE'
    }, ss);
  }
  if (!analysis.listsOk) warnings.push('SnapNPay_Lists empty or missing');
  if (analysis.missingTabs.length) warnings.push(analysis.missingTabs.length + ' active user(s) missing sheet tab');
  if (sheetsWithIssues.length) warnings.push(sheetsWithIssues.length + ' employee sheet(s) have structural gaps');
  if (legacyIssues.length) warnings.push(legacyIssues.map(function(x) { return x.message; }).join(' '));
  if (supportCheck.warning) warnings.push(supportCheck.warning);
  if (!hasRecip) warnings.push('No valid Admin notification recipient configured');

  const isProdDevResource = rt.environment.environment === 'PRODUCTION' && (
    supportCheck.isDeveloperResource ||
    /learnify/i.test(String(rt.organization.organization_name || ''))
  );
  if (isProdDevResource) {
    warnings.push('DEVELOPER_RESOURCE_DETECTED: Production configuration points to personal or legacy resources.');
  }

  categories.push({
    name: 'Configuration',
    status: legacyIssues.length ? 'WARNING' : 'PASS',
    detail: legacyIssues.length ? legacyIssues[0].message : ('App: ' + rt.app.appName + ' | Org: ' + rt.organization.organization_name),
    action: legacyIssues.length ? 'OPEN_ORG' : ''
  });
  categories.push({
    name: 'Spreadsheet',
    status: propHealth.spreadsheetConfigured ? 'PASS' : 'CRITICAL',
    detail: propHealth.spreadsheetConfigured ? 'Connected' : 'SPREADSHEET_ID missing',
    action: ''
  });
  categories.push({
    name: 'Drive',
    status: rootDriveOk ? 'PASS' : 'CRITICAL',
    detail: rootDriveOk ? 'Connected' : 'Root Drive inaccessible',
    action: rootDriveOk ? '' : 'OPEN_ORG'
  });
  categories.push({
    name: 'Gmail',
    status: 'PASS',
    detail: 'Connected',
    action: ''
  });
  categories.push({
    name: 'Users',
    status: analysis.missingTabs.length ? 'WARNING' : 'PASS',
    detail: activeUsers.length + ' active user(s)' + (analysis.missingTabs.length ? ' (' + analysis.missingTabs.length + ' missing tab)' : ''),
    action: analysis.missingTabs.length ? 'OPEN_USERS' : ''
  });
  categories.push({
    name: 'Dropdowns',
    status: analysis.listsOk ? 'PASS' : 'WARNING',
    detail: listRows.length + ' active options',
    action: analysis.listsOk ? '' : 'OPEN_LISTS'
  });
  categories.push({
    name: 'Templates',
    status: (analysis.detectedTemplate && analysis.detectedTemplate.found) ? 'PASS' : 'ERROR',
    detail: (analysis.detectedTemplate && analysis.detectedTemplate.found) ? 'Template ready' : 'Template missing',
    action: ''
  });
  if (sheetSyncCheck && sheetSyncCheck.missingInSheet && sheetSyncCheck.missingInSheet.length) {
    warnings.push(sheetSyncCheck.missingInSheet.length + ' synced registry entry/entries missing in Excel rows');
  }
  const sheetMissingCount = sheetSyncCheck && sheetSyncCheck.missingInSheet ? sheetSyncCheck.missingInSheet.length : 0;
  categories.push({
    name: 'Registry',
    status: regCheck.ok ? (sheetMissingCount ? 'WARNING' : 'PASS') : 'CRITICAL',
    detail: !regCheck.ok
      ? ('Duplicate Sheet Row Mapping (' + regCheck.duplicates.length + ')')
      : (sheetMissingCount ? (sheetMissingCount + ' Web vs Excel mismatch(es)') : 'All row mappings unique & verified'),
    action: (regCheck.ok && !sheetMissingCount) ? '' : 'OPEN_ENTRIES'
  });
  categories.push({
    name: 'Formulas',
    status: quick ? 'PASS' : (sheetsMissingFormulas.length ? 'WARNING' : 'PASS'),
    detail: quick
      ? 'Quick check passed (click Run Health Check or Analyze Workbook for full formula scan)'
      : (sheetsMissingFormulas.length ? ('Missing formula on ' + sheetsMissingFormulas.map(function(s) { return s.name || s.sheetName; }).join(', ')) : 'All formulas intact'),
    action: (quick || sheetsMissingFormulas.length) ? 'ANALYZE_WORKBOOK' : ''
  });
  categories.push({
    name: 'Security',
    status: isProdDevResource ? 'WARNING' : 'PASS',
    detail: isProdDevResource ? 'DEVELOPER_RESOURCE_DETECTED in PRODUCTION' : ('Domain guard: ' + (getConfig_().allowedDomains.join(', ') || 'configured')),
    action: isProdDevResource ? 'OPEN_ORG' : ''
  });
  categories.push({
    name: 'Performance',
    status: 'PASS',
    detail: 'Normal (Cache hits: ' + getCacheStats_().hits + ')',
    action: ''
  });
  categories.push({
    name: 'Notifications',
    status: hasRecip ? 'PASS' : 'WARNING',
    detail: hasRecip ? 'Recipients configured' : 'No Admin recipient configured',
    action: hasRecip ? '' : 'OPEN_NOTIFICATIONS'
  });

  const status = failures.length ? 'CRITICAL' : (warnings.length || recentNotes.total > 0 ? 'WARNING' : 'PASS');
  return {
    status: status,
    failures: failures,
    warnings: warnings,
    categories: categories,
    registryCheck: regCheck,
    legacyIssues: legacyIssues,
    developerResourceWarning: isProdDevResource,
    rootDriveOk: rootDriveOk,
    propHealth: propHealth,
    analysis: analysis,
    recentErrors: recentNotes.items,
    notesPage: recentNotes,
    notesSummary: recentNotes.summary,
    cacheStats: getCacheStats_()
  };
}

function analyzeDevWorkbook() {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const report = analyzeWorkbookReport_(ss, rt);
  const notes = listNotesRecords_({}, 1, 20, ss);
  return {
    ok: true,
    report: report,
    recentNotes: notes.items
  };
}

function runDataIntegrityAudit() {
  const auth = requireAdmin_();
  return validateDataIntegrity_(auth.spreadsheet);
}

function repairEmployeeSheet(employeeEmail, options) {
  const auth = requireAdmin_();
  const opts = options || {};
  const dryRun = opts.dryRun !== false;
  const ss = auth.spreadsheet;
  const rt = auth.runtime;

  const targetUser = getUserRecordByEmail_(employeeEmail, ss);
  if (!targetUser) throw new Error('Employee not found: ' + employeeEmail);
  if (!targetUser.sheetName) throw new Error('Employee has no SheetName mapped: ' + employeeEmail);

  let sheet = findSheetByNameCompat_(ss, targetUser.sheetName);
  if (!sheet) {
    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        email: targetUser.email,
        sheetName: targetUser.sheetName,
        tabMissing: true,
        proposedAction: 'Create tab "' + targetUser.sheetName + '" from canonical template'
      };
    }
    const created = ensureEmployeeTabReady_(targetUser, rt, ss);
    sheet = created.sheet;
  }

  const tplMeta = detectTemplateSheet_(ss, rt);
  if (typeof classifySheet_ === 'function') {
    const activeSet = {};
    activeSet[String(targetUser.sheetName || '').trim().toLowerCase()] = true;
    const cls = classifySheet_(sheet, tplMeta, activeSet, rt);
    if (cls === 'CLOSED_ARCHIVE' || cls === 'NON_REIMBURSEMENT') {
      throw new Error('Cannot repair "' + sheet.getName() + '" because it is classified as ' + cls + '.');
    }
  }
  const listsData = getLists(ss);
  const res = ensureSheetStructure(sheet, null, {
    dryRun: dryRun,
    ss: ss,
    runtime: rt,
    templateMeta: tplMeta,
    listsData: listsData,
    forceFormulaRepair: Boolean(opts.forceFormulaRepair)
  });

  if (!dryRun && typeof syncUserDriveHeaderLinksIfConfigured_ === 'function') {
    syncUserDriveHeaderLinksIfConfigured_(sheet, targetUser, ss, false);
  }

  if (!dryRun) {
    const env = rt.environment.environment || 'DEV';
    if (typeof resolveNotesBySheetCategory_ === 'function') {
      resolveNotesBySheetCategory_(
        targetUser.sheetName,
        ['FORMULA_MISSING', 'HEADER_REPAIRED', 'HEADER_MISSING', 'DROPDOWN_MISSING', 'SHEET_MISSING'],
        auth.user.email,
        ss
      );
    } else if (typeof resolveNotesByIssueKey_ === 'function') {
      ['FORMULA_MISSING', 'HEADER_REPAIRED', 'DROPDOWN_MISSING', 'SHEET_MISSING'].forEach(function(cat) {
        resolveNotesByIssueKey_(env + '|' + targetUser.sheetName + '|' + cat + '|GENERAL', auth.user.email, ss);
      });
    }
    appendAudit_('SYSTEM-REPAIR', auth.user.email, 'SHEET_REPAIRED', '', targetUser.sheetName, JSON.stringify({
      repairedHeaders: res.repairedHeaders,
      repairedFormulas: res.repairedFormulas,
      repairedDropdowns: res.repairedDropdowns
    }), ss);
  }
  return Object.assign({ ok: true, email: targetUser.email }, res);
}

function repairAllConfiguredSheets(options) {
  const auth = requireAdmin_();
  const opts = options || {};
  const dryRun = opts.dryRun !== false;
  const ss = auth.spreadsheet;
  const users = getAllUsers_(ss).filter(function(u) { return u.active && u.sheetName; });
  const results = [];
  const seenTabs = {};

  users.forEach(function(u) {
    const key = u.sheetName.trim().toLowerCase();
    if (seenTabs[key]) return;
    seenTabs[key] = true;
    results.push(repairEmployeeSheet(u.email, { dryRun: dryRun, forceFormulaRepair: Boolean(opts.forceFormulaRepair) }));
  });

  return {
    ok: true,
    dryRun: dryRun,
    checkedCount: results.length,
    results: results
  };
}

function writeListMetaRow_(sh, rowNumber, meta) {
  const rowVals = [
    meta.field,
    meta.value,
    Boolean(meta.active),
    meta.sourceDetail || meta.source || 'ADMIN',
    meta.id || ('LST-' + rowNumber),
    meta.displayLabel || meta.value,
    Number(meta.sortOrder) || (rowNumber - 1),
    meta.createdAt || nowIso_(),
    meta.updatedAt || nowIso_(),
    meta.createdBy || '',
    meta.updatedBy || '',
    Boolean(meta.isSystemOption),
    meta.notes || ''
  ];
  sh.getRange(rowNumber, 1, 1, LIST_HEADERS.length).setValues([rowVals]);
}

function adminUpsertListItem(item) {
  const auth = requireAdmin_();
  return adminUpsertListItem_(auth.user.email, item, auth.spreadsheet);
}

function adminUpsertListItem_(actorEmail, item, ss) {
  const sh = ensureSheetWithHeaders_(ss, SHEETS.LISTS, LIST_HEADERS);
  if (!sh) throw new Error('SnapNPay_Lists sheet missing.');

  const field = String(item && item.field || '').trim();
  const value = String(item && item.value || '').trim();
  const displayLabel = String((item && item.displayLabel) || value).trim();
  const active = item.active === undefined ? true : toBool_(item.active);
  const source = String(item && item.source || 'ADMIN').trim();
  const notes = String(item && item.notes || '').trim();
  if (!field || !value) throw new Error('Field and Value are required.');

  return withScriptLock_(function() {
    const existing = readListRowsWithMeta_(ss, false);
    const now = nowIso_();
    for (let i = 0; i < existing.length; i++) {
      if (existing[i].field.toLowerCase() === field.toLowerCase() &&
          existing[i].value.toLowerCase() === value.toLowerCase()) {
        writeListMetaRow_(sh, existing[i].rowNumber, {
          field: field,
          value: value,
          active: active,
          sourceDetail: source,
          id: existing[i].id,
          displayLabel: displayLabel || existing[i].displayLabel,
          sortOrder: item.sortOrder !== undefined && !isNaN(Number(item.sortOrder)) ? Number(item.sortOrder) : existing[i].sortOrder,
          createdAt: existing[i].createdAt || now,
          updatedAt: now,
          createdBy: existing[i].createdBy || actorEmail,
          updatedBy: actorEmail,
          isSystemOption: existing[i].isSystemOption,
          notes: notes || existing[i].notes
        });
        bumpConfigVersion_(ss, actorEmail);
        appendAudit_('SYSTEM-LISTS', actorEmail, 'LIST_ITEM_UPDATED', '', active ? 'ACTIVE' : 'INACTIVE', field + '=' + value, ss);
        return { ok: true, action: 'UPDATED', id: existing[i].id };
      }
    }
    const maxSort = existing.reduce(function(m, r) { return Math.max(m, Number(r.sortOrder) || 0); }, 0);
    const nextRow = Math.max(2, sh.getLastRow() + 1);
    const sortOrder = item.sortOrder !== undefined && !isNaN(Number(item.sortOrder)) ? Number(item.sortOrder) : (maxSort + 1);
    const newId = String((item && item.id) || ('LST-' + Date.now().toString(36).toUpperCase())).trim();
    writeListMetaRow_(sh, nextRow, {
      field: field,
      value: value,
      active: active,
      sourceDetail: source,
      id: newId,
      displayLabel: displayLabel,
      sortOrder: sortOrder,
      createdAt: now,
      updatedAt: now,
      createdBy: actorEmail,
      updatedBy: actorEmail,
      isSystemOption: Boolean(item.isSystemOption),
      notes: notes
    });
    bumpConfigVersion_(ss, actorEmail);
    appendAudit_('SYSTEM-LISTS', actorEmail, 'LIST_ITEM_CREATED', '', active ? 'ACTIVE' : 'INACTIVE', field + '=' + value, ss);
    return { ok: true, action: 'CREATED', id: newId };
  });
}

function adminEditListItem(rowNumber, updates) {
  const auth = requireAdmin_();
  return adminEditListItem_(auth.user.email, rowNumber, updates, auth.spreadsheet);
}

function adminEditListItem_(actorEmail, rowNumber, updates, ss) {
  const sh = ensureSheetWithHeaders_(ss, SHEETS.LISTS, LIST_HEADERS);
  if (!sh) throw new Error('SnapNPay_Lists sheet missing.');

  const rNum = Number(rowNumber);
  if (!Number.isInteger(rNum) || rNum < 2 || rNum > sh.getLastRow()) {
    throw new Error('Invalid list row number.');
  }

  return withScriptLock_(function() {
    const allMeta = readListRowsWithMeta_(ss, true);
    const cur = allMeta.filter(function(x) { return x.rowNumber === rNum; })[0];
    if (!cur) throw new Error('Dropdown option row not found.');

    const newField = String((updates && updates.field) || cur.field || '').trim();
    const newValue = String((updates && updates.value) !== undefined ? updates.value : cur.value).trim();
    const newLabel = String((updates && updates.displayLabel) !== undefined ? updates.displayLabel : (cur.displayLabel || newValue)).trim() || newValue;
    const active = updates && updates.active !== undefined ? toBool_(updates.active) : cur.active;
    const newSort = updates && updates.sortOrder !== undefined && !isNaN(Number(updates.sortOrder)) ? Number(updates.sortOrder) : cur.sortOrder;
    const newNotes = updates && updates.notes !== undefined ? String(updates.notes) : cur.notes;
    const source = String((updates && updates.source) || cur.sourceDetail || 'ADMIN').trim();

    if (!newField || !newValue) throw new Error('Field and Value are required.');

    if (cur.usageCount > 0 && newValue !== cur.value && !(updates && updates.confirmHistoricalRename)) {
      throw new Error('This option is already used by ' + cur.usageCount + ' existing reimbursements. Disabling is safer than changing historical data.');
    }

    for (let i = 0; i < allMeta.length; i++) {
      const other = allMeta[i];
      if (other.rowNumber === rNum) continue;
      if (other.field.toLowerCase() !== newField.toLowerCase()) continue;
      if (other.value.toLowerCase() === newValue.toLowerCase()) {
        throw new Error('Option "' + newValue + '" already exists in ' + newField + '.');
      }
      if (active && other.active && (other.displayLabel || other.value).toLowerCase() === newLabel.toLowerCase()) {
        throw new Error('Display Label "' + newLabel + '" already exists in active options for ' + newField + '.');
      }
    }

    const now = nowIso_();
    writeListMetaRow_(sh, rNum, {
      field: newField,
      value: newValue,
      active: active,
      sourceDetail: source,
      id: cur.id,
      displayLabel: newLabel,
      sortOrder: newSort,
      createdAt: cur.createdAt || now,
      updatedAt: now,
      createdBy: cur.createdBy || actorEmail,
      updatedBy: actorEmail,
      isSystemOption: cur.isSystemOption,
      notes: newNotes
    });
    bumpConfigVersion_(ss, actorEmail);
    appendAudit_('SYSTEM-LISTS', actorEmail, 'LIST_ITEM_EDITED', cur.value, newValue, newField + ' (row ' + rNum + ')', ss);
    return { ok: true, id: cur.id, rowNumber: rNum, field: newField, value: newValue, displayLabel: newLabel, active: active, sortOrder: newSort };
  });
}

function adminReorderListItem(rowNumber, direction) {
  const auth = requireAdmin_();
  return adminReorderListItem_(auth.user.email, rowNumber, direction, auth.spreadsheet);
}

function adminReorderListItem_(actorEmail, rowNumber, direction, ss) {
  const sh = ensureSheetWithHeaders_(ss, SHEETS.LISTS, LIST_HEADERS);
  if (!sh) throw new Error('SnapNPay_Lists sheet missing.');

  const rNum = Number(rowNumber);
  const dir = String(direction || '').trim().toUpperCase();
  if (!Number.isInteger(rNum) || rNum < 2 || rNum > sh.getLastRow()) {
    throw new Error('Invalid list row number.');
  }
  if (dir !== 'UP' && dir !== 'DOWN') {
    throw new Error('Direction must be UP or DOWN.');
  }

  return withScriptLock_(function() {
    const allMeta = readListRowsWithMeta_(ss, false);
    const curPos = allMeta.findIndex(function(x) { return x.rowNumber === rNum; });
    if (curPos === -1) throw new Error('Dropdown option row not found.');
    const cur = allMeta[curPos];
    const targetField = cur.field.toLowerCase();
    const sameField = allMeta.filter(function(x) { return x.field.toLowerCase() === targetField; });
    sameField.sort(function(a, b) {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.rowNumber - b.rowNumber;
    });
    const fIdx = sameField.findIndex(function(x) { return x.rowNumber === rNum; });
    const step = dir === 'UP' ? -1 : 1;
    const swapIdx = fIdx + step;
    if (swapIdx < 0 || swapIdx >= sameField.length) return { ok: true, swapped: false };

    const partner = sameField[swapIdx];
    const now = nowIso_();
    const curOrder = cur.sortOrder === partner.sortOrder ? (fIdx + 1) : cur.sortOrder;
    const partnerOrder = cur.sortOrder === partner.sortOrder ? (swapIdx + 1) : partner.sortOrder;

    // Swap SortOrder and sheet rows so both sheet order and SortOrder stay aligned.
    writeListMetaRow_(sh, cur.rowNumber, Object.assign({}, partner, { sortOrder: curOrder, updatedAt: now, updatedBy: actorEmail }));
    writeListMetaRow_(sh, partner.rowNumber, Object.assign({}, cur, { sortOrder: partnerOrder, updatedAt: now, updatedBy: actorEmail }));

    bumpConfigVersion_(ss, actorEmail);
    appendAudit_('SYSTEM-LISTS', actorEmail, 'LIST_ITEM_REORDERED', String(cur.rowNumber), String(partner.rowNumber), cur.field + '=' + cur.value, ss);
    return { ok: true, swapped: true, newRowNumber: partner.rowNumber };
  });
}

function adminDeleteListItem(rowNumber) {
  const auth = requireAdmin_();
  return adminDeleteListItem_(auth.user.email, rowNumber, auth.spreadsheet);
}

function adminDeleteReimbursement(reimbursementId) {
  const auth = requireAdmin_();
  return adminDeleteReimbursement_(auth.user.email, reimbursementId, auth.spreadsheet);
}

function adminDeleteReimbursement_(actorEmail, reimbursementId, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const runtime = getRuntimeSettings_(spreadsheet);
  const user = getUserRecordByEmail_(actorEmail, spreadsheet);
  if (!user || !isAdmin_(user, runtime)) {
    throw new Error('SNP-AUTH-005: Only Admin or Finance can delete reimbursement claims.');
  }

  const targetId = String(reimbursementId || '').trim();
  if (!targetId) throw new Error('Reimbursement ID is required.');

  const prepared = withScriptLock_(function() {
    ensureSheetWithHeaders_(spreadsheet, SHEETS.REGISTRY, REGISTRY_HEADERS);
    const regRecord = findRegistryById_(targetId, spreadsheet);
    if (!regRecord) throw new Error('Claim not found in registry: ' + targetId);
    if (String(regRecord.status || '').toUpperCase() === 'DELETED_BY_ADMIN') {
      return { alreadyDeleted: true, record: regRecord };
    }
    updateRegistryById_(targetId, {
      Status: 'DELETE_PENDING',
      ErrorCode: '',
      ErrorMessage: 'Admin deletion in progress.',
      UpdatedAt: new Date().toISOString()
    }, spreadsheet);
    return { alreadyDeleted: false, record: regRecord };
  });

  if (prepared.alreadyDeleted) {
    return {
      ok: true,
      duplicate: true,
      reimbursementId: targetId,
      status: 'DELETED_BY_ADMIN',
      message: 'This claim was already deleted.'
    };
  }

  const regRecord = prepared.record;
  const fileIds = collectClaimDriveFileIds_(regRecord);
  const trashedFiles = [];
  const fileFailures = [];
  fileIds.forEach(function(fileId) {
    const result = trashClaimDriveFileById_(fileId, regRecord);
    if (result.ok) {
      trashedFiles.push(result.fileId);
    } else {
      fileFailures.push({ fileId: fileId, reason: result.reason || result.error || 'Drive rejected the request.' });
    }
  });

  if (fileFailures.length) {
    const message = 'Drive cleanup failed for ' + fileFailures.length + ' attached file(s): ' +
      fileFailures.map(function(item) { return item.fileId + ' (' + item.reason + ')'; }).join('; ');
    markAdminDeletionFailed_(targetId, actorEmail, message, spreadsheet);
    throw new Error('SNP-DELETE-DRIVE-001: ' + message + ' The Sheet row was not deleted; retry after resolving the Drive issue.');
  }

  let deletedRowNumber = 0;
  const sheetName = String(regRecord.sheetName || '').trim();
  try {
    const result = withScriptLock_(function() {
      const current = findRegistryById_(targetId, spreadsheet);
      if (!current) throw new Error('Claim disappeared from registry during deletion: ' + targetId);
      if (String(current.status || '').toUpperCase() === 'DELETED_BY_ADMIN') {
        return { alreadyDeleted: true, deletedRowNumber: 0 };
      }

      let rowMap = {};
      let employeeSheet = null;
      if (sheetName) {
        employeeSheet = findSheetByNameCompat_(spreadsheet, sheetName);
        if (!employeeSheet) throw new Error('Mapped employee sheet was not found: ' + sheetName);
        rowMap = getEmployeeSheetReimbursementRows_(employeeSheet, runtime);
        validateEmployeeSheetRegistryRows_(spreadsheet, sheetName, rowMap, targetId);
        const matches = rowMap[targetId.toUpperCase()] || [];
        if (matches.length > 1) {
          throw new Error('Multiple rows contain the claim marker for ' + targetId + '; no row was deleted.');
        }
        if (matches.length === 1) {
          deletedRowNumber = matches[0];
          employeeSheet.deleteRow(deletedRowNumber);
          rowMap = getEmployeeSheetReimbursementRows_(employeeSheet, runtime);
        } else if (Number(current.targetRow || 0) > 0) {
          const expectedRow = Number(current.targetRow);
          if (expectedRow <= employeeSheet.getLastRow()) {
            const expectedValues = employeeSheet.getRange(expectedRow, 1, 1, Math.max(1, employeeSheet.getLastColumn())).getValues()[0];
            const marker = extractSnapNPayIdFromRowValues_(expectedValues).toUpperCase();
            if (!marker && expectedValues.some(function(value) { return String(value || '').trim() !== ''; })) {
              throw new Error('Could not verify the mapped Sheet row belongs to ' + targetId + '; no row was deleted.');
            }
          }
        }
        updateRegistryTargetRowsAfterSheetDelete_(spreadsheet, sheetName, targetId, rowMap);
      } else if (Number(current.targetRow || 0) > 0) {
        throw new Error('The claim has a Sheet row but no mapped employee sheet; no row was deleted.');
      }

      updateRegistryById_(targetId, {
        Email: '',
        Name: '',
        SheetName: '',
        DriveFileId: '',
        DriveURL: '',
        GPayFileId: '',
        GPayURL: '',
        CommentFileId: '',
        CommentURL: '',
        ExpenseDate: '',
        ExpenseType: '',
        Location: '',
        CCIName: '',
        ModeOfTransport: '',
        ExpenseDetails: '',
        ProjectAdmin: '',
        EnteredAmount: '',
        OCRAmount: '',
        Difference: '',
        AmountCheck: '',
        OCRProvider: '',
        OCRConfidence: '',
        Comments: '',
        TargetRow: '',
        Status: 'DELETED_BY_ADMIN',
        ErrorCode: 'DELETED_BY_ADMIN',
        ErrorMessage: 'Claim data and linked uploads were deleted by an administrator.',
        UpdatedAt: new Date().toISOString()
      }, spreadsheet);
      appendAudit_(
        'SYSTEM-REIMBURSEMENT',
        actorEmail,
        'EXPENSE_DELETED_BY_ADMIN',
        targetId,
        'DELETED_BY_ADMIN',
        'Removed row ' + deletedRowNumber + ' from "' + sheetName + '"; trashed ' + trashedFiles.length + ' claim-linked file(s).',
        spreadsheet
      );
      if (typeof invalidateAllSnapNPayCaches_ === 'function') invalidateAllSnapNPayCaches_();
      return { alreadyDeleted: false, deletedRowNumber: deletedRowNumber };
    });

    return {
      ok: true,
      reimbursementId: targetId,
      status: 'DELETED_BY_ADMIN',
      sheetName: sheetName,
      deletedRowNumber: result.deletedRowNumber,
      trashedFileIds: trashedFiles,
      message: 'Claim ' + targetId + ' was removed from its Sheet row and ' + trashedFiles.length + ' linked Drive file(s) were trashed.'
    };
  } catch (err) {
    markAdminDeletionFailed_(targetId, actorEmail, err && err.message ? err.message : String(err), spreadsheet);
    throw err;
  }
}

function collectClaimDriveFileIds_(record) {
  const rawValues = [
    record.driveFileId,
    record.driveUrl,
    record.gpayFileId,
    record.gpayUrl,
    record.commentFileId,
    record.commentUrl
  ];
  const comments = String(record.comments || '');
  const photoPattern = /\[Photo:\s*([^\]]+)\]/ig;
  let photoMatch;
  while ((photoMatch = photoPattern.exec(comments)) !== null) rawValues.push(photoMatch[1]);

  const seen = {};
  const ids = [];
  rawValues.forEach(function(value) {
    String(value || '').split(/[\s,]+/).forEach(function(token) {
      const id = extractDriveId_(token, false);
      if (/^[A-Za-z0-9_-]{6,}$/.test(id) && !seen[id]) {
        seen[id] = true;
        ids.push(id);
      }
    });
  });
  return ids;
}

function trashClaimDriveFileById_(fileId, record) {
  const cleanId = extractDriveId_(fileId, false);
  if (!cleanId) return { ok: false, fileId: '', reason: 'Invalid Drive file ID.' };
  try {
    const file = DriveApp.getFileById(cleanId);
    const name = String(file.getName ? file.getName() : '');
    const prefixes = [String(record.reimbursementId || ''), String(record.clientRequestId || '')]
      .filter(Boolean)
      .map(function(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
    const ownedName = prefixes.some(function(prefix) {
      return new RegExp('^' + prefix + '[-_]', 'i').test(name);
    });
    if (!ownedName) return { ok: false, fileId: cleanId, reason: 'File name does not match this claim or its submission request.' };
    return trashDriveFileById_(cleanId);
  } catch (err) {
    return { ok: false, fileId: cleanId, error: err && err.message ? err.message : String(err) };
  }
}

function getEmployeeSheetReimbursementRows_(sheet, runtime) {
  const minRow = Math.max(4, Number(runtime && runtime.app && runtime.app.minEmployeeDataRow || 4));
  const lastRow = sheet.getLastRow();
  const rows = {};
  if (lastRow < minRow) return rows;
  const range = sheet.getRange(minRow, 1, lastRow - minRow + 1, Math.max(1, sheet.getLastColumn()));
  const values = range.getValues();
  const notes = range.getNotes();
  values.forEach(function(row, index) {
    const id = (extractSnapNPayIdFromRowValues_(row) || extractSnapNPayIdFromRowValues_(notes[index])).toUpperCase();
    if (!id) return;
    if (!rows[id]) rows[id] = [];
    rows[id].push(minRow + index);
  });
  return rows;
}

function validateEmployeeSheetRegistryRows_(ss, sheetName, rowMap, targetId) {
  const records = listRegistryRecords_(function(record) {
    return String(record.sheetName || '').trim().toLowerCase() === sheetName.toLowerCase() &&
      String(record.reimbursementId || '').toUpperCase() !== targetId.toUpperCase() &&
      Number(record.targetRow || 0) > 0 &&
      String(record.status || '').toUpperCase() !== 'DELETED_BY_ADMIN' &&
      String(record.status || '').toUpperCase() !== 'DUPLICATE_REMOVED' &&
      String(record.status || '').toUpperCase() !== 'DELETED_IN_SHEET';
  }, 0, ss);
  records.forEach(function(record) {
    const id = String(record.reimbursementId || '').toUpperCase();
    const matches = rowMap[id] || [];
    if (matches.length !== 1) {
      throw new Error('Cannot safely reconcile Sheet row mapping for ' + (id || targetId) + '; expected exactly one matching claim marker.');
    }
  });
}

function updateRegistryTargetRowsAfterSheetDelete_(ss, sheetName, deletedId, rowMap) {
  const reg = getRegistrySheetAndHeaders_(ss);
  const targetCol = reg.hMap[normalizeHeader_('TargetRow')];
  const sheetCol = reg.hMap[normalizeHeader_('SheetName')];
  const idCol = reg.hMap[normalizeHeader_('ReimbursementId')];
  const statusCol = reg.hMap[normalizeHeader_('Status')];
  if (targetCol === undefined || sheetCol === undefined || idCol === undefined || statusCol === undefined || reg.sheet.getLastRow() < 2) return;
  const rowCount = reg.sheet.getLastRow() - 1;
  const values = reg.sheet.getRange(2, 1, rowCount, reg.lastCol).getValues();
  const targets = values.map(function(row) { return [row[targetCol]]; });
  values.forEach(function(row, index) {
    if (String(row[sheetCol] || '').trim().toLowerCase() !== sheetName.toLowerCase()) return;
    const id = String(row[idCol] || '').toUpperCase();
    if (id === deletedId.toUpperCase()) {
      targets[index][0] = '';
      return;
    }
    const status = String(row[statusCol] || '').toUpperCase();
    if (status === 'DELETED_BY_ADMIN' || status === 'DUPLICATE_REMOVED' || status === 'DELETED_IN_SHEET') return;
    const matches = rowMap[id] || [];
    if (matches.length !== 1) throw new Error('Cannot update the Sheet row mapping for ' + id + ' after deletion.');
    targets[index][0] = matches[0];
  });
  reg.sheet.getRange(2, targetCol + 1, rowCount, 1).setValues(targets);
}

function markAdminDeletionFailed_(reimbursementId, actorEmail, message, ss) {
  try {
    withScriptLock_(function() {
      const current = findRegistryById_(reimbursementId, ss);
      if (!current || String(current.status || '').toUpperCase() === 'DELETED_BY_ADMIN') return;
      updateRegistryById_(reimbursementId, {
        Status: 'DELETE_FAILED',
        ErrorCode: 'SNP-DELETE-FAILED',
        ErrorMessage: String(message || 'Deletion did not complete.'),
        UpdatedAt: new Date().toISOString()
      }, ss);
      appendAudit_(
        'SYSTEM-REIMBURSEMENT',
        actorEmail,
        'EXPENSE_DELETE_FAILED',
        reimbursementId,
        'DELETE_FAILED',
        String(message || 'Deletion did not complete.'),
        ss
      );
    });
  } catch (auditErr) {
    console.error('[Reimbursements] Could not record failed deletion:', auditErr);
  }
}

function adminDeleteListItem_(actorEmail, rowNumber, ss) {
  const sh = ss.getSheetByName(SHEETS.LISTS);
  if (!sh) throw new Error('SnapNPay_Lists sheet missing.');

  const rNum = Number(rowNumber);
  if (!Number.isInteger(rNum) || rNum < 2 || rNum > sh.getLastRow()) {
    throw new Error('Invalid list row number.');
  }

  return withScriptLock_(function() {
    const allMeta = readListRowsWithMeta_(ss, true);
    const cur = allMeta.filter(function(x) { return x.rowNumber === rNum; })[0];
    if (!cur) throw new Error('Dropdown option row not found.');
    if (cur.isSystemOption) {
      throw new Error('System options cannot be permanently deleted. Disable it instead.');
    }
    if (cur.usageCount > 0) {
      throw new Error('Cannot permanently delete "' + cur.value + '" because it is used by ' + cur.usageCount + ' existing reimbursements. Disable it instead.');
    }

    sh.deleteRow(rNum);
    bumpConfigVersion_(ss, actorEmail);
    appendAudit_('SYSTEM-LISTS', actorEmail, 'LIST_ITEM_DELETED', cur.value, 'DELETED', cur.field + ' (row ' + rNum + ')', ss);
    return { ok: true, deletedRow: rNum };
  });
}

function parseListImportInput_(rawText, format, defaultField) {
  const fmt = String(format || 'JSON').trim().toUpperCase();
  const text = String(rawText || '').trim();
  if (!text) throw new Error('Paste JSON, CSV, or line-separated values to import.');

  if (fmt === 'JSON') {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error('Invalid JSON: ' + (err && err.message ? err.message : err));
    }
    const items = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.lists) ? parsed.lists : null);
    if (!items) throw new Error('JSON must be an array or { "lists": [...] }.');
    return items.map(function(x) {
      return {
        field: String(x && x.field || defaultField || '').trim(),
        value: String(x && x.value || '').trim(),
        displayLabel: String(x && (x.displayLabel || x.value) || '').trim(),
        active: x && x.active !== undefined ? toBool_(x.active) : true,
        source: String(x && x.source || 'IMPORT').trim(),
        sortOrder: x && x.sortOrder !== undefined ? Number(x.sortOrder) : undefined,
        notes: String(x && x.notes || '').trim()
      };
    }).filter(function(x) { return x.field && x.value; });
  }

  if (fmt === 'CSV') {
    const lines = text.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(Boolean);
    const items = [];
    lines.forEach(function(line, idx) {
      const cols = line.split(',').map(function(c) { return c.trim().replace(/^"|"$/g, ''); });
      if (idx === 0 && cols[0].toLowerCase() === 'field' && (cols[1] || '').toLowerCase() === 'value') return;
      const field = cols.length >= 2 ? cols[0] : (defaultField || '');
      const value = cols.length >= 2 ? cols[1] : cols[0];
      const active = cols.length >= 3 && cols[2] !== '' ? toBool_(cols[2]) : true;
      const label = cols.length >= 4 && cols[3] ? cols[3] : value;
      if (field && value) {
        items.push({ field: field, value: value, displayLabel: label, active: active, source: 'IMPORT' });
      }
    });
    return items;
  }

  // LINES (Excel-pasted lines or tab-separated Field\tValue)
  if (!defaultField) throw new Error('Select a target Field for line import.');
  return text.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(Boolean).map(function(line) {
    const tabParts = line.split('\t');
    const field = tabParts.length >= 2 && tabParts[0].trim() ? tabParts[0].trim() : defaultField;
    const value = tabParts.length >= 2 ? tabParts[1].trim() : line;
    return { field: field, value: value, displayLabel: value, active: true, source: 'IMPORT' };
  }).filter(function(x) { return x.field && x.value; });
}

function adminPreviewListsImport(rawText, format, defaultField, replaceExisting) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const parsed = parseListImportInput_(rawText, format, defaultField);
  const existing = readListRowsWithMeta_(ss, false);
  const existingSet = {};
  existing.forEach(function(r) {
    existingSet[r.field.toLowerCase() + '||' + r.value.toLowerCase()] = r;
  });

  const seenInInput = {};
  let newCount = 0;
  let duplicateInInput = 0;
  let alreadyExists = 0;
  const uniqueItems = [];

  parsed.forEach(function(item) {
    const key = item.field.toLowerCase() + '||' + item.value.toLowerCase();
    if (seenInInput[key]) {
      duplicateInInput++;
      return;
    }
    seenInInput[key] = true;
    uniqueItems.push(item);
    if (existingSet[key]) alreadyExists++;
    else newCount++;
  });

  const willDisable = replaceExisting ? existing.filter(function(r) { return r.active && !seenInInput[r.field.toLowerCase() + '||' + r.value.toLowerCase()]; }).length : 0;
  return {
    totalParsed: parsed.length,
    newCount: newCount,
    duplicateInInput: duplicateInInput,
    alreadyExists: alreadyExists,
    willDisable: willDisable,
    items: uniqueItems
  };
}

function adminImportLists(rawText, format, defaultField, replaceExisting) {
  const auth = requireAdmin_();
  const items = parseListImportInput_(rawText, format, defaultField);
  if (!items.length) throw new Error('No valid dropdown options found to import.');
  return importListsData_(items, Boolean(replaceExisting), auth.user.email, auth.spreadsheet);
}

function adminExportLists(format) {
  const auth = requireAdmin_();
  const rows = readListRowsWithMeta_(auth.spreadsheet, true);
  const fmt = String(format || 'CSV').trim().toUpperCase();
  if (fmt === 'JSON') {
    return {
      format: 'JSON',
      filename: 'snapnpay-dropdown-lists.json',
      content: JSON.stringify({ exportedAt: nowIso_(), count: rows.length, lists: rows }, null, 2)
    };
  }
  const esc = function(v) {
    const s = String(v === undefined || v === null ? '' : v);
    return /[",\n\r]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
  };
  const header = 'Field,Value,DisplayLabel,Active,SortOrder,Source,UsageCount,Notes';
  const lines = rows.map(function(r) {
    return [r.field, r.value, r.displayLabel, r.active ? 'TRUE' : 'FALSE', r.sortOrder, r.source, r.usageCount, r.notes].map(esc).join(',');
  });
  return {
    format: 'CSV',
    filename: 'snapnpay-dropdown-lists.csv',
    content: [header].concat(lines).join('\n')
  };
}

function adminImportListsJson(jsonText, replaceExisting) {
  const auth = requireAdmin_();
  let parsed;
  try {
    parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  } catch (err) {
    throw new Error('Invalid JSON: ' + (err && err.message ? err.message : err));
  }
  const items = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.lists) ? parsed.lists : null);
  if (!items) throw new Error('JSON must be an array or { "lists": [...] }.');
  return importListsData_(items, Boolean(replaceExisting), auth.user.email, auth.spreadsheet);
}

function adminSyncListsFromWorkbook() {
  const auth = requireAdmin_();
  return syncListsFromWorkbook_(auth.spreadsheet, auth.user.email);
}

function validateAndCleanSectionEntries_(secKey, entries, envName) {
  const sheetMap = {
    organization: SHEETS.ORGANIZATION,
    integrations: SHEETS.INTEGRATIONS,
    config: SHEETS.CONFIG,
    environment: SHEETS.ENVIRONMENT
  };
  const targetSheetName = sheetMap[secKey];
  if (!targetSheetName) throw new Error('Unsupported config section: ' + secKey);

  // Never allow secret property keys to be saved into readable sheets via Admin UI.
  const forbidden = ['OCR_API_KEY', 'OCR_WEBHOOK_URL', 'SPREADSHEET_ID', 'ROOT_DRIVE_FOLDER_ID', 'ADMIN_ROLES', 'NOTE'];
  const validation = validateBrandingPayload_(entries, envName);
  if (!validation.ok) {
    throw new Error(validation.errors.map(function(e) { return e.message; }).join(' '));
  }

  const cleanEntries = {};
  Object.keys(entries || {}).forEach(function(k) {
    if (forbidden.indexOf(String(k).trim().toUpperCase()) !== -1) {
      throw new Error('Protected or secret key "' + k + '" cannot be modified through this endpoint.');
    }
    if (/color/i.test(k) && entries[k] !== undefined && String(entries[k]).trim() !== '') {
      const hex = String(entries[k]).trim().toUpperCase();
      if (!/^#[0-9A-F]{6}$/.test(hex)) {
        throw new Error('Invalid 6-digit hex color for ' + k + ' (expected #RRGGBB).');
      }
      cleanEntries[k] = hex;
    } else if (/(folder_id)$/i.test(k) && entries[k]) {
      cleanEntries[k] = extractDriveId_(entries[k], true);
    } else {
      cleanEntries[k] = typeof entries[k] === 'string' ? entries[k].trim() : entries[k];
    }
  });

  return {
    sheetName: targetSheetName,
    cleanEntries: cleanEntries,
    warnings: validation.warnings || []
  };
}

function configValuesMatch_(a, b) {
  const sa = a === undefined || a === null ? '' : String(a).trim();
  const sb = b === undefined || b === null ? '' : String(b).trim();
  if (sa === sb) return true;
  const la = sa.toLowerCase();
  const lb = sb.toLowerCase();
  if ((la === 'true' || la === 'false') && (lb === 'true' || lb === 'false')) {
    return la === lb;
  }
  if (sa !== '' && sb !== '' && !/^0\d+/.test(sa) && !/^0\d+/.test(sb)) {
    const na = Number(sa);
    const nb = Number(sb);
    if (Number.isFinite(na) && Number.isFinite(nb) && na === nb) return true;
  }
  return false;
}

function saveConfigSectionsBatched_(auth, sectionsMap) {
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const reqId = 'CFG-' + Date.now().toString(36).toUpperCase();
  const prepared = [];
  let allWarnings = [];

  // Pre-validate & sanitize everything BEFORE acquiring LockService.
  Object.keys(sectionsMap || {}).forEach(function(secKey) {
    const entries = sectionsMap[secKey];
    if (!entries || !Object.keys(entries).length) return;
    const cleaned = validateAndCleanSectionEntries_(String(secKey).toLowerCase(), entries, rt.environment.environment);
    prepared.push(cleaned);
    allWarnings = allWarnings.concat(cleaned.warnings);
  });

  if (!prepared.length) {
    return {
      ok: true,
      requestId: reqId,
      unchanged: true,
      configVersion: rt.environment.configVersion,
      warnings: allWarnings,
      config: getPublicBootstrapConfig_(rt)
    };
  }

  // Pre-diff BEFORE acquiring ScriptLock: keep ONLY sheets & keys that actually changed.
  const changedSections = [];
  const changedKeys = [];
  prepared.forEach(function(item) {
    const shPre = ss.getSheetByName(item.sheetName);
    if (!shPre) throw new Error('Sheet "' + item.sheetName + '" missing. Run setupSnapNPay() first.');
    const prevPre = readKeyValueSheet_(shPre, {});
    const diffEntries = {};
    let secChanged = false;
    Object.keys(item.cleanEntries).forEach(function(k) {
      if (!configValuesMatch_(prevPre[k], item.cleanEntries[k])) {
        diffEntries[k] = item.cleanEntries[k];
        changedKeys.push(k);
        secChanged = true;
      }
    });
    if (secChanged) {
      changedSections.push({
        sheetName: item.sheetName,
        sheetObj: shPre,
        cleanEntries: diffEntries
      });
    }
  });

  if (!changedSections.length) {
    return {
      ok: true,
      requestId: reqId,
      unchanged: true,
      configVersion: rt.environment.configVersion,
      warnings: allWarnings,
      config: getPublicBootstrapConfig_(rt)
    };
  }

  let lockOutcome = null;
  try {
    lockOutcome = withScriptLock_(function() {
      changedSections.forEach(function(item) {
        const sh = item.sheetObj || ss.getSheetByName(item.sheetName);
        if (!sh) throw new Error('Sheet "' + item.sheetName + '" missing. Run setupSnapNPay() first.');
        upsertKeyValueSheet_(sh, item.cleanEntries, function() {
          return { UpdatedAt: nowIso_(), UpdatedBy: auth.user.email };
        });
      });

      const nextConfigVer = bumpConfigVersion_(ss, auth.user.email);

      // Direct getRange().getValues() read-back flushes the written config sheet without stalling on full-workbook recalculation.
      changedSections.forEach(function(item) {
        const sh = item.sheetObj || ss.getSheetByName(item.sheetName);
        const verifiedMap = readKeyValueSheet_(sh, {});
        Object.keys(item.cleanEntries).forEach(function(k) {
          if (!configValuesMatch_(verifiedMap[k], item.cleanEntries[k])) {
            throw new Error('SNP-CONFIG-VERIFY-001: Configuration read-back mismatch on ' + item.sheetName + '.' + k + '.');
          }
        });
      });

      return {
        ok: true,
        requestId: reqId,
        unchanged: false,
        changedKeys: changedKeys,
        configVersion: nextConfigVer
      };
    }, 6500, { operation: 'saveConfigSections', requestId: reqId, maxAttempts: 4 });
  } catch (err) {
    if (err && err.structured && err.structured.errorCode !== 'SNP-CONFIG-LOCK-TIMEOUT' && typeof appendNote_ === 'function') {
      appendNote_({
        severity: NOTE_SEVERITY.ERROR,
        category: NOTE_CATEGORY.CONFIG_ERROR,
        employeeEmail: auth.user.email,
        operation: 'saveConfigSections',
        errorCode: err.structured.errorCode || 'SNP-CONFIG-LOCK-TIMEOUT',
        message: err.structured.what,
        details: 'requestId=' + err.structured.requestId + ' | ' + err.structured.why,
        suggestedFix: err.structured.howToFix,
        retryable: true,
        resolved: false
      }, ss);
    }
    throw err;
  }

  if (lockOutcome && lockOutcome.unchanged) {
    return lockOutcome;
  }

  // Invalidate cache ONLY after confirmed write + read-back verification.
  if (typeof invalidateAllSnapNPayCaches_ === 'function') {
    invalidateAllSnapNPayCaches_();
  }

  appendAudit_(
    'SYSTEM-CONFIG',
    auth.user.email,
    'CONFIG_SAVED',
    'v' + (rt.environment.configVersion || '1'),
    'v' + lockOutcome.configVersion,
    'Req=' + reqId + ' | Updated: ' + lockOutcome.changedKeys.slice(0, 6).join(', ') +
      (lockOutcome.changedKeys.length > 6 ? ' (+' + (lockOutcome.changedKeys.length - 6) + ' more)' : '') +
      ' | Env: ' + rt.environment.environment,
    ss
  );

  return {
    ok: true,
    requestId: reqId,
    configVersion: lockOutcome.configVersion,
    warnings: allWarnings,
    config: getPublicBootstrapConfig_(getRuntimeSettings_(ss, true))
  };
}

function adminSaveConfigSection(section, entries) {
  const auth = requireAdmin_();
  const payload = {};
  payload[String(section || '').toLowerCase()] = entries || {};
  return saveConfigSectionsBatched_(auth, payload);
}

function adminSaveBrandingBundle(payload) {
  const auth = requireAdmin_();
  const rt = auth.runtime;
  const p = payload || {};

  const validation = validateBrandingPayload_(p, rt.environment.environment);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, warnings: validation.warnings };
  }

  const orgEntries = {};
  ['organization_name', 'organization_short_name', 'organization_tagline', 'support_email', 'currency', 'currency_symbol', 'brand_primary_color', 'brand_primary_dark', 'organization_logo'].forEach(function(k) {
    if (p[k] !== undefined) orgEntries[k] = p[k];
  });

  const sections = {};
  if (Object.keys(orgEntries).length) sections.organization = orgEntries;
  if (p.APP_NAME !== undefined) sections.config = { APP_NAME: normalizeAppName(p.APP_NAME) };
  return saveConfigSectionsBatched_(auth, sections);
}

function adminSavePolicyBundle(payload) {
  const auth = requireAdmin_();
  const p = payload || {};
  const sections = {};
  if (p.config) sections.config = p.config;
  if (p.integrations) sections.integrations = p.integrations;
  if (p.environment) sections.environment = p.environment;
  return saveConfigSectionsBatched_(auth, sections);
}

function adminResetBrandingDefaults() {
  const auth = requireAdmin_();
  const res = saveConfigSectionsBatched_(auth, {
    organization: ORG_DEFAULTS,
    config: { APP_NAME: DEFAULTS.APP_NAME }
  });
  appendAudit_('SYSTEM-CONFIG', auth.user.email, 'CONFIG_RESET', '', 'DEFAULTS', 'Reset organization & branding settings to safe defaults', auth.spreadsheet);
  return { ok: true, config: res.config };
}

function adminSaveEmailTemplate(tpl) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const sh = ss.getSheetByName(SHEETS.EMAIL_TEMPLATES);
  if (!sh) throw new Error('SnapNPay_EmailTemplates sheet missing.');

  const key = String(tpl && tpl.templateKey || '').trim().toUpperCase();
  if (!key) throw new Error('TemplateKey is required.');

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
        bumpConfigVersion_(ss, auth.user.email);
        appendAudit_('SYSTEM-EMAIL', auth.user.email, 'EMAIL_TEMPLATE_UPDATED', '', key, 'Updated template ' + key, ss);
        return { ok: true, action: 'UPDATED' };
      }
    }

    sh.appendRow(rowValues);
    bumpConfigVersion_(ss, auth.user.email);
    appendAudit_('SYSTEM-EMAIL', auth.user.email, 'EMAIL_TEMPLATE_CREATED', '', key, 'Created template ' + key, ss);
    return { ok: true, action: 'CREATED' };
  });
}

function adminResolveManualAmount(reimbursementId, verifiedBillAmount, notes) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const rt = auth.runtime;

  const billAmt = Number(verifiedBillAmount);
  if (!Number.isFinite(billAmt) || billAmt < 0) {
    throw new Error('Verified bill amount must be a valid non-negative number.');
  }

  return withScriptLock_(function() {
    const rec = findRegistryById_(reimbursementId, ss);
    if (!rec) throw new Error('Reimbursement ID not found.');

    const diff = Math.round((rec.enteredAmount - billAmt) * 100) / 100;
    const tol = rt.app.ocrToleranceInr || 0.01;
    const status = Math.abs(diff) <= tol ? 'MATCH' : 'MISMATCH';

    updateRegistryById_(reimbursementId, {
      OCRAmount: Math.round(billAmt * 100) / 100,
      Difference: diff,
      AmountCheck: status,
      OCRProvider: 'MANUAL_ADMIN_VERIFIED',
      OCRConfidence: 1
    }, ss);
    appendAudit_(
      reimbursementId,
      auth.user.email,
      'MANUAL_AMOUNT_VERIFIED',
      rec.amountCheck || 'PENDING',
      status,
      'Bill=' + billAmt + ', Diff=' + diff + (notes ? ', Notes=' + String(notes).trim() : ''),
      ss
    );
    return { ok: true, reimbursementId: reimbursementId, amountCheck: status, difference: diff };
  });
}

function getAdminAiOcrMaskedStatus_(rt) {
  const prop = getConfig_();
  const mode = String((rt && rt.app && rt.app.ocrMode) || prop.ocrMode || 'MANUAL').toUpperCase();
  const provider = String((rt && rt.integrations && rt.integrations.ocr_provider_name) || mode).toUpperCase();
  return {
    ocrMode: mode,
    providerName: provider,
    geminiKeyStatus: maskSecretPreview_(prop.geminiApiKey),
    ocrApiKeyStatus: maskSecretPreview_(prop.ocrApiKey),
    webhookConfigured: Boolean(prop.ocrWebhookUrl),
    webhookUrl: prop.ocrWebhookUrl || ''
  };
}

function adminSaveAiOcrSettings(payload) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const p = payload || {};
  const allowedModes = { MANUAL: true, GEMINI_FREE: true, OCR_SPACE_FREE: true, WEBHOOK: true, OFF: true };
  const rawMode = String(p.ocrMode || p.providerName || 'MANUAL').trim().toUpperCase();
  const mode = allowedModes[rawMode] ? rawMode : 'MANUAL';

  setConfigProperty_(CONFIG_KEYS.OCR_MODE, mode);
  if (p.geminiApiKey && String(p.geminiApiKey).trim()) {
    setConfigProperty_(CONFIG_KEYS.GEMINI_API_KEY, String(p.geminiApiKey).trim());
  }
  if (p.ocrApiKey && String(p.ocrApiKey).trim()) {
    setConfigProperty_(CONFIG_KEYS.OCR_API_KEY, String(p.ocrApiKey).trim());
  }
  if (p.webhookUrl !== undefined) {
    const cleanUrl = String(p.webhookUrl || '').trim();
    if (cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      throw new Error('OCR Webhook URL must start with https://');
    }
    setConfigProperty_(CONFIG_KEYS.OCR_WEBHOOK_URL, cleanUrl);
  }

  saveConfigSectionsBatched_(auth, {
    config: { OCR_MODE: mode },
    integrations: { ocr_provider_name: mode }
  });
  const rtFresh = getRuntimeSettings_(ss, true);
  appendAudit_(
    'SYSTEM-AI',
    auth.user.email,
    'AI_OCR_CONFIG_UPDATED',
    '',
    mode,
    'Saved AI/OCR mode=' + mode + ' (keys masked in Script Properties)',
    ss
  );
  return {
    ok: true,
    aiOcrStatus: getAdminAiOcrMaskedStatus_(rtFresh)
  };
}

function adminTestAiOcr() {
  const auth = requireAdmin_();
  return testAiOcrConnection_(getConfig_(), auth.runtime);
}

function adminRunAiCheck(reimbursementId) {
  const auth = requireAdmin_();
  return runAiCheckForRecord_(auth, reimbursementId);
}

function runAiCheckForRecord_(auth, reimbursementId) {
  const ss = auth.spreadsheet;
  const rt = auth.runtime;
  const cfg = getConfig_();

  return withScriptLock_(function() {
    const rec = findRegistryById_(reimbursementId, ss);
    if (!rec) throw new Error('Reimbursement ID not found.');

    const billIds = String(rec.driveFileId || '').split(/[\s\n,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
    const billUrls = String(rec.driveUrl || '').split('\n').filter(Boolean);
    if (!billIds.length) {
      throw new Error('No uploaded Drive bill file ID is linked to ' + reimbursementId + '.');
    }

    let targetMode = String((rt.app && rt.app.ocrMode) || cfg.ocrMode || 'MANUAL').toUpperCase();
    if (targetMode === 'MANUAL' || targetMode === 'OFF' || targetMode === 'DISABLED') {
      if (cfg.geminiApiKey) targetMode = 'GEMINI_FREE';
      else if (cfg.ocrApiKey && cfg.ocrWebhookUrl) targetMode = 'WEBHOOK';
      else if (cfg.ocrApiKey) targetMode = 'OCR_SPACE_FREE';
      else if (cfg.ocrWebhookUrl) targetMode = 'WEBHOOK';
      else throw new Error('No AI / OCR API key is configured yet. Open Organization & Rules -> System & AI Speed Controls to add a free Gemini or OCR.space API key.');
    }

    const amountResult = checkBillAmount_(
      rec.enteredAmount,
      billIds.map(function(id, idx) { return { id: id, url: billUrls[idx] || '', name: 'bill_' + (idx + 1) }; }),
      rt,
      targetMode
    );

    const patch = {
      OCRAmount: amountResult.billAmount === null ? '' : amountResult.billAmount,
      Difference: amountResult.difference === null ? '' : amountResult.difference,
      AmountCheck: amountResult.status || 'PENDING',
      OCRProvider: amountResult.provider || targetMode,
      OCRConfidence: amountResult.confidence === null || amountResult.confidence === undefined ? '' : amountResult.confidence
    };
    updateRegistryById_(reimbursementId, patch, ss);
    appendAudit_(
      reimbursementId,
      auth.user.email,
      'AI_OCR_CHECKED',
      rec.amountCheck || 'PENDING',
      amountResult.status || 'PENDING',
      'Provider=' + (amountResult.provider || targetMode) +
        (amountResult.billAmount !== null ? ', Bill=' + amountResult.billAmount : '') +
        (amountResult.errorDetail ? ' (' + amountResult.errorDetail + ')' : ''),
      ss
    );
    return {
      ok: true,
      reimbursementId: reimbursementId,
      amountResult: amountResult
    };
  });
}

function adminPreviewRegistryArchive(beforeDateIso) {
  const auth = requireAdmin_();
  return archiveRegistryRowsBeforeDate_(auth.spreadsheet, beforeDateIso, auth.user.email, true);
}

function adminArchiveRegistryRows(beforeDateIso) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  return withScriptLock_(function() {
    const res = archiveRegistryRowsBeforeDate_(ss, beforeDateIso, auth.user.email, false);
    if (res.archivedCount > 0) {
      appendAudit_(
        'SYSTEM-ARCHIVE',
        auth.user.email,
        'REGISTRY_ARCHIVED',
        String(res.totalRegistryRows),
        String(res.remainingRowsAfter),
        'Archived ' + res.archivedCount + ' SYNCED row(s) before ' + res.beforeDate + ' to ' + res.archiveSheetName,
        ss
      );
      if (typeof invalidateAllSnapNPayCaches_ === 'function') invalidateAllSnapNPayCaches_();
    }
    return res;
  });
}

function adminSaveEmailDesign(payload) {
  const auth = requireAdmin_();
  const p = payload || {};
  const allowedLayouts = { MODERN_CARD: true, BANNER_HEADER: true, COMPACT_EXEC: true };
  const intEntries = {};
  ['email_header_color', 'email_button_color', 'email_accent_color', 'email_surface_color'].forEach(function(k) {
    if (p[k] !== undefined && String(p[k]).trim() !== '') {
      intEntries[k] = String(p[k]).trim().toUpperCase();
    }
  });
  if (p.email_layout_style !== undefined) {
    const ls = String(p.email_layout_style || '').trim().toUpperCase();
    intEntries.email_layout_style = allowedLayouts[ls] ? ls : 'MODERN_CARD';
  }
  if (p.email_show_logo !== undefined) {
    intEntries.email_show_logo = toBool_(p.email_show_logo) ? 'TRUE' : 'FALSE';
  }
  if (p.email_show_quick_links !== undefined) {
    intEntries.email_show_quick_links = toBool_(p.email_show_quick_links) ? 'TRUE' : 'FALSE';
  }
  if (p.email_logo_url !== undefined) {
    intEntries.email_logo_url = String(p.email_logo_url || '').trim();
  }
  if (p.email_footer_text !== undefined) {
    intEntries.email_footer_text = String(p.email_footer_text || '').trim();
  }
  const saved = saveConfigSectionsBatched_(auth, { integrations: intEntries });
  const rtFresh = getRuntimeSettings_(auth.spreadsheet, true);
  appendAudit_(
    'SYSTEM-EMAIL',
    auth.user.email,
    'EMAIL_DESIGN_UPDATED',
    '',
    rtFresh.integrations.email_layout_style || 'MODERN_CARD',
    'Updated email theme, logo & layout design',
    auth.spreadsheet
  );
  return {
    ok: true,
    integrations: rtFresh.integrations,
    previewHtml: adminPreviewEmailHtml('SUBMISSION_SYNCED')
  };
}

function adminPreviewEmailHtml(sampleMode, overrideDesignOpt) {
  const auth = requireAdmin_();
  const ss = auth.spreadsheet;
  const baseRt = auth.runtime;
  const rt = overrideDesignOpt
    ? Object.assign({}, baseRt, { integrations: Object.assign({}, baseRt.integrations, overrideDesignOpt) })
    : baseRt;
  const key = String(sampleMode || 'SUBMISSION_SYNCED').toUpperCase();
  const isFail = key === 'SUBMISSION_FAILED';
  const context = {
    appName: rt.app.appName,
    organizationName: rt.organization.organization_name,
    organizationShortName: rt.organization.organization_short_name,
    supportEmail: rt.organization.support_email,
    environment: rt.environment.environment,
    employeeName: auth.user.name || 'Employee Name',
    employeeEmail: auth.user.email,
    reimbursementId: isFail ? 'RNP-SAMPLE-ERR01' : 'RNP-SAMPLE-OK01',
    status: isFail ? 'FAILED_RETRYABLE' : 'SYNCED',
    amount: (rt.organization.currency_symbol || '₹') + '450.00',
    ocrAmount: isFail ? '' : (rt.organization.currency_symbol || '₹') + '450.00',
    difference: isFail ? 'N/A' : (rt.organization.currency_symbol || '₹') + '0.00',
    amountCheck: isFail ? 'PENDING' : 'MATCH',
    sheetName: auth.user.sheetName || 'Employee',
    targetRow: isFail ? '' : 5,
    billUrls: 'https://drive.google.com/open?id=SAMPLE_BILL',
    gpayUrl: 'https://drive.google.com/open?id=SAMPLE_ATTACHMENT',
    errorCode: isFail ? 'SNP-REGISTRY-ROW-DUPLICATE' : '',
    failedStage: isFail ? 'Save to Sheet' : '',
    howToFix: isFail ? 'Click Fix Automatically in My Submissions or Admin Entries & Audit.' : '',
    details: isFail
      ? 'Row 4 was already assigned to an earlier reimbursement. Retry will place this entry cleanly on Row 5.'
      : 'Recorded safely in Employee Sheet Row 5 with clickable bill and comment links.'
  };
  const links = buildEmailLinksContext_(auth.user, context, rt, ss);
  return buildBrandedNotificationHtml_(key, context, links, rt, { useInlineCid: false });
}

function adminSendTestEmail() {
  const auth = requireAdmin_();
  return sendTemplatedNotification_('NOTIFICATION_TEST', auth.user, {
    reimbursementId: 'TEST-' + Date.now(),
    status: 'TEST'
  }, auth.runtime, auth.spreadsheet);
}

function adminResolveNotes(options) {
  const auth = requireAdmin_();
  const opts = options || {};
  const count = withScriptLock_(function() {
    return typeof resolveNotesBulk_ === 'function'
      ? resolveNotesBulk_(opts, auth.user.email, auth.spreadsheet)
      : 0;
  }, 5000, { operation: 'adminResolveNotes' });
  if (count > 0 && typeof appendAudit_ === 'function') {
    appendAudit_(
      'SYSTEM-NOTES',
      auth.user.email,
      'NOTES_RESOLVED',
      'OPEN',
      'RESOLVED',
      'Resolved ' + count + ' issue(s) (' + String(opts.mode || 'SINGLE') + ')',
      auth.spreadsheet
    );
  }
  const notes = typeof listNotesRecords_ === 'function'
    ? listNotesRecords_({}, 1, 20, auth.spreadsheet)
    : null;
  return {
    ok: true,
    resolvedCount: count,
    notes: notes
  };
}

function columnNumberToLetter_(colNum) {
  let n = Math.max(1, Number(colNum) || 1);
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Ensures an installable weekly Saturday trigger exists for runWeeklySaturdayReimbursementSummary.
 */
function ensureWeeklySaturdayTrigger_() {
  if (typeof ScriptApp === 'undefined' || !ScriptApp || typeof ScriptApp.getProjectTriggers !== 'function') {
    return { ok: false, skipped: true, reason: 'ScriptApp unavailable' };
  }
  try {
    const existing = ScriptApp.getProjectTriggers() || [];
    for (let i = 0; i < existing.length; i++) {
      if (existing[i] && typeof existing[i].getHandlerFunction === 'function' &&
          existing[i].getHandlerFunction() === 'runWeeklySaturdayReimbursementSummary') {
        return { ok: true, existed: true };
      }
    }
    if (typeof ScriptApp.newTrigger === 'function' && ScriptApp.WeekDay && ScriptApp.WeekDay.SATURDAY) {
      ScriptApp.newTrigger('runWeeklySaturdayReimbursementSummary')
        .timeBased()
        .onWeekDay(ScriptApp.WeekDay.SATURDAY)
        .atHour(23)
        .inTimezone('Asia/Kolkata')
        .create();
      return { ok: true, created: true };
    }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
  return { ok: false, skipped: true };
}

/**
 * Automatic Saturday weekly sum:
 * For each active employee Sheet tab, sums any unclosed expenses added since the previous
 * "Raised on ..." row onto the next blank row as "Raised on dd/mm/yyyy" with =SUM(H...:H...)
 * in Total Expense Claim Amount (INR). Skips tabs with zero new expenses.
 */
function runWeeklySaturdayReimbursementSummary(options) {
  const opts = options || {};
  const ss = opts.spreadsheet || getMainSpreadsheet_();
  const rt = getRuntimeSettings_(ss);
  const tz = (rt.app && rt.app.timezone) || 'Asia/Kolkata';
  const nowDate = opts.now instanceof Date ? opts.now : new Date();
  const ymd = Utilities.formatDate(nowDate, tz, 'yyyy-MM-dd');
  const parts = ymd.split('-');
  const yyyy = Number(parts[0]);
  const mm = Number(parts[1]);
  const dd = Number(parts[2]);
  const utcDay = new Date(Date.UTC(yyyy, mm - 1, dd)).getUTCDay(); // 6 = Saturday

  if (utcDay !== 6 && !opts.forceRun) {
    return { ok: true, skipped: true, reason: 'Not Saturday (' + ymd + ')', labelDate: '' };
  }

  const ddmmyyyy = String(parts[2]).padStart(2, '0') + '/' + String(parts[1]).padStart(2, '0') + '/' + parts[0];
  const raisedLabel = 'Raised on ' + ddmmyyyy;
  const floorRow = Math.max(3, Number((rt.app && rt.app.minEmployeeDataRow) || 4));
  const users = typeof getAllUsers_ === 'function' ? getAllUsers_(ss, true) : [];
  const seenTabs = {};
  const results = [];

  return withScriptLock_(function() {
    users.forEach(function(u) {
      if (!u || !u.active || !u.sheetName) return;
      const tabKey = String(u.sheetName).trim().toLowerCase();
      if (seenTabs[tabKey]) return;
      seenTabs[tabKey] = true;

      const sheet = typeof findSheetByNameCompat_ === 'function'
        ? findSheetByNameCompat_(ss, u.sheetName)
        : ss.getSheetByName(u.sheetName);
      if (!sheet || sheet.getLastRow() < floorRow) {
        results.push({ sheetName: u.sheetName, action: 'SKIPPED_NO_EXPENSES' });
        return;
      }

      const headerInfo = normalizeHeaderMap_(sheet);
      const map = headerInfo.map;
      const primaryEnd = getPrimaryEndColumn_(map, headerInfo.row1Map, headerInfo.headerRow);
      const detailsCol = firstColumn_(map, ['expensedetails', 'details', 'description', 'particulars']) || 6;
      const amountCol = firstColumn_(map, ['amountinr', 'amount', 'enteredamount', 'expenseamount']) || 8;
      const totalClaimCol = firstColumn_(map, ['totalexpenseclaimamountinr', 'totalexpenseclaimamount', 'totalclaimamount', 'claimamount']) || 9;

      const lastRow = sheet.getLastRow();
      const rowCount = lastRow - floorRow + 1;
      const scanCols = Math.max(primaryEnd, detailsCol, amountCol, totalClaimCol);
      const rng = sheet.getRange(floorRow, 1, rowCount, scanCols);
      const values = rng.getValues();
      const formulas = typeof rng.getFormulas === 'function' ? rng.getFormulas() : [];

      let lastRaisedIdx = -1;
      let alreadyRaisedToday = false;
      let footerBoundaryIdx = values.length;

      for (let i = 0; i < values.length; i++) {
        const rVals = values[i] || [];
        const rFmls = formulas[i] || [];
        const detailStr = String(rVals[detailsCol - 1] || '').trim();
        const isRaised = /^\s*raised\s+on\b/i.test(detailStr) ||
          rVals.some(function(v) { return /^\s*raised\s+on\b/i.test(String(v || '')); });
        if (isRaised) {
          if (detailStr.toLowerCase() === raisedLabel.toLowerCase()) {
            alreadyRaisedToday = true;
          }
          lastRaisedIdx = i;
          continue;
        }
        const sumCheck = typeof detectSummaryRow === 'function' ? detectSummaryRow(rVals, rFmls, rt) : { isSummary: false };
        const footCheck = typeof detectFooterRow === 'function' ? detectFooterRow(rVals, rFmls, rt) : { isFooter: false };
        if (sumCheck.isSummary || footCheck.isFooter) {
          footerBoundaryIdx = i;
          break;
        }
      }

      if (alreadyRaisedToday) {
        results.push({ sheetName: sheet.getName(), action: 'SKIPPED_ALREADY_RAISED' });
        return;
      }

      const startIdx = lastRaisedIdx >= 0 ? lastRaisedIdx + 1 : 0;
      let firstExpenseRow = 0;
      let lastExpenseRow = 0;
      let expenseTotal = 0;

      for (let i = startIdx; i < footerBoundaryIdx; i++) {
        const rawAmt = values[i][amountCol - 1];
        const amt = typeof rawAmt === 'number'
          ? rawAmt
          : Number(String(rawAmt || '').replace(/[^0-9.\-]/g, ''));
        if (Number.isFinite(amt) && amt > 0) {
          const rNum = floorRow + i;
          if (!firstExpenseRow) firstExpenseRow = rNum;
          lastExpenseRow = rNum;
          expenseTotal += amt;
        }
      }

      if (!firstExpenseRow || expenseTotal <= 0) {
        results.push({ sheetName: sheet.getName(), action: 'SKIPPED_NO_EXPENSES' });
        return;
      }

      let targetRow = lastExpenseRow + 1;
      if (typeof findWritableTransactionRow_SAFE_ === 'function') {
        const occupiedMap = typeof getOccupiedRegistryRowsForSheet_ === 'function'
          ? getOccupiedRegistryRowsForSheet_(ss, sheet.getName())
          : {};
        const plan = findWritableTransactionRow_SAFE_(sheet, primaryEnd, floorRow, rt, occupiedMap);
        if (plan && plan.ok && plan.mode !== 'BLOCKED') {
          targetRow = plan.mode === 'INSERT_BEFORE' && typeof insertSafeTransactionRow === 'function'
            ? insertSafeTransactionRow(sheet, plan.row, plan.templateRow, primaryEnd)
            : Math.max(targetRow, plan.row);
        }
      }

      const amtLetter = columnNumberToLetter_(amountCol);
      const sumFormula = '=SUM(' + amtLetter + firstExpenseRow + ':' + amtLetter + lastExpenseRow + ')';
      const detailCell = sheet.getRange(targetRow, detailsCol);
      const totalCell = sheet.getRange(targetRow, totalClaimCol);
      detailCell.setValue(raisedLabel);
      totalCell.setFormula(sumFormula);
      const moneyFmtWeekly = ((rt.organization && rt.organization.currency_symbol) || '₹') + '#,##0.00';
      if (typeof totalCell.setNumberFormat === 'function') totalCell.setNumberFormat(moneyFmtWeekly);
      if (typeof detailCell.setFontWeight === 'function') detailCell.setFontWeight('bold');
      if (typeof totalCell.setFontWeight === 'function') totalCell.setFontWeight('bold');

      if (typeof appendAudit_ === 'function') {
        appendAudit_(
          'SYSTEM-WEEKLY',
          u.email || 'scheduler',
          'WEEKLY_SUMMARY_RAISED',
          '',
          raisedLabel,
          'Sheet=' + sheet.getName() + ' Row=' + targetRow + ' Formula=' + sumFormula + ' Total=' + expenseTotal,
          ss
        );
      }

      results.push({
        sheetName: sheet.getName(),
        action: 'RAISED',
        label: raisedLabel,
        targetRow: targetRow,
        firstExpenseRow: firstExpenseRow,
        lastExpenseRow: lastExpenseRow,
        formula: sumFormula,
        totalAmount: expenseTotal
      });
    });

    return {
      ok: true,
      date: ymd,
      label: raisedLabel,
      results: results
    };
  }, 8000, { operation: 'runWeeklySaturdayReimbursementSummary' });
}
