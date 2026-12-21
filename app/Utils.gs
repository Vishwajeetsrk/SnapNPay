/**
 * SnapNPay - Shared Utilities
 */

function normalizeEmail_(value) {
  return String(value || '').trim().toLowerCase();
}

/**
 * Accepts either a raw Google Drive / Google Sheets ID or a full Google Drive / Docs URL
 * and returns only the clean ID.
 */
function extractDriveId_(value, strictUrl) {
  const raw = String(value || '').trim().replace(/^[\s(\["']+|[\s)\]"'.,;]+$/g, '');
  if (!raw) return '';

  const patterns = [
    /\/folders\/([a-zA-Z0-9_-]{6,})/i,
    /\/d\/([a-zA-Z0-9_-]{6,})/i,
    /[?&]id=([a-zA-Z0-9_-]{6,})/i
  ];
  for (let i = 0; i < patterns.length; i++) {
    const match = raw.match(patterns[i]);
    if (match && match[1]) return match[1];
  }

  if (/^https?:\/\//i.test(raw) || raw.indexOf('drive.google.com') !== -1 || raw.indexOf('docs.google.com') !== -1) {
    if (strictUrl) {
      throw new Error('Could not find a valid Google Drive ID in that link. Paste the folder link (e.g. https://drive.google.com/drive/folders/...) or the Folder ID.');
    }
  }
  return raw;
}

function normalizeHeader_(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseListSetting_(value, lowerCase) {
  return String(value || '')
    .split(/[,;\n]/)
    .map(function(item) {
      const trimmed = String(item || '').trim();
      return lowerCase ? trimmed.toLowerCase() : trimmed;
    })
    .filter(Boolean);
}

function parseDomainList_(value) {
  return parseListSetting_(value, true).map(function(d) {
    return d
      .replace(/^["']|["']$/g, '')
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/^.*@/, '')
      .trim();
  }).filter(Boolean);
}

function parseEmailList_(value) {
  return parseListSetting_(value, true).filter(function(email) {
    return email.indexOf('@') > 0;
  });
}

function nowIso_() {
  const tz = (typeof getConfig_ === 'function' ? getConfig_().timezone : 'Asia/Kolkata') || 'Asia/Kolkata';
  return Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function generateReimbursementId_() {
  const tz = (typeof getConfig_ === 'function' ? getConfig_().timezone : 'Asia/Kolkata') || 'Asia/Kolkata';
  const date = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  const suffix = Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
  return 'RNP-' + date + '-' + suffix;
}

function parseLocalDate_(yyyyMmDd) {
  const m = String(yyyyMmDd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('Date must use YYYY-MM-DD.');
  const y = Number(m[1]);
  const month = Number(m[2]) - 1;
  const d = Number(m[3]);
  const date = new Date(y, month, d);
  if (date.getFullYear() !== y || date.getMonth() !== month || date.getDate() !== d) {
    throw new Error('Invalid calendar date.');
  }
  return date;
}

function parseMoneyAmount_(value, maxAmount) {
  if (value === null || value === undefined || value === '') {
    throw new Error('Amount is required.');
  }
  const cleaned = String(value).replace(/[₹$€£,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error('Amount must be a positive number with up to 2 decimals.');
  }
  const amount = Math.round(Number(cleaned) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  if (maxAmount && Number.isFinite(Number(maxAmount)) && amount > Number(maxAmount)) {
    throw new Error('Amount exceeds configured limit (' + maxAmount + ').');
  }
  return amount;
}

// Preserve legacy helper name for compatibility.
function parseAmountINR_(value) {
  return parseMoneyAmount_(value);
}

function formatMoney_(amount, symbol) {
  if (amount === null || amount === undefined || amount === '') return '';
  const num = Number(amount);
  if (!Number.isFinite(num)) return '';
  const prefix = symbol !== undefined && symbol !== null ? String(symbol) : '₹';
  return prefix + num.toFixed(2);
}

/**
 * Formats an optional numeric amount, returning a clear fallback label when empty, null, or non-numeric.
 */
function formatOptionalMoney_(amount, symbol, fallbackLabel) {
  const formatted = formatMoney_(amount, symbol);
  return formatted || (fallbackLabel !== undefined ? String(fallbackLabel) : 'N/A');
}

function formatINR_(amount) {
  return formatMoney_(amount, '₹');
}

function sanitizeFileName_(name) {
  return String(name || 'upload')
    .replace(/[\\/:*?"<>|#%{}~]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180) || 'upload';
}

function extractDataUrlInfo_(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new Error('Missing file content.');
  }
  const match = dataUrl.match(/^data:([^;,\s]+)?(?:;base64)?,(.*)$/s);
  if (match) {
    return {
      mimeType: String(match[1] || '').trim().toLowerCase(),
      base64: match[2] || ''
    };
  }
  return {
    mimeType: '',
    base64: dataUrl
  };
}

function detectMimeFromBytes_(bytes) {
  if (!bytes || bytes.length < 4) return '';
  const b0 = bytes[0] & 0xFF;
  const b1 = bytes[1] & 0xFF;
  const b2 = bytes[2] & 0xFF;
  const b3 = bytes[3] & 0xFF;

  // JPEG: FF D8 FF
  if (b0 === 0xFF && b1 === 0xD8 && b2 === 0xFF) return 'image/jpeg';
  // PNG: 89 50 4E 47
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4E && b3 === 0x47) return 'image/png';
  // PDF: %PDF
  if (b0 === 0x25 && b1 === 0x50 && b2 === 0x44 && b3 === 0x46) return 'application/pdf';
  // WEBP: RIFF....WEBP
  if (bytes.length >= 12 &&
      b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46 &&
      (bytes[8] & 0xFF) === 0x57 && (bytes[9] & 0xFF) === 0x45 &&
      (bytes[10] & 0xFF) === 0x42 && (bytes[11] & 0xFF) === 0x50) {
    return 'image/webp';
  }
  return '';
}

function decodeDataUrl_(dataUrl, fileName, fallbackMimeType) {
  const info = extractDataUrlInfo_(dataUrl);
  const bytes = Utilities.base64Decode(info.base64);
  const detectedMime = detectMimeFromBytes_(bytes);
  const mime = detectedMime || info.mimeType || String(fallbackMimeType || '').trim().toLowerCase() || 'application/octet-stream';
  return Utilities.newBlob(bytes, mime, sanitizeFileName_(fileName));
}

function estimateDataUrlBytes_(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return 0;
  const info = extractDataUrlInfo_(dataUrl);
  const clean = info.base64.replace(/\s+/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function toBool_(value) {
  if (value === true) return true;
  const v = String(value).trim().toLowerCase();
  return v === 'true' || v === 'yes' || v === 'y' || v === '1' || v === 'active';
}

function normalizeBase64Payload_(rawContent, fallbackMimeType) {
  let working = String(rawContent || '').trim();
  let detectedMime = '';
  const prefixRe = /^data:([^;,\s]+)?(?:;[^,]*?)?;base64,/i;
  while (prefixRe.test(working)) {
    const m = working.match(prefixRe);
    if (m && m[1] && !detectedMime) detectedMime = m[1].trim().toLowerCase();
    working = working.replace(prefixRe, '').trim();
  }
  const rawBase64 = working.replace(/\s+/g, '');
  if (!rawBase64) {
    throw new Error('SNP-VALID-001: Uploaded file content is empty.');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64) || rawBase64.length % 4 === 1) {
    throw new Error('SNP-VALID-001: Uploaded file content is not valid Base64.');
  }
  return {
    mimeType: detectedMime || String(fallbackMimeType || 'application/octet-stream').trim().toLowerCase(),
    rawBase64: rawBase64
  };
}

function renderTemplate_(template, vars) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, function(_, key) {
    if (vars && Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== undefined && vars[key] !== null) {
      return String(vars[key]);
    }
    return '';
  });
}

function buildHeaderIndexMap_(headers) {
  const map = {};
  (headers || []).forEach(function(h, i) {
    const key = normalizeHeader_(h);
    if (key && map[key] === undefined) map[key] = i;
  });
  return map;
}

function readKeyValueSheet_(sheet, defaults) {
  const out = Object.assign({}, defaults || {});
  if (!sheet || sheet.getLastRow() < 2) return out;

  const lastCol = Math.max(2, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const keyIdx = hMap['key'] !== undefined ? hMap['key'] : 0;
  const valIdx = hMap['value'] !== undefined ? hMap['value'] : 1;

  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
  rows.forEach(function(row) {
    const key = String(row[keyIdx] || '').trim();
    if (!key) return;
    const raw = row[valIdx];
    if (typeof raw === 'boolean') {
      out[key] = raw ? 'TRUE' : 'FALSE';
    } else {
      out[key] = raw === undefined || raw === null ? '' : String(raw).trim();
    }
  });
  return out;
}

function upsertKeyValueSheet_(sheet, entries, extraCellsBuilder) {
  if (!sheet) throw new Error('Target configuration sheet not found.');
  const lastCol = Math.max(2, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const keyIdx = hMap['key'] !== undefined ? hMap['key'] : 0;
  const valIdx = hMap['value'] !== undefined ? hMap['value'] : 1;

  const existingRows = sheet.getLastRow() >= 2
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues()
    : [];
  const rowIndexByKey = {};
  existingRows.forEach(function(row, idx) {
    const k = String(row[keyIdx] || '').trim();
    if (k) rowIndexByKey[k] = idx;
  });

  let updatedExisting = false;
  const rowsToAppend = [];

  Object.keys(entries || {}).forEach(function(key) {
    const val = entries[key] === undefined || entries[key] === null ? '' : String(entries[key]);
    const existingIdx = rowIndexByKey[key];
    if (existingIdx !== undefined) {
      const targetRowArr = existingRows[existingIdx];
      targetRowArr[valIdx] = val;
      if (typeof extraCellsBuilder === 'function') {
        const extra = extraCellsBuilder(key, val, headers, hMap, true);
        if (extra) {
          Object.keys(extra).forEach(function(colKey) {
            const cIdx = hMap[normalizeHeader_(colKey)];
            if (cIdx !== undefined) targetRowArr[cIdx] = extra[colKey];
          });
        }
      }
      updatedExisting = true;
    } else {
      const newRow = new Array(lastCol).fill('');
      newRow[keyIdx] = key;
      newRow[valIdx] = val;
      if (typeof extraCellsBuilder === 'function') {
        const extra = extraCellsBuilder(key, val, headers, hMap, false) || {};
        Object.keys(extra).forEach(function(colKey) {
          const cIdx = hMap[normalizeHeader_(colKey)];
          if (cIdx !== undefined) newRow[cIdx] = extra[colKey];
        });
      }
      rowsToAppend.push(newRow);
    }
  });

  // Single batched RPC write for existing keys instead of N*3 cell-by-cell writes inside LockService.
  if (updatedExisting && existingRows.length) {
    sheet.getRange(2, 1, existingRows.length, lastCol).setValues(existingRows);
  }
  rowsToAppend.forEach(function(newRow) {
    sheet.appendRow(newRow);
  });
}
