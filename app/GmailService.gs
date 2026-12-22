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

function resolveNotificationRecipients_(ruleString, user, runtime, ss) {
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
  const hasAdminOrFailureRule = rules.indexOf('ADMIN') !== -1 || rules.indexOf('FAILURE') !== -1;
  let adminExplicitCount = 0;
  if (rules.indexOf('ADMIN') !== -1 && runtime && runtime.integrations) {
    const adminList = parseEmailList_(runtime.integrations.admin_notification_emails);
    adminExplicitCount += adminList.length;
    addAll(adminList);
  }
  if (rules.indexOf('FINANCE') !== -1 && runtime && runtime.integrations) {
    addAll(parseEmailList_(runtime.integrations.finance_notification_emails));
  }
  if (rules.indexOf('FAILURE') !== -1 && runtime && runtime.integrations) {
    const failList = parseEmailList_(runtime.integrations.failure_notification_emails);
    adminExplicitCount += failList.length;
    addAll(failList);
  }

  if (hasAdminOrFailureRule && adminExplicitCount === 0) {
    if (runtime && runtime.organization && runtime.organization.support_email) {
      addAll([runtime.organization.support_email]);
    }
    if (typeof getAllUsers_ === 'function') {
      try {
        const users = getAllUsers_(ss || getMainSpreadsheet_());
        users.forEach(function(u) {
          if (u && u.active && String(u.role || '').toUpperCase() === 'ADMIN' && u.email) {
            addAll([u.email]);
          }
        });
      } catch (ignore) {}
    }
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
  const commentAttachUrl = /^https:\/\//i.test(String(context.commentUrl || '').trim())
    ? String(context.commentUrl).trim()
    : '';
  const websiteUrl = (rt && rt.organization && rt.organization.website_url && /^https?:\/\//i.test(rt.organization.website_url))
    ? String(rt.organization.website_url).trim()
    : 'https://godreams.org/';

  return {
    portalUrl: String(context.portalUrl || '').trim() || portalUrl,
    sheetUrl: sheetUrl,
    driveFolderUrl: driveFolderUrl,
    billLinks: billLinks,
    attachUrl: attachUrl,
    commentAttachUrl: commentAttachUrl,
    websiteUrl: websiteUrl
  };
}

function getDefaultGuardiansLogoDataUrl_() {
  return 'data:image/png;base64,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';
}

function resolveEmailInlineLogo_(logoRaw, showLogo, useInlineCid) {
  if (!showLogo) return { imgSrc: '', inlineImages: null };
  const s = String(logoRaw || '').trim();
  if (!s) return { imgSrc: '', inlineImages: null };
  if (/^https:\/\//i.test(s)) return { imgSrc: s, inlineImages: null };

  // Gmail blocks SVG and inline data:image/* URIs in HTML img tags, so convert SVG fallback or attach raster via CID.
  const effectiveRaw = /^data:image\/svg\+xml/i.test(s) ? getDefaultGuardiansLogoDataUrl_() : s;
  const m = effectiveRaw.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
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
  return { imgSrc: effectiveRaw, inlineImages: null };
}

function buildEmailVisualOutput_(templateKey, context, links, rt, opts) {
  const org = (rt && rt.organization) || {};
  const integ = (rt && rt.integrations) || {};
  const cfgOpts = opts || {};

  const primary = sanitizeColor(integ.email_button_color || org.brand_primary_color, '#142847');
  const darkGreen = sanitizeColor(org.brand_primary_dark, '#1C3150');
  const deepGreen = sanitizeColor(integ.email_header_color || org.brand_primary_deep, '#142847');
  const warmBg = sanitizeColor(integ.email_surface_color || org.brand_surface_color, '#FFFCF8');
  const orange = sanitizeColor(integ.email_accent_color || org.brand_accent_color, '#FDBF08');
  const layoutStyle = String(integ.email_layout_style || 'MODERN_CARD').trim().toUpperCase();
  const showLogo = integ.email_show_logo === undefined || integ.email_show_logo === '' ? true : toBool_(integ.email_show_logo);
  const showQuickLinks = integ.email_show_quick_links === undefined || integ.email_show_quick_links === '' ? true : toBool_(integ.email_show_quick_links);

  const orgName = org.organization_name && org.organization_name !== 'Organization'
    ? org.organization_name
    : 'Guardians of Dreams';
  const shortCode = (org.organization_short_name && org.organization_short_name !== 'Org'
    ? org.organization_short_name
    : 'GoD').slice(0, 3).toUpperCase();
  const logoCandidate = String(integ.email_logo_url || org.organization_logo || getDefaultGuardiansLogoDataUrl_()).trim();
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
    if (links.commentAttachUrl) {
      actionButtons.push('<a href="' + escapeHtmlEmail_(links.commentAttachUrl) + '" style="' + btnStyleSecondary + '">View Comment Photo</a>');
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
    let effectiveRule = key === 'SUBMISSION_SYNCED' ? 'EMPLOYEE' : baseRule;
    if (key === 'SUBMISSION_FAILED' && effectiveRule.indexOf('EMPLOYEE') === -1) {
      effectiveRule = effectiveRule + ',EMPLOYEE';
    }
    if (key === 'SUBMISSION_FAILED' && effectiveRule.indexOf('ADMIN') === -1) {
      effectiveRule = effectiveRule + ',ADMIN';
    }
    const recipients = resolveNotificationRecipients_(effectiveRule, user, rt, spreadsheet);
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

/**
 * Sends a branded HTML password-reset link email for Firebase Auth accounts.
 */
function sendPasswordResetEmail_(toEmail, userName, resetUrl, runtime) {
  const email = String(toEmail || '').trim().toLowerCase();
  const safeUrl = String(resetUrl || '').trim();
  if (!email || !/^https:\/\//i.test(safeUrl)) {
    return { ok: false, error: 'Valid recipient email and https reset URL are required.' };
  }
  const rt = runtime || getRuntimeSettings_();
  const appCfg = (rt && rt.app) || {};
  const org = (rt && rt.organization) || {};
  const integ = (rt && rt.integrations) || {};
  const appName = appCfg.appName || 'SnapNPay';
  const orgName = org.organization_name && org.organization_name !== 'Organization'
    ? org.organization_name
    : 'Guardians of Dreams';
  const websiteUrl = /^https?:\/\//i.test(String(org.website_url || '').trim())
    ? String(org.website_url).trim()
    : 'https://godreams.org/';
  const primary = sanitizeColor(integ.email_button_color || org.brand_primary_color, '#142847');
  const darkGreen = sanitizeColor(org.brand_primary_dark, '#1C3150');
  const deepGreen = sanitizeColor(integ.email_header_color || org.brand_primary_deep, '#142847');
  const warmBg = sanitizeColor(integ.email_surface_color || org.brand_surface_color, '#FFFCF8');
  const orange = sanitizeColor(integ.email_accent_color || org.brand_accent_color, '#FDBF08');
  const logoCandidate = String(integ.email_logo_url || org.organization_logo || getDefaultGuardiansLogoDataUrl_()).trim();
  const logoResolved = resolveEmailInlineLogo_(logoCandidate, true, true);
  const brandVisual = logoResolved.imgSrc
    ? '<img src="' + escapeHtmlEmail_(logoResolved.imgSrc) + '" alt="' + escapeHtmlEmail_(orgName) + '" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:12px;object-fit:contain;background:#FFFCF8;border:1px solid #DDE8DC;padding:4px">'
    : '<div style="width:48px;height:48px;border-radius:12px;background:' + primary + ';color:#FFFFFF;font-family:\'Manrope\',Arial,sans-serif;font-weight:800;font-size:15px;line-height:48px;text-align:center;">GoD</div>';

  const safeName = escapeHtmlEmail_(userName || email.split('@')[0]);
  const subject = '[' + appName + '] Reset Your Password — ' + orgName;
  const plain =
    'Hello ' + (userName || email) + ',\n\n' +
    'Use the secure link below to set or reset your ' + appName + ' password:\n\n' +
    safeUrl + '\n\n' +
    'If you did not request this, you can safely ignore this email.\n\n' +
    orgName + ' • ' + websiteUrl;

  const htmlBody =
    '<!doctype html><html><body style="margin:0;padding:24px;background:' + escapeHtmlEmail_(warmBg) + ';font-family:\'DM Sans\',Arial,sans-serif;color:#17231A;">' +
    '<div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #DDE8DC;border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(23,68,34,0.08);">' +
    '<div style="background:linear-gradient(135deg,' + escapeHtmlEmail_(primary) + ' 0%,' + escapeHtmlEmail_(deepGreen) + ' 100%);padding:20px 24px;color:#FFFFFF;border-bottom:4px solid ' + escapeHtmlEmail_(orange) + ';">' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;"><tr>' +
    '<td style="width:58px;vertical-align:middle;">' + brandVisual + '</td>' +
    '<td style="vertical-align:middle;padding-left:10px;">' +
    '<div style="font-family:\'Manrope\',Arial,sans-serif;font-size:20px;font-weight:800;letter-spacing:-0.01em;">' + escapeHtmlEmail_(appName) + '</div>' +
    '<div style="font-size:12.5px;opacity:0.92;margin-top:3px;">' + escapeHtmlEmail_(orgName) + ' • Lived experience. Leading the future.</div>' +
    '</td></tr></table></div>' +
    '<div style="padding:26px 24px;">' +
    '<div style="display:inline-block;background:#ECFDF3;color:#166534;border:1px solid #BBF7D0;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700;margin-bottom:14px;">Password Setup / Reset Request</div>' +
    '<p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Hello <strong>' + safeName + '</strong>,</p>' +
    '<p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#2E3D32;">We received a request to set or reset your ' + escapeHtmlEmail_(appName) + ' password for:</p>' +
    '<div style="background:#F7FAF7;border:1px solid #DDE8DC;border-radius:10px;padding:10px 14px;margin-bottom:20px;font-size:13.5px;font-weight:700;color:#174422;">' + escapeHtmlEmail_(email) + '</div>' +
    '<p style="margin:0 0 22px;"><a href="' + escapeHtmlEmail_(safeUrl) + '" style="display:inline-block;background:' + escapeHtmlEmail_(darkGreen) + ';color:#FFFFFF;text-decoration:none;padding:13px 24px;border-radius:12px;font-weight:700;font-size:14.5px;">Set / Reset Password</a></p>' +
    '<p style="margin:0 0 10px;font-size:12.5px;color:#426448;line-height:1.5;">If the button does not open, copy and paste this secure link into your browser:</p>' +
    '<p style="margin:0 0 16px;font-size:11.5px;color:#5B6D5E;word-break:break-all;background:#F8FAF8;padding:10px 12px;border-radius:8px;border:1px dashed #DDE8DC;">' + escapeHtmlEmail_(safeUrl) + '</p>' +
    '<p style="margin:0;font-size:12px;color:#5B6D5E;line-height:1.5;">If you did not request this link or usually sign in with Google, you can safely ignore this email.</p>' +
    '</div>' +
    '<div style="padding:14px 24px;background:#F8FAF8;border-top:1px solid #DDE8DC;font-size:11.5px;color:#426448;">' +
    '<strong>' + escapeHtmlEmail_(orgName) + '</strong> • <a href="' + escapeHtmlEmail_(websiteUrl) + '" style="color:' + escapeHtmlEmail_(primary) + ';text-decoration:none;">' + escapeHtmlEmail_(websiteUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')) + '</a>' +
    '</div></div></body></html>';

  const mailPayload = {
    to: email,
    subject: subject,
    body: plain,
    htmlBody: htmlBody
  };
  if (logoResolved.inlineImages) {
    mailPayload.inlineImages = logoResolved.inlineImages;
  }
  MailApp.sendEmail(mailPayload);
  return { ok: true, to: email };
}
