/**
 * Lightweight in-memory Google Apps Script runtime simulator for Node tests.
 * Loads real app/*.gs files in a shared V8 vm context without modifying production code.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP_FILES = [
  'Utils.gs',
  'Config.gs',
  'NotesService.gs',
  'CacheLayer.gs',
  'Users.gs',
  'Setup.gs',
  'Auth.gs',
  'Validation.gs',
  'DriveService.gs',
  'AuditService.gs',
  'GmailService.gs',
  'SheetWriter.gs',
  'SheetService.gs',
  'SheetAnalyzer.gs',
  'OCRService.gs',
  'Reimbursements.gs'
];

class MockRichTextValue {
  constructor(text, runs) {
    this.text = text;
    this.runs = (runs || []).map(r => Object.assign({}, r, {
      getLinkUrl() { return r.url || null; },
      getText() { return String(text || '').slice(r.start || 0, r.end || String(text || '').length); }
    }));
  }
  getText() { return this.text; }
  getRuns() { return this.runs; }
  getLinkUrl() {
    const len = String(this.text || '').length;
    if (this.runs.length === 1 && (this.runs[0].start || 0) === 0 && (this.runs[0].end || 0) === len) {
      return this.runs[0].url || null;
    }
    return null;
  }
}

class MockRichTextBuilder {
  constructor() {
    this.text = '';
    this.links = [];
  }
  setText(t) { this.text = String(t); return this; }
  setLinkUrl(start, end, url) {
    if (arguments.length === 1) {
      this.links.push({ start: 0, end: String(this.text || '').length, url: start });
    } else {
      this.links.push({ start, end, url });
    }
    return this;
  }
  build() { return new MockRichTextValue(this.text, this.links); }
}

class MockDataValidation {
  constructor(criteriaType, criteriaValues) {
    this.criteriaType = criteriaType;
    this.criteriaValues = criteriaValues;
  }
  getCriteriaType() { return this.criteriaType; }
  getCriteriaValues() { return this.criteriaValues; }
}

class MockRange {
  constructor(sheet, startRow, startCol, numRows, numCols) {
    this.sheet = sheet;
    this.startRow = startRow;
    this.startCol = startCol;
    this.numRows = numRows;
    this.numCols = numCols;
  }
  getValue() {
    return this.sheet._getCell(this.startRow, this.startCol);
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowArr = [];
      for (let c = 0; c < this.numCols; c++) {
        rowArr.push(this.sheet._getCell(this.startRow + r, this.startCol + c));
      }
      out.push(rowArr);
    }
    return out;
  }
  getFormulas() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowArr = [];
      for (let c = 0; c < this.numCols; c++) {
        rowArr.push(this.sheet._getFormula(this.startRow + r, this.startCol + c));
      }
      out.push(rowArr);
    }
    return out;
  }
  getFormula() {
    return this.sheet._getFormula(this.startRow, this.startCol);
  }
  setValue(v) {
    this.sheet._setCell(this.startRow, this.startCol, v);
    return this;
  }
  setFormula(f) {
    this.sheet._setFormula(this.startRow, this.startCol, f, 0);
    return this;
  }
  setValues(matrix) {
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        this.sheet._setCell(this.startRow + r, this.startCol + c, matrix[r][c]);
      }
    }
    return this;
  }
  setRichTextValue(rtv) {
    this.sheet._setRichText(this.startRow, this.startCol, rtv);
    return this;
  }
  getRichTextValue() {
    return this.sheet._getRichText(this.startRow, this.startCol);
  }
  setNote(note) {
    this.sheet._setNote(this.startRow, this.startCol, note);
    return this;
  }
  getNote() {
    return this.sheet._getNote(this.startRow, this.startCol);
  }
  getNotes() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowArr = [];
      for (let c = 0; c < this.numCols; c++) {
        rowArr.push(this.sheet._getNote(this.startRow + r, this.startCol + c));
      }
      out.push(rowArr);
    }
    return out;
  }
  clearContent() {
    for (let r = 0; r < this.numRows; r++) {
      for (let c = 0; c < this.numCols; c++) {
        this.sheet._setCell(this.startRow + r, this.startCol + c, '');
      }
    }
    return this;
  }
  getDataValidation() {
    return this.sheet._getDataValidation(this.startRow, this.startCol);
  }
  getDataValidations() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowArr = [];
      for (let c = 0; c < this.numCols; c++) {
        rowArr.push(this.sheet._getDataValidation(this.startRow + r, this.startCol + c));
      }
      out.push(rowArr);
    }
    return out;
  }
  setDataValidation(dv) {
    for (let r = 0; r < this.numRows; r++) {
      for (let c = 0; c < this.numCols; c++) {
        this.sheet._setDataValidation(this.startRow + r, this.startCol + c, dv);
      }
    }
    return this;
  }
  clearDataValidation() {
    for (let r = 0; r < this.numRows; r++) {
      for (let c = 0; c < this.numCols; c++) {
        this.sheet.validations.delete(this.sheet._key(this.startRow + r, this.startCol + c));
      }
    }
    return this;
  }
  clearDataValidations() {
    return this.clearDataValidation();
  }
  getBackground() { return '#FFFFFF'; }
  getBackgrounds() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      out.push(new Array(this.numCols).fill('#FFFFFF'));
    }
    return out;
  }
  setBackground() { return this; }
  setFontColor() { return this; }
  setFontWeight() { return this; }
  getNumberFormats() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowArr = [];
      for (let c = 0; c < this.numCols; c++) {
        rowArr.push((this.sheet.numberFormats && this.sheet.numberFormats.get(this.sheet._key(this.startRow + r, this.startCol + c))) || 'General');
      }
      out.push(rowArr);
    }
    return out;
  }
  setNumberFormat(fmt) {
    if (this.sheet.numberFormats) {
      for (let r = 0; r < this.numRows; r++) {
        for (let c = 0; c < this.numCols; c++) {
          this.sheet.numberFormats.set(this.sheet._key(this.startRow + r, this.startCol + c), fmt);
        }
      }
    }
    return this;
  }
  breakApart() { return this; }
  merge() { return this; }
  mergeAcross() { return this; }
  copyTo(targetRange, opts) {
    if (!targetRange || !targetRange.sheet) return this;
    if (opts && opts.formatOnly) return this;
    for (let r = 0; r < Math.min(this.numRows, targetRange.numRows); r++) {
      for (let c = 0; c < Math.min(this.numCols, targetRange.numCols); c++) {
        targetRange.sheet._setCell(targetRange.startRow + r, targetRange.startCol + c, this.sheet._getCell(this.startRow + r, this.startCol + c));
      }
    }
    return this;
  }
}

class MockSheet {
  constructor(name) {
    this.name = name;
    this.cells = new Map();
    this.formulas = new Map();
    this.richText = new Map();
    this.validations = new Map();
    this.notes = new Map();
    this.numberFormats = new Map();
    this.frozenRows = 0;
    this.throwOnWrite = false;
  }
  getName() { return this.name; }
  _key(r, c) { return r + ':' + c; }
  _getCell(r, c) { return this.cells.has(this._key(r, c)) ? this.cells.get(this._key(r, c)) : ''; }
  _getFormula(r, c) { return this.formulas.has(this._key(r, c)) ? this.formulas.get(this._key(r, c)) : ''; }
  _setCell(r, c, v) {
    if (this.throwOnWrite) throw new Error('Simulated Sheet write failure on ' + this.name);
    const k = this._key(r, c);
    if (v === '' || v === null || v === undefined) {
      this.cells.delete(k);
    } else {
      this.cells.set(k, v);
    }
  }
  _setFormula(r, c, formula, cachedValue) {
    this.formulas.set(this._key(r, c), formula);
    this.cells.set(this._key(r, c), cachedValue !== undefined ? cachedValue : '');
  }
  _setRichText(r, c, rtv) {
    this._setCell(r, c, rtv.getText());
    this.richText.set(this._key(r, c), rtv);
  }
  _getRichText(r, c) { return this.richText.get(this._key(r, c)) || null; }
  _setNote(r, c, note) {
    const k = this._key(r, c);
    if (note === '' || note === null || note === undefined) {
      this.notes.delete(k);
    } else {
      this.notes.set(k, String(note));
    }
  }
  _getNote(r, c) { return this.notes.has(this._key(r, c)) ? this.notes.get(this._key(r, c)) : ''; }
  _setDataValidation(r, c, dv) { this.validations.set(this._key(r, c), dv); }
  _getDataValidation(r, c) { return this.validations.get(this._key(r, c)) || null; }
  getLastRow() {
    let maxR = 0;
    for (const k of this.cells.keys()) maxR = Math.max(maxR, Number(k.split(':')[0]));
    for (const k of this.formulas.keys()) maxR = Math.max(maxR, Number(k.split(':')[0]));
    return maxR;
  }
  getLastColumn() {
    let maxC = 0;
    for (const k of this.cells.keys()) maxC = Math.max(maxC, Number(k.split(':')[1]));
    for (const k of this.formulas.keys()) maxC = Math.max(maxC, Number(k.split(':')[1]));
    return maxC;
  }
  getFrozenRows() { return this.frozenRows; }
  setFrozenRows(n) { this.frozenRows = n; }
  copyTo(targetSs) {
    const copy = new MockSheet(this.name + '_copy');
    copy._ss = targetSs;
    for (const [k, v] of this.cells.entries()) copy.cells.set(k, v);
    for (const [k, v] of this.formulas.entries()) copy.formulas.set(k, v);
    for (const [k, v] of this.validations.entries()) copy.validations.set(k, v);
    for (const [k, v] of this.notes.entries()) copy.notes.set(k, v);
    copy.frozenRows = this.frozenRows;
    targetSs.sheets.set(copy.name, copy);
    return copy;
  }
  setName(newName) {
    if (this._ss && this._ss.sheets && this._ss.sheets.has(this.name)) {
      this._ss.sheets.delete(this.name);
      this._ss.sheets.set(newName, this);
    }
    this.name = newName;
  }
  getRange(r, c, nr, nc) {
    return new MockRange(this, r, c, nr || 1, nc || 1);
  }
  appendRow(arr) {
    if (this.throwOnWrite) throw new Error('Simulated Sheet append failure on ' + this.name);
    const nextRow = this.getLastRow() + 1;
    arr.forEach((v, idx) => this._setCell(nextRow, idx + 1, v));
    return this;
  }
  insertRowBefore(rowIndex) {
    const shiftMap = m => {
      const next = new Map();
      for (const [k, v] of m.entries()) {
        const parts = k.split(':');
        const r = Number(parts[0]);
        const c = Number(parts[1]);
        next.set((r >= rowIndex ? r + 1 : r) + ':' + c, v);
      }
      return next;
    };
    this.cells = shiftMap(this.cells);
    this.formulas = shiftMap(this.formulas);
    this.richText = shiftMap(this.richText);
    this.validations = shiftMap(this.validations);
    return this;
  }

  insertColumnAfter(colIndex) {
    const shiftRight = m => {
      const next = new Map();
      for (const [k, v] of m.entries()) {
        const parts = k.split(':');
        const r = Number(parts[0]);
        const c = Number(parts[1]);
        next.set(r + ':' + (c > colIndex ? c + 1 : c), v);
      }
      return next;
    };
    this.cells = shiftRight(this.cells);
    this.formulas = shiftRight(this.formulas);
    this.richText = shiftRight(this.richText);
    this.validations = shiftRight(this.validations);
    this.notes = shiftRight(this.notes);
    return this;
  }

  deleteColumn(colIndex) {
    const shiftLeft = m => {
      const next = new Map();
      for (const [k, v] of m.entries()) {
        const parts = k.split(':');
        const r = Number(parts[0]);
        const c = Number(parts[1]);
        if (c === colIndex) continue;
        next.set(r + ':' + (c > colIndex ? c - 1 : c), v);
      }
      return next;
    };
    this.cells = shiftLeft(this.cells);
    this.formulas = shiftLeft(this.formulas);
    this.richText = shiftLeft(this.richText);
    this.validations = shiftLeft(this.validations);
    this.notes = shiftLeft(this.notes);
    return this;
  }

  deleteRow(rowIndex) {
    const shiftDown = m => {
      const next = new Map();
      for (const [k, v] of m.entries()) {
        const parts = k.split(':');
        const r = Number(parts[0]);
        const c = Number(parts[1]);
        if (r === rowIndex) continue;
        next.set((r > rowIndex ? r - 1 : r) + ':' + c, v);
      }
      return next;
    };
    this.cells = shiftDown(this.cells);
    this.formulas = shiftDown(this.formulas);
    this.richText = shiftDown(this.richText);
    this.validations = shiftDown(this.validations);
    this.notes = shiftDown(this.notes);
    return this;
  }
}

class MockSpreadsheet {
  constructor(id) {
    this.id = id;
    this.sheets = new Map();
  }
  getSheetByName(name) { return this.sheets.get(name) || null; }
  getSheets() { return Array.from(this.sheets.values()); }
  insertSheet(name) {
    const sh = new MockSheet(name);
    sh._ss = this;
    this.sheets.set(name, sh);
    return sh;
  }
}

function createGasHarness(options = {}) {
  const propsStore = Object.assign({
    SPREADSHEET_ID: 'MOCK_SS_ID',
    ROOT_DRIVE_FOLDER_ID: 'ROOT_FOLDER_ID',
    ALLOWED_DOMAIN: 'example.org',
    ENVIRONMENT: 'DEV',
    TIMEZONE: 'Asia/Kolkata',
    OCR_MODE: 'MANUAL',
    MAX_FILE_MB: '8',
    APP_VERSION: '1.0.0'
  }, options.properties || {});

  const spreadsheets = new Map();
  const mainSs = new MockSpreadsheet(propsStore.SPREADSHEET_ID);
  spreadsheets.set(propsStore.SPREADSHEET_ID, mainSs);

  const driveFolders = new Map();
  const uploadedFiles = [];
  let fileSeq = 1;
  let folderSeq = 1;
  let uuidSeq = 1;

  const ensureFolder = (id, name, parentId) => {
    const folderObj = {
      id,
      name: name || id,
      children: [],
      throwOnCreate: false,
      getId() { return this.id; },
      getName() { return this.name; },
      getUrl() { return 'https://drive.google.com/drive/folders/' + this.id; },
      getFolders() {
        const list = this.children.slice();
        let idx = 0;
        return {
          hasNext() { return idx < list.length; },
          next() { return list[idx++]; }
        };
      },
      createFolder(childName) {
        const cid = 'FOLDER_' + (folderSeq++) + '_' + String(childName).replace(/\W+/g, '');
        return ensureFolder(cid, childName, id);
      },
      createFile(blob) {
        if (this.throwOnCreate) throw new Error('Simulated Drive upload failure');
        const fid = 'FILE_' + (fileSeq++);
        const rec = {
          id: fid,
          url: 'https://drive.google.com/file/d/' + fid + '/view',
          name: blob.getName(),
          mimeType: blob.getContentType(),
          bytes: blob.getBytes(),
          folderId: id,
          trashed: false,
          throwOnTrash: false,
          getId() { return this.id; },
          getUrl() { return this.url; },
          getName() { return this.name; },
          isTrashed() { return Boolean(this.trashed); },
          setTrashed(value) {
            if (this.throwOnTrash) throw new Error('Simulated Drive trash failure');
            this.trashed = Boolean(value);
          },
          getSize() { return Array.isArray(this.bytes) ? this.bytes.length : String(this.bytes || '').length; },
          getBlob() { return blob; },
          getParents() {
            const pList = driveFolders.has(this.folderId) ? [driveFolders.get(this.folderId)] : [];
            let idx = 0;
            return {
              hasNext() { return idx < pList.length; },
              next() { return pList[idx++]; }
            };
          }
        };
        uploadedFiles.push(rec);
        return rec;
      }
    };
    driveFolders.set(id, folderObj);
    if (parentId && driveFolders.has(parentId)) {
      const parent = driveFolders.get(parentId);
      if (!parent.children.some(c => c.id === id)) parent.children.push(folderObj);
    }
    return folderObj;
  };
  ensureFolder(propsStore.ROOT_DRIVE_FOLDER_ID, 'SnapNPay-DEV');

  let activeUserEmail = options.activeUserEmail || 'alice@example.org';
  const sentEmails = [];
  const state = {
    mailShouldFail: false,
    lockShouldFail: false,
    lockWaitCalls: 0,
    lockReleaseCalls: 0,
    lockHeld: false,
    ocrHandler: null
  };

  const scriptCacheMap = new Map();
  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Error,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(k) { return Object.prototype.hasOwnProperty.call(propsStore, k) ? propsStore[k] : null; },
          setProperty(k, v) { propsStore[k] = String(v); },
          deleteProperty(k) { delete propsStore[k]; }
        };
      }
    },
    Session: {
      getActiveUser() {
        return { getEmail() { return activeUserEmail; } };
      }
    },
    SpreadsheetApp: {
      openById(id) {
        if (!spreadsheets.has(id)) throw new Error('Spreadsheet not found: ' + id);
        return spreadsheets.get(id);
      },
      newRichTextValue() {
        return new MockRichTextBuilder();
      }
    },
    DriveApp: {
      getFolderById(id) {
        if (!driveFolders.has(id)) throw new Error('Folder not found: ' + id);
        return driveFolders.get(id);
      },
      getFileById(id) {
        const found = uploadedFiles.find(f => f.id === id);
        if (!found) throw new Error('File not found: ' + id);
        return found;
      }
    },
    MailApp: {
      sendEmail(opts) {
        if (state.mailShouldFail) throw new Error('Simulated MailApp failure');
        sentEmails.push(opts);
      }
    },
    UrlFetchApp: {
      fetch(url, opts) {
        if (state.ocrHandler) return state.ocrHandler(url, opts);
        throw new Error('No mock OCR handler configured');
      }
    },
    LockService: {
      getScriptLock() {
        return {
          tryLock() {
            state.lockWaitCalls++;
            if (state.lockShouldFail || state.lockHeld) {
              return false;
            }
            state.lockHeld = true;
            return true;
          },
          waitLock() {
            state.lockWaitCalls++;
            if (state.lockShouldFail || state.lockHeld) {
              throw new Error('Lock already held synchronously in single-threaded test (re-entrancy bug!)');
            }
            state.lockHeld = true;
          },
          releaseLock() {
            state.lockReleaseCalls++;
            state.lockHeld = false;
          }
        };
      }
    },
    CacheService: {
      getScriptCache() {
        return {
          get(k) { return scriptCacheMap.has(k) ? scriptCacheMap.get(k) : null; },
          put(k, v) { scriptCacheMap.set(k, String(v)); },
          remove(k) { scriptCacheMap.delete(k); },
          removeAll(keys) { (keys || []).forEach(k => scriptCacheMap.delete(k)); }
        };
      }
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createHtmlOutputFromFile(p) {
        return {
          path: p,
          setTitle(t) { this.title = t; return this; },
          setXFrameOptionsMode(m) { this.xframe = m; return this; }
        };
      }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          _text: String(text || ''),
          _mime: 'text/plain',
          setMimeType(m) { this._mime = m; return this; },
          getContent() { return this._text; }
        };
      }
    },
    Utilities: {
      sleep() {
        // Simulated sleep no-op in synchronous Node test harness.
      },
      getUuid() {
        const hex = (uuidSeq++).toString(16).padStart(8, '0');
        return hex + '-0000-4000-8000-000000000000';
      },
      formatDate(date, tz, fmt) {
        const d = new Date(date.getTime() + 5.5 * 3600 * 1000);
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(d.getUTCDate()).padStart(2, '0');
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mi = String(d.getUTCMinutes()).padStart(2, '0');
        const ss = String(d.getUTCSeconds()).padStart(2, '0');
        if (fmt === 'yyyyMMdd') return `${yyyy}${mm}${dd}`;
        if (fmt === 'yyyy-MM-dd') return `${yyyy}-${mm}-${dd}`;
        return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+05:30`;
      },
      base64Decode(b64) {
        const buf = Buffer.from(String(b64 || ''), 'base64');
        // Return signed int8 array matching Apps Script Utilities.base64Decode behavior!
        return Array.from(buf, b => (b > 127 ? b - 256 : b));
      },
      base64Encode(bytes) {
        const arr = Array.isArray(bytes) ? bytes.map(b => (b < 0 ? b + 256 : b)) : Buffer.from(String(bytes || ''), 'utf8');
        return Buffer.from(arr).toString('base64');
      },
      computeHmacSha256Signature(value, key) {
        const raw = crypto.createHmac('sha256', String(key || '')).update(String(value || ''), 'utf8').digest();
        return Array.from(raw, b => (b > 127 ? b - 256 : b));
      },
      newBlob(bytes, contentType, name) {
        let blobName = name || 'blob';
        return {
          getBytes() { return bytes; },
          getContentType() { return contentType; },
          getName() { return blobName; },
          setName(n) { blobName = n; }
        };
      }
    }
  };

  vm.createContext(sandbox);
  const appDir = path.resolve(__dirname, '..', 'app');
  for (const file of APP_FILES) {
    const code = fs.readFileSync(path.join(appDir, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }
  const bridgeFile = path.resolve(__dirname, '..', 'apps-script', 'bridge.gs');
  if (fs.existsSync(bridgeFile)) {
    vm.runInContext(fs.readFileSync(bridgeFile, 'utf8'), sandbox, { filename: 'apps-script/bridge.gs' });
  }

  return {
    api: sandbox,
    mainSs,
    propsStore,
    driveFolders,
    uploadedFiles,
    sentEmails,
    state,
    MockDataValidation,
    ensureFolder,
    setActiveUser(email) { activeUserEmail = email; }
  };
}

module.exports = { createGasHarness };
