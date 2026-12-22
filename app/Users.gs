/**
 * SnapNPay - User Directory & Role Mapping
 *
 * Single source of truth: SnapNPay_Users
 * Header-driven column access prevents breakage if columns are reordered.
 */

const USER_HEADERS = [
  'Email',
  'Name',
  'SheetName',
  'DriveFolderId',
  'Role',
  'Active',
  'DefaultProject',
  'AvatarUrl',
  'NotesFolderId'
];

function getUsersSheet_(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  return spreadsheet.getSheetByName(SHEETS.USERS);
}

function pickValidDriveIdFromCols_(row, hMap, names, fallbackIdx) {
  const list = Array.isArray(names) ? names : [names];
  for (let i = 0; i < list.length; i++) {
    const idx = hMap[normalizeHeader_(list[i])];
    if (idx !== undefined && row[idx] !== '' && row[idx] !== null) {
      const candidate = extractDriveId_(row[idx] || '', false);
      if (candidate) return candidate;
    }
  }
  if (fallbackIdx !== undefined && row[fallbackIdx] !== undefined && row[fallbackIdx] !== '' && row[fallbackIdx] !== null) {
    const fb = extractDriveId_(row[fallbackIdx] || '', false);
    if (fb) return fb;
  }
  return '';
}

function mapUserRow_(row, hMap) {
  const col = function(names, fallbackIdx) {
    const list = Array.isArray(names) ? names : [names];
    for (let i = 0; i < list.length; i++) {
      const idx = hMap[normalizeHeader_(list[i])];
      if (idx !== undefined) {
        const v = row[idx];
        if (v !== '' && v !== null && v !== undefined) return v;
      }
    }
    return row[fallbackIdx];
  };
  const email = normalizeEmail_(col(['Email', 'Work Email'], 0));
  if (!email) return null;

  const name = String(col(['Name', 'User Name', 'Full Name'], 1) || '').trim();
  const userKey = name.toLowerCase();
  let rawSheetName = String(col(['SheetName', 'Sheet Tab Name'], 2) || '').trim();
  if (new RegExp('Dec 2026|2026|GMT|Standard Time|\\d{4}-\\d{2}-\\d{2}', 'i').test(rawSheetName)) {
    rawSheetName = '';
  }
  const sheetName = rawSheetName || name || (email ? email.split('@')[0] : 'Employee');
  let driveFolderId = pickValidDriveIdFromCols_(row, hMap, ['DriveFolderId', 'Bills Folder URL', 'User Drive Folder URL'], 3);
  if (!driveFolderId && typeof CANONICAL_BILLS_FOLDERS_ !== 'undefined' && CANONICAL_BILLS_FOLDERS_[userKey]) {
    driveFolderId = CANONICAL_BILLS_FOLDERS_[userKey];
  }
  let notesFolderId = pickValidDriveIdFromCols_(row, hMap, ['NotesFolderId', 'Notes Folder URL'], 8);
  if (!notesFolderId && typeof CANONICAL_NOTES_FOLDERS_ !== 'undefined' && CANONICAL_NOTES_FOLDERS_[userKey]) {
    notesFolderId = CANONICAL_NOTES_FOLDERS_[userKey];
  }

  function sanitizeProjectName_(raw) {
    if (!raw) return '';
    if (raw instanceof Date) return '';
    const str = String(raw).trim();
    if (RegExp('GMT|UTC|Standard Time|2026', 'i').test(str)) {
      return '';
    }
    return str;
  }

  return {
    email: email,
    name: name,
    sheetName: sheetName,
    driveFolderId: driveFolderId,
    driveFolderUrl: driveFolderId ? ('https://drive.google.com/drive/folders/' + encodeURIComponent(driveFolderId)) : '',
    role: String(col(['Role'], 4) || 'EMPLOYEE').trim().toUpperCase(),
    active: toBool_(col(['Active'], 5)),
    defaultProject: sanitizeProjectName_(col(['DefaultProject', 'Default Project'], 6)),
    avatarUrl: String(col(['AvatarUrl', 'Avatar URL'], 7) || '').trim(),
    notesFolderId: notesFolderId,
    notesFolderUrl: notesFolderId ? ('https://drive.google.com/drive/folders/' + encodeURIComponent(notesFolderId)) : ''
  };
}

function getAllUsers_(ss, forceRefresh) {
  const canCache = (!ss || (typeof isMainSpreadsheetInstance_ === 'function' && isMainSpreadsheetInstance_(ss))) && typeof cacheGetJson_ === 'function';
  if (!forceRefresh && canCache) {
    const cached = cacheGetJson_(CACHE_KEYS_.USERS);
    if (Array.isArray(cached)) return cached;
  }

  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = getUsersSheet_(spreadsheet);
  if (!sh || sh.getLastRow() < 2) return [];

  const lastCol = Math.max(USER_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  const sheetIdMap = typeof buildSheetTabIdMap_ === 'function' ? buildSheetTabIdMap_(spreadsheet) : {};

  const users = [];
  rows.forEach(function(row, idx) {
    const mapped = mapUserRow_(row, hMap);
    if (mapped) {
      mapped.rowNumber = idx + 2;
      if (mapped.sheetName && typeof buildEmployeeSheetRowUrl_ === 'function') {
        mapped.sheetUrl = buildEmployeeSheetRowUrl_(spreadsheet, mapped.sheetName, 0, sheetIdMap);
      } else {
        mapped.sheetUrl = '';
      }
      users.push(mapped);
    }
  });
  if (canCache && typeof cachePutJson_ === 'function') {
    cachePutJson_(CACHE_KEYS_.USERS, users, 300);
  }
  return users;
}

function getUserRecordByEmail_(email, ss) {
  const target = normalizeEmail_(email);
  if (!target) return null;
  const users = getAllUsers_(ss);
  for (let i = 0; i < users.length; i++) {
    if (users[i].email === target) {
      return users[i];
    }
  }
  const prefix = target.split('@')[0].toLowerCase().trim();
  if (prefix && prefix !== 'user' && prefix !== 'test') {
    for (let j = 0; j < users.length; j++) {
      const uEmail = String(users[j].email || '').toLowerCase().trim();
      const uName = String(users[j].name || '').toLowerCase().trim();
      if (!uEmail && uName && uName === prefix) {
        return users[j];
      }
    }
  }
  return null;
}

function isAdmin_(user, runtime) {
  if (!user || !user.active) return false;
  const roles = runtime && runtime.app && Array.isArray(runtime.app.adminRoles)
    ? runtime.app.adminRoles
    : ['ADMIN', 'FINANCE', 'SUPER_ADMIN'];
  return roles.indexOf(String(user.role || '').toUpperCase()) !== -1;
}

function upsertUserRecord_(actorEmail, input, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const cfg = getConfig_();
  const sh = getUsersSheet_(spreadsheet);
  if (!sh) throw new Error('SnapNPay_Users sheet is missing. Run setupSnapNPay() first.');

  const email = normalizeEmail_(input && input.email);
  if (!email || email.indexOf('@') < 1) throw new Error('SNP-VALID-USER: Valid user email is required.');

  if (cfg.allowedDomains.length) {
    const allowed = cfg.allowedDomains.some(function(domain) {
      return email.endsWith('@' + domain);
    });
    if (!allowed) {
      throw new Error('SNP-VALID-USER: User email must belong to an allowed organization domain (' + cfg.allowedDomains.join(', ') + ').');
    }
  }

  const name = String(input.name || '').trim();
  if (!name) throw new Error('SNP-VALID-USER: User Name is required.');
  const userKey = name.toLowerCase();

  const sheetName = String(input.sheetName || '').trim() || name;

  let driveFolderId = '';
  try {
    driveFolderId = extractDriveId_(input.driveFolderId || '', false);
  } catch (ignore) {}
  if (!driveFolderId && typeof CANONICAL_BILLS_FOLDERS_ !== 'undefined' && CANONICAL_BILLS_FOLDERS_[userKey]) {
    driveFolderId = CANONICAL_BILLS_FOLDERS_[userKey];
  }

  let notesFolderId = '';
  try {
    notesFolderId = extractDriveId_(input.notesFolderId || '', false);
  } catch (ignore) {}
  if (!notesFolderId && typeof CANONICAL_NOTES_FOLDERS_ !== 'undefined' && CANONICAL_NOTES_FOLDERS_[userKey]) {
    notesFolderId = CANONICAL_NOTES_FOLDERS_[userKey];
  }
  const role = String(input.role || 'EMPLOYEE').trim().toUpperCase();
  const validRoles = ['EMPLOYEE', 'VIEWER', 'MANAGER', 'ADMIN', 'FINANCE', 'SUPER_ADMIN'];
  if (validRoles.indexOf(role) === -1) {
    throw new Error('SNP-VALID-USER: Role must be EMPLOYEE, FINANCE, or ADMIN.');
  }
  const active = input.active === undefined ? true : toBool_(input.active);
  const defaultProject = String(input.defaultProject || '').trim();
  const avatarUrl = input.avatarUrl !== undefined ? String(input.avatarUrl || '').trim() : undefined;

  if (!name) throw new Error('SNP-VALID-USER: User Name is required.');

  return withScriptLock_(function() {
    const lastCol = Math.max(USER_HEADERS.length, sh.getLastColumn());
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    const hMap = buildHeaderIndexMap_(headers);
    const targetLookupEmail = normalizeEmail_(input && input.oldEmail) || email;
    let existing = getUserRecordByEmail_(targetLookupEmail, spreadsheet) || getUserRecordByEmail_(email, spreadsheet);

    // Check first in SnapNPay_Users if a pre-mapped row with empty Email already exists for this User Name / Sheet Tab Name
    if (!existing && sh.getLastRow() >= 2) {
      const allRows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
      const targetNameKey = name.toLowerCase();
      const targetSheetKey = sheetName.toLowerCase();
      const readColVal = function(row, names, fallbackIdx) {
        for (let i = 0; i < names.length; i++) {
          const idx = hMap[normalizeHeader_(names[i])];
          if (idx !== undefined && row[idx] !== '' && row[idx] !== null && row[idx] !== undefined) {
            return String(row[idx]).trim();
          }
        }
        return fallbackIdx !== undefined && row[fallbackIdx] !== undefined ? String(row[fallbackIdx]).trim() : '';
      };
      for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
        const r = allRows[rIdx];
        const rowEmail = normalizeEmail_(readColVal(r, ['Email', 'Work Email'], 0));
        if (rowEmail) continue;
        const rowName = readColVal(r, ['User Name', 'Name', 'Full Name'], 1).toLowerCase();
        const rowSheet = readColVal(r, ['Sheet Tab Name', 'SheetName'], 2).toLowerCase();
        if ((rowName && rowName === targetNameKey) || (rowSheet && rowSheet === targetSheetKey)) {
          existing = {
            rowNumber: rIdx + 2,
            email: '',
            name: rowName || name,
            sheetName: rowSheet || sheetName,
            active: toBool_(readColVal(r, ['Active'], 5))
          };
          break;
        }
      }
    }

    const nowIso = new Date().toISOString();
    const driveFolderUrl = driveFolderId ? 'https://drive.google.com/drive/folders/' + driveFolderId : '';
    const notesFolderUrl = notesFolderId ? 'https://drive.google.com/drive/folders/' + notesFolderId : '';

    const recordByHeader = {
      username: name,
      name: name,
      email: email,
      role: role,
      active: active,
      sheettabname: sheetName,
      sheetname: sheetName,
      userdrivefolderurl: driveFolderUrl,
      billsfolderurl: driveFolderUrl,
      drivefolderid: driveFolderId,
      notesfolderurl: notesFolderUrl,
      notesfolderid: notesFolderId,
      mappingstatus: 'ADMIN-SUPPLIED / READY',
      createdat: nowIso,
      updatedat: nowIso,
      defaultproject: defaultProject,
      avatarurl: avatarUrl || ''
    };

    const resolveHeaderCol = function(hKey) {
      const aliases = {
        username: ['user name'],
        name: ['name', 'user name', 'full name'],
        email: ['email', 'work email'],
        role: ['role'],
        active: ['active'],
        sheettabname: ['sheet tab name'],
        sheetname: ['sheetname', 'sheet tab name'],
        userdrivefolderurl: ['user drive folder url'],
        billsfolderurl: ['bills folder url'],
        drivefolderid: ['drivefolderid', 'bills folder url', 'user drive folder url'],
        notesfolderurl: ['notes folder url'],
        notesfolderid: ['notesfolderid', 'notes folder url'],
        mappingstatus: ['mapping status'],
        createdat: ['created at'],
        updatedat: ['updated at'],
        defaultproject: ['defaultproject', 'default project'],
        avatarurl: ['avatarurl', 'avatar url'],
      }[hKey] || [hKey];
      for (let i = 0; i < aliases.length; i++) {
        if (hMap[aliases[i]] !== undefined) return hMap[aliases[i]];
      }
      return undefined;
    };

    if (input.notesFolderId !== undefined) {
      recordByHeader.notesfolderid = notesFolderId;
      if (resolveHeaderCol('notesfolderid') === undefined) {
        const nextCol = Math.max(lastCol, sh.getLastColumn()) + 1;
        sh.getRange(1, nextCol).setValue('NotesFolderId');
        hMap.notesfolderid = nextCol - 1;
      }
    }

    if (existing) {
      Object.keys(recordByHeader).forEach(function(hKey) {
        const cIdx = resolveHeaderCol(hKey);
        if (cIdx !== undefined) sh.getRange(existing.rowNumber, cIdx + 1).setValue(recordByHeader[hKey]);
      });
      if (typeof cacheRemove_ === 'function') cacheRemove_(CACHE_KEYS_.USERS);
      if (typeof appendAudit_ === 'function') {
        try {
          appendAudit_('SYSTEM-USER', actorEmail, 'USER_UPDATED', existing.active ? 'ACTIVE' : 'INACTIVE', active ? 'ACTIVE' : 'INACTIVE', email + ' -> ' + sheetName + ' (' + role + ')', spreadsheet);
        } catch (auditErr) {}
      }
      return { ok: true, action: 'UPDATED', email: email, rowNumber: existing.rowNumber };
    }

    const row = new Array(lastCol).fill('');
    Object.keys(recordByHeader).forEach(function(hKey) {
      const cIdx = resolveHeaderCol(hKey);
      if (cIdx !== undefined) row[cIdx] = recordByHeader[hKey];
    });
    sh.appendRow(row);
    if (typeof cacheRemove_ === 'function') cacheRemove_(CACHE_KEYS_.USERS);
    if (typeof appendAudit_ === 'function') {
      try {
        appendAudit_('SYSTEM-USER', actorEmail, 'USER_CREATED', '', active ? 'ACTIVE' : 'INACTIVE', email + ' -> ' + sheetName + ' (' + role + ')', spreadsheet);
      } catch (auditErr) {}
    }
    return { ok: true, action: 'CREATED', email: email, rowNumber: sh.getLastRow() };
  });
}
