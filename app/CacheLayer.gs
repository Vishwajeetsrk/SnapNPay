/**
 * SnapNPay - Acceleration Cache Layer (Request Memory + Apps Script CacheService)
 *
 * Caches ONLY non-transactional acceleration metadata:
 * - Dropdown lists (SnapNPay_Lists)
 * - Runtime configuration (SnapNPay_Config / Organization / Integrations / Environment)
 * - User directory index (SnapNPay_Users)
 * - Canonical template metadata
 *
 * NEVER caches financial transactions, reimbursement status, or audit history.
 */

var REQUEST_CACHE_ = {};
var CACHE_STATS_ = { hits: 0, misses: 0 };

const CACHE_KEYS_ = {
  LISTS: 'SNAPNPAY_LISTS_V1',
  LISTS_AUTO_IMPORT: 'SNAPNPAY_LISTS_AUTO_IMP_V1',
  BOOT_SHARED: 'SNAPNPAY_BOOT_SHARED_V1',
  RNP_INDEX_PREFIX: 'SNAPNPAY_RNP_IDX_V1_',
  USERS: 'SNAPNPAY_USERS_V1',
  RUNTIME: 'SNAPNPAY_RUNTIME_V1',
  TAB_IDS: 'SNAPNPAY_TAB_IDS_V1',
  TEMPLATE_PREFIX: 'SNAPNPAY_TPL_V1_'
};

function getScriptCacheSafe_() {
  try {
    if (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function') {
      return CacheService.getScriptCache();
    }
  } catch (ignore) {}
  return null;
}

function getCacheScopePrefix_() {
  try {
    const cfg = getConfig_();
    return (cfg.spreadsheetId || 'DEFAULT') + '_' + (cfg.environment || 'DEV') + '_';
  } catch (e) {
    return 'DEFAULT_DEV_';
  }
}

function cacheGetJson_(key) {
  const fullKey = getCacheScopePrefix_() + key;
  if (Object.prototype.hasOwnProperty.call(REQUEST_CACHE_, fullKey)) {
    CACHE_STATS_.hits++;
    return REQUEST_CACHE_[fullKey];
  }

  const sc = getScriptCacheSafe_();
  if (sc) {
    try {
      const raw = sc.get(fullKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        REQUEST_CACHE_[fullKey] = parsed;
        CACHE_STATS_.hits++;
        return parsed;
      }
    } catch (ignore) {}
  }

  CACHE_STATS_.misses++;
  return null;
}

function cachePutJson_(key, value, ttlSec) {
  const fullKey = getCacheScopePrefix_() + key;
  REQUEST_CACHE_[fullKey] = value;

  const sc = getScriptCacheSafe_();
  if (sc) {
    try {
      const serialized = JSON.stringify(value);
      if (serialized.length < 95000) {
        sc.put(fullKey, serialized, Math.max(30, Math.min(21600, Number(ttlSec || 300))));
      }
    } catch (ignore) {}
  }
  return value;
}

function cacheRemove_(key) {
  const fullKey = getCacheScopePrefix_() + key;
  delete REQUEST_CACHE_[fullKey];
  const sc = getScriptCacheSafe_();
  if (sc) {
    try {
      sc.remove(fullKey);
    } catch (ignore) {}
  }
}

function invalidateAllSnapNPayCaches_(templateName) {
  REQUEST_CACHE_ = {};
  if (typeof MAIN_SS_MEMO_ !== 'undefined') {
    MAIN_SS_MEMO_ = { id: '', ss: null, app: null };
  }
  const sc = getScriptCacheSafe_();
  if (sc) {
    const prefix = getCacheScopePrefix_();
    const keys = [
      prefix + CACHE_KEYS_.LISTS,
      prefix + CACHE_KEYS_.LISTS + '_BACKUP',
      prefix + CACHE_KEYS_.LISTS_AUTO_IMPORT,
      prefix + CACHE_KEYS_.BOOT_SHARED,
      prefix + CACHE_KEYS_.USERS,
      prefix + CACHE_KEYS_.RUNTIME,
      prefix + CACHE_KEYS_.TAB_IDS
    ];
    if (templateName) {
      keys.push(prefix + CACHE_KEYS_.TEMPLATE_PREFIX + normalizeHeader_(templateName));
    } else {
      keys.push(prefix + CACHE_KEYS_.TEMPLATE_PREFIX + 'new template');
    }
    try {
      if (typeof sc.removeAll === 'function') sc.removeAll(keys);
      else keys.forEach(function(k) { sc.remove(k); });
    } catch (ignore) {}
  }
}

function getCacheStats_() {
  return { hits: CACHE_STATS_.hits, misses: CACHE_STATS_.misses };
}

/**
 * Cached reader for SnapNPay_Lists.
 * Reads SnapNPay_Lists once and caches for configured TTL.
 */
function isMainSpreadsheetInstance_(ss) {
  if (!ss) return true;
  try {
    const cfgId = typeof getConfig_ === 'function' ? String(getConfig_().spreadsheetId || '').trim() : '';
    const ssId = typeof ss.getId === 'function' ? String(ss.getId() || '').trim() : '';
    return !cfgId || !ssId || cfgId === ssId;
  } catch (e) {
    return false;
  }
}

function getLists(ss, forceRefresh) {
  const mainScope = isMainSpreadsheetInstance_(ss);
  if (!forceRefresh && mainScope) {
    const cached = cacheGetJson_(CACHE_KEYS_.LISTS);
    if (cached && cached.lists && cached.lookup) return cached;
  }

  try {
    const spreadsheet = ss || getMainSpreadsheet_();
    const sh = spreadsheet.getSheetByName(SHEETS.LISTS);
    if (!sh || sh.getLastRow() < 2) {
      const emptyPayload = { lists: {}, lookup: {}, displayLabels: {}, fromFallbackCache: false };
      if (!mainScope) return emptyPayload;
      return cachePutJson_(CACHE_KEYS_.LISTS, emptyPayload, 60);
    }

    const rows = typeof readListRowsWithMeta_ === 'function'
      ? readListRowsWithMeta_(spreadsheet, false)
      : sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().map(function(row, idx) {
          return {
            rowNumber: idx + 2,
            field: String(row[0] || '').trim(),
            value: String(row[1] || '').trim(),
            displayLabel: String(row[1] || '').trim(),
            active: toBool_(row[2]),
            sortOrder: idx + 1
          };
        });

    rows.sort(function(a, b) {
      const sa = Number(a.sortOrder) || 0;
      const sb = Number(b.sortOrder) || 0;
      if (sa !== sb) return sa - sb;
      return (a.rowNumber || 0) - (b.rowNumber || 0);
    });

    const lists = {};
    const lookup = {};
    const displayLabels = {};

    rows.forEach(function(item) {
      if (!item || !item.field || !item.value || !item.active) return;
      if (!lists[item.field]) lists[item.field] = [];
      if (lists[item.field].indexOf(item.value) === -1) lists[item.field].push(item.value);

      const fKey = item.field.toLowerCase();
      if (!lookup[fKey]) lookup[fKey] = {};
      lookup[fKey][item.value] = item.value;

      if (!displayLabels[item.field]) displayLabels[item.field] = {};
      displayLabels[item.field][item.value] = item.displayLabel || item.value;
    });

    const payload = { lists: lists, lookup: lookup, displayLabels: displayLabels, fromFallbackCache: false };
    const ttl = 300;
    if (!mainScope) return payload;
    cachePutJson_(CACHE_KEYS_.LISTS + '_BACKUP', payload, 21600);
    return cachePutJson_(CACHE_KEYS_.LISTS, payload, ttl);
  } catch (err) {
    const backup = cacheGetJson_(CACHE_KEYS_.LISTS + '_BACKUP');
    if (backup && backup.lists && backup.lookup) {
      return Object.assign({}, backup, { fromFallbackCache: true });
    }
    throw err;
  }
}

function getFormMetadata(ss) {
  const listsData = getLists(ss);
  const lists = listsData.lists || {};
  return {
    expenseTypes: lists['Type of expense'] || lists['ExpenseTypes'] || [],
    locations: lists['Location'] || lists['Locations'] || [],
    cciNames: lists['CCI Name'] || lists['CCINames'] || [],
    transportMethods: lists['Mode of transport'] || lists['TransportMethods'] || [],
    projectAdmins: lists['Project/Admin'] || lists['ProjectAdmin'] || [],
    lists: lists,
    displayLabels: listsData.displayLabels || {},
    fromFallbackCache: Boolean(listsData.fromFallbackCache)
  };
}

function getCachedLists(ss, forceRefresh) {
  return getLists(ss, forceRefresh);
}

function getCachedConfig(ss, forceRefresh) {
  return getRuntimeSettings_(ss, forceRefresh);
}
