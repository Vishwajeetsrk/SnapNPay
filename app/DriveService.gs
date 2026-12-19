/**
 * SnapNPay - Google Drive File Routing Service
 *
 * GOLD RULES:
 * - G10: Canonical bills live in Google Drive.
 * - G11: Drive folder ID is resolved strictly server-side from user/config mapping.
 * - G24: Drive failures throw explicit errors recorded in Registry/Audit.
 */

function resolveTargetDriveFolderId_(user, kind, runtime) {
  const rt = runtime || getRuntimeSettings_();
  const gpayRootId = rt.integrations && rt.integrations.gpay_root_folder_id
    ? extractDriveId_(rt.integrations.gpay_root_folder_id)
    : '';
  if (kind === 'GPAY' && gpayRootId) {
    return gpayRootId;
  }

  let userFolderId = extractDriveId_(user && user.driveFolderId ? user.driveFolderId : '');
  if (!userFolderId && user && (user.name || user.email)) {
    try {
      const folderLabel = String(user.name || user.email.split('@')[0] || '').trim();
      if (folderLabel) {
        const created = createEmployeeDriveFolder_(folderLabel, rt);
        if (created && created.id) {
          userFolderId = created.id;
          user.driveFolderId = created.id;
          if (typeof upsertUserRecord_ === 'function' && user.email) {
            try {
              upsertUserRecord_(user.email, {
                email: user.email,
                name: user.name || folderLabel,
                sheetName: user.sheetName || folderLabel,
                driveFolderId: created.id,
                role: user.role || 'EMPLOYEE',
                active: user.active !== false,
                defaultProject: user.defaultProject || ''
              });
            } catch (persistErr) {
              // Non-fatal: still use the resolved Drive folder for this upload.
            }
          }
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
  const verified = verifyUploadedDriveFile_(created.getId(), filename, folderId);

  return {
    id: verified.id,
    url: verified.url,
    name: verified.name,
    mimeType: blob.getContentType(),
    folderId: folderId,
    verified: true
  };
}
