/**
 * SnapNPay - Concurrency Locking & Immutable Audit Log
 */

var SCRIPT_LOCK_DEPTH_ = 0;

function formatStructuredLockError_(operation, requestId, errDetail) {
  const payload = {
    errorCode: 'SNP-CONFIG-LOCK-TIMEOUT',
    requestId: requestId || ('REQ-' + Date.now().toString(36).toUpperCase()),
    timestamp: typeof nowIso_ === 'function' ? nowIso_() : new Date().toISOString(),
    operation: operation || 'withScriptLock_',
    retryable: true,
    what: 'Configuration or sheet write could not acquire the shared lock.',
    why: 'Another process was holding the shared lock (' + (errDetail || 'Lock timeout') + ').',
    impact: 'Your changes were not confirmed as saved.',
    howToFix: 'Wait briefly and retry.',
    canContinue: 'Yes, no change was reported as successful.'
  };
  const err = new Error('SNP-LOCK-TIMEOUT|' + JSON.stringify(payload));
  err.structured = payload;
  return err;
}

/**
 * Acquires ScriptLock with bounded retry/backoff for minimal critical write sections.
 * Never swallows lock failures or holds locks silently.
 */
function withScriptLock_(fn, timeoutMs, meta) {
  const lock = LockService.getScriptLock();
  const waitPerAttempt = Math.min(8000, Math.max(800, Number(timeoutMs || 6500)));
  const maxAttempts = meta && meta.maxAttempts ? Math.max(1, Number(meta.maxAttempts)) : 4;
  const bestEffort = Boolean(meta && meta.bestEffort);
  const reqId = (meta && meta.requestId) || ('LCK-' + Date.now().toString(36).toUpperCase());
  const opName = (meta && meta.operation) || 'withScriptLock_';

  if (SCRIPT_LOCK_DEPTH_ === 0) {
    let acquired = false;
    let lastErr = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (typeof lock.tryLock === 'function') {
          acquired = Boolean(lock.tryLock(waitPerAttempt));
        } else {
          lock.waitLock(waitPerAttempt);
          acquired = true;
        }
        if (acquired) break;
        lastErr = 'Lock busy on attempt ' + attempt + '/' + maxAttempts;
      } catch (e) {
        lastErr = e && e.message ? e.message : String(e);
        acquired = false;
      }
      if (attempt < maxAttempts && typeof Utilities !== 'undefined' && typeof Utilities.sleep === 'function') {
        Utilities.sleep(150 * attempt + Math.floor(Math.random() * 140));
      }
    }
    if (!acquired) {
      if (bestEffort) return null;
      throw formatStructuredLockError_(opName, reqId, lastErr);
    }
  }

  SCRIPT_LOCK_DEPTH_++;
  try {
    return fn();
  } finally {
    SCRIPT_LOCK_DEPTH_--;
    if (SCRIPT_LOCK_DEPTH_ === 0) {
      try {
        lock.releaseLock();
      } catch (ignore) {}
    }
  }
}

function appendAudit_(reimbursementId, actorEmail, action, oldStatus, newStatus, details, ss) {
  return withScriptLock_(function() {
    const spreadsheet = ss || getMainSpreadsheet_();
    const sh = spreadsheet.getSheetByName(SHEETS.AUDIT);
    if (!sh) throw new Error('Audit sheet missing.');

    const cfg = getConfig_();
    const lastCol = Math.max(AUDIT_HEADERS.length, sh.getLastColumn());
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    const hMap = buildHeaderIndexMap_(headers);

    const record = {
      timestamp: nowIso_(),
      reimbursementid: reimbursementId || '',
      actoremail: actorEmail || '',
      action: action || '',
      oldstatus: oldStatus || '',
      newstatus: newStatus || '',
      details: details || '',
      environment: cfg.environment || '',
      appversion: cfg.appVersion || ''
    };

    const row = new Array(lastCol).fill('');
    Object.keys(record).forEach(function(k) {
      const idx = hMap[k];
      if (idx !== undefined) row[idx] = record[k];
    });
    sh.appendRow(row);
  });
}
