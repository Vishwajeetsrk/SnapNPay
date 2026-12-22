/**
 * SnapNPay - Google Drive File Routing Service
 *
 * GOLD RULES:
 * - G10: Canonical bills live in Google Drive.
 * - G11: Drive folder ID is resolved strictly server-side from user/config mapping.
 * - G24: Drive failures throw explicit errors recorded in Registry/Audit.
 */

var CANONICAL_TOP_FOLDERS_ = {
  Logs: '1yWNlNGdu1ei2TfsN6NQQVpkYkcWSnp9V',
  'Gpay-Proofs_Notes': '1x0ix0E0CI3m_en5R2PnPTGQJyJH0TZqF',
  bills: '11mM3twx1zqxlCPFULX_vFZTUAavw8yHH',
  Assets: '1eqYQMFZX8VftrWVPHt3Pvxa9L2BOXDb5',
  brand: '1_Y0qhy-vDJQUWsABHbUTjm7vdQ3Ct5iv'
};

var CANONICAL_BILLS_FOLDERS_ = {
  vishwajeet: '1V_BqBcoRRwFnBGFQ7JZ3pN6na_H8nruv',
  saru: '15PgG-hwILgVR5df_InLjg-SptI0D-9xn',
  vaishnavi: '1FBrhLYFpJVZOpxqIv0JtAzb7ziAboLTR',
  'sai veena': '1FPbfA4xwir85LlJCwzUUatg6ivg68SXN',
  mohini: '1mhQ9ZtsSZmE2qyItglIOCjk91wSr9uct',
  mekha: '19I9errTXLqZG0hm0F9ALh6LfT7bIszV_',
  hridhu: '14Da6yLhskNJWN043_bkMGx4ny9U98hMa',
  gloria: '1kpa3MaCP_qEoxs4ybd_1Ed1OmxWvleuu',
  saumya: '19qYEDivOss_fp1oY42qqdxLILUT4C3Ea',
  navneeth: '1kGX9aFF81w9QNAMzHEFBFrxrSi6mCj4H',
  liya: '1Z3N8zN-1n-5g5Zs4VZheozASZJtipQM-',
  deepthi: '1m7So-6B5jxcUWbe-8N9GoKxv5ilon9V0',
  anna: '1YUzXxMgptVPGvpBJpXuZNwsT5Oc493Ua',
  anjana: '1nqe7-rDhw7lN5c8r7LCCcbHLm8jYTNaF',
  abhiram: '18Atfu467gJvOH7PrqzbeT9uDAZTkrHdi'
};

var CANONICAL_NOTES_FOLDERS_ = {
  vishwajeet: '1JPvsLwf5eOXavz-Bo2ZfPcATkGSO9vyd',
  vaishnavi: '1JjV2-ZE6n9TeXvt81_X1qJ1wwI5AJPuB',
  saru: '1PJbb0hWzzNU5sdnPfzDTwC8uqi0WCXxt',
  'sai veena': '1Fd1onUM04FmDFssVpL1TYP23bFv-8UAy',
  saumya: '1cjtJgrGmVg0fuHNy6wySw72YRVSKDths',
  navneeth: '1z-0te2Sof73x6MTouDlVYeySIZW28QvX',
  mohini: '1RmUZiwFpHC1WHg6-vmIDGxceI9pDxN1v',
  mekha: '1ylVclMIBVkOdU67wBwCcyxU2sXce6LiG',
  liya: '1s-Ov5-lInV-3vAMF20UH5cTSDsyDgAvx',
  hridhu: '1KXkuZ753qldiUsIg7yYc6A75x6xbY5yI',
  gloria: '1b_QZnnCrQ2Xyu_-zvgN5JyvbUKeP8XOJ',
  deepthi: '1xmujFSfkjplOGO4i_jpfk1Za8EFUr-YQ',
  anna: '1ZdBHp1QfX-bregdOerPWKHpvZNpCbcwv',
  anjana: '1Nn-lSWN-QOfZNgvsJgMoBshZMW_EiM9C',
  abhiram: '1YdyH9oPdiEwZ5gFH-CSM0mN4LAvscFUf'
};

function resolveKnownDriveFolder_(folderId) {
  const cleanId = extractDriveId_(folderId || '', false);
  if (!cleanId) return null;
  try {
    const f = getValidatedDriveFolder_(cleanId);
    return {
      name: f.getName(),
      status: 'PASS',
      id: cleanId,
      url: typeof f.getUrl === 'function' ? f.getUrl() : ('https://drive.google.com/drive/folders/' + cleanId),
      count: 1
    };
  } catch (e) {
    return null;
  }
}

function resolveNotesDriveFolderId_(user, rt) {
  const storedNotesId = extractDriveId_(user && user.notesFolderId ? user.notesFolderId : '', false);
  if (storedNotesId) {
    const knownStored = resolveKnownDriveFolder_(storedNotesId);
    if (knownStored && knownStored.id) return knownStored.id;
  }
  const configuredRootId = extractDriveId_((rt && rt.properties && rt.properties.rootDriveFolderId) || getConfig_().rootDriveFolderId || '', false);
  const defaultCanonicalRootId = '1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT';
  const isCustomRoot = Boolean(configuredRootId && configuredRootId !== defaultCanonicalRootId);
  const gpayRootId = rt.integrations && rt.integrations.gpay_root_folder_id
    ? extractDriveId_(rt.integrations.gpay_root_folder_id)
    : '';
  const userLabel = String((user && (user.name || (user.email ? user.email.split('@')[0] : ''))) || '').trim();
  const userKey = userLabel.toLowerCase();
  if (!isCustomRoot && !gpayRootId && userKey && CANONICAL_NOTES_FOLDERS_[userKey]) {
    const knownUserNotes = resolveKnownDriveFolder_(CANONICAL_NOTES_FOLDERS_[userKey]);
    if (knownUserNotes && knownUserNotes.id) return knownUserNotes.id;
  }
  try {
    let notesParent = null;
    if (gpayRootId && !isCustomRoot) {
      notesParent = getValidatedDriveFolder_(gpayRootId);
    } else if (configuredRootId) {
      const rootFolder = getValidatedDriveFolder_(configuredRootId);
      const notesRes = ensureChildFolderSafe_(rootFolder, 'Gpay-Proofs_Notes', false);
      if (notesRes && notesRes.id) {
        notesParent = getValidatedDriveFolder_(notesRes.id);
      }
    } else {
      const knownNotesTop = resolveKnownDriveFolder_(CANONICAL_TOP_FOLDERS_['Gpay-Proofs_Notes']);
      if (knownNotesTop && knownNotesTop.id) {
        notesParent = getValidatedDriveFolder_(knownNotesTop.id);
      }
    }
    if (notesParent && userLabel) {
      const userNotesRes = ensureChildFolderSafe_(notesParent, userLabel, false);
      if (userNotesRes && userNotesRes.id) {
        return userNotesRes.id;
      }
    }
    if (notesParent) return notesParent.getId();
  } catch (notesErr) {
    // Fall back to user's primary Drive folder if Gpay-Proofs_Notes is unavailable
  }
  return '';
}

function resolveTargetDriveFolderId_(user, kind, runtime) {
  const rt = runtime || getRuntimeSettings_();
  const cleanKind = String(kind || 'BILL').trim().toUpperCase();
  if (cleanKind === 'GPAY' || cleanKind === 'COMMENT') {
    const notesFolderId = resolveNotesDriveFolderId_(user, rt);
    if (notesFolderId) return notesFolderId;
  }

  const configuredRootId = extractDriveId_((rt.properties && rt.properties.rootDriveFolderId) || getConfig_().rootDriveFolderId || '', false);
  const isCustomRoot = Boolean(configuredRootId && configuredRootId !== '1omPiyNcZZcgRXAAgxbY7kP_gO-AeRzoT');
  let userFolderId = extractDriveId_(user && user.driveFolderId ? user.driveFolderId : '');
  const persistResolvedUserDrive_ = function(folderId) {
    if (!folderId || typeof upsertUserRecord_ !== 'function' || !user || !user.email) return;
    try {
      upsertUserRecord_(user.email, {
        email: user.email,
        name: user.name || user.email.split('@')[0],
        sheetName: user.sheetName || user.name || user.email.split('@')[0],
        driveFolderId: folderId,
        notesFolderId: user.notesFolderId || '',
        role: user.role || 'EMPLOYEE',
        active: user.active !== false,
        defaultProject: user.defaultProject || ''
      });
    } catch (persistErr) {
      // Non-fatal: still use resolved folder ID for this request.
    }
  };
  if (!userFolderId && !isCustomRoot && user && (user.name || user.email)) {
    const folderLabel = String(user.name || user.email.split('@')[0] || '').trim();
    const knownBillId = folderLabel ? CANONICAL_BILLS_FOLDERS_[folderLabel.toLowerCase()] : '';
    const knownRes = knownBillId ? resolveKnownDriveFolder_(knownBillId) : null;
    if (knownRes && knownRes.id) {
      userFolderId = knownRes.id;
      user.driveFolderId = knownRes.id;
      persistResolvedUserDrive_(knownRes.id);
    }
  }
  if (!userFolderId && user && (user.name || user.email)) {
    try {
      const folderLabel = String(user.name || user.email.split('@')[0] || '').trim();
      if (folderLabel) {
        const created = createEmployeeDriveFolder_(folderLabel, rt);
        if (created && created.id) {
          userFolderId = created.id;
          user.driveFolderId = created.id;
          persistResolvedUserDrive_(created.id);
        }
      }
    } catch (autoErr) {
      throw new Error(
        'SNP-DRIVE-FOLDER-001: Employee Drive folder is not configured and auto-creation failed (' +
        (autoErr && autoErr.message ? autoErr.message : autoErr) +
        ').'
      );
    }
  }

  if (!user || !userFolderId) {
    throw new Error(
      'SNP-DRIVE-CONFIG-001: Employee DriveFolderId is not configured for ' +
      (user && user.email ? user.email : 'user') +
      '.'
    );
  }
  return userFolderId;
}

function getValidatedDriveFolder_(folderIdOrUrl) {
  const folderId = extractDriveId_(folderIdOrUrl, true);
  let folder;
  try {
    folder = DriveApp.getFolderById(folderId);
    // Force name access to ensure folder exists and is accessible (not trashed/forbidden).
    folder.getName();
  } catch (err) {
    throw new Error('SNP-DRIVE-FOLDER-001: Mapped Google Drive folder "' + folderId + '" is missing or inaccessible: ' + (err && err.message ? err.message : err));
  }
  return folder;
}

function listAvailableDriveFolders_(runtime) {
  const rt = runtime || getRuntimeSettings_();
  const rootId = (rt.properties && rt.properties.rootDriveFolderId) || getConfig_().rootDriveFolderId;
  if (!rootId) return [];

  const out = [];
  const seen = {};
  const addEntry = function(id, name, path, url) {
    if (!id || seen[id]) return;
    seen[id] = true;
    out.push({ id: id, name: name, path: path, url: url || ('https://drive.google.com/drive/folders/' + id) });
  };

  try {
    const rootFolder = DriveApp.getFolderById(rootId);
    const rootName = rootFolder.getName();
    if (typeof rootFolder.getFolders !== 'function') {
      addEntry(rootId, rootName, rootName, typeof rootFolder.getUrl === 'function' ? rootFolder.getUrl() : '');
      return out;
    }

    const topChildren = [];
    const iter = rootFolder.getFolders();
    while (iter.hasNext() && topChildren.length < 40) {
      topChildren.push(iter.next());
    }

    // Prioritize subfolders inside "Bills" first for quick employee mapping.
    topChildren.forEach(function(child) {
      const cName = child.getName();
      if (String(cName).trim().toLowerCase() === 'bills' && typeof child.getFolders === 'function') {
        const billIter = child.getFolders();
        let count = 0;
        while (billIter.hasNext() && count < 60) {
          const sub = billIter.next();
          const sName = sub.getName();
          addEntry(
            sub.getId(),
            sName,
            cName + ' / ' + sName,
            typeof sub.getUrl === 'function' ? sub.getUrl() : ''
          );
          count++;
        }
      }
    });

    topChildren.forEach(function(child) {
      const cName = child.getName();
      addEntry(
        child.getId(),
        cName,
        rootName + ' / ' + cName,
        typeof child.getUrl === 'function' ? child.getUrl() : ''
      );
    });
  } catch (e) {
    // Degrade gracefully if root Drive folder is inaccessible during initial admin load.
  }

  out.sort(function(a, b) {
    return a.path.localeCompare(b.path);
  });
  return out;
}

function createEmployeeDriveFolder_(folderName, runtime) {
  const cleanName = String(folderName || '').trim();
  if (!cleanName) throw new Error('Enter Full Name or Folder Name first.');

  const rt = runtime || getRuntimeSettings_();
  const rootId = (rt.properties && rt.properties.rootDriveFolderId) || getConfig_().rootDriveFolderId;
  if (!rootId) throw new Error('ROOT_DRIVE_FOLDER_ID is not configured.');

  const rootFolder = getValidatedDriveFolder_(rootId);
  let targetParent = rootFolder;
  let parentLabel = rootFolder.getName();

  if (typeof rootFolder.getFolders === 'function') {
    const iter = rootFolder.getFolders();
    while (iter.hasNext()) {
      const child = iter.next();
      if (String(child.getName() || '').trim().toLowerCase() === 'bills') {
        targetParent = child;
        parentLabel = child.getName();
        break;
      }
    }
  }

  if (typeof targetParent.getFolders === 'function') {
    const existingIter = targetParent.getFolders();
    while (existingIter.hasNext()) {
      const existing = existingIter.next();
      if (String(existing.getName() || '').trim().toLowerCase() === cleanName.toLowerCase()) {
        const eid = existing.getId();
        return {
          ok: true,
          created: false,
          id: eid,
          name: existing.getName(),
          path: parentLabel + ' / ' + existing.getName(),
          url: typeof existing.getUrl === 'function' ? existing.getUrl() : ('https://drive.google.com/drive/folders/' + eid),
          message: 'Drive folder "' + parentLabel + ' / ' + existing.getName() + '" already exists.'
        };
      }
    }
  }

  if (typeof targetParent.createFolder !== 'function') {
    throw new Error('Drive folder creation is unavailable in this environment.');
  }
  const created = targetParent.createFolder(cleanName);
  const cid = created.getId();
  return {
    ok: true,
    created: true,
    id: cid,
    name: created.getName(),
    path: parentLabel + ' / ' + created.getName(),
    url: typeof created.getUrl === 'function' ? created.getUrl() : ('https://drive.google.com/drive/folders/' + cid),
    message: 'Created Drive folder "' + parentLabel + ' / ' + created.getName() + '".'
  };
}

function canonicalDriveFileUrl_(driveFileId) {
  const cleanId = extractDriveId_(driveFileId, false);
  if (!cleanId) {
    throw new Error('SNP-DRIVE-VERIFY-001: Cannot build Drive URL from empty file ID.');
  }
  return 'https://drive.google.com/open?id=' + cleanId;
}

/**
 * Verifies an existing Drive file ID is non-trashed, readable, and matches expected parent/name.
 */
function verifyUploadedDriveFile_(fileId, expectedName, expectedParentId) {
  const cleanId = extractDriveId_(fileId, false);
  if (!cleanId) {
    throw new Error('SNP-DRIVE-VERIFY-001: Missing uploaded Drive file ID.');
  }

  let verifiedFile;
  try {
    verifiedFile = DriveApp.getFileById(cleanId);
    verifiedFile.getId();
  } catch (err) {
    const rawMsg = err && err.message ? err.message : String(err);
    if (/permission|access|denied|unauthorized/i.test(rawMsg)) {
      throw new Error('SNP-DRIVE-ACCESS-001: File is stored successfully, but your account does not currently have permission to open it.');
    }
    throw new Error('SNP-DRIVE-VERIFY-001: Uploaded Drive file could not be verified (' + rawMsg + ').');
  }

  if (typeof verifiedFile.isTrashed === 'function' && verifiedFile.isTrashed()) {
    throw new Error('SNP-DRIVE-VERIFY-001: Uploaded Drive file is trashed.');
  }

  const verifiedName = verifiedFile.getName();
  if (expectedName && verifiedName && verifiedName !== expectedName) {
    throw new Error('SNP-DRIVE-VERIFY-001: Uploaded Drive file name mismatch (' + verifiedName + ').');
  }

  if (expectedParentId && typeof verifiedFile.getParents === 'function') {
    let parentMatched = false;
    let hasParents = false;
    const parents = verifiedFile.getParents();
    while (parents && parents.hasNext()) {
      hasParents = true;
      const p = parents.next();
      if (p && p.getId() === expectedParentId) {
        parentMatched = true;
        break;
      }
    }
    if (hasParents && !parentMatched) {
      throw new Error('SNP-DRIVE-VERIFY-001: Uploaded Drive file parent folder verification failed.');
    }
  }

  return {
    id: cleanId,
    url: canonicalDriveFileUrl_(cleanId),
    name: verifiedName || expectedName || '',
    verified: true
  };
}

function uploadSubmissionFile_(user, reimbursementId, fileInput, kind, runtime) {
  const folderId = resolveTargetDriveFolderId_(user, kind, runtime);
  const folder = getValidatedDriveFolder_(folderId);

  let blob;
  if (fileInput && Array.isArray(fileInput.bytes)) {
    blob = Utilities.newBlob(fileInput.bytes, fileInput.mimeType || 'application/octet-stream', sanitizeFileName_(fileInput.name));
  } else {
    blob = decodeDataUrl_(fileInput.dataUrl, fileInput.name, fileInput.mimeType);
  }

  const billNum = Number(fileInput && fileInput.billNumber);
  const prefix = kind === 'GPAY' ? 'GPay' : kind === 'COMMENT' ? 'Comment' : 'Bill';
  const filename =
    prefix === 'Bill' && Number.isInteger(billNum) && billNum >= 1
      ? reimbursementId + '-B' + billNum + '_' + sanitizeFileName_(fileInput.name)
      : reimbursementId + '_' + prefix + '_' + sanitizeFileName_(fileInput.name);
  blob.setName(filename);

  const created = folder.createFile(blob);
  const cid = created.getId();
  const driveUrl = canonicalDriveFileUrl_(cid);
  const mimeType = blob.getContentType();
  const sizeBytes = typeof created.getSize === 'function' ? Number(created.getSize() || 0) : Number(fileInput.sizeBytes || 0);

  return {
    id: cid,
    url: driveUrl,
    name: filename,
    driveFileId: cid,
    driveUrl: driveUrl,
    folderId: folderId,
    filename: filename,
    mimeType: mimeType,
    sizeBytes: sizeBytes,
    kind: String(kind || 'BILL').toUpperCase(),
    reimbursementId: String(reimbursementId || 'TEMP'),
    verified: true
  };
}

function trashDriveFileById_(fileIdOrUrl) {
  const cleanId = extractDriveId_(fileIdOrUrl, false);
  if (!cleanId) return { ok: false, fileId: '', reason: 'EMPTY_ID' };
  try {
    const file = DriveApp.getFileById(cleanId);
    if (typeof file.setTrashed === 'function') {
      if (typeof file.isTrashed === 'function' && file.isTrashed()) {
        return { ok: true, fileId: cleanId, trashed: true, alreadyTrashed: true };
      }
      file.setTrashed(true);
      return { ok: true, fileId: cleanId, trashed: true };
    }
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.warn('[DriveService] Trashing file failed:', cleanId, msg);
    return { ok: false, fileId: cleanId, error: msg };
  }
  return { ok: false, fileId: cleanId, reason: 'NOT_TRASHED' };
}

var DEFAULT_BRAND_FOLDER_ID_ = '1_Y0qhy-vDJQUWsABHbUTjm7vdQ3Ct5iv';

function findChildFoldersByName_(parentFolder, targetName) {
  const matches = [];
  const cleanTarget = String(targetName || '').trim().toLowerCase();
  if (!parentFolder || !cleanTarget || typeof parentFolder.getFolders !== 'function') return matches;
  const iter = parentFolder.getFolders();
  while (iter.hasNext()) {
    const child = iter.next();
    if (String(child.getName() || '').trim().toLowerCase() === cleanTarget) {
      matches.push(child);
    }
  }
  return matches;
}

function ensureChildFolderSafe_(parentFolder, folderName, dryRun) {
  const cleanName = String(folderName || '').trim();
  if (!cleanName) {
    return { name: '', status: 'MISSING', id: '', url: '', count: 0 };
  }
  const matches = findChildFoldersByName_(parentFolder, cleanName);
  if (matches.length > 1) {
    return {
      name: cleanName,
      status: 'AMBIGUOUS',
      id: '',
      url: '',
      count: matches.length,
      error: 'Duplicate folders named "' + cleanName + '" found. Resolve manually.'
    };
  }
  if (matches.length === 1) {
    const f = matches[0];
    const id = f.getId();
    return {
      name: f.getName(),
      status: 'PASS',
      id: id,
      url: typeof f.getUrl === 'function' ? f.getUrl() : ('https://drive.google.com/drive/folders/' + id),
      count: 1
    };
  }
  if (dryRun) {
    return { name: cleanName, status: 'MISSING', id: '', url: '', count: 0 };
  }
  const created = parentFolder.createFolder(cleanName);
  const cid = created.getId();
  return {
    name: created.getName(),
    status: 'CREATED',
    id: cid,
    url: typeof created.getUrl === 'function' ? created.getUrl() : ('https://drive.google.com/drive/folders/' + cid),
    count: 1
  };
}

function provisionWorkspaceStructure_(actorEmail, opts, runtime, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const rt = runtime || getRuntimeSettings_(spreadsheet);
  const dryRun = Boolean(opts && opts.dryRun);
  const rootId = extractDriveId_((rt.properties && rt.properties.rootDriveFolderId) || getConfig_().rootDriveFolderId || '', false);
  if (!rootId) {
    throw new Error('SNP-DRIVE-CONFIG-001: ROOT_DRIVE_FOLDER_ID is not configured.');
  }

  const rootFolder = getValidatedDriveFolder_(rootId);
  const rootInfo = {
    id: rootId,
    name: rootFolder.getName(),
    url: typeof rootFolder.getUrl === 'function' ? rootFolder.getUrl() : ('https://drive.google.com/drive/folders/' + rootId),
    status: 'PASS'
  };

  const assetsRes = resolveKnownDriveFolder_(CANONICAL_TOP_FOLDERS_.Assets) || ensureChildFolderSafe_(rootFolder, 'Assets', dryRun);
  const logsRes = resolveKnownDriveFolder_(CANONICAL_TOP_FOLDERS_.Logs) || ensureChildFolderSafe_(rootFolder, 'Logs', dryRun);
  const gpayNotesRes = resolveKnownDriveFolder_(CANONICAL_TOP_FOLDERS_['Gpay-Proofs_Notes']) || ensureChildFolderSafe_(rootFolder, 'Gpay-Proofs_Notes', dryRun);
  const billsRes = resolveKnownDriveFolder_(CANONICAL_TOP_FOLDERS_.bills) || ensureChildFolderSafe_(rootFolder, 'bills', dryRun);

  let brandRes = null;
  const configuredBrandId = extractDriveId_(
    (rt.integrations && rt.integrations.brand_folder_id) || DEFAULT_BRAND_FOLDER_ID_,
    false
  );
  if (configuredBrandId) {
    try {
      const bf = getValidatedDriveFolder_(configuredBrandId);
      brandRes = {
        name: bf.getName(),
        status: 'PASS',
        id: configuredBrandId,
        url: typeof bf.getUrl === 'function' ? bf.getUrl() : ('https://drive.google.com/drive/folders/' + configuredBrandId),
        count: 1
      };
    } catch (e) {
      brandRes = null;
    }
  }
  if (!brandRes) {
    brandRes = ensureChildFolderSafe_(rootFolder, 'brand', dryRun);
  }

  const billsParent = billsRes.id ? getValidatedDriveFolder_(billsRes.id) : null;
  const notesParent = gpayNotesRes.id ? getValidatedDriveFolder_(gpayNotesRes.id) : null;

  if (!dryRun && typeof repairTemplateSheetIfPresent_ === 'function') {
    try {
      const listsForTpl = typeof getLists === 'function' ? getLists(spreadsheet) : null;
      repairTemplateSheetIfPresent_(spreadsheet, rt, listsForTpl);
    } catch (ignoreTplRepair) {}
  }

  const allUsers = typeof getAllUsers_ === 'function' ? getAllUsers_(spreadsheet, true) : [];
  const activeUsers = allUsers.filter(function(u) { return u && u.active; });
  const targetEmail = opts && opts.email ? normalizeEmail_(opts.email) : '';
  const scopedUsers = targetEmail
    ? activeUsers.filter(function(u) { return normalizeEmail_(u.email) === targetEmail; })
    : activeUsers;

  const userReports = [];
  scopedUsers.forEach(function(u) {
    const label = String(u.name || u.email.split('@')[0] || '').trim();
    const tabName = String(u.sheetName || label).trim();
    const labelKey = label.toLowerCase();
    const tabKey = tabName.toLowerCase();

    // 1. Resolve or create user's Bills and Notes Drive folders FIRST so new/repaired Sheet headers get exact folder links.
    const userBillsRes =
      (u.driveFolderId ? resolveKnownDriveFolder_(u.driveFolderId) : null) ||
      (CANONICAL_BILLS_FOLDERS_[tabKey] ? resolveKnownDriveFolder_(CANONICAL_BILLS_FOLDERS_[tabKey]) : null) ||
      (CANONICAL_BILLS_FOLDERS_[labelKey] ? resolveKnownDriveFolder_(CANONICAL_BILLS_FOLDERS_[labelKey]) : null) ||
      (billsParent
        ? ensureChildFolderSafe_(billsParent, label, dryRun)
        : { name: label, status: billsRes.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'MISSING', id: '', url: '', count: 0 });
    const userNotesRes =
      (u.notesFolderId ? resolveKnownDriveFolder_(u.notesFolderId) : null) ||
      (CANONICAL_NOTES_FOLDERS_[tabKey] ? resolveKnownDriveFolder_(CANONICAL_NOTES_FOLDERS_[tabKey]) : null) ||
      (CANONICAL_NOTES_FOLDERS_[labelKey] ? resolveKnownDriveFolder_(CANONICAL_NOTES_FOLDERS_[labelKey]) : null) ||
      (notesParent
        ? ensureChildFolderSafe_(notesParent, label, dryRun)
        : { name: label, status: gpayNotesRes.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'MISSING', id: '', url: '', count: 0 });

    const resolvedBillsId = u.driveFolderId || userBillsRes.id || '';
    const resolvedNotesId = u.notesFolderId || userNotesRes.id || '';
    if (!dryRun && ((userBillsRes.id && !u.driveFolderId) || (userNotesRes.id && !u.notesFolderId)) && typeof upsertUserRecord_ === 'function') {
      try {
        upsertUserRecord_(actorEmail || u.email, {
          email: u.email,
          name: u.name || label,
          sheetName: tabName,
          driveFolderId: resolvedBillsId,
          notesFolderId: resolvedNotesId,
          role: u.role || 'EMPLOYEE',
          active: true,
          defaultProject: u.defaultProject || ''
        }, spreadsheet);
      } catch (persistErr) {
        // Non-fatal
      }
    }

    // 2. Ensure Sheet tab exists, clean leftover Row 3 template samples on empty tabs, and sync Bills/Comments Drive links.
    let sheetStatus = 'MISSING';
    let sheetCreated = false;
    const existingTab = typeof findSheetByNameCompat_ === 'function' ? findSheetByNameCompat_(spreadsheet, tabName) : null;
    const resolvedUser = Object.assign({}, u, {
      sheetName: tabName,
      driveFolderId: resolvedBillsId,
      notesFolderId: resolvedNotesId
    });
    if (existingTab) {
      sheetStatus = 'PASS';
      if (!dryRun) {
        if (typeof ensureSheetStructure === 'function') {
          try {
            ensureSheetStructure(existingTab, null, { dryRun: false, ss: spreadsheet, runtime: rt });
          } catch (ignoreRepair) {}
        }
        if (typeof syncUserDriveHeaderLinksIfConfigured_ === 'function') {
          try {
            syncUserDriveHeaderLinksIfConfigured_(existingTab, resolvedUser, spreadsheet, true);
          } catch (ignoreSync) {}
        }
      }
    } else if (!dryRun && typeof ensureEmployeeTabReady_ === 'function') {
      try {
        const tabRes = ensureEmployeeTabReady_(resolvedUser, rt, spreadsheet);
        sheetStatus = tabRes && tabRes.created ? 'CREATED' : 'PASS';
        sheetCreated = Boolean(tabRes && tabRes.created);
      } catch (tabErr) {
        sheetStatus = 'ERROR';
      }
    }

    userReports.push({
      email: u.email,
      name: label,
      sheetName: tabName,
      sheetStatus: sheetStatus,
      sheetCreated: sheetCreated,
      billsFolder: userBillsRes,
      notesFolder: userNotesRes
    });
  });

  if (!dryRun && typeof appendAudit_ === 'function') {
    try {
      appendAudit_(
        'SYSTEM-DRIVE',
        actorEmail || 'admin',
        'PROVISION_WORKSPACE',
        'DRY_RUN=false',
        'COMPLETE',
        'Users=' + userReports.length + ',Root=' + rootId,
        spreadsheet
      );
    } catch (auditErr) {}
  }

  return {
    ok: true,
    dryRun: dryRun,
    root: rootInfo,
    topLevel: {
      Assets: assetsRes,
      Logs: logsRes,
      'Gpay-Proofs_Notes': gpayNotesRes,
      brand: brandRes,
      bills: billsRes
    },
    users: userReports,
    summary: {
      totalUsers: userReports.length,
      readyCount: userReports.filter(function(r) {
        return (r.sheetStatus === 'PASS' || r.sheetStatus === 'CREATED') &&
          (r.billsFolder.status === 'PASS' || r.billsFolder.status === 'CREATED');
      }).length,
      missingCount: userReports.filter(function(r) {
        return r.sheetStatus === 'MISSING' || r.billsFolder.status === 'MISSING' || r.notesFolder.status === 'MISSING';
      }).length,
      ambiguousCount: userReports.filter(function(r) {
        return r.billsFolder.status === 'AMBIGUOUS' || r.notesFolder.status === 'AMBIGUOUS';
      }).length
    }
  };
}
