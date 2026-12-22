/**
 * SnapNPay - Non-Destructive Setup & Schema Initialization
 *
 * GOLD RULES:
 * - Setup must NEVER modify existing employee reimbursement tabs.
 * - Setup must NEVER hardcode company-specific dropdown values, user names,
 *   folders, or organization identities inside application logic.
 */

const REGISTRY_HEADERS = [
  'ReimbursementId',
  'ClientRequestId',
  'Email',
  'Name',
  'SheetName',
  'DriveFileId',
  'DriveURL',
  'GPayFileId',
  'GPayURL',
  'ExpenseDate',
  'ExpenseType',
  'Location',
  'CCIName',
  'ModeOfTransport',
  'ExpenseDetails',
  'ProjectAdmin',
  'EnteredAmount',
  'OCRAmount',
  'Difference',
  'AmountCheck',
  'OCRProvider',
  'OCRConfidence',
  'Comments',
  'Status',
  'ErrorCode',
  'ErrorMessage',
  'CreatedAt',
  'UpdatedAt',
  'AppVersion',
  'ConfigVersion',
  'Environment',
  'TargetRow',
  'RetryCount',
  'CommentFileId',
  'CommentURL'
];

const AUDIT_HEADERS = [
  'Timestamp',
  'ReimbursementId',
  'ActorEmail',
  'Action',
  'OldStatus',
  'NewStatus',
  'Details',
  'Environment',
  'AppVersion'
];

const LIST_HEADERS = [
  'Field',
  'Value',
  'Active',
  'Source',
  'ID',
  'DisplayLabel',
  'SortOrder',
  'CreatedAt',
  'UpdatedAt',
  'CreatedBy',
  'UpdatedBy',
  'IsSystemOption',
  'Notes'
];

function getCanonicalCoreFieldsMap_() {
  return {
    'type of expense': 'Type of expense',
    'location': 'Location',
    'cci name': 'CCI Name',
    'mode of transport': 'Mode of transport',
    'project/admin': 'Project/Admin'
  };
}

function normalizeListsSheetLayoutIfMatrix_(ss) {
  const sh = ss && typeof ss.getSheetByName === 'function' ? ss.getSheetByName(SHEETS.LISTS) : null;
  if (!sh || sh.getLastRow() < 1) return false;

  const lastCol = Math.max(1, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const coreMap = getCanonicalCoreFieldsMap_();

  const matrixCols = [];
  for (let c = 0; c < headers.length; c++) {
    const canon = canonicalListFieldName_(headers[c] || '');
    if (canon && coreMap[canon.toLowerCase()]) {
      matrixCols.push({ col: c, field: canon });
    }
  }
  if (!matrixCols.length) return false;

  const lastRow = sh.getLastRow();
  const rows = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];

  const hasFieldCol = hMap['field'] !== undefined && hMap['value'] !== undefined;
  const hasCanonicalFieldRows = hasFieldCol && rows.some(function(r) {
    const f = canonicalListFieldName_(r[hMap['field']] || '');
    return Boolean(f && coreMap[f.toLowerCase()] && String(r[hMap['value']] || '').trim());
  });
  if (hasFieldCol && hasCanonicalFieldRows && matrixCols.length === 0) return false;

  const collected = [];
  const seen = {};
  const now = nowIso_();
  let order = 1;
  const addItem = function(fieldName, val, activeFlag, srcTag, extra) {
    const fCanon = canonicalListFieldName_(fieldName);
    const vClean = String(val || '').trim();
    if (!fCanon || !vClean || coreMap[vClean.toLowerCase()]) return;
    const key = fCanon.toLowerCase() + '||' + vClean.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    const ex = extra || {};
    collected.push([
      fCanon,
      vClean,
      activeFlag === undefined ? true : Boolean(activeFlag),
      String(ex.source || srcTag || 'IMPORT'),
      String(ex.id || ('LST-' + Date.now().toString(36).toUpperCase() + '-' + order)),
      String(ex.displayLabel || vClean),
      ex.sortOrder || order++,
      String(ex.createdAt || now),
      now,
      String(ex.createdBy || 'setupSnapNPay'),
      'setupSnapNPay',
      Boolean(ex.isSystemOption),
      String(ex.notes || '')
    ]);
  };

  if (hasFieldCol) {
    const cF = hMap['field'];
    const cV = hMap['value'];
    const cA = hMap['active'] !== undefined ? hMap['active'] : (hMap['enabled'] !== undefined ? hMap['enabled'] : hMap['status']);
    const cS = hMap['source'];
    const cId = hMap['id'];
    const cLbl = hMap['displaylabel'];
    const cSort = hMap['sortorder'];
    rows.forEach(function(r) {
      const f = canonicalListFieldName_(r[cF] || '');
      const v = String(r[cV] || '').trim();
      if (f && coreMap[f.toLowerCase()] && v) {
        addItem(f, v, cA !== undefined ? toBool_(r[cA]) : true, cS !== undefined ? r[cS] : 'ADMIN', {
          id: cId !== undefined ? r[cId] : '',
          displayLabel: cLbl !== undefined ? r[cLbl] : '',
          sortOrder: cSort !== undefined ? Number(r[cSort]) : undefined
        });
      }
    });
  }

  matrixCols.forEach(function(mc) {
    rows.forEach(function(r) {
      addItem(mc.field, r[mc.col], true, 'IMPORT');
    });
  });

  if (typeof sh.clearContents === 'function') sh.clearContents();
  else sh.getRange(1, 1, Math.max(lastRow, 1), Math.max(lastCol, LIST_HEADERS.length)).clearContent();

  sh.getRange(1, 1, 1, LIST_HEADERS.length).setValues([LIST_HEADERS]);
  if (typeof sh.setFrozenRows === 'function') sh.setFrozenRows(1);
  if (collected.length) {
    sh.getRange(2, 1, collected.length, LIST_HEADERS.length).setValues(collected);
  }
  if (typeof cacheRemove_ === 'function') cacheRemove_(CACHE_KEYS_.LISTS);
  return true;
}

function setupSnapNPay(targetSs) {
  const ss = targetSs || (assertConfigured_(), getMainSpreadsheet_());

  ensureSheetWithHeaders_(ss, SHEETS.USERS, USER_HEADERS);
  ensureSheetWithHeaders_(ss, SHEETS.REGISTRY, REGISTRY_HEADERS);
  ensureSheetWithHeaders_(ss, SHEETS.AUDIT, AUDIT_HEADERS);
  if (typeof NOTES_HEADERS !== 'undefined') {
    ensureSheetWithHeaders_(ss, SHEETS.NOTES, NOTES_HEADERS);
  }
  normalizeListsSheetLayoutIfMatrix_(ss);
  ensureSheetWithHeaders_(ss, SHEETS.LISTS, LIST_HEADERS);
  ensureSheetWithHeaders_(ss, SHEETS.CONFIG, ['Key', 'Value', 'Description', 'EditableInAdmin']);
  ensureSheetWithHeaders_(ss, SHEETS.ORGANIZATION, ['Key', 'Value', 'Description']);
  ensureSheetWithHeaders_(ss, SHEETS.INTEGRATIONS, ['Key', 'Value', 'Notes']);
  ensureSheetWithHeaders_(ss, SHEETS.EMAIL_TEMPLATES, ['TemplateKey', 'Enabled', 'RecipientsRule', 'SubjectTemplate', 'BodyTemplate']);
  ensureSheetWithHeaders_(ss, SHEETS.ENVIRONMENT, ['Key', 'Value', 'UpdatedAt', 'UpdatedBy']);

  seedConfigSheet_(ss);
  seedOrganizationSheet_(ss);
  seedIntegrationsSheet_(ss);
  seedEmailTemplatesSheet_(ss);
  seedEnvironmentSheet_(ss);
  importDropdownsSheetIntoLists_(ss);
  linkEmployeeTabDriveHeaders_(ss);
  if (typeof ensureWeeklySaturdayTrigger_ === 'function') {
    ensureWeeklySaturdayTrigger_();
  }

  return {
    ok: true,
    message: 'SnapNPay support and configuration sheets are ready, dropdowns synced from SnapNPay_Dropdowns, and Bills/Comments Drive links attached to employee tabs.'
  };
}

function canonicalListFieldName_(rawField) {
  const clean = String(rawField || '').trim();
  const norm = clean.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!norm) return '';
  if (norm === 'cciname' || norm === 'nameofcci' || norm === 'cci' || norm === 'ccis') return 'CCI Name';
  if (norm === 'typeofexpense' || norm === 'expensetype' || norm === 'type') return 'Type of expense';
  if (norm === 'location' || norm === 'locations' || norm === 'city') return 'Location';
  if (norm === 'modeoftransport' || norm === 'transport' || norm === 'transportmode') return 'Mode of transport';
  if (norm === 'projectadmin' || norm === 'project') return 'Project/Admin';
  return clean;
}

function collectSheetDropdownFallbackOptions_(ss) {
  const collected = {};
  const addVal = function(fieldName, val) {
    const canon = canonicalListFieldName_(fieldName);
    const v = String(val || '').trim();
    if (!canon || !v || v.length > 140) return;
    if (!collected[canon]) collected[canon] = [];
    if (collected[canon].indexOf(v) === -1) collected[canon].push(v);
  };
  if (!ss || typeof ss.getSheets !== 'function') return collected;

  const sheets = ss.getSheets();
  const priorityCandidates = [];
  const otherCandidates = [];
  for (let i = 0; i < sheets.length; i++) {
    const name = String(sheets[i].getName() || '');
    if (name.indexOf('SnapNPay_') === 0) continue;
    if (/dropdown|list|master|template/i.test(name)) priorityCandidates.push(sheets[i]);
    else otherCandidates.push(sheets[i]);
  }
  const candidates = priorityCandidates.concat(otherCandidates);

  for (let sIdx = 0; sIdx < Math.min(candidates.length, 25); sIdx++) {
    const sh = candidates[sIdx];
    const lastRow = sh.getLastRow();
    const lastCol = Math.max(1, sh.getLastColumn());
    if (lastRow < 2) continue;
    const hdrInfo = typeof normalizeHeaderMap_ === 'function' ? normalizeHeaderMap_(sh) : { headerRow: 2, row1Map: {}, map: {} };
    const hRow = Math.min(lastRow, Math.max(1, hdrInfo.headerRow || 2));
    const hdrs = sh.getRange(hRow, 1, 1, lastCol).getValues()[0] || [];

    // 1. Check DataValidation rules on primary columns across header+1..header+12
    const dvStartRow = Math.min(lastRow, hRow + 1);
    const dvRowCount = Math.max(0, Math.min(lastRow, hRow + 12) - dvStartRow + 1);
    if (dvRowCount >= 1) {
      try {
        const dvGrid = sh.getRange(dvStartRow, 1, dvRowCount, Math.min(20, lastCol)).getDataValidations() || [];
        for (let r = 0; r < dvGrid.length; r++) {
          const rowDvs = dvGrid[r] || [];
          for (let c = 0; c < rowDvs.length; c++) {
            const dv = rowDvs[c];
            if (!dv || typeof dv.getCriteriaType !== 'function') continue;
            const canon = canonicalListFieldName_(hdrs[c] || '');
            if (!canon) continue;
            const crit = String(dv.getCriteriaType());
            const vals = dv.getCriteriaValues ? dv.getCriteriaValues() : [];
            if (crit === 'VALUE_IN_LIST' && Array.isArray(vals[0])) {
              vals[0].forEach(function(item) { addVal(canon, item); });
            } else if (crit === 'VALUE_IN_RANGE' && vals[0] && typeof vals[0].getValues === 'function') {
              vals[0].getValues().forEach(function(rowArr) { addVal(canon, rowArr[0]); });
            }
          }
        }
      } catch (ignore) {}
    }

    // 2. Check side-table headers in the sheet (scan rows 1..4 for col >= 11 lookup headers like "Name of CCI")
    const sideHeaderRows = Math.min(4, lastRow);
    const headerGrid = sh.getRange(1, 1, sideHeaderRows, lastCol).getValues() || [];
    for (let c = 11; c < lastCol; c++) {
      let matchedField = '';
      let sideStartRow = 0;
      for (let hr = 0; hr < headerGrid.length; hr++) {
        const hText = String(headerGrid[hr][c] || '').trim();
        const canonSide = canonicalListFieldName_(hText);
        if (
          canonSide === 'Type of expense' ||
          canonSide === 'Location' ||
          canonSide === 'CCI Name' ||
          canonSide === 'Mode of transport' ||
          canonSide === 'Project/Admin'
        ) {
          matchedField = canonSide;
          sideStartRow = hr + 2; // 1-based row immediately below the header
          break;
        }
      }
      if (!matchedField || sideStartRow > lastRow) continue;
      const maxLookupRows = Math.min(lastRow - sideStartRow + 1, 120);
      if (maxLookupRows <= 0) continue;
      const colVals = sh.getRange(sideStartRow, c + 1, maxLookupRows, 1).getValues();
      colVals.forEach(function(rArr) {
        const val = String(rArr[0] || '').trim();
        if (val && !/^(side table|total|raised on)/i.test(val)) {
          addVal(matchedField, val);
        }
      });
    }
  }
  return collected;
}

function importDropdownsSheetIntoLists_(ss) {
  normalizeListsSheetLayoutIfMatrix_(ss);
  const listsSh = ss.getSheetByName(SHEETS.LISTS);
  if (!listsSh) return 0;

  const existingSet = {};
  const existingFields = {};
  const existingMeta = typeof readListRowsWithMeta_ === 'function' ? readListRowsWithMeta_(ss, false) : [];
  existingMeta.forEach(function(item) {
    const fCanon = canonicalListFieldName_(item.field);
    existingFields[fCanon] = true;
    existingSet[fCanon.toLowerCase() + '||' + String(item.value || '').trim().toLowerCase()] = true;
  });

  const rowsToWrite = [];
  const now = nowIso_();
  let sortBase = existingMeta.length + 1;
  const pushMissing = function(fieldName, val, sourceTag) {
    const fCanon = canonicalListFieldName_(fieldName);
    const vClean = String(val || '').trim();
    if (!fCanon || !vClean) return;
    const key = fCanon.toLowerCase() + '||' + vClean.toLowerCase();
    if (existingSet[key]) return;
    existingSet[key] = true;
    existingFields[fCanon] = true;
    const id = 'LST-' + Date.now().toString(36).toUpperCase() + '-' + (sortBase + rowsToWrite.length);
    rowsToWrite.push([
      fCanon,
      vClean,
      true,
      sourceTag || 'IMPORT',
      id,
      vClean,
      sortBase++,
      now,
      now,
      'setupSnapNPay',
      'setupSnapNPay',
      false,
      ''
    ]);
  };

  const findDropdownSourceSheet_ = function() {
    const exact = ss.getSheetByName('SnapNPay_Dropdowns');
    if (exact) return exact;
    const wanted = ['snapnpay_dropdowns', 'dropdowns', 'dropdown lists', 'lists'];
    const allSheets = typeof ss.getSheets === 'function' ? ss.getSheets() : [];
    for (let i = 0; i < wanted.length; i++) {
      for (let s = 0; s < allSheets.length; s++) {
        if (String(allSheets[s].getName() || '').trim().toLowerCase() === wanted[i]) {
          return allSheets[s];
        }
      }
    }
    return null;
  };
  const ddSh = findDropdownSourceSheet_();
  if (ddSh && ddSh.getLastRow() >= 2) {
    const lastCol = Math.max(1, ddSh.getLastColumn());
    const headers = ddSh.getRange(1, 1, 1, lastCol).getValues()[0];
    const values = ddSh.getRange(2, 1, ddSh.getLastRow() - 1, lastCol).getValues();
    for (let c = 0; c < headers.length; c++) {
      const fieldName = canonicalListFieldName_(headers[c] || '');
      if (!fieldName) continue;
      for (let r = 0; r < values.length; r++) {
        pushMissing(fieldName, values[r][c], 'IMPORT');
      }
    }
  }

  // Fallback for sheets that use DataValidation or side lookup tables instead of SnapNPay_Dropdowns
  const coreFields = ['Type of expense', 'Location', 'CCI Name', 'Mode of transport', 'Project/Admin'];
  const missingCore = coreFields.some(function(f) { return !existingFields[f]; });
  if (missingCore) {
    const fallbackMap = collectSheetDropdownFallbackOptions_(ss);
    Object.keys(fallbackMap).forEach(function(fName) {
      if (existingFields[fName]) return;
      (fallbackMap[fName] || []).forEach(function(val) {
        pushMissing(fName, val, 'IMPORT');
      });
    });
  }

  if (rowsToWrite.length > 0) {
    const startRow = Math.max(2, listsSh.getLastRow() + 1);
    listsSh.getRange(startRow, 1, rowsToWrite.length, LIST_HEADERS.length).setValues(rowsToWrite);
    if (typeof cacheRemove_ === 'function') cacheRemove_(CACHE_KEYS_.LISTS);
  }
  return rowsToWrite.length;
}

function applyDriveHeaderLinksToSheet_(sh, billsId, notesId, clearForeignLinks) {
  if (!sh || sh.getLastRow() < 1) return 0;
  if (typeof SpreadsheetApp === 'undefined' || typeof SpreadsheetApp.newRichTextValue !== 'function') return 0;

  const cleanBillsId = typeof extractDriveId_ === 'function' ? extractDriveId_(billsId || '') : String(billsId || '').trim();
  const cleanNotesId = typeof extractDriveId_ === 'function' ? extractDriveId_(notesId || '') : String(notesId || '').trim();
  if (!cleanBillsId && !cleanNotesId && !clearForeignLinks) return 0;

  const scanRows = Math.min(4, sh.getLastRow());
  const lastCol = Math.max(1, sh.getLastColumn());
  const grid = sh.getRange(1, 1, scanRows, lastCol).getValues();
  let linkedCount = 0;

  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const text = String(grid[r][c] || '').trim();
      if (!text) continue;
      const norm = normalizeHeader_(text);
      if (norm !== 'bills' && norm !== 'comments') continue;

      const cell = sh.getRange(r + 1, c + 1);
      if (typeof cell.setRichTextValue !== 'function') continue;

      // If the template used a =HYPERLINK(...) formula on Bills/Comments, clear formula first so RichText takes over cleanly.
      let existingFormula = '';
      if (typeof cell.getFormulas === 'function') {
        try { existingFormula = String((cell.getFormulas()[0] && cell.getFormulas()[0][0]) || '').trim(); } catch (ignore) {}
      }

      let url = '';
      if (norm === 'bills' && cleanBillsId) {
        url = 'https://drive.google.com/drive/folders/' + cleanBillsId + '?usp=sharing';
      } else if (norm === 'comments' && cleanNotesId) {
        url = 'https://drive.google.com/drive/folders/' + cleanNotesId + '?usp=sharing';
      }

      if (url) {
        const currentRt = typeof cell.getRichTextValue === 'function' ? cell.getRichTextValue() : null;
        const currentUrl = currentRt && typeof currentRt.getLinkUrl === 'function' ? String(currentRt.getLinkUrl() || '') : '';
        if (existingFormula || currentUrl !== url) {
          if (existingFormula && typeof cell.setValue === 'function') {
            cell.setValue(text);
          }
          const rt = SpreadsheetApp.newRichTextValue().setText(text).setLinkUrl(url).build();
          cell.setRichTextValue(rt);
          linkedCount++;
        }
      } else if (clearForeignLinks) {
        if (existingFormula && typeof cell.setValue === 'function') {
          cell.setValue(text);
        }
        const stripped = SpreadsheetApp.newRichTextValue().setText(text).build();
        cell.setRichTextValue(stripped);
      }
    }
  }
  return linkedCount;
}

function linkEmployeeTabDriveHeaders_(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  if (typeof SpreadsheetApp === 'undefined' || typeof SpreadsheetApp.newRichTextValue !== 'function') return 0;
  if (typeof findSheetByNameCompat_ !== 'function') return 0;

  const targetsByKey = {};
  if (typeof CANONICAL_BILLS_FOLDERS_ !== 'undefined') {
    Object.keys(CANONICAL_BILLS_FOLDERS_).forEach(function(k) {
      targetsByKey[k] = {
        sheetName: k,
        billsId: CANONICAL_BILLS_FOLDERS_[k],
        notesId: (typeof CANONICAL_NOTES_FOLDERS_ !== 'undefined' && CANONICAL_NOTES_FOLDERS_[k]) || ''
      };
    });
  }
  if (typeof getAllUsers_ === 'function') {
    getAllUsers_(spreadsheet, true).forEach(function(u) {
      if (!u || !u.sheetName) return;
      const sheetKey = String(u.sheetName || '').trim().toLowerCase();
      const nameKey = String(u.name || '').trim().toLowerCase();
      const prev = targetsByKey[sheetKey] || targetsByKey[nameKey] || {};
      targetsByKey[sheetKey] = {
        sheetName: u.sheetName,
        billsId: extractDriveId_(u.driveFolderId || prev.billsId || ''),
        notesId: extractDriveId_(u.notesFolderId || prev.notesId || '')
      };
    });
  }

  let linkedCount = 0;
  Object.keys(targetsByKey).forEach(function(key) {
    const t = targetsByKey[key];
    const sh = findSheetByNameCompat_(spreadsheet, t.sheetName);
    if (!sh || sh.getLastRow() < 1) return;
    const isEmptyTab = typeof isTabWithoutSubmittedExpenses_ === 'function'
      ? isTabWithoutSubmittedExpenses_(spreadsheet, sh, 4)
      : false;
    if (isEmptyTab && typeof clearNonFormulaSampleRowsOnNewTab_ === 'function') {
      clearNonFormulaSampleRowsOnNewTab_(sh, 2, 4);
    }
    linkedCount += applyDriveHeaderLinksToSheet_(sh, t.billsId, t.notesId, isEmptyTab);
  });
  return linkedCount;
}

function ensureSheetWithHeaders_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);

  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    return sh;
  }

  // Non-destructively append any missing schema headers at the right edge of Row 1.
  const lastCol = Math.max(1, sh.getLastColumn());
  const existingHeaders = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const existingMap = buildHeaderIndexMap_(existingHeaders);
  const missing = headers.filter(function(h) {
    return existingMap[normalizeHeader_(h)] === undefined;
  });
  if (missing.length > 0) {
    sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
  }
  return sh;
}

function seedConfigSheet_(ss) {
  const sh = ss.getSheetByName(SHEETS.CONFIG);
  if (!sh || sh.getLastRow() > 1) return;

  const cfg = getConfig_();
  const rows = [
    ['APP_NAME', DEFAULTS.APP_NAME, 'Application display name', true],
    ['TIMEZONE', cfg.timezone, 'IANA timezone for IDs and timestamps', true],
    ['OCR_MODE', cfg.ocrMode, 'MANUAL, WEBHOOK, or DISABLED (Script Property overrides if set)', true],
    ['MAX_FILE_MB', String(cfg.maxFileMb), 'Maximum size per uploaded file in MB', true],
    ['ALLOWED_MIME_TYPES', DEFAULTS.ALLOWED_MIME_TYPES, 'Comma-separated upload MIME allowlist', true],
    ['MAX_FILES_PER_SUBMISSION', DEFAULTS.MAX_FILES_PER_SUBMISSION, 'Maximum bill files per reimbursement', true],
    ['MAX_AMOUNT_INR', DEFAULTS.MAX_AMOUNT_INR, 'Maximum single expense claim amount', true],
    ['ALLOW_FUTURE_DATES', DEFAULTS.ALLOW_FUTURE_DATES, 'Allow expense dates in the future (TRUE/FALSE)', true],
    ['GPAY_POLICY', DEFAULTS.GPAY_POLICY, 'OPTIONAL or REQUIRED_ON_MISMATCH', true],
    ['MISMATCH_REQUIRE_EXPLICIT_CONFIRM', DEFAULTS.MISMATCH_REQUIRE_EXPLICIT_CONFIRM, 'Require explicit justification confirmation when OCR detects a mismatch', true],
    ['OCR_CONFIDENCE_THRESHOLD', DEFAULTS.OCR_CONFIDENCE_THRESHOLD, 'Minimum confidence (0-1) required before reporting MATCH', true],
    ['OCR_TOLERANCE_INR', DEFAULTS.OCR_TOLERANCE_INR, 'Allowed rounding tolerance in currency units for MATCH', true],
    ['REQUIRE_CCI_FOR_TRAVEL', DEFAULTS.REQUIRE_CCI_FOR_TRAVEL, 'Require CCI Name on travel entries (TRUE/FALSE)', true],
    ['REQUIRE_PROJECT_ADMIN', DEFAULTS.REQUIRE_PROJECT_ADMIN, 'Require Project/Admin value (TRUE/FALSE)', true],
    ['MIN_EMPLOYEE_DATA_ROW', DEFAULTS.MIN_EMPLOYEE_DATA_ROW, 'Minimum data row index on employee tabs (protects Row 3 summary formulas)', true],
    ['ADMIN_ROLES', DEFAULTS.ADMIN_ROLES, 'Comma-separated roles permitted to access Admin tools', false],
    ['NOTE', 'Secrets (OCR_API_KEY, SPREADSHEET_ID, ROOT_DRIVE_FOLDER_ID) remain in Script Properties only.', 'Security policy', false]
  ];
  sh.getRange(2, 1, rows.length, 4).setValues(rows);
}

function seedOrganizationSheet_(ss) {
  const sh = ss.getSheetByName(SHEETS.ORGANIZATION);
  if (!sh || sh.getLastRow() > 1) return;

  const descriptions = {
    organization_name: 'Official organization display name',
    organization_short_name: 'Short abbreviation for compact headers',
    organization_tagline: 'Subtitle shown below application title',
    organization_logo: 'Optional HTTPS logo URL',
    support_email: 'Internal support or finance helpdesk email',
    website_url: 'Organization website URL',
    timezone: 'Organization default timezone',
    country: 'ISO country code',
    currency: 'Currency code (e.g. INR)',
    currency_symbol: 'Currency prefix symbol',
    brand_primary_color: 'Primary UI hex color',
    brand_primary_dark: 'Hover/active primary UI hex color',
    brand_primary_deep: 'Dark text/heading accent hex color',
    brand_accent_color: 'Secondary highlight accent hex color',
    brand_surface_color: 'Page background hex color'
  };

  const rows = Object.keys(ORG_DEFAULTS).map(function(key) {
    return [key, ORG_DEFAULTS[key], descriptions[key] || ''];
  });
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
}

function seedIntegrationsSheet_(ss) {
  const sh = ss.getSheetByName(SHEETS.INTEGRATIONS);
  if (!sh || sh.getLastRow() > 1) return;

  const notes = {
    bill_root_folder_id: 'Optional shared Drive root for bills; employee DriveFolderId takes precedence',
    gpay_root_folder_id: 'Optional Drive folder for GPay proofs; falls back to employee DriveFolderId',
    archive_root_folder_id: 'Optional Drive archive folder ID',
    admin_notification_emails: 'Comma-separated admin alert recipients',
    finance_notification_emails: 'Comma-separated finance notification recipients',
    failure_notification_emails: 'Comma-separated failure/error alert recipients',
    notify_employee_on_sync: 'Send confirmation email to submitting employee (TRUE/FALSE)',
    notify_admin_on_mismatch: 'Notify admin/finance recipients on OCR mismatch (TRUE/FALSE)',
    notify_on_failure: 'Notify failure recipients when submission fails (TRUE/FALSE)',
    ocr_provider_name: 'Non-secret display label of configured OCR provider',
    ocr_timeout_ms: 'HTTP timeout hint in milliseconds'
  };

  const rows = Object.keys(INTEGRATIONS_DEFAULTS).map(function(key) {
    return [key, INTEGRATIONS_DEFAULTS[key], notes[key] || ''];
  });
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
}

function seedEmailTemplatesSheet_(ss) {
  const sh = ss.getSheetByName(SHEETS.EMAIL_TEMPLATES);
  if (!sh) return;
  if (sh.getLastRow() > 1) {
    // Non-destructive migration: confirmation emails go only to the submitting employee unless Admin customizes otherwise.
    const existing = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
    for (let i = 0; i < existing.length; i++) {
      if (String(existing[i][0] || '').trim().toUpperCase() === 'SUBMISSION_SYNCED' &&
          String(existing[i][2] || '').trim().toUpperCase() === 'EMPLOYEE,ADMIN') {
        sh.getRange(i + 2, 3).setValue('EMPLOYEE');
        break;
      }
    }
    return;
  }

  const rows = [
    [
      'SUBMISSION_SYNCED',
      true,
      'EMPLOYEE',
      '[{{environment}}] {{appName}} ({{organizationName}}) — {{status}} — {{reimbursementId}}',
      'Reimbursement ID: {{reimbursementId}}\nEmployee: {{employeeName}} ({{employeeEmail}})\nAmount: {{amount}}\nAmount Check: {{amountCheck}}\nStatus: {{status}}\nTarget Sheet: {{sheetName}} (Row {{targetRow}})\nBill Link(s):\n{{billUrls}}\n\n{{details}}\n\nSupport: {{supportEmail}}'
    ],
    [
      'MISMATCH_NEEDS_JUSTIFICATION',
      true,
      'EMPLOYEE,ADMIN',
      '[{{environment}}] {{appName}} — Action Required (Amount Mismatch) — {{reimbursementId}}',
      'Reimbursement ID: {{reimbursementId}}\nEmployee: {{employeeName}}\nEntered Amount: {{amount}}\nDetected Bill Amount: {{ocrAmount}}\nDifference: {{difference}}\nStatus: {{status}}\n\nPlease open {{appName}} and add mismatch comments to complete your reimbursement.'
    ],
    [
      'SUBMISSION_FAILED',
      true,
      'FAILURE,ADMIN',
      '[{{environment}}] {{appName}} — Submission Failure — {{reimbursementId}}',
      'Reimbursement ID: {{reimbursementId}}\nEmployee: {{employeeName}} ({{employeeEmail}})\nStatus: {{status}}\nDetails: {{details}}\n\nRetry is available from the {{appName}} Admin / My Submissions panel without creating duplicate rows.'
    ],
    [
      'NOTIFICATION_TEST',
      true,
      'ADMIN',
      '[{{environment}}] {{appName}} ({{organizationName}}) — Notification Test',
      'This is a configuration verification email from {{appName}} ({{environment}}).'
    ]
  ];
  sh.getRange(2, 1, rows.length, 5).setValues(rows);
}

function seedEnvironmentSheet_(ss) {
  const sh = ss.getSheetByName(SHEETS.ENVIRONMENT);
  if (!sh || sh.getLastRow() > 1) return;

  const cfg = getConfig_();
  const stamp = nowIso_();
  const rows = [
    ['environment', cfg.environment || ENVIRONMENT_DEFAULTS.environment, stamp, 'setupSnapNPay'],
    ['app_version', cfg.appVersion || ENVIRONMENT_DEFAULTS.app_version, stamp, 'setupSnapNPay'],
    ['config_version', ENVIRONMENT_DEFAULTS.config_version, stamp, 'setupSnapNPay'],
    ['maintenance_mode', ENVIRONMENT_DEFAULTS.maintenance_mode, stamp, 'setupSnapNPay'],
    ['maintenance_message', ENVIRONMENT_DEFAULTS.maintenance_message, stamp, 'setupSnapNPay']
  ];
  sh.getRange(2, 1, rows.length, 4).setValues(rows);
}

function normalizeListSource_(rawSource) {
  const s = String(rawSource || '').trim().toUpperCase();
  if (!s) return 'ADMIN';
  if (s === 'WORKBOOK' || s.indexOf('WORKBOOK') !== -1) return 'WORKBOOK';
  if (s === 'IMPORT' || s.indexOf('IMPORT') !== -1) return 'IMPORT';
  if (s === 'SYSTEM' || s.indexOf('SYSTEM') !== -1) return 'SYSTEM';
  return 'ADMIN';
}

function computeListUsageCounts_(ss) {
  const counts = {};
  const regSh = ss && typeof ss.getSheetByName === 'function' ? ss.getSheetByName(SHEETS.REGISTRY) : null;
  if (!regSh || regSh.getLastRow() < 2) return counts;

  const lastCol = Math.max(1, regSh.getLastColumn());
  const headers = regSh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const colToField = [
    { col: hMap['expensetype'], field: 'type of expense' },
    { col: hMap['location'], field: 'location' },
    { col: hMap['cciname'], field: 'cci name' },
    { col: hMap['modeoftransport'], field: 'mode of transport' },
    { col: hMap['projectadmin'], field: 'project/admin' }
  ];

  const rows = regSh.getRange(2, 1, regSh.getLastRow() - 1, lastCol).getValues();
  rows.forEach(function(r) {
    colToField.forEach(function(m) {
      if (m.col === undefined) return;
      const val = String(r[m.col] || '').trim().toLowerCase();
      if (!val) return;
      const key = m.field + '||' + val;
      counts[key] = (counts[key] || 0) + 1;
    });
  });
  return counts;
}

function readListRowsWithMeta_(ss, includeUsage) {
  const sh = ss && typeof ss.getSheetByName === 'function' ? ss.getSheetByName(SHEETS.LISTS) : null;
  if (!sh || sh.getLastRow() < 2) return [];

  const lastCol = Math.max(4, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const usageMap = includeUsage ? computeListUsageCounts_(ss) : {};
  const coreMap = getCanonicalCoreFieldsMap_();

  const matrixCols = [];
  for (let c = 0; c < headers.length; c++) {
    const canon = canonicalListFieldName_(headers[c] || '');
    if (canon && coreMap[canon.toLowerCase()]) {
      matrixCols.push({ col: c, field: canon });
    }
  }
  if (matrixCols.length && (hMap['field'] === undefined || hMap['value'] === undefined)) {
    const out = [];
    const seen = {};
    let order = 1;
    matrixCols.forEach(function(mc) {
      values.forEach(function(r, idx) {
        const val = String(r[mc.col] || '').trim();
        if (!val || coreMap[val.toLowerCase()]) return;
        const key = mc.field.toLowerCase() + '||' + val.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        const usageKey = mc.field.toLowerCase() + '||' + val.toLowerCase();
        out.push({
          rowNumber: idx + 2,
          id: 'MTX-' + mc.col + '-' + (idx + 2),
          field: mc.field,
          value: val,
          displayLabel: val,
          active: true,
          sortOrder: order++,
          source: 'IMPORT',
          sourceDetail: 'IMPORT',
          createdAt: '',
          updatedAt: '',
          createdBy: '',
          updatedBy: '',
          usageCount: includeUsage ? (usageMap[usageKey] || 0) : 0,
          isSystemOption: false,
          notes: ''
        });
      });
    });
    return out;
  }

  const idxOf = function(names, fallback) {
    const arr = Array.isArray(names) ? names : [names];
    for (let i = 0; i < arr.length; i++) {
      if (hMap[arr[i]] !== undefined) return hMap[arr[i]];
    }
    return fallback;
  };
  const cField = idxOf(['field', 'category', 'listname', 'fieldname'], 0);
  const cValue = idxOf(['value', 'label', 'option', 'name'], 1);
  const cActive = idxOf(['active', 'enabled', 'status'], 2);
  const cSource = idxOf(['source'], 3);
  const cId = hMap['id'];
  const cLabel = hMap['displaylabel'];
  const cSort = hMap['sortorder'];
  const cCreatedAt = hMap['createdat'];
  const cUpdatedAt = hMap['updatedat'];
  const cCreatedBy = hMap['createdby'];
  const cUpdatedBy = hMap['updatedby'];
  const cSystem = hMap['issystemoption'];
  const cNotes = hMap['notes'];

  return values.map(function(r, idx) {
    const field = String(r[cField] || '').trim();
    const value = String(r[cValue] || '').trim();
    if (!field || !value) return null;
    const rawSource = String(r[cSource] || '').trim();
    const source = normalizeListSource_(rawSource);
    const sortNum = cSort !== undefined && r[cSort] !== '' && r[cSort] !== null && !isNaN(Number(r[cSort]))
      ? Number(r[cSort])
      : (idx + 1);
    const usageKey = field.toLowerCase() + '||' + value.toLowerCase();
    return {
      rowNumber: idx + 2,
      id: (cId !== undefined && String(r[cId] || '').trim()) ? String(r[cId]).trim() : ('LST-' + (idx + 2)),
      field: field,
      value: value,
      displayLabel: (cLabel !== undefined && String(r[cLabel] || '').trim()) ? String(r[cLabel]).trim() : value,
      active: toBool_(r[cActive]),
      sortOrder: sortNum,
      source: source,
      sourceDetail: rawSource || source,
      createdAt: cCreatedAt !== undefined ? String(r[cCreatedAt] || '') : '',
      updatedAt: cUpdatedAt !== undefined ? String(r[cUpdatedAt] || '') : '',
      createdBy: cCreatedBy !== undefined ? String(r[cCreatedBy] || '') : '',
      updatedBy: cUpdatedBy !== undefined ? String(r[cUpdatedBy] || '') : '',
      usageCount: includeUsage ? (usageMap[usageKey] || 0) : 0,
      isSystemOption: cSystem !== undefined ? toBool_(r[cSystem]) : (source === 'SYSTEM'),
      notes: cNotes !== undefined ? String(r[cNotes] || '') : ''
    };
  }).filter(Boolean);
}

/**
 * Imports controlled dropdown list entries from structured data (never hardcoded in core logic).
 * Expected item format: { field: string, value: string, active?: boolean, source?: string }
 */
function importListsData_(items, replaceExisting, actorEmail, ss) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('No list entries provided.');
  }
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = ensureSheetWithHeaders_(spreadsheet, SHEETS.LISTS, LIST_HEADERS);
  if (!sh) throw new Error('SnapNPay_Lists sheet missing. Run setupSnapNPay() first.');

  return withScriptLock_(function() {
    const now = nowIso_();
    const actor = actorEmail || 'setup';
    const cleanRows = [];
    const seen = {};
    let nextOrder = Math.max(1, sh.getLastRow());
    items.forEach(function(item) {
      const field = String(item && item.field || '').trim();
      const value = String(item && item.value || '').trim();
      if (!field || !value) return;
      const key = field.toLowerCase() + '||' + value.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      const src = normalizeListSource_(item.source || 'IMPORT');
      const label = String(item.displayLabel || value).trim();
      const sortOrder = item.sortOrder !== undefined && !isNaN(Number(item.sortOrder)) ? Number(item.sortOrder) : nextOrder++;
      const id = String(item.id || ('LST-' + Date.now().toString(36).toUpperCase() + '-' + cleanRows.length)).trim();
      cleanRows.push([
        field,
        value,
        item.active === undefined ? true : toBool_(item.active),
        String(item.source || src).trim(),
        id,
        label,
        sortOrder,
        String(item.createdAt || now),
        now,
        String(item.createdBy || actor),
        actor,
        Boolean(item.isSystemOption || src === 'SYSTEM'),
        String(item.notes || '')
      ]);
    });

    if (!cleanRows.length) throw new Error('No valid list entries found.');

    const colCount = LIST_HEADERS.length;
    if (replaceExisting && sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(colCount, sh.getLastColumn())).clearContent();
    }

    const startRow = replaceExisting ? 2 : Math.max(2, sh.getLastRow() + 1);
    if (!replaceExisting && sh.getLastRow() > 1) {
      const existing = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
      const existingSet = {};
      existing.forEach(function(r) {
        const k = String(r[0] || '').trim().toLowerCase() + '||' + String(r[1] || '').trim().toLowerCase();
        if (k !== '||') existingSet[k] = true;
      });
      const toAppend = cleanRows.filter(function(r) {
        const k = r[0].toLowerCase() + '||' + r[1].toLowerCase();
        return !existingSet[k];
      });
      if (toAppend.length) {
        sh.getRange(sh.getLastRow() + 1, 1, toAppend.length, colCount).setValues(toAppend);
      }
    } else {
      sh.getRange(startRow, 1, cleanRows.length, colCount).setValues(cleanRows);
    }

    bumpConfigVersion_(spreadsheet, actor);
    if (typeof appendAudit_ === 'function') {
      appendAudit_('SYSTEM-LISTS', actor, 'LISTS_IMPORTED', '', 'UPDATED', 'Imported ' + cleanRows.length + ' list entries (replace=' + Boolean(replaceExisting) + ').', spreadsheet);
    }
    return { ok: true, count: cleanRows.length };
  });
}

/**
 * Read-only diagnostic runnable from the Apps Script editor to verify Script Properties,
 * spreadsheet access, Drive root access, SnapNPay_Users, and SnapNPay_Lists.
 * Never logs secret values (OCR_API_KEY / OCR_WEBHOOK_URL).
 */
function checkDevSetupDiagnostics() {
  const cfg = getConfig_();
  const report = {
    scriptProperties: {
      SPREADSHEET_ID: cfg.spreadsheetId ? 'SET (' + cfg.spreadsheetId + ')' : 'MISSING',
      ROOT_DRIVE_FOLDER_ID: cfg.rootDriveFolderId ? 'SET (' + cfg.rootDriveFolderId + ')' : 'MISSING',
      ALLOWED_DOMAIN: cfg.allowedDomains.length ? cfg.allowedDomains : 'MISSING',
      ENVIRONMENT: cfg.environment,
      TIMEZONE: cfg.timezone,
      OCR_MODE: cfg.ocrMode,
      OCR_WEBHOOK_URL: cfg.ocrWebhookUrl ? 'SET' : 'NOT_SET',
      OCR_API_KEY: cfg.ocrApiKey ? 'SET' : 'NOT_SET',
      MAX_FILE_MB: cfg.maxFileMb,
      APP_VERSION: cfg.appVersion
    },
    spreadsheetOk: false,
    rootDriveOk: false,
    supportSheetsPresent: [],
    activeUserCount: 0,
    activeListRowCount: 0
  };

  if (cfg.spreadsheetId) {
    try {
      const ss = SpreadsheetApp.openById(cfg.spreadsheetId);
      report.spreadsheetOk = true;
      Object.keys(SHEETS).forEach(function(k) {
        if (ss.getSheetByName(SHEETS[k])) report.supportSheetsPresent.push(SHEETS[k]);
      });
      const users = getAllUsers_(ss).filter(function(u) { return u.active; });
      report.activeUserCount = users.length;
      const listsSh = ss.getSheetByName(SHEETS.LISTS);
      if (listsSh && listsSh.getLastRow() > 1) {
        report.activeListRowCount = listsSh.getLastRow() - 1;
      }
    } catch (e) {
      report.spreadsheetError = e && e.message ? e.message : String(e);
    }
  }

  if (cfg.rootDriveFolderId) {
    try {
      DriveApp.getFolderById(cfg.rootDriveFolderId).getName();
      report.rootDriveOk = true;
    } catch (e) {
      report.rootDriveError = e && e.message ? e.message : String(e);
    }
  }

  console.log(JSON.stringify(report, null, 2));
  return report;
}

/**
 * Safely creates a new employee reimbursement tab by copying a template sheet
 * (default: 'New Template'), preserving Row 1-2 headers and Row 3 summary formulas,
 * and clearing sample rows from Row 4 downward. Never modifies an existing tab.
 */
function createEmployeeTabFromTemplate_(tabName, templateName, ss) {
  const cleanName = String(tabName || '').trim();
  if (!cleanName) throw new Error('Target tab name is required.');

  const spreadsheet = ss || getMainSpreadsheet_();
  const existing = findSheetByNameCompat_(spreadsheet, cleanName);
  if (existing) {
    return { ok: true, created: false, sheetName: existing.getName(), message: 'Tab already exists.' };
  }

  let createdSheet;
  const tplName = String(templateName || 'New Template').trim();
  const tpl = findSheetByNameCompat_(spreadsheet, tplName);
  if (tpl && typeof tpl.copyTo === 'function') {
    createdSheet = tpl.copyTo(spreadsheet);
    createdSheet.setName(cleanName);
    if (typeof clearNonFormulaSampleRowsOnNewTab_ === 'function') {
      clearNonFormulaSampleRowsOnNewTab_(createdSheet, 2, 4);
    } else if (createdSheet.getLastRow() >= 4) {
      const clearCols = Math.max(1, createdSheet.getLastColumn());
      createdSheet.getRange(4, 1, createdSheet.getLastRow() - 3, clearCols).clearContent();
    }
    const key = cleanName.toLowerCase();
    const billsId = (typeof CANONICAL_BILLS_FOLDERS_ !== 'undefined' && CANONICAL_BILLS_FOLDERS_[key]) || '';
    const notesId = (typeof CANONICAL_NOTES_FOLDERS_ !== 'undefined' && CANONICAL_NOTES_FOLDERS_[key]) || '';
    applyDriveHeaderLinksToSheet_(createdSheet, billsId, notesId, true);
  } else if (typeof buildSheetFromFallbackSchema_ === 'function') {
    createdSheet = buildSheetFromFallbackSchema_(spreadsheet, cleanName, getRuntimeSettings_(spreadsheet));
  } else {
    createdSheet = spreadsheet.insertSheet(cleanName);
  }

  if (typeof cacheRemove_ === 'function' && typeof CACHE_KEYS_ !== 'undefined') {
    cacheRemove_(CACHE_KEYS_.TAB_IDS);
  }
  return { ok: true, created: true, sheetName: createdSheet.getName(), message: 'Created tab "' + createdSheet.getName() + '".' };
}

/**
 * Convenience helper runnable from Apps Script editor to create the DEV "Test Employee" tab.
 */
function createTestEmployeeTab() {
  return createEmployeeTabFromTemplate_('Test Employee', 'New Template');
}

/**
 * Dynamically extracts controlled dropdown values from existing workbook DataValidations
 * (New Template and employee sheets) into SnapNPay_Lists without hardcoding company values.
 */
function syncListsFromWorkbook_(ss, actorEmail) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const fieldHeaderTargets = [
    { field: 'Type of expense', aliases: ['type of expense'] },
    { field: 'Location', aliases: ['location'] },
    { field: 'CCI Name', aliases: ['cci name'] },
    { field: 'Mode of transport', aliases: ['mode of transport'] },
    { field: 'Project/Admin', aliases: ['project/admin'] }
  ];

  const collected = [];
  const seen = {};
  const sheets = typeof spreadsheet.getSheets === 'function' ? spreadsheet.getSheets() : [];

  sheets.forEach(function(sh) {
    const name = String(sh.getName() || '');
    if (name.indexOf('SnapNPay_') === 0) return;
    if (sh.getLastRow() < 2) return;

    const lastCol = Math.max(1, sh.getLastColumn());
    const headerRow = sh.getRange(2, 1, 1, lastCol).getValues()[0];
    const hMap = buildHeaderIndexMap_(headerRow);
    const scanRows = Math.min(Math.max(sh.getLastRow(), 10), 35);

    fieldHeaderTargets.forEach(function(target) {
      let colIdx = null;
      for (let i = 0; i < target.aliases.length; i++) {
        if (hMap[target.aliases[i]] !== undefined) {
          colIdx = hMap[target.aliases[i]] + 1;
          break;
        }
      }
      if (!colIdx) return;

      const range = sh.getRange(3, colIdx, Math.max(1, scanRows - 2), 1);
      const dvs = typeof range.getDataValidations === 'function'
        ? range.getDataValidations()
        : [[typeof range.getDataValidation === 'function' ? range.getDataValidation() : null]];

      dvs.forEach(function(dvRow) {
        const dv = dvRow && dvRow[0];
        const vals = extractAllowedValidationValues_(dv);
        if (!vals) return;
        vals.forEach(function(rawVal) {
          const clean = String(rawVal || '').trim();
          if (!clean) return;
          const key = target.field.toLowerCase() + '||' + clean.toLowerCase();
          if (seen[key]) return;
          seen[key] = true;
          collected.push({
            field: target.field,
            value: clean,
            active: true,
            source: 'Workbook DV (' + name + ')'
          });
        });
      });
    });
  });

  if (!collected.length) {
    throw new Error('No dropdown DataValidations found in workbook tabs. Import a JSON seed file or add rows to SnapNPay_Lists.');
  }
  return importListsData_(collected, false, actorEmail || 'workbook-sync', spreadsheet);
}
