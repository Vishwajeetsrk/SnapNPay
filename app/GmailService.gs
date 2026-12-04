/**
 * SnapNPay - Configuration-Driven Email Notification Service
 *
 * GOLD RULE G23:
 * Email is NOT source of truth; failures are logged and never roll back
 * recorded Drive/Sheet/Registry data.
 */

function escapeHtmlEmail_(val) {
  return String(val === undefined || val === null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEmailTemplateMap_(ss) {
  const spreadsheet = ss || getMainSpreadsheet_();
  const sh = spreadsheet.getSheetByName(SHEETS.EMAIL_TEMPLATES);
  const templates = {};
  if (!sh || sh.getLastRow() < 2) return templates;

  const lastCol = Math.max(5, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hMap = buildHeaderIndexMap_(headers);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();

  rows.forEach(function(row) {
    const keyIdx = hMap['templatekey'] !== undefined ? hMap['templatekey'] : 0;
    const key = String(row[keyIdx] || '').trim().toUpperCase();
    if (!key) return;
    templates[key] = {
      templateKey: key,
      enabled: toBool_(row[hMap['enabled'] !== undefined ? hMap['enabled'] : 1]),
      recipientsRule: String(row[hMap['recipientsrule'] !== undefined ? hMap['recipientsrule'] : 2] || 'EMPLOYEE').trim().toUpperCase(),
      subjectTemplate: String(row[hMap['subjecttemplate'] !== undefined ? hMap['subjecttemplate'] : 3] || ''),
      bodyTemplate: String(row[hMap['bodytemplate'] !== undefined ? hMap['bodytemplate'] : 4] || '')
    };
  });
  return templates;
}

function resolveNotificationRecipients_(ruleString, user, runtime) {
  const rules = parseListSetting_(ruleString || 'EMPLOYEE', false).map(function(r) {
    return r.toUpperCase();
  });
  const set = {};
  const addAll = function(list) {
    (list || []).forEach(function(e) {
      const norm = normalizeEmail_(e);
      if (norm && norm.indexOf('@') > 0) set[norm] = true;
    });
  };

  if (rules.indexOf('EMPLOYEE') !== -1 && user && user.email) {
    addAll([user.email]);
  }
  if (rules.indexOf('ADMIN') !== -1 && runtime && runtime.integrations) {
    addAll(parseEmailList_(runtime.integrations.admin_notification_emails));
  }
  if (rules.indexOf('FINANCE') !== -1 && runtime && runtime.integrations) {
    addAll(parseEmailList_(runtime.integrations.finance_notification_emails));
  }
  if (rules.indexOf('FAILURE') !== -1 && runtime && runtime.integrations) {
    addAll(parseEmailList_(runtime.integrations.failure_notification_emails));
  }

  return Object.keys(set);
}

function buildEmailLinksContext_(user, context, rt, spreadsheet) {
  const ssId = (rt && rt.properties && rt.properties.spreadsheetId) ||
    (typeof getConfig_ === 'function' ? getConfig_().spreadsheetId : '');
  let sheetUrl = ssId ? ('https://docs.google.com/spreadsheets/d/' + encodeURIComponent(ssId) + '/edit') : '';
  if (sheetUrl && spreadsheet && context.sheetName && typeof findSheetByNameCompat_ === 'function') {
    try {
      const tab = findSheetByNameCompat_(spreadsheet, context.sheetName);
      if (tab && typeof tab.getSheetId === 'function') {
        const rowNum = Number(context.targetRow || 0);
        sheetUrl += '#gid=' + tab.getSheetId() + (rowNum > 0 ? '&range=A' + rowNum : '');
      }
    } catch (ignore) {}
  }

  const rawFolderId = (user && user.driveFolderId) || (context && context.driveFolderId) || '';
  const cleanFolderId = rawFolderId ? extractDriveId_(rawFolderId) : '';
  const driveFolderUrl = cleanFolderId ? ('https://drive.google.com/drive/folders/' + encodeURIComponent(cleanFolderId)) : '';

  let portalUrl = '';
  try {
    if (typeof ScriptApp !== 'undefined' && typeof ScriptApp.getService === 'function') {
      const svc = ScriptApp.getService();
      if (svc && typeof svc.getUrl === 'function') {
        portalUrl = String(svc.getUrl() || '').trim();
      }
    }
  } catch (ignore) {}

  const billLinks = String(context.billUrls || '')
    .split(/\s+|\n+/)
    .map(function(u) { return u.trim(); })
    .filter(function(u) { return /^https:\/\//i.test(u); });
  const attachUrl = /^https:\/\//i.test(String(context.gpayUrl || '').trim())
    ? String(context.gpayUrl).trim()
    : '';
  const websiteUrl = (rt && rt.organization && rt.organization.website_url && /^https?:\/\//i.test(rt.organization.website_url))
    ? String(rt.organization.website_url).trim()
    : 'https://godreams.org/';

  return {
    portalUrl: portalUrl,
    sheetUrl: sheetUrl,
    driveFolderUrl: driveFolderUrl,
    billLinks: billLinks,
    attachUrl: attachUrl,
    websiteUrl: websiteUrl
  };
}

function resolveEmailInlineLogo_(logoRaw, showLogo, useInlineCid) {
  if (!showLogo) return { imgSrc: '', inlineImages: null };
  const s = String(logoRaw || '').trim();
  if (!s) return { imgSrc: '', inlineImages: null };
  if (/^https:\/\//i.test(s)) return { imgSrc: s, inlineImages: null };

  // Gmail blocks data:image/* URIs in HTML img tags, so attach raster uploads via inline CID blobs.
  const m = s.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return { imgSrc: '', inlineImages: null };

  const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  if (useInlineCid !== false && typeof Utilities !== 'undefined' && typeof Utilities.base64Decode === 'function' && typeof Utilities.newBlob === 'function') {
    try {
      const ext = mime.split('/')[1] || 'png';
      const bytes = Utilities.base64Decode(m[2].replace(/\s+/g, ''));
      const blob = Utilities.newBlob(bytes, mime, 'org-logo.' + ext);
      return { imgSrc: 'cid:orgLogo', inlineImages: { orgLogo: blob } };
    } catch (ignore) {}
  }
  return { imgSrc: s, inlineImages: null };
}

function buildEmailVisualOutput_(templateKey, context, links, rt, opts) {
  const org = (rt && rt.organization) || {};
  const integ = (rt && rt.integrations) || {};
  const cfgOpts = opts || {};

  const primary = sanitizeColor(integ.email_button_color || org.brand_primary_color, '#347A3D');
  const darkGreen = sanitizeColor(org.brand_primary_dark, '#245F30');
  const deepGreen = sanitizeColor(integ.email_header_color || org.brand_primary_deep, '#174422');
  const warmBg = sanitizeColor(integ.email_surface_color || org.brand_surface_color, '#FFFCF8');
  const orange = sanitizeColor(integ.email_accent_color || org.brand_accent_color, '#FF8A45');
  const layoutStyle = String(integ.email_layout_style || 'MODERN_CARD').trim().toUpperCase();
  const showLogo = integ.email_show_logo === undefined || integ.email_show_logo === '' ? true : toBool_(integ.email_show_logo);
  const showQuickLinks = integ.email_show_quick_links === undefined || integ.email_show_quick_links === '' ? true : toBool_(integ.email_show_quick_links);

  const orgName = org.organization_name && org.organization_name !== 'Organization'
    ? org.organization_name
    : 'Guardians of Dreams';
  const shortCode = (org.organization_short_name && org.organization_short_name !== 'Org'
    ? org.organization_short_name
    : 'GoD').slice(0, 3).toUpperCase();
  const logoCandidate = String(integ.email_logo_url || org.organization_logo || '').trim();
  const logoResolved = resolveEmailInlineLogo_(logoCandidate, showLogo, cfgOpts.useInlineCid !== false);

  const statusRaw = String(context.status || templateKey || 'INFO').toUpperCase();
  let statusBg = '#EFF6FF';
  let statusFg = '#1D4ED8';
  let statusBorder = '#BFDBFE';
  let headline = 'SnapNPay Notification';
  if (statusRaw === 'SYNCED' || statusRaw === 'MATCH') {
    statusBg = '#ECFDF3'; statusFg = '#166534'; statusBorder = '#BBF7D0';
    headline = 'Expense Recorded Successfully';
  } else if (statusRaw === 'NEEDS_JUSTIFICATION' || statusRaw === 'MISMATCH') {
    statusBg = '#FFFAEB'; statusFg = '#B45309'; statusBorder = '#FDE68A';
    headline = 'Action Needed: Amount Review';
  } else if (statusRaw.indexOf('FAIL') !== -1) {
    statusBg = '#FFF1F2'; statusFg = '#B42318'; statusBorder = '#FECACA';
    headline = 'Submission Needs Attention (Retry Available)';
  }

  const brandVisual = !showLogo
    ? ''
    : (logoResolved.imgSrc
      ? '<img src="' + escapeHtmlEmail_(logoResolved.imgSrc) + '" alt="' + escapeHtmlEmail_(orgName) + '" width="46" height="46" style="display:block;width:46px;height:46px;border-radius:10px;object-fit:contain;background:#FFFCF8;border:1px solid #DDE8DC;padding:3px">'
      : '<div style="width:46px;height:46px;border-radius:10px;background:' + primary + ';color:#FFFFFF;font-family:\'Manrope\',Arial,sans-serif;font-weight:800;font-size:15px;line-height:46px;text-align:center;border:1px solid rgba(255,255,255,0.28)">' + escapeHtmlEmail_(shortCode) + '</div>');

  const metaRows = [];
  if (context.reimbursementId) metaRows.push(['Reimbursement ID', context.reimbursementId]);
  if (context.employeeName || context.employeeEmail) {
    metaRows.push(['Employee', [context.employeeName, context.employeeEmail].filter(Boolean).join(' • ')]);
  }
  if (context.amount) metaRows.push(['Claim Amount', context.amount]);
  if (context.amountCheck) metaRows.push(['Receipt Check', context.amountCheck]);
  if (context.ocrAmount) metaRows.push(['Receipt Amount', context.ocrAmount]);
  if (context.difference && context.difference !== 'N/A') metaRows.push(['Difference', context.difference]);
  if (context.errorCode) metaRows.push(['Error Code', context.errorCode]);
  if (context.failedStage) metaRows.push(['Failed Stage', context.failedStage]);
  if (context.sheetName || context.targetRow) {
    metaRows.push([
      'Excel / Sheet Location',
      (context.sheetName || 'Employee Sheet') + (context.targetRow ? ' (Row ' + context.targetRow + ')' : ' (Pending Row)')
    ]);
  }

  const rowPad = layoutStyle === 'COMPACT_EXEC' ? '6px 10px' : '9px 12px';
  const rowsHtml = metaRows.map(function(pair) {
    return '<tr>' +
      '<td style="padding:' + rowPad + ';border-bottom:1px solid #EDF3ED;color:#426448;font-size:12.5px;font-weight:700;width:38%;vertical-align:top">' + escapeHtmlEmail_(pair[0]) + '</td>' +
      '<td style="padding:' + rowPad + ';border-bottom:1px solid #EDF3ED;color:#17231A;font-size:13px;font-weight:600;vertical-align:top">' + escapeHtmlEmail_(pair[1]) + '</td>' +
      '</tr>';
  }).join('');

  const detailText = String(context.details || '').trim();
  const fixText = String(context.howToFix || '').trim();
  const detailBlock = (detailText || fixText)
    ? '<div style="margin-top:14px;padding:12px 14px;border-radius:10px;background:' + warmBg + ';border:1px solid #DDE8DC;border-left:4px solid ' + (statusRaw.indexOf('FAIL') !== -1 ? orange : primary) + ';color:#18221B;font-size:13px;line-height:1.55">' +
      (detailText ? '<div style="font-weight:700;color:' + deepGreen + ';margin-bottom:4px">' + (statusRaw.indexOf('FAIL') !== -1 ? 'What Happened (Error Details)' : 'Details') + '</div><div>' + escapeHtmlEmail_(detailText).replace(/\n/g, '<br>') + '</div>' : '') +
      (fixText ? '<div style="font-weight:700;color:' + deepGreen + ';margin-top:' + (detailText ? '10px' : '0') + ';margin-bottom:4px">How to Fix</div><div>' + escapeHtmlEmail_(fixText).replace(/\n/g, '<br>') + '</div>' : '') +
      '</div>'
    : '';

  const btnStylePrimary = 'display:inline-block;padding:10px 16px;margin:4px 6px 4px 0;background:' + primary + ';color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px';
  const btnStyleSecondary = 'display:inline-block;padding:9px 14px;margin:4px 6px 4px 0;background:#FFFFFF;color:' + darkGreen + ';border:1px solid #DDE8DC;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px';

  const actionButtons = [];
  if (showQuickLinks) {
    if (links.portalUrl) {
      actionButtons.push('<a href="' + escapeHtmlEmail_(links.portalUrl) + '" style="' + btnStylePrimary + '">Open SnapNPay Portal</a>');
    }
    if (links.sheetUrl) {
      actionButtons.push('<a href="' + escapeHtmlEmail_(links.sheetUrl) + '" style="' + btnStyleSecondary + '">Open Google Sheet</a>');
    }
    if (links.driveFolderUrl) {
      actionButtons.push('<a href="' + escapeHtmlEmail_(links.driveFolderUrl) + '" style="' + btnStyleSecondary + '">Open Drive Folder</a>');
    }
    links.billLinks.forEach(function(url, idx) {
      const lbl = links.billLinks.length > 1 ? 'View Bill ' + (idx + 1) : 'View Uploaded Bill';
      actionButtons.push('<a href="' + escapeHtmlEmail_(url) + '" style="' + btnStyleSecondary + '">' + escapeHtmlEmail_(lbl) + '</a>');
    });
    if (links.attachUrl) {
      actionButtons.push('<a href="' + escapeHtmlEmail_(links.attachUrl) + '" style="' + btnStyleSecondary + '">View Comment Attachment</a>');
    }
  }

  const actionsHtml = actionButtons.length
    ? '<div style="margin-top:16px;padding-top:12px;border-top:1px solid #EDF3ED">' +
      '<div style="font-size:11.5px;font-weight:700;color:#426448;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:8px">Quick Links</div>' +
      actionButtons.join('') +
      '</div>'
    : '';

  const supportText = context.supportEmail
    ? ' • Support: <a href="mailto:' + escapeHtmlEmail_(context.supportEmail) + '" style="color:' + primary + ';text-decoration:none">' + escapeHtmlEmail_(context.supportEmail) + '</a>'
    : '';
  const siteLabel = links.websiteUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const footerNote = String(integ.email_footer_text || 'Retrying failed uploads or sheet syncs from SnapNPay never creates duplicate rows or duplicate Reimbursement IDs.').trim();
  const cardRadius = layoutStyle === 'COMPACT_EXEC' ? '8px' : '16px';
  const accentStrip = layoutStyle === 'BANNER_HEADER'
    ? '<div style="height:5px;background:' + orange + '"></div>'
    : '';

  const headerHtml = layoutStyle === 'BANNER_HEADER'
    ? '<div style="padding:20px;background:' + deepGreen + ';color:#FFFFFF;text-align:center">' +
        (brandVisual ? '<div style="display:inline-block;margin-bottom:8px">' + brandVisual + '</div>' : '') +
        '<div style="font-family:\'Manrope\',Arial,sans-serif;font-size:21px;font-weight:800;line-height:1.2;color:#FFFFFF">' + escapeHtmlEmail_(context.appName || 'SnapNPay') + '</div>' +
        '<div style="font-size:12.5px;color:#DDE8DC;margin-top:4px">' + escapeHtmlEmail_(orgName) + ' • <a href="' + escapeHtmlEmail_(links.websiteUrl) + '" style="color:#FFFCF8;text-decoration:underline">' + escapeHtmlEmail_(siteLabel) + '</a> • <span style="background:' + primary + ';padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700">' + escapeHtmlEmail_(context.environment || 'DEV') + '</span></div>' +
      '</div>' + accentStrip
    : '<div style="padding:' + (layoutStyle === 'COMPACT_EXEC' ? '14px 18px' : '18px 20px') + ';background:' + deepGreen + ';color:#FFFFFF">' +
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>' +
          (brandVisual ? '<td style="width:58px;vertical-align:middle">' + brandVisual + '</td>' : '') +
          '<td style="vertical-align:middle">' +
            '<div style="font-family:\'Manrope\',Arial,sans-serif;font-size:19px;font-weight:800;line-height:1.2;color:#FFFFFF">' + escapeHtmlEmail_(context.appName || 'SnapNPay') + '</div>' +
            '<div style="font-size:12.5px;color:#DDE8DC;margin-top:2px">' + escapeHtmlEmail_(orgName) + ' • <a href="' + escapeHtmlEmail_(links.websiteUrl) + '" style="color:#FFFCF8;text-decoration:underline">' + escapeHtmlEmail_(siteLabel) + '</a></div>' +
          '</td>' +
          '<td style="text-align:right;vertical-align:middle">' +
            '<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:' + primary + ';color:#FFFCF8;font-size:11px;font-weight:700;letter-spacing:0.5px">' + escapeHtmlEmail_(context.environment || 'DEV') + '</span>' +
          '</td>' +
        '</tr></table>' +
      '</div>';

  const html = '<!DOCTYPE html><html><body style="margin:0;padding:18px;background:' + warmBg + ';font-family:\'DM Sans\',\'Manrope\',\'Segoe UI\',Arial,sans-serif;color:#18221B">' +
    '<div style="max-width:620px;margin:0 auto;background:#FFFFFF;border:1px solid #DDE8DC;border-radius:' + cardRadius + ';overflow:hidden">' +
      headerHtml +
      '<div style="padding:' + (layoutStyle === 'COMPACT_EXEC' ? '16px 18px' : '20px') + '">' +
        '<div style="margin-bottom:14px">' +
          '<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:' + statusBg + ';color:' + statusFg + ';border:1px solid ' + statusBorder + ';font-size:11.5px;font-weight:700">' + escapeHtmlEmail_(statusRaw) + '</span>' +
          '<h2 style="margin:10px 0 0;font-family:\'Manrope\',Arial,sans-serif;font-size:18px;font-weight:800;color:' + deepGreen + '">' + escapeHtmlEmail_(headline) + '</h2>' +
        '</div>' +
        (rowsHtml ? '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #DDE8DC;border-radius:10px;overflow:hidden">' + rowsHtml + '</table>' : '') +
        detailBlock +
        actionsHtml +
        (footerNote ? '<p style="margin:16px 0 0;font-size:12px;color:#5C6B61;line-height:1.5">' + escapeHtmlEmail_(footerNote) + '</p>' : '') +
      '</div>' +
      '<div style="padding:12px 20px;background:#F6F8F6;border-top:1px solid #DDE8DC;font-size:11.5px;color:#426448">' +
        escapeHtmlEmail_(orgName) + ' • <a href="' + escapeHtmlEmail_(links.websiteUrl) + '" style="color:' + primary + ';text-decoration:none;font-weight:600">' + escapeHtmlEmail_(links.websiteUrl) + '</a>' + supportText +
      '</div>' +
    '</div>' +
  '</body></html>';

  return { html: html, inlineImages: logoResolved.inlineImages };
}

function buildBrandedNotificationHtml_(templateKey, context, links, rt, opts) {
  return buildEmailVisualOutput_(templateKey, context, links, rt, opts).html;
}

function sendTemplatedNotification_(templateKey, user, vars, runtime, ss) {
  try {
    const spreadsheet = ss || getMainSpreadsheet_();
    const rt = runtime || getRuntimeSettings_(spreadsheet);
    const key = String(templateKey || '').trim().toUpperCase();

    if (key === 'SUBMISSION_SYNCED' && rt.integrations && rt.integrations.notify_employee_on_sync !== '' && !toBool_(rt.integrations.notify_employee_on_sync)) {
      return { ok: true, skipped: true, reason: 'Employee sync notifications disabled' };
    }
    if (key === 'SUBMISSION_FAILED' && rt.integrations && rt.integrations.notify_on_failure !== '' && !toBool_(rt.integrations.notify_on_failure)) {
      return { ok: true, skipped: true, reason: 'Failure notifications disabled' };
    }

    const templates = getEmailTemplateMap_(spreadsheet);
    const tpl = templates[key];
    if (tpl && !tpl.enabled) {
      return { ok: true, skipped: true, reason: 'Template disabled' };
    }

    const baseRule = tpl ? tpl.recipientsRule : (key === 'SUBMISSION_FAILED' ? 'FAILURE,ADMIN,EMPLOYEE' : 'EMPLOYEE');
    const effectiveRule = key === 'SUBMISSION_FAILED' && baseRule.indexOf('EMPLOYEE') === -1
      ? baseRule + ',EMPLOYEE'
      : baseRule;
    const recipients = resolveNotificationRecipients_(effectiveRule, user, rt);
    if (!recipients.length) {
      return { ok: false, error: 'No valid recipients configured for ' + key };
    }

    const context = Object.assign({
      appName: rt.app.appName,
      organizationName: rt.organization.organization_name,
      organizationShortName: rt.organization.organization_short_name,
      supportEmail: rt.organization.support_email,
      environment: rt.environment.environment,
      employeeName: user ? user.name : '',
      employeeEmail: user ? user.email : '',
      reimbursementId: '',
      status: '',
      amount: '',
      ocrAmount: '',
      difference: '',
      amountCheck: '',
      sheetName: user ? user.sheetName : '',
      targetRow: '',
      billUrls: '',
      gpayUrl: '',
      driveFolderId: user ? user.driveFolderId : '',
      errorCode: '',
      failedStage: '',
      howToFix: '',
      details: ''
    }, vars || {});

    const links = buildEmailLinksContext_(user, context, rt, spreadsheet);
    const subject = tpl && tpl.subjectTemplate
      ? renderTemplate_(tpl.subjectTemplate, context)
      : '[' + context.environment + '] ' + context.appName + ' — ' + (context.status || key) + ' — ' + context.reimbursementId;
    const baseBody = tpl && tpl.bodyTemplate
      ? renderTemplate_(tpl.bodyTemplate, context)
      : 'Reimbursement ID: ' + context.reimbursementId + '\nStatus: ' + context.status + '\n' + context.details;

    const plainExtras = [];
    if (context.errorCode) plainExtras.push('Error Code: ' + context.errorCode);
    if (context.failedStage) plainExtras.push('Failed Stage: ' + context.failedStage);
    if (context.howToFix) plainExtras.push('How to Fix: ' + context.howToFix);
    const plainLinks = [];
    if (links.portalUrl) plainLinks.push('Portal: ' + links.portalUrl);
    if (links.sheetUrl) plainLinks.push('Google Sheet: ' + links.sheetUrl);
    if (links.driveFolderUrl) plainLinks.push('Drive Folder: ' + links.driveFolderUrl);
    if (links.billLinks.length) plainLinks.push('Bills: ' + links.billLinks.join(' , '));
    if (links.attachUrl) plainLinks.push('Comment Attachment: ' + links.attachUrl);
    plainLinks.push('Website: ' + links.websiteUrl);
    const body = baseBody +
      (plainExtras.length ? '\n\n' + plainExtras.join('\n') : '') +
      '\n\n' + plainLinks.join('\n');

    const visual = buildEmailVisualOutput_(key, context, links, rt, { useInlineCid: true });
    const mailPayload = {
      to: recipients.join(','),
      subject: subject,
      body: body,
      htmlBody: visual.html
    };
    if (visual.inlineImages) {
      mailPayload.inlineImages = visual.inlineImages;
    }

    MailApp.sendEmail(mailPayload);
    return { ok: true, recipients: recipients };
  } catch (err) {
    console.error(err);
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

// Compatibility wrapper preserving previous signature.
function sendSubmissionEmail_(user, reimbursementId, status, details, extraVars, runtime, ss) {
  const templateKey = status === 'NEEDS_JUSTIFICATION'
    ? 'MISMATCH_NEEDS_JUSTIFICATION'
    : (status === 'FAILED_RETRYABLE' || status === 'FAILED_FINAL')
      ? 'SUBMISSION_FAILED'
      : 'SUBMISSION_SYNCED';
  const res = sendTemplatedNotification_(templateKey, user, Object.assign({
    reimbursementId: reimbursementId,
    status: status,
    details: details || ''
  }, extraVars || {}), runtime, ss);
  return Boolean(res && res.ok);
}
