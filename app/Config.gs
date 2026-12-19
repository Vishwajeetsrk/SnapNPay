/**
 * SnapNPay - Configuration Layer
 *
 * Configuration boundary:
 * 1. Script Properties (secrets & environment pointers; NEVER exposed to browser)
 * 2. SnapNPay_Config (business thresholds, policies, file limits)
 * 3. SnapNPay_Organization (branding, name, logo, currency, timezone, support email)
 * 4. SnapNPay_Integrations (non-secret Drive roots, email recipients, OCR adapter settings)
 * 5. SnapNPay_EmailTemplates (configurable notification subject/body templates)
 * 6. SnapNPay_Environment (environment tag, app/config versions, maintenance mode)
 */

const CONFIG_KEYS = {
  SPREADSHEET_ID: 'SPREADSHEET_ID',
  ROOT_DRIVE_FOLDER_ID: 'ROOT_DRIVE_FOLDER_ID',
  WORKSPACE_SPREADSHEET_NAME: 'WORKSPACE_SPREADSHEET_NAME',
  WORKSPACE_DRIVE_FOLDER_NAME: 'WORKSPACE_DRIVE_FOLDER_NAME',
  ALLOWED_DOMAIN: 'ALLOWED_DOMAIN',
  ENVIRONMENT: 'ENVIRONMENT',
  TIMEZONE: 'TIMEZONE',
  OCR_MODE: 'OCR_MODE',
  OCR_WEBHOOK_URL: 'OCR_WEBHOOK_URL',
  OCR_API_KEY: 'OCR_API_KEY',
  GEMINI_API_KEY: 'GEMINI_API_KEY',
  MAX_FILE_MB: 'MAX_FILE_MB',
  APP_VERSION: 'APP_VERSION'
};

const SHEETS = {
  USERS: 'SnapNPay_Users',
  REGISTRY: 'SnapNPay_Registry',
  AUDIT: 'SnapNPay_Audit',
  NOTES: 'SnapNPay_Notes',
  LISTS: 'SnapNPay_Lists',
  CONFIG: 'SnapNPay_Config',
  ORGANIZATION: 'SnapNPay_Organization',
  INTEGRATIONS: 'SnapNPay_Integrations',
  EMAIL_TEMPLATES: 'SnapNPay_EmailTemplates',
  ENVIRONMENT: 'SnapNPay_Environment'
};

const DEFAULTS = {
  APP_NAME: 'SnapNPay',
  ENVIRONMENT: 'DEV',
  TIMEZONE: 'Asia/Kolkata',
  OCR_MODE: 'MANUAL',
  MAX_FILE_MB: '8',
  APP_VERSION: '1.0.0',
  ALLOWED_MIME_TYPES: 'image/jpeg,image/png,image/webp,application/pdf',
  MAX_FILES_PER_SUBMISSION: '5',
  MAX_AMOUNT_INR: '100000',
  ALLOW_FUTURE_DATES: 'FALSE',
  GPAY_POLICY: 'OPTIONAL',
  MISMATCH_REQUIRE_EXPLICIT_CONFIRM: 'TRUE',
  OCR_CONFIDENCE_THRESHOLD: '0.80',
  OCR_TOLERANCE_INR: '0.01',
  REQUIRE_CCI_FOR_TRAVEL: 'FALSE',
  REQUIRE_PROJECT_ADMIN: 'FALSE',
  MIN_EMPLOYEE_DATA_ROW: '4',
  ADMIN_ROLES: 'ADMIN,FINANCE,SUPER_ADMIN',
  CANONICAL_TEMPLATE_NAME: 'New Template',
  FALLBACK_TEMPLATE_ENABLED: 'TRUE',
  FALLBACK_TEMPLATE_VERSION: '1.0',
  AUTO_REPAIR_FORMULAS: 'FALSE',
  AUTO_CREATE_MISSING_TAB: 'TRUE',
  TEAM_HEADER_COLOR: '#D9EAF7',
  FINANCE_HEADER_COLOR: '#E5E7EB',
  SUMMARY_HEADER_COLOR: '#ECFDF3',
  WRITABLE_LEGACY_SHEETS: '',
  LIST_CACHE_TTL_SEC: '300'
};

const DEFAULT_THEME = {
  primary: '#212EE4',
  secondary: '#F9B602',
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  info: '#2563EB',
  background: '#FFFCF8',
  surface: '#FFFFFF',
  text: '#142847',
  muted: '#575757',
  border: '#CDD8E9'
};

function normalizeAppName(value) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  const lower = s.toLowerCase();
  if (!s || lower === 'null' || lower === 'undefined' || lower === '[object object]' || /^[\.\-_\s]+$/.test(s)) {
    return DEFAULTS.APP_NAME;
  }
  return s;
}

function validateAppName(value) {
  const raw = String(value === undefined || value === null ? '' : value).trim();
  if (!raw) {
    return { valid: false, errorCode: 'INVALID_CONFIG', message: 'App Name cannot be empty.' };
  }
  const lower = raw.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === '[object object]' || /^[\.\-_!?,:;\/\\]+$/.test(raw)) {
    return { valid: false, errorCode: 'INVALID_CONFIG', message: 'App Name cannot be only punctuation or a placeholder.' };
  }
  if (raw.length < 2 || raw.length > 60) {
    return { valid: false, errorCode: 'INVALID_CONFIG', message: 'App Name must be between 2 and 60 characters.' };
  }
  return { valid: true, normalized: raw };
}

function sanitizeColor(value, fallback) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  return fallback || DEFAULT_THEME.primary;
}

function validateSupportEmail_(email, environment) {
  const raw = String(email || '').trim().toLowerCase();
  const env = String(environment || 'DEV').trim().toUpperCase();
  if (!raw) {
    return { valid: env !== 'PRODUCTION', warning: env === 'PRODUCTION' ? 'Organization Support Email is required in PRODUCTION.' : '' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw) || raw === 'test@example.com') {
    return { valid: false, message: 'Support Email must be a valid email address.' };
  }
  const personalDomains = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com'];
  const domain = raw.split('@')[1] || '';
  const isPersonal = personalDomains.indexOf(domain) !== -1;
  if (env === 'PRODUCTION' && isPersonal) {
    return {
      valid: true,
      isDeveloperResource: true,
      warning: 'Developer email detected in PRODUCTION configuration. Replace with an official organization email.'
    };
  }
  return { valid: true, isDeveloperResource: isPersonal, warning: '' };
}

function detectLegacyBranding_(orgCfg, appCfg) {
  const issues = [];
  const orgName = String((orgCfg && orgCfg.organization_name) || '').trim();
  const shortName = String((orgCfg && orgCfg.organization_short_name) || '').trim();
  const logo = String((orgCfg && orgCfg.organization_logo) || '').trim();
  const appNameRaw = String((appCfg && appCfg.APP_NAME) || '').trim();

  if (/learnify/i.test(orgName) || /learnify/i.test(shortName) || /learnify/i.test(logo)) {
    issues.push({
      field: 'organization_name',
      code: 'LEGACY_BRANDING',
      message: 'Legacy "Learnify AI" branding detected. Replace with current organization.'
    });
  }
  const appCheck = validateAppName(appNameRaw);
  if (appNameRaw && !appCheck.valid) {
    issues.push({
      field: 'APP_NAME',
      code: 'INVALID_CONFIG',
      message: appCheck.message
    });
  }
  return issues;
}

function isSafeLogoUrl_(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  if (/^https:\/\//i.test(s)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(s) && s.length <= 45000) {
    return true;
  }
  return false;
}

function validateBrandingPayload_(entries, environment) {
  const errors = [];
  const warnings = [];
  const e = entries || {};
  if (e.APP_NAME !== undefined && String(e.APP_NAME).trim() !== '') {
    const appRes = validateAppName(e.APP_NAME);
    if (!appRes.valid) errors.push({ field: 'APP_NAME', message: appRes.message });
  }
  if (e.organization_name !== undefined && String(e.organization_name).trim() !== '') {
    const orgName = String(e.organization_name || '').trim();
    if (orgName.length < 2) errors.push({ field: 'organization_name', message: 'Organization Name must be at least 2 characters.' });
    else if (/learnify/i.test(orgName)) warnings.push({ field: 'organization_name', message: 'Legacy branding "Learnify AI" should be replaced with your current organization.' });
  }
  if (e.brand_primary_color !== undefined && String(e.brand_primary_color).trim() !== '') {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(e.brand_primary_color).trim())) {
      errors.push({ field: 'brand_primary_color', message: 'Primary Color must be a valid 6-digit hex color (e.g. #347A3D).' });
    }
  }
  if (e.brand_primary_dark !== undefined && String(e.brand_primary_dark).trim() !== '') {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(e.brand_primary_dark).trim())) {
      errors.push({ field: 'brand_primary_dark', message: 'Secondary Color must be a valid 6-digit hex color.' });
    }
  }
  if (e.support_email !== undefined) {
    const emRes = validateSupportEmail_(e.support_email, environment);
    if (!emRes.valid) errors.push({ field: 'support_email', message: emRes.message });
    else if (emRes.warning) warnings.push({ field: 'support_email', message: emRes.warning });
  }
  if (e.organization_logo !== undefined && String(e.organization_logo).trim() !== '') {
    const rawLogo = String(e.organization_logo).trim();
    if (!isSafeLogoUrl_(rawLogo)) {
      errors.push({
        field: 'organization_logo',
        message: 'Logo must be an https:// URL or an uploaded PNG/JPG/WebP/SVG image under 45 KB.'
      });
    }
  }
  if (e.email_logo_url !== undefined && String(e.email_logo_url).trim() !== '') {
    const rawEmailLogo = String(e.email_logo_url).trim();
    if (!isSafeLogoUrl_(rawEmailLogo)) {
      errors.push({
        field: 'email_logo_url',
        message: 'Email Logo must be an https:// URL or an uploaded PNG/JPG/WebP image under 45 KB.'
      });
    }
  }
  return { ok: errors.length === 0, errors: errors, warnings: warnings };
}

const ORG_DEFAULTS = {
  organization_name: 'Guardians of Dreams',
  organization_short_name: 'GoD',
  organization_tagline: 'Internal Expense & Reimbursement Portal',
  organization_logo: '',
  support_email: '',
  website_url: 'https://godreams.org/',
  timezone: 'Asia/Kolkata',
  country: 'IN',
  currency: 'INR',
  currency_symbol: '₹',
  brand_primary_color: '#212EE4',
  brand_primary_dark: '#F9B602',
  brand_primary_deep: '#212EE4',
  brand_accent_color: '#F9B602',
  brand_surface_color: '#FFFCF8'
};

const INTEGRATIONS_DEFAULTS = {
  bill_root_folder_id: '',
  gpay_root_folder_id: '',
  archive_root_folder_id: '',
  admin_notification_emails: '',
  finance_notification_emails: '',
  failure_notification_emails: '',
  notify_employee_on_sync: 'TRUE',
  notify_admin_on_mismatch: 'TRUE',
  notify_on_failure: 'TRUE',
  ocr_provider_name: 'MANUAL',
  ocr_timeout_ms: '15000',
  email_header_color: '#212EE4',
  email_button_color: '#F9B602',
  email_accent_color: '#EF1C1C',
  email_surface_color: '#FFFCF8',
  email_layout_style: 'MODERN_CARD',
  email_show_logo: 'TRUE',
  email_logo_url: '',
  email_footer_text: 'Retrying failed uploads or sheet syncs from SnapNPay never creates duplicate rows or duplicate Reimbursement IDs.',
  email_show_quick_links: 'TRUE'
};

const ENVIRONMENT_DEFAULTS = {
  environment: 'DEV',
  app_version: '1.0.0',
  config_version: '1',
  maintenance_mode: 'FALSE',
  maintenance_message: 'SnapNPay is temporarily under maintenance. Please try again shortly.'
};

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  const allowedRaw = props.getProperty(CONFIG_KEYS.ALLOWED_DOMAIN) || '';
  const allowedDomains = parseDomainList_(allowedRaw);
  return {
    spreadsheetId: extractDriveId_(props.getProperty(CONFIG_KEYS.SPREADSHEET_ID) || ''),
    rootDriveFolderId: extractDriveId_(props.getProperty(CONFIG_KEYS.ROOT_DRIVE_FOLDER_ID) || ''),
    workspaceSpreadsheetName: String(props.getProperty(CONFIG_KEYS.WORKSPACE_SPREADSHEET_NAME) || '').trim(),
    workspaceDriveFolderName: String(props.getProperty(CONFIG_KEYS.WORKSPACE_DRIVE_FOLDER_NAME) || '').trim(),
    allowedDomain: allowedDomains[0] || '',
    allowedDomains: allowedDomains,
    environment: String(props.getProperty(CONFIG_KEYS.ENVIRONMENT) || DEFAULTS.ENVIRONMENT).trim().toUpperCase(),
    timezone: String(props.getProperty(CONFIG_KEYS.TIMEZONE) || DEFAULTS.TIMEZONE).trim(),
    ocrMode: String(props.getProperty(CONFIG_KEYS.OCR_MODE) || DEFAULTS.OCR_MODE).trim().toUpperCase(),
    ocrWebhookUrl: String(props.getProperty(CONFIG_KEYS.OCR_WEBHOOK_URL) || '').trim(),
    ocrApiKey: String(props.getProperty(CONFIG_KEYS.OCR_API_KEY) || '').trim(),
    geminiApiKey: String(props.getProperty(CONFIG_KEYS.GEMINI_API_KEY) || '').trim(),
    maxFileMb: Number(props.getProperty(CONFIG_KEYS.MAX_FILE_MB) || DEFAULTS.MAX_FILE_MB),
    appVersion: String(props.getProperty(CONFIG_KEYS.APP_VERSION) || DEFAULTS.APP_VERSION).trim()
  };
}

function setConfigProperty_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

function assertConfigured_() {
  const cfg = getConfig_();
  if (!cfg.spreadsheetId) throw new Error('SPREADSHEET_ID is not configured in Script Properties.');
  if (!cfg.rootDriveFolderId) throw new Error('ROOT_DRIVE_FOLDER_ID is not configured in Script Properties.');
  if (!cfg.allowedDomains.length) throw new Error('ALLOWED_DOMAIN is not configured in Script Properties.');
  return cfg;
}

var MAIN_SS_MEMO_ = { id: '', ss: null, app: null };

function getMainSpreadsheet_() {
  const cfg = assertConfigured_();
  if (
    MAIN_SS_MEMO_.ss &&
    MAIN_SS_MEMO_.id === cfg.spreadsheetId &&
    MAIN_SS_MEMO_.app === SpreadsheetApp
  ) {
    return MAIN_SS_MEMO_.ss;
  }
  const opened = SpreadsheetApp.openById(cfg.spreadsheetId);
  MAIN_SS_MEMO_ = { id: cfg.spreadsheetId, ss: opened, app: SpreadsheetApp };
  return opened;
}

function getRuntimeSettings_(spreadsheet, forceRefresh) {
  const propCfg = getConfig_();
  const canUseCache = !forceRefresh && (
    !spreadsheet ||
    (typeof spreadsheet.getId === 'function' && spreadsheet.getId() === propCfg.spreadsheetId)
  );
  if (canUseCache) {
    const cached = cacheGetJson_(CACHE_KEYS_.RUNTIME);
    if (cached && cached.app && cached.organization) return cached;
  }

  const ss = spreadsheet || getMainSpreadsheet_();

  const sheetCfg = readKeyValueSheet_(ss.getSheetByName(SHEETS.CONFIG), DEFAULTS);
  const orgCfg = readKeyValueSheet_(ss.getSheetByName(SHEETS.ORGANIZATION), ORG_DEFAULTS);
  const intCfg = readKeyValueSheet_(ss.getSheetByName(SHEETS.INTEGRATIONS), INTEGRATIONS_DEFAULTS);
  const envCfg = readKeyValueSheet_(ss.getSheetByName(SHEETS.ENVIRONMENT), ENVIRONMENT_DEFAULTS);

  const effectiveTimezone = propCfg.timezone || orgCfg.timezone || sheetCfg.TIMEZONE || DEFAULTS.TIMEZONE;
  const effectiveEnv = propCfg.environment || envCfg.environment || DEFAULTS.ENVIRONMENT;
  const effectiveAppVersion = propCfg.appVersion || envCfg.app_version || sheetCfg.APP_VERSION || DEFAULTS.APP_VERSION;
  const effectiveOcrMode = (propCfg.ocrMode || sheetCfg.OCR_MODE || DEFAULTS.OCR_MODE).toUpperCase();
  const effectiveMaxFileMb = Number(sheetCfg.MAX_FILE_MB || propCfg.maxFileMb || DEFAULTS.MAX_FILE_MB);

  const allowedMimeTypes = parseListSetting_(sheetCfg.ALLOWED_MIME_TYPES || DEFAULTS.ALLOWED_MIME_TYPES, true);
  const adminRoles = parseListSetting_(sheetCfg.ADMIN_ROLES || DEFAULTS.ADMIN_ROLES, false).map(function(r) {
    return r.toUpperCase();
  });

  const result = {
    properties: propCfg,
    app: {
      appName: normalizeAppName(sheetCfg.APP_NAME || DEFAULTS.APP_NAME),
      rawAppName: String(sheetCfg.APP_NAME || '').trim(),
      timezone: effectiveTimezone,
      ocrMode: effectiveOcrMode,
      maxFileMb: Number.isFinite(effectiveMaxFileMb) && effectiveMaxFileMb > 0 ? effectiveMaxFileMb : Number(DEFAULTS.MAX_FILE_MB),
      allowedMimeTypes: allowedMimeTypes.length ? allowedMimeTypes : parseListSetting_(DEFAULTS.ALLOWED_MIME_TYPES, true),
      maxFilesPerSubmission: Math.max(1, Number(sheetCfg.MAX_FILES_PER_SUBMISSION || DEFAULTS.MAX_FILES_PER_SUBMISSION)),
      maxAmountInr: Number(sheetCfg.MAX_AMOUNT_INR || DEFAULTS.MAX_AMOUNT_INR),
      allowFutureDates: toBool_(sheetCfg.ALLOW_FUTURE_DATES),
      gpayPolicy: String(sheetCfg.GPAY_POLICY || DEFAULTS.GPAY_POLICY).toUpperCase(),
      mismatchRequireExplicitConfirm: sheetCfg.MISMATCH_REQUIRE_EXPLICIT_CONFIRM === ''
        ? true
        : toBool_(sheetCfg.MISMATCH_REQUIRE_EXPLICIT_CONFIRM),
      ocrConfidenceThreshold: (function() {
        const raw = Number(sheetCfg.OCR_CONFIDENCE_THRESHOLD || DEFAULTS.OCR_CONFIDENCE_THRESHOLD);
        return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : Number(DEFAULTS.OCR_CONFIDENCE_THRESHOLD);
      })(),
      ocrToleranceInr: (function() {
        const raw = Number(sheetCfg.OCR_TOLERANCE_INR !== '' ? sheetCfg.OCR_TOLERANCE_INR : DEFAULTS.OCR_TOLERANCE_INR);
        return Number.isFinite(raw) && raw >= 0 ? raw : Number(DEFAULTS.OCR_TOLERANCE_INR);
      })(),
      requireCciForTravel: toBool_(sheetCfg.REQUIRE_CCI_FOR_TRAVEL),
      requireProjectAdmin: toBool_(sheetCfg.REQUIRE_PROJECT_ADMIN),
      minEmployeeDataRow: Math.max(3, Number(sheetCfg.MIN_EMPLOYEE_DATA_ROW || DEFAULTS.MIN_EMPLOYEE_DATA_ROW)),
      adminRoles: adminRoles.length ? adminRoles : ['ADMIN', 'FINANCE', 'SUPER_ADMIN'],
      canonicalTemplateName: String(sheetCfg.CANONICAL_TEMPLATE_NAME || DEFAULTS.CANONICAL_TEMPLATE_NAME).trim(),
      fallbackTemplateEnabled: sheetCfg.FALLBACK_TEMPLATE_ENABLED === '' ? true : toBool_(sheetCfg.FALLBACK_TEMPLATE_ENABLED),
      fallbackTemplateVersion: String(sheetCfg.FALLBACK_TEMPLATE_VERSION || DEFAULTS.FALLBACK_TEMPLATE_VERSION).trim(),
      autoRepairFormulas: toBool_(sheetCfg.AUTO_REPAIR_FORMULAS),
      autoCreateMissingTab: sheetCfg.AUTO_CREATE_MISSING_TAB === '' ? true : toBool_(sheetCfg.AUTO_CREATE_MISSING_TAB),
      teamHeaderColor: String(sheetCfg.TEAM_HEADER_COLOR || DEFAULTS.TEAM_HEADER_COLOR).trim(),
      financeHeaderColor: String(sheetCfg.FINANCE_HEADER_COLOR || DEFAULTS.FINANCE_HEADER_COLOR).trim(),
      summaryHeaderColor: String(sheetCfg.SUMMARY_HEADER_COLOR || DEFAULTS.SUMMARY_HEADER_COLOR).trim(),
      writableLegacySheets: parseListSetting_(sheetCfg.WRITABLE_LEGACY_SHEETS || '', true),
      listCacheTtlSec: Math.max(30, Number(sheetCfg.LIST_CACHE_TTL_SEC || DEFAULTS.LIST_CACHE_TTL_SEC))
    },
    organization: Object.assign({}, orgCfg, {
      timezone: effectiveTimezone,
      brand_primary_color: cleanBrandColor(orgCfg.brand_primary_color, '#142847'),
      brand_primary_dark: cleanBrandColor(orgCfg.brand_primary_dark, '#1C3150'),
      brand_primary_deep: cleanBrandColor(orgCfg.brand_primary_deep, '#142847'),
      brand_accent_color: sanitizeColor(orgCfg.brand_accent_color, '#FDBF08'),
      brand_surface_color: sanitizeColor(orgCfg.brand_surface_color, '#FFFCF8')
    }),
    integrations: intCfg,
    environment: {
      environment: effectiveEnv,
      appVersion: effectiveAppVersion,
      configVersion: String(envCfg.config_version || '1'),
      maintenanceMode: toBool_(envCfg.maintenance_mode),
      maintenanceMessage: envCfg.maintenance_message || ENVIRONMENT_DEFAULTS.maintenance_message
    }
  };
  if (canUseCache || !spreadsheet) {
    cachePutJson_(CACHE_KEYS_.RUNTIME, result, result.app.listCacheTtlSec || 300);
  }
  return result;
}

function cleanBrandColor(c, defaultVal) {
  const s = sanitizeColor(c, defaultVal);
  if (/^#?(347A3D|245F30|174422|2E7D32|166534|2E6A37|1E4624)/i.test(s)) return defaultVal || '#212EE4';
  return s;
}

function getPublicBootstrapConfig_(runtime) {
  const rt = runtime || getRuntimeSettings_();
  const safeAppName = normalizeAppName(rt.app.appName);
  const legacyIssues = detectLegacyBranding_(rt.organization, { APP_NAME: rt.app.rawAppName || rt.app.appName });
  const prop = rt.properties || getConfig_();
  const ssId = prop.spreadsheetId ? String(prop.spreadsheetId).trim() : '';
  const rootId = prop.rootDriveFolderId ? String(prop.rootDriveFolderId).trim() : '';
  const integ = rt.integrations || INTEGRATIONS_DEFAULTS;
  const parseIntegBool = function(val, fallback) {
    if (val === undefined || val === null || String(val).trim() === '') return fallback;
    return toBool_(val);
  };
  return {
    appName: safeAppName,
    organizationName: String(rt.organization.organization_name || 'Guardians of Dreams').trim(),
    shortName: String(rt.organization.organization_short_name || 'GoD').trim(),
    tagline: String(rt.organization.organization_tagline || 'Internal Expense & Reimbursement Portal').trim(),
    supportEmail: String(rt.organization.support_email || '').trim(),
    websiteUrl: String(rt.organization.website_url || 'https://godreams.org/').trim(),
    logoUrl: String(rt.organization.organization_logo || '').trim(),
    primaryColor: cleanBrandColor(rt.organization.brand_primary_color, '#142847'),
    secondaryColor: cleanBrandColor(rt.organization.brand_primary_dark, '#1C3150'),
    currencySymbol: String(rt.organization.currency_symbol || '₹').trim(),
    environment: rt.environment.environment,
    appVersion: rt.environment.appVersion,
    configVersion: rt.environment.configVersion,
    legacyConfigIssues: legacyIssues,
    spreadsheetUrl: ssId ? ('https://docs.google.com/spreadsheets/d/' + encodeURIComponent(ssId) + '/edit') : '',
    rootDriveFolderUrl: rootId ? ('https://drive.google.com/drive/folders/' + encodeURIComponent(rootId)) : '',
    workspaceSpreadsheetId: ssId,
    workspaceDriveFolderId: rootId,
    workspaceSpreadsheetName: String(prop.workspaceSpreadsheetName || '').trim() || (ssId ? 'Primary Google Spreadsheet' : ''),
    workspaceDriveFolderName: String(prop.workspaceDriveFolderName || '').trim() || (rootId ? 'Primary Google Drive' : ''),
    theme: {
      primary: cleanBrandColor(rt.organization.brand_primary_color, '#142847'),
      secondary: cleanBrandColor(rt.organization.brand_primary_dark, '#1C3150'),
      success: DEFAULT_THEME.success,
      warning: DEFAULT_THEME.warning,
      error: DEFAULT_THEME.error,
      info: DEFAULT_THEME.info,
      background: DEFAULT_THEME.background,
      surface: DEFAULT_THEME.surface,
      text: DEFAULT_THEME.text,
      muted: DEFAULT_THEME.muted,
      border: DEFAULT_THEME.border
    },
    maintenanceMode: rt.environment.maintenanceMode,
    maintenanceMessage: rt.environment.maintenanceMessage,
    timezone: rt.app.timezone,
    maxFileMb: rt.app.maxFileMb,
    allowedMimeTypes: rt.app.allowedMimeTypes,
    maxFilesPerSubmission: rt.app.maxFilesPerSubmission,
    maxAmountInr: rt.app.maxAmountInr,
    allowFutureDates: rt.app.allowFutureDates,
    gpayPolicy: rt.app.gpayPolicy,
    ocrMode: rt.app.ocrMode,
    requireCciForTravel: rt.app.requireCciForTravel,
    requireProjectAdmin: rt.app.requireProjectAdmin,
    emailDesign: {
      layoutStyle: String(integ.email_layout_style || 'MODERN_CARD').toUpperCase(),
      headerColor: cleanBrandColor(integ.email_header_color, '#142847'),
      buttonColor: cleanBrandColor(integ.email_button_color, '#142847'),
      accentColor: sanitizeColor(integ.email_accent_color, '#FF8A45'),
      canvasColor: sanitizeColor(integ.email_surface_color, '#FFFCF8'),
      footerNote: String(integ.email_footer_text || INTEGRATIONS_DEFAULTS.email_footer_text),
      logoUrl: String(integ.email_logo_url || '').trim(),
      showLogo: parseIntegBool(integ.email_show_logo, true),
      showQuickLinks: parseIntegBool(integ.email_show_quick_links, true),
      adminNotificationEmails: String(integ.admin_notification_emails || '').trim(),
      financeNotificationEmails: String(integ.finance_notification_emails || '').trim(),
      failureNotificationEmails: String(integ.failure_notification_emails || '').trim(),
      notifyEmployeeOnSync: parseIntegBool(integ.notify_employee_on_sync, true),
      notifyAdminOnMismatch: parseIntegBool(integ.notify_admin_on_mismatch, true),
      notifyOnFailure: parseIntegBool(integ.notify_on_failure, true)
    },
    organization: {
      name: rt.organization.organization_name,
      shortName: rt.organization.organization_short_name,
      tagline: rt.organization.organization_tagline,
      logo: rt.organization.organization_logo,
      supportEmail: rt.organization.support_email,
      websiteUrl: rt.organization.website_url,
      country: rt.organization.country,
      currency: rt.organization.currency,
      currencySymbol: rt.organization.currency_symbol,
      brandPrimaryColor: rt.organization.brand_primary_color,
      brandPrimaryDark: rt.organization.brand_primary_dark,
      brandPrimaryDeep: rt.organization.brand_primary_deep,
      brandAccentColor: rt.organization.brand_accent_color,
      brandSurfaceColor: rt.organization.brand_surface_color
    }
  };
}

function maskSecretPreview_(value) {
  const s = String(value || '').trim();
  if (!s) return 'NOT_SET';
  if (s.length <= 4) return 'SET (••••)';
  return 'SET (••••' + s.slice(-4) + ')';
}

function getConfigHealthStatus_() {
  const prop = getConfig_();
  return {
    spreadsheetConfigured: Boolean(prop.spreadsheetId),
    rootDriveConfigured: Boolean(prop.rootDriveFolderId),
    allowedDomainConfigured: prop.allowedDomains.length > 0,
    allowedDomainsCount: prop.allowedDomains.length,
    environment: prop.environment,
    ocrMode: prop.ocrMode,
    ocrWebhookConfigured: Boolean(prop.ocrWebhookUrl),
    ocrApiKeyConfigured: Boolean(prop.ocrApiKey),
    geminiApiKeyConfigured: Boolean(prop.geminiApiKey),
    appVersion: prop.appVersion
  };
}

function bumpConfigVersion_(ss, actorEmail) {
  const targetSs = ss || getMainSpreadsheet_();
  const envSheet = targetSs.getSheetByName(SHEETS.ENVIRONMENT);
  let nextVer = '1';
  if (envSheet) {
    const current = readKeyValueSheet_(envSheet, ENVIRONMENT_DEFAULTS);
    nextVer = String((parseInt(current.config_version || '1', 10) || 1) + 1);
    upsertKeyValueSheet_(envSheet, { config_version: nextVer }, function() {
      return { UpdatedAt: nowIso_(), UpdatedBy: actorEmail || '' };
    });
  }
  if (typeof cacheRemove_ === 'function' && typeof CACHE_KEYS_ !== 'undefined') {
    cacheRemove_(CACHE_KEYS_.LISTS);
    cacheRemove_(CACHE_KEYS_.LISTS + '_BACKUP');
    cacheRemove_(CACHE_KEYS_.RUNTIME);
  }
  return nextVer;
}
