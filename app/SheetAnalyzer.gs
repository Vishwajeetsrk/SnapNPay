/**
 * SnapNPay - Sheet Structure Analyzer, Template Detector, Formula & Repair Engine
 *
 * Non-destructive by default (dryRun: true).
 * Never overwrites existing employee transaction rows or finance-owned columns.
 */

const FALLBACK_TEMPLATE_SCHEMA_ = {
  version: '1.0',
  row1: ['To be filled by the Team', '', '', '', '', '', '', '', '', 'To be filled by Finance', '', '', '', 'Summary', '', ''],
  row2: [
    'Date',
    'Type of Expense',
    'Location',
    'Expense Details',
    'Bills',
    'Amount (INR)',
    'Total Expense Claim Amount (INR)',
    'Comments',
    'Project/Admin',
    'Date of Claim',
    'Claimed Amount (INR)',
    '',
    '',
    'Total Expense Claim',
    'Total Claimed Amount',
    'Difference'
  ],
  teamColumns: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  financeColumns: [10, 11],
  summaryColumns: [14, 15, 16],
  formulas: [
    { row: 3, col: 14, formula: '=SUM(G:G)', label: 'Total Expense Claim (N3)' },
    { row: 3, col: 15, formula: '=SUM(K:K)', label: 'Total Claimed Amount (O3)' },
    { row: 3, col: 16, formula: '=N3-O3', label: 'Difference (P3)' }
  ]
};

const HEADER_TO_LIST_FIELD_ = [
  { headerAliases: ['type of expense'], listField: 'Type of expense' },
  { headerAliases: ['location'], listField: 'Location' },
  { headerAliases: ['cci name'], listField: 'CCI Name' },
  { headerAliases: ['mode of transport'], listField: 'Mode of transport' },
  { headerAliases: ['project/admin'], listField: 'Project/Admin' }
];

function normalizeFormula_(formula) {
  return String(formula || '')
    .trim()
    .replace(/^=/, '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

function getFallbackTemplateMetadata_(rt) {
  const formulas = FALLBACK_TEMPLATE_SCHEMA_.formulas.slice();
  return {
    found: true,
    source: 'FALLBACK_SCHEMA',
    version: (rt && rt.app && rt.app.fallbackTemplateVersion) || '1.0',
    templateName: 'FALLBACK_SCHEMA_v' + ((rt && rt.app && rt.app.fallbackTemplateVersion) || '1.0'),
    frozenRows: 2,
    sectionRow: FALLBACK_TEMPLATE_SCHEMA_.row1.slice(),
    headers: FALLBACK_TEMPLATE_SCHEMA_.row2.slice(),
    teamColumns: FALLBACK_TEMPLATE_SCHEMA_.teamColumns.slice(),
    financeColumns: FALLBACK_TEMPLATE_SCHEMA_.financeColumns.slice(),
    summaryColumns: FALLBACK_TEMPLATE_SCHEMA_.summaryColumns.slice(),
    formulas: formulas,
    columnWidths: {},
    hasCci: false,
    hasModeOfTransport: false,
    hasProjectAdmin: true
  };
}

function extractTemplateMetadataFromSheet_(tplSheet) {
  const lastCol = Math.max(1, tplSheet.getLastColumn());
  const rows = tplSheet.getRange(1, 1, Math.min(3, Math.max(2, tplSheet.getLastRow())), lastCol).getValues();
  const row1 = rows[0] || [];
  const row2 = rows[1] || [];
  const formulasRow3 = tplSheet.getLastRow() >= 3 && typeof tplSheet.getRange(3, 1, 1, lastCol).getFormulas === 'function'
    ? tplSheet.getRange(3, 1, 1, lastCol).getFormulas()[0]
    : [];

  const hMap = buildHeaderIndexMap_(row2);
  const teamCols = [];
  const financeCols = [];
  const summaryCols = [];

  row2.forEach(function(h, idx) {
    const norm = normalizeHeader_(h);
    const colNum = idx + 1;
    if (!norm) return;
    if (/date of claim|claimed.*amount|reimbursed|advance|finance/.test(norm)) {
      financeCols.push(colNum);
    } else if (/total expense claim$|total claimed amount|difference/.test(norm)) {
      summaryCols.push(colNum);
    } else {
      teamCols.push(colNum);
    }
  });

  const formulas = [];
  formulasRow3.forEach(function(f, idx) {
    if (f && String(f).trim()) {
      const cleanFormula = String(f).trim();
      formulas.push({
        row: 3,
        col: idx + 1,
        formula: cleanFormula.indexOf('=') === 0 ? cleanFormula : ('=' + cleanFormula),
        label: String(row2[idx] || ('Col ' + (idx + 1))) + ' (Row 3)'
      });
    }
  });

  const widths = {};
  if (typeof tplSheet.getColumnWidth === 'function') {
    for (let c = 1; c <= lastCol; c++) {
      try {
        widths[c] = tplSheet.getColumnWidth(c);
      } catch (ignore) {}
    }
  }

  return {
    found: true,
    source: 'WORKBOOK_TEMPLATE',
    templateName: tplSheet.getName(),
    frozenRows: typeof tplSheet.getFrozenRows === 'function' ? tplSheet.getFrozenRows() : 2,
    sectionRow: row1,
    headers: row2,
    teamColumns: teamCols,
    financeColumns: financeCols,
    summaryColumns: summaryCols,
    formulas: formulas,
    columnWidths: widths,
    hasCci: hMap['cci name'] !== undefined,
    hasModeOfTransport: hMap['mode of transport'] !== undefined,
    hasProjectAdmin: hMap['project/admin'] !== undefined
  };
}

function findCanonicalTemplateSheetObj_(ss, rt, preferredName) {
  if (!ss || typeof ss.getSheets !== 'function') return null;
  const targetName = preferredName || (rt && rt.app && rt.app.canonicalTemplateName) || 'New Template';
  const candidates = [
    findSheetByNameCompat_(ss, targetName),
    findSheetByNameCompat_(ss, 'New Template'),
    findSheetByNameCompat_(ss, 'Template'),
  ].filter(Boolean);

  for (let i = 0; i < candidates.length; i++) {
    const hInfo = normalizeHeaderMap_(candidates[i]);
    if (firstColumn_(hInfo.map, ['Project/Admin']) && firstColumn_(hInfo.map, ['Date', 'Date of Expense'])) {
      return candidates[i];
    }
  }

  // Also check any other template-named tab (never pick an employee tab as template)
  const allSheets = ss.getSheets();
  for (let i = 0; i < allSheets.length; i++) {
    const sh = allSheets[i];
    const sName = String(sh.getName() || '');
    if (!/template/i.test(sName) || /\b(closed|archive|archived|old)\b/i.test(sName)) continue;
    const hInfo = normalizeHeaderMap_(sh);
    if (firstColumn_(hInfo.map, ['Project/Admin']) && firstColumn_(hInfo.map, ['Date', 'Date of Expense'])) {
      return sh;
    }
  }
  return candidates[0] || null;
}

function detectTemplateSheet_(ss, rt, forceRefresh) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const runtime = rt || getRuntimeSettings_(spreadsheet);
  const targetName = (runtime.app && runtime.app.canonicalTemplateName) || 'New Template';
  const cacheKey = CACHE_KEYS_.TEMPLATE_PREFIX + normalizeHeader_(targetName);

  if (!forceRefresh) {
    const cached = cacheGetJson_(cacheKey);
    if (cached && cached.found) return cached;
  }

  const tpl = findCanonicalTemplateSheetObj_(spreadsheet, runtime, targetName);
  if (tpl) {
    const meta = extractTemplateMetadataFromSheet_(tpl);
    return cachePutJson_(cacheKey, meta, 600);
  }

  appendNote_({
    severity: NOTE_SEVERITY.WARNING,
    category: NOTE_CATEGORY.CONFIG_TEMPLATE_MISSING,
    operation: 'detectTemplateSheet',
    errorCode: 'CONFIG_TEMPLATE_MISSING',
    sheetName: targetName,
    message: 'Configured canonical template "' + targetName + '" was not found.',
    details: runtime.app.fallbackTemplateEnabled
      ? 'Using FALLBACK_TEMPLATE_SCHEMA v' + runtime.app.fallbackTemplateVersion
      : 'Auto sheet creation blocked because FALLBACK_TEMPLATE_ENABLED=false.'
  }, spreadsheet);

  if (runtime.app && runtime.app.fallbackTemplateEnabled) {
    return getFallbackTemplateMetadata_(runtime);
  }
  return {
    found: false,
    blocked: true,
    source: 'MISSING',
    templateName: targetName,
    headers: [],
    formulas: []
  };
}

function classifySheet_(sheet, templateMeta, activeUserSheetsSet, rt) {
  if (!sheet) return 'MISSING';
  const name = String(sheet.getName() || '');
  const trimmedLower = name.trim().toLowerCase();

  if (name.indexOf('SnapNPay_') === 0) return 'SYSTEM';
  const writableLegacy = (rt && rt.app && rt.app.writableLegacySheets) || [];
  const explicitlyWritable = writableLegacy.indexOf(trimmedLower) !== -1;

  if (!explicitlyWritable && /\b(closed|archive|archived|old)\b/i.test(name)) {
    return 'CLOSED_ARCHIVE';
  }
  if (templateMeta && templateMeta.templateName && trimmedLower === String(templateMeta.templateName).trim().toLowerCase()) {
    return 'NON_REIMBURSEMENT';
  }

  const isMappedUser = activeUserSheetsSet && Boolean(activeUserSheetsSet[trimmedLower]);
  if (!isMappedUser && !explicitlyWritable && /\b(advance only|summary|master|helper|lists|dashboard|test)\b/i.test(name)) {
    return 'NON_REIMBURSEMENT';
  }

  const headerInfo = normalizeHeaderMap_(sheet);
  const map = headerInfo.map;
  const hasDate = Boolean(firstColumn_(map, ['Date', 'Date of Expense']));
  const hasAmount = Boolean(firstColumn_(map, ['Amount (INR)', 'Amount']));
  const hasTypeOrDetails = Boolean(firstColumn_(map, ['Type of Expense', 'Expense Details', 'Bills']));
  if (!hasDate || !hasAmount || !hasTypeOrDetails) {
    return 'NON_REIMBURSEMENT';
  }

  const tplHasCci = templateMeta && templateMeta.hasCci;
  const tplHasMode = templateMeta && templateMeta.hasModeOfTransport;
  const sheetHasCci = Boolean(firstColumn_(map, ['CCI Name']));
  const sheetHasMode = Boolean(firstColumn_(map, ['Mode of Transport']));

  if ((!tplHasCci || sheetHasCci) && (!tplHasMode || sheetHasMode)) {
    return 'CANONICAL';
  }
  return 'LEGACY';
}

function applyHeaderRangeStyleIfUnstyled_(sheet, rowNum, cols, bgColor, textColor) {
  if (!cols || !cols.length) return;
  cols.forEach(function(col) {
    const cell = sheet.getRange(rowNum, col);
    const curBg = typeof cell.getBackground === 'function' ? String(cell.getBackground() || '').toLowerCase() : '';
    const hasBg = curBg && curBg !== '#ffffff' && curBg !== 'white';
    if (!hasBg && typeof cell.setBackground === 'function' && bgColor) cell.setBackground(bgColor);
    if (!hasBg && typeof cell.setFontColor === 'function' && textColor) cell.setFontColor(textColor);
    if (!hasBg && typeof cell.setFontWeight === 'function') cell.setFontWeight('bold');
  });
}

function applyTeamHeaderFormatting(sheet, teamCols, rt) {
  const color = (rt && rt.app && rt.app.teamHeaderColor) || DEFAULTS.TEAM_HEADER_COLOR;
  applyHeaderRangeStyleIfUnstyled_(sheet, 1, teamCols, color, '#174422');
  applyHeaderRangeStyleIfUnstyled_(sheet, 2, teamCols, color, '#174422');
}

function applyFinanceHeaderFormatting(sheet, financeCols, rt) {
  const color = (rt && rt.app && rt.app.financeHeaderColor) || DEFAULTS.FINANCE_HEADER_COLOR;
  applyHeaderRangeStyleIfUnstyled_(sheet, 1, financeCols, color, '#1F2937');
  applyHeaderRangeStyleIfUnstyled_(sheet, 2, financeCols, color, '#1F2937');
}

function applyConsistentNumberFormats_(sheet, headerMap, startRow, numRows, currencySymbol) {
  const sym = currencySymbol || '₹';
  const moneyFmt = sym + '#,##0.00';
  const dateCol = firstColumn_(headerMap, ['Date', 'Date of Expense']);
  if (dateCol && typeof sheet.getRange(startRow, dateCol, numRows, 1).setNumberFormat === 'function') {
    sheet.getRange(startRow, dateCol, numRows, 1).setNumberFormat('dd-MM-yyyy');
  }

  ['Amount (INR)', 'Total Expense Claim Amount (INR)', 'Claimed / Reimbursed Amount (INR)', 'Claimed Amount (INR)', 'Advance (INR)'].forEach(function(colName) {
    const c = firstColumn_(headerMap, [colName]);
    if (c && typeof sheet.getRange(startRow, c, numRows, 1).setNumberFormat === 'function') {
      sheet.getRange(startRow, c, numRows, 1).setNumberFormat(moneyFmt);
    }
  });
}

function ensureSheetFormulas(sheet, templateMeta, options) {
  const opts = options || {};
  const dryRun = opts.dryRun !== false;
  const rt = opts.runtime || {};
  const autoRepair = Boolean(opts.forceFormulaRepair || (rt.app && rt.app.autoRepairFormulas));
  const ss = opts.ss || null;

  const expected = (templateMeta && templateMeta.formulas && templateMeta.formulas.length)
    ? templateMeta.formulas
    : FALLBACK_TEMPLATE_SCHEMA_.formulas;

  const missing = [];
  const modified = [];
  const repaired = [];

  expected.forEach(function(def) {
    const cell = sheet.getRange(def.row, def.col);
    const current = typeof cell.getFormula === 'function' ? String(cell.getFormula() || '') : '';
    const normCur = normalizeFormula_(current);
    const normExp = normalizeFormula_(def.formula);

    if (!normCur) {
      missing.push(def);
      if (!dryRun) {
        cell.setFormula(def.formula);
        repaired.push(def.label || ('R' + def.row + 'C' + def.col));
      }
      if (ss) {
        appendNote_({
          severity: NOTE_SEVERITY.WARNING,
          category: NOTE_CATEGORY.FORMULA_MISSING,
          sheetName: sheet.getName(),
          sheetRow: def.row,
          operation: 'ensureSheetFormulas',
          errorCode: 'FORMULA_MISSING',
          message: 'Missing formula at ' + (def.label || ('R' + def.row + 'C' + def.col)),
          details: dryRun ? 'Detected in dry-run.' : 'Formula restored: ' + def.formula,
          resolved: !dryRun
        }, ss);
      }
    } else if (normCur !== normExp) {
      modified.push({
        label: def.label,
        row: def.row,
        col: def.col,
        expected: def.formula,
        actual: current
      });
      if (ss) {
        appendNote_({
          severity: NOTE_SEVERITY.WARNING,
          category: NOTE_CATEGORY.FORMULA_MISSING,
          sheetName: sheet.getName(),
          sheetRow: def.row,
          operation: 'ensureSheetFormulas',
          errorCode: 'FORMULA_MODIFIED',
          message: 'Formula differs from template at ' + (def.label || ('R' + def.row + 'C' + def.col)),
          details: 'Expected=' + def.formula + ', Actual=' + current + (autoRepair && !dryRun ? ' (auto-repaired)' : ' (preserved)'),
          resolved: Boolean(autoRepair && !dryRun)
        }, ss);
      }
      if (!dryRun && autoRepair) {
        cell.setFormula(def.formula);
        repaired.push(def.label || ('R' + def.row + 'C' + def.col));
      }
    }
  });

  return { missing: missing, modified: modified, repaired: repaired };
}

function ensureSheetDropdowns_(sheet, headerMap, listsData, startRow, numRows, options) {
  const opts = options || {};
  const dryRun = opts.dryRun !== false;
  const lists = (listsData && listsData.lists) || {};
  const missing = [];
  const repaired = [];

  HEADER_TO_LIST_FIELD_.forEach(function(item) {
    const col = firstColumn_(headerMap, item.headerAliases);
    if (!col) return;
    const values = lists[item.listField];
    if (!values || !values.length) return;

    const checkRange = sheet.getRange(startRow, col, 1, 1);
    const existingDv = typeof checkRange.getDataValidation === 'function' ? checkRange.getDataValidation() : null;
    const existingAllowed = extractAllowedValidationValues_(existingDv);

    if (!existingAllowed || !existingAllowed.length) {
      missing.push(item.listField);
      if (!dryRun && typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.newDataValidation === 'function') {
        const rule = SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build();
        sheet.getRange(startRow, col, numRows, 1).setDataValidation(rule);
        repaired.push(item.listField);
      } else if (!dryRun && typeof sheet.getRange(startRow, col, numRows, 1).setDataValidation === 'function') {
        // Allows harness/mock DataValidation testing without SpreadsheetApp.newDataValidation
        const mockRule = {
          getCriteriaType: function() { return 'VALUE_IN_LIST'; },
          getCriteriaValues: function() { return [values.slice()]; }
        };
        sheet.getRange(startRow, col, numRows, 1).setDataValidation(mockRule);
        repaired.push(item.listField);
      }
    }
  });

  return { missing: missing, repaired: repaired };
}

function inspectSheetProtections_(sheet) {
  if (typeof sheet.getProtections !== 'function' || typeof SpreadsheetApp === 'undefined' || !SpreadsheetApp.ProtectionType) {
    return { supported: false, count: 0, financeProtected: false };
  }
  try {
    const protections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE) || [];
    return {
      supported: true,
      count: protections.length,
      financeProtected: protections.length > 0
    };
  } catch (e) {
    return { supported: false, count: 0, financeProtected: false };
  }
}

function repairMissingProjectAdminColumn_(sheet, tplSheet, listsData, rt, dryRun) {
  const headerInfo = normalizeHeaderMap_(sheet);
  const map = headerInfo.map || {};
  if (firstColumn_(map, ['Project/Admin', 'Project / Admin', 'Project'])) {
    return { inserted: false, col: firstColumn_(map, ['Project/Admin', 'Project / Admin', 'Project']) };
  }
  const commentsCol = firstColumn_(map, ['Comments']);
  const claimDateCol = firstColumn_(map, ['Date of Claim / Reimbursement', 'Date of Claim']);
  if (!commentsCol) return { inserted: false, col: null };
  // Only insert when Project/Admin doesn't exist anywhere and Comments sits right before Finance (or at end of Team)
  const shouldInsert = !claimDateCol || claimDateCol === commentsCol + 1;
  if (!shouldInsert) return { inserted: false, col: null };
  if (dryRun) return { inserted: true, col: commentsCol + 1, dryRun: true };

  if (typeof sheet.insertColumnAfter === 'function') {
    sheet.insertColumnAfter(commentsCol);
  }
  const projCol = commentsCol + 1;
  sheet.getRange(2, projCol).setValue('Project/Admin');

  // Copy exact header, Row 3 separator/summary, and Row 4-500 style + dropdowns from template's Project/Admin (or Comments style)
  let copiedFromTpl = false;
  if (tplSheet && tplSheet.getName() !== sheet.getName()) {
    const tplMap = normalizeHeaderMap_(tplSheet).map || {};
    const tplProjCol = firstColumn_(tplMap, ['Project/Admin', 'Project / Admin', 'Project']);
    if (tplProjCol) {
      if (typeof tplSheet.getColumnWidth === 'function' && typeof sheet.setColumnWidth === 'function') {
        try { sheet.setColumnWidth(projCol, tplSheet.getColumnWidth(tplProjCol)); } catch (ignore) {}
      }
      const copyRows = Math.min(20, Math.max(4, sheet.getLastRow()));
      const srcHeader = tplSheet.getRange(1, tplProjCol, 3, 1);
      const dstHeader = sheet.getRange(1, projCol, 3, 1);
      if (typeof srcHeader.copyTo === 'function') {
        try { srcHeader.copyTo(dstHeader, { formatOnly: true }); } catch (ignore) {}
      }
      if (copyRows >= 4 && tplSheet.getLastRow() >= 4) {
        const srcDataCell = tplSheet.getRange(4, tplProjCol, 1, 1);
        const dstDataRange = sheet.getRange(4, projCol, Math.max(25, sheet.getLastRow() - 3), 1);
        if (typeof srcDataCell.copyTo === 'function') {
          try { srcDataCell.copyTo(dstDataRange, { formatOnly: true }); } catch (ignore) {}
        }
        const tplDv = typeof srcDataCell.getDataValidation === 'function' ? srcDataCell.getDataValidation() : null;
        if (tplDv && typeof dstDataRange.setDataValidation === 'function') {
          try { dstDataRange.setDataValidation(tplDv); } catch (ignore) {}
        }
      }
      copiedFromTpl = true;
    }
  }
  if (!copiedFromTpl) {
    const srcCmt = sheet.getRange(1, commentsCol, 3, 1);
    const dstProj = sheet.getRange(1, projCol, 3, 1);
    if (typeof srcCmt.copyTo === 'function') {
      try { srcCmt.copyTo(dstProj, { formatOnly: true }); } catch (ignore) {}
    }
    if (typeof sheet.setColumnWidth === 'function') {
      try { sheet.setColumnWidth(projCol, 240); } catch (ignore) {}
    }
  }
  // Ensure Project/Admin dropdown validation from SnapNPay_Lists applies even if template didn't have it
  const freshMap = normalizeHeaderMap_(sheet).map || {};
  ensureSheetDropdowns_(sheet, freshMap, listsData || {}, 4, Math.max(50, sheet.getLastRow(), 497), { dryRun: false });
  return { inserted: true, col: projCol };
}

function syncRow3AndFormattingFromTemplate_(sheet, tplSheet, rt) {
  if (!sheet || !tplSheet || sheet.getName() === tplSheet.getName()) return;
  const tplCols = Math.max(1, tplSheet.getLastColumn());
  const shCols = Math.max(1, sheet.getLastColumn());
  const commonCols = Math.min(tplCols, shCols);
  // Sync Row 3 visual format (borders, background, number formats) without overwriting existing data or valid formulas
  if (tplSheet.getLastRow() >= 3 && sheet.getLastRow() >= 3) {
    const tplR3 = tplSheet.getRange(3, 1, 1, commonCols);
    const shR3 = sheet.getRange(3, 1, 1, commonCols);
    if (typeof tplR3.copyTo === 'function') {
      try { tplR3.copyTo(shR3, { formatOnly: true }); } catch (ignore) {}
    }
    if (typeof tplSheet.getRowHeight === 'function' && typeof sheet.setRowHeight === 'function') {
      try { sheet.setRowHeight(3, tplSheet.getRowHeight(3)); } catch (ignore) {}
    }
  }
  // Sync column widths cleanly from template so long dropdown values & headers never look cramped
  if (typeof tplSheet.getColumnWidth === 'function' && typeof sheet.setColumnWidth === 'function') {
    for (let c = 1; c <= commonCols; c++) {
      try { sheet.setColumnWidth(c, tplSheet.getColumnWidth(c)); } catch (ignore) {}
    }
  }
}

function resyncRegistryRowsToEmployeeSheet_(sheet, ss, runtime) {
  if (!sheet || !ss || typeof findRegistryRecord_ !== 'function' || typeof normalizeHeaderMap_ !== 'function') return 0;
  const targetTab = String(sheet.getName() || '').trim().toLowerCase();
  if (!targetTab) return 0;
  const records = typeof listRegistryRecords_ === 'function'
    ? listRegistryRecords_(function(r) {
        const st = String(r.status || '').toUpperCase();
        return String(r.sheetName || '').trim().toLowerCase() === targetTab &&
          st !== 'DUPLICATE_REMOVED' && st !== 'DELETED_IN_SHEET' && st !== 'DELETED_BY_ADMIN';
      }, 200, ss)
    : [];
  if (!records.length) return 0;

  const headerInfo = normalizeHeaderMap_(sheet);
  const map = headerInfo.map || {};
  const commentsCol = firstColumn_(map, ['Comments']);
  const amtCol = firstColumn_(map, ['Amount (INR)']);
  const noteCol = commentsCol || amtCol || 1;
  const lastRow = sheet.getLastRow();
  let notesGrid = [];
  if (lastRow >= 4 && typeof sheet.getRange(4, noteCol, lastRow - 3, 1).getNotes === 'function') {
    notesGrid = sheet.getRange(4, noteCol, lastRow - 3, 1).getNotes();
  }

  let syncedCount = 0;
  const sym = (runtime && runtime.organization && runtime.organization.currency_symbol) || '₹';
  records.forEach(function(rec) {
    let rowNum = Number(rec.targetRow || 0);
    if (rowNum < 4 || rowNum > lastRow) {
      const tag = '[SnapNPay ' + rec.reimbursementId + ']';
      for (let i = 0; i < notesGrid.length; i++) {
        if (String(notesGrid[i][0] || '').indexOf(tag) !== -1) {
          rowNum = i + 4;
          break;
        }
      }
    }
    if (rowNum < 4 || rowNum > sheet.getLastRow()) return;
    const primaryEnd = getPrimaryEndColumn_(map, headerInfo.row1Map, headerInfo.headerRow);
    const fmls = typeof sheet.getRange(rowNum, 1, 1, Math.max(1, primaryEnd)).getFormulas === 'function'
      ? (sheet.getRange(rowNum, 1, 1, Math.max(1, primaryEnd)).getFormulas()[0] || [])
      : [];
    const safeWrite = function(aliases, val) {
      const col = firstColumn_(map, aliases);
      if (!col || val === undefined || val === null || val === '') return;
      if (String(fmls[col - 1] || '').trim().indexOf('=') === 0) return;
      const cell = sheet.getRange(rowNum, col);
      try {
        cell.setValue(val);
      } catch (e) {
        if (/data validation/i.test(String(e && e.message || e)) && typeof cell.clearDataValidation === 'function') {
          try { cell.clearDataValidation(); } catch (ignore) {}
          cell.setValue(val);
        }
      }
    };

    if (rec.expenseDate && typeof parseLocalDate_ === 'function') {
      try { safeWrite(['Date', 'Date of Expense'], parseLocalDate_(rec.expenseDate)); } catch (ignore) {}
    }
    safeWrite(['Type of Expense'], rec.expenseType);
    safeWrite(['Location'], rec.location);
    safeWrite(['CCI Name'], rec.cciName);
    safeWrite(['Mode of Transport'], rec.modeOfTransport);
    safeWrite(['Expense Details'], rec.expenseDetails);
    if (Number(rec.enteredAmount) > 0) safeWrite(['Amount (INR)'], Number(rec.enteredAmount));
    safeWrite(['Project/Admin'], rec.projectAdmin);

    if (commentsCol && String(fmls[commentsCol - 1] || '').trim().indexOf('=') !== 0) {
      const rawCmt = String(rec.comments || '');
      const cleanCmt = rawCmt.replace(/\[Photo:\s*https?:\/\/[^\]\s]+\]/gi, '').replace(/\s{2,}/g, ' ').trim();
      const photoMatch = rawCmt.match(/\[Photo:\s*(https?:\/\/[^\]\s]+)\]/i);
      const cmtUrl = String(rec.commentUrl || (photoMatch ? photoMatch[1] : '') || '').trim();
      const displayCmt = cleanCmt || (cmtUrl ? 'Comment Photo Attached' : '');
      const cCell = sheet.getRange(rowNum, commentsCol);
      if (cmtUrl && /^https?:\/\//i.test(cmtUrl) && typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.newRichTextValue === 'function') {
        const rtv = SpreadsheetApp.newRichTextValue().setText(displayCmt).setLinkUrl(0, displayCmt.length, cmtUrl).build();
        cCell.setRichTextValue(rtv);
      } else if (displayCmt) {
        cCell.setValue(displayCmt);
      }
    }
    if (typeof buildEmployeeRowNote_ === 'function') {
      const checkUp = String(rec.amountCheck || 'PENDING').toUpperCase();
      const billCnt = String(rec.driveUrl || '').split(/\n+/).map(function(s) { return s.trim(); }).filter(Boolean).length;
      const photoM = String(rec.comments || '').match(/\[Photo:\s*(https?:\/\/[^\]\s]+)\]/i);
      const cUrl = String(rec.commentUrl || (photoM ? photoM[1] : '') || '').trim();
      const noteText = buildEmployeeRowNote_({
        reimbursementId: rec.reimbursementId,
        statusLabel: checkUp === 'MATCH' ? 'APPROVED (MATCH)' : checkUp,
        enteredLabel: typeof formatMoney_ === 'function' ? formatMoney_(Number(rec.enteredAmount || 0), sym) : (sym + Number(rec.enteredAmount || 0).toFixed(2)),
        billFilePart: billCnt > 0 ? ('Bill File: ' + (billCnt === 1 ? 'Attached' : billCnt + ' attached')) : 'Bill File: None',
        ocrDetailPart: checkUp === 'MATCH' ? 'Approved (' + sym + Number(rec.enteredAmount || 0).toFixed(2) + ')' : 'OCR Amount: Manual Review',
        gpayUrl: String(rec.gpayUrl || ''),
        commentUrl: cUrl,
        amountResult: { provider: rec.ocrProvider || 'MANUAL' }
      });
      sheet.getRange(rowNum, noteCol).setNote(noteText);
    }
    syncedCount++;
  });
  return syncedCount;
}

function ensureSheetStructure(sheet, templateSheet, options) {
  const opts = options || {};
  const dryRun = opts.dryRun !== false;
  const ss = opts.ss || getMainSpreadsheet_();
  const rt = opts.runtime || getRuntimeSettings_(ss);
  const tplSheetObj = templateSheet || findCanonicalTemplateSheetObj_(ss, rt);
  const templateMeta = opts.templateMeta || (tplSheetObj ? extractTemplateMetadataFromSheet_(tplSheetObj) : detectTemplateSheet_(ss, rt));
  let listsData = opts.listsData || null;
  if (!listsData) {
    try {
      listsData = getLists(ss);
    } catch (e) {
      listsData = { lists: {}, lookup: {} };
    }
  }

  let projRepair = { inserted: false, col: null };
  if (firstColumn_(normalizeHeaderMap_(sheet).map || {}, ['Comments']) && !firstColumn_(normalizeHeaderMap_(sheet).map || {}, ['Project/Admin', 'Project / Admin', 'Project'])) {
    projRepair = repairMissingProjectAdminColumn_(sheet, tplSheetObj, listsData, rt, dryRun);
  }

  const headerInfo = normalizeHeaderMap_(sheet);
  const map = headerInfo.map;
  const missingHeaders = [];
  const repairedHeaders = [];
  if (projRepair.inserted && !dryRun) repairedHeaders.push('Project/Admin');
  if (projRepair.inserted && dryRun) missingHeaders.push({ col: projRepair.col || 11, header: 'Project/Admin' });

  // Check expected headers from canonical/fallback template
  const expectedHeaders = templateMeta.headers || FALLBACK_TEMPLATE_SCHEMA_.row2;
  expectedHeaders.forEach(function(hName, idx) {
    const clean = String(hName || '').trim();
    if (!clean) return;
    const norm = normalizeHeader_(clean);
    const colNum = idx + 1;
    // Only consider missing if neither in Row 2 nor Row 1 summary
    if (!map[norm] && !(headerInfo.row1Map && headerInfo.row1Map[norm])) {
      // Check if this cell at (2, colNum) is empty (safe to restore header without colliding)
      const cellVal = headerInfo.headerRow[idx];
      if (cellVal === '' || cellVal === null || cellVal === undefined) {
        missingHeaders.push({ col: colNum, header: clean });
        if (!dryRun) {
          sheet.getRange(2, colNum).setValue(clean);
          repairedHeaders.push(clean);
        }
      }
    }
  });

  if (missingHeaders.length) {
    appendNote_({
      severity: NOTE_SEVERITY.WARNING,
      category: NOTE_CATEGORY.HEADER_REPAIRED,
      sheetName: sheet.getName(),
      sheetRow: 2,
      operation: 'ensureSheetStructure',
      errorCode: 'HEADER_MISSING',
      message: 'Missing header(s): ' + missingHeaders.map(function(x) { return x.header; }).join(', '),
      details: dryRun ? 'Dry-run detected missing headers.' : 'Restored headers in Row 2.',
      resolved: !dryRun
    }, ss);
  }

  const freshHeaderInfo = (!dryRun && repairedHeaders.length) ? normalizeHeaderMap_(sheet) : headerInfo;
  const formulaRes = ensureSheetFormulas(sheet, templateMeta, {
    dryRun: dryRun,
    runtime: rt,
    forceFormulaRepair: opts.forceFormulaRepair,
    ss: ss
  });

  const dropdownRes = ensureSheetDropdowns_(sheet, freshHeaderInfo.map, listsData, rt.app.minEmployeeDataRow || 4, 497, {
    dryRun: dryRun
  });

  if (dropdownRes.missing.length) {
    appendNote_({
      severity: NOTE_SEVERITY.WARNING,
      category: NOTE_CATEGORY.DROPDOWN_MISSING,
      sheetName: sheet.getName(),
      sheetRow: rt.app.minEmployeeDataRow || 4,
      operation: 'ensureSheetStructure',
      errorCode: 'DROPDOWN_MISSING',
      message: 'Missing dropdown validation for: ' + dropdownRes.missing.join(', '),
      details: dryRun ? 'Dry-run detected missing validations.' : 'Applied SnapNPay_Lists validations.',
      resolved: !dryRun
    }, ss);
  }

  const freezeNeeded = typeof sheet.getFrozenRows === 'function' ? sheet.getFrozenRows() < 2 : false;
  if (freezeNeeded && !dryRun && typeof sheet.setFrozenRows === 'function') {
    sheet.setFrozenRows(2);
  }

  if (!dryRun) {
    syncRow3AndFormattingFromTemplate_(sheet, tplSheetObj, rt);
    applyTeamHeaderFormatting(sheet, templateMeta.teamColumns || FALLBACK_TEMPLATE_SCHEMA_.teamColumns, rt);
    applyFinanceHeaderFormatting(sheet, templateMeta.financeColumns || FALLBACK_TEMPLATE_SCHEMA_.financeColumns, rt);
    applyConsistentNumberFormats_(sheet, freshHeaderInfo.map, rt.app.minEmployeeDataRow || 4, 497, rt.organization.currency_symbol || '₹');
    resyncRegistryRowsToEmployeeSheet_(sheet, ss, rt);
  }

  const protectionInfo = inspectSheetProtections_(sheet);

  return {
    sheetName: sheet.getName(),
    dryRun: dryRun,
    missingHeaders: missingHeaders,
    repairedHeaders: repairedHeaders,
    missingFormulas: formulaRes.missing,
    modifiedFormulas: formulaRes.modified,
    repairedFormulas: formulaRes.repaired,
    missingDropdowns: dropdownRes.missing,
    repairedDropdowns: dropdownRes.repaired,
    freezeNeeded: freezeNeeded,
    protection: protectionInfo
  };
}

function buildSheetFromFallbackSchema_(ss, cleanName, rt) {
  const sh = ss.insertSheet(cleanName);
  sh.getRange(1, 1, 1, FALLBACK_TEMPLATE_SCHEMA_.row1.length).setValues([FALLBACK_TEMPLATE_SCHEMA_.row1]);
  sh.getRange(2, 1, 1, FALLBACK_TEMPLATE_SCHEMA_.row2.length).setValues([FALLBACK_TEMPLATE_SCHEMA_.row2]);
  FALLBACK_TEMPLATE_SCHEMA_.formulas.forEach(function(def) {
    sh.getRange(def.row, def.col).setFormula(def.formula);
  });
  if (typeof sh.setFrozenRows === 'function') sh.setFrozenRows(2);

  applyTeamHeaderFormatting(sh, FALLBACK_TEMPLATE_SCHEMA_.teamColumns, rt);
  applyFinanceHeaderFormatting(sh, FALLBACK_TEMPLATE_SCHEMA_.financeColumns, rt);
  applyConsistentNumberFormats_(sh, normalizeHeaderMap_(sh).map, 4, 497, (rt && rt.organization && rt.organization.currency_symbol) || '₹');

  try {
    const listsData = getLists(ss);
    ensureSheetDropdowns_(sh, normalizeHeaderMap_(sh).map, listsData, 4, 497, { dryRun: false });
  } catch (ignore) {}
  return sh;
}

function isTabWithoutSubmittedExpenses_(ss, sheet, minDataRow) {
  if (!sheet) return false;
  const name = String(sheet.getName() || '').trim();
  if (!name || name.indexOf('SnapNPay_') === 0 || /template/i.test(name)) return false;

  const dataFloor = Math.max(3, Number(minDataRow || 4));
  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(1, sheet.getLastColumn());
  if (lastRow >= dataFloor) {
    const vals = sheet.getRange(dataFloor, 1, lastRow - dataFloor + 1, lastCol).getValues();
    for (let r = 0; r < vals.length; r++) {
      for (let c = 0; c < vals[r].length; c++) {
        const v = vals[r][c];
        if (v !== '' && v !== null && v !== undefined) {
          return false;
        }
      }
    }
  }

  if (ss && typeof ss.getSheetByName === 'function') {
    const regSh = ss.getSheetByName(typeof SHEETS !== 'undefined' ? SHEETS.REGISTRY : 'SnapNPay_Registry');
    if (regSh && regSh.getLastRow() >= 2) {
      const regLastCol = Math.max(1, regSh.getLastColumn());
      const regHeaders = regSh.getRange(1, 1, 1, regLastCol).getValues()[0];
      const regMap = typeof buildHeaderIndexMap_ === 'function' ? buildHeaderIndexMap_(regHeaders) : {};
      const sheetCol = regMap['sheetname'];
      const statusCol = regMap['status'];
      if (sheetCol !== undefined) {
        const regRows = regSh.getRange(2, 1, regSh.getLastRow() - 1, regLastCol).getValues();
        const normTarget = name.toLowerCase();
        for (let i = 0; i < regRows.length; i++) {
          const rowSheet = String(regRows[i][sheetCol] || '').trim().toLowerCase();
          const rowStatus = statusCol !== undefined ? String(regRows[i][statusCol] || '').trim().toUpperCase() : '';
          if (rowSheet === normTarget && rowStatus !== 'DELETED_BY_ADMIN') {
            return false;
          }
        }
      }
    }
  }

  return true;
}

function syncUserDriveHeaderLinksIfConfigured_(sheet, user, ss, clearForeignWhenEmptyTab) {
  if (!sheet || !user || typeof applyDriveHeaderLinksToSheet_ !== 'function') return 0;
  const keyName = String(user.name || user.sheetName || '').trim().toLowerCase();
  const sheetKey = String(user.sheetName || '').trim().toLowerCase();
  const billsFallback = typeof CANONICAL_BILLS_FOLDERS_ !== 'undefined'
    ? (CANONICAL_BILLS_FOLDERS_[sheetKey] || CANONICAL_BILLS_FOLDERS_[keyName] || '')
    : '';
  const notesFallback = typeof CANONICAL_NOTES_FOLDERS_ !== 'undefined'
    ? (CANONICAL_NOTES_FOLDERS_[sheetKey] || CANONICAL_NOTES_FOLDERS_[keyName] || '')
    : '';
  const billsId = user.driveFolderId || billsFallback || '';
  const notesId = user.notesFolderId || notesFallback || '';
  const isEmpty = ss ? isTabWithoutSubmittedExpenses_(ss, sheet, 4) : false;
  if (isEmpty) {
    clearNonFormulaSampleRowsOnNewTab_(sheet, 2, 4);
  }
  return applyDriveHeaderLinksToSheet_(sheet, billsId, notesId, Boolean(clearForeignWhenEmptyTab || isEmpty));
}

function clearNonFormulaSampleRowsOnNewTab_(createdSheet, headerRow, minDataRow) {
  if (!createdSheet) return;
  const lastRow = createdSheet.getLastRow();
  const lastCol = Math.max(1, createdSheet.getLastColumn());
  const hdrRow = Math.max(1, Number(headerRow || 2));
  const dataFloor = Math.max(hdrRow + 1, Number(minDataRow || 4));

  // Preserve summary/formula cells in Row 3 (between headerRow and minDataRow),
  // while clearing hardcoded template sample values (e.g. "Apr 7, 2026" / "8000").
  for (let r = hdrRow + 1; r < dataFloor; r++) {
    if (r > lastRow) break;
    const rng = createdSheet.getRange(r, 1, 1, lastCol);
    const vals = rng.getValues()[0] || [];
    const fmls = typeof rng.getFormulas === 'function' ? (rng.getFormulas()[0] || []) : [];
    for (let c = 0; c < lastCol; c++) {
      const hasFormula = Boolean(String(fmls[c] || '').trim());
      const hasVal = vals[c] !== '' && vals[c] !== null && vals[c] !== undefined;
      if (!hasFormula && hasVal) {
        const cell = createdSheet.getRange(r, c + 1);
        cell.clearContent();
        if (typeof cell.clearNote === 'function') cell.clearNote();
      }
    }
  }

  if (lastRow >= dataFloor) {
    const clearRange = createdSheet.getRange(dataFloor, 1, lastRow - dataFloor + 1, lastCol);
    clearRange.clearContent();
    if (typeof clearRange.clearNote === 'function') clearRange.clearNote();
  }
}

/**
 * Concurrency-safe check + creation of missing employee tab.
 */
function ensureEmployeeTabReady_(user, runtime, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const rt = runtime || getRuntimeSettings_(spreadsheet);
  if (!user || !user.sheetName) {
    throw new Error('Employee SheetName is not mapped in SnapNPay_Users.');
  }

  const existingQuick = findSheetByNameCompat_(spreadsheet, user.sheetName);
  if (existingQuick) {
    // Existing tab: never clear existing expense rows; repair empty-tab template artifacts & header Drive links.
    syncUserDriveHeaderLinksIfConfigured_(existingQuick, user, spreadsheet, false);
    return { sheet: existingQuick, created: false, sheetName: existingQuick.getName() };
  }

  if (rt.app && rt.app.autoCreateMissingTab === false) {
    throw new Error('Employee sheet "' + user.sheetName + '" does not exist and automatic creation is disabled.');
  }

  return withScriptLock_(function() {
    const existingLocked = findSheetByNameCompat_(spreadsheet, user.sheetName);
    if (existingLocked) {
      syncUserDriveHeaderLinksIfConfigured_(existingLocked, user, spreadsheet, false);
      return { sheet: existingLocked, created: false, sheetName: existingLocked.getName() };
    }

    const templateMeta = detectTemplateSheet_(spreadsheet, rt);
    if (!templateMeta.found && templateMeta.blocked) {
      throw new Error('Canonical template "' + templateMeta.templateName + '" is missing and FALLBACK_TEMPLATE_ENABLED is false.');
    }

    appendNote_({
      severity: NOTE_SEVERITY.INFO,
      category: NOTE_CATEGORY.SHEET_MISSING,
      employeeEmail: user.email,
      sheetName: user.sheetName,
      operation: 'ensureEmployeeTabReady',
      errorCode: 'SHEET_MISSING',
      message: 'Employee tab "' + user.sheetName + '" did not exist; creating from ' + templateMeta.templateName,
      resolved: true
    }, spreadsheet);

    let createdSheet;
    const tplSheet = findCanonicalTemplateSheetObj_(spreadsheet, rt, templateMeta.templateName);
    if (tplSheet && typeof tplSheet.copyTo === 'function') {
      createdSheet = tplSheet.copyTo(spreadsheet);
      createdSheet.setName(user.sheetName);
      const minDataRow = (rt.app && rt.app.minEmployeeDataRow) || 4;
      clearNonFormulaSampleRowsOnNewTab_(createdSheet, templateMeta.headerRow || 2, minDataRow);
      if (typeof createdSheet.setFrozenRows === 'function' && templateMeta.frozenRows) {
        createdSheet.setFrozenRows(templateMeta.frozenRows);
      }
      // Guarantee new tab has Project/Admin, Row 3 format/formulas, and all active dropdowns without altering template colors
      try {
        ensureSheetStructure(createdSheet, tplSheet, {
          dryRun: false,
          ss: spreadsheet,
          runtime: rt,
          forceFormulaRepair: true
        });
      } catch (ignoreEnsure) {}
    } else {
      createdSheet = buildSheetFromFallbackSchema_(spreadsheet, user.sheetName, rt);
    }

    if (typeof applyDriveHeaderLinksToSheet_ === 'function') {
      const keyName = String(user.name || user.sheetName || '').trim().toLowerCase();
      const sheetKey = String(user.sheetName || '').trim().toLowerCase();
      const billsFallback = typeof CANONICAL_BILLS_FOLDERS_ !== 'undefined'
        ? (CANONICAL_BILLS_FOLDERS_[sheetKey] || CANONICAL_BILLS_FOLDERS_[keyName] || '')
        : '';
      const notesFallback = typeof CANONICAL_NOTES_FOLDERS_ !== 'undefined'
        ? (CANONICAL_NOTES_FOLDERS_[sheetKey] || CANONICAL_NOTES_FOLDERS_[keyName] || '')
        : '';
      applyDriveHeaderLinksToSheet_(
        createdSheet,
        user.driveFolderId || billsFallback || '',
        user.notesFolderId || notesFallback || '',
        true
      );
    }

    appendNote_({
      severity: NOTE_SEVERITY.INFO,
      category: NOTE_CATEGORY.SHEET_CREATED,
      employeeEmail: user.email,
      sheetName: createdSheet.getName(),
      operation: 'ensureEmployeeTabReady',
      errorCode: 'SHEET_CREATED',
      message: 'Created employee tab "' + createdSheet.getName() + '" from ' + templateMeta.templateName,
      resolved: true
    }, spreadsheet);

    if (typeof appendAudit_ === 'function') {
      appendAudit_('SYSTEM-SHEET', user.email, 'TAB_CREATED', '', createdSheet.getName(), 'Auto-created from ' + templateMeta.templateName, spreadsheet);
    }

    if (typeof sendTemplatedNotification_ === 'function') {
      try {
        sendTemplatedNotification_('SUBMISSION_SYNCED', user, {
          reimbursementId: 'TAB-' + createdSheet.getName(),
          status: 'TAB_CREATED',
          sheetName: createdSheet.getName(),
          targetRow: 4,
          portalUrl: 'https://websnapnpay.vercel.app/',
          details: 'Created missing employee sheet tab "' + createdSheet.getName() + '" from template "' + templateMeta.templateName + '".'
        }, rt, spreadsheet);
      } catch (ignoreNotify) {}
    }

    return { sheet: createdSheet, created: true, sheetName: createdSheet.getName() };
  });
}

function analyzeWorkbookReport_(ss, rt) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const runtime = rt || getRuntimeSettings_(spreadsheet);
  const templateMeta = detectTemplateSheet_(spreadsheet, runtime, true);
  const users = getAllUsers_(spreadsheet);
  const activeUserSheets = {};
  users.forEach(function(u) {
    if (u.sheetName) activeUserSheets[u.sheetName.trim().toLowerCase()] = true;
  });

  let listsData = { lists: {}, lookup: {} };
  let listsOk = true;
  try {
    listsData = getLists(spreadsheet, true);
  } catch (e) {
    listsOk = false;
  }

  const sheets = typeof spreadsheet.getSheets === 'function' ? spreadsheet.getSheets() : [];
  const analyzedSheets = [];
  const missingTabs = [];

  sheets.forEach(function(sh) {
    const cls = classifySheet_(sh, templateMeta, activeUserSheets, runtime);
    if (cls === 'SYSTEM') return;

    const entry = {
      name: sh.getName(),
      classification: cls,
      rows: sh.getLastRow(),
      cols: sh.getLastColumn()
    };

    if (cls === 'CANONICAL' || cls === 'LEGACY') {
      const check = ensureSheetStructure(sh, null, {
        dryRun: true,
        ss: spreadsheet,
        runtime: runtime,
        templateMeta: templateMeta,
        listsData: listsData
      });
      entry.missingHeaders = check.missingHeaders.map(function(x) { return x.header; });
      entry.missingFormulas = check.missingFormulas.map(function(x) { return x.label; });
      entry.modifiedFormulas = check.modifiedFormulas;
      entry.missingDropdowns = check.missingDropdowns;
      entry.protection = check.protection;
    }
    analyzedSheets.push(entry);
  });

  users.forEach(function(u) {
    if (!u.active) return;
    if (!u.sheetName || !findSheetByNameCompat_(spreadsheet, u.sheetName)) {
      missingTabs.push({ email: u.email, name: u.name, expectedSheetName: u.sheetName || '(blank)' });
    }
  });

  return {
    detectedTemplate: templateMeta,
    listsOk: listsOk,
    listCategories: Object.keys(listsData.lists || {}),
    employeeSheets: analyzedSheets,
    missingTabs: missingTabs,
    financeColumns: templateMeta.financeColumns || [],
    cacheStats: getCacheStats_()
  };
}

function ensureSheetHeaders(sheet, templateMeta, options) {
  const opts = options || {};
  const dryRun = opts.dryRun !== false;
  const headerInfo = normalizeHeaderMap_(sheet);
  const expected = (templateMeta && templateMeta.headers) || FALLBACK_TEMPLATE_SCHEMA_.row2;
  const missing = [];
  const repaired = [];
  expected.forEach(function(hName, idx) {
    const clean = String(hName || '').trim();
    if (!clean) return;
    const norm = normalizeHeader_(clean);
    if (!headerInfo.map[norm] && !(headerInfo.row1Map && headerInfo.row1Map[norm])) {
      const cellVal = headerInfo.headerRow[idx];
      if (cellVal === '' || cellVal === null || cellVal === undefined) {
        missing.push({ col: idx + 1, header: clean });
        if (!dryRun) {
          sheet.getRange(2, idx + 1).setValue(clean);
          repaired.push(clean);
        }
      }
    }
  });
  return { missing: missing, repaired: repaired };
}

function ensureDropdowns(sheet, headerMap, listsData, startRow, numRows, options) {
  return ensureSheetDropdowns_(sheet, headerMap, listsData, startRow || 4, numRows || 497, options);
}

function ensureFormulas(sheet, templateMeta, options) {
  return ensureSheetFormulas(sheet, templateMeta, options);
}
