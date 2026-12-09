/**
 * SnapNPay - System Notes, Performance Timings & Global Error Handler
 *
 * SnapNPay_Notes records structural repairs, missing tabs/formulas/dropdowns,
 * configuration warnings, and classified errors without exposing secrets.
 */

const NOTES_HEADERS = [
  'Timestamp',
  'Severity',
  'Category',
  'ReimbursementId',
  'EmployeeEmail',
  'SheetName',
  'SheetRow',
  'Operation',
  'ErrorCode',
  'Message',
  'Details',
  'Retryable',
  'Resolved',
  'ResolvedBy',
  'ResolvedAt',
  'IssueId',
  'IssueKey',
  'FirstSeen',
  'LastSeen',
  'OccurrenceCount',
  'Environment',
  'Field',
  'SuggestedFix',
  'Status',
  'RepairVersion'
];

const NOTE_SEVERITY = {
  INFO: 'INFO',
  WARNING: 'WARNING',
  ERROR: 'ERROR',
  CRITICAL: 'CRITICAL'
};

const NOTE_CATEGORY = {
  SHEET_MISSING: 'SHEET_MISSING',
  SHEET_CREATED: 'SHEET_CREATED',
  HEADER_REPAIRED: 'HEADER_REPAIRED',
  FORMULA_MISSING: 'FORMULA_MISSING',
  DROPDOWN_MISSING: 'DROPDOWN_MISSING',
  DRIVE_ERROR: 'DRIVE_ERROR',
  SHEET_ERROR: 'SHEET_ERROR',
  GMAIL_ERROR: 'GMAIL_ERROR',
  OCR_ERROR: 'OCR_ERROR',
  AUTH_ERROR: 'AUTH_ERROR',
  DUPLICATE_REQUEST: 'DUPLICATE_REQUEST',
  PERMISSION_ERROR: 'PERMISSION_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CONFIG_ERROR: 'CONFIG_ERROR',
  CONFIG_TEMPLATE_MISSING: 'CONFIG_TEMPLATE_MISSING',
  PERFORMANCE: 'PERFORMANCE',
  SYSTEM: 'SYSTEM'
};

function sanitizeLogText_(text) {
  return String(text || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:api[_-]?key|key|token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 1000);
}

function getOrCreateNotesSheet_(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  return ensureSheetWithHeaders_(spreadsheet, SHEETS.NOTES, NOTES_HEADERS);
}

function buildIssueKey_(entry) {
  if (entry && entry.issueKey) return String(entry.issueKey).trim();
  const e = entry || {};
  const env = String(e.environment || (typeof getConfig_ === 'function' ? getConfig_().environment : 'DEV') || 'DEV').toUpperCase();
  const sheet = String(e.sheetName || 'GLOBAL').trim();
  const cat = String(e.category || 'SYSTEM').toUpperCase();
  const base = String(e.field || e.operation || e.errorCode || 'GENERAL').trim();
  const idSuffix = (!e.field && e.reimbursementId) ? (':' + String(e.reimbursementId).trim()) : '';
  return [env, sheet, cat, base + idSuffix].join('|');
}

function appendNote_(entry, ss) {
  try {
    const res = withScriptLock_(function() {
      const spreadsheet = ss || getMainSpreadsheet_();
      const sh = getOrCreateNotesSheet_(spreadsheet);
      if (!sh) return false;

      const lastCol = Math.max(NOTES_HEADERS.length, sh.getLastColumn());
      const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
      const hMap = buildHeaderIndexMap_(headers);
      const now = nowIso_();
      const env = String((entry && entry.environment) || (typeof getConfig_ === 'function' ? getConfig_().environment : 'DEV') || 'DEV').toUpperCase();
      const issueKey = buildIssueKey_(entry);
      const isResolved = entry && entry.resolved !== undefined ? Boolean(entry.resolved) : false;
      const status = String((entry && entry.status) || (isResolved ? 'RESOLVED' : 'OPEN')).toUpperCase();

      // Deduplicate open/unresolved issues by deterministic IssueKey
      if (!isResolved && status !== 'RESOLVED' && sh.getLastRow() >= 2) {
        const existing = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
        const kIdx = hMap['issuekey'];
        const rIdx = hMap['resolved'];
        const sIdx = hMap['status'];
        const lIdx = hMap['lastseen'];
        const tIdx = hMap['timestamp'];
        const cIdx = hMap['occurrencecount'];
        if (kIdx !== undefined) {
          for (let i = existing.length - 1; i >= 0; i--) {
            const rowVals = existing[i];
            const rowKey = String(rowVals[kIdx] || '').trim();
            const rowResolved = rIdx !== undefined ? toBool_(rowVals[rIdx]) : false;
            const rowStatus = sIdx !== undefined ? String(rowVals[sIdx] || '').toUpperCase() : '';
            if (rowKey === issueKey && !rowResolved && rowStatus !== 'RESOLVED') {
              const targetRow = i + 2;
              const prevCount = cIdx !== undefined && !isNaN(Number(rowVals[cIdx])) && Number(rowVals[cIdx]) > 0 ? Number(rowVals[cIdx]) : 1;
              if (tIdx !== undefined) rowVals[tIdx] = now;
              if (lIdx !== undefined) rowVals[lIdx] = now;
              if (cIdx !== undefined) rowVals[cIdx] = prevCount + 1;
              sh.getRange(targetRow, 1, 1, lastCol).setValues([rowVals]);
              return true;
            }
          }
        }
      }

      const record = {
        timestamp: now,
        severity: String((entry && entry.severity) || NOTE_SEVERITY.INFO).toUpperCase(),
        category: String((entry && entry.category) || NOTE_CATEGORY.SYSTEM).toUpperCase(),
        reimbursementid: String((entry && entry.reimbursementId) || ''),
        employeeemail: String((entry && entry.employeeEmail) || ''),
        sheetname: String((entry && entry.sheetName) || ''),
        sheetrow: entry && entry.sheetRow ? entry.sheetRow : '',
        operation: String((entry && entry.operation) || ''),
        errorcode: String((entry && entry.errorCode) || ''),
        message: sanitizeLogText_(entry && entry.message),
        details: sanitizeLogText_(entry && entry.details),
        retryable: entry && entry.retryable !== undefined ? Boolean(entry.retryable) : false,
        resolved: isResolved,
        resolvedby: String((entry && entry.resolvedBy) || ''),
        resolvedat: String((entry && entry.resolvedAt) || (isResolved ? now : '')),
        issueid: String((entry && entry.issueId) || ('ISS-' + Date.now().toString(36).toUpperCase())),
        issuekey: issueKey,
        firstseen: now,
        lastseen: now,
        occurrencecount: 1,
        environment: env,
        field: String((entry && entry.field) || ''),
        suggestedfix: sanitizeLogText_(entry && entry.suggestedFix),
        status: status,
        repairversion: String((entry && entry.repairVersion) || '')
      };

      const row = new Array(lastCol).fill('');
      Object.keys(record).forEach(function(k) {
        const idx = hMap[k];
        if (idx !== undefined) row[idx] = record[k];
      });
      sh.appendRow(row);
      return true;
    }, 1200, { operation: 'appendNote', maxAttempts: 1, bestEffort: true });
    return res === null ? false : res;
  } catch (ignore) {
    return false;
  }
}

function resolveNotesByIssueKey_(issueKey, resolvedBy, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.NOTES);
  if (!sh || sh.getLastRow() < 2) return 0;
  const lastCol = Math.max(NOTES_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const kIdx = hMap['issuekey'];
  if (kIdx === undefined) return 0;

  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const now = nowIso_();
  let updated = 0;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][kIdx] || '').trim() === issueKey && !toBool_(rows[i][hMap['resolved']])) {
      const rNum = i + 2;
      if (hMap['resolved'] !== undefined) sh.getRange(rNum, hMap['resolved'] + 1).setValue(true);
      if (hMap['status'] !== undefined) sh.getRange(rNum, hMap['status'] + 1).setValue('RESOLVED');
      if (hMap['resolvedat'] !== undefined) sh.getRange(rNum, hMap['resolvedat'] + 1).setValue(now);
      if (hMap['resolvedby'] !== undefined) sh.getRange(rNum, hMap['resolvedby'] + 1).setValue(resolvedBy || 'system');
      updated++;
    }
  }
  return updated;
}

function resolveNotesBulk_(options, resolvedBy, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.NOTES);
  if (!sh || sh.getLastRow() < 2) return 0;

  const opts = options || {};
  const mode = String(opts.mode || 'SINGLE').toUpperCase();
  const targetRowNum = Number(opts.rowNumber || 0);
  const targetIssueKey = String(opts.issueKey || '').trim();

  const lastCol = Math.max(NOTES_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const rIdx = hMap['resolved'];
  const sIdx = hMap['status'];
  const sevIdx = hMap['severity'];
  const kIdx = hMap['issuekey'];
  const raIdx = hMap['resolvedat'];
  const rbIdx = hMap['resolvedby'];

  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const now = nowIso_();
  let updated = 0;

  for (let i = 0; i < rows.length; i++) {
    const rNum = i + 2;
    const row = rows[i];
    const isResolved = rIdx !== undefined ? toBool_(row[rIdx]) : false;
    const curStatus = sIdx !== undefined ? String(row[sIdx] || '').toUpperCase() : '';
    if (isResolved || curStatus === 'RESOLVED') continue;

    const sev = sevIdx !== undefined ? String(row[sevIdx] || 'INFO').toUpperCase() : 'INFO';
    const rowKey = kIdx !== undefined ? String(row[kIdx] || '').trim() : '';

    let shouldResolve = false;
    if (mode === 'ALL') {
      shouldResolve = true;
    } else if (mode === 'WARNINGS') {
      shouldResolve = sev !== 'CRITICAL' && sev !== 'ERROR';
    } else if (targetRowNum && rNum === targetRowNum) {
      shouldResolve = true;
    } else if (targetIssueKey && rowKey === targetIssueKey) {
      shouldResolve = true;
    }

    if (shouldResolve) {
      if (rIdx !== undefined) row[rIdx] = true;
      if (sIdx !== undefined) row[sIdx] = 'RESOLVED';
      if (raIdx !== undefined) row[raIdx] = now;
      if (rbIdx !== undefined) row[rbIdx] = resolvedBy || 'admin';
      updated++;
    }
  }

  if (updated > 0) {
    sh.getRange(2, 1, rows.length, lastCol).setValues(rows);
  }
  return updated;
}

function resolveNotesBySheetCategory_(sheetName, categories, resolvedBy, ss) {
  const targetSheet = String(sheetName || '').trim().toLowerCase();
  const cats = (categories || []).map(function(c) { return String(c || '').trim().toUpperCase(); }).filter(Boolean);
  if (!targetSheet || !cats.length) return 0;
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.NOTES);
  if (!sh || sh.getLastRow() < 2) return 0;

  const lastCol = Math.max(NOTES_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const rIdx = hMap['resolved'];
  const sIdx = hMap['status'];
  const catIdx = hMap['category'];
  const shIdx = hMap['sheetname'];
  const raIdx = hMap['resolvedat'];
  const rbIdx = hMap['resolvedby'];
  if (catIdx === undefined || shIdx === undefined) return 0;

  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const now = nowIso_();
  let count = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const isResolved = rIdx !== undefined ? toBool_(row[rIdx]) : false;
    const curStatus = sIdx !== undefined ? String(row[sIdx] || '').toUpperCase() : '';
    if (isResolved || curStatus === 'RESOLVED') continue;
    const rowSheet = String(row[shIdx] || '').trim().toLowerCase();
    const rowCat = String(row[catIdx] || '').trim().toUpperCase();
    if (rowSheet === targetSheet && cats.indexOf(rowCat) !== -1) {
      if (rIdx !== undefined) row[rIdx] = true;
      if (sIdx !== undefined) row[sIdx] = 'RESOLVED';
      if (raIdx !== undefined) row[raIdx] = now;
      if (rbIdx !== undefined) row[rbIdx] = resolvedBy || 'admin';
      count++;
    }
  }
  if (count > 0) sh.getRange(2, 1, rows.length, lastCol).setValues(rows);
  return count;
}

function listNotesRecords_(filters, page, pageSize, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.NOTES);
  if (!sh || sh.getLastRow() < 2) {
    return {
      items: [],
      total: 0,
      page: 1,
      pageSize: pageSize || 25,
      totalPages: 1,
      summary: { critical: 0, errors: 0, warnings: 0, open: 0, resolved: 0 }
    };
  }

  const lastCol = Math.max(NOTES_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const get = function(row, name) {
    const idx = hMap[normalizeHeader_(name)];
    return idx !== undefined ? row[idx] : '';
  };

  const f = filters || {};
  const sevFilter = String(f.severity || '').trim().toUpperCase();
  const catFilter = String(f.category || '').trim().toUpperCase();
  const statusFilter = String(f.status || '').trim().toUpperCase();
  const q = String(f.query || '').trim().toLowerCase();

  const summary = { critical: 0, errors: 0, warnings: 0, open: 0, resolved: 0 };
  const matched = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const resolved = toBool_(get(r, 'Resolved'));
    const status = String(get(r, 'Status') || (resolved ? 'RESOLVED' : 'OPEN')).toUpperCase();
    const severity = String(get(r, 'Severity') || 'INFO').toUpperCase();

    if (status === 'RESOLVED' || resolved) summary.resolved++;
    else {
      summary.open++;
      if (severity === 'CRITICAL') summary.critical++;
      else if (severity === 'ERROR') summary.errors++;
      else if (severity === 'WARNING') summary.warnings++;
    }

    const rec = {
      rowNumber: i + 2,
      timestamp: (get(r, 'Timestamp') instanceof Date) ? get(r, 'Timestamp').toISOString() : String(get(r, 'Timestamp') || ''),
      severity: severity,
      category: String(get(r, 'Category') || ''),
      reimbursementId: String(get(r, 'ReimbursementId') || ''),
      employeeEmail: String(get(r, 'EmployeeEmail') || ''),
      sheetName: String(get(r, 'SheetName') || ''),
      sheetRow: get(r, 'SheetRow'),
      operation: String(get(r, 'Operation') || ''),
      errorCode: String(get(r, 'ErrorCode') || ''),
      message: String(get(r, 'Message') || ''),
      details: String(get(r, 'Details') || ''),
      retryable: toBool_(get(r, 'Retryable')),
      resolved: resolved,
      resolvedBy: String(get(r, 'ResolvedBy') || ''),
      resolvedAt: String(get(r, 'ResolvedAt') || ''),
      issueId: String(get(r, 'IssueId') || ('ISS-' + (i + 2))),
      issueKey: String(get(r, 'IssueKey') || ''),
      firstSeen: String(get(r, 'FirstSeen') || get(r, 'Timestamp') || ''),
      lastSeen: String(get(r, 'LastSeen') || get(r, 'Timestamp') || ''),
      occurrenceCount: Number(get(r, 'OccurrenceCount')) || 1,
      environment: String(get(r, 'Environment') || ''),
      field: String(get(r, 'Field') || ''),
      suggestedFix: String(get(r, 'SuggestedFix') || ''),
      status: status
    };
    if (sevFilter && rec.severity !== sevFilter) continue;
    if (catFilter && rec.category.toUpperCase() !== catFilter) continue;
    if (statusFilter && rec.status !== statusFilter) continue;
    if (q) {
      const hay = [rec.reimbursementId, rec.employeeEmail, rec.sheetName, rec.category, rec.message, rec.details, rec.errorCode, rec.issueKey].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) continue;
    }
    matched.push(rec);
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
    totalPages: totalPages,
    summary: summary
  };
}

function classifyError_(error, context) {
  const msg = String(error && error.message ? error.message : (error || 'Unknown error'));
  const lower = msg.toLowerCase();
  const op = String((context && context.operation) || '').toLowerCase();

  if (lower.indexOf('only official work email') !== -1 || lower.indexOf('not authorized') !== -1 || lower.indexOf('inactive') !== -1 || lower.indexOf('administrator authorization') !== -1) {
    return { category: NOTE_CATEGORY.AUTH_ERROR, code: 'SNP-AUTH-001', retryable: false, userMessage: msg };
  }
  if (lower.indexOf('required') !== -1 || lower.indexOf('invalid') !== -1 || lower.indexOf('exceeds') !== -1 || lower.indexOf('unsupported file') !== -1) {
    return { category: NOTE_CATEGORY.VALIDATION_ERROR, code: 'SNP-VALID-001', retryable: false, userMessage: msg };
  }
  if (lower.indexOf('drive') !== -1 || lower.indexOf('folder') !== -1 || op.indexOf('drive') !== -1) {
    return {
      category: NOTE_CATEGORY.DRIVE_ERROR,
      code: 'SNP-DRIVE-001',
      retryable: true,
      userMessage: 'SnapNPay could not upload your bill to Google Drive right now. Please retry.'
    };
  }
  if (lower.indexOf('mail') !== -1 || lower.indexOf('email') !== -1 || op.indexOf('mail') !== -1) {
    return {
      category: NOTE_CATEGORY.GMAIL_ERROR,
      code: 'SNP-MAIL-001',
      retryable: true,
      userMessage: 'Your reimbursement was saved, but the confirmation email could not be sent.'
    };
  }
  if (lower.indexOf('ocr') !== -1 || op.indexOf('ocr') !== -1) {
    return {
      category: NOTE_CATEGORY.OCR_ERROR,
      code: 'SNP-OCR-001',
      retryable: true,
      userMessage: 'Automated bill reading is temporarily unavailable. Your entry will be reviewed manually.'
    };
  }
  if (lower.indexOf('template') !== -1 || lower.indexOf('configured') !== -1) {
    return {
      category: NOTE_CATEGORY.CONFIG_ERROR,
      code: 'SNP-CFG-001',
      retryable: false,
      userMessage: 'Portal configuration needs administrator attention. Please contact your finance admin.'
    };
  }
  if (lower.indexOf('sheet') !== -1 || lower.indexOf('getrange') !== -1 || lower.indexOf('tab') !== -1 || lower.indexOf('safe_write_blocked') !== -1 || op.indexOf('sheet') !== -1) {
    return {
      category: NOTE_CATEGORY.SHEET_ERROR,
      code: 'SNP-SHEET-001',
      retryable: lower.indexOf('safe_write_blocked') === -1,
      userMessage: 'SnapNPay could not save this reimbursement.'
    };
  }
  return {
    category: NOTE_CATEGORY.SYSTEM,
    code: 'SNP-SYS-001',
    retryable: true,
    userMessage: 'SnapNPay encountered a temporary issue. Please retry.'
  };
}

/**
 * Global Error Handler:
 * 1. Classifies error & generates ErrorCode
 * 2. Logs to SnapNPay_Notes and SnapNPay_Audit (never exposing secrets)
 * 3. Preserves reimbursementId and clientRequestId
 * 4. Returns a safe user-facing message
 */
function handleError(error, context) {
  const ctx = context || {};
  const info = classifyError_(error, ctx);
  const reimbursementId = String(ctx.reimbursementId || '');
  const clientRequestId = String(ctx.clientRequestId || '');
  const idSuffix = reimbursementId ? ' Your submission ID is ' + reimbursementId + '.' : '';
  const safeUserMessage = info.userMessage + (info.retryable && reimbursementId ? idSuffix + ' Please retry.' : idSuffix);
  const technicalMessage = sanitizeLogText_(error && error.message ? error.message : String(error));

  appendNote_({
    severity: info.retryable ? NOTE_SEVERITY.ERROR : NOTE_SEVERITY.WARNING,
    category: info.category,
    reimbursementId: reimbursementId,
    employeeEmail: ctx.employeeEmail || '',
    sheetName: ctx.sheetName || '',
    sheetRow: ctx.sheetRow || '',
    operation: ctx.operation || 'unknown',
    errorCode: info.code,
    message: safeUserMessage,
    details: (clientRequestId ? 'clientRequestId=' + clientRequestId + ' | ' : '') + technicalMessage,
    retryable: info.retryable,
    resolved: false
  }, ctx.ss);

  if (typeof appendAudit_ === 'function' && ctx.ss && ctx.ss.getSheetByName && ctx.ss.getSheetByName(SHEETS.AUDIT)) {
    try {
      appendAudit_(
        reimbursementId || 'SYSTEM-ERR',
        ctx.employeeEmail || 'system',
        info.code,
        ctx.oldStatus || '',
        ctx.newStatus || (info.retryable ? 'FAILED_RETRYABLE' : 'FAILED'),
        technicalMessage,
        ctx.ss
      );
    } catch (ignore) {}
  }

  return {
    ok: false,
    errorCode: info.code,
    category: info.category,
    retryable: info.retryable,
    reimbursementId: reimbursementId,
    clientRequestId: clientRequestId,
    userMessage: safeUserMessage,
    technicalMessage: technicalMessage
  };
}

function writeSnapNPayNote(entry, ss) {
  return appendNote_(entry, ss);
}

function recordPerfTiming_(operation, startMs, userEmail, status, details, ss) {
  const endMs = Date.now();
  const durationMs = Math.max(0, endMs - Number(startMs || endMs));
  if (durationMs >= 10000 && ss) {
    const secLabel = (durationMs / 1000).toFixed(1) + 's';
    appendNote_({
      severity: NOTE_SEVERITY.INFO,
      category: NOTE_CATEGORY.PERFORMANCE,
      employeeEmail: userEmail || '',
      operation: operation,
      errorCode: 'SLOW_OPERATION',
      message: operation + ' took ' + secLabel + ' (' + durationMs + ' ms)',
      details: details || ('status=' + (status || 'OK')),
      retryable: false,
      resolved: true
    }, ss);
  }
  return {
    operation: operation,
    startTime: startMs,
    endTime: endMs,
    durationMs: durationMs,
    user: userEmail || '',
    status: status || 'OK'
  };
}
