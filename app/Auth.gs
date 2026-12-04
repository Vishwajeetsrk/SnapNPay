/**
 * SnapNPay - Authentication & Authorization
 *
 * GOLD RULES:
 * - G01: Identity is server-controlled; never trust client-supplied email/name/tab/folder.
 * - G02: Official work accounts only; verify against ALLOWED_DOMAIN and active SnapNPay_Users row.
 */

function getCurrentUser(runtime, ss) {
  const email = normalizeEmail_(Session.getActiveUser().getEmail());
  if (!email) {
    throw new Error(
      'Google account identity is unavailable. Deploy the web app for your Workspace domain and verify execution/access settings; do not bypass server-side identity checks.'
    );
  }

  const cfg = assertConfigured_();
  const domainAllowed = cfg.allowedDomains.some(function(domain) {
    return email.endsWith('@' + domain);
  });
  if (!domainAllowed) {
    throw new Error(
      'Only official work email accounts are allowed (signed in as: ' + email + '). Switch Google account or verify ALLOWED_DOMAIN configuration.'
    );
  }

  const spreadsheet = ss || getMainSpreadsheet_();
  const user = getUserRecordByEmail_(email, spreadsheet);
  if (!user || !user.active) {
    throw new Error('Your Google account (' + email + ') is not authorized or active in SnapNPay_Users.');
  }

  const rt = runtime || getRuntimeSettings_(spreadsheet);
  if (rt.environment.maintenanceMode && !isAdmin_(user, rt)) {
    throw new Error(rt.environment.maintenanceMessage || 'SnapNPay is temporarily unavailable for maintenance.');
  }

  return user;
}

function requireAdmin_(runtime, ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const rt = runtime || getRuntimeSettings_(spreadsheet);
  const user = getCurrentUser(rt, spreadsheet);
  if (!isAdmin_(user, rt)) {
    throw new Error('Administrator authorization is required.');
  }
  return { user: user, runtime: rt, spreadsheet: spreadsheet };
}
