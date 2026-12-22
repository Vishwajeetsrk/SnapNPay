/**
 * SnapNPay - Workbook Compatibility & Registry Service
 *
 * GOLD RULES:
 * - G05: Never overwrite existing employee records.
 * - G06: Blank-row verification checks full primary-table width and avoids subtotal/summary blocks.
 * - G07: Header-driven mapping; never assume fixed column letters.
 * - G08: Never write finance-owned fields or formulas.
 * - G09: Never append metadata outside primary table blindly; keep metadata in SnapNPay_Registry.
 */

const PRIMARY_END_CANDIDATES = [
  'difference',
  'total claimed amount',
  'total expense claim',
  'advance (inr)',
  'advance amount (inr)',
  'claimed / reimbursed amount (inr)',
  'claimed amount (inr)',
  'project/admin'
];

function normalizeHeaderMap_(sheet) {
  const lastColumn = Math.max(1, sheet.getLastColumn());
  const headerRows = sheet.getRange(1, 1, 2, lastColumn).getValues();
  const row1 = headerRows[0] || [];
  const row2 = headerRows[1] || [];

  const map = {};
  const row1Map = {};
  row2.forEach(function(value, idx) {
    const key = normalizeHeader_(value);
    if (key && map[key] === undefined) map[key] = idx + 1;
  });
  row1.forEach(function(value, idx) {
    const key = normalizeHeader_(value);
    if (key && row1Map[key] === undefined) row1Map[key] = idx + 1;
  });

  return { map: map, row1Map: row1Map, headerRow: row2, row1: row1 };
}

function firstColumn_(map, aliases) {
  for (let i = 0; i < aliases.length; i++) {
    const idx = map[normalizeHeader_(aliases[i])];
    if (idx) return idx;
  }
  return null;
}

function getPrimaryEndColumn_(headerMap, row1Map, headerRow) {
  let max = 0;
  PRIMARY_END_CANDIDATES.forEach(function(alias) {
    const norm = normalizeHeader_(alias);
    if (headerMap[norm]) {
      max = Math.max(max, headerMap[norm]);
    } else if (row1Map && row1Map[norm]) {
      // Handle summary-header layout where N1:P1 holds headers and N2:P2 holds summary formulas.
      const colIdx = row1Map[norm];
      const r2Val = headerRow ? headerRow[colIdx - 1] : '';
      if (r2Val === '' || r2Val === null || typeof r2Val === 'number') {
        max = Math.max(max, colIdx);
      }
    }
  });
  return max || 15;
}

function findNextBlankPrimaryRow_(sheet, primaryEndColumn, minDataRow) {
  const floorRow = Math.max(3, Number(minDataRow || 4));
  const lastRow = Math.max(sheet.getLastRow(), 2);
  if (lastRow < floorRow) return floorRow;

  const rowCount = lastRow - floorRow + 1;
  const range = sheet.getRange(floorRow, 1, rowCount, primaryEndColumn);
  const values = range.getValues();
  const formulas = typeof range.getFormulas === 'function' ? range.getFormulas() : null;

  // Scan bottom-up so historical "Raised on ..." subtotal blocks and pre-filled gap rows
  // (e.g. rows 4-8 or rows 253-291) are never written above.
  for (let i = values.length - 1; i >= 0; i--) {
    const row = values[i];
    const fRow = formulas ? formulas[i] : null;
    const occupied = row.some(function(v, colIdx) {
      const f = fRow ? fRow[colIdx] : '';
      return (v !== '' && v !== null && v !== undefined) || (f !== '' && f !== null && f !== undefined);
    });
    if (occupied) {
      return floorRow + i + 1;
    }
  }
  return floorRow;
}

function extractAllowedValidationValues_(dv) {
  if (!dv || typeof dv.getCriteriaType !== 'function') return null;
  const type = String(dv.getCriteriaType());
  const args = typeof dv.getCriteriaValues === 'function' ? dv.getCriteriaValues() : [];

  if (type === 'VALUE_IN_LIST' && Array.isArray(args[0])) {
    return args[0].map(function(v) { return String(v); });
  }
  if (type === 'VALUE_IN_RANGE' && args[0] && typeof args[0].getValues === 'function') {
    const matrix = args[0].getValues();
    const flat = [];
    matrix.forEach(function(r) {
      r.forEach(function(v) {
        if (v !== '' && v !== null && v !== undefined) flat.push(String(v));
      });
    });
    return flat;
  }
  return null;
}

function resolveValidationValue_(dv, value, fieldName) {
  const allowed = extractAllowedValidationValues_(dv);
  if (!allowed || !allowed.length) return value;

  const targetStr = String(value);
  if (allowed.indexOf(targetStr) !== -1) return value;

  const trimmedTarget = targetStr.trim().toLowerCase();
  for (let i = 0; i < allowed.length; i++) {
    if (allowed[i].trim().toLowerCase() === trimmedTarget) {
      return allowed[i];
    }
  }

  // Prefix compatibility (e.g. "CAP" -> "CAP (all direct & indirect CAP expenses)")
  const prefixMatches = [];
  for (let p = 0; p < allowed.length; p++) {
    if (allowed[p].trim().toLowerCase().indexOf(trimmedTarget + ' (') === 0) {
      prefixMatches.push(allowed[p]);
    }
  }
  if (prefixMatches.length === 1) {
    return prefixMatches[0];
  }

  // Legacy travel label compatibility (e.g. "Intercity" -> "Intercity Travel" when sheet DV enforces legacy label).
  if (fieldName === 'Type of Expense') {
    const legacyCandidate = (trimmedTarget + ' travel');
    for (let j = 0; j < allowed.length; j++) {
      if (allowed[j].trim().toLowerCase() === legacyCandidate) {
        return allowed[j];
      }
    }
  }
  return value;
}

function resolveCellCompatibleValue_(range, value, fieldName) {
  if (typeof range.getDataValidation !== 'function') return value;
  return resolveValidationValue_(range.getDataValidation(), value, fieldName);
}

function writeBillsCell_(cell, billUrls) {
  const urls = (billUrls || [])
    .map(function(u) { return String(u || '').trim(); })
    .filter(Boolean);
  if (!urls.length) return;

  const labels = urls.length === 1
    ? ['Bill']
    : urls.map(function(_, idx) { return 'Bill ' + (idx + 1); });
  const joined = labels.join('\n');

  const clearValidationSafe_ = function() {
    if (typeof cell.clearDataValidation === 'function') {
      try { cell.clearDataValidation(); } catch (ignore) {}
    }
    if (typeof cell.clearDataValidations === 'function') {
      try { cell.clearDataValidations(); } catch (ignore) {}
    }
  };

  if (typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.newRichTextValue === 'function') {
    const builder = SpreadsheetApp.newRichTextValue().setText(joined);
    let offset = 0;
    labels.forEach(function(lbl, idx) {
      const start = joined.indexOf(lbl, offset);
      const url = urls[idx];
      if (start >= 0 && /^https?:\/\//i.test(url)) {
        builder.setLinkUrl(start, start + lbl.length, url);
        offset = start + lbl.length;
      } else if (start >= 0) {
        offset = start + lbl.length;
      }
    });
    const built = builder.build();
    try {
      cell.setRichTextValue(built);
    } catch (e) {
      if (/data validation/i.test(String(e && e.message || e))) {
        clearValidationSafe_();
        cell.setRichTextValue(built);
      } else {
        throw e;
      }
    }
  } else {
    cell.setValue(urls.join('\n'));
  }
}

function findSheetByNameCompat_(ss, targetName) {
  const raw = String(targetName || '');
  if (!raw.trim()) return null;
  const exact = ss.getSheetByName(raw);
  if (exact) return exact;

  const trimmedLower = raw.trim().toLowerCase();
  if (typeof ss.getSheets === 'function') {
    const sheets = ss.getSheets();
    for (let i = 0; i < sheets.length; i++) {
      if (String(sheets[i].getName() || '').trim().toLowerCase() === trimmedLower) {
        return sheets[i];
      }
    }
  }
  return null;
}

function getOccupiedRegistryRowsForSheet_(ss, sheetName, preloadedRegistry) {
  const occupied = {};
  const target = String(sheetName || '').trim().toLowerCase();
  if (!target) return occupied;

  let hMap;
  let rows;
  if (preloadedRegistry && preloadedRegistry.hMap && Array.isArray(preloadedRegistry.values)) {
    hMap = preloadedRegistry.hMap;
    rows = preloadedRegistry.values;
  } else {
    const regSh = ss && typeof ss.getSheetByName === 'function' ? ss.getSheetByName(SHEETS.REGISTRY) : null;
    if (!regSh || regSh.getLastRow() < 2) return occupied;
    const reg = getRegistrySheetAndHeaders_(ss);
    hMap = reg.hMap;
    rows = reg.sheet.getRange(2, 1, reg.sheet.getLastRow() - 1, reg.lastCol).getValues();
  }

  const sheetIdx = hMap['sheetname'] !== undefined ? hMap['sheetname'] : 4;
  const rowIdx = hMap['targetrow'] !== undefined ? hMap['targetrow'] : 31;
  const idIdx = hMap['reimbursementid'] !== undefined ? hMap['reimbursementid'] : 0;
  const statusIdx = hMap['status'] !== undefined ? hMap['status'] : 23;

  rows.forEach(function(r) {
    const recSheet = String(r[sheetIdx] || '').trim().toLowerCase();
    const recStatus = String(r[statusIdx] || '').trim().toUpperCase();
    if (recStatus === 'DELETED_BY_ADMIN' || recStatus === 'DUPLICATE_REMOVED') return;
    const recRow = Number(r[rowIdx]);
    const recId = String(r[idIdx] || '').trim();
    if (recSheet === target && Number.isInteger(recRow) && recRow > 0 && recId) {
      occupied[recRow] = recId;
    }
  });
  return occupied;
}

function validateRegistryRowUniqueness(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const regSh = spreadsheet.getSheetByName(SHEETS.REGISTRY);
  if (!regSh || regSh.getLastRow() < 2) {
    return { ok: true, duplicates: [] };
  }
  const lastCol = Math.max(REGISTRY_HEADERS.length, regSh.getLastColumn());
  const rows = regSh.getRange(2, 1, regSh.getLastRow() - 1, lastCol).getValues();
  const map = {};
  rows.forEach(function(r) {
    const id = String(r[0] || '').trim();
    const email = String(r[2] || '').trim().toLowerCase();
    const sheetName = String(r[4] || '').trim();
    const targetRow = Number(r[31]);
    if (!id || !sheetName || !Number.isInteger(targetRow) || targetRow <= 0) return;
    const key = sheetName.toLowerCase() + '||' + targetRow;
    if (!map[key]) {
      map[key] = { sheetName: sheetName, sheetRow: targetRow, records: [] };
    }
    map[key].records.push({ reimbursementId: id, email: email, status: String(r[23] || '') });
  });

  const duplicates = Object.keys(map)
    .map(function(k) { return map[k]; })
    .filter(function(entry) { return entry.records.length > 1; });

  if (!duplicates.length) return { ok: true, duplicates: [] };
  return {
    ok: false,
    errorCode: 'SNP-REGISTRY-ROW-DUPLICATE',
    severity: 'CRITICAL',
    message: 'Two reimbursement records point to the same spreadsheet row.',
    duplicates: duplicates
  };
}

function validateDataIntegrity_(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const rowCheck = validateRegistryRowUniqueness(spreadsheet);
  const regSh = spreadsheet.getSheetByName(SHEETS.REGISTRY);
  const anomalies = [];
  if (!regSh || regSh.getLastRow() < 2) {
    return { ok: rowCheck.ok, rowCheck: rowCheck, anomalies: anomalies };
  }
  const lastCol = Math.max(REGISTRY_HEADERS.length, regSh.getLastColumn());
  const rows = regSh.getRange(2, 1, regSh.getLastRow() - 1, lastCol).getValues();
  const seenIds = {};
  const seenReqIds = {};
  rows.forEach(function(r, idx) {
    const id = String(r[0] || '').trim();
    const reqId = String(r[1] || '').trim();
    const sheetName = String(r[4] || '').trim();
    const driveId = String(r[5] || '').trim();
    const status = String(r[23] || '').trim().toUpperCase();
    const targetRow = Number(r[31]);
    if (id) {
      if (seenIds[id]) anomalies.push({ type: 'DUPLICATE_REIMBURSEMENT_ID', id: id, row: idx + 2 });
      seenIds[id] = true;
    }
    if (reqId) {
      if (seenReqIds[reqId]) anomalies.push({ type: 'DUPLICATE_CLIENT_REQUEST_ID', clientRequestId: reqId, row: idx + 2 });
      seenReqIds[reqId] = true;
    }
    if ((status === 'SYNCED' || status === 'SYNCED_NOTIFICATION_FAILED') && (!sheetName || !targetRow || !driveId)) {
      anomalies.push({ type: 'ORPHANED_SYNCED_RECORD', id: id, status: status, sheetName: sheetName, targetRow: targetRow, driveId: driveId });
    }
  });
  return {
    ok: rowCheck.ok && anomalies.length === 0,
    rowCheck: rowCheck,
    anomalies: anomalies
  };
}

function extractRichTextLinkUrls_(cell) {
  if (!cell || typeof cell.getRichTextValue !== 'function') return [];
  const rtv = cell.getRichTextValue();
  if (!rtv) return [];
  const urls = [];
  const wholeUrl = typeof rtv.getLinkUrl === 'function' ? String(rtv.getLinkUrl() || '').trim() : '';
  if (wholeUrl) urls.push(wholeUrl);
  if (typeof rtv.getRuns === 'function') {
    const runs = rtv.getRuns() || [];
    runs.forEach(function(run) {
      const u = run && typeof run.getLinkUrl === 'function' ? String(run.getLinkUrl() || '').trim() : '';
      if (u && urls.indexOf(u) === -1) urls.push(u);
    });
  }
  return urls;
}

function isSheetRowBlank_(sheet, rowNum, colCount) {
  if (!sheet || rowNum < 1) return false;
  const cols = Math.max(1, colCount || 15);
  const rng = sheet.getRange(rowNum, 1, 1, cols);
  const vals = rng.getValues()[0] || [];
  const fmls = typeof rng.getFormulas === 'function' ? (rng.getFormulas()[0] || []) : [];
  const notes = typeof rng.getNotes === 'function' ? (rng.getNotes()[0] || []) : [];
  for (let i = 0; i < cols; i++) {
    const v = vals[i];
    const f = fmls[i];
    const n = notes[i];
    if (f && String(f).trim() !== '') return false;
    if (n && String(n).trim() !== '') return false;
    if (v !== '' && v !== null && v !== undefined && String(v).trim() !== '') return false;
  }
  return true;
}

function findWritableTransactionRow_SAFE_(sheet, primaryEnd, minDataRow, rt, occupiedMap) {
  const plan = findWritableTransactionRow(sheet, primaryEnd, minDataRow, rt);
  if (!plan.ok || plan.mode === 'BLOCKED') return plan;
  if (plan.mode === 'USE_BLANK' || plan.mode === 'APPEND') {
    const lastCol = typeof sheet.getLastColumn === 'function' ? sheet.getLastColumn() : primaryEnd;
    const checkCols = Math.max(primaryEnd || 15, Math.min(20, lastCol || 15));
    let candidate = plan.row;
    const hasOccupiedAtOrAbove = Object.keys(occupiedMap || {}).some(function(k) {
      return Number(k) >= candidate;
    });
    const needsScan = hasOccupiedAtOrAbove || candidate <= sheet.getLastRow() || checkCols > primaryEnd;
    if (needsScan) {
      let guard = 0;
      while (guard < 500) {
        const regOccupied = Boolean(occupiedMap && occupiedMap[candidate]);
        const beyondSheetEnd = candidate > sheet.getLastRow();
        const rowFilled = beyondSheetEnd ? false : !isSheetRowBlank_(sheet, candidate, checkCols);
        if (!regOccupied && !rowFilled) break;
        candidate++;
        guard++;
      }
    }
    if (plan.summaryRow && candidate >= plan.summaryRow) {
      return Object.assign({}, plan, {
        mode: 'INSERT_BEFORE',
        row: plan.summaryRow
      });
    }
    return Object.assign({}, plan, { row: candidate });
  }
  return plan;
}

/**
 * Splits a legacy Comments value that still carries the machine tag into the
 * employee-facing comment and the system block that belongs in the note.
 */
function splitLegacySystemComment_(text) {
  const raw = String(text || '');
  const marker = raw.indexOf('[SnapNPay ');
  if (marker < 0) return { user: raw.trim(), system: '' };
  return {
    user: raw.slice(0, marker).trim(),
    system: raw.slice(marker).trim()
  };
}

/**
 * Human-readable cell note for an employee sheet row. Keeps the Comments
 * column clean for the employee while preserving every machine/system detail
 * (amount check, OCR, links, errors) in the note.
 */
function buildEmployeeRowNote_(details) {
  const d = details || {};
  const lines = [
    '[SnapNPay ' + String(d.reimbursementId || '') + ']',
    'Amount Check: ' + String(d.statusLabel || 'PENDING'),
    'Entered: ' + String(d.enteredLabel || ''),
    String(d.billFilePart || 'Bill File: None'),
    String(d.ocrDetailPart || 'OCR Amount: N/A')
  ];
  const result = d.amountResult || {};
  if (result.reason) lines.push('OCR Reason: ' + result.reason);
  if (result.provider) lines.push('OCR Provider: ' + result.provider);
  if (result.errorDetail) lines.push('Error: ' + result.errorDetail);
  if (d.gpayUrl) lines.push('Payment Proof: ' + String(d.gpayUrl));
  if (d.commentUrl) lines.push('Comment Photo: ' + String(d.commentUrl));
  lines.push('Updated: ' + nowIso_());
  return lines.join('\n');
}

/**
 * One-time cleanup for rows written before comments and notes were separated.
 * Moves any legacy "[SnapNPay ...]" system text out of Comments and into the
 * cell note, leaving only the employee-facing comment visible.
 */
function migrateEmployeeSheetCommentsToNotes(options) {
  const opts = options || {};
  const ss = opts.spreadsheet || getMainSpreadsheet_();
  const systemSheetNames = {};
  Object.keys(SHEETS || {}).forEach(function(key) {
    systemSheetNames[String(SHEETS[key] || '').trim().toLowerCase()] = true;
  });
  const targetSheet = String(opts.sheetName || '').trim().toLowerCase();
  const dryRun = opts.dryRun === true;
  const result = {
    ok: true,
    dryRun: dryRun,
    sheetsScanned: 0,
    rowsScanned: 0,
    rowsMigrated: 0,
    details: []
  };

  ss.getSheets().forEach(function(sh) {
    const sheetName = sh.getName();
    const lower = sheetName.toLowerCase();
    if (systemSheetNames[lower]) return;
    if (targetSheet && lower !== targetSheet) return;

    const headerInfo = normalizeHeaderMap_(sh);
    const commentsCol = firstColumn_(headerInfo.map, ['Comments']);
    if (!commentsCol) return;
    const lastRow = sh.getLastRow();
    if (lastRow < 2) return;

    result.sheetsScanned++;
    const range = sh.getRange(2, commentsCol, lastRow - 1, 1);
    const values = range.getValues();
    const notes = typeof range.getNotes === 'function' ? range.getNotes() : [];
    for (let i = 0; i < values.length; i++) {
      const original = String(values[i][0] || '');
      if (original.indexOf('[SnapNPay ') === -1) continue;

      result.rowsScanned++;
      const split = splitLegacySystemComment_(original);
      const existingNote = notes && notes[i] ? String(notes[i][0] || '').trim() : '';
      const nextNote = existingNote && existingNote.indexOf(split.system) !== -1
        ? existingNote
        : (split.system + (existingNote ? '\n\n' + existingNote : ''));

      if (result.details.length < 25) {
        result.details.push({
          sheetName: sheetName,
          row: i + 2,
          userComment: split.user,
          note: nextNote
        });
      }
      if (!dryRun) {
        const cell = sh.getRange(i + 2, commentsCol);
        cell.setNote(nextNote);
        cell.setValue(split.user);
      }
      result.rowsMigrated++;
    }
  });

  return result;
}

function appendToEmployeeSheet_(user, payload, reimbursementId, billUrls, amountResult, gpayUrl, runtime, ss, optionsOpt) {
  const opts = optionsOpt || {};
  const spreadsheet = ss || getMainSpreadsheet_();
  const rt = runtime || getRuntimeSettings_(spreadsheet);
  let cleanSheetName = String(user.sheetName || '').trim();
  if (!cleanSheetName || new RegExp('Dec 2026|2026|GMT|Standard Time|\\d{4}-\\d{2}-\\d{2}', 'i').test(cleanSheetName)) {
    cleanSheetName = user.name || (user.email ? user.email.split('@')[0] : 'Employee');
  }
  let sheet = findSheetByNameCompat_(spreadsheet, cleanSheetName);
  if (!sheet && typeof ensureEmployeeTabReady_ === 'function') {
    const userForTab = {};
    Object.keys(user || {}).forEach(function(k) { userForTab[k] = user[k]; });
    userForTab.sheetName = cleanSheetName;
    sheet = ensureEmployeeTabReady_(userForTab, rt, spreadsheet).sheet;
  }
  if (!sheet) throw new Error('[SNP-SHEET-001] Mapped employee sheet "' + cleanSheetName + '" does not exist.');

  if (typeof classifySheet_ === 'function') {
    const tplMeta = typeof detectTemplateSheet_ === 'function' ? detectTemplateSheet_(spreadsheet, rt) : null;
    const activeSet = {};
    activeSet[String(user.sheetName || '').trim().toLowerCase()] = true;
    const cls = classifySheet_(sheet, tplMeta, activeSet, rt);
    if (cls === 'CLOSED_ARCHIVE' || cls === 'NON_REIMBURSEMENT') {
      throw new Error('Target sheet "' + sheet.getName() + '" is classified as ' + cls + ' and cannot receive new reimbursements.');
    }
  }

  const headerInfo = normalizeHeaderMap_(sheet);
  const map = headerInfo.map;
  const primaryEnd = getPrimaryEndColumn_(map, headerInfo.row1Map, headerInfo.headerRow);
  const occupiedMap = opts.occupiedMap || getOccupiedRegistryRowsForSheet_(spreadsheet, sheet.getName());
  let targetRow;
  if (typeof findWritableTransactionRow === 'function') {
    const plan = findWritableTransactionRow_SAFE_(sheet, primaryEnd, rt.app.minEmployeeDataRow, rt, occupiedMap);
    if (!plan.ok || plan.mode === 'BLOCKED') {
      throw new Error(plan.errorCode + ': ' + (plan.reason || 'Potential existing finance/summary row detected.'));
    }
    if (occupiedMap[plan.row]) {
      throw new Error('SNP-REGISTRY-ROW-DUPLICATE: Row ' + plan.row + ' is already assigned to ' + occupiedMap[plan.row] + '.');
    }
    targetRow = plan.mode === 'INSERT_BEFORE'
      ? insertSafeTransactionRow(sheet, plan.row, plan.templateRow, primaryEnd)
      : plan.row;
  } else {
    targetRow = findNextBlankPrimaryRow_(sheet, primaryEnd, rt.app.minEmployeeDataRow);
    if (occupiedMap[targetRow]) {
      throw new Error('SNP-REGISTRY-ROW-DUPLICATE: Row ' + targetRow + ' is already assigned to ' + occupiedMap[targetRow] + '.');
    }
  }

  const rowRangeForDv = sheet.getRange(targetRow, 1, 1, Math.max(1, primaryEnd));
  const rowValidations = typeof rowRangeForDv.getDataValidations === 'function'
    ? (rowRangeForDv.getDataValidations()[0] || [])
    : [];

  const write = function(aliases, value, fieldLabel) {
    const col = firstColumn_(map, aliases);
    if (!col || value === undefined || value === null || value === '') return;
    const range = sheet.getRange(targetRow, col);
    const dv = rowValidations[col - 1] !== undefined ? rowValidations[col - 1] : null;
    const compatible = dv
      ? resolveValidationValue_(dv, value, fieldLabel || aliases[0])
      : value;
    if (dv) {
      const allowed = extractAllowedValidationValues_(dv);
      const isOutdatedStrictRule =
        allowed &&
        allowed.indexOf(String(compatible)) === -1 &&
        (typeof dv.getAllowInvalid !== 'function' || !dv.getAllowInvalid());
      if (isOutdatedStrictRule) {
        if (typeof range.clearDataValidation === 'function') {
          try {
            range.clearDataValidation();
          } catch (ignore) {}
        }
        if (typeof range.clearDataValidations === 'function') {
          try {
            range.clearDataValidations();
          } catch (ignore) {}
        }
      }
    }
    try {
      range.setValue(compatible);
    } catch (setErr) {
      const setMsg = setErr && setErr.message ? String(setErr.message) : String(setErr);
      if (/data validation/i.test(setMsg)) {
        if (typeof range.clearDataValidation === 'function') {
          try {
            range.clearDataValidation();
          } catch (ignore) {}
        }
        if (typeof range.clearDataValidations === 'function') {
          try {
            range.clearDataValidations();
          } catch (ignore) {}
        }
        range.setValue(compatible);
      } else {
        throw setErr;
      }
    }
  };

  const sanitizeSheetText = function(val) {
    const s = String(val || '').trim();
    return /^[=+\-@\t\r]/.test(s) ? ("'" + s) : s;
  };
  const expenseDate = payload.parsedDate || parseLocalDate_(payload.date);
  write(['Date', 'Date of Expense'], expenseDate);
  const writtenDateCol = firstColumn_(map, ['Date', 'Date of Expense']);
  if (writtenDateCol && typeof sheet.getRange(targetRow, writtenDateCol).setNumberFormat === 'function') {
    try { sheet.getRange(targetRow, writtenDateCol).setNumberFormat('MMM d, yyyy'); } catch (ignoreFmt) {}
  }
  write(['Type of Expense'], payload.expenseType, 'Type of Expense');
  write(['Location'], payload.location, 'Location');
  if (payload.cciName) write(['CCI Name'], payload.cciName, 'CCI Name');
  if (payload.modeOfTransport) write(['Mode of Transport'], payload.modeOfTransport, 'Mode of Transport');
  write(['Expense Details'], sanitizeSheetText(payload.expenseDetails));

  const billsCol = firstColumn_(map, ['Bills']);
  if (billsCol) {
    writeBillsCell_(sheet.getRange(targetRow, billsCol), billUrls);
  }

  write(['Amount (INR)'], payload.amount);
  const safeUserDefaultProj = user && user.defaultProject && !/^https?:\/\//i.test(String(user.defaultProject))
    ? String(user.defaultProject).trim()
    : '';
  const finalProjectAdmin = String(payload.projectAdmin || safeUserDefaultProj || '').trim();
  if (finalProjectAdmin) write(['Project/Admin'], finalProjectAdmin, 'Project/Admin');
  if (firstColumn_(map, ['Name'])) write(['Name'], user.name);

  const symbol = rt.organization.currency_symbol || '₹';
  const statusLabel = amountResult && amountResult.status ? amountResult.status : 'PENDING';
  const attachedBillsCount = (billUrls || []).filter(Boolean).length;
  const billFilePart = attachedBillsCount > 0
    ? 'Bill File: ' + (attachedBillsCount === 1 ? 'Attached' : attachedBillsCount + ' attached')
    : 'Bill File: None';

  const ocrAmountLabel = formatOptionalMoney_(amountResult && amountResult.billAmount, symbol, '');
  const reason = amountResult && amountResult.reason ? amountResult.reason : '';
  const provider = amountResult && amountResult.provider ? amountResult.provider : '';
  const effectiveOcrMode = rt && rt.app && rt.app.ocrMode ? rt.app.ocrMode : '';

  let ocrDetailPart = '';
  if (ocrAmountLabel) {
    const diffLabel = formatOptionalMoney_(amountResult && amountResult.difference, symbol, '');
    ocrDetailPart = 'OCR Bill: ' + ocrAmountLabel + (diffLabel ? ' | Diff: ' + diffLabel : '');
  } else if (reason === 'OCR_DISABLED' || provider === 'OFF' || (!reason && effectiveOcrMode === 'OFF')) {
    ocrDetailPart = 'OCR Amount: Disabled';
  } else if (reason === 'MANUAL_MODE' || provider === 'MANUAL' || (!reason && effectiveOcrMode === 'MANUAL')) {
    ocrDetailPart = 'OCR Amount: Manual Review';
  } else {
    ocrDetailPart = 'OCR Amount: Unreadable (Manual Review)';
  }

  const commentsCol = firstColumn_(map, ['Comments']);
  const rawCommentText = sanitizeSheetText(String(payload.comments || '').replace(/\r\n/g, '\n'));
  const commentUrl = String(payload.commentUrl || '').trim();
  const userComment = rawCommentText || (commentUrl ? 'Comment Photo Attached' : '');
  const noteText = buildEmployeeRowNote_({
    reimbursementId: reimbursementId,
    statusLabel: statusLabel,
    enteredLabel: formatMoney_(payload.amount, symbol),
    billFilePart: billFilePart,
    ocrDetailPart: ocrDetailPart,
    gpayUrl: gpayUrl,
    commentUrl: commentUrl,
    amountResult: amountResult
  });
  const noteCol = commentsCol || firstColumn_(map, ['Amount (INR)']);
  const noteCell = noteCol ? sheet.getRange(targetRow, noteCol) : null;
  if (noteCell) noteCell.setNote(noteText);
  if (commentsCol) {
    const commentsCell = sheet.getRange(targetRow, commentsCol);
    const clearCommentValidation_ = function() {
      if (typeof commentsCell.clearDataValidation === 'function') {
        try { commentsCell.clearDataValidation(); } catch (ignore) {}
      }
      if (typeof commentsCell.clearDataValidations === 'function') {
        try { commentsCell.clearDataValidations(); } catch (ignore) {}
      }
    };
    const writeCommentsVal_ = function() {
      if (commentUrl && /^https?:\/\//i.test(commentUrl) && typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.newRichTextValue === 'function') {
        const rtv = SpreadsheetApp.newRichTextValue().setText(userComment).setLinkUrl(0, userComment.length, commentUrl).build();
        commentsCell.setRichTextValue(rtv);
      } else {
        if (userComment && typeof commentsCell.setNumberFormat === 'function') {
          try { commentsCell.setNumberFormat('@'); } catch (ignore) {}
        }
        commentsCell.setValue(userComment);
      }
    };
    try {
      writeCommentsVal_();
    } catch (cmtErr) {
      if (/data validation/i.test(String(cmtErr && cmtErr.message || cmtErr))) {
        clearCommentValidation_();
        writeCommentsVal_();
      } else {
        throw cmtErr;
      }
    }
  }

  // Direct getRange().getValues() read-back below flushes written cells on this sheet without blocking on full-workbook recalculation.
  const amtCol = firstColumn_(map, ['Amount (INR)']);
  const verifyWidth = Math.max(1, primaryEnd);
  const writtenRow = sheet.getRange(targetRow, 1, 1, verifyWidth).getValues()[0];
  const writtenNote = noteCell && typeof noteCell.getNote === 'function'
    ? String(noteCell.getNote() || '')
    : '';
  if (noteCell && writtenNote.indexOf(reimbursementId) === -1) {
    if (typeof appendNote_ === 'function') {
      appendNote_({
        severity: 'CRITICAL',
        category: 'SHEET_ERROR',
        reimbursementId: reimbursementId,
        employeeEmail: user.email,
        sheetName: sheet.getName(),
        sheetRow: targetRow,
        operation: 'SHEET_WRITE_VERIFICATION_FAILED',
        errorCode: 'SNP-SHEET-VERIFY-001',
        message: 'Read-back verification failed: ReimbursementId missing from the row note.',
        suggestedFix: 'Inspect employee sheet row ' + targetRow + ' and SnapNPay_Registry.'
      }, spreadsheet);
    }
    throw new Error('SNP-SHEET-VERIFY-001: SHEET_WRITE_VERIFICATION_FAILED');
  }
  const stripLeadingEscapeQuote = function(val) {
    return String(val === undefined || val === null ? '' : val).replace(/\r\n/g, '\n').trim().replace(/^'/, '');
  };
  if (commentsCol && stripLeadingEscapeQuote(writtenRow[commentsCol - 1]).toLowerCase() !== stripLeadingEscapeQuote(userComment).toLowerCase()) {
    if (typeof appendNote_ === 'function') {
      appendNote_({
        severity: 'CRITICAL',
        category: 'SHEET_ERROR',
        reimbursementId: reimbursementId,
        employeeEmail: user.email,
        sheetName: sheet.getName(),
        sheetRow: targetRow,
        operation: 'SHEET_WRITE_VERIFICATION_FAILED',
        errorCode: 'SNP-SHEET-VERIFY-001',
        message: 'Read-back verification failed: Employee comment mismatch on written row.',
        suggestedFix: 'Inspect employee sheet row ' + targetRow + ' and SnapNPay_Registry.'
      }, spreadsheet);
    }
    throw new Error('SNP-SHEET-VERIFY-001: SHEET_COMMENT_VERIFICATION_FAILED');
  }
  if (amtCol && Math.abs(Number(writtenRow[amtCol - 1]) - Number(payload.amount)) > 0.01) {
    if (typeof appendNote_ === 'function') {
      appendNote_({
        severity: 'CRITICAL',
        category: 'SHEET_ERROR',
        reimbursementId: reimbursementId,
        employeeEmail: user.email,
        sheetName: sheet.getName(),
        sheetRow: targetRow,
        operation: 'SHEET_WRITE_VERIFICATION_FAILED',
        errorCode: 'SNP-SHEET-VERIFY-001',
        message: 'Read-back verification failed: Amount mismatch on written row.',
        suggestedFix: 'Inspect employee sheet row ' + targetRow + ' and SnapNPay_Registry.'
      }, spreadsheet);
    }
    throw new Error('SNP-SHEET-VERIFY-001: SHEET_WRITE_VERIFICATION_FAILED');
  }

  if (billsCol && (billUrls || []).filter(Boolean).length > 0) {
    const billsCell = sheet.getRange(targetRow, billsCol);
    const writtenBillVal = String(writtenRow[billsCol - 1] || '');
    const billRichUrls = extractRichTextLinkUrls_(billsCell);
    if (!writtenBillVal && billRichUrls.length === 0) {
      throw new Error('SNP-SHEET-VERIFY-001: SHEET_BILLS_LINK_VERIFICATION_FAILED');
    }
  }

  if (gpayUrl && writtenNote.indexOf(gpayUrl) === -1) {
    throw new Error('SNP-SHEET-VERIFY-001: SHEET_COMMENT_ATTACHMENT_LINK_FAILED');
  }

  return targetRow;
}

function getRegistrySheetAndHeaders_(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.REGISTRY);
  if (!sh) throw new Error('SnapNPay_Registry sheet missing.');
  const lastCol = Math.max(REGISTRY_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  return { sheet: sh, lastCol: lastCol, headers: headers, hMap: hMap };
}

function rowToRegistryRecord_(row, hMap, rowNumber) {
  const get = function(headerName) {
    const idx = hMap[normalizeHeader_(headerName)];
    return idx !== undefined ? row[idx] : '';
  };
  return {
    rowNumber: rowNumber,
    reimbursementId: String(get('ReimbursementId') || ''),
    clientRequestId: String(get('ClientRequestId') || ''),
    email: normalizeEmail_(get('Email')),
    name: String(get('Name') || ''),
    sheetName: String(get('SheetName') || ''),
    driveFileId: String(get('DriveFileId') || ''),
    driveUrl: String(get('DriveURL') || ''),
    gpayFileId: String(get('GPayFileId') || ''),
    gpayUrl: String(get('GPayURL') || ''),
    commentFileId: String(get('CommentFileId') || ''),
    commentUrl: String(get('CommentURL') || ''),
    expenseDate: get('ExpenseDate'),
    expenseType: String(get('ExpenseType') || ''),
    location: String(get('Location') || ''),
    cciName: String(get('CCIName') || ''),
    modeOfTransport: String(get('ModeOfTransport') || ''),
    expenseDetails: String(get('ExpenseDetails') || ''),
    projectAdmin: String(get('ProjectAdmin') || ''),
    enteredAmount: get('EnteredAmount') === '' ? 0 : Number(get('EnteredAmount')),
    ocrAmount: get('OCRAmount') === '' ? null : Number(get('OCRAmount')),
    difference: get('Difference') === '' ? null : Number(get('Difference')),
    amountCheck: String(get('AmountCheck') || ''),
    ocrProvider: String(get('OCRProvider') || ''),
    ocrConfidence: get('OCRConfidence') === '' ? null : Number(get('OCRConfidence')),
    comments: String(get('Comments') || ''),
    status: String(get('Status') || ''),
    errorCode: String(get('ErrorCode') || ''),
    errorMessage: String(get('ErrorMessage') || ''),
    createdAt: (get('CreatedAt') instanceof Date) ? get('CreatedAt').toISOString() : get('CreatedAt'),
    updatedAt: (get('UpdatedAt') instanceof Date) ? get('UpdatedAt').toISOString() : get('UpdatedAt'),
    appVersion: String(get('AppVersion') || ''),
    configVersion: String(get('ConfigVersion') || ''),
    environment: String(get('Environment') || ''),
    targetRow: get('TargetRow') === '' ? '' : Number(get('TargetRow')),
    retryCount: get('RetryCount') === '' ? 0 : Number(get('RetryCount'))
  };
}

function buildRegistryRowArray_(record, lastCol, hMap) {
  const fieldPairs = {
    ReimbursementId: record.reimbursementId || '',
    ClientRequestId: record.clientRequestId || '',
    Email: record.email || '',
    Name: record.name || '',
    SheetName: record.sheetName || '',
    DriveFileId: record.driveFileId || '',
    DriveURL: record.driveUrl || '',
    GPayFileId: record.gpayFileId || '',
    GPayURL: record.gpayUrl || '',
    CommentFileId: record.commentFileId || '',
    CommentURL: record.commentUrl || '',
    ExpenseDate: record.expenseDate || '',
    ExpenseType: record.expenseType || '',
    Location: record.location || '',
    CCIName: record.cciName || '',
    ModeOfTransport: record.modeOfTransport || '',
    ExpenseDetails: record.expenseDetails || '',
    ProjectAdmin: record.projectAdmin || '',
    EnteredAmount: record.enteredAmount === undefined ? '' : record.enteredAmount,
    OCRAmount: record.ocrAmount === null || record.ocrAmount === undefined ? '' : record.ocrAmount,
    Difference: record.difference === null || record.difference === undefined ? '' : record.difference,
    AmountCheck: record.amountCheck || '',
    OCRProvider: record.ocrProvider || '',
    OCRConfidence: record.ocrConfidence === null || record.ocrConfidence === undefined ? '' : record.ocrConfidence,
    Comments: record.comments || '',
    Status: record.status || '',
    ErrorCode: record.errorCode || '',
    ErrorMessage: record.errorMessage || '',
    CreatedAt: record.createdAt || nowIso_(),
    UpdatedAt: record.updatedAt || nowIso_(),
    AppVersion: record.appVersion || '',
    ConfigVersion: record.configVersion || '',
    Environment: record.environment || '',
    TargetRow: record.targetRow || '',
    RetryCount: record.retryCount === undefined ? 0 : record.retryCount
  };

  const row = new Array(lastCol).fill('');
  Object.keys(fieldPairs).forEach(function(colName) {
    const idx = hMap[normalizeHeader_(colName)];
    if (idx !== undefined) row[idx] = fieldPairs[colName];
  });
  return row;
}

function findRegistryRecord_(predicate, ss) {
  const reg = getRegistrySheetAndHeaders_(ss);
  if (reg.sheet.getLastRow() < 2) return null;
  const values = reg.sheet.getRange(2, 1, reg.sheet.getLastRow() - 1, reg.lastCol).getValues();
  for (let i = 0; i < values.length; i++) {
    const rec = rowToRegistryRecord_(values[i], reg.hMap, i + 2);
    if (predicate(rec)) return rec;
  }
  return null;
}

function findRegistryByClientRequestId_(clientRequestId, ss) {
  const target = String(clientRequestId || '').trim();
  if (!target) return null;
  return findRegistryRecord_(function(rec) {
    return rec.clientRequestId === target;
  }, ss);
}

function findRegistryById_(reimbursementId, ss) {
  const target = String(reimbursementId || '').trim();
  if (!target) return null;
  return findRegistryRecord_(function(rec) {
    return rec.reimbursementId === target;
  }, ss);
}

function listRegistryRecords_(filterFn, limit, ss) {
  const reg = getRegistrySheetAndHeaders_(ss);
  if (reg.sheet.getLastRow() < 2) return [];
  const values = reg.sheet.getRange(2, 1, reg.sheet.getLastRow() - 1, reg.lastCol).getValues();
  const out = [];
  for (let i = values.length - 1; i >= 0; i--) {
    const rec = rowToRegistryRecord_(values[i], reg.hMap, i + 2);
    if (!filterFn || filterFn(rec)) {
      out.push(rec);
      if (limit && out.length >= limit) break;
    }
  }
  return out;
}

function registerSubmissionIfNew_(record, ss) {
  return withScriptLock_(function() {
    ensureSheetWithHeaders_(ss || getMainSpreadsheet_(), SHEETS.REGISTRY, REGISTRY_HEADERS);
    const existing = findRegistryByClientRequestId_(record.clientRequestId, ss);
    if (existing) {
      return {
        duplicate: true,
        record: existing,
        row: existing.rowNumber,
        reimbursementId: existing.reimbursementId,
        status: existing.status
      };
    }

    const reg = getRegistrySheetAndHeaders_(ss);
    const rowArr = buildRegistryRowArray_(record, reg.lastCol, reg.hMap);
    reg.sheet.appendRow(rowArr);
    const rowNumber = reg.sheet.getLastRow();
    return {
      duplicate: false,
      row: rowNumber,
      reimbursementId: record.reimbursementId,
      status: record.status
    };
  });
}

function updateRegistryById_(reimbursementId, patch, ss) {
  return withScriptLock_(function() {
    const reg = getRegistrySheetAndHeaders_(ss);
    const found = findRegistryById_(reimbursementId, ss);
    if (!found) throw new Error('Reimbursement ID not found for registry update: ' + reimbursementId);

    const rowRange = reg.sheet.getRange(found.rowNumber, 1, 1, reg.lastCol);
    const rowValues = rowRange.getValues()[0].slice();

    Object.keys(patch || {}).forEach(function(key) {
      const idx = reg.hMap[normalizeHeader_(key)];
      if (idx !== undefined) {
        rowValues[idx] = patch[key];
      }
    });
    const updatedIdx = reg.hMap['updatedat'];
    if (updatedIdx !== undefined) {
      rowValues[updatedIdx] = nowIso_();
    }
    rowRange.setValues([rowValues]);
    return found.rowNumber;
  });
}

function extractSnapNPayIdFromRowValues_(vals) {
  const arr = vals || [];
  for (let i = 0; i < arr.length; i++) {
    const s = String(arr[i] || '');
    const m = s.match(/\[SnapNPay\s+(RNP-[A-Z0-9-]+)\]/i);
    if (m && m[1]) return m[1].toUpperCase();
  }
  return '';
}

function inspectEmployeeSheetRowOwner_(ss, sheetName, targetRow, cacheOpt) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const cleanName = String(sheetName || '').trim();
  const rowNum = Number(targetRow || 0);
  if (!cleanName || !Number.isInteger(rowNum) || rowNum <= 0) {
    return { sheetExists: false, rowEmpty: true, embeddedId: '', amount: null };
  }
  const cacheKey = cleanName.toLowerCase();
  let sheetData = cacheOpt && cacheOpt[cacheKey] ? cacheOpt[cacheKey] : null;
  if (!sheetData) {
    const sh = findSheetByNameCompat_(spreadsheet, cleanName);
    if (!sh) {
      sheetData = { exists: false };
    } else {
      const headerInfo = normalizeHeaderMap_(sh);
      const primaryEnd = getPrimaryEndColumn_(headerInfo.map, headerInfo.row1Map, headerInfo.headerRow);
      const lastRow = sh.getLastRow();
      const commentsCol = firstColumn_(headerInfo.map, ['Comments']);
      const amtCol = firstColumn_(headerInfo.map, ['Amount (INR)']);
      const values = lastRow >= 1 ? sh.getRange(1, 1, lastRow, Math.max(1, primaryEnd)).getValues() : [];
      sheetData = {
        exists: true,
        lastRow: lastRow,
        primaryEnd: primaryEnd,
        commentsCol: commentsCol,
        amtCol: amtCol,
        noteCol: commentsCol || amtCol,
        sheet: sh,
        values: values
      };
    }
    if (cacheOpt) cacheOpt[cacheKey] = sheetData;
  }

  if (!sheetData.exists) {
    return { sheetExists: false, rowEmpty: true, embeddedId: '', amount: null };
  }
  if (rowNum > sheetData.lastRow || !sheetData.values[rowNum - 1]) {
    return { sheetExists: true, rowEmpty: true, embeddedId: '', amount: null };
  }

  const rVals = sheetData.values[rowNum - 1];
  const rowEmpty = !rVals.some(function(v) { return String(v === undefined || v === null ? '' : v).trim() !== ''; });
  let embeddedId = extractSnapNPayIdFromRowValues_(rVals);
  if (!embeddedId && sheetData.noteCol && sheetData.sheet) {
    const noteCell = sheetData.sheet.getRange(rowNum, sheetData.noteCol);
    const note = noteCell && typeof noteCell.getNote === 'function' ? String(noteCell.getNote() || '') : '';
    embeddedId = extractSnapNPayIdFromRowValues_([note]);
  }
  const amt = sheetData.amtCol && rVals[sheetData.amtCol - 1] !== '' && rVals[sheetData.amtCol - 1] !== undefined
    ? Number(rVals[sheetData.amtCol - 1])
    : null;
  return {
    sheetExists: true,
    rowEmpty: rowEmpty,
    embeddedId: embeddedId,
    amount: isNaN(amt) ? null : amt
  };
}

function verifyRegistryAgainstSheets(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const regSh = spreadsheet.getSheetByName(SHEETS.REGISTRY);
  if (!regSh || regSh.getLastRow() < 2) {
    return { ok: true, duplicates: [], missingInSheet: [], orphanMap: {}, checkedSyncedCount: 0 };
  }
  const reg = getRegistrySheetAndHeaders_(spreadsheet);
  const rows = regSh.getRange(2, 1, regSh.getLastRow() - 1, reg.lastCol).getValues();
  const records = rows.map(function(r, idx) { return rowToRegistryRecord_(r, reg.hMap, idx + 2); })
    .filter(function(rec) { return Boolean(rec.reimbursementId); });

  const sheetCache = {};
  const bySlot = {};
  const syncedWithRow = [];

  records.forEach(function(rec) {
    const rNum = Number(rec.targetRow || 0);
    if (!rec.sheetName || !Number.isInteger(rNum) || rNum <= 0) return;
    const key = rec.sheetName.trim().toLowerCase() + '||' + rNum;
    if (!bySlot[key]) bySlot[key] = { sheetName: rec.sheetName, sheetRow: rNum, records: [] };
    bySlot[key].records.push(rec);
    const st = String(rec.status || '').toUpperCase();
    if (st === 'SYNCED' || st === 'SYNCED_NOTIFICATION_FAILED') {
      syncedWithRow.push(rec);
    }
  });

  const duplicates = [];
  const orphanMap = {};
  Object.keys(bySlot).forEach(function(key) {
    const slot = bySlot[key];
    if (slot.records.length < 2) return;
    const inspection = inspectEmployeeSheetRowOwner_(spreadsheet, slot.sheetName, slot.sheetRow, sheetCache);
    let keeper = null;
    if (inspection.embeddedId) {
      keeper = slot.records.find(function(r) { return r.reimbursementId.toUpperCase() === inspection.embeddedId; }) || null;
    }
    if (!keeper && !inspection.rowEmpty) {
      keeper = slot.records.find(function(r) {
        return inspection.amount !== null && Math.abs(Number(r.enteredAmount || 0) - inspection.amount) < 0.01;
      }) || slot.records[0];
    }
    const displaced = slot.records.filter(function(r) { return !keeper || r.reimbursementId !== keeper.reimbursementId; });
    displaced.forEach(function(r) {
      orphanMap[r.reimbursementId] = {
        reimbursementId: r.reimbursementId,
        sheetName: slot.sheetName,
        sheetRow: slot.sheetRow,
        reason: inspection.rowEmpty
          ? ('Row ' + slot.sheetRow + ' is empty on Excel sheet "' + slot.sheetName + '".')
          : ('Row ' + slot.sheetRow + ' on Excel sheet "' + slot.sheetName + '" holds ' + (keeper ? keeper.reimbursementId : 'another entry') + ', not ' + r.reimbursementId + '.'),
        keeperId: keeper ? keeper.reimbursementId : ''
      };
    });
    duplicates.push({
      sheetName: slot.sheetName,
      sheetRow: slot.sheetRow,
      keeperId: keeper ? keeper.reimbursementId : '',
      excelEmbeddedId: inspection.embeddedId || '',
      rowEmpty: inspection.rowEmpty,
      displacedIds: displaced.map(function(r) { return r.reimbursementId; }),
      records: slot.records.map(function(r) {
        return {
          reimbursementId: r.reimbursementId,
          email: r.email,
          amount: r.enteredAmount,
          status: r.status,
          inExcel: Boolean(keeper && keeper.reimbursementId === r.reimbursementId && !inspection.rowEmpty)
        };
      })
    });
  });

  const missingInSheet = [];
  syncedWithRow.forEach(function(rec) {
    if (orphanMap[rec.reimbursementId]) return;
    const inspection = inspectEmployeeSheetRowOwner_(spreadsheet, rec.sheetName, rec.targetRow, sheetCache);
    if (!inspection.sheetExists || inspection.rowEmpty ||
      (inspection.embeddedId && inspection.embeddedId !== rec.reimbursementId.toUpperCase())) {
      const entry = {
        reimbursementId: rec.reimbursementId,
        sheetName: rec.sheetName,
        sheetRow: rec.targetRow,
        keeperId: inspection.embeddedId || '',
        reason: !inspection.sheetExists
          ? ('Sheet tab "' + rec.sheetName + '" does not exist.')
          : inspection.rowEmpty
            ? ('Marked Synced at Row ' + rec.targetRow + ', but Row ' + rec.targetRow + ' on sheet "' + rec.sheetName + '" is blank in Excel.')
            : ('Marked Synced at Row ' + rec.targetRow + ', but Excel Row ' + rec.targetRow + ' contains ' + inspection.embeddedId + '.')
      };
      missingInSheet.push(entry);
      orphanMap[rec.reimbursementId] = entry;
    }
  });

  return {
    ok: duplicates.length === 0 && missingInSheet.length === 0,
    duplicates: duplicates,
    missingInSheet: missingInSheet,
    orphanMap: orphanMap,
    checkedSyncedCount: syncedWithRow.length
  };
}

function archiveRegistryRowsBeforeDate_(ss, beforeDateIso, actorEmail, dryRun) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const cutoff = String(beforeDateIso || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
    throw new Error('Archive cutoff date must be YYYY-MM-DD (e.g., 2026-04-01).');
  }
  const regSh = spreadsheet.getSheetByName(SHEETS.REGISTRY);
  if (!regSh || regSh.getLastRow() < 2) {
    return {
      ok: true,
      dryRun: Boolean(dryRun),
      beforeDate: cutoff,
      eligibleCount: 0,
      archivedCount: 0,
      totalRegistryRows: 0,
      remainingRowsAfter: 0
    };
  }

  const reg = getRegistrySheetAndHeaders_(spreadsheet);
  const allValues = regSh.getRange(2, 1, regSh.getLastRow() - 1, reg.lastCol).getValues();
  const eligibleIndices = [];
  const eligibleRows = [];

  allValues.forEach(function(rowVals, idx) {
    const rec = rowToRegistryRecord_(rowVals, reg.hMap, idx + 2);
    if (!rec.reimbursementId) return;
    if (String(rec.status || '').toUpperCase() !== 'SYNCED') return;
    const recDateRaw = rec.expenseDate instanceof Date
      ? Utilities.formatDate(rec.expenseDate, 'Asia/Kolkata', 'yyyy-MM-dd')
      : String(rec.expenseDate || rec.createdAt || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(recDateRaw) && recDateRaw < cutoff) {
      eligibleIndices.push(idx + 2);
      eligibleRows.push(rowVals);
    }
  });

  if (dryRun || !eligibleRows.length) {
    return {
      ok: true,
      dryRun: Boolean(dryRun),
      beforeDate: cutoff,
      eligibleCount: eligibleRows.length,
      archivedCount: 0,
      totalRegistryRows: allValues.length,
      remainingRowsAfter: allValues.length - eligibleRows.length
    };
  }

  const archSheetName = 'SnapNPay_Registry_Archive';
  let archSh = spreadsheet.getSheetByName(archSheetName);
  const archHeaders = reg.headers.concat(['ArchivedAt', 'ArchivedBy']);
  if (!archSh) {
    archSh = spreadsheet.insertSheet(archSheetName);
    archSh.getRange(1, 1, 1, archHeaders.length).setValues([archHeaders]);
  }
  const archivedAt = nowIso_();
  const archPayloads = eligibleRows.map(function(rowVals) {
    return rowVals.slice(0, reg.lastCol).concat([archivedAt, actorEmail || 'ADMIN']);
  });
  const startRow = archSh.getLastRow() + 1;
  archSh.getRange(startRow, 1, archPayloads.length, archHeaders.length).setValues(archPayloads);

  // Delete bottom-up so remaining row numbers stay consistent during removal.
  for (let i = eligibleIndices.length - 1; i >= 0; i--) {
    regSh.deleteRow(eligibleIndices[i]);
  }

  return {
    ok: true,
    dryRun: false,
    archiveSheetName: archSheetName,
    beforeDate: cutoff,
    eligibleCount: eligibleRows.length,
    archivedCount: archPayloads.length,
    totalRegistryRows: allValues.length,
    remainingRowsAfter: Math.max(0, allValues.length - eligibleRows.length)
  };
}
