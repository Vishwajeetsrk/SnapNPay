/**
 * SnapNPay - Server-Side Input & File Validation
 */

const SIGNATURE_CHECKED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf'
];

function getActiveListsMap_(ss) {
  if (typeof getLists === 'function') {
    return getLists(ss);
  }
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.LISTS);
  if (!sh || sh.getLastRow() < 2) {
    throw new Error('SnapNPay_Lists is not configured.');
  }

  const values = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  const lists = {};
  const lookup = {};

  values.forEach(function(row) {
    const field = String(row[0] || '').trim();
    const val = String(row[1] || '').trim();
    const active = toBool_(row[2]);
    if (!field || !val || !active) return;

    if (!lists[field]) lists[field] = [];
    if (lists[field].indexOf(val) === -1) lists[field].push(val);

    const fKey = field.toLowerCase();
    if (!lookup[fKey]) lookup[fKey] = {};
    lookup[fKey][val] = val;
  });

  return { lists: lists, lookup: lookup };
}

function splitMultiValues_(raw) {
  const parts = [];
  let buf = '';
  let depth = 0;
  const s = String(raw || '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const t = buf.trim();
      if (t) parts.push(t);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) parts.push(last);
  return parts;
}

function resolveSingleFromMap_(fieldLookup, val, field) {
  const clean = String(val || '').trim();
  if (!fieldLookup) {
    throw new Error('SNP-VALID-001: Invalid ' + field + ': ' + clean);
  }
  if (Object.prototype.hasOwnProperty.call(fieldLookup, clean)) {
    return fieldLookup[clean];
  }
  const lower = clean.toLowerCase();
  const keys = Object.keys(fieldLookup);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) {
      return fieldLookup[keys[i]];
    }
  }
  const prefixMatches = [];
  for (let j = 0; j < keys.length; j++) {
    if (keys[j].toLowerCase().indexOf(lower + ' (') === 0) {
      prefixMatches.push(fieldLookup[keys[j]]);
    }
  }
  if (prefixMatches.length === 1) {
    return prefixMatches[0];
  }
  throw new Error('SNP-VALID-001: Invalid ' + field + ': ' + clean);
}

function assertAllowedFromMap_(lookup, field, rawValue, allowMulti) {
  const value = String(rawValue || '').trim();
  if (!value) return '';
  const fKey = String(field || '').trim().toLowerCase();
  let fieldLookup = lookup ? lookup[fKey] : undefined;

  if (!fieldLookup && lookup) {
    if (fKey.indexOf('project') !== -1 || fKey.indexOf('admin') !== -1) {
      fieldLookup = lookup['project/admin'] || lookup['project'] || lookup['project / admin'] || lookup['project/admin '];
    } else if (fKey.indexOf('type') !== -1 || fKey.indexOf('expense') !== -1) {
      fieldLookup = lookup['type of expense'] || lookup['type of expense '] || lookup['expense type'];
    } else if (fKey.indexOf('location') !== -1) {
      fieldLookup = lookup['location'] || lookup['location '];
    } else if (fKey.indexOf('cci') !== -1) {
      fieldLookup = lookup['cci name'] || lookup['cci name '] || lookup['cci'];
    } else if (fKey.indexOf('transport') !== -1) {
      fieldLookup = lookup['mode of transport'] || lookup['mode of transport '];
    }
  }

  if (!fieldLookup || !Object.keys(fieldLookup).length) {
    return value;
  }
  try {
    return resolveSingleFromMap_(fieldLookup, value, field);
  } catch (singleErr) {
    if (!allowMulti) return value;
  }
  try {
    const parts = splitMultiValues_(value);
    if (!parts.length) return value;
    const resolved = parts.map(function(part) {
      try {
        return resolveSingleFromMap_(fieldLookup, part, field);
      } catch (err) {
        return part;
      }
    });
    const unique = [];
    resolved.forEach(function(item) {
      if (unique.indexOf(item) === -1) unique.push(item);
    });
    return unique.join(', ');
  } catch (multiErr) {
    return value;
  }
}

function validateFilePayload_(fileInput, maxFileMb, allowedMimeTypes, label) {
  if (!fileInput || typeof fileInput !== 'object') {
    throw new Error(label + ' entry is invalid.');
  }
  const name = sanitizeFileName_(fileInput.name || '');
  if (!fileInput.name || !fileInput.dataUrl) {
    throw new Error('Every file must include name and content.');
  }

  const maxBytes = maxFileMb * 1024 * 1024;
  const estimatedBytes = estimateDataUrlBytes_(fileInput.dataUrl);
  if (estimatedBytes <= 0) {
    throw new Error('File "' + name + '" is empty.');
  }
  if (estimatedBytes > maxBytes) {
    throw new Error('File "' + name + '" exceeds the configured ' + maxFileMb + ' MB limit.');
  }

  const info = extractDataUrlInfo_(fileInput.dataUrl);
  const bytes = Utilities.base64Decode(info.base64);
  if (!bytes || bytes.length === 0) {
    throw new Error('File "' + name + '" decoded to empty content.');
  }
  if (bytes.length > maxBytes) {
    throw new Error('File "' + name + '" exceeds the configured ' + maxFileMb + ' MB limit.');
  }

  const detectedMime = detectMimeFromBytes_(bytes);
  const declaredMime = String(info.mimeType || fileInput.mimeType || '').trim().toLowerCase();
  const effectiveMime = detectedMime || declaredMime;

  if (!effectiveMime) {
    throw new Error('Unable to verify file type for "' + name + '".');
  }
  if (allowedMimeTypes.indexOf(effectiveMime) === -1) {
    throw new Error('Unsupported file type: ' + effectiveMime);
  }
  // Prevent renamed HTML/executable payloads pretending to be a signature-checked image/PDF.
  if (SIGNATURE_CHECKED_MIMES.indexOf(effectiveMime) !== -1 && detectedMime !== effectiveMime) {
    throw new Error('File content does not match expected format (' + effectiveMime + ').');
  }

  return {
    name: name,
    mimeType: effectiveMime,
    bytes: bytes,
    sizeBytes: bytes.length
  };
}

function validateSubmission_(payload, user, runtime, ss, opts) {
  const options = opts || {};
  if (!payload || typeof payload !== 'object') throw new Error('Invalid submission payload.');
  if (!payload.clientRequestId || !String(payload.clientRequestId).trim()) {
    throw new Error('Missing clientRequestId.');
  }
  if (!payload.date) throw new Error('Date is required.');
  if (!payload.expenseType) throw new Error('Type of expense is required.');
  if (!payload.location) throw new Error('Location is required.');
  if (!payload.expenseDetails || !String(payload.expenseDetails).trim()) {
    throw new Error('Expense details are required.');
  }
  if (payload.amount === undefined || payload.amount === null || payload.amount === '') {
    throw new Error('Amount is required.');
  }

  const spreadsheet = ss || getMainSpreadsheet_();
  const rt = runtime || getRuntimeSettings_(spreadsheet);

  if (!options.skipFilesCheck) {
    if (!Array.isArray(payload.files) || payload.files.length < 1) {
      throw new Error('At least one bill file is required.');
    }
    if (payload.files.length > rt.app.maxFilesPerSubmission) {
      throw new Error('At most ' + rt.app.maxFilesPerSubmission + ' bill files are allowed per submission.');
    }
  }

  if (!user) {
    throw new Error('User is not authorized.');
  }
  if (options.skipFilesCheck) {
    if (!user.sheetName) {
      user.sheetName = String(user.name || (user.email ? user.email.split('@')[0] : '')).trim();
    }
    if (!user.driveFolderId && typeof resolveTargetDriveFolderId_ === 'function') {
      try {
        const resolvedDrive = resolveTargetDriveFolderId_(user, 'BILL', rt);
        if (resolvedDrive) user.driveFolderId = resolvedDrive;
      } catch (ignoreResolveErr) {}
    }
  }
  if (!user.sheetName || !user.driveFolderId) {
    throw new Error('User is authorized but SheetName or DriveFolderId is not configured.');
  }

  const parsedDate = parseLocalDate_(payload.date);
  if (!rt.app.allowFutureDates) {
    const todayStr = Utilities.formatDate(new Date(), rt.app.timezone, 'yyyy-MM-dd');
    if (String(payload.date).trim() > todayStr) {
      throw new Error('Expense date cannot be in the future.');
    }
  }

  const amount = parseMoneyAmount_(payload.amount, rt.app.maxAmountInr);
  const listsData = getActiveListsMap_(spreadsheet);

  const expenseType = assertAllowedFromMap_(listsData.lookup, 'Type of expense', payload.expenseType, true);
  const location = assertAllowedFromMap_(listsData.lookup, 'Location', payload.location, true);

  const cciName = payload.cciName ? assertAllowedFromMap_(listsData.lookup, 'CCI Name', payload.cciName, true) : '';
  if (rt.app.requireCciForTravel && /intercity|intracity|travel/i.test(expenseType) && !cciName) {
    throw new Error('CCI Name is required for travel expenses.');
  }

  const modeOfTransport = payload.modeOfTransport
    ? assertAllowedFromMap_(listsData.lookup, 'Mode of transport', payload.modeOfTransport, true)
    : '';

  const rawProjectCandidate = String(payload.projectAdmin || '').trim();
  const userDefaultProj = String(user.defaultProject || '').trim();
  const safeDefaultProj = /^https?:\/\//i.test(userDefaultProj) ? '' : userDefaultProj;
  const rawProject = rawProjectCandidate || safeDefaultProj;
  let projectAdmin = '';
  if (rawProject) {
    projectAdmin = assertAllowedFromMap_(listsData.lookup, 'Project/Admin', rawProject);
  } else if (rt.app.requireProjectAdmin) {
    throw new Error('Project / Admin is required.');
  }

  const validatedFiles = options.skipFilesCheck
    ? []
    : (payload.files || []).map(function(f, idx) {
        return validateFilePayload_(f, rt.app.maxFileMb, rt.app.allowedMimeTypes, 'Bill #' + (idx + 1));
      });

  let validatedGpayProof = null;
  if (payload.gpayProof && payload.gpayProof.dataUrl) {
    validatedGpayProof = validateFilePayload_(payload.gpayProof, rt.app.maxFileMb, rt.app.allowedMimeTypes, 'GPay proof');
  }

  return {
    amount: amount,
    clientRequestId: String(payload.clientRequestId).trim(),
    date: String(payload.date).trim(),
    parsedDate: parsedDate,
    expenseType: expenseType,
    location: location,
    cciName: cciName,
    modeOfTransport: modeOfTransport,
    expenseDetails: String(payload.expenseDetails).trim(),
    comments: String(payload.comments || '').trim(),
    projectAdmin: projectAdmin,
    validatedFiles: validatedFiles,
    validatedGpayProof: validatedGpayProof
  };
}
