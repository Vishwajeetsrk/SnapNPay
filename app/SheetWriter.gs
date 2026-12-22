/**
 * SnapNPay - Sheet Zero-Overwrite Transaction Writer
 *
 * NON-NEGOTIABLE RULES:
 * - Never overwrite an existing filled row (data, formula, hyperlink, finance, summary, or footer).
 * - Detect summary rows (e.g. "₹4,779.00", "Total", "=SUM(...)") and footer/date-range rows
 *   (e.g. "6 May - 8 June") before choosing a target row.
 * - If no blank transaction row exists before a summary/footer block, INSERT a new row
 *   immediately before the summary/footer block and copy formatting safely.
 * - If uncertain, return SAFE_WRITE_BLOCKED and stop without writing.
 */

const DEFAULT_SUMMARY_MARKERS_ = [
  'total',
  'total expense',
  'total claimed',
  'difference',
  'summary',
  'grand total',
  'date range',
  'sub total',
  'subtotal'
];

const DATE_RANGE_FOOTER_RE_ = /\b\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{2,4})?\s*[-–—to]+\s*\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{2,4})?\b/i;
const RAISED_FOOTER_RE_ = /^\s*(raised\s+on|prepared\s+on|submitted\s+on|total\s+as\s+on)\b/i;

function getSummaryFooterMarkers_(rt) {
  const custom = rt && rt.app && Array.isArray(rt.app.summaryFooterMarkers) && rt.app.summaryFooterMarkers.length
    ? rt.app.summaryFooterMarkers
    : null;
  return custom || DEFAULT_SUMMARY_MARKERS_;
}

function isCellNonEmpty_(val, formula, note) {
  if (formula !== undefined && formula !== null && String(formula).trim() !== '') return true;
  if (note !== undefined && note !== null && String(note).trim() !== '') return true;
  if (val === undefined || val === null) return false;
  if (val instanceof Date) return true;
  if (typeof val === 'number') return true;
  if (typeof val === 'boolean') return true;
  return String(val).trim() !== '';
}

function detectSummaryRow(rowValues, rowFormulas, rt) {
  const markers = getSummaryFooterMarkers_(rt);
  const vals = rowValues || [];
  const fmls = rowFormulas || [];

  for (let c = 0; c < Math.max(vals.length, fmls.length); c++) {
    const f = String(fmls[c] || '').trim().toUpperCase();
    if (f && (/SUM\s*\(|SUBTOTAL\s*\(/i.test(f))) {
      return { isSummary: true, reason: 'Summary formula detected (' + f + ')' };
    }
  }
  const hasLeadDate = vals[0] instanceof Date || /^\d{4}-\d{2}-\d{2}$/.test(String(vals[0] || '').trim());
  for (let c = 0; c < Math.max(vals.length, fmls.length); c++) {
    const raw = String(vals[c] || '').trim().toLowerCase();
    if (!raw) continue;
    // Skip Expense Details/Comments text on a real dated transaction row (e.g. "Total lunch")
    if (hasLeadDate && c >= 4) continue;
    for (let m = 0; m < markers.length; m++) {
      if (raw === markers[m] || raw.indexOf(markers[m] + ':') === 0 || raw.indexOf(markers[m] + ' ') === 0) {
        return { isSummary: true, reason: 'Summary keyword detected ("' + vals[c] + '")' };
      }
    }
  }
  return { isSummary: false, reason: '' };
}

function detectFooterRow(rowValues, rowFormulas, rt) {
  const vals = rowValues || [];
  const fmls = rowFormulas || [];
  let nonEmptyCount = 0;
  let hasNumericTotalOnly = false;
  let hasDateRangeText = false;
  let hasRaisedFooterText = false;

  for (let c = 0; c < Math.max(vals.length, fmls.length); c++) {
    const v = vals[c];
    const f = fmls[c];
    if (!isCellNonEmpty_(v, f)) continue;
    nonEmptyCount++;
    const str = String(v || '').trim();
    if (DATE_RANGE_FOOTER_RE_.test(str)) {
      hasDateRangeText = true;
    }
    if (RAISED_FOOTER_RE_.test(str)) {
      hasRaisedFooterText = true;
    }
    if (c >= 4 && typeof v === 'number' && !isCellNonEmpty_(vals[0], fmls[0]) && !isCellNonEmpty_(vals[1], fmls[1])) {
      hasNumericTotalOnly = true;
    }
  }

  if ((hasDateRangeText || hasRaisedFooterText) && !isCellNonEmpty_(vals[0], fmls[0])) {
    return { isFooter: true, reason: hasRaisedFooterText ? 'Raised/summary footer row detected' : 'Date-range footer row detected' };
  }
  // Standalone total/amount value in amount/summary columns with empty Date & Type columns
  if (nonEmptyCount <= 2 && hasNumericTotalOnly && !isCellNonEmpty_(vals[0], fmls[0]) && !isCellNonEmpty_(vals[1], fmls[1])) {
    return { isFooter: true, reason: 'Standalone summary amount row detected' };
  }
  return { isFooter: false, reason: '' };
}

function copyTransactionFormatting(sheet, sourceRow, targetRow, numCols) {
  if (!sheet || !sourceRow || !targetRow || sourceRow === targetRow) return;
  const cols = Math.max(1, numCols || sheet.getLastColumn() || 11);
  const srcRange = sheet.getRange(sourceRow, 1, 1, cols);
  const dstRange = sheet.getRange(targetRow, 1, 1, cols);

  if (typeof srcRange.copyTo === 'function') {
    try {
      srcRange.copyTo(dstRange, { formatOnly: true });
    } catch (e) {
      // Fallback for mocks
    }
  }
  if (typeof srcRange.getDataValidations === 'function' && typeof dstRange.setDataValidations === 'function') {
    try {
      dstRange.setDataValidations(srcRange.getDataValidations());
    } catch (ignore) {}
  } else if (typeof srcRange.getDataValidations === 'function' && typeof sheet.getRange === 'function') {
    try {
      const dvs = srcRange.getDataValidations()[0] || [];
      dvs.forEach(function(dv, idx) {
        if (dv && typeof sheet.getRange(targetRow, idx + 1).setDataValidation === 'function') {
          sheet.getRange(targetRow, idx + 1).setDataValidation(dv);
        }
      });
    } catch (ignore) {}
  }
  if (typeof sheet.getRowHeight === 'function' && typeof sheet.setRowHeight === 'function') {
    try {
      sheet.setRowHeight(targetRow, sheet.getRowHeight(sourceRow));
    } catch (ignore) {}
  }
}

function insertSafeTransactionRow(sheet, insertAtRow, templateRow, numCols) {
  if (typeof sheet.insertRowBefore === 'function') {
    sheet.insertRowBefore(insertAtRow);
    const srcRow = templateRow >= insertAtRow ? templateRow + 1 : templateRow;
    copyTransactionFormatting(sheet, srcRow, insertAtRow, numCols);
    return insertAtRow;
  }
  return insertAtRow;
}

/**
 * Finds a guaranteed blank transaction row or inserts a new row before summary/footer blocks.
 * Never overwrites occupied rows, summaries, formulas, or footers.
 */
function findWritableTransactionRow(sheet, primaryEndColumn, minDataRow, rt) {
  const floorRow = Math.max(3, Number(minDataRow || 4));
  const sheetLastCol = typeof sheet.getLastColumn === 'function' ? Number(sheet.getLastColumn() || 0) : 0;
  const scanCols = Math.max(1, primaryEndColumn || 15, sheetLastCol);
  const lastRow = Math.max(sheet.getLastRow(), floorRow - 1);

  if (lastRow < floorRow) {
    return { ok: true, mode: 'USE_BLANK', row: floorRow, templateRow: floorRow - 1 };
  }

  const rowCount = lastRow - floorRow + 1;
  const range = sheet.getRange(floorRow, 1, rowCount, scanCols);
  const values = range.getValues();
  const formulas = typeof range.getFormulas === 'function' ? range.getFormulas() : [];
  const notes = typeof range.getNotes === 'function' ? range.getNotes() : [];

  // 1. Scan bottom-up to detect any trailing summary/footer block at the bottom of the table.
  let trailingBoundaryRow = null;
  let boundaryReason = '';
  let lastOccupiedBeforeBoundary = floorRow - 1;

  for (let i = values.length - 1; i >= 0; i--) {
    const rowNum = floorRow + i;
    const rVals = values[i] || [];
    const rFmls = formulas[i] || [];
    const rNotes = notes[i] || [];
    const occupied = rVals.some(function(v, colIdx) {
      return isCellNonEmpty_(v, rFmls[colIdx], rNotes[colIdx]);
    });
    if (!occupied) continue;

    const sumCheck = detectSummaryRow(rVals, rFmls, rt);
    const footCheck = detectFooterRow(rVals, rFmls, rt);
    if (sumCheck.isSummary || footCheck.isFooter) {
      trailingBoundaryRow = rowNum;
      boundaryReason = sumCheck.reason || footCheck.reason;
      continue;
    }

    lastOccupiedBeforeBoundary = rowNum;
    break;
  }

  if (trailingBoundaryRow !== null) {
    if (trailingBoundaryRow === floorRow && lastOccupiedBeforeBoundary < floorRow) {
      return {
        ok: false,
        mode: 'BLOCKED',
        errorCode: 'SAFE_WRITE_BLOCKED',
        reason: 'Potential existing finance/summary row detected at row ' + trailingBoundaryRow + ' (' + boundaryReason + ').'
      };
    }
    const candidate = lastOccupiedBeforeBoundary + 1;
    if (candidate < trailingBoundaryRow) {
      return {
        ok: true,
        mode: 'USE_BLANK',
        row: candidate,
        summaryRow: trailingBoundaryRow,
        templateRow: Math.max(floorRow, lastOccupiedBeforeBoundary)
      };
    }
    return {
      ok: true,
      mode: 'INSERT_BEFORE',
      row: trailingBoundaryRow,
      summaryRow: trailingBoundaryRow,
      boundaryReason: boundaryReason,
      templateRow: Math.max(floorRow, lastOccupiedBeforeBoundary)
    };
  }

  // 2. No trailing summary/footer block: append strictly after the last occupied primary row.
  return {
    ok: true,
    mode: 'USE_BLANK',
    row: lastOccupiedBeforeBoundary + 1,
    templateRow: Math.max(floorRow, lastOccupiedBeforeBoundary)
  };
}

const SheetWriter = {
  findWritableTransactionRow: findWritableTransactionRow,
  detectSummaryRow: detectSummaryRow,
  detectFooterRow: detectFooterRow,
  insertSafeTransactionRow: insertSafeTransactionRow,
  copyTransactionFormatting: copyTransactionFormatting
};
