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

function mapUserRow_(row, hMap) {
  const col = function(names, fallbackIdx) {
    const list = Array.isArray(names) ? names : [names];
    for (let i = 0; i < list.length; i++) {
      const idx = hMap[normalizeHeader_(list[i])];
      if (idx !== undefined) return row[idx];
    }
    return row[fallbackIdx];
  };
  const email = normalizeEmail_(col(['Email', 'Work Email'], 0));
  if (!email) return null;

  return {
    email: email,
    name: String(col(['Name', 'User Name', 'Full Name'], 1) || '').trim(),
    sheetName: String(col(['SheetName', 'Sheet Tab Name'], 2) || '').trim(),
    driveFolderId: extractDriveId_(col(['DriveFolderId', 'Bills Folder URL', 'User Drive Folder URL'], 3) || ''),
    role: String(col(['Role'], 4) || 'EMPLOYEE').trim().toUpperCase(),
    active: toBool_(col(['Active'], 5)),
    defaultProject: String(col(['DefaultProject', 'Default Project'], 6) || '').trim(),
    avatarUrl: String(col(['AvatarUrl', 'Avatar URL'], 7) || '').trim(),
    notesFolderId: extractDriveId_(col(['NotesFolderId', 'Notes Folder URL'], 8) || '')
  };
}

function getAllUsers_(ss, forceRefresh) {
  const canCache = (typeof isMainSpreadsheetInstance_ === 'function' ? isMainSpreadsheetInstance_(ss) : !ss) && typeof cacheGetJson_ === 'function';
  if (!forceRefresh && canCache) {
    const cached = cacheGetJson_(CACHE_KEYS_.USERS);
    if (Array.isArray(cached)) return cached;
  }

  const sh = getUsersSheet_(ss);
  if (!sh || sh.getLastRow() < 2) return [];

  const lastCol = Math.max(USER_HEADERS.length, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();

  const users = [];
  rows.forEach(function(row, idx) {
    const mapped = mapUserRow_(row, hMap);
    if (mapped) {
      mapped.rowNumber = idx + 2;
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
  const prefix = target.split('@')[0];
  for (let j = 0; j < users.length; j++) {
    const nameClean = String(users[j].name || '').toLowerCase();
    const prefixClean = prefix.toLowerCase();
    if (nameClean && prefixClean && (prefixClean.indexOf(nameClean) !== -1 || nameClean.indexOf(prefixClean) !== -1)) {
      return users[j];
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
    const existing = getUserRecordByEmail_(targetLookupEmail, spreadsheet) || getUserRecordByEmail_(email, spreadsheet);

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
